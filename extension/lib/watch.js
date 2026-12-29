/** Quyết định báo gì. Không đụng tới Chrome nên kiểm thử được riêng. */

/** Nhiều hơn số này trong một lượt thì gộp thành một thông báo. */
export const MAX_SEPARATE = 5;
const KEEP_SEEN_MS = 7 * 24 * 60 * 60 * 1000;

/** Cùng cách viết gọn với `plain` trong reader.js. */
export const departmentId = (s) =>
  s
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/^khoa /, '')
    .replace(/\s*[-–—]\s*/g, '-');

/**
 * Chỉ nói "không khẩn" khi chắc: số phiếu khẩn đọc được phải khớp với ô thống kê "Ca khẩn".
 * Không khớp thì để null, thông báo ghi "chưa rõ".
 */
export function settleUrgency(rows, urgentTotal) {
  const certain = urgentTotal !== null && rows.filter((r) => r.urgent).length >= urgentTotal;
  return rows.map((r) => ({ ...r, urgent: r.urgent ? true : certain ? false : null }));
}

/**
 * So các phiếu đang thấy với phiếu đã báo. Mỗi `row` có `key` là mã băm.
 * Khoa phải khớp trọn tên: "Tim mạch" khác "Ngoại Lồng ngực – Tim mạch".
 */
export function compare(seen, rows, department, now) {
  const id = departmentId(department);
  const next = Object.fromEntries(Object.entries(seen).filter(([, v]) => now - v.at < KEEP_SEEN_MS));
  const fresh = [];
  const done = [];
  let mine = 0;
  let pending = 0;
  for (const row of rows) {
    const invite = row.invited.find((d) => d.id === id);
    if (!invite) continue;
    mine += 1;
    if (invite.done) done.push(row.key);
    else pending += 1;
    const before = seen[row.key];
    if (!invite.done && (!before || (row.urgent === true && before.urgent !== true))) {
      fresh.push({ ...row, upgraded: Boolean(before) });
    }
    next[row.key] = { urgent: row.urgent ?? before?.urgent ?? null, at: now };
  }
  return { fresh, done, seen: next, mine, pending };
}

/**
 * Lưới an toàn: số ở chuông nhiều hơn số phiếu đọc được trong bảng.
 * Phải thấy hai lượt liền, vì chuông có thể nhảy số trước khi bảng kịp tải.
 * Phiếu cũ chưa xử lý vẫn nằm ở chuông nên đầu ngày lấy số đó làm mốc, không báo lại.
 */
export function checkBell(before, count, { fresh, pending }, tableOk, day) {
  if (count === null) return { bell: before, alert: false };
  const extra = Math.max(0, count - pending);
  let told = before.told;
  if (before.day && before.day !== day) told = Math.max(told, extra);
  if (!tableOk) told = Math.min(told, extra);
  const more = extra > told && !fresh.length;
  const alert = more && before.seen >= extra;
  return { bell: { told: alert ? extra : told, seen: more ? extra : 0, day }, alert };
}

const dayMonth = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

const urgencyText = (urgent) =>
  urgent === true ? 'Ca KHẨN.' : urgent === false ? 'Không khẩn.' : 'Chưa rõ mức khẩn, mở webapp để xem.';

/**
 * Nội dung hiện trên màn hình khóa: khoa mời, giờ, mức khẩn.
 * Cố ý không nhận tên, mã hồ sơ, ngày sinh hay chẩn đoán.
 */
export function caseMessages(fresh, department) {
  const item = (r) => ({ from: r.inviter, date: r.date, time: r.time, urgent: r.urgent });
  if (fresh.length > MAX_SEPARATE) {
    const urgent = fresh.filter((r) => r.urgent === true).length;
    const first = [...fresh].sort((a, b) => Number(b.urgent === true) - Number(a.urgent === true));
    return [
      {
        kind: 'case',
        title: `${urgent ? `🔴 ${urgent} KHẨN, ` : ''}${fresh.length} phiếu mời hội chẩn mới`,
        body: `Khoa ${department}: ${first
          .slice(0, 4)
          .map((r) => `${r.time} ${r.inviter}${r.urgent === true ? ' (khẩn)' : ''}`)
          .join('; ')}; … Mở webapp để xem đủ.`,
        tag: `many-${fresh[0].key.slice(0, 16)}`,
        items: first.slice(0, 20).map(item),
        keys: fresh.map((r) => r.key),
      },
    ];
  }
  return fresh.map((r) => ({
    kind: 'case',
    title: `${r.urgent === true ? '🔴 KHẨN: ' : ''}Hội chẩn tại ${r.inviter}`,
    body: r.upgraded
      ? `Phiếu mời khoa ${department} lúc ${r.time} ngày ${dayMonth(r.date)} vừa chuyển thành ca KHẨN.`
      : `Khoa ${department} được mời lúc ${r.time} ngày ${dayMonth(r.date)}. ${urgencyText(r.urgent)}`,
    tag: r.key.slice(0, 16),
    items: [item(r)],
    keys: [r.key],
  }));
}

