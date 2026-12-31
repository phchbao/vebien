import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { expect, it } from 'vitest';
import { designFromBrief } from '../model/starter';
import { changeAiHistory, deleteDesign, listDesigns, loadAiHistory, loadDesign, loadPicture, saveDesign, savePicture } from './db';

const newDesign = (name: string) => designFromBrief({
  sign: { type: 'poster', widthMm: 600, heightMm: 900, construction: 'flat', depthMm: null }, lines: [name], style: 'modern',
});
const picture = (id: string) => ({ id, blob: new Blob(['x']), width: 1, height: 1, savedAt: Date.now() });

// Runs first: later tests share the database it creates.
it('keeps designs and pictures stored by the first version of the app', async () => {
  const old = await openDB('vebien', 1, {
    upgrade(db) {
      db.createObjectStore('designs', { keyPath: 'id' });
      db.createObjectStore('pictures', { keyPath: 'id' });
    },
  });
  const design = newDesign('Cũ');
  await old.put('designs', { id: design.id, design, updatedAt: 5 });
  await old.put('pictures', picture('old'));
  old.close();
  expect(await loadDesign(design.id)).toMatchObject({ design, updatedAt: 5, owner: null, baseVersion: 0, dirty: true });
  expect(await loadPicture('old')).toBeDefined();
  await deleteDesign(design.id);
});

it('saves, lists and deletes designs, and removes only unused pictures', async () => {
  const [first, second] = [newDesign('Một'), newDesign('Hai')];
  first.photos = [{ pictureId: 'shared', purpose: 'surroundings', palette: [] }, { pictureId: 'own', purpose: 'existing', palette: [] }];
  second.photos = [{ pictureId: 'shared', purpose: 'surroundings', palette: [] }];
  await Promise.all([savePicture(picture('shared')), savePicture(picture('own')), savePicture(picture('just added'))]);
  await saveDesign(first);
  await saveDesign(second);
  expect((await loadDesign(first.id))?.design).toEqual(first);
  expect(await listDesigns()).toHaveLength(2);

  await deleteDesign(first.id);
  expect(await loadDesign(first.id)).toBeNull();
  expect(await loadPicture('own')).toBeUndefined();
  expect(await loadPicture('shared')).toBeDefined();
  expect(await loadPicture('just added')).toBeDefined();
});

it('keeps the state of an outdated editor as a copy', async () => {
  const design = newDesign('Gốc');
  const { pulledVersion } = await saveDesign(design);
  expect((await saveDesign({ ...design, name: 'Sửa' }, pulledVersion)).id).toBe(design.id);
  const copy = await saveDesign({ ...design, name: 'Muộn' }, pulledVersion + 1);
  expect(copy.id).not.toBe(design.id);
  expect(copy.design.name).toMatch(/^Muộn \(bản sao .+\)$/);
  expect((await loadDesign(design.id))?.design.name).toBe('Sửa');
});

it('keeps the AI history as long as its design', async () => {
  const design = newDesign('Có gợi ý');
  await changeAiHistory(design.id, (history) => ({ ...history, pictures: [{ id: 'drawn', kind: 'background' }] }));
  expect((await loadAiHistory(design.id)).pictures, 'no design, no history').toEqual([]);
  await saveDesign(design);
  await savePicture({ ...picture('drawn'), savedAt: 0 });
  await changeAiHistory(design.id, (history) => ({ ...history, pictures: [{ id: 'drawn', kind: 'background' }] }));
  const other = newDesign('Khác');
  await saveDesign(other);
  await deleteDesign(other.id);
  expect(await loadPicture('drawn')).toBeDefined();
  await deleteDesign(design.id);
  expect((await loadAiHistory(design.id)).pictures).toEqual([]);
  expect(await loadPicture('drawn')).toBeUndefined();
});
