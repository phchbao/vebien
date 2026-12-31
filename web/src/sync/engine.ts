import { designSchema, pictureIdsOf, type Design } from '../model/design';
import { pictureInfo } from '../pictures/pictureInfo';
import { loadPicture, ownRecords, type Account, type Deletion, type IssueCode, type StoredDesign, type StoredPicture } from '../storage/db';
import { dropDeletion, markUploaded, noteIssue, removeDeletedElsewhere, replaceWithRemote, splitConflict, startOver, takeOver, type RemoteDesign } from '../storage/syncStore';
import { ApiError, type AccountApi, type Api } from './api';

export type SyncNotice =
  | { kind: 'conflict'; name: string; copyId: string }
  | { kind: 'restored'; name: string }
  | { kind: 'updated'; name: string };

interface Run {
  api: AccountApi;
  owner: string;
  notify: (notice: SyncNotice) => void;
}
interface Options {
  /** Also try designs again that the server refused before. */
  retryIssues: boolean;
  notify: (notice: SyncNotice) => void;
}

/**
 * One round: deletions, uploads, downloads. Can be interrupted at any point and repeated.
 * Only one round may run at a time on a device.
 */
export async function syncDesigns(api: Api, account: Account, { retryIssues, notify }: Options): Promise<void> {
  const run: Run = { api: api.as(account.id), owner: account.id, notify };
  await takeOver(account);
  const restored = new Set<string>();
  for (const deletion of (await ownRecords(run.owner)).deletions) {
    if (!(await uploadDeletion(run, deletion))) restored.add(deletion.id);
  }
  const remote = await run.api.list();
  const known = new Set(remote.map(({ id }) => id));
  for (const stored of (await ownRecords(run.owner)).designs) {
    // The account was deleted and created again since this device last synced.
    if (stored.baseVersion > 0 && !known.has(stored.id)) await startOver(stored.id);
  }
  for (const stored of (await ownRecords(run.owner)).designs) {
    if (stored.dirty && (retryIssues || stored.issue?.revision !== stored.revision)) await upload(run, stored);
  }
  for (const item of remote) await download(run, item, restored.has(item.id));
}

/** False when the design was edited on another device after this one last saw it: then it stays. */
async function uploadDeletion({ api }: Run, { id, baseVersion }: Deletion): Promise<boolean> {
  try {
    // Version 0 may still have reached the server if the answer to the first upload was lost.
    await api.remove(id, Math.max(baseVersion, 1));
  } catch (error) {
    if (!(error instanceof ApiError) || (error.status !== 404 && error.status !== 409)) throw error;
    await dropDeletion(id);
    return error.status === 404;
  }
  await dropDeletion(id);
  return true;
}

async function upload(run: Run, stored: StoredDesign): Promise<void> {
  try {
    await markUploaded(stored, await putWithPictures(run.api, stored));
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 409) return settleConflict(run, stored);
    if (error.status === 404) return startOver(stored.id);
    const issue = issueOf(error);
    if (!issue) throw error;
    await noteIssue(stored, issue);
  }
}

function issueOf({ status, code }: ApiError): IssueCode | null {
  if (code === 'design-limit' || code === 'picture-limit' || code === 'service-full' || code === 'picture-lost') return code;
  return [400, 413, 422].includes(status) ? 'refused' : null;
}

async function putWithPictures(api: AccountApi, { design, baseVersion }: StoredDesign): Promise<number> {
  try {
    return await api.put(design, baseVersion);
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'missing-pictures') throw error;
    for (const id of error.missing) {
      const picture = await loadPicture(id);
      if (!picture) throw new ApiError(0, 'picture-lost');
      await api.putPicture(id, picture.blob);
    }
    return api.put(design, baseVersion);
  }
}

const sameContent = (a: Design, b: Design) => JSON.stringify(designSchema.parse(a)) === JSON.stringify(designSchema.parse(b));

async function settleConflict(run: Run, stored: StoredDesign): Promise<void> {
  const remote = await fetchDesign(run.api, stored.id);
  // The earlier upload arrived and only its answer was lost.
  if (remote && sameContent(remote.design, stored.design)) return markUploaded(stored, remote.version);
  const copy = await splitConflict(run.owner, stored.id, remote);
  if (!copy) return;
  run.notify({ kind: 'conflict', name: stored.design.name, copyId: copy.id });
  await upload(run, copy);
}

async function download(run: Run, item: { id: string; version: number; deleted: boolean }, restored: boolean): Promise<void> {
  const { designs, deletions } = await ownRecords(run.owner);
  const stored = designs.find(({ id }) => id === item.id);
  if (stored && (stored.dirty || stored.baseVersion >= item.version)) return;
  if (item.deleted) return stored && removeDeletedElsewhere(stored);
  if (deletions.some(({ id }) => id === item.id)) return;
  const remote = await fetchDesign(run.api, item.id);
  if (remote && (await replaceWithRemote(run.owner, stored, remote)) && restored) run.notify({ kind: 'restored', name: remote.design.name });
}

/** Null when it was deleted meanwhile. */
async function fetchDesign(api: AccountApi, id: string): Promise<RemoteDesign | null> {
  let answer: Awaited<ReturnType<AccountApi['get']>>;
  try {
    answer = await api.get(id);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
  const pictures: StoredPicture[] = [];
  for (const pictureId of new Set(pictureIdsOf(answer.design))) {
    pictures.push((await loadPicture(pictureId)) ?? (await fetchPicture(api, pictureId)));
  }
  return { ...answer, pictures };
}

async function fetchPicture(api: AccountApi, id: string): Promise<StoredPicture> {
  const blob = await api.getPicture(id);
  const info = pictureInfo(new Uint8Array(await blob.arrayBuffer()));
  if (!info) throw new ApiError(200, 'unexpected-answer');
  return { id, blob, width: info.width, height: info.height, savedAt: Date.now() };
}
