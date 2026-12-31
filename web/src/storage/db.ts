import { openDB, type DBSchema, type IDBPDatabase, type IDBPTransaction } from 'idb';
import { designSchema, newId, pictureIdsOf, type Design } from '../model/design';
import type { AiHistory } from '../ai/history';
import { announce } from './changes';

export type IssueCode = 'design-limit' | 'picture-limit' | 'service-full' | 'picture-lost' | 'refused';

export interface StoredDesign {
  id: string;
  design: Design;
  updatedAt: number;
  /** Account the design belongs to; null until someone signs in on this device. */
  owner: string | null;
  /** Version on the server this content is based on; 0 when it was never uploaded. */
  baseVersion: number;
  /** Version whose content last replaced the local one; tells an open editor that its state is outdated. */
  pulledVersion: number;
  /** Grows with every change made on this device. */
  revision: number;
  dirty: boolean;
  /** Why this revision could not be uploaded. */
  issue: { code: IssueCode; revision: number } | null;
}
export interface StoredPicture {
  /** SHA-256 of the content, so the same picture is stored once. */
  id: string;
  blob: Blob;
  width: number;
  height: number;
  savedAt: number;
}
export interface Account {
  id: string;
  email: string;
  name: string;
}
/** A design deleted here that the server still has to delete. */
export interface Deletion {
  id: string;
  owner: string;
  baseVersion: number;
}
interface Schema extends DBSchema {
  designs: { key: string; value: StoredDesign };
  pictures: { key: string; value: StoredPicture };
  deletions: { key: string; value: Deletion };
  account: { key: 'current'; value: Account };
  aiHistory: { key: string; value: AiHistory };
}
type StoreName = 'designs' | 'pictures' | 'deletions' | 'account' | 'aiHistory';
export type WriteTransaction = IDBPTransaction<Schema, StoreName[], 'readwrite'>;

const HOUR_MS = 3600_000;
export const NEW_SYNC_STATE = { owner: null, baseVersion: 0, pulledVersion: 0, revision: 1, dirty: true, issue: null } as const;

let connection: Promise<IDBPDatabase<Schema>> | undefined;

function database(): Promise<IDBPDatabase<Schema>> {
  connection ??= openDB<Schema>('vebien', 3, {
    async upgrade(db, oldVersion, _newVersion, transaction) {
      if (oldVersion < 1) {
        db.createObjectStore('designs', { keyPath: 'id' });
        db.createObjectStore('pictures', { keyPath: 'id' });
      }
      db.createObjectStore('aiHistory', { keyPath: 'designId' });
      if (oldVersion >= 2) return;
      db.createObjectStore('deletions', { keyPath: 'id' });
      db.createObjectStore('account');
      for (const stored of await transaction.objectStore('designs').getAll()) {
        await transaction.objectStore('designs').put({ ...stored, ...NEW_SYNC_STATE });
      }
    },
    blocking(_current, _blocked, event) {
      (event.target as IDBDatabase).close();
      connection = undefined;
    },
  });
  return connection;
}

/** Runs all steps or none. Steps may only wait for the database itself. */
export async function write<T>(steps: (transaction: WriteTransaction) => Promise<T>): Promise<T> {
  const transaction = (await database()).transaction(['designs', 'pictures', 'deletions', 'account', 'aiHistory'], 'readwrite');
  try {
    const result = await steps(transaction);
    await transaction.done;
    return result;
  } catch (error) {
    transaction.done.catch(() => undefined);
    try {
      transaction.abort();
    } catch {
      // It had already ended because of the error.
    }
    throw error;
  }
}

/** A copy under its own id, named so that both versions can be told apart. */
export function copyOf(design: Design): Design {
  const at = new Date().toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const suffix = ` (bản sao ${at})`;
  return { ...design, id: newId(), name: `${design.name.slice(0, 120 - suffix.length)}${suffix}` };
}

/**
 * Saves a design. An editor passes the `pulledVersion` it started from; if the design was replaced or
 * removed meanwhile, the editor's state is kept as a copy, whose id is in the result.
 */
