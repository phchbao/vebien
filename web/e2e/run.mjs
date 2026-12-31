// Browser checks against the production build: `yarn build && yarn e2e`. Screenshots go to e2e/out.
// Uses Playwright's Chromium, or the browser named in CHROMIUM_PATH.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const OUT = 'e2e/out';
const PHOTO = 'e2e/shop-front.jpg';
mkdirSync(OUT, { recursive: true });
// The headers of the published site, so that its content security policy is tested too.
const headers = Object.fromEntries(readFileSync('dist/_headers', 'utf8').split('\n').filter((line) => line.startsWith('  ')).map((line) => {
  const at = line.indexOf(':');
  return [line.slice(0, at).trim(), line.slice(at + 1).trim()];
}));
const server = await preview({ preview: { port: 4179, strictPort: true, headers }, logLevel: 'error' });
const URL_BASE = 'http://localhost:4179';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });

async function open(options) {
  const context = await browser.newContext({ locale: 'vi-VN', acceptDownloads: true, ...options });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  // There is no API here; the editor has to do without.
  page.on('console', (message) => message.type() === 'error' && !message.location().url.endsWith('/api/ai/status') && errors.push(message.text()));
  const response = await page.goto(URL_BASE);
  assert.match(response.headers()['content-security-policy'], /default-src 'none'/);
  return { context, page, errors };
}

async function createSign(page, { width, height, text, type }) {
  if (type) await page.getByLabel('Loại biển').selectOption(type);
  await page.getByLabel('Ngang', { exact: true }).fill(width);
  await page.getByLabel('Cao', { exact: true }).fill(height);
  await page.getByLabel('Nội dung, mỗi ý một dòng').fill(text);
  await page.getByRole('button', { name: 'Tạo biển' }).click();
  await page.locator('svg g path').nth(1).waitFor({ state: 'attached' });
}

const stored = (page) => page.evaluate(() => new Promise((resolve, reject) => {
  const request = indexedDB.open('vebien');
  request.onerror = () => reject(request.error);
  request.onsuccess = () => {
    const all = request.result.transaction('designs').objectStore('designs').getAll();
    all.onsuccess = () => { request.result.close(); resolve(all.result.map((row) => row.design)); };
  };
}));
const saved = async (page) => { await page.waitForTimeout(600); return (await stored(page))[0]; };
const hit = (page, id) => page.locator(`[data-component="${id}"]`);

async function drag(page, from, to) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
}
const centreOf = async (locator) => { const box = await locator.boundingBox(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; };

async function download(page, button) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: button }).click()]);
  const path = `${OUT}/${file.suggestedFilename()}`;
  await file.saveAs(path);
  return path;
}

