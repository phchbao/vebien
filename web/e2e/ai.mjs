// AI features without an account, against a stand-in for the provider: `yarn build && yarn e2e:ai`.
// The bot check is Cloudflare's own, with its public test keys, so this needs a connection.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { chromium } from 'playwright-core';
import { startServer } from './server.mjs';

const OUT = 'e2e/out';
const NAME = 'Phở Bò Gia Truyền – Số 7 Nguyễn Huệ';
const LAYOUTS = ['#8c1c13', '#0f3d3e', '#14130f'];
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });

const drawing = await (async () => {
  const page = await browser.newPage();
  // Noise, so that the picture is as large as real ones.
  const data = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [512, 128];
    const context = canvas.getContext('2d');
    for (let x = 0; x < 512; x += 4) for (let y = 0; y < 128; y += 4) {
      context.fillStyle = `hsl(${Math.random() * 360} 60% 30%)`;
      context.fillRect(x, y, 4, 4);
    }
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await page.close();
  return data;
})();

const provider = { fail: false, sent: [] };
function answerTo({ model, response_format: { schema } }) {
  if (model === 'pictures') return { type: 'image', mime_type: 'image/png', data: drawing };
  if (!schema.properties.layouts) return { type: 'text', text: JSON.stringify({ advice: 'Chữ {1} rất rõ. Bạn có thể thử viền sáng.' }) };
  const line = (index, y, h) => ({ kind: 'text', line: index, rows: 1, font: 'anton', align: 'center', x: 5, y, w: 90, h, color: '#ffffff' });
  const layouts = LAYOUTS.map((background) => ({ reason: 'Nền đậm hợp với màu mặt tiền.', background, items: [line(1, 8, 50), line(2, 65, 25)] }));
  return { type: 'text', text: JSON.stringify({ layouts }) };
}
const mock = createServer(async (request, response) => {
  let body = '';
  for await (const chunk of request) body += chunk;
  const sent = JSON.parse(body);
  provider.sent.push(sent);
  response.writeHead(provider.fail ? 500 : 200, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify({ steps: [{ type: 'model_output', content: [answerTo(sent)] }], usage: { total_input_tokens: 1000, total_output_tokens: 500 } }));
});
await new Promise((resolve) => mock.listen(0, '127.0.0.1', resolve));

const prices = { inputUsd: 1, outputUsd: 10 };
const server = await startServer({
  port: 8790,
  bindings: {
    AI_CONFIG: JSON.stringify({ provider: 'Máy thử', url: `http://127.0.0.1:${mock.address().port}/`, keyHeader: 'x-key', text: { model: 'words', ...prices }, picture: { model: 'pictures', ...prices, highestUsd: 0.1, ratios: ['1:1', '4:1'] } }),
    AI_API_KEY: 'test', ADDRESS_KEY: 'test', TURNSTILE_SITE_KEY: '1x00000000000000000000AA', TURNSTILE_SECRET: '1x0000000000000000000000000000000AA',
  },
});

const errors = [];
const stored = (page) => page.evaluate(() => new Promise((resolve) => {
  indexedDB.open('vebien').onsuccess = ({ target }) => {
    target.result.transaction('designs').objectStore('designs').getAll().onsuccess = (event) => { target.result.close(); resolve(event.target.result[0].design); };
  };
}));
const saved = async (page) => { await page.waitForTimeout(600); return stored(page); };

