/**
 * Gửi web push thẳng từ extension tới máy chủ đẩy của Apple / Google, không qua server trung gian.
 * Nội dung mã hóa đầu cuối theo RFC 8291 (aes128gcm), xác thực bằng VAPID (RFC 8292).
 */
const utf8 = (s) => new TextEncoder().encode(s);

export function fromB64u(s) {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

export function toB64u(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function concat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/**
 * Chỉ gửi tới dịch vụ đẩy của trình duyệt: danh sách của CHD Management v6, thêm máy chủ thử nghiệm
 * của Google (jmt17) mà một số bản Chrome / Chromium dùng thay cho fcm.googleapis.com.
 */
export function isPushServiceUrl(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return false;
  return (
    ['fcm.googleapis.com', 'jmt17.google.com'].includes(url.hostname) ||
    ['.push.apple.com', '.push.services.mozilla.com', '.notify.windows.com'].some((s) =>
      url.hostname.endsWith(s),
    )
  );
}

/** Chỉ xin các quyền này khi người dùng kết nối điện thoại; mặc định tiện ích không gọi ra ngoài. */
export const PUSH_ORIGINS = [
  'https://fcm.googleapis.com/*',
  'https://jmt17.google.com/*',
  'https://*.push.apple.com/*',
  'https://*.push.services.mozilla.com/*',
  'https://*.notify.windows.com/*',
];

async function hkdf(salt, ikm, info, length) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info },
    key,
    length * 8,
  );
  return new Uint8Array(bits);
}

const ECDH = { name: 'ECDH', namedCurve: 'P-256' };

/** `fixed` chỉ dùng khi kiểm thử với bộ số mẫu của RFC 8291. */
export async function encrypt(text, p256dh, auth, fixed = {}) {
  const phoneKey = fromB64u(p256dh);
  const salt = fixed.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const own = fixed.keys ?? (await crypto.subtle.generateKey(ECDH, true, ['deriveBits']));
  const ownPublic = new Uint8Array(await crypto.subtle.exportKey('raw', own.publicKey));
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'ECDH', public: await crypto.subtle.importKey('raw', phoneKey, ECDH, false, []) },
      own.privateKey,
      256,
    ),
  );
  const ikm = await hkdf(
    fromB64u(auth),
    shared,
    concat(utf8('WebPush: info\0'), phoneKey, ownPublic),
    32,
  );
  const cek = await hkdf(salt, ikm, utf8('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, utf8('Content-Encoding: nonce\0'), 12);
  const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const sealed = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: nonce },
      aes,
      concat(utf8(text), new Uint8Array([2])),
    ),
  );
  const recordSize = new Uint8Array([0, 0, 16, 0]);
  return concat(salt, recordSize, new Uint8Array([ownPublic.length]), ownPublic, sealed);
}

export async function vapidHeader(device, now = Date.now()) {
  const pub = fromB64u(device.vapidPublic);
  const key = await crypto.subtle.importKey(
    'jwk',
    {
      kty: 'EC',
      crv: 'P-256',
      x: toB64u(pub.slice(1, 33)),
      y: toB64u(pub.slice(33, 65)),
      d: device.vapidPrivate,
    },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
  const part = (o) => toB64u(utf8(JSON.stringify(o)));
  const claims = {
    aud: new URL(device.endpoint).origin,
    exp: Math.floor(now / 1000) + 12 * 60 * 60,
    sub: device.sub,
  };
  const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part(claims)}`;
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, utf8(unsigned));
  return `vapid t=${unsigned}.${toB64u(sig)}, k=${device.vapidPublic}`;
}

/**
 * Kết quả: `sent`; `gone` (điện thoại đã gỡ app / tắt thông báo, phải kết nối lại);
 * `rejected` (gửi lại cũng vô ích); `retry` (mất mạng hoặc máy chủ đẩy bận).
 */
export async function sendPush(device, payload) {
  let status = null;
  try {
    const body = await encrypt(JSON.stringify(payload), device.p256dh, device.auth);
    const res = await fetch(device.endpoint, {
      method: 'POST',
      headers: {
        Authorization: await vapidHeader(device),
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: String(12 * 60 * 60),
        Urgency: 'high',
      },
      body,
      credentials: 'omit',
      signal: AbortSignal.timeout(10_000),
    });
    status = res.status;
    if (res.ok) return { result: 'sent', status };
    if (status === 404 || status === 410) return { result: 'gone', status };
    if (status === 429 || status >= 500) return { result: 'retry', status };
    return { result: 'rejected', status };
  } catch {
    // Chrome chỉ báo "Failed to fetch" cho mọi lỗi mạng, nên ghi rõ máy chủ nào không tới được.
    return { result: 'retry', status, error: `không kết nối được tới ${new URL(device.endpoint).hostname}` };
  }
}

/** Máy chủ có trả lời hay không; trả lời mã lỗi vẫn là tới được. */
const canReach = (host) =>
  fetch(`https://${host}/`, { credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(6000) }).then(
    () => true,
    () => false,
  );

