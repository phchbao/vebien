import { expect, it } from 'vitest';
import { harness, twoDevices } from './testDevices';

const COPY = /\(bản sao .+\)$/;

it('adds local designs at first sign-in and shows them with their pictures on the other device', async () => {
  const { phone, laptop } = await twoDevices('first');
  const bytes = harness.pngOf('photo');
  const id = await harness.idOf(bytes);
  await phone.savePicture({ id, blob: new Blob([bytes as BlobPart], { type: 'image/png' }), width: 10, height: 10, savedAt: 0 });
  const design = harness.newDesign('Một', [id]);
  await phone.saveDesign(design);
  await phone.saveDesign(harness.newDesign('Hai'));
  await phone.sync();
  await laptop.sync();
  expect((await laptop.loadDesign(design.id))?.design).toEqual(design);
  const picture = await laptop.loadPicture(id);
  expect([picture?.width, new Uint8Array(await picture!.blob.arrayBuffer())]).toEqual([10, bytes]);
  expect(await laptop.names()).toEqual(['Hai', 'Một']);
  phone.wire.log.length = 0;
  await phone.sync();
  expect(phone.wire.log, 'an idle round only asks for the list').toEqual(['GET designs']);
});

it('uploads offline changes when the connection returns', async () => {
  const { phone, laptop } = await twoDevices('offline');
  const design = harness.newDesign('Trước');
  await phone.saveDesign(design);
  await phone.sync();
  await laptop.sync();
  phone.wire.online = false;
  await phone.saveDesign({ ...design, name: 'Sau' });
  await expect(phone.sync()).rejects.toThrow('offline');
  phone.wire.online = true;
  await phone.sync();
  await laptop.sync();
  expect(await laptop.names()).toEqual(['Sau']);
  expect([phone.notices, laptop.notices]).toEqual([[], []]);
});

it('keeps both versions when two devices changed the same design', async () => {
  const { phone, laptop } = await twoDevices('conflict');
  const design = harness.newDesign('Gốc');
  await phone.saveDesign(design);
  await phone.sync();
  await laptop.sync();
  await phone.saveDesign({ ...design, name: 'Điện thoại' });
  await laptop.saveDesign({ ...design, name: 'Laptop' });
  await laptop.sync();
  await phone.sync();
  await laptop.sync();
  for (const names of [await phone.names(), await laptop.names()]) {
    expect(names).toHaveLength(2);
    expect(names).toContain('Laptop');
    expect(names.find((name) => name.startsWith('Điện thoại'))).toMatch(COPY);
  }
  expect((await phone.loadDesign(design.id))?.design.name).toBe('Laptop');
  expect(phone.notices).toEqual([{ kind: 'conflict', name: 'Điện thoại', copyId: expect.any(String) }]);
  expect(await phone.loadDesign((phone.notices[0] as { copyId: string }).copyId)).not.toBeNull();
});

it('does not take a lost answer for a conflict', async () => {
  const { phone } = await twoDevices('lost-answer');
  const design = harness.newDesign('Quán');
  await phone.saveDesign(design);
  phone.wire.loseAnswerTo = 'PUT designs';
  await expect(phone.sync()).rejects.toThrow('connection lost');
  await phone.sync();
  expect(await phone.names()).toEqual(['Quán']);
  expect(phone.notices).toEqual([]);
  expect(await phone.loadDesign(design.id)).toMatchObject({ dirty: false, baseVersion: 1 });

  // The same, but the design is deleted before the upload is known to have arrived.
  const second = harness.newDesign('Bỏ');
  await phone.saveDesign(second);
  phone.wire.loseAnswerTo = 'PUT designs';
  await expect(phone.sync()).rejects.toThrow('connection lost');
  await phone.deleteDesign(second.id);
  await phone.sync();
  await phone.sync();
  expect(await phone.names()).toEqual(['Quán']);
});

it('keeps edits and deletions made while a round is running', async () => {
  const { phone, laptop } = await twoDevices('during');
  const [edited, deleted] = [harness.newDesign('A'), harness.newDesign('B')];
  await phone.saveDesign(edited);
  await phone.saveDesign(deleted);
  phone.wire.beforeAnswer = async (route) => {
    if (route === `PUT designs/${edited.id}`) await phone.saveDesign({ ...edited, name: 'A sửa tiếp' });
    if (route === `PUT designs/${deleted.id}`) await phone.deleteDesign(deleted.id);
  };
  await phone.sync();
  phone.wire.beforeAnswer = async () => undefined;
  expect(await phone.loadDesign(edited.id)).toMatchObject({ dirty: true, baseVersion: 1, design: { name: 'A sửa tiếp' } });
  await phone.sync();
  await laptop.sync();
  expect(await laptop.names()).toEqual(['A sửa tiếp']);

  // An edit that lands while the newer version is being downloaded is not overwritten.
  await laptop.saveDesign({ ...edited, name: 'Laptop' });
  await laptop.sync();
  phone.wire.beforeAnswer = async (route) => {
    if (route === `GET designs/${edited.id}`) await phone.saveDesign({ ...edited, name: 'Điện thoại' });
  };
  await phone.sync();
  phone.wire.beforeAnswer = async () => undefined;
  expect((await phone.loadDesign(edited.id))?.design.name).toBe('Điện thoại');
  await phone.sync();
  expect(await phone.names()).toEqual(['Laptop', expect.stringMatching(/^Điện thoại \(bản sao/)]);
});

it('deletes everywhere, except what was edited elsewhere meanwhile', async () => {
  const { phone, laptop } = await twoDevices('delete');
  const [plain, contested, lateEdit] = [harness.newDesign('Xóa'), harness.newDesign('Tranh chấp'), harness.newDesign('Sửa sau')];
  for (const design of [plain, contested, lateEdit]) await phone.saveDesign(design);
  await phone.sync();
  await laptop.sync();
  await laptop.saveDesign({ ...contested, name: 'Tranh chấp mới' });
  await laptop.sync();
  for (const { id } of [plain, contested, lateEdit]) await phone.deleteDesign(id);
  await phone.sync();
  expect(await phone.names()).toEqual(['Tranh chấp mới']);
  expect(phone.notices).toEqual([{ kind: 'restored', name: 'Tranh chấp mới' }]);
  await laptop.saveDesign({ ...lateEdit, name: 'Sửa sau khi xóa' });
  await laptop.sync();
  expect(await laptop.names()).toEqual([expect.stringMatching(/^Sửa sau khi xóa \(bản sao/), 'Tranh chấp mới']);
});
