import { expect, it } from 'vitest';
import { device, harness, twoDevices } from './testDevices';

it('keeps design 51 on the device and uploads it once there is room', async () => {
  const { phone } = await twoDevices('limit');
  const designs = Array.from({ length: 51 }, (_, index) => harness.newDesign(`Biển ${index}`));
  for (const design of designs) await phone.saveDesign(design);
  await phone.sync();
  const refused = (await phone.listDesigns()).filter(({ issue }) => issue);
  expect(refused.map(({ issue }) => issue?.code)).toEqual(['design-limit']);
  phone.wire.log.length = 0;
  await phone.sync();
  expect(phone.wire.log).toEqual(['GET designs']);
  await phone.deleteDesign(designs.find(({ id }) => id !== refused[0]?.id)!.id);
  await phone.sync(true);
  expect((await phone.listDesigns()).filter(({ issue, dirty }) => issue || dirty)).toEqual([]);
}, 60_000);

it('keeps accounts on a shared device apart', async () => {
  const shared = await device();
  await shared.signIn('anna');
  const annas = harness.newDesign('Của An');
  await shared.saveDesign(annas);
  await shared.sync();
  await shared.saveDesign({ ...annas, name: 'Của An, chưa đồng bộ' });
  await shared.saveDesign(harness.newDesign('Đã đồng bộ'));
  await shared.sync();
  await shared.saveDesign({ ...annas, name: 'Của An, chưa đồng bộ' });
  await shared.forgetAccount(shared.account().id);
  expect(await shared.names()).toEqual([]);
  expect(await shared.loadDesign(annas.id)).toBeNull();

  await shared.signIn('binh');
  await shared.saveDesign(harness.newDesign('Của Bình'));
  await shared.sync();
  expect(await shared.names()).toEqual(['Của Bình']);
  const other = await device();
  await other.signIn('binh');
  await other.sync();
  expect(await other.names()).toEqual(['Của Bình']);

  await shared.forgetAccount(shared.account().id);
  await shared.signIn('anna');
  await shared.sync();
  expect(await shared.names()).toEqual(['Của An, chưa đồng bộ', 'Đã đồng bộ']);
});

it('keeps designs on the device after the account is deleted, and uploads them to a new one', async () => {
  const { phone, laptop } = await twoDevices('leave');
  await phone.saveDesign(harness.newDesign('Quán'));
  await phone.sync();
  await laptop.sync();
  await phone.deleteAccount();
  await phone.releaseAccount(phone.account().id);
  expect(await phone.names()).toEqual(['Quán']);
  await expect(laptop.sync()).rejects.toMatchObject({ status: 401 });
  expect(await laptop.names()).toEqual(['Quán']);
  await laptop.signIn('leave');
  await laptop.sync();
  await phone.signIn('leave');
  await phone.sync();
  expect([await phone.names(), phone.notices]).toEqual([['Quán'], []]);
});
