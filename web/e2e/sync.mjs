// Two browsers with one account against the real API on a temporary local database: `yarn build && yarn e2e:sync`.
// Only Google itself is replaced: its script by a plain button, its token check by sessions seeded in the database.
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const OUT = 'e2e/out';
const PORT = 8789;
const URL_BASE = `http://localhost:${PORT}`;
const WRANGLER = 'node_modules/wrangler/bin/wrangler.js';
const ACCOUNT = { id: 'e2e', email: 'chu.quan@example.com', name: 'Chủ Quán' };
mkdirSync(OUT, { recursive: true });

const state = mkdtempSync(join(tmpdir(), 'vebien-e2e-'));
const tokens = Array.from({ length: 3 }, () => randomBytes(32).toString('hex'));
const seed = [
  ...readdirSync('migrations').sort().map((file) => readFileSync(`migrations/${file}`, 'utf8')),
  `INSERT INTO accounts VALUES ('${ACCOUNT.id}', 'e2e', '${ACCOUNT.email}', '${ACCOUNT.name}', 0);`,
  ...tokens.map((token) => `INSERT INTO sessions VALUES ('${createHash('sha256').update(token).digest('hex')}', '${ACCOUNT.id}', ${Date.now() + 3600_000});`),
].join('\n');
writeFileSync(join(state, 'seed.sql'), seed);
execFileSync(process.execPath, [WRANGLER, 'd1', 'execute', 'vebien', '--local', '--persist-to', state, '--file', join(state, 'seed.sql')], { stdio: 'pipe' });

let serverLog = '';
const server = spawn(process.execPath, [WRANGLER, 'pages', 'dev', 'dist', '--port', String(PORT), '--inspector-port', '0', '--persist-to', state,
  '--binding', `PUBLIC_ORIGIN=${URL_BASE}`, 'GOOGLE_CLIENT_ID=e2e', '--show-interactive-dev-session=false'], { stdio: 'pipe' });
server.stdout.on('data', (data) => { serverLog += data; });
server.stderr.on('data', (data) => { serverLog += data; });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });

async function serverReady() {
  for (let i = 0; i < 60; i += 1) {
    if ((await fetch(`${URL_BASE}/api/me`).catch(() => null))?.ok) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('the server did not start');
}

const errors = [];
async function open(name, options) {
  // The service worker would hide requests from the test; run.mjs covers it.
  const context = await browser.newContext({ locale: 'vi-VN', serviceWorkers: 'block', ...options });
  await context.route('https://accounts.google.com/gsi/client', (route) => route.fulfill({
    contentType: 'text/javascript',
    body: `let answer; window.google = { accounts: { id: { initialize: ({ callback }) => { answer = callback; }, renderButton: (parent) => {
      const button = document.createElement('button'); button.textContent = 'Google'; button.onclick = () => answer({ credential: 'e2e' }); parent.replaceChildren(button); } } } };`,
  }));
  await context.route('**/api/session', (route) => (route.request().method() === 'POST'
    ? route.fulfill({ json: { account: ACCOUNT }, headers: { 'Set-Cookie': `__Host-session=${tokens.pop()}; Path=/; Max-Age=3600; HttpOnly; Secure; SameSite=Lax` } })
    : route.continue()));
  const page = await context.newPage();
  await page.addInitScript(() => document.addEventListener('securitypolicyviolation', (event) => console.error('CSP', event.effectiveDirective, event.blockedURI)));
  page.setDefaultTimeout(10_000);
  page.on('pageerror', (error) => errors.push(`${name}: ${error.message}`));
  // Browsers log refused requests; conflicts and pictures still to be uploaded are part of this scenario.
  const expected = /status of (409|422) /;
  page.on('console', (message) => message.type() === 'error' && !expected.test(message.text()) && errors.push(`${name}: ${message.text()}`));
  page.on('dialog', (dialog) => dialog.accept());
  await page.goto(URL_BASE);
  return { context, page };
}

async function signIn(page) {
  await page.goto(`${URL_BASE}/tai-khoan`);
  await page.getByRole('button', { name: 'Google' }).click();
  await page.getByText('Đã đồng bộ').first().waitFor();
}
const synced = (page) => page.getByRole('status').filter({ hasText: 'Đã đồng bộ' }).first().waitFor({ state: 'attached' });
/** What the browser does by itself when the connection returns; saves waiting for the interval. */
const reconnect = (page) => page.evaluate(() => window.dispatchEvent(new Event('online')));
async function editTitle(page, from, to) {
  await page.getByRole('button', { name: 'Lớp' }).click();
  await page.getByRole('button', { name: from }).first().click();
  await page.getByRole('textbox', { name: 'Chữ' }).fill(to);
  await page.waitForTimeout(600);
}

async function scenario() {
  const [{ page: phone, context: phoneContext }, { page: laptop, context: laptopContext }] = await Promise.all([
    open('phone', { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }),
    open('laptop', { viewport: { width: 1280, height: 800 } }),
  ]);
  // A design with a logo, made before signing in.
  let requests = 0;
  phone.on('request', (request) => { if (request.url().includes('/api/')) requests += 1; });
  await phone.getByLabel('Ngang', { exact: true }).fill('4');
  await phone.getByLabel('Cao', { exact: true }).fill('1,2');
  await phone.getByLabel('Nội dung, mỗi ý một dòng').fill('Quán Ốc\n0901 234 567');
  await phone.getByRole('button', { name: 'Tạo biển' }).click();
  await phone.getByText('+ Logo / ảnh').locator('input').setInputFiles('e2e/shop-front.jpg');
  await phone.locator('svg image').first().waitFor({ state: 'attached' });
  await phone.waitForTimeout(600);
  const editorUrl = phone.url();
  assert.equal(requests, 0, 'nothing is sent without an account');

  await signIn(phone);
  await phone.screenshot({ path: `${OUT}/sync-account.png` });
  await phone.goto(editorUrl);
  await signIn(laptop);
  await laptop.getByRole('link', { name: 'Về trang đầu' }).click();
  await laptop.getByRole('link', { name: /Quán Ốc/ }).click();
  assert.equal(laptop.url(), editorUrl);
  await laptop.locator('svg image').first().waitFor({ state: 'attached' });

  // An edit on the laptop reaches the editor that is open on the phone.
  await editTitle(laptop, 'Quán Ốc', 'Quán Ốc Ngữ');
  await reconnect(laptop);
  await synced(laptop);
  await reconnect(phone);
  await phone.getByText('vừa được cập nhật từ máy khác').waitFor();
  await phone.getByRole('button', { name: 'Đã hiểu' }).click();

  // Both edit, the phone offline: both versions stay and the phone says so.
  await phoneContext.setOffline(true);
  await editTitle(phone, 'Quán Ốc Ngữ', 'Ốc Điện Thoại');
  await phone.getByTitle(/Mất mạng/).waitFor();
  await editTitle(laptop, 'Quán Ốc Ngữ', 'Ốc Laptop');
  await reconnect(laptop);
  await synced(laptop);
  await phoneContext.setOffline(false);
  await phone.getByText('đã được sửa ở cả máy này và máy khác').waitFor();
  await phone.getByRole('button', { name: 'Lớp' }).click();
  await phone.getByRole('button', { name: 'Ốc Laptop' }).waitFor();
  await phone.screenshot({ path: `${OUT}/sync-conflict.png` });
  await phone.getByRole('link', { name: 'Mở bản sao' }).click();
  await phone.getByRole('heading', { name: /bản sao/ }).waitFor();
  await phone.getByRole('button', { name: 'Lớp' }).click();
  await phone.getByRole('button', { name: 'Ốc Điện Thoại' }).waitFor();
  await synced(phone);

  // Signing out clears the laptop; signing in brings everything back.
  await laptop.goto(`${URL_BASE}/tai-khoan`);
  await synced(laptop);
  await laptop.getByRole('button', { name: 'Đăng xuất' }).click();
  await laptop.getByRole('button', { name: 'Google' }).waitFor();
  await laptop.getByRole('link', { name: 'Về trang đầu' }).click();
  await laptop.getByRole('link', { name: 'Đăng nhập' }).waitFor();
  assert.equal(await laptop.getByText('Thiết kế trên máy này').count(), 0);
  await signIn(laptop);
  await laptop.getByRole('link', { name: 'Về trang đầu' }).click();
  await laptop.getByRole('listitem').nth(1).waitFor();
  await laptop.screenshot({ path: `${OUT}/sync-home.png` });

  // Deleting the account ends every session; the designs on the device stay.
  await laptop.getByRole('link', { name: 'Đã đồng bộ' }).click();
  await laptop.getByRole('button', { name: 'Xóa tài khoản' }).click();
  await laptop.getByRole('button', { name: 'Google' }).waitFor();
  assert.deepEqual(errors, []);
  await phone.goto(`${URL_BASE}/tai-khoan`);
  await phone.getByText('Phiên đăng nhập đã hết').waitFor();
  assert.ok(errors.splice(0).every((text) => text.includes('401')));
  await laptop.goto(URL_BASE);
  await laptop.getByRole('heading', { name: 'Thiết kế trên máy này' }).waitFor();
  assert.equal(await laptop.getByRole('listitem').count(), 2);
  await Promise.all([phoneContext.close(), laptopContext.close()]);
}

const started = Date.now();
let failed = false;
try {
  await serverReady();
  await scenario();
  console.log(`ok   two devices, one account (${((Date.now() - started) / 1000).toFixed(1)} s)`);
} catch (error) {
  failed = true;
  console.log(`FAIL two devices, one account\n${error.stack}\n${errors.join('\n')}\n--- server\n${serverLog.slice(-3000)}`);
  for (const [index, page] of browser.contexts().flatMap((context) => context.pages()).entries()) await page.screenshot({ path: `${OUT}/sync-failed-${index}.png` });
}
await browser.close();
if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(server.pid), '/t', '/f']);
else server.kill();
rmSync(state, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
process.exit(failed ? 1 : 0);
