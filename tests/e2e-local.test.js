/** Báo ngay trên máy khoa: cửa sổ nổi, chuông, bấm "Đã nhận". Không có điện thoại nào. */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { invite } from './fake-webapp.js';
import { HEART, startAll } from './harness.js';

let h;
before(async () => {
  h = await startAll();
  h.app.invites = [invite(), invite({ to: ['Ngoại Lồng ngực – Tim mạch'] }), invite({ time: '06:51', ...HEART })];
  await h.startWatching({ local: true });
});
after(() => h?.stop());

const popup = () => h.context.pages().find((p) => p.url().endsWith('/alert.html'));
async function openPopup() {
  const deadline = Date.now() + 10_000;
  while (!popup() && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
  assert.ok(popup(), 'phải có cửa sổ nổi');
  await popup().waitForSelector('#alerts li');
  return popup();
}
const rows = async (page) => (await page.locator('#alerts li').allInnerTexts()).map((t) => t.replace(/\s+/g, ' '));
/** Hỏi trang phát chuông mà không làm đổi trạng thái của nó. */
const sound = () =>
  h.settings.evaluate(async () => {
    const [page] = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
    return page ? chrome.runtime.sendMessage({ to: 'sound', ask: true }) : null;
  });

const toast = () => h.settings.evaluate(async () => Object.keys(await chrome.notifications.getAll()));

test('phiếu mới: hiện cửa sổ nổi và kêu một lần; bấm Đã nhận thì đóng', async () => {
  const page = await openPopup();
  const [only, ...others] = await rows(page);
  assert.match(only, /^06:51 Hồi sức Ngoại Không khẩn, mời ngày \d\d\/\d\d Đã nhận$/);
  assert.equal(others.length, 0);
  assert.equal(await page.textContent('#title'), 'Khoa Tim mạch có 1 phiếu mời hội chẩn');
  assert.equal((await toast()).length, 1, 'có thêm thông báo của Windows');
  const { played, looping, state } = await sound();
  assert.deepEqual({ played, looping, state }, { played: 1, looping: false, state: 'running' });
  await Promise.all([page.waitForEvent('close'), page.click('#alerts button')]);
  assert.equal((await h.store()).alerts.length, 0);
  assert.deepEqual(await toast(), []);
  await h.settings.waitForFunction(() => /Đã nhận trên máy khoa lúc/.test(document.getElementById('log').textContent));
  await h.scan();
  assert.equal(popup(), undefined, 'không báo lại phiếu đã nhận');
});

test('ca khẩn: kêu lặp lại; đóng bằng dấu X thì mở lại; bấm Đã nhận mới tắt', async () => {
  h.app.invites.push(invite({ time: '09:30', from: 'Cấp cứu', urgent: true, ...HEART }));
  await h.scan();
  const page = await openPopup();
  assert.match(await page.textContent('#title'), /1 ca KHẨN/);
  assert.equal((await sound()).looping, true);
  await page.close();
  assert.equal((await sound()).looping, true, 'đóng cửa sổ chưa phải là đã nhận');
  await h.scan();
  const again = await openPopup();
  await Promise.all([again.waitForEvent('close'), again.click('#alerts button')]);
  assert.equal((await sound())?.looping ?? false, false);
});

test('bấm "Đã nhận" ngay trên thông báo của Windows', async () => {
  h.app.invites.push(invite({ time: '09:45', from: 'Thận', ...HEART }));
  await h.scan();
  const page = await openPopup();
  await Promise.all([page.waitForEvent('close'), h.worker().evaluate(() => chrome.notifications.onButtonClicked.dispatch('bất kỳ', 1))]);
  assert.equal((await h.store()).alerts.length, 0);
  assert.deepEqual(await toast(), []);
});

/** Số lần kêu trong lúc làm một việc. Chrome tự đóng trang phát chuông khi im lặng 30 giây nên phải đếm từ trang mới. */
async function chimes(action) {
  await h.worker().evaluate(() => chrome.offscreen.closeDocument().catch(() => undefined));
  await action();
  return (await sound())?.played ?? 0;
}

test('ca thường chưa ai nhận: 15 phút kêu lại và hiện thông báo mới; nhận rồi thì thôi', async () => {
  const minutesLater = (n) =>
    h.settings.evaluate(async (ms) => {
      const { rungAt } = await chrome.storage.session.get('rungAt');
      await chrome.storage.session.set({ rungAt: rungAt - ms });
    }, n * 60_000);
  h.app.invites.push(invite({ time: '09:50', from: 'Tiêu hóa', ...HEART }));
  assert.equal(await chimes(h.scan), 1);
  const page = await openPopup();
  const first = await toast();
  await page.close();
  await minutesLater(14);
  assert.equal(await chimes(h.scan), 0, 'mở lại cửa sổ nhưng chưa kêu');
  await openPopup();
  assert.deepEqual(await toast(), first);
  await minutesLater(1);
  assert.equal(await chimes(h.scan), 1);
  const second = await toast();
  assert.equal(second.length, 1);
  assert.notDeepEqual(second, first, 'mã mới thì Windows mới bật thông báo lên lại');
  assert.equal(await chimes(h.scan), 0, 'không kêu lại ngay lượt sau');
  const again = await openPopup();
  await Promise.all([again.waitForEvent('close'), again.click('#alerts button')]);
  await minutesLater(20);
  assert.equal(await chimes(h.scan), 0);
  assert.equal(popup(), undefined);
});

test('nhiều phiếu cùng lúc: một cửa sổ, ca khẩn đứng đầu; đã hội chẩn thì tự biến mất', async () => {
  const answered = invite({ time: '10:00', from: 'Sơ sinh', ...HEART });
  h.app.invites.push(answered, invite({ time: '10:05', from: 'Hồi sức Tim', urgent: true, ...HEART }));
  await h.scan();
  const page = await openPopup();
  assert.deepEqual((await rows(page)).map((r) => r.slice(0, 5)), ['10:05', '10:00']);
  assert.equal(h.context.pages().filter((p) => p.url().endsWith('/alert.html')).length, 1);
  const everything = JSON.stringify([await page.innerText('body'), await h.store()]);
  for (const i of h.app.invites) assert.ok(!everything.includes(i.mhs) && !everything.includes(i.name));
  answered.done = ['Tim mạch'];
  await h.scan();
  assert.deepEqual((await rows(page)).map((r) => r.slice(0, 5)), ['10:05']);
  await Promise.all([page.waitForEvent('close'), page.click('#alerts button')]);
});

test('webapp đăng xuất: nhắc ngay trên máy; đăng nhập lại thì tự tắt', async () => {
  h.app.loggedIn = false;
  await h.scan();
  assert.equal(popup(), undefined, 'chưa nhắc ngay, phòng khi chỉ chập chờn');
  await h.settings.evaluate(async () => {
    const { health } = await chrome.storage.local.get('health');
    await chrome.storage.local.set({ health: { ...health, failingSince: health.failingSince - 4 * 60_000 } });
  });
  await h.scan();
  const page = await openPopup();
  assert.match((await rows(page))[0], /Webapp đã đăng xuất\. Cần đăng nhập lại/);
  h.app.loggedIn = true;
  await Promise.all([page.waitForEvent('close'), h.scan()]);
  assert.equal((await h.store()).health.state, 'ok');
});

test('nút thử chuông; tắt theo dõi thì đóng hết; không gửi gì ra ngoài', async () => {
  await h.settings.click('#test-urgent');
  const page = await openPopup();
  assert.match((await rows(page))[0], /không phải ca thật/);
  assert.equal((await sound()).looping, true);
  await Promise.all([page.waitForEvent('close'), h.settings.click('#stop')]);
  assert.equal((await sound())?.looping ?? false, false);
  assert.equal(h.inbox.length, 0);
  assert.equal((await h.store()).outbox.length, 0);
});

test('không ai bấm gì, chỉ còn cửa sổ app: tới giờ tự đọc và báo phiếu mới', async () => {
  await h.command('saveConfig', { enabled: true });
  await h.scan();
  // Webapp cài dạng app chạy trong cửa sổ riêng; ở đây thay bằng cửa sổ kiểu popup. Đóng cả trang cài đặt và tab theo dõi.
  await h.worker().evaluate(async () => {
    await chrome.windows.create({ url: 'http://giaoban.test/briefing/consultations', type: 'popup' });
    for (const w of await chrome.windows.getAll({ windowTypes: ['normal'] })) await chrome.windows.remove(w.id);
  });
  h.app.invites.push(invite({ time: '11:49', from: 'Nội tiết', urgent: true, ...HEART }));
  await h.worker().evaluate(() => chrome.alarms.create('scan', { delayInMinutes: 0.02, periodInMinutes: 1 }));
  const deadline = Date.now() + 40_000;
  while (!popup() && Date.now() < deadline) await new Promise((r) => setTimeout(r, 200));
  assert.match((await rows(await openPopup()))[0], /^11:49 Nội tiết Ca KHẨN/);
});
