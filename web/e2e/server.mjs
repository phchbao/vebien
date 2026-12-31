// The production build with the real API on a temporary local database.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const WRANGLER = 'node_modules/wrangler/bin/wrangler.js';

export async function startServer({ port, bindings, seed = [] }) {
  const url = `http://localhost:${port}`;
  const state = mkdtempSync(join(tmpdir(), 'vebien-e2e-'));
  const sql = [...readdirSync('migrations').sort().map((file) => readFileSync(`migrations/${file}`, 'utf8')), ...seed].join('\n');
  writeFileSync(join(state, 'seed.sql'), sql);
  // These win over the developer's own .dev.vars, whose AI key must never be used by a test.
  const values = Object.entries({ PUBLIC_ORIGIN: url, AI_CONFIG: '', AI_API_KEY: '', ...bindings }).map(([key, value]) => `${key}=${value}`);
  execFileSync(process.execPath, [WRANGLER, 'd1', 'execute', 'vebien', '--local', '--persist-to', state, '--file', join(state, 'seed.sql')], { stdio: 'pipe' });

  let log = '';
  const server = spawn(process.execPath, [WRANGLER, 'pages', 'dev', 'dist', '--port', String(port), '--inspector-port', '0', '--persist-to', state,
    '--binding', ...values, '--show-interactive-dev-session=false'], { stdio: 'pipe' });
  server.stdout.on('data', (data) => { log += data; });
  server.stderr.on('data', (data) => { log += data; });
  const stop = () => {
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(server.pid), '/t', '/f']);
    else server.kill();
    try {
      rmSync(state, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    } catch {
      console.log(`left behind, still in use: ${state}`);
    }
  };
  for (let i = 0; i < 120; i += 1) {
    if ((await fetch(`${url}/api/me`).catch(() => null))?.ok) return { url, log: () => log, stop };
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  stop();
  throw new Error(`the server did not start\n${log}`);
}