/** Nói rõ vì sao không gửi được, để biết cần sửa ở điện thoại hay nhờ mở mạng. */
export async function explainFailure(device) {
  const host = new URL(device.endpoint).hostname;
  if (device.status === 'gone') {
    return 'Điện thoại đã gỡ app hoặc tắt thông báo. Mở app trên điện thoại, lấy mã mới rồi kết nối lại.';
  }
  if (typeof device.detail === 'number') {
    return `Máy chủ ${host} trả lỗi ${device.detail}. Thử lại sau vài phút; nếu vẫn lỗi thì lấy mã mới trên điện thoại.`;
  }
  const other = host === 'web.push.apple.com' ? 'fcm.googleapis.com' : 'web.push.apple.com';
  const [own, elsewhere] = await Promise.all([canReach(host), canReach(other)]);
  if (own) return 'Mạng chập chờn: máy chủ đẩy vẫn tới được. Bấm “Gửi thử” lại.';
  if (elsewhere) {
    return `Mạng của máy tính này đang chặn ${host}. Nhờ phòng CNTT mở HTTPS (cổng 443) tới địa chỉ đó.`;
  }
  return `Máy tính này không tới được máy chủ đẩy của cả Apple lẫn Google: máy không có Internet hoặc bị mạng bệnh viện chặn. Nhờ phòng CNTT mở HTTPS (cổng 443) tới ${host}, hoặc cài tiện ích trên máy có Internet.`;
}

const PREFIX = 'HC1-';

/** Mã kết nối do app trên điện thoại tạo ra (docs/app.js, hàm pairingCode). */
export function parsePairingCode(raw) {
  const bad = (why) => {
    throw new Error(why);
  };
  const compact = String(raw).replace(/\s+/g, '');
  const at = compact.indexOf(PREFIX);
  if (at < 0) bad('Đây không phải mã kết nối. Mã bắt đầu bằng “HC1-”.');
  let fields;
  try {
    const code = compact.slice(at + PREFIX.length).match(/^[\w-]*/)[0];
    fields = JSON.parse(new TextDecoder().decode(fromB64u(code)));
  } catch {
    bad('Mã bị thiếu hoặc bị cắt. Trên điện thoại, bấm “Chép mã” rồi gửi lại cả đoạn.');
  }
  const [endpoint, p256dh, auth, vapidPublic, vapidPrivate, sub] = Array.isArray(fields) ? fields : [];
  const size = (s) => {
    try {
      return fromB64u(s).length;
    } catch {
      return -1;
    }
  };
  if (!isPushServiceUrl(endpoint)) bad('Mã này không trỏ tới dịch vụ thông báo của Apple hay Google.');
  if (size(p256dh) !== 65 || size(auth) !== 16 || size(vapidPublic) !== 65 || size(vapidPrivate) !== 32) {
    bad('Mã bị sai. Trên điện thoại, bấm “Chép mã” rồi gửi lại cả đoạn.');
  }
  if (!/^https:\/\//.test(sub ?? '')) bad('Mã bị sai: thiếu địa chỉ của app trên điện thoại.');
  return { endpoint, p256dh, auth, vapidPublic, vapidPrivate, sub };
}
