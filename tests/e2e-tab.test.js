/** Tab theo dõi: người khác dùng, đóng nhầm, mất mạng, chuông. */
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { invite } from './fake-webapp.js';
import { HEART, startAll } from './harness.js';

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
});

test('chuông có số mà bảng không có phiếu: vẫn báo', async () => {
  h.app.bell = 50;
  await h.scan();
  assert.equal(h.inbox.length, 0);
  await h.scan();
  assert.match(h.read()[0].body, /Chuông webapp báo 50 phiếu/);
  h.app.bell = null;
});

test('có người đang dùng tab theo dõi: không tải lại trang của họ', async () => {
  const tab = h.watchedTab();
  await h.scan();
  const loads = h.app.loads;
  await tab.mouse.click(5, 5);
  await h.scan();
  assert.equal(h.app.loads, loads);
  assert.equal((await h.store()).health.state, 'ok');
  assert.match(await tab.locator('#hc-watch-banner').textContent(), /Xin đừng đóng/);
  await tab.reload();
});

test('dùng tab theo dõi lâu: nhường tab đó, mở tab khác và không sót phiếu ở trang sau', async () => {
  await h.scan();
  const mine = h.watchedTab();
  h.app.invites = [...Array.from({ length: 4 }, () => invite()), invite({ time: '11:49', from: 'Sơ sinh', ...HEART })];
  await mine.mouse.click(5, 5);
  await h.scan();
  assert.equal(h.inbox.length, 0, 'mới dùng thì chờ, chưa giành tab');
  await h.settings.evaluate(() => chrome.storage.session.set({ lastFull: Date.now() - 4 * 60_000 }));
  await mine.mouse.click(5, 5);
  await h.scan();
  assert.match(h.read()[0].title, /Sơ sinh/);
  assert.equal(await mine.locator('#hc-watch-banner').count(), 0);
  const tabs = await h.settings.evaluate(() => chrome.tabs.query({ url: 'http://giaoban.test/*' }));
  assert.deepEqual(tabs.map((t) => t.pinned).sort(), [false, true]);
  const { health } = await h.store();
  assert.deepEqual([health.rows, health.total, health.pending], [5, 5, 1]);
  await mine.close();
});

test('địa chỉ dán vào còn bộ lọc và mã hồ sơ: bỏ đi, chỉ giữ địa chỉ trang', async () => {
  await h.command('saveConfig', { url: 'http://giaoban.test/briefing/consultations?invitedDept=X&keyword=0000012' });
  assert.equal((await h.store()).config.url, 'http://giaoban.test/briefing/consultations');
});

test('đóng nhầm tab theo dõi: tự mở lại', async () => {
  await h.watchedTab().close();
  await h.scan();
  assert.ok(h.watchedTab());
  assert.equal((await h.store()).health.state, 'ok');
});

test('webapp sập hoặc mất mạng nội bộ: ghi nhận, có lại thì tự chạy tiếp', async () => {
  h.app.down = true;
  await h.settings.evaluate(() => chrome.storage.session.get('tabId').then(({ tabId }) => chrome.tabs.reload(tabId)));
  await h.scan();
  assert.equal((await h.store()).health.state, 'unreachable');
  h.app.down = false;
  await h.scan();
  assert.equal((await h.store()).health.state, 'ok');
});