async function scenario() {
  assert.equal((await (await fetch(`${server.url}/api/ai/status`)).json()).provider, 'Máy thử', 'only the stand-in may be asked');
  const context = await browser.newContext({ locale: 'vi-VN', serviceWorkers: 'block', viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  await page.addInitScript(() => document.addEventListener('securitypolicyviolation', (event) => console.error('CSP', event.effectiveDirective, event.blockedURI)));
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => message.type() === 'error' && !/status of 502 |postMessage.*challenges\.cloudflare\.com/.test(message.text()) && errors.push(message.text()));
  const dialogs = { accept: false, seen: 0 };
  page.on('dialog', (dialog) => { dialogs.seen += 1; return dialogs.accept ? dialog.accept() : dialog.dismiss(); });
  const button = (name) => page.getByRole('button', { name, exact: true });
  const left = (count) => page.getByText(`Hôm nay còn ${count}/3 lượt.`).waitFor();

  await page.goto(server.url);
  await page.getByLabel('Ngang', { exact: true }).fill('4');
  await page.getByLabel('Cao', { exact: true }).fill('1');
  await page.getByLabel('Nội dung, mỗi ý một dòng').fill(`${NAME}\n0901 234 567`);
  await button('Tạo biển').click();
  await left(3);
  await button('Ảnh').click();
  await page.getByText('Chọn ảnh').locator('input').setInputFiles('e2e/shop-front.jpg');
  await page.getByRole('list', { name: 'Màu chính trong ảnh' }).waitFor();
  await button('Gợi ý').click();

  // A failure costs nothing. Photos stay here until the person agrees.
  provider.fail = true;
  await button('Gợi ý 3 mẫu').click();
  await page.getByText('Gửi ảnh bạn đã thêm cho Máy thử').waitFor();
  assert.equal(provider.sent.length, 0, 'nothing is sent before the answer');
  await page.screenshot({ path: `${OUT}/ai-consent.png` });
  await button('Chỉ gửi màu').click();
  await page.getByRole('alert').filter({ hasText: 'không bị trừ' }).waitFor();
  await left(3);
  provider.fail = false;
  await button('Gợi ý 3 mẫu').click();
  await page.getByRole('img', { name: 'Mẫu 3' }).waitFor();
  await left(2);
  assert.ok(provider.sent.every(({ input }) => input.length === 1), 'colours only');
  assert.match(provider.sent.at(-1).input[0].text, /#[0-9a-f]{6} \(\d+%\)/);

  // The untouched draft is replaced at once, an edited design only after a question.
  const adopt = (index) => button('Dùng mẫu này').nth(index).click();
  await adopt(0);
  let design = await saved(page);
  assert.deepEqual([dialogs.seen, design.background, design.photos.length], [0, LAYOUTS[0], 1]);
  assert.ok(design.components.some(({ text }) => text?.replaceAll('\n', ' ') === NAME), 'the words are exactly the typed ones');
  await page.screenshot({ path: `${OUT}/ai-suggestions.png` });
  await button('Lớp').click();
  await page.getByRole('button', { name: '0901 234 567' }).click();
  await page.getByRole('textbox', { name: 'Chữ' }).fill('Mở cửa 6 giờ');
  await button('Gợi ý').click();
  await adopt(1);
  assert.deepEqual([dialogs.seen, (await saved(page)).background], [1, LAYOUTS[0]]);
  dialogs.accept = true;
  await adopt(1);
  assert.equal((await saved(page)).background, LAYOUTS[1]);
  await button('Hoàn tác').click();
  design = await saved(page);
  assert.ok(design.background === LAYOUTS[0] && design.components.some(({ text }) => text === 'Mở cửa 6 giờ'));

  // Again, with a remark and the photo; the first round stays.
  await button('Đổi').click();
  await page.getByLabel('Mong muốn thêm').fill('sáng hơn');
  await button('Đồng ý gửi ảnh').click();
  await page.getByRole('region', { name: 'Gợi ý lần 1' }).waitFor();
  await left(1);
  const [words, photo] = provider.sent.at(-1).input;
  assert.ok(words.text.includes('sáng hơn') && words.text.includes('Mở cửa 6 giờ'));
  const sentPhoto = Buffer.from(photo.data, 'base64');
  assert.ok(sentPhoto.readUInt16BE(0) === 0xffd8 && !sentPhoto.includes('Exif'), 'a clean JPEG');

  // A picture goes behind everything and uses the last generation.
  await page.getByLabel('Muốn vẽ gì?').fill('sóng biển');
  await button('Vẽ ảnh (dùng 1 lượt)').click();
  await page.getByRole('list', { name: 'Ảnh AI đã vẽ' }).waitFor();
  await page.getByText('Đã hết lượt hôm nay').waitFor();
  const withPicture = await saved(page);
  assert.deepEqual([withPicture.components[0].kind, withPicture.components[0].w], ['picture', 4000]);
  assert.deepEqual(withPicture.components.slice(1), design.components, 'the rest is untouched');
  assert.ok(await button('Gợi ý lại').isDisabled());
  assert.ok(provider.sent.every(({ store }) => store === false));

  await page.getByRole('button', { name: 'Báo cáo mẫu 1' }).first().click();
  await button('Phản cảm').click();
  await page.getByText('Đã ghi nhận báo cáo').waitFor();
  await page.getByRole('button', { name: 'Báo cáo ảnh AI' }).click();
  await button('Khác').click();
  await page.getByText('Đã ghi nhận báo cáo').nth(1).waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'no sideways scrolling');

  // Colour advice has its own allowance and never gets the words.
  await button('Màu').click();
  await button('Kiểm tra phối màu').click();
  await page.getByText(`Chữ “${NAME}” rất rõ`).waitFor();
  assert.ok(!JSON.stringify(provider.sent.at(-1)).includes('Phở'));
  await page.screenshot({ path: `${OUT}/ai-advice.png` });

  await page.reload();
  await page.getByRole('region', { name: 'Gợi ý lần 1' }).waitFor();
  assert.deepEqual(errors, []);
  await context.close();
}

const started = Date.now();
let failed = false;
try {
  await scenario();
  console.log(`ok   AI features (${((Date.now() - started) / 1000).toFixed(1)} s)`);
} catch (error) {
  failed = true;
  console.log(`FAIL AI features\n${error.stack}\n${errors.join('\n')}\n--- server\n${server.log().slice(-3000)}`);
  for (const page of browser.contexts().flatMap((context) => context.pages())) await page.screenshot({ path: `${OUT}/ai-failed.png` });
}
await browser.close();
server.stop();
mock.close();
process.exit(failed ? 1 : 0);
