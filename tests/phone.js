/** Điện thoại giả: tạo mã kết nối và giải mã tin nhận được, viết độc lập với extension để kiểm chéo. */
import crypto from 'node:crypto';

const b64u = (b) => Buffer.from(b).toString('base64url');

export function makePhone(endpoint = `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID()}`) {
  const ecdh = crypto.createECDH('prime256v1');
  const p256dh = ecdh.generateKeys();
  const auth = crypto.randomBytes(16);
  const vapid = crypto.createECDH('prime256v1');
  const vapidPublic = vapid.generateKeys();
  const fields = [endpoint, b64u(p256dh), b64u(auth), b64u(vapidPublic), b64u(vapid.getPrivateKey()), 'https://phone.example'];
  return {
    endpoint,
    code: `HC1-${b64u(JSON.stringify(fields))}`,
    decrypt: (body) => decrypt(body, ecdh, auth),
    checkVapid(header) {
      const [, jwt, k] = header.match(/^vapid t=([^,]+), k=(.+)$/);
      const [head, claims, sig] = jwt.split('.');
      const x = vapidPublic.subarray(1, 33);
      const y = vapidPublic.subarray(33);
      const key = crypto.createPublicKey({
        key: { kty: 'EC', crv: 'P-256', x: b64u(x), y: b64u(y) },
        format: 'jwk',
      });
      const valid = crypto.verify(
        'sha256',
        Buffer.from(`${head}.${claims}`),
        { key, dsaEncoding: 'ieee-p1363' },
        Buffer.from(sig, 'base64url'),
      );
      return { valid, k, expectedK: b64u(vapidPublic), claims: JSON.parse(Buffer.from(claims, 'base64url')) };
    },
  };
}

function decrypt(body, ecdh, auth) {
  const salt = body.subarray(0, 16);
  const idLength = body[20];
  const sender = body.subarray(21, 21 + idLength);
  const sealed = body.subarray(21 + idLength);
  const hkdf = (s, ikm, info, n) => Buffer.from(crypto.hkdfSync('sha256', ikm, s, info, n));
  const info = Buffer.concat([Buffer.from('WebPush: info\0'), ecdh.getPublicKey(), sender]);
  const ikm = hkdf(auth, ecdh.computeSecret(sender), info, 32);
  const key = hkdf(salt, ikm, 'Content-Encoding: aes128gcm\0', 16);
  const nonce = hkdf(salt, ikm, 'Content-Encoding: nonce\0', 12);
  const open = crypto.createDecipheriv('aes-128-gcm', key, nonce);
  open.setAuthTag(sealed.subarray(-16));
  const plain = Buffer.concat([open.update(sealed.subarray(0, -16)), open.final()]);
  if (plain.at(-1) !== 2) throw new Error('Thiếu dấu kết thúc bản ghi');
  return JSON.parse(plain.subarray(0, -1).toString());
}
