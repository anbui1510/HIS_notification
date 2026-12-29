/** Đọc phiếu và nội dung thông báo. */
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { invite } from './fake-webapp.js';
import { HEART, startAll } from './harness.js';

let h;
before(async () => {
  h = await startAll();
});
after(() => h?.stop());
beforeEach(() => {
  h.inbox.length = 0;
  h.pushStatus = 201;
});

test('kết nối điện thoại rồi bắt đầu theo dõi từ trang cài đặt', async () => {
  h.app.invites = [
    invite(),
    invite({ to: ['Ngoại Lồng ngực – Tim mạch'] }),
    invite({ time: '07:05', to: ['Tim mạch'], done: ['Tim mạch'] }),
    invite({ time: '08:15', from: 'Cấp cứu', to: ['Dược', 'Tim mạch'], done: ['Dược'] }),
  ];
  await h.pair();
  assert.equal(h.read()[0].title, 'Đã kết nối với máy khoa');
  const vapid = h.phone.checkVapid(h.inbox[0].headers.authorization);
  assert.ok(vapid.valid);
  assert.equal(h.inbox[0].headers['content-encoding'], 'aes128gcm');
  assert.equal(h.inbox[0].headers.urgency, 'high');
  h.inbox.length = 0;

  await h.startWatching();
  await h.scan();
  const messages = h.read();
  assert.deepEqual(messages.map((m) => [m.title, m.body.replace(/ ngày \d+\/\d+/, '')]), [
    ['Hội chẩn tại Cấp cứu', 'Khoa Tim mạch được mời lúc 08:15. Không khẩn.'],
  ]);
  const { health } = await h.store();
  assert.deepEqual([health.rows, health.total, health.mine, health.pending], [4, 4, 2, 1]);
});

test('phiếu mới, phiếu khẩn; không gửi và không lưu thông tin bệnh nhân', async () => {
  const urgent = invite({ time: '09:30', from: 'Hồi sức Tim', urgent: true, ...HEART });
  h.app.invites.push(urgent, invite({ time: '09:41', from: 'Sơ sinh', ...HEART }));
  await h.scan();
  assert.deepEqual(h.titles().sort(), ['Hội chẩn tại Sơ sinh', '🔴 KHẨN: Hội chẩn tại Hồi sức Tim'].sort());
  const everything = JSON.stringify([h.read(), await h.store()]);
  for (const i of h.app.invites) {
    assert.ok(!everything.includes(i.mhs), 'lộ mã hồ sơ');
    assert.ok(!everything.includes(i.name), 'lộ tên');
  }
  assert.ok(!/Chẩn đoán|Bệnh giả định|01-01-2020/.test(everything));
  h.inbox.length = 0;
  await h.scan();
  assert.equal(h.inbox.length, 0, 'không báo lặp');
});

test('webapp có ca khẩn nhưng không thấy nhãn trong bảng: ghi "chưa rõ", không ghi "không khẩn"', async () => {
  h.app.showUrgentTag = false;
  h.app.invites.push(invite({ time: '10:02', from: 'Ngoại Tổng hợp', urgent: true, ...HEART }));
  await h.scan();
  assert.match(h.read()[0].body, /Chưa rõ mức khẩn/);
  h.app.showUrgentTag = true;
  h.inbox.length = 0;
  await h.scan();
  assert.match(h.read()[0].body, /vừa chuyển thành ca KHẨN/);
});

test('giao diện không dùng <table> vẫn đọc được', async () => {
  h.app.layout = 'grid';
  h.app.invites.push(invite({ time: '10:20', from: 'Nội tổng hợp', to: ['Tai Mũi Họng', 'Tim mạch'] }));
  await h.scan();
  assert.deepEqual(h.titles(), ['Hội chẩn tại Nội tổng hợp']);
  h.app.layout = 'table';
});

test('tệp khung trang không còn chữ và số của bệnh nhân', async () => {
  const html = await h.command('sample');
  assert.match(html, /Khoa được mời:/);
  assert.match(html, /xxxx/);
  for (const i of h.app.invites) assert.ok(!html.includes(i.mhs) && !html.includes(i.name));
  assert.ok(!/GIẢ|Hồi sức|0000010/.test(html));
});