const scenarios = {
  async 'laptop: edit, check, export'() {
    const { page, errors, context } = await open({ viewport: { width: 1280, height: 800 } });
    await page.getByRole('button', { name: 'Tạo biển' }).click();
    assert.equal(await page.getByText('Nhập ít nhất một dòng chữ').count(), 1);
    await createSign(page, { width: '4', height: '1,2', text: 'Quán Ốc Đường Ngữ\nỐc hương - Sò điệp\n0901 234 567' });
    await page.screenshot({ path: `${OUT}/laptop-start.png` });
    const start = await saved(page);
    const title = start.components.find((c) => c.text === 'Quán Ốc Đường Ngữ');
    assert.equal(start.sign.heightMm, 1200);

    // Resize with a corner handle, then move back to the centre: it must snap.
    await hit(page, title.id).click();
    const corner = await centreOf(page.locator('[data-handle="1,1"]'));
    await drag(page, corner, { x: corner.x - 160, y: corner.y - 40 });
    let now = (await saved(page)).components.find((c) => c.id === title.id);
    assert.ok(now.w < title.w * 0.95, 'resized');
    assert.ok(Math.abs(now.w / now.h - title.w / title.h) < 0.01, 'proportions kept');
    const middle = await centreOf(hit(page, title.id));
    const sign = await centreOf(page.getByTestId('background'));
    await drag(page, middle, { x: sign.x + 4, y: middle.y + 25 });
    now = (await saved(page)).components.find((c) => c.id === title.id);
    assert.ok(Math.abs(now.x + now.w / 2 - 2000) < 0.01, 'snapped to the centre');

    // Rotate, undo; lock, drag.
    const handle = await centreOf(page.locator('[data-handle="rotate"]'));
    await drag(page, handle, { x: handle.x + 120, y: handle.y + 20 });
    assert.notEqual((await saved(page)).components.find((c) => c.id === title.id).rotation, 0);
    await page.getByRole('button', { name: 'Hoàn tác' }).click();
    assert.equal((await saved(page)).components.find((c) => c.id === title.id).rotation, 0);
    await page.getByRole('button', { name: 'Khóa' }).click();
    await drag(page, sign, { x: sign.x + 100, y: sign.y + 30 });
    assert.equal((await saved(page)).components.find((c) => c.id === title.id).x, now.x, 'locked');
    await page.getByRole('button', { name: 'Mở khóa' }).click();

    // Words, font, delete and undo by keyboard.
    await page.getByRole('textbox', { name: 'Chữ' }).fill('Ốc Ngữ');
    await page.getByLabel('Font').selectOption('lobster');
    now = (await saved(page)).components.find((c) => c.id === title.id);
    assert.deepEqual([now.text, now.fontId], ['Ốc Ngữ', 'lobster']);
    await page.getByRole('button', { name: 'Lớp' }).click();
    await page.getByRole('button', { name: 'Ốc Ngữ' }).click();
    await page.keyboard.press('Delete');
    assert.equal((await saved(page)).components.length, 3);
    await page.keyboard.press('Control+z');
    assert.equal((await saved(page)).components.length, 4);

    // Guidance photo: colours shown, metadata gone, nothing added to the sign.
    await page.getByRole('button', { name: 'Ảnh', exact: true }).click();
    await page.getByLabel('Ảnh chụp gì?').selectOption('neighbour');
    await page.getByText('Chọn ảnh').locator('input').setInputFiles(PHOTO);
    await page.getByRole('list', { name: 'Màu chính trong ảnh' }).waitFor();
    const withPhoto = await saved(page);
    assert.equal(withPhoto.components.length, 4);
    const bytes = await page.evaluate((id) => new Promise((resolve) => {
      indexedDB.open('vebien').onsuccess = ({ target }) => {
        target.result.transaction('pictures').objectStore('pictures').get(id).onsuccess = async (event) => resolve([...new Uint8Array(await event.target.result.blob.arrayBuffer())]);
      };
    }), withPhoto.photos[0].pictureId);
    assert.ok(readFileSync(PHOTO).includes('Exif') && !Buffer.from(bytes).includes('Exif'), 'metadata removed');
    await page.getByText('Chọn ảnh').locator('input').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: Buffer.from('<svg/>not an image') });
    await page.getByText('Chỉ nhận ảnh JPEG, PNG hoặc WebP.').waitFor();

    // Unreadable text is found, marked and fixed on request only.
    await hit(page, title.id).click();
    await page.getByLabel(/^Màu/).fill(withPhoto.background);
    await page.getByRole('button', { name: 'Màu', exact: true }).click();
    await page.getByRole('button', { name: 'Kiểm tra phối màu' }).click();
    await page.getByText('Khó đọc', { exact: false }).first().waitFor();
    await page.screenshot({ path: `${OUT}/laptop-check.png` });
    const before = await saved(page);
    await page.getByRole('list', { name: /Màu chữ dễ đọc hơn cho Ốc Ngữ/ }).getByRole('button').first().click();
    await page.getByText(/Khó đọc ·/).waitFor({ state: 'detached' });
    const after = await saved(page);
    assert.equal(before.components.filter((c, i) => JSON.stringify(c) !== JSON.stringify(after.components[i])).length, 1, 'only one component changed');

    // A coarse logo keeps its transparency and is flagged.
    const png = Buffer.from(await page.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 200; const x = c.getContext('2d'); x.fillStyle = '#ff0000'; x.arc(100, 100, 90, 0, 7); x.fill(); return c.toDataURL('image/png').split(',')[1]; }), 'base64');
    await page.getByRole('button', { name: 'Thêm' }).click();
    await page.getByText('+ Logo / ảnh').locator('input').setInputFiles({ name: 'x.jpg', mimeType: 'image/jpeg', buffer: png });
    await page.getByText('Ảnh sẽ bị mờ khi in').waitFor();
    await page.getByRole('button', { name: 'Xuất tệp' }).click();
    const pdf = await PDFDocument.load(readFileSync(await download(page, 'Tải PDF gửi xưởng')));
    assert.ok(Math.abs(pdf.getPage(0).getWidth() / (72 / 25.4) - 4000) < 1);
    const image = readFileSync(await download(page, 'Tải ảnh PNG'));
    assert.equal(image.readUInt32BE(16), 4096);

    // Size change, then reopen.
    await page.getByRole('button', { name: 'Cỡ biển' }).click();
    await page.getByLabel('Cao', { exact: true }).fill('2,5');
    await page.getByText('chỉ được cao tối đa 2 m').waitFor();
    await page.getByRole('button', { name: 'Đổi kích thước' }).click();
    const last = await saved(page);
    assert.equal(last.sign.heightMm, 2500);
    await page.reload();
    await page.getByRole('heading', { name: last.name }).waitFor();
    assert.deepEqual((await stored(page))[0], last);
    assert.deepEqual(errors, []);
    await context.close();
  },

  async 'phone 360 px: touch, offline, 1:10'() {
    const { page, errors, context } = await open({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    const noSideways = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'no sideways scrolling');
    await noSideways();
    await page.screenshot({ path: `${OUT}/phone-home.png`, fullPage: true });
    await createSign(page, { type: 'banner', width: '10', height: '1', text: 'Tưng Bừng Khai Trương\nMua 1 tặng 1' });
    await noSideways();
    const title = (await saved(page)).components.find((c) => c.text === 'Tưng Bừng Khai Trương');
    const at = await centreOf(hit(page, title.id));
    const cdp = await context.newCDPSession(page);
    const touch = (type, ...points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
    await touch('touchStart', at);
    for (let i = 1; i <= 6; i += 1) await touch('touchMove', { x: at.x + i * 5, y: at.y });
    await touch('touchEnd');
    const moved = (await saved(page)).components.find((c) => c.id === title.id);
    assert.ok(moved.x > title.x + 100, 'one finger moves');
    await touch('touchStart', { x: at.x - 30, y: at.y, id: 0 });
    await touch('touchStart', { x: at.x - 30, y: at.y, id: 0 }, { x: at.x + 30, y: at.y, id: 1 });
    await touch('touchMove', { x: at.x - 90, y: at.y, id: 0 }, { x: at.x + 90, y: at.y, id: 1 });
    await touch('touchEnd');
    await page.getByRole('button', { name: 'Xem cả biển' }).waitFor();
    assert.equal((await saved(page)).components.find((c) => c.id === title.id).x, moved.x, 'pinching does not move the text');
    await page.screenshot({ path: `${OUT}/phone-editor.png` });

    await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
    await page.waitForFunction(async () => (await Promise.all((await caches.keys()).map(async (key) => (await (await caches.open(key)).keys()).length))).reduce((a, b) => a + b, 0) >= 29);
    await context.setOffline(true);
    await page.reload();
    await page.getByRole('button', { name: 'Xuất tệp' }).click();
    const path = await download(page, 'Tải PDF gửi xưởng');
    assert.match(path, /ty-le-1-10\.pdf$/);
    await page.goto(URL_BASE);
    await page.getByRole('link', { name: /Tưng Bừng/ }).waitFor();
    assert.deepEqual(errors, []);
    await context.close();
  },
};

const results = await Promise.all(Object.entries(scenarios).map(async ([name, run]) => {
  const started = Date.now();
  try {
    await run();
    console.log(`ok   ${name} (${((Date.now() - started) / 1000).toFixed(1)} s)`);
    return true;
  } catch (error) {
    console.log(`FAIL ${name}\n${error.stack}`);
    return false;
  }
}));
await browser.close();
await server.close();
writeFileSync(`${OUT}/.done`, '');
process.exit(results.every(Boolean) ? 0 : 1);
