/** App trên điện thoại. Chromium tự động không đăng ký được với Google nên thay riêng bước đó; còn lại chạy thật. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import https from 'node:https';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { parsePairingCode } from '../extension/lib/webpush.js';
import { selfSigned } from './harness.js';
import { makePhone } from './phone.js';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const root = path.resolve(import.meta.dirname, '../docs');
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', png: 'image/png', woff2: 'font/woff2' };
let tmp, server, browser, base;

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hc-'));
  server = https.createServer(selfSigned(tmp), (req, res) => {
    // Đặt trong thư mục con, giống địa chỉ của GitHub Pages.
    const name = new URL(req.url, 'http://x').pathname.replace(/^\/app\//, '') || 'index.html';
    const file = path.join(root, name);
    if (!fs.existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': TYPES[name.split('.').pop()] ?? 'text/plain' }).end(fs.readFileSync(file));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `https://localhost:${server.address().port}/app/`;
  browser = await chromium.launch({ channel: 'chromium', args: ['--no-proxy-server', '--ignore-certificate-errors'] });
});
after(async () => {
  await browser?.close();
  server?.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

/** Đăng ký giả lấy địa chỉ và khóa từ một điện thoại giả, giữ nguyên qua các lần mở lại trang. */
async function fakeSubscribe(page, phone) {
  const { endpoint, p256dh, auth } = parsePairingCode(phone.code);
  await page.addInitScript(
    ([endpoint, p256dh, auth]) => {
      const sub = {
        toJSON: () => ({ endpoint, keys: { p256dh, auth } }),
        unsubscribe: async () => (localStorage.removeItem('test-sub'), true),
      };
      PushManager.prototype.getSubscription = async () => (localStorage.getItem('test-sub') ? sub : null);
      PushManager.prototype.subscribe = async (options) => {
        if (options.applicationServerKey.length !== 65 || !options.userVisibleOnly) throw new Error('sai khóa');
        localStorage.setItem('test-sub', '1');
        return sub;
      };
    },
    [endpoint, p256dh, auth],
  );
}

test('Android: bật, lấy mã, nhận tin, xem lại danh sách', async () => {
  const context = await browser.newContext({ ...devices['Pixel 7'], locale: 'vi-VN' });
  await context.grantPermissions(['notifications']);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const phone = makePhone();
  await fakeSubscribe(page, phone);
  await page.goto(base);
  await page.click('#enable');
  await page.waitForSelector('#pairing[open]');
  const device = parsePairingCode(await page.inputValue('#code'));
  assert.equal(device.endpoint, phone.endpoint);
  assert.match(await page.textContent('#state'), /gửi mã kết nối/);

  // Giao tin vào service worker qua công cụ của Chromium, đúng như khi Google đẩy tới.
  const cdp = await context.newCDPSession(page);
  const found = new Promise((resolve) => {
    cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => registrations[0] && resolve(registrations[0].registrationId));
  });
  await cdp.send('ServiceWorker.enable');
  const registrationId = await found;
  const deliver = (payload) =>
    cdp.send('ServiceWorker.deliverPushMessage', { origin: new URL(base).origin, registrationId, data: JSON.stringify(payload) });
  const item = { from: 'Cấp cứu', date: '2030-01-15', time: '08:15', urgent: true };
  await deliver({ kind: 'case', title: '🔴 KHẨN: Hội chẩn tại Cấp cứu', body: 'Khoa Tim mạch được mời lúc 08:15.', tag: 'a', items: [item] });
  await page.waitForSelector('.call.urgent');
  assert.match(await page.textContent('.call.urgent'), /08:15Cấp cứuCa KHẨN/);
  assert.match(await page.textContent('#state'), /Đang nhận thông báo/);
  const shown = await page.evaluate(async () =>
    (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => [n.title, n.body, n.requireInteraction]),
  );
  assert.deepEqual(shown, [['🔴 KHẨN: Hội chẩn tại Cấp cứu', 'Khoa Tim mạch được mời lúc 08:15.', true]]);

  await page.reload();
  await page.waitForSelector('.call.urgent');
  assert.equal(parsePairingCode(await page.inputValue('#code')).vapidPrivate, device.vapidPrivate, 'mã giữ nguyên khi mở lại');
  await page.click('#clear');
  await page.waitForSelector('.waiting');
  assert.match(await page.textContent('#state'), /Đang nhận thông báo/);
  assert.deepEqual(errors, []);
  await context.close();
});

test('iPhone mở bằng Safari: hướng dẫn thêm ra màn hình chính trước', async () => {
  const context = await browser.newContext({ ...devices['iPhone 15'], defaultBrowserType: undefined });
  const page = await context.newPage();
  await page.goto(base);
  await page.waitForSelector('#step-home:not([hidden])');
  assert.ok(await page.isHidden('#step-on'));
  await context.close();
});
