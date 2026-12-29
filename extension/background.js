import { deliver, explainFailure } from './lib/deliver.js';
import { parsePairingCode, toB64u } from './lib/webpush.js';
import {
  alertsTitle,
  bellMessage,
  caseAlert,
  caseMessages,
  checkBell,
  compare,
  dailyMessage,
  mergeAlerts,
  noticeAlert,
  problemMessage,
  recoveredMessage,
  settleUrgency,
  testMessage,
  TOAST_LINES,
  toastText,
} from './lib/watch.js';

const SCAN_MINUTES = 1;
/** Có người vừa thao tác trong tab theo dõi thì chưa bấm tải lại, tránh cướp màn hình của họ. */
const HANDS_OFF_MS = 2 * 60_000;
/** Tải lại cả trang theo chu kỳ để phát hiện phiên đăng nhập hết hạn hoặc trang bị treo. */
/** Có người dùng tab theo dõi lâu hơn chừng này thì nhường hẳn tab đó, mở tab khác để theo dõi tiếp. */
const GIVE_UP_TAB_MS = 3 * 60_000;
const FULL_RELOAD_MS = 15 * 60_000;
/** Lỗi kéo dài hơn mức này mới báo về điện thoại. */
const PROBLEM_MS = 3 * 60_000;
/** Không quét được lâu hơn mức này (tắt máy, đóng Chrome) thì coi là gián đoạn. */
const GAP_MS = 15 * 60_000;
/** Webapp vẫn hỏng thì nhắc lại trên máy khoa sau chừng này. */
const REMIND_MS = 30 * 60_000;
/** Phiếu chưa ai bấm "Đã nhận" thì kêu chuông và hiện thông báo lại sau chừng này. */
const REMIND_CASE_MS = 15 * 60_000;
const OUTBOX_MS = 12 * 60 * 60_000;
const DAILY_HOUR = 7;
const MAX_PAGES = 10;

const DEFAULTS = {
  config: { url: '', department: 'Tim mạch', local: true, daily: true, enabled: false, relay: null },
  devices: [],
  alerts: [],
  seen: {},
  outbox: [],
  health: { state: 'off', since: 0, alerted: false, lastOk: 0, lastDaily: '' },
  bell: { told: 0, seen: 0, day: '' },
  log: [],
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- Lưu trữ: mọi lần ghi xếp hàng để không ghi đè nhau ---------- */

async function load() {
  const data = await chrome.storage.local.get(DEFAULTS);
  return { ...data, config: { ...DEFAULTS.config, ...data.config } };
}
let writing = Promise.resolve();
function update(change) {
  const run = writing.then(async () => {
    const patch = await change(await load());
    if (patch) await chrome.storage.local.set(patch);
  });
  writing = run.catch(() => undefined);
  return run;
}

/* ---------- Tab theo dõi ---------- */

async function openTab(url) {
  const windows = await chrome.windows.getAll({ windowTypes: ['normal'] });
  if (windows.length) return chrome.tabs.create({ url, pinned: true, active: false, windowId: windows[0].id });
  // Chỉ còn cửa sổ app (webapp cài dạng app): mở cửa sổ thu nhỏ để không chắn việc đang làm.
  const win = await chrome.windows.create({ url, state: 'minimized' });
  return chrome.tabs.update(win.tabs[0].id, { pinned: true });
}

async function watchTab(url) {
  const { tabId } = await chrome.storage.session.get('tabId');
  let tab = tabId ? await chrome.tabs.get(tabId).catch(() => null) : null;
  let opened = false;
  if (!tab) {
    // Chrome mở lại phiên cũ thì dùng lại tab đã ghim, không mở thêm.
    const pinned = await chrome.tabs.query({ pinned: true, url: `${new URL(url).origin}/*` }).catch(() => []);
    tab = pinned[0] ?? null;
    if (!tab) {
      tab = await openTab(url);
      opened = true;
    }
    await chrome.storage.session.set({ tabId: tab.id });
  }
  // Không để Chrome tự gỡ tab khỏi bộ nhớ.
  await chrome.tabs.update(tab.id, { autoDiscardable: false }).catch(() => undefined);
  return { tabId: tab.id, opened };
}

async function loaded(tabId) {
  await sleep(500);
  for (let i = 0; i < 60; i += 1) {
    if ((await chrome.tabs.get(tabId)).status === 'complete') return;
    await sleep(500);
  }
}

/** Gọi một hàm của reader.js trong tab. Tab treo hoặc đang ở trang lỗi của Chrome thì báo lỗi. */
async function ask(tabId, name) {
  const run = (async () => {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['reader.js'] });
    const [frame] = await chrome.scripting.executeScript({
      target: { tabId },
      func: (fn) => globalThis.__hcReader[fn](),
      args: [name],
    });
    return frame.result;
  })();
  run.catch(() => undefined);
  return Promise.race([
    run,
    sleep(10_000).then(() => {
      throw new Error('Tab không phản hồi');
    }),
  ]);
}

