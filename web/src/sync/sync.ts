import { useSyncExternalStore } from 'react';
import { announce, onChange } from '../storage/changes';
import { currentAccount, ownRecords, type Account } from '../storage/db';
import { forgetAccount, releaseAccount, takeOver } from '../storage/syncStore';
import { ApiError, apiFrom } from './api';
import { syncDesigns, type SyncNotice } from './engine';

const AFTER_EDIT_MS = 5_000;
/** Time for an open editor to save when the app goes to the background. */
const AFTER_HIDING_MS = 500;
const INTERVAL_MS = 60_000;

/** `signed-out`: the session ended, but the device still belongs to the account. */
export type Phase = 'idle' | 'syncing' | 'offline' | 'signed-out' | 'error';
export interface SyncState {
  account: Account | null;
  phase: Phase;
  /** Designs and deletions the server does not have yet. */
  pending: number;
  notices: SyncNotice[];
}

const api = apiFrom((input, init) => fetch(input, init));
export const fetchMe = api.me;
export const aiApi = api.ai;

let state: SyncState = { account: null, phase: 'idle', pending: 0, notices: [] };
const watchers = new Set<() => void>();

function update(patch: Partial<SyncState>): void {
  state = { ...state, ...patch };
  watchers.forEach((watcher) => watcher());
}

export function useSync(): SyncState {
  return useSyncExternalStore((watcher) => {
    watchers.add(watcher);
    return () => watchers.delete(watcher);
  }, () => state);
}

/** A conflict already says that another device changed the design. */
export function notify(notice: SyncNotice): void {
  const about = state.notices.filter(({ name }) => name === notice.name);
  if (notice.kind === 'updated' && about.length > 0) return;
  update({ notices: [...state.notices.filter((item) => !(item.kind === 'updated' && item.name === notice.name)), notice] });
}

export function dismissNotice(notice: SyncNotice): void {
  update({ notices: state.notices.filter((item) => item !== notice) });
}

async function refreshState(patch: Partial<SyncState> = {}): Promise<SyncState> {
  const account = await currentAccount();
  const { designs, deletions } = account ? await ownRecords(account.id) : { designs: [], deletions: [] };
  update({ ...patch, account, pending: designs.filter(({ dirty }) => dirty).length + deletions.length });
  return state;
}

/** Account changes and sync rounds of all tabs take turns. */
function exclusively<T>(work: () => Promise<T>): Promise<T> {
  return navigator.locks ? navigator.locks.request('vebien-sync', work) as Promise<T> : work();
}

function phaseAfter(error: unknown): Phase {
  if (error instanceof ApiError) return error.status === 401 ? 'signed-out' : 'error';
  return error instanceof TypeError || error instanceof DOMException ? 'offline' : 'error';
}

async function round(retryIssues: boolean): Promise<void> {
  await exclusively(async () => {
    const account = await currentAccount();
    if (!account) return refreshState({ phase: 'idle' });
    update({ phase: 'syncing', account });
    let phase: Phase = 'idle';
    try {
      await syncDesigns(api, account, { retryIssues, notify });
    } catch (error) {
      phase = phaseAfter(error);
    }
    return refreshState({ phase });
  });
  announce('sync');
}

let running: Promise<void> | null = null;
let queued: Promise<void> | null = null;

/** Syncs now, or once more after the running round, which may have missed the latest change. */
export function syncNow(retryIssues = false): Promise<void> {
  if (!running) {
    running = round(retryIssues).finally(() => { running = null; });
    return running;
  }
  queued ??= running.catch(() => undefined).then(() => {
    queued = null;
    return syncNow(retryIssues);
  });
  return queued;
}

export async function signIn(credential: string): Promise<void> {
  await exclusively(async () => takeOver(await api.signIn(credential)));
  await refreshState();
  await syncNow(true);
}

export async function signOut(): Promise<void> {
  await exclusively(async () => {
    await api.signOut();
    const account = await currentAccount();
    if (account) await forgetAccount(account.id);
  });
  await refreshState({ phase: 'idle' });
  announce('sync');
}

export async function deleteAccount(): Promise<void> {
  await exclusively(async () => {
    const account = await currentAccount();
    if (!account) return;
    await api.as(account.id).deleteAccount();
    await releaseAccount(account.id);
  });
  await refreshState({ phase: 'idle' });
  announce('sync');
}

/** Without a signed-in account nothing here contacts the server; only AI features do, when they are used. */
export function startSync(): void {
  const inBackground = (retryIssues = false) => void syncNow(retryIssues).catch(() => update({ phase: 'error' }));
  let timer: ReturnType<typeof setTimeout> | undefined;
  onChange((change) => {
    void refreshState().catch(() => undefined);
    if (change !== 'edit') return;
    timer ??= setTimeout(() => {
      timer = undefined;
      inBackground();
    }, AFTER_EDIT_MS);
  });
  window.addEventListener('online', () => inBackground());
  window.addEventListener('offline', () => state.account && update({ phase: 'offline' }));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') return inBackground();
    setTimeout(() => state.pending > 0 && inBackground(), AFTER_HIDING_MS);
  });
  setInterval(() => document.visibilityState === 'visible' && inBackground(), INTERVAL_MS);
  inBackground(true);
}
