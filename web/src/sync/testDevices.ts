// Two devices with their own browser storage, connected to the real API on a temporary local database.
import { IDBFactory } from 'fake-indexeddb';
import 'fake-indexeddb/auto';
import { afterAll, beforeAll, vi } from 'vitest';
import type { Design } from '../model/design';
import type { SyncNotice } from './engine';

type Headers = Record<string, string>;
interface Harness {
  startTestApi(): Promise<{ env: unknown; stop(): Promise<void>; signIn(sub: string): Promise<{ cookie: string; id: string }> }>;
  call(env: unknown, method: string, path: string, options: { cookie?: string; body?: unknown; headers?: Headers }): Promise<{ response: Response }>;
  newDesign(name?: string, pictureIds?: string[]): Design;
  pngOf(content: string): Uint8Array;
  idOf(bytes: Uint8Array): Promise<string>;
}
export let harness: Harness;
let server: Awaited<ReturnType<Harness['startTestApi']>>;
beforeAll(async () => {
  harness = await vi.importActual<Harness>('../../server/testing.ts');
  server = await harness.startTestApi();
}, 30_000);
afterAll(() => server.stop());

export async function device() {
  vi.resetModules();
  globalThis.indexedDB = new IDBFactory();
  const db = await import('../storage/db');
  const store = await import('../storage/syncStore');
  const { syncDesigns } = await import('./engine');
  const { apiFrom } = await import('./api');
  await db.listDesigns(); // opens this device's own database
  const wire = { cookie: '', online: true, loseAnswerTo: '', beforeAnswer: async (_route: string) => undefined as void, log: [] as string[] };
  const api = apiFrom(async (input, init) => {
    if (!wire.online) throw new TypeError('offline');
    const path = String(input).replace('/api/', '');
    const route = `${init?.method} ${path}`;
    wire.log.push(route);
    const body = init?.body instanceof Blob ? new Uint8Array(await init.body.arrayBuffer()) : init?.body && JSON.parse(String(init.body));
    const { response } = await harness.call(server.env, init?.method ?? 'GET', path, { cookie: wire.cookie, body, headers: init?.headers as Headers });
    await wire.beforeAnswer(route);
    if (wire.loseAnswerTo && route.startsWith(wire.loseAnswerTo)) {
      wire.loseAnswerTo = '';
      throw new TypeError('connection lost');
    }
    return response;
  });
  let account = { id: '', email: '', name: '' };
  const notices: SyncNotice[] = [];
  return {
    ...db, ...store, wire, notices,
    async signIn(sub: string) {
      const session = await server.signIn(sub);
      wire.cookie = session.cookie;
      account = { id: session.id, email: '', name: '' };
      await db.currentAccount();
    },
    sync: (retryIssues = false) => syncDesigns(api, account, { retryIssues, notify: (notice) => notices.push(notice) }),
    names: async () => (await db.listDesigns()).map(({ design }) => design.name).sort(),
    account: () => account,
    deleteAccount: () => api.as(account.id).deleteAccount(),
  };
}
export async function twoDevices(sub: string) {
  const [phone, laptop] = [await device(), await device()];
  await phone.signIn(sub);
  await laptop.signIn(sub);
  return { phone, laptop };
}