/** Bỏ phần "?…" của địa chỉ: webapp ghi bộ lọc và mã hồ sơ vào đó, dùng lại sẽ sót phiếu. */
function pageOnly(address) {
  const { origin, pathname, hash } = new URL(address);
  return origin + pathname + hash;
}

async function go(tabId, url) {
  await chrome.tabs.update(tabId, { url });
  await loaded(tabId);
}

const isReady = (page) => page.total !== null && !(page.total > 0 && !page.rows.length && !page.unparsed);

/** Đọc tới khi hai lần liền giống nhau, để không đọc lúc bảng đang tải dở. */
async function settled(tabId, changedFrom = null) {
  let before = null;
  let page = null;
  for (let i = 0; i < 10; i += 1) {
    page = await ask(tabId, 'read');
    const now = JSON.stringify(page);
    if (now === before && now !== changedFrom && (page.login || isReady(page))) break;
    before = now;
    await sleep(1500);
  }
  return page;
}

async function readAllPages(tabId, mayClick = true) {
  let page = await settled(tabId);
  const all = { ...page, rows: [...page.rows], pages: 1 };
  while (mayClick && page.hasNext && !page.login && all.pages < MAX_PAGES) {
    if (!(await ask(tabId, 'nextPage'))) break;
    await sleep(800);
    const after = await settled(tabId, JSON.stringify(page));
    const known = new Set(all.rows.map((r) => r.rawId));
    const added = after.rows.filter((r) => !known.has(r.rawId));
    if (!added.length) break;
    all.rows.push(...added);
    all.unparsed += after.unparsed;
    all.pages += 1;
    page = after;
  }
  return all;
}

async function readWebapp(address) {
  const url = pageOnly(address);
  let { tabId, opened } = await watchTab(url);
  if (opened) await loaded(tabId);
  let tab = await ask(tabId, 'probe').catch(() => null);
  let reloaded = opened;
  if (!tab) {
    // Trang lỗi, tab bị treo, hoặc tab vừa được Chrome mở lại.
    await go(tabId, url);
    reloaded = true;
    tab = await ask(tabId, 'probe');
  }
  const { pathname, hash } = new URL(url);
  const route = pathname + hash;
  const { paged, lastFull = 0 } = await chrome.storage.session.get(['paged', 'lastFull']);
  let handsOff = tab.idleMs < HANDS_OFF_MS;
  if (handsOff && !tab.login && Date.now() - lastFull > GIVE_UP_TAB_MS) {
    await ask(tabId, 'release');
    await chrome.tabs.update(tabId, { pinned: false });
    await chrome.storage.session.remove('tabId');
    ({ tabId } = await watchTab(url));
    await loaded(tabId);
    tab = await ask(tabId, 'probe');
    reloaded = true;
    handsOff = false;
  }
  const away = tab.route !== route;
  let extra = [];

  if (handsOff) {
    if (tab.login) return { state: 'login' };
    if (away) return { state: 'busy' };
  } else if (!reloaded) {
    const usable = !tab.login && !away && !tab.touched;
    const newDay = tab.loadedDay !== tab.today;
    const stay = !paged && tab.ageMs <= FULL_RELOAD_MS;
    const refreshed = usable && (stay || newDay) && (await ask(tabId, 'refresh'));
    if (refreshed) await sleep(2500);
    // Qua nửa đêm: bảng còn lọc theo ngày cũ, xem nốt một lần rồi mới mở sang ngày mới.
    if (refreshed && newDay) {
      const old = await readAllPages(tabId);
      extra = settleUrgency(old.rows, old.urgentTotal);
    }
    if (!refreshed || newDay || !stay) await go(tabId, url);
  }

  // Đang có người dùng thì chỉ đọc phần họ đang mở, có thể là trang 2 hoặc bảng đã lọc.
  const page = await readAllPages(tabId, !handsOff);
  // Đã sang trang 2 trở đi thì lượt sau tải lại để quay về trang đầu.
  await chrome.storage.session.set({ paged: page.pages > 1 });
  if (page.login) return { state: 'login' };
  const broken = page.route !== route || !isReady(page) || (page.unparsed > 0 && !page.rows.length);
  const rows = [...extra, ...settleUrgency(page.rows, page.urgentTotal)];
  if (!broken && !handsOff) await chrome.storage.session.set({ lastFull: Date.now() });
  return { ...page, rows, partial: handsOff, state: broken ? 'unreadable' : 'ok' };
}