export async function saveDesign(design: Design, pulledVersion?: number): Promise<StoredDesign> {
  const saved = await write(async (transaction) => {
    const designs = transaction.objectStore('designs');
    const stored = await designs.get(design.id);
    const owner = (await transaction.objectStore('account').get('current'))?.id ?? null;
    const outdated = pulledVersion !== undefined && stored?.pulledVersion !== pulledVersion;
    const next: StoredDesign = stored && !outdated
      ? { ...stored, design, updatedAt: Date.now(), dirty: true, revision: stored.revision + 1 }
      : { ...NEW_SYNC_STATE, owner, design: outdated ? copyOf(design) : design, id: design.id, updatedAt: Date.now() };
    next.id = next.design.id;
    await designs.put(next);
    return next;
  });
  announce('edit');
  return saved;
}

const isVisible = (stored: StoredDesign, account: Account | undefined) => stored.owner === null || stored.owner === account?.id;

/** A design of this device or of the signed-in account; those of other accounts stay hidden. */
export async function loadDesign(id: string): Promise<StoredDesign | null> {
  const db = await database();
  const [stored, account] = await Promise.all([db.get('designs', id), db.get('account', 'current')]);
  const design = designSchema.safeParse(stored?.design).data;
  return stored && design && isVisible(stored, account) ? { ...stored, design } : null;
}

export async function listDesigns(): Promise<StoredDesign[]> {
  const db = await database();
  const [stored, account] = await Promise.all([db.getAll('designs'), db.get('account', 'current')]);
  return stored.filter((item) => isVisible(item, account)).sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Drops the AI history of deleted designs and pictures nothing uses: the released ones at once, others when they are not brand new. */
export async function dropUnused(transaction: WriteTransaction, released: string[]): Promise<void> {
  const [pictures, histories] = [transaction.objectStore('pictures'), transaction.objectStore('aiHistory')];
  const stored = await transaction.objectStore('designs').getAll();
  const designIds = new Set(stored.map(({ id }) => id));
  const kept: AiHistory[] = [];
  for (const history of await histories.getAll()) {
    if (designIds.has(history.designId)) kept.push(history);
    else await histories.delete(history.designId);
  }
  const used = new Set([...stored.flatMap(({ design }) => pictureIdsOf(design)), ...kept.flatMap((history) => history.pictures.map(({ id }) => id))]);
  for (let cursor = await pictures.openCursor(); cursor; cursor = await cursor.continue()) {
    const { id, savedAt = 0 } = cursor.value;
    if (!used.has(id) && (released.includes(id) || savedAt < Date.now() - HOUR_MS)) await cursor.delete();
  }
}

/** Deletes a design here and, if it belongs to an account, on the server at the next sync. */
export async function deleteDesign(id: string): Promise<void> {
  await write(async (transaction) => {
    const stored = await transaction.objectStore('designs').get(id);
    if (!stored) return;
    await transaction.objectStore('designs').delete(id);
    if (stored.owner) await transaction.objectStore('deletions').put({ id, owner: stored.owner, baseVersion: stored.baseVersion });
    await dropUnused(transaction, pictureIdsOf(stored.design));
  });
  announce('edit');
}

export async function savePicture(picture: StoredPicture): Promise<void> {
  await (await database()).put('pictures', picture);
}

export async function loadPicture(id: string): Promise<StoredPicture | undefined> {
  return (await database()).get('pictures', id);
}

export async function currentAccount(): Promise<Account | null> {
  return (await (await database()).get('account', 'current')) ?? null;
}

export async function ownRecords(accountId: string): Promise<{ designs: StoredDesign[]; deletions: Deletion[] }> {
  const db = await database();
  const [designs, deletions] = await Promise.all([db.getAll('designs'), db.getAll('deletions')]);
  return { designs: designs.filter(({ owner }) => owner === accountId), deletions: deletions.filter(({ owner }) => owner === accountId) };
}

export async function loadAiHistory(designId: string): Promise<AiHistory> {
  return (await (await database()).get('aiHistory', designId)) ?? { designId, rounds: [], pictures: [] };
}

/** Results arrive late, perhaps after the design was deleted; then there is nothing to keep. */
export async function changeAiHistory(designId: string, patch: (history: AiHistory) => AiHistory): Promise<void> {
  await write(async (transaction) => {
    if (!(await transaction.objectStore('designs').get(designId))) return;
    const histories = transaction.objectStore('aiHistory');
    await histories.put(patch((await histories.get(designId)) ?? { designId, rounds: [], pictures: [] }));
  });
}
