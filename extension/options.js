import { checkRelay, originsFor, zalo } from './lib/deliver.js';
import { PROBLEMS } from './lib/watch.js';

const $ = (id) => document.getElementById(id);

async function send(command, data) {
  const answer = await chrome.runtime.sendMessage({ command, data });
  if (!answer?.ok) throw new Error(answer?.error ?? 'Tiện ích chưa phản hồi. Thử tải lại trang này.');
  return answer.data;
}

/** Chạy một việc, khóa nút trong lúc chờ và ghi kết quả ngay cạnh nút. */
async function run(button, notice, action) {
  button.disabled = true;
  notice.textContent = '';
  try {
    notice.textContent = (await action()) ?? '';
    notice.dataset.ok = 'true';
  } catch (err) {
    notice.textContent = err.message;
    notice.dataset.ok = 'false';
  } finally {
    button.disabled = false;
  }
}

const time = (ms) =>
  new Date(ms).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });

function el(tag, text, props = {}) {
  const node = Object.assign(document.createElement(tag), props);
  if (text) node.textContent = text;
  return node;
}

function renderStatus({ config, health = {}, devices = [] }) {
  const usable = devices.filter((d) => d.status !== 'gone');
  let tone = 'ok';
  let title = `Đang theo dõi cho khoa ${config?.department}`;
  let detail = `Kiểm tra lúc ${time(health.lastScan)}: đọc ${health.total === health.rows ? `đủ ${health.rows}/${health.total}` : `được ${health.rows}`} phiếu hôm nay, ${health.mine} phiếu mời khoa, ${health.pending} phiếu chưa hội chẩn.`;
  if (!config?.enabled) {
    tone = 'off';
    title = 'Chưa theo dõi';
    detail = 'Điền địa chỉ trang bên dưới rồi bấm “Bắt đầu theo dõi”.';
  } else if (!health.lastScan) {
    tone = 'off';
    title = 'Đang mở webapp';
    detail = 'Lần kiểm tra đầu mất khoảng một phút.';
  } else if (health.state !== 'ok') {
    tone = 'bad';
    title = 'Chưa đọc được webapp';
    detail = PROBLEMS[health.state] ?? '';
  } else if (!config.local && !usable.length) {
    tone = 'bad';
    title = 'Chưa có cách báo nào';
    detail = 'Đánh dấu “Báo bằng chuông và cửa sổ nổi trên máy này”, rồi bấm “Lưu thay đổi”.';
  } else if (!config.local && usable.every((d) => d.status === 'error')) {
    tone = 'bad';
    title = 'Không gửi được tới điện thoại';
    detail = 'Webapp vẫn đọc được, nhưng tin không ra khỏi máy này. Bấm “Gửi thử” ở phần điện thoại để xem lý do.';
  } else if (health.unparsed || (health.total !== null && health.total > health.rows)) {
    detail += ` Webapp ghi ${health.total ?? '?'} lượt mời, nhiều hơn số đọc được: hãy đối chiếu lại với webapp.`;
  }
  $('status').dataset.tone = tone;
  $('status-title').textContent = title;
  $('status-detail').textContent = detail;
  $('scan').hidden = !config?.enabled;
  $('stop').hidden = !config?.enabled;
  $('save').textContent = config?.enabled ? 'Lưu thay đổi' : 'Bắt đầu theo dõi';
}

const DEVICE_STATUS = {
  new: () => 'Chưa gửi được tin nào',
  ok: (d) => `Nhận tin gần nhất lúc ${time(d.lastOk)}`,
  gone: (d) =>
    d.kind === 'zalo'
      ? 'Bot không còn nhắn được cho người này. Gỡ rồi kết nối lại.'
      : 'Điện thoại đã gỡ app hoặc tắt thông báo. Mở app trên điện thoại, lấy mã mới rồi kết nối lại.',
  error: (d) => `Lần gửi gần nhất bị lỗi (${d.detail || 'không rõ'})`,
};

/** Trạm chuyển tiếp đang dùng; giữ sẵn vì Chrome chỉ cho hỏi quyền ngay trong cú bấm. */
let relay = null;