/* ---------- Gửi ---------- */

const message = ({ keys, ...payload }, devices) => ({
  id: crypto.randomUUID(),
  keys,
  payload: { ...payload, at: Date.now() },
  to: active(devices).map((d) => d.id),
  at: Date.now(),
});

const logEntry = (id, payload, sent, keys = []) => ({
  id,
  at: Date.now(),
  title: payload.title,
  body: payload.body,
  sent,
  keys,
});

const active = (devices) => devices.filter((d) => d.status !== 'gone');

/** Tin chưa tới được điện thoại nào thì giữ lại, lượt quét sau gửi tiếp. */
async function flush() {
  const { outbox, devices, config } = await load();
  if (!outbox.length) return;
  const results = await Promise.all(
    outbox.flatMap((m) =>
      m.to.map(async (deviceId) => {
        const device = devices.find((d) => d.id === deviceId);
        const sent = device ? await deliver(device, m.payload, config.relay) : { result: 'gone' };
        return { messageId: m.id, deviceId, ...sent };
      }),
    ),
  );
  await update((now) => ({
    outbox: now.outbox
      .map((m) => ({
        ...m,
        to: m.to.filter(
          (id) => !results.some((r) => r.messageId === m.id && r.deviceId === id && r.result !== 'retry'),
        ),
      }))
      .filter((m) => m.to.length && Date.now() - m.at < OUTBOX_MS),
    devices: now.devices.map((d) => {
      const mine = results.filter((r) => r.deviceId === d.id);
      if (!mine.length) return d;
      if (mine.some((r) => r.result === 'gone')) return { ...d, status: 'gone' };
      if (mine.some((r) => r.result === 'sent')) return { ...d, status: 'ok', lastOk: Date.now() };
      return { ...d, status: 'error', detail: mine[0].status ?? mine[0].error ?? '' };
    }),
    log: now.log.map((entry) => ({
      ...entry,
      sent: entry.sent + results.filter((r) => r.messageId === entry.id && r.result === 'sent').length,
    })),
  }));
}

/** Gửi ngay một tin không cần giữ lại (tin thử, tin sự cố). Trả về số máy đã nhận. */
async function sendNow(payload, only) {
  const { devices, config } = await load();
  const targets = only ? devices.filter((d) => d.id === only) : active(devices);
  if (!targets.length) return 0;
  const m = message(payload, []);
  const results = await Promise.all(
    targets.map(async (d) => ({ id: d.id, ...(await deliver(d, m.payload, config.relay)) })),
  );
  const sent = results.filter((r) => r.result === 'sent').length;
  await update((now) => ({
    // Tin tự động gửi hỏng sẽ được thử lại mỗi phút, không ghi để khỏi ngập danh sách.
    log: sent || only ? [logEntry(m.id, payload, sent), ...now.log].slice(0, 50) : now.log,
    devices: now.devices.map((d) => {
      const r = results.find((x) => x.id === d.id);
      if (!r) return d;
      if (r.result === 'sent') return { ...d, status: 'ok', lastOk: Date.now() };
      return { ...d, status: r.result === 'gone' ? 'gone' : 'error', detail: r.status ?? r.error ?? '' };
    }),
  }));
  return sent;
}

/* ---------- Một lượt quét ---------- */

