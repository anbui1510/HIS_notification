/** Mở extension thật trong Chromium với webapp giả và máy chủ đẩy giả. Mỗi tệp thử có bộ riêng nên chạy song song được. */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import https from 'node:https';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { PUSH_ORIGINS } from '../extension/lib/webpush.js';
import { startWebapp } from './fake-webapp.js';
import { makePhone } from './phone.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.resolve(import.meta.dirname, '..');
export const HEART = { to: ['Tim mạch'] };

/** Chứng chỉ tự ký cho máy chủ https giả, chỉ sống trong lúc thử. */
export function selfSigned(dir) {
  const cert = path.join(dir, 'cert.pem');
  const key = path.join(dir, 'key.pem');
  execFileSync(
    'openssl',
    ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-days', '2', '-subj', '/CN=test', '-keyout', key, '-out', cert],
    { stdio: 'ignore' },
  );
  return { cert: fs.readFileSync(cert), key: fs.readFileSync(key) };
}

/** `servers`: máy chủ https giả thêm vào, dạng { 'ten.mien': (req, res) => … }. */
export async function startAll({ servers = {} } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hc-'));
  const web = await startWebapp();
  const phone = makePhone();
  const h = { app: web.app, phone, inbox: [], pushStatus: 201, pushDown: false };

  const tls = selfSigned(tmp);
  const extra = await Promise.all(
    Object.entries(servers).map(async ([host, handler]) => {
      const server = https.createServer(tls, handler);
      await new Promise((r) => server.listen(0, '127.0.0.1', r));
      return { host, server };
    }),
  );
  const push = https.createServer(tls, (req, res) => {
    if (h.pushDown) return req.socket.destroy();
    if (req.method !== 'POST') return res.writeHead(404).end();
    const parts = [];
    req.on('data', (d) => parts.push(d));
    req.on('end', () => {
      if (h.pushStatus === 201) h.inbox.push({ headers: req.headers, raw: Buffer.concat(parts) });
      res.writeHead(h.pushStatus).end();
    });
  });
  await new Promise((r) => push.listen(0, '127.0.0.1', r));

  // Hộp thoại xin quyền của Chrome không bấm được khi chạy tự động, nên bản thử được cấp sẵn quyền cho webapp giả.
  const ext = path.join(tmp, 'ext');
  fs.cpSync(path.join(root, 'extension'), ext, { recursive: true });
  const manifest = JSON.parse(fs.readFileSync(path.join(ext, 'manifest.json')));
  manifest.host_permissions = ['http://giaoban.test/*', ...PUSH_ORIGINS, ...extra.map(({ host }) => `https://${host}/*`)];
  fs.writeFileSync(path.join(ext, 'manifest.json'), JSON.stringify(manifest));

  const context = await chromium.launchPersistentContext(path.join(tmp, 'profile'), {
    channel: 'chromium',
    args: [
      `--disable-extensions-except=${ext}`,
      `--load-extension=${ext}`,
      `--host-resolver-rules=${extra.map(({ host, server }) => `MAP ${host}:443 127.0.0.1:${server.address().port}, `).join('')}MAP giaoban.test:80 127.0.0.1:${web.port}, MAP fcm.googleapis.com:443 127.0.0.1:${push.address().port}, MAP web.push.apple.com ~NOTFOUND`,
      '--ignore-certificate-errors',
      '--no-proxy-server',
    ],
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const settings = await context.newPage();
  await settings.goto(`chrome-extension://${new URL(worker.url()).host}/options.html`);

  return Object.assign(h, {
    context,
    settings,
    worker: () => context.serviceWorkers()[0],
    read: () => h.inbox.map((m) => phone.decrypt(m.raw)),
    titles: () => h.read().map((m) => m.title),
    store: () => settings.evaluate(() => chrome.storage.local.get()),
    command: (command, data) =>
      settings.evaluate(async (request) => {
        const answer = await chrome.runtime.sendMessage(request);
        if (!answer.ok) throw new Error(answer.error);
        return answer.data;
      }, { command, data }),
    scan: () => h.command('scan'),
    watchedTab: () => context.pages().find((p) => p.url().startsWith('http://giaoban.test')),
    async pair(code = phone.code, expected = 'Đã kết nối') {
      await settings.evaluate(() => (document.getElementById('phones').open = true));
      await settings.fill('#name', 'BS. Thử');
      await settings.fill('#code', code);
      await settings.click('#pair button[type=submit]');
      await settings.waitForFunction((text) => document.getElementById('pair-notice').textContent.startsWith(text), expected);
      return settings.textContent('#pair-notice');
    },
    /** Các bài thử về điện thoại tắt phần báo tại chỗ để không có cửa sổ nổi xen vào. */
    async startWatching({ local = false } = {}) {
      if (await settings.isVisible('#daily')) await settings.uncheck('#daily');
      await settings.setChecked('#local', local);
      await settings.fill('#url', 'http://giaoban.test/briefing/consultations');
      await settings.click('#save');
      await settings.waitForFunction(
        () => /^Đang theo dõi/.test(document.getElementById('status-title').textContent),
        null,
        { timeout: 60_000 },
      );
    },
    async stop() {
      await context.close();
      web.close();
      push.close();
      for (const { server } of extra) server.close();
      fs.rmSync(tmp, { recursive: true, force: true });
    },
  });
}
