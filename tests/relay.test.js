import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import { zaloResult } from '../extension/lib/deliver.js';
import { isAllowed, relay } from '../relay/server.js';

const KEY = 'khoa-thu-nghiem-dai-hon-20-ky-tu';

async function withRelay(send, work) {
  const server = http.createServer(relay({ key: KEY, send }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (path, data, key = KEY) =>
    fetch(base + path, { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: JSON.stringify(data) });
  try {
    await work({ base, call });
  } finally {
    server.close();
    server.closeAllConnections();
  }
}

test('trạm chỉ chuyển tới dịch vụ đẩy và hai lệnh của Zalo', () => {
  for (const url of [
    'https://web.push.apple.com/abc',
    'https://fcm.googleapis.com/fcm/send/abc',
    'https://bot-api.zaloplatforms.com/bot12:a-B_c/sendMessage',
    'https://bot-api.zaloplatforms.com/bot12:abc/getUpdates',
  ]) assert.ok(isAllowed(url), url);
  for (const url of [
    'https://example.com/',
    'http://web.push.apple.com/abc',
    'http://169.254.169.254/latest',
    'https://bot-api.zaloplatforms.com/bot12:abc/setWebhook',
    'https://bot-api.zaloplatforms.com/bot@example.com/sendMessage',
    'https://bot-api.zaloplatforms.com.example.com/bot12:abc/sendMessage',
    'https://example.com/?https://bot-api.zaloplatforms.com/bot12:abc/sendMessage',
  ]) assert.ok(!isAllowed(url), url);
});

test('trạm từ chối khi sai khóa, sai địa chỉ, tin quá lớn; không gửi gì đi', async () => {
  let sent = 0;
  await withRelay(async () => { sent += 1; }, async ({ base, call }) => {
    const good = { url: 'https://web.push.apple.com/abc', headers: {}, body: '' };
    assert.equal((await call('/send', good, 'sai')).status, 401);
    assert.equal((await call('/check', {}, 'sai')).status, 401);
    assert.equal((await fetch(`${base}/send`, { method: 'POST', body: '{}' })).status, 401);
    assert.equal((await call('/send', { ...good, url: 'https://example.com/' })).status, 403);
    assert.equal((await call('/send', {})).status, 400);
    assert.notEqual((await call('/send', { ...good, body: 'a'.repeat(20_000) }).catch(() => ({}))).status, 200);
    assert.equal(sent, 0);
    assert.match(await (await fetch(base)).text(), /đang chạy/);
  });
});

test('trạm giữ nguyên nội dung, chỉ chuyển các tiêu đề cần thiết', async () => {
  let got;
  const send = async (url, options) => {
    got = { url, ...options };
    return new Response('ok', { status: 201 });
  };
  await withRelay(send, async ({ call }) => {
    const raw = Buffer.from([0, 255, 128, 10]);
    const res = await call('/send', {
      url: 'https://web.push.apple.com/abc',
      headers: { TTL: '60', Cookie: 'x', Host: 'example.com' },
      body: raw.toString('base64url'),
    });
    assert.deepEqual(await res.json(), { status: 201, text: 'ok' });
    assert.deepEqual(got.headers, { TTL: '60' });
    assert.deepEqual(got.body, raw);
    assert.equal(got.redirect, 'manual');
  });
});

test('mã lỗi Zalo: mất liên hệ, thử lại, hoặc bỏ', () => {
  assert.deepEqual([410, 422].map(zaloResult), ['gone', 'gone']);
  assert.deepEqual([403, 408, 503].map(zaloResult), ['retry', 'retry', 'retry']);
  assert.deepEqual([400, 401, 429].map(zaloResult), ['rejected', 'rejected', 'rejected']);
});
