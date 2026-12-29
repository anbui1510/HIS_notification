/** Cửa sổ nổi trên máy khoa. Đóng bằng dấu X thì lượt quét sau mở lại; phải bấm "Đã nhận" mới tắt. */
const $ = (id) => document.getElementById(id);

function el(tag, text, className = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}

const ack = (keys) => chrome.runtime.sendMessage({ command: 'ack', data: keys });
const dayMonth = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const LEVEL = new Map([[true, 'Ca KHẨN'], [false, 'Không khẩn'], [null, 'Chưa rõ mức khẩn, xem webapp']]);

function row(alert) {
  const li = el('li', '', alert.kind === 'notice' ? 'notice' : alert.urgent ? 'urgent' : '');
  const text = el('div', '');
  if (alert.kind === 'notice') text.append(el('strong', alert.title), el('span', alert.body));
  else {
    li.append(el('time', alert.time));
    text.append(
      el('strong', alert.from),
      el('span', `${alert.upgraded ? 'Vừa chuyển thành ca KHẨN' : LEVEL.get(alert.urgent)}, mời ngày ${dayMonth(alert.date)}`),
    );
  }
  const button = el('button', 'Đã nhận');
  button.onclick = () => ack([alert.key]);
  li.append(text, button);
  return li;
}

async function render() {
  const { alerts = [], config } = await chrome.storage.local.get(['alerts', 'config']);
  const cases = alerts.filter((a) => a.kind === 'case');
  const urgent = cases.filter((a) => a.urgent).length;
  document.body.classList.toggle('urgent', urgent > 0);
  $('title').textContent = !cases.length
    ? 'Cần xem lại phần báo hội chẩn'
    : `${urgent ? `${urgent} ca KHẨN. ` : ''}Khoa ${config.department} có ${cases.length} phiếu mời hội chẩn`;
  document.title = $('title').textContent;
  // Ca khẩn đứng trước, rồi tới phiếu mới nhất.
  const ordered = [...alerts].sort((a, b) => Number(b.urgent === true) - Number(a.urgent === true) || b.at - a.at);
  $('alerts').replaceChildren(...ordered.map(row));
  $('ack-all').hidden = alerts.length < 2;
  $('ack-all').onclick = () => ack(alerts.map((a) => a.key));
  $('open').onclick = async () => {
    const tab = await chrome.tabs.create({ url: config.url });
    await chrome.windows.update(tab.windowId, { focused: true });
  };
}

chrome.storage.onChanged.addListener(() => void render());
void render();
