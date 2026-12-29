/**
 * Trạm chuyển tiếp: nhận tin từ tiện ích trên máy khoa rồi gửi tiếp tới Apple / Google / Zalo.
 * Máy khoa nhờ vậy chỉ cần liên lạc với một địa chỉ. Trạm không lưu gì; nhật ký chỉ ghi tên máy chủ và mã trả lời.
 * Tin gửi tới điện thoại đã mã hóa từ máy khoa, trạm không đọc được; tin gửi tới Zalo thì không mã hóa đầu cuối.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { isPushServiceUrl } from '../extension/lib/webpush.js';

const MAX_BYTES = 16 * 1024;
const HEADERS = ['Authorization', 'Content-Encoding', 'Content-Type', 'TTL', 'Urgency'];

/** Chỉ chuyển tới dịch vụ đẩy và hai lệnh Zalo mà tiện ích dùng, để lộ khóa cũng không thành proxy mở. */
export const isAllowed = (url) =>
  isPushServiceUrl(url) ||
  /^https:\/\/bot-api\.zaloplatforms\.com\/bot[\w:.~-]+\/(sendMessage|getUpdates)$/.test(url);

const digest = (s) => createHash('sha256').update(s).digest();

async function readJson(req) {
  const parts = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > MAX_BYTES) return null;
    parts.push(part);
  }
  try {
    return JSON.parse(Buffer.concat(parts).toString());
  } catch {
    return null;
  }
}

/** `send` thay được khi kiểm thử. */
export function relay({ key, send = fetch }) {
  const expected = digest(`Bearer ${key}`);

  async function forward({ url, headers, body }) {
    const kept = HEADERS.filter((name) => typeof headers?.[name] === 'string').map((name) => [name, headers[name]]);
    try {
      const res = await send(url, {
        method: 'POST',
        headers: Object.fromEntries(kept),
        body: Buffer.from(body, 'base64url'),
        redirect: 'manual',
        signal: AbortSignal.timeout(20_000),
      });
      return { status: res.status, text: await res.text() };
    } catch {
      return { status: 0 };
    }
  }

  return async (req, res) => {
    const reply = (code, data) =>
      res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(data));
    if (req.method === 'GET') {
      // Để mở thử bằng Chrome trên máy khoa: thấy dòng này là mạng cho qua.
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Trạm chuyển tiếp báo hội chẩn đang chạy.');
      return;
    }
    if (!timingSafeEqual(digest(req.headers.authorization ?? ''), expected)) return reply(401, { error: 'sai khóa' });
    if (req.url === '/check') return reply(200, { status: 200 });
    const data = req.url === '/send' ? await readJson(req) : null;
    if (typeof data?.url !== 'string' || typeof data.body !== 'string') return reply(400, { error: 'yêu cầu không hợp lệ' });
    if (!isAllowed(data.url)) return reply(403, { error: 'không chuyển tới địa chỉ này' });
    const answer = await forward(data);
    // Không ghi cả địa chỉ: trong đó có mã bot Zalo hoặc mã của điện thoại.
    console.log(new URL(data.url).hostname, answer.status);
    return reply(200, answer);
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const key = process.env.RELAY_KEY ?? '';
  if (key.length < 20) {
    console.error('Thiếu RELAY_KEY (ít nhất 20 ký tự).');
    process.exit(1);
  }
  http.createServer(relay({ key })).listen(process.env.PORT ?? 10000, '0.0.0.0');
}