/** Một dòng trong cửa sổ nổi trên máy khoa. Cùng giới hạn thông tin như trên. */
export const caseAlert = (r, now) => ({
  key: r.key,
  kind: 'case',
  from: r.inviter,
  date: r.date,
  time: r.time,
  urgent: r.urgent,
  upgraded: r.upgraded,
  at: now,
});

/** Ca khẩn đứng trước, rồi tới phiếu mới nhất. */
export const sortAlerts = (alerts) =>
  [...alerts].sort((a, b) => Number(b.urgent === true) - Number(a.urgent === true) || b.at - a.at);

export function alertsTitle(alerts, department) {
  const cases = alerts.filter((a) => a.kind === 'case');
  if (!cases.length) return 'Cần xem lại phần báo hội chẩn';
  const urgent = cases.filter((a) => a.urgent).length;
  return `${urgent ? `${urgent} ca KHẨN. ` : ''}Khoa ${department} có ${cases.length} phiếu mời hội chẩn`;
}

/** Thông báo của Windows chỉ hiện được vài dòng; nhiều hơn thì phải mở cửa sổ nổi để xem đủ. */
export const TOAST_LINES = 3;
export function toastText(alerts) {
  const lines = sortAlerts(alerts)
    .slice(0, TOAST_LINES)
    .map((a) => (a.kind === 'notice' ? a.body : `${a.time} ${a.from}${a.urgent ? ' (KHẨN)' : ''}`));
  const more = alerts.length - lines.length;
  return [...lines, ...(more > 0 ? [`và ${more} phiếu khác`] : [])].join('\n');
}

export const noticeAlert = (key, { title, body }, now) => ({ key, kind: 'notice', title, body, urgent: false, at: now });

/** Thêm dòng mới; trùng phiếu thì thay dòng cũ (phiếu vừa chuyển thành khẩn). */
export const mergeAlerts = (alerts, added, closed = []) => [
  ...alerts.filter((a) => !closed.includes(a.key) && !added.some((b) => b.key === a.key)),
  ...added,
];

/** Chuông webapp có số nhưng bảng không thấy phiếu nào của khoa: vẫn phải báo. */
export function bellMessage(count, department) {
  return {
    kind: 'notice',
    title: 'Có phiếu mời hội chẩn',
    body: `Chuông webapp báo ${count} phiếu mời khoa ${department}, nhưng không đọc được chi tiết. Mở webapp để xem.`,
    tag: 'bell',
  };
}

export const PROBLEMS = {
  login: 'Webapp đã đăng xuất. Cần đăng nhập lại trên máy khoa.',
  unreachable: 'Máy khoa không mở được webapp. Kiểm tra mạng nội bộ.',
  unreadable: 'Không đọc được bảng hội chẩn, có thể webapp vừa đổi giao diện.',
  busy: 'Có người đang dùng tab theo dõi vào việc khác trên máy khoa.',
};

export const problemMessage = (state) => ({
  kind: 'notice',
  title: '⚠️ Tạm ngừng báo hội chẩn',
  body: `${PROBLEMS[state]} Trong lúc này hãy tự xem webapp.`,
  tag: 'health',
});

const clock = (ms) => {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())} ngày ${p(d.getDate())}/${p(d.getMonth() + 1)}`;
};

export const recoveredMessage = (since) => ({
  kind: 'notice',
  title: 'Đã báo hội chẩn trở lại',
  body: `Bị gián đoạn từ ${clock(since)}. Phiếu của hôm nay đã được báo bù; phiếu của ngày trước hãy tự xem webapp.`,
  tag: 'health',
});

export const dailyMessage = (department, mine) => ({
  kind: 'notice',
  title: 'Báo hội chẩn đang hoạt động',
  body: `Hôm nay khoa ${department} có ${mine} phiếu mời tính đến lúc này. Sáng nào không thấy tin này thì kiểm tra máy khoa.`,
  tag: 'daily',
});

export const testMessage = () => ({
  kind: 'notice',
  title: 'Đã kết nối với máy khoa',
  body: 'Điện thoại này sẽ nhận thông báo khi khoa có phiếu mời hội chẩn.',
  tag: 'test',
});
