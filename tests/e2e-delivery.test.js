/** Gửi bù, điện thoại gỡ app, webapp đăng xuất. */
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { invite } from './fake-webapp.js';
import { HEART, startAll } from './harness.js';
import { makePhone } from './phone.js';

let h;
before(async () => {
  h = await startAll();
  h.app.invites = [invite(HEART)];
  await h.pair();
  await h.startWatching();
});
after(() => h?.stop());
beforeEach(() => {
  h.inbox.length = 0;
  h.pushStatus = 201;
  h.pushDown = false;
});

test('mạng chặn máy chủ đẩy: nói rõ địa chỉ cần mở', async () => {
  const iphone = makePhone('https://web.push.apple.com/abc');
  const blocked = await h.pair(iphone.code, 'Đã lưu điện thoại, nhưng');
  assert.match(blocked, /đang chặn web\.push\.apple\.com/);
  const id = (await h.store()).devices.find((d) => d.endpoint === iphone.endpoint).id;
  assert.match(await h.settings.textContent('#devices'), /không kết nối được tới web\.push\.apple\.com/);
  await h.command('removeDevice', id);

  h.pushDown = true;
  await assert.rejects(h.command('testDevice', (await h.store()).devices[0].id), /cả Apple lẫn Google.*mở HTTPS/);
  await h.settings.waitForFunction(() => document.getElementById('status-title').textContent === 'Không gửi được tới điện thoại');
  h.pushDown = false;
  await h.command('testDevice', (await h.store()).devices[0].id);
  await h.settings.waitForFunction(() => document.getElementById('status').dataset.tone === 'ok');
});

test('mất đường tới máy chủ đẩy: giữ lại rồi gửi bù', async () => {
  h.pushStatus = 503;
  h.app.invites.push(invite({ time: '10:44', from: 'Thận', ...HEART }));
  await h.scan();
  assert.equal((await h.store()).outbox.length, 1);
  h.pushStatus = 201;
  await h.scan();
  assert.deepEqual(h.titles(), ['Hội chẩn tại Thận']);
  assert.equal((await h.store()).outbox.length, 0);
});

test('webapp đăng xuất: báo sự cố một lần, đăng nhập lại thì báo đã chạy lại', async () => {
  const age = () =>
    h.settings.evaluate(async () => {
      const { health } = await chrome.storage.local.get('health');
      await chrome.storage.local.set({ health: { ...health, failingSince: health.failingSince - 4 * 60_000 } });
    });
  h.app.loggedIn = false;
  await h.scan();
  assert.equal((await h.store()).health.state, 'login');
  assert.equal(h.inbox.length, 0, 'chưa báo ngay, phòng khi chỉ chập chờn');
  await age();
  await h.scan();
  await h.scan();
  assert.deepEqual(h.titles(), ['⚠️ Tạm ngừng báo hội chẩn']);
  assert.match(h.read()[0].body, /đăng xuất/);
  await h.settings.waitForFunction(() => document.getElementById('status').dataset.tone === 'bad');

  h.inbox.length = 0;
  h.app.loggedIn = true;
  h.app.invites.push(invite({ time: '11:11', from: 'Huyết học', ...HEART }));
  await h.scan();
  assert.deepEqual(h.titles(), ['Hội chẩn tại Huyết học', 'Đã báo hội chẩn trở lại']);
  assert.equal((await h.store()).health.alerted, false);
});

test('điện thoại gỡ app: đánh dấu và thôi gửi', async () => {
  h.pushStatus = 410;
  await assert.rejects(h.command('testDevice', (await h.store()).devices[0].id));
  assert.equal((await h.store()).devices[0].status, 'gone');
  await h.settings.waitForFunction(() => /gỡ app/.test(document.getElementById('devices').textContent));
  h.pushStatus = 201;
  h.app.invites.push(invite({ time: '12:00', from: 'Bỏng', ...HEART }));
  await h.scan();
  assert.equal(h.inbox.length, 0);

  // Kết nối lại thì nhận bù phiếu vừa lỡ.
  await h.pair();
  await h.scan();
  assert.ok(h.read().some((m) => m.title === 'Hội chẩn tại Bỏng'));
  assert.equal((await h.store()).devices.length, 1);
});
