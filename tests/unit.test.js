import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { encrypt, fromB64u, isPushServiceUrl, parsePairingCode, PUSH_ORIGINS, toB64u, vapidHeader } from '../extension/lib/webpush.js';
import { alertsTitle, caseAlert, caseMessages, checkBell, compare, MAX_SEPARATE, settleUrgency, toastText } from '../extension/lib/watch.js';
import { makePhone } from './phone.js';

const HOUR = 3_600_000;
const row = (key, over = {}) => ({
  key: key.padEnd(43, '_'),
  inviter: 'Hồi sức Ngoại',
  invited: [{ name: 'Tim mạch', id: 'tim mạch', done: false }],
  date: '2030-01-15',
  time: '06:51',
  urgent: false,
  ...over,
});

test('mã hóa đúng bộ số mẫu của RFC 8291', async () => {
  const pub = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8';
  const jwk = {
    kty: 'EC',
    crv: 'P-256',
    x: toB64u(fromB64u(pub).slice(1, 33)),
    y: toB64u(fromB64u(pub).slice(33)),
    ext: true,
  };
  const curve = { name: 'ECDH', namedCurve: 'P-256' };
  const keys = {
    publicKey: await crypto.subtle.importKey('jwk', jwk, curve, true, []),
    privateKey: await crypto.subtle.importKey(
      'jwk',
      { ...jwk, d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw' },
      curve,
      true,
      ['deriveBits'],
    ),
  };
  const body = await encrypt(
    'When I grow up, I want to be a watermelon',
    'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
    'BTBZMqHH6r4Tts7J_aSIgg',
    { keys, salt: fromB64u('DGv6ra1nlYgDCS1FRnbzlw') },
  );
  assert.equal(
    toB64u(body),
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
  );
});

test('điện thoại giải mã được và chữ ký VAPID hợp lệ', async () => {
  const phone = makePhone('https://web.push.apple.com/abc');
  const device = parsePairingCode(phone.code);
  const body = await encrypt(JSON.stringify({ title: 'Hội chẩn tại Cấp cứu' }), device.p256dh, device.auth);
  assert.deepEqual(phone.decrypt(Buffer.from(body)), { title: 'Hội chẩn tại Cấp cứu' });
  const { valid, k, expectedK, claims } = phone.checkVapid(await vapidHeader(device));
  assert.ok(valid);
  assert.equal(k, expectedK);
  assert.equal(claims.aud, 'https://web.push.apple.com');
  assert.ok(claims.exp - Date.now() / 1000 < 24 * 3600);
});

test('mã kết nối: chấp nhận xuống dòng và chữ thừa, từ chối mã cụt và địa chỉ lạ', () => {
  const phone = makePhone();
  const wrapped = `Mã của mình đây:\n${phone.code.replace(/(.{40})/g, '$1\n')}`;
  assert.equal(parsePairingCode(wrapped).endpoint, phone.endpoint);
  assert.throws(() => parsePairingCode(phone.code.slice(0, 200)), /cắt/);
  assert.throws(() => parsePairingCode('xin chào'), /HC1-/);
  assert.throws(() => parsePairingCode(makePhone('https://evil.example/x').code), /Apple hay Google/);
  assert.ok(isPushServiceUrl('https://jmt17.google.com/fcm/send/x'));
  assert.ok(!isPushServiceUrl('https://google.com/x'));
  assert.ok(!isPushServiceUrl('http://fcm.googleapis.com/x'));
  assert.ok(!isPushServiceUrl('https://fcm.googleapis.com.evil.example/x'));
});

test('chỉ báo đúng khoa, không nhầm khoa có tên gần giống', () => {
  const other = [{ name: 'Ngoại Lồng ngực – Tim mạch', id: 'ngoại lồng ngực-tim mạch', done: false }];
  const { fresh, mine } = compare({}, [row('a'), row('b', { invited: other })], 'Khoa Tim Mạch', 0);
  assert.deepEqual(fresh.map((r) => r.key[0]), ['a']);
  assert.equal(mine, 1);
});

test('mỗi phiếu báo một lần; chuyển thành khẩn thì báo lại; đã hội chẩn thì thôi', () => {
  const first = compare({}, [row('a')], 'Tim mạch', 0);
  assert.equal(first.fresh.length, 1);
  assert.equal(compare(first.seen, [row('a')], 'Tim mạch', 1).fresh.length, 0);
  const urgent = compare(first.seen, [row('a', { urgent: true })], 'Tim mạch', 1);
  assert.equal(urgent.fresh[0].upgraded, true);
  assert.match(caseMessages(urgent.fresh, 'Tim mạch')[0].body, /vừa chuyển thành ca KHẨN/);
  assert.equal(compare(urgent.seen, [row('a', { urgent: true })], 'Tim mạch', 2).fresh.length, 0);
  // Có lúc không đọc rõ mức khẩn cũng không quên là đã báo khẩn.
  const unsure = compare(urgent.seen, [row('a', { urgent: null })], 'Tim mạch', 3);
  assert.equal(compare(unsure.seen, [row('a', { urgent: true })], 'Tim mạch', 4).fresh.length, 0);
  const done = [{ name: 'Tim mạch', id: 'tim mạch', done: true }];
  assert.equal(compare({}, [row('c', { invited: done })], 'Tim mạch', 0).fresh.length, 0);
  assert.deepEqual(compare(first.seen, [], 'Tim mạch', 200 * HOUR).seen, {});
});

test('chỉ ghi "không khẩn" khi khớp với ô thống kê Ca khẩn', () => {
  const urgencies = (rows, total) => settleUrgency(rows, total).map((r) => r.urgent);
  assert.deepEqual(urgencies([row('a'), row('b')], 0), [false, false]);
  assert.deepEqual(urgencies([row('a', { urgent: true }), row('b')], 1), [true, false]);
  assert.deepEqual(urgencies([row('a'), row('b')], 1), [null, null]);
  assert.deepEqual(urgencies([row('a')], null), [null]);
});

test('nội dung có khoa mời, giờ, mức khẩn', () => {
  const [normal] = caseMessages([row('a')], 'Tim mạch');
  assert.equal(normal.title, 'Hội chẩn tại Hồi sức Ngoại');
  assert.equal(normal.body, 'Khoa Tim mạch được mời lúc 06:51 ngày 15/01. Không khẩn.');
  const [urgent] = caseMessages([row('a', { urgent: true })], 'Tim mạch');
  assert.match(urgent.title, /KHẨN/);
  const many = Array.from({ length: MAX_SEPARATE + 1 }, (_, i) => row(`k${i}`, { urgent: i === 5 }));
  const merged = caseMessages(many, 'Tim mạch');
  assert.equal(merged.length, 1);
  assert.match(merged[0].title, /1 KHẨN, 6 phiếu/);
  assert.equal(merged[0].items[0].urgent, true);
});

test('chuông: báo khi bảng thiếu phiếu, không báo nhầm khi hai chỗ cập nhật lệch nhau', () => {
  const none = { fresh: [], pending: 0 };
  let s = { told: 0, seen: 0, day: '' };
  const step = (count, result, ok = true, day = 'T2') => {
    const r = checkBell(s, count, result, ok, day);
    s = r.bell;
    return r.alert;
  };
  assert.deepEqual([step(1, none), step(1, none), step(1, none)], [false, true, false]);
  // Phiếu mới vào bảng trước, chuông lên số sau.
  assert.equal(step(1, { fresh: [1], pending: 1 }), false);
  assert.deepEqual([step(2, { fresh: [], pending: 1 }), step(2, { fresh: [], pending: 1 })], [false, false]);
  // Sang ngày mới, phiếu tồn của hôm qua không bị báo lại.
  assert.deepEqual([step(2, none, true, 'T3'), step(2, none, true, 'T3')], [false, false]);
  assert.equal(step(null, none), false);
});

test('bản cài mặc định không có quyền liên lạc với máy chủ nào', () => {
  const manifest = JSON.parse(fs.readFileSync(new URL('../extension/manifest.json', import.meta.url)));
  assert.equal(manifest.host_permissions, undefined);
  assert.ok(PUSH_ORIGINS.every((o) => isPushServiceUrl(o.replace('*.', 'a.').replace('*', 'x'))));
});

test('thông báo của Windows: ca khẩn trước, quá 3 phiếu thì ghi còn bao nhiêu', () => {
  const alerts = ['08:00', '09:00', '10:00', '11:00'].map((time, i) => caseAlert(row(time, { time, urgent: i === 0 }), i));
  assert.equal(alertsTitle(alerts, 'Tim mạch'), '1 ca KHẨN. Khoa Tim mạch có 4 phiếu mời hội chẩn');
  assert.equal(toastText(alerts), '08:00 Hồi sức Ngoại (KHẨN)\n11:00 Hồi sức Ngoại\n10:00 Hồi sức Ngoại\nvà 1 phiếu khác');
});
