/** Gửi qua Zalo và qua trạm chuyển tiếp. Zalo ở đây là bản giả, trả lời theo đúng dạng của Zalo Bot API. */
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { relay } from '../relay/server.js';
import { invite } from './fake-webapp.js';
import { HEART, startAll } from './harness.js';

const TOKEN = '123456:abc-DEF';
const KEY = 'khoa-thu-nghiem-dai-hon-20-ky-tu';

/** Bot giả: `incoming` là tin người dùng nhắn cho bot, `sent` là tin bot nhắn ra. */
const bot = { incoming: [], sent: [], error: null };
function answerZalo(url, body) {
  const [, token, method] = new URL(url, 'https://x').pathname.match(/^\/bot([^/]+)\/(\w+)$/) ?? [];
  const fail = (code, description) => ({ ok: false, description, error_code: code });
  if (token !== TOKEN) return fail(401, 'Unauthorized');
  if (method === 'getUpdates') {
    const next = bot.incoming.shift();
    return next ? { ok: true, result: { event_name: 'message.text.received', message: next } } : fail(408, 'Request timeout');
  }
  if (bot.error) return fail(bot.error, 'lỗi giả');
  bot.sent.push(body);
  return { ok: true, result: { message_id: 'x', date: 0 } };
}

const passed = [];
let relayDown = false;
const forward = relay({
  key: KEY,
  async send(url, { headers, body }) {
    if (new URL(url).hostname === 'bot-api.zaloplatforms.com') {
      return Response.json(answerZalo(url, JSON.parse(body)));
    }
    passed.push({ url, headers, raw: body });
    return new Response('', { status: 201 });
  },
});

let h;
before(async () => {
  h = await startAll({
    servers: {
      'relay.test': (req, res) => (relayDown ? req.socket.destroy() : forward(req, res)),
      'bot-api.zaloplatforms.com': async (req, res) => {
        const parts = [];
        for await (const part of req) parts.push(part);
        res.end(JSON.stringify(answerZalo(req.url, JSON.parse(Buffer.concat(parts)))));
      },
    },
  });
  h.app.invites = [invite(HEART)];
  await h.settings.evaluate(() => (document.getElementById('phones').open = true));
});
after(() => h?.stop());
beforeEach(() => {
  bot.sent.length = 0;
  passed.length = 0;
});

const notice = (id, text) =>
  h.settings.waitForFunction(([id, text]) => document.getElementById(id).textContent.includes(text), [id, text]);

const said = (text, name) => ({
  from: { id: name, display_name: name, is_bot: false },
  chat: { id: `chat-${name}`, chat_type: 'PRIVATE' },
  text,
});

test('Zalo: chỉ nối với người nhắn đúng số đang hiện trên máy', async () => {
  await h.settings.fill('#token', '123456:sai');
  await h.settings.click('#zalo button[type=submit]');
  await notice('zalo-notice', 'mã bot (token) không đúng');

  await h.settings.fill('#token', TOKEN);
  await h.settings.click('#zalo button[type=submit]');
  await notice('zalo-notice', 'nhắn cho bot:');
  const number = (await h.settings.textContent('#zalo-notice')).match(/\d{6}$/)[0];
  bot.incoming.push(said('Xin chào', 'Người lạ'), said(number, 'An'));
  await notice('zalo-notice', 'Đã kết nối Zalo An');
  const { devices } = await h.store();
  assert.deepEqual(devices.map((d) => [d.kind, d.name, d.chatId, d.status]), [['zalo', 'Zalo An', 'chat-An', 'ok']]);
  assert.match(bot.sent[0].text, /^Đã kết nối với máy khoa/);
});

test('Zalo: nhận phiếu mới, không có tên hay mã hồ sơ', async () => {
  await h.startWatching();
  await h.scan();
  bot.sent.length = 0;
  const secret = invite({ time: '10:44', from: 'Thận', ...HEART });
  h.app.invites.push(secret);
  await h.scan();
  assert.equal(bot.sent.length, 1);
  assert.equal(bot.sent[0].chat_id, 'chat-An');
  assert.match(bot.sent[0].text, /Hội chẩn tại Thận[\s\S]*10:44/);
  assert.ok(!bot.sent[0].text.includes(secret.name) && !bot.sent[0].text.includes(secret.mhs));
});

test('trạm chuyển tiếp: sai khóa thì không dùng, đúng khóa thì điện thoại nhận được', async () => {
  h.pushDown = true; // Mạng bệnh viện chặn Google.
  assert.match(await h.pair(undefined, 'Đã lưu, nhưng'), /cả Apple lẫn Google/);

  await h.settings.fill('#relay-url', 'https://relay.test/');
  await h.settings.fill('#relay-key', 'sai');
  await h.settings.click('#relay button[type=submit]');
  await notice('relay-notice', 'khóa của trạm chuyển tiếp không đúng');
  assert.equal((await h.store()).config.relay, null);

  await h.settings.fill('#relay-key', KEY);
  await h.settings.click('#relay button[type=submit]');
  await notice('relay-notice', 'Đã dùng trạm');
  await h.pair();
  assert.equal(passed.at(-1).url, h.phone.endpoint);
  assert.ok(!passed.at(-1).raw.includes('máy khoa'), 'trạm chỉ thấy bản đã mã hóa');
  assert.equal(h.phone.decrypt(passed.at(-1).raw).title, 'Đã kết nối với máy khoa');
  assert.ok(h.phone.checkVapid(passed.at(-1).headers.Authorization).valid);
});

test('trạm tắt: giữ tin lại, trạm chạy lại thì gửi bù cả hai nơi', async () => {
  relayDown = true;
  h.app.invites.push(invite({ time: '11:11', from: 'Huyết học', ...HEART }));
  await h.scan();
  assert.equal((await h.store()).outbox.length, 1);
  await assert.rejects(h.command('testDevice', (await h.store()).devices[0].id), /không tới được trạm chuyển tiếp relay\.test/);
  relayDown = false;
  await h.scan();
  assert.equal((await h.store()).outbox.length, 0);
  assert.equal(h.phone.decrypt(passed.at(-1).raw).title, 'Hội chẩn tại Huyết học');
  assert.match(bot.sent.at(-1).text, /Huyết học/);
});

test('người dùng chặn bot: đánh dấu và thôi gửi; bỏ trạm thì gửi thẳng lại', async () => {
  bot.error = 422;
  const { id } = (await h.store()).devices.find((d) => d.kind === 'zalo');
  await assert.rejects(h.command('testDevice', id), /Bot không còn nhắn được/);
  bot.error = null;
  await h.settings.click('#relay-off');
  await notice('relay-notice', 'Đã bỏ trạm');
  h.pushDown = false;
  h.app.invites.push(invite({ time: '12:00', from: 'Bỏng', ...HEART }));
  await h.scan();
  assert.equal(bot.sent.length, 0);
  assert.equal(passed.length, 0);
  assert.deepEqual(h.titles(), ['Hội chẩn tại Bỏng']);
});