async function allow(kind, through = relay) {
  if (!(await chrome.permissions.request({ origins: originsFor(kind, through) }))) {
    throw new Error('Cần bấm “Cho phép” để tiện ích gửi được tin ra ngoài.');
  }
}

function renderDevices(devices = []) {
  if (!devices.length) {
    $('devices').replaceChildren(el('li', 'Chưa có điện thoại nào.', { className: 'empty' }));
    return;
  }
  $('devices').replaceChildren(
    ...devices.map((d) => {
      const li = el('li');
      const note = el('span', DEVICE_STATUS[d.status](d));
      note.dataset.bad = String(d.status === 'gone' || d.status === 'error');
      const actions = el('div', '', { className: 'row-actions' });
      const test = el('button', 'Gửi thử', { type: 'button', className: 'quiet' });
      test.onclick = () =>
        run(test, $('pair-notice'), async () => {
          await allow(d.kind);
          await send('testDevice', d.id);
          return `Đã gửi tin thử tới ${d.name}.`;
        });
      const remove = el('button', 'Gỡ', { type: 'button', className: 'quiet' });
      remove.setAttribute('aria-label', `Gỡ ${d.name}`);
      remove.onclick = () => {
        if (confirm(`Gỡ “${d.name}”? Máy này sẽ không nhận thông báo nữa.`)) {
          void run(remove, $('pair-notice'), () => send('removeDevice', d.id));
        }
      };
      actions.append(test, remove);
      li.append(el('strong', d.name), actions, note);
      return li;
    }),
  );
}

function delivery(entry, config) {
  const parts = [];
  if (config?.local !== false && entry.keys?.length) {
    parts.push(entry.ackAt ? `Đã nhận trên máy khoa lúc ${time(entry.ackAt)}.` : 'Chưa ai bấm “Đã nhận”.');
  }
  if (entry.sent) parts.push(`Đã tới ${entry.sent} điện thoại.`);
  return parts.join(' ');
}

function renderLog(log = [], config) {
  if (!log.length) {
    $('log').replaceChildren(el('li', 'Chưa báo phiếu nào.', { className: 'empty' }));
    return;
  }
  $('log').replaceChildren(
    ...log.map((entry) => {
      const li = el('li');
      li.append(
        el('strong', entry.title),
        el('time', time(entry.at)),
        el('span', `${entry.body} ${delivery(entry, config)}`),
      );
      return li;
    }),
  );
}

async function render() {
  const data = await chrome.storage.local.get();
  if (data.config) data.config = { local: true, ...data.config };
  relay = data.config?.relay ?? null;
  $('relay-off').hidden = !relay;
  renderStatus(data);
  renderDevices(data.devices);
  renderLog(data.log, data.config);
  return data;
}

$('config').addEventListener('submit', (event) => {
  event.preventDefault();
  void run($('save'), $('config-notice'), async () => {
    const url = new URL($('url').value.trim());
    if (!/^https?:$/.test(url.protocol)) throw new Error('Địa chỉ phải bắt đầu bằng http:// hoặc https://');
    // Phải hỏi quyền ngay trong cú bấm, Chrome không cho hỏi sau khi đã chờ việc khác.
    const allowed = await chrome.permissions.request({ origins: [`${url.protocol}//${url.hostname}/*`] });
    if (!allowed) throw new Error('Cần bấm “Cho phép” để tiện ích đọc được webapp.');
    await send('saveConfig', {
      url: url.href,
      department: $('department').value.trim(),
      local: $('local').checked,
      enabled: true,
    });
    return 'Đã lưu. Tab theo dõi được ghim ở đầu cửa sổ Chrome.';
  });
});
$('stop').addEventListener('click', () => run($('stop'), $('config-notice'), () => send('stop')));
$('scan').addEventListener('click', () => run($('scan'), $('config-notice'), () => send('scan')));
$('pair').addEventListener('submit', (event) => {
  event.preventDefault();
  const name = $('name').value.trim();
  void run(event.submitter, $('pair-notice'), async () => {
    await allow('push');
    await send('addDevice', { name, code: $('code').value });
    $('pair').reset();
    return `Đã kết nối ${name}. Tin thử sẽ hiện trên điện thoại sau vài giây.`;
  });
});
/**
 * Chờ người dùng nhắn đúng số đang hiện trên màn hình cho bot. Ai cũng tìm được bot,
 * nên phải có số này mới biết là người đứng trước máy.
 */
