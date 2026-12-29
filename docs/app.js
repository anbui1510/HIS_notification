const $ = (id) => document.getElementById(id);
const pushSupported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const isIos =
  /iphone|ipad|ipod/i.test(navigator.userAgent) ||
  // iPad mới tự xưng là máy Mac.
  (/macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const isStandalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

const b64u = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const bytesOf = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** Mỗi điện thoại tự tạo cặp khóa VAPID của mình, nên không cần server giữ khóa chung. */
async function vapidKeys() {
  const saved = JSON.parse(localStorage.getItem('vapid') ?? 'null');
  if (saved) return saved;
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
  const keys = {
    publicKey: b64u(await crypto.subtle.exportKey('raw', pair.publicKey)),
    privateKey: (await crypto.subtle.exportKey('jwk', pair.privateKey)).d,
  };
  localStorage.setItem('vapid', JSON.stringify(keys));
  return keys;
}

async function subscription() {
  const registration = await navigator.serviceWorker.getRegistration('./');
  return (await registration?.pushManager.getSubscription()) ?? null;
}

/** Đọc ở extension/lib/webpush.js, hàm parsePairingCode. */
async function pairingCode(sub) {
  const { publicKey, privateKey } = await vapidKeys();
  const { endpoint, keys } = sub.toJSON();
  const fields = [endpoint, keys.p256dh, keys.auth, publicKey, privateKey, location.origin];
  return `HC1-${b64u(new TextEncoder().encode(JSON.stringify(fields)))}`;
}

async function enable() {
  // Phải hỏi ngay trong cú bấm, trình duyệt không cho hỏi sau đó.
  if ((await Notification.requestPermission()) !== 'granted') return;
  await navigator.serviceWorker.register('sw.js');
  const registration = await navigator.serviceWorker.ready;
  const { publicKey } = await vapidKeys();
  await (await registration.pushManager.getSubscription())?.unsubscribe();
  try {
    await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: bytesOf(publicKey),
    });
  } catch {
    throw new Error('Điện thoại chưa đăng ký được với dịch vụ thông báo. Kiểm tra mạng rồi bấm lại.');
  }
  localStorage.setItem('subscribedAt', String(Date.now()));
  localStorage.removeItem('paired');
}

async function disable() {
  if (!confirm('Tắt thông báo hội chẩn trên máy này? Muốn nhận lại thì phải gửi mã kết nối mới sang máy khoa.')) return;
  await (await subscription())?.unsubscribe();
  localStorage.removeItem('paired');
}

const day = (iso) => {
  const label = new Date(`${iso}T00:00`).toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'numeric' });
  return iso === isoDay(Date.now()) ? `Hôm nay, ${label.toLowerCase()}` : label;
};
const pad = (n) => String(n).padStart(2, '0');
function isoDay(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
const clock = (ms) => `${pad(new Date(ms).getHours())}:${pad(new Date(ms).getMinutes())}`;

function el(tag, text, className = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}

function renderHistory(history) {
  const rows = history.flatMap((entry) =>
    entry.items.length
      ? entry.items.map((item) => {
          const call = el('article', '', item.urgent === true ? 'call urgent' : 'call');
          const level = item.urgent === true ? 'Ca KHẨN' : item.urgent === false ? 'Không khẩn' : 'Chưa rõ mức khẩn, xem webapp';
          call.append(el('time', item.time), el('strong', item.from), el('span', level));
          return { day: item.date, node: call };
        })
      : [
          (() => {
            const note = el('article', '', 'note');
            note.append(el('strong', entry.title), document.createTextNode(`${entry.body} `), el('time', clock(entry.at)));
            return { day: isoDay(entry.at), node: note };
          })(),
        ],
  );
  const nodes = [];
  let current = '';
  for (const row of rows) {
    if (row.day !== current) nodes.push(el('h3', day((current = row.day))));
    nodes.push(row.node);
  }
  $('history-list').replaceChildren(
    ...(nodes.length ? nodes : [el('p', 'Chưa có phiếu mời nào. Khi khoa được mời, phiếu sẽ hiện ở đây và trên màn hình khóa.', 'waiting')]),
  );
}

async function render() {
  const show = (id, on) => ($(id).hidden = !on);
  const permission = pushSupported ? Notification.permission : 'default';
  const sub = pushSupported && permission === 'granted' ? await subscription() : null;
  const step = isIos && !isStandalone
    ? 'home'
    : !pushSupported
      ? 'unsupported'
      : permission === 'denied'
        ? 'blocked'
        : sub
          ? 'ready'
          : 'on';
  for (const name of ['home', 'on', 'blocked', 'unsupported']) show(`step-${name}`, step === name);
  show('install-hint', !isStandalone);

  const history = await readHistory().catch(() => []);
  const since = Number(localStorage.getItem('subscribedAt') ?? 0);
  if (sub && history.some((entry) => entry.at > since)) localStorage.setItem('paired', '1');
  const paired = Boolean(sub) && localStorage.getItem('paired') === '1';

  show('history', paired || history.length > 0);
  renderHistory(history);
  show('pairing', Boolean(sub));
  if (sub) {
    $('code').value = await pairingCode(sub);
    if (!paired) $('pairing').open = true;
  }
  show('share', Boolean(navigator.share));
  show('foot', Boolean(sub) || history.length > 0);
  show('clear', history.length > 0);
  show('disable', Boolean(sub));
  $('state').textContent = paired
    ? 'Đang nhận thông báo từ máy khoa'
    : sub
      ? 'Đã bật. Còn một bước: gửi mã kết nối sang máy khoa.'
      : 'Máy này chưa nhận thông báo';
}

function act(button, action) {
  $(button).addEventListener('click', async () => {
    $(button).disabled = true;
    $('error').hidden = true;
    try {
      await action();
    } catch (err) {
      $('error').textContent = err.message;
      $('error').hidden = false;
    } finally {
      $(button).disabled = false;
      await render();
    }
  });
}

act('enable', enable);
act('disable', disable);
act('clear', clearHistory);
act('copy', async () => {
  try {
    await navigator.clipboard.writeText($('code').value);
  } catch {
    $('code').select();
    throw new Error('Máy không cho chép tự động. Nhấn giữ vào ô mã, chọn tất cả rồi chép.');
  }
  $('copy').textContent = 'Đã chép';
  setTimeout(() => ($('copy').textContent = 'Chép mã'), 2500);
});
act('share', () =>
  navigator.share({ text: $('code').value }).catch((err) => {
    if (err.name !== 'AbortError') throw new Error('Chưa mở được khung chia sẻ. Dùng nút “Chép mã”.');
  }),
);

if (pushSupported) {
  navigator.serviceWorker.addEventListener('message', () => void render());
  void navigator.serviceWorker.register('sw.js').then(render, render);
} else void render();
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void render());
