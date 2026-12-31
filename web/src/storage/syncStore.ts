import { pictureIdsOf, type Design } from '../model/design';
import { copyOf, dropUnusedPictures, NEW_SYNC_STATE, write, type Account, type IssueCode, type StoredDesign, type StoredPicture, type WriteTransaction } from './db';

export interface RemoteDesign {
  design: Design;
  version: number;
  updatedAt: number;
  pictures: StoredPicture[];
}

/** Remembers who is signed in and gives them the designs made here without an account. */
export function takeOver(account: Account): Promise<void> {
  return write(async (transaction) => {
    await transaction.objectStore('account').put(account, 'current');
    const designs = transaction.objectStore('designs');
    for (const stored of await designs.getAll()) {
      if (stored.owner === null) await designs.put({ ...stored, owner: account.id, baseVersion: 0, dirty: true, issue: null });
    }
  });
}

export function dropDeletion(id: string): Promise<void> {
  return write((transaction) => transaction.objectStore('deletions').delete(id));
}

function change(id: string, patch: (stored: StoredDesign) => Partial<StoredDesign>): Promise<void> {
  return write(async (transaction) => {
    const stored = await transaction.objectStore('designs').get(id);
    if (stored) await transaction.objectStore('designs').put({ ...stored, ...patch(stored) });
  });
}

export function noteIssue({ id, revision }: StoredDesign, code: IssueCode): Promise<void> {
  return change(id, () => ({ issue: { code, revision } }));
}

/** The server does not know the design (any more), so it is uploaded as a new one. */
export function startOver(id: string): Promise<void> {
  return change(id, () => ({ baseVersion: 0, dirty: true }));
}

/** The uploaded revision is stored; edits made during the upload stay to be uploaded. */
export function markUploaded({ id, owner, revision }: StoredDesign, version: number): Promise<void> {
  return write(async (transaction) => {
    const stored = await transaction.objectStore('designs').get(id);
    if (stored) {
      await transaction.objectStore('designs').put({ ...stored, baseVersion: version, dirty: stored.revision !== revision, issue: null });
      return;
    }
    // Deleted here during the upload.
    if (owner) await transaction.objectStore('deletions').put({ id, owner, baseVersion: version });
  });
}

async function putRemote(transaction: WriteTransaction, owner: string, remote: RemoteDesign): Promise<void> {
  for (const picture of remote.pictures) await transaction.objectStore('pictures').put(picture);
  const { design, version, updatedAt } = remote;
  await transaction.objectStore('designs').put({
    ...NEW_SYNC_STATE, id: design.id, design, updatedAt, owner, baseVersion: version, pulledVersion: version, dirty: false,
  });
}

/** Takes the server's version unless the design was edited or deleted here since `known` was read. */
export function replaceWithRemote(owner: string, known: StoredDesign | undefined, remote: RemoteDesign): Promise<boolean> {
  return write(async (transaction) => {
    const { id } = remote.design;
    const stored = await transaction.objectStore('designs').get(id);
    const deleted = await transaction.objectStore('deletions').get(id);
    if (deleted || stored?.revision !== known?.revision || stored?.owner !== known?.owner) return false;
    await putRemote(transaction, owner, remote);
    return true;
  });
}

/** Removes a design that was deleted on another device, unless it was edited here meanwhile. */
export function removeDeletedElsewhere(known: StoredDesign): Promise<void> {
  return write(async (transaction) => {
    const stored = await transaction.objectStore('designs').get(known.id);
    if (stored?.revision !== known.revision) return;
    await transaction.objectStore('designs').delete(known.id);
    await dropUnusedPictures(transaction, pictureIdsOf(stored.design));
  });
}

/** Keeps both sides of a conflict: the local one becomes a copy, the server's (null: deleted there) keeps the id. */
export function splitConflict(owner: string, id: string, remote: RemoteDesign | null): Promise<StoredDesign | null> {
  return write(async (transaction) => {
    const designs = transaction.objectStore('designs');
    const stored = await designs.get(id);
    if (!stored) return null;
    const design = copyOf(stored.design);
    const copy: StoredDesign = { ...NEW_SYNC_STATE, id: design.id, design, updatedAt: stored.updatedAt, owner };
    await designs.put(copy);
    await designs.delete(id);
    if (remote) await putRemote(transaction, owner, remote);
    return copy;
  });
}

/** Signing out: synced designs leave the device; the others stay hidden until the same account returns. */
export function forgetAccount(accountId: string): Promise<void> {
  return write(async (transaction) => {
    const designs = transaction.objectStore('designs');
    const synced = (await designs.getAll()).filter(({ owner, dirty }) => owner === accountId && !dirty);
    for (const { id } of synced) await designs.delete(id);
    await dropUnusedPictures(transaction, synced.flatMap(({ design }) => pictureIdsOf(design)));
    await transaction.objectStore('account').delete('current');
  });
}

/** After the account was deleted, its designs on this device belong to the device again. */
export function releaseAccount(accountId: string): Promise<void> {
  return write(async (transaction) => {
    const [designs, deletions] = [transaction.objectStore('designs'), transaction.objectStore('deletions')];
    for (const stored of await designs.getAll()) {
      if (stored.owner === accountId) await designs.put({ ...stored, owner: null, baseVersion: 0, dirty: true, issue: null });
    }
    for (const deletion of await deletions.getAll()) if (deletion.owner === accountId) await deletions.delete(deletion.id);
    await transaction.objectStore('account').delete('current');
  });
}
