/** Đưa một tin tới điện thoại (web push) hoặc Zalo; đi thẳng, hoặc qua trạm chuyển tiếp (relay/server.js). */
import { PUSH_ORIGINS, pushRequest, pushResult, toB64u } from './webpush.js';

export const ZALO = 'https://bot-api.zaloplatforms.com';

const hostOf = (url) => new URL(url).hostname;
const originPattern = (url) => `https://${hostOf(url)}/*`;

/** Quyền cần xin. Có trạm chuyển tiếp thì tiện ích chỉ liên lạc với đúng địa chỉ của trạm. */
export const originsFor = (kind, relay) =>
  relay ? [originPattern(relay.url)] : kind === 'zalo' ? [originPattern(ZALO)] : PUSH_ORIGINS;

async function askRelay(relay, path, data) {
  const host = hostOf(relay.url);
  // Chrome tắt service worker nếu chờ một câu trả lời quá 30 giây.
  const res = await fetch(`${relay.url}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${relay.key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
    credentials: 'omit',
    signal: AbortSignal.timeout(25_000),
  }).catch(() => {
    throw new Error(`không tới được trạm chuyển tiếp ${host}; trạm vừa thức dậy thì đợi một phút, vẫn lỗi là mạng chặn địa chỉ này`);
  });
  const answer = await res.json().catch(() => null);
  if (answer && res.status === 401) throw new Error('khóa của trạm chuyển tiếp không đúng');
  // Trang chặn của mạng bệnh viện hay trang chờ của Render không phải JSON của trạm: không được coi là đã gửi.
  if (typeof answer?.status !== 'number') throw new Error(`${host} trả lời lạ, có thể trạm đang khởi động hoặc bị mạng chặn`);
  return answer;
}

export const checkRelay = (relay) => askRelay(relay, '/check', {});

async function post({ url, headers, body, timeout = 10_000 }, relay) {
  if (relay) {
    const answer = await askRelay(relay, '/send', { url, headers, body: toB64u(body) });
    if (!answer.status) throw new Error(`trạm chuyển tiếp không tới được ${hostOf(url)}`);
    return answer;
  }
  // Chrome chỉ báo "Failed to fetch" cho mọi lỗi mạng, nên ghi rõ máy chủ nào không tới được.
  try {
    const res = await fetch(url, { method: 'POST', headers, body, credentials: 'omit', signal: AbortSignal.timeout(timeout) });
    return { status: res.status, text: await res.text() };
  } catch {
    throw new Error(`không kết nối được tới ${hostOf(url)}`);
  }
}

/** Zalo Bot API. Khi lỗi, Zalo vẫn trả HTTP 200 kèm {"ok":false,"error_code":…}. */
export async function zalo(token, method, params, relay, timeout) {
  const { status, text } = await post(
    {
      url: `${ZALO}/bot${token}/${method}`,
      headers: { 'Content-Type': 'application/json' },
      body: new TextEncoder().encode(JSON.stringify(params)),
      timeout,
    },
    relay,
  );
  let answer;
  try {
    answer = JSON.parse(text);
  } catch {
    /* báo lỗi bên dưới */
  }
  if (typeof answer?.ok !== 'boolean') throw new Error(`${hostOf(ZALO)} trả lời lạ, có thể bị mạng chặn`);
  return { ok: answer.ok, result: answer.result, code: answer.error_code ?? status, description: answer.description };
}

/** Bảng mã lỗi: https://bot.zaloplatforms.com/docs/error-code/ */
export function zaloResult(code) {
  if (code === 410 || code === 422) return 'gone';
  return code === 403 || code === 408 || code >= 500 ? 'retry' : 'rejected';
}

const ZALO_ERRORS = {
  401: 'Mã bot (token) không đúng hoặc đã đổi. Gỡ rồi kết nối lại bằng mã mới.',
  429: 'Bot đã dùng hết số tin của tháng này.',
};

/**
 * Kết quả: `sent`; `gone` (đã gỡ app, tắt thông báo hoặc chặn bot, phải kết nối lại);
 * `rejected` (gửi lại cũng vô ích); `retry` (mất mạng hoặc máy chủ bận).
 */
export async function deliver(device, payload, relay) {
  try {
    if (device.kind === 'zalo') {
      const text = `${payload.title}\n${payload.body}`.slice(0, 2000);
      const { ok, code } = await zalo(device.token, 'sendMessage', { chat_id: device.chatId, text }, relay);
      return { result: ok ? 'sent' : zaloResult(code), status: code };
    }
    const { status } = await post(await pushRequest(device, payload), relay);
    return { result: pushResult(status), status };
  } catch (err) {
    return { result: 'retry', status: null, error: err.message };
  }
}

/** Máy chủ có trả lời hay không; trả lời mã lỗi vẫn là tới được. */
const canReach = (host) =>
  fetch(`https://${host}/`, { credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(6000) }).then(
    () => true,
    () => false,
  );

/** Nói rõ vì sao không gửi được, để biết cần sửa ở điện thoại hay nhờ mở mạng. */
export async function explainFailure(device, relay) {
  const isZalo = device.kind === 'zalo';
  const host = hostOf(isZalo ? ZALO : device.endpoint);
  if (device.status === 'gone') {
    return isZalo
      ? 'Bot không còn nhắn được cho người này. Gỡ rồi kết nối lại.'
      : 'Điện thoại đã gỡ app hoặc tắt thông báo. Mở app trên điện thoại, lấy mã mới rồi kết nối lại.';
  }
  if (typeof device.detail === 'number') {
    if (isZalo) return ZALO_ERRORS[device.detail] ?? `Zalo trả lỗi ${device.detail}. Thử lại sau vài phút.`;
    return `Máy chủ ${host} trả lỗi ${device.detail}. Thử lại sau vài phút; nếu vẫn lỗi thì lấy mã mới trên điện thoại.`;
  }
  if (relay) return `Lý do: ${device.detail}.`;
  const other = host === 'web.push.apple.com' ? 'fcm.googleapis.com' : 'web.push.apple.com';
  const [own, elsewhere] = await Promise.all([canReach(host), !isZalo && canReach(other)]);
  if (own) return 'Mạng chập chờn: máy chủ vẫn tới được. Bấm “Gửi thử” lại.';
  if (isZalo) return `Máy tính này không tới được ${host}: máy không có Internet hoặc mạng bệnh viện chặn địa chỉ đó.`;
  if (elsewhere) {
    return `Mạng của máy tính này đang chặn ${host}. Nhờ phòng CNTT mở HTTPS (cổng 443) tới địa chỉ đó.`;
  }
  return `Máy tính này không tới được máy chủ đẩy của cả Apple lẫn Google: máy không có Internet hoặc bị mạng bệnh viện chặn. Nhờ phòng CNTT mở HTTPS (cổng 443) tới ${host}, hoặc cài tiện ích trên máy có Internet.`;
}