async function hashRows(rows) {
  let { salt } = await chrome.storage.local.get('salt');
  if (!salt) {
    salt = toB64u(crypto.getRandomValues(new Uint8Array(16)));
    await chrome.storage.local.set({ salt });
  }
  return Promise.all(
    rows.map(async ({ rawId, ...row }) => {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}|${rawId}`));
      return { ...row, key: toB64u(digest) };
    }),
  );
}

async function scan() {
  const { config } = await load();
  if (!config.enabled || !config.url) return;
  chrome.power.requestKeepAwake('system');

  let page;
  try {
    page = await readWebapp(config.url);
  } catch (err) {
    page = { state: 'unreachable', detail: String(err?.message ?? err) };
  }

  const now = Date.now();
  const rows = await hashRows(page.rows ?? []);
  let counts = null;
  let isNew = false;
  await update((s) => {
    counts = compare(s.seen, rows, config.department, now);
    // Chưa có cách báo nào thì chưa đánh dấu là đã báo, để khi bật lên vẫn nhận được.
    if (!config.local && !active(s.devices).length) return null;
    const payloads = caseMessages(counts.fresh, config.department);
    const { bell, alert } = checkBell(s.bell, page.partial ? null : (page.bell ?? null), counts, page.state === 'ok', new Date(now).toDateString());
    const local = config.local ? counts.fresh.map((r) => caseAlert(r, now)) : [];
    if (alert) {
      const text = bellMessage(page.bell, config.department);
      payloads.push(text);
      if (config.local) local.push(noticeAlert('bell', text, now));
    }
    isNew = local.length > 0;
    const messages = payloads.map((p) => message(p, s.devices));
    return {
      seen: counts.seen,
      bell,
      // Phiếu đã hội chẩn xong thì tự tắt báo.
      alerts: mergeAlerts(s.alerts, local, counts.done),
      outbox: [...s.outbox, ...messages.filter((m) => m.to.length)],
      log: [...messages.map((m) => logEntry(m.id, m.payload, 0, m.keys)).reverse(), ...s.log].slice(0, 50),
    };
  });
  await showAlerts(isNew || (await needsReminder(now)), { fromScan: true });
  await flush();
  if (await checkHealth(page, counts, now)) await showAlerts(true);
  else if (page.state === 'ok') await showAlerts(false);
  await showBadge();
}

async function needsReminder(now) {
  const { alerts } = await load();
  const { rungAt = 0 } = await chrome.storage.session.get('rungAt');
  return alerts.some((a) => a.kind === 'case') && now - rungAt >= REMIND_CASE_MS;
}

async function checkHealth(page, counts, now) {
  const { health, config, devices } = await load();
  const ok = page.state === 'ok';
  const next = {
    state: page.state,
    detail: page.detail ?? '',
    lastScan: now,
    // Mới đọc được một phần bảng thì giữ các con số của lần đọc đủ gần nhất.
    ...(!page.partial && {
      rows: page.rows?.length ?? 0,
      total: page.total ?? null,
      unparsed: page.unparsed ?? 0,
      mine: counts.mine,
      pending: counts.pending,
    }),
  };
  let queued = null;
  let notice = null;
  if (ok) {
    if (health.lastOk && (health.alerted || now - health.lastOk > GAP_MS)) queued = recoveredMessage(health.lastOk);
    Object.assign(next, { failingSince: 0, alerted: false, noticedAt: 0, lastOk: now });
    const today = new Date(now).toDateString();
    if (config.daily && new Date(now).getHours() >= DAILY_HOUR && health.lastDaily !== today) {
      if (await sendNow(dailyMessage(config.department, counts.mine))) next.lastDaily = today;
    }
  } else {
    next.failingSince = health.failingSince || now;
    if (now - next.failingSince >= PROBLEM_MS) {
      const problem = problemMessage(page.state);
      if (!health.alerted && (await sendNow(problem))) next.alerted = true;
      // Trên máy khoa thì nhắc lại, phòng khi đã bấm "Đã nhận" mà chưa ai đăng nhập lại.
      if (config.local && now - (health.noticedAt || 0) >= REMIND_MS) {
        notice = noticeAlert('health', problem, now);
        next.noticedAt = now;
      }
    }
  }
  await update((s) => {
    const messages = queued && active(devices).length ? [message(queued, s.devices)] : [];
    return {
      health: { ...s.health, ...next },
      alerts: mergeAlerts(s.alerts, notice ? [notice] : [], ok ? ['health'] : []),
      outbox: [...s.outbox, ...messages],
      log: [...messages.map((m) => logEntry(m.id, m.payload, 0)), ...s.log].slice(0, 50),
    };
  });
  if (queued) await flush();
  return Boolean(notice);
}

/* ---------- Báo ngay trên máy khoa ---------- */

/** Mở (hoặc đưa lên trước) cửa sổ nổi và phát chuông cho khớp với các phiếu chưa ai bấm "Đã nhận". */
let showing = Promise.resolve();
function showAlerts(announce, { bringUp = announce, fromScan = false } = {}) {
  // Xếp hàng để hai lượt gần nhau không mở hai cửa sổ.
  const run = showing.then(() => showAlertsNow(announce, bringUp, fromScan));
  showing = run.catch(() => undefined);
  return run;
}

async function showAlertsNow(announce, bringUp, fromScan) {
  const { alerts, config } = await load();
  const [open] = await chrome.runtime.getContexts({
    contextTypes: ['TAB'],
    documentUrls: [chrome.runtime.getURL('alert.html')],
  });
  if (!config.local || !alerts.length) {
    await ring({ urgent: false });
    await clearToasts();
    if (open) await chrome.windows.remove(open.windowId).catch(() => undefined);
    return;
  }
  if (!open) {
    await chrome.windows.create({ url: 'alert.html', type: 'popup', width: 640, height: 480, focused: true });
  } else if (bringUp) {
    await chrome.windows.update(open.windowId, { focused: true, drawAttention: true, state: 'normal' });
  }
  const urgent = alerts.some((a) => a.urgent === true);
  await ring({ urgent, chime: announce });
  if (announce) await chrome.storage.session.set({ rungAt: Date.now() });
  // Ca khẩn thì mỗi lượt quét hiện lại một lần.
  if (announce || (urgent && fromScan)) await toast(alerts, config.department);
}

/**
 * Thông báo của Windows, hiện đè lên ứng dụng khác. Cần thêm vì khi người dùng đang ở ứng dụng khác,
 * Windows có thể không cho cửa sổ của Chrome nhảy lên trước.
 * Mỗi lần dùng một mã mới: trùng mã thì Chrome trên Windows chỉ thay nội dung, không bật lên lại.
 */
async function clearToasts() {
  const shown = Object.keys(await chrome.notifications.getAll());
  await Promise.all(shown.map((id) => chrome.notifications.clear(id)));
}

async function toast(alerts, department) {
  const see = { title: 'Xem' };
  await clearToasts();
  await chrome.notifications
    .create(crypto.randomUUID(), {
      type: 'basic',
      iconUrl: 'icons/icon-128.png',
      title: alertsTitle(alerts, department),
      message: toastText(alerts),
      // Chỉ cho nhận ngay khi thông báo đã ghi đủ mọi phiếu.
      buttons: alerts.length <= TOAST_LINES ? [see, { title: 'Đã nhận' }] : [see],
      priority: 2,
      requireInteraction: true,
      silent: true,
    })
    .catch(() => undefined);
}

chrome.notifications.onClicked.addListener(() => showAlerts(false, { bringUp: true }));
chrome.notifications.onButtonClicked.addListener(async (_id, index) => {
  if (index === 0) return showAlerts(false, { bringUp: true });
  await commands.ack((await load()).alerts.map((a) => a.key));
});

async function ring({ urgent, chime = false }) {
  const [page] = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  if (!page) {
    if (!urgent && !chime) return;
    await chrome.offscreen.createDocument({
      url: 'sound.html',
      reasons: ['AUDIO_PLAYBACK'],
      justification: 'Phát chuông khi khoa có phiếu mời hội chẩn mới',
    });
  }
  await chrome.runtime.sendMessage({ to: 'sound', urgent, chime }).catch(() => undefined);
}

async function showBadge() {
  const { config, health, devices } = await load();
  const delivering = active(devices).some((d) => d.status !== 'error');
  const good = config.enabled && health.state === 'ok' && (config.local || delivering);
  await chrome.action.setBadgeBackgroundColor({ color: good ? '#0b6e5f' : '#c8102e' });
  await chrome.action.setBadgeText({ text: !config.enabled ? '' : good ? String(health.pending ?? '') : '!' });
}

let scanning = null;
const scanOnce = () => (scanning ??= scan().finally(() => (scanning = null)));

/* ---------- Khởi động và trang cài đặt ---------- */

async function schedule() {
  const { config } = await load();
  if (!config.enabled) {
    await chrome.alarms.clear('scan');
    chrome.power.releaseKeepAwake();
  } else if (!(await chrome.alarms.get('scan'))) {
    await chrome.alarms.create('scan', { delayInMinutes: 0.5, periodInMinutes: SCAN_MINUTES });
  }
  await showBadge();
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'scan') return scanOnce();
});
chrome.runtime.onStartup.addListener(schedule);
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  await schedule();
  if (reason === 'install') await chrome.runtime.openOptionsPage();
});
chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());

async function whyNot(id) {
  const { devices, config } = await load();
  return explainFailure(devices.find((d) => d.id === id), config.relay);
}

/** Lưu nơi nhận mới rồi gửi tin thử. Cùng một điện thoại hay cùng một người Zalo thì thay bản cũ. */
async function addDevice(fields, isSame) {
  const device = { ...fields, id: crypto.randomUUID(), status: 'new', addedAt: Date.now() };
  await update((s) => ({ devices: [...s.devices.filter((d) => !isSame(d)), device] }));
  if (!(await sendNow(testMessage(), device.id))) {
    throw new Error(`Đã lưu, nhưng chưa gửi được tin thử. ${await whyNot(device.id)}`);
  }
  await showBadge();
}

const commands = {
  async saveConfig(config) {
    await update((s) => {
      const changed = config.department !== undefined && config.department !== s.config.department;
      const next = { ...s.config, ...config };
      if (next.url) next.url = pageOnly(next.url);
      return { config: next, ...(changed ? { seen: {} } : {}), ...(changed || !next.local ? { alerts: [] } : {}) };
    });
    await schedule();
    await showAlerts(false);
    if (config.enabled) void scanOnce();
  },
  async stop() {
    await update((s) => ({ config: { ...s.config, enabled: false }, alerts: [], health: { ...DEFAULTS.health, lastDaily: s.health.lastDaily } }));
    await schedule();
    await showAlerts(false);
    const { tabId } = await chrome.storage.session.get('tabId');
    if (tabId) await chrome.tabs.remove(tabId).catch(() => undefined);
  },
  async scan() {
    await scanOnce();
  },
  /** Bấm "Đã nhận" ở cửa sổ nổi. */
  async ack(keys) {
    await update((s) => ({
      alerts: s.alerts.filter((a) => !keys.includes(a.key)),
      log: s.log.map((e) => (!e.ackAt && e.keys?.some((k) => keys.includes(k)) ? { ...e, ackAt: Date.now() } : e)),
    }));
    // Thông báo cũ còn ghi phiếu vừa nhận; ca khẩn còn lại sẽ có thông báo mới.
    await clearToasts();
    await showAlerts(false);
  },
  async testAlert(urgent) {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const sample = {
      key: 'test',
      inviter: 'Khoa thử nghiệm (không phải ca thật)',
      date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
      time: `${pad(now.getHours())}:${pad(now.getMinutes())}`,
      urgent,
      upgraded: false,
    };
    await update((s) => ({ alerts: mergeAlerts(s.alerts, [caseAlert(sample, now.getTime())]) }));
    await showAlerts(true);
  },
  async addDevice({ name, code }) {
    const phone = parsePairingCode(code);
    await addDevice({ ...phone, name }, (d) => d.endpoint === phone.endpoint);
  },
  async addZalo({ name, token, chatId }) {
    await addDevice({ kind: 'zalo', name, token, chatId }, (d) => d.kind === 'zalo' && d.chatId === chatId);
  },
  async removeDevice(id) {
    await update((s) => ({ devices: s.devices.filter((d) => d.id !== id) }));
    await showBadge();
  },
  async testDevice(id) {
    if (!(await sendNow(testMessage(), id))) throw new Error(`Chưa gửi được tin thử. ${await whyNot(id)}`);
    await showBadge();
  },
  async sample() {
    const { config } = await load();
    const { tabId } = await watchTab(config.url);
    return ask(tabId, 'sample');
  },
};

chrome.runtime.onMessage.addListener((request, _sender, reply) => {
  const run = commands[request.command];
  if (!run) return false;
  run(request.data).then(
    (data) => reply({ ok: true, data }),
    (err) => reply({ ok: false, error: String(err?.message ?? err) }),
  );
  return true;
});

void schedule();