async function waitForZalo(token, number) {
  const until = Date.now() + 2 * 60_000;
  while (Date.now() < until) {
    const { ok, result, code, description } = await zalo(token, 'getUpdates', { timeout: '15' }, relay, 20_000);
    if (code === 401) throw new Error('mã bot (token) không đúng.');
    // 408: hết lượt chờ mà chưa có tin nào.
    if (!ok && code !== 408) throw new Error(`Zalo trả lỗi ${code}: ${description}`);
    const message = ok && [result].flat().find((e) => e?.message?.text?.split(/\s+/).includes(number))?.message;
    if (message) return message;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('chưa thấy ai nhắn số đó cho bot. Bấm “Kết nối Zalo” để thử lại.');
}
$('zalo').addEventListener('submit', (event) => {
  event.preventDefault();
  const notice = $('zalo-notice');
  void run(event.submitter, notice, async () => {
    await allow('zalo');
    const token = $('token').value.trim();
    const number = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0');
    delete notice.dataset.ok;
    notice.textContent = `Trong 2 phút tới, mở Zalo và nhắn cho bot: ${number}`;
    const { chat, from } = await waitForZalo(token, number).catch((err) => {
      throw new Error(`Chưa kết nối được Zalo: ${err.message}`);
    });
    const name = chat.chat_type === 'GROUP' ? 'Nhóm Zalo' : `Zalo ${from.display_name}`;
    await send('addZalo', { name, token, chatId: chat.id });
    return `Đã kết nối ${name}. Bot vừa nhắn tin thử.`;
  });
});
$('relay').addEventListener('submit', (event) => {
  event.preventDefault();
  void run(event.submitter, $('relay-notice'), async () => {
    const url = new URL($('relay-url').value.trim());
    if (url.protocol !== 'https:') throw new Error('Địa chỉ trạm phải bắt đầu bằng https://');
    const next = { url: url.origin, key: $('relay-key').value.trim() };
    await allow('push', next);
    await checkRelay(next).catch((err) => {
      throw new Error(`Chưa dùng được trạm: ${err.message}.`);
    });
    await send('saveConfig', { relay: next });
    return 'Đã dùng trạm. Bấm “Gửi thử” ở từng nơi nhận để kiểm tra.';
  });
});
$('relay-off').addEventListener('click', () =>
  run($('relay-off'), $('relay-notice'), async () => {
    await send('saveConfig', { relay: null });
    $('relay').reset();
    return 'Đã bỏ trạm, tin sẽ gửi thẳng.';
  }),
);
$('daily').addEventListener('change', () =>
  run($('daily'), $('pair-notice'), () => send('saveConfig', { daily: $('daily').checked })),
);
for (const [id, urgent] of [['test-normal', false], ['test-urgent', true]]) {
  $(id).addEventListener('click', () => run($(id), $('test-notice'), () => send('testAlert', urgent)));
}
$('sample').addEventListener('click', () =>
  run($('sample'), $('sample-notice'), async () => {
    const html = await send('sample');
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    el('a', '', { href: url, download: 'khung-trang-hoi-chan.html' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return 'Đã tải tệp khung-trang-hoi-chan.html.';
  }),
);

chrome.storage.onChanged.addListener(() => void render());
const { config, devices = [] } = await render();
$('token').value = devices.find((d) => d.kind === 'zalo')?.token ?? '';
$('relay-url').value = config?.relay?.url ?? '';
$('relay-key').value = config?.relay?.key ?? '';
$('url').value = config?.url ?? '';
$('department').value = config?.department ?? 'Tim mạch';
$('local').checked = config?.local ?? true;
$('daily').checked = config?.daily ?? true;
