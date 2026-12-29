/**
 * Được chèn vào tab theo dõi. Chỉ trả lời khi background hỏi, không tự chạy gì
 * (tab nằm nền nên bộ hẹn giờ của trang bị Chrome làm chậm).
 *
 * Không biết trước mã nguồn webapp nên dò theo chữ hiện trên màn hình
 * ("Khoa được mời:", "MHS", "Tải lại"…) thay vì theo tên class.
 */
globalThis.__hcReader = (() => {
  const state = (globalThis.__hcState ??= { lastInput: 0, listening: false });
  if (!state.listening) {
    state.listening = true;
    // isTrusted: chỉ tính thao tác của người, không tính cú bấm do extension tạo ra.
    for (const type of ['pointerdown', 'keydown', 'wheel']) {
      addEventListener(type, (e) => e.isTrusted && (state.lastInput = Date.now()), {
        capture: true,
        passive: true,
      });
    }
  }

  const clean = (s) => s.normalize('NFC').replace(/\s+/g, ' ').trim();
  const same = (a, b) => clean(a).toLowerCase() === b;

  /** Các mẩu chữ theo đúng thứ tự trên trang. Mẩu liền nhau trong cùng một thẻ được ghép lại. */
  function tokens(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const out = [];
    let last = null;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const el = node.parentElement;
      if (!el || /^(script|style|noscript|template)$/i.test(el.tagName)) continue;
      let before = node.previousSibling;
      while (before?.nodeType === Node.COMMENT_NODE) before = before.previousSibling;
      if (last && before === last.node) last.text += node.data;
      else out.push((last = { el, text: node.data }));
      last.node = node;
    }
    return out.map((t) => ({ el: t.el, text: clean(t.text) })).filter((t) => t.text);
  }

  const INVITED = /^khoa được mời\s*:\s*/i;
  const INVITER = /^khoa mời\s*:\s*/i;
  const TIME = /(?<!\d)(\d{1,2}):(\d{2})(?!\d)/;
  const DATE = /(?<!\d)(\d{1,2})\/(\d{1,2})\/(\d{4})(?!\d)/;
  const MHS = /MHS\s*:?\s*([\w.-]*\d[\w.-]*)/i;
  const DONE = /^đã (hc|hội chẩn)\b|^kết quả hc\s*:/i;
  const URGENT = /(^|[^\p{L}])khẩn(?!\p{L})/iu;
  const URGENT_ALONE = /^(ca |hc |mời |mời hc )?khẩn( cấp)?( ?\(x\))?!*$/i;
  const NOT_URGENT = /không khẩn/i;

  const pad = (n) => String(n).padStart(2, '0');
  const isVisible = (el) => el.getClientRects().length > 0;

  /** Từ nhãn "Khoa được mời:" đi ngược lên tới khối chứa đủ giờ, ngày và mã hồ sơ = một phiếu. */
  function findRow(anchor) {
    let cell = anchor;
    for (let row = anchor.parentElement; row && row !== document.body; row = row.parentElement) {
      const list = tokens(row);
      if (list.filter((t) => INVITED.test(t.text)).length > 1) return null;
      if (
        list.some((t) => MHS.test(t.text)) &&
        list.some((t) => TIME.test(t.text)) &&
        list.some((t) => DATE.test(t.text))
      ) {
        return { row, cell, list };
      }
      cell = row;
    }
    return null;
  }

  function splitDepartments(list) {
    return list.flatMap((s) => s.split(/[,;]/)).map(clean).filter(Boolean);
  }

  const plain = (s) => clean(s).toLowerCase().replace(/^khoa /, '').replace(/\s*[-–—]\s*/g, '-');

  function parseRow({ row, cell, list }) {
    const inCell = tokens(cell).map((t) => t.text);
    const at = inCell.findIndex((s) => INVITED.test(s));
    const from = inCell.findIndex((s) => INVITER.test(s));
    if (at < 0 || from < 0 || from > at) return null;
    const inviter = clean([inCell[from].replace(INVITER, ''), ...inCell.slice(from + 1, at)].join(' '));
    const invited = splitDepartments([inCell[at].replace(INVITED, ''), ...inCell.slice(at + 1)]);
    const time = list.find((t) => TIME.test(t.text)).text.match(TIME);
    const date = list.find((t) => DATE.test(t.text)).text.match(DATE);
    const mhs = list.find((t) => MHS.test(t.text)).text.match(MHS)[1];
    if (!inviter || !invited.length) return null;

    const isAfter = (t) =>
      !cell.contains(t.el) && cell.compareDocumentPosition(t.el) & Node.DOCUMENT_POSITION_FOLLOWING;
    const result = list.filter(isAfter).map((t) => t.text);
    const head = list.filter((t) => !cell.contains(t.el) && !isAfter(t));
    const names = invited.map(plain);
    const allDone = head.some((t) => /^đã (hc|hội chẩn)$/i.test(t.text));
    // Mỗi khoa được mời có một khung riêng ở cột kết quả, mở đầu bằng tên khoa.
    const done = invited.map((_, i) => {
      if (allDone) return true;
      const start = result.findIndex((s) => plain(s) === names[i]);
      if (start < 0) return false;
      const length = result.slice(start + 1).findIndex((s) => names.includes(plain(s)));
      return result
        .slice(start + 1, length < 0 ? undefined : start + 1 + length)
        .some((s) => DONE.test(s));
    });

    // Trong ô chẩn đoán chỉ nhận nhãn đứng riêng, để "mổ khẩn (16/12)" không bị hiểu là ca khẩn.
    const diagnosis = list.find((t) => /^chẩn đoán\s*:/i.test(t.text))?.el;
    const diagnosisCell = diagnosis && [...row.children].find((c) => c.contains(diagnosis));
    const urgent = list.some((t) => {
      if (NOT_URGENT.test(t.text) || t.el.closest('button, a')) return false;
      if (diagnosisCell?.contains(t.el) || isAfter(t)) return URGENT_ALONE.test(t.text);
      return t.text.length <= 25 && URGENT.test(t.text);
    });

    const day = `${date[3]}-${pad(date[2])}-${pad(date[1])}`;
    const hour = `${pad(time[1])}:${time[2]}`;
    return {
      // Có mã hồ sơ: background băm ngay khi nhận, không lưu lại.
      rawId: [mhs, day, hour, plain(inviter)].join('|'),
      inviter,
      invited: invited.map((name, i) => ({ name, id: names[i], done: done[i] })),
      date: day,
      time: hour,
      urgent,
    };
  }

  /** Con số trong ô thống kê có nhãn cho trước, ví dụ "Ca khẩn" → 0. */
  function card(all, label) {
    for (const t of all.filter((x) => same(x.text, label))) {
      let box = t.el;
      for (let i = 0; i < 4 && box && box !== document.body; i += 1, box = box.parentElement) {
        const number = tokens(box).find((x) => /^\d+$/.test(x.text));
        if (number) return Number(number.text);
      }
    }
    return null;
  }

  /** Số đỏ ở chuông. 0 = có chuông nhưng không có số; null = không tìm thấy chuông. */
  function bell() {
    const icons = [
      ...document.querySelectorAll(
        '[class*="bell" i], [data-icon*="bell" i], [aria-label*="thông báo" i], [aria-label*="notification" i]',
      ),
    ].filter((el) => isVisible(el) && el.getBoundingClientRect().top + scrollY < 120);
    for (const icon of icons) {
      let box = icon;
      for (let i = 0; i < 4 && box; i += 1, box = box.parentElement) {
        if (box.getBoundingClientRect().width > 120) break;
        const titled = box.querySelector('sup[title]')?.getAttribute('title');
        const number = titled ?? tokens(box).find((t) => /^\d+\+?$/.test(t.text))?.text;
        if (number) return parseInt(number, 10) || 0;
      }
    }
    return icons.length ? 0 : null;
  }

  /** Chỉ nhận class "disabled" đứng riêng; "disabled:opacity-50" của Tailwind không phải nút đang tắt. */
  const isOff = (el) =>
    [el, el.parentElement, ...el.children].some(
      (x) =>
        x &&
        (x.disabled ||
          x.getAttribute('aria-disabled') === 'true' ||
          /(^|\s|-)disabled(\s|$)/i.test(x.getAttribute('class') ?? '')),
    );

  function nextButton() {
    const found = [
      ...document.querySelectorAll(
        '[class*="paginator-next" i], [class*="pagination-next" i], [aria-label*="next page" i], [title*="next page" i], [aria-label*="trang sau" i], [title*="trang sau" i], [aria-label*="trang tiếp" i], [title*="trang tiếp" i], [rel="next"]',
      ),
    ].map((el) => el.closest('button, a, li, [role="button"]') ?? el);
    return found.find((el) => isVisible(el) && !isOff(el));
  }

  const isLogin = () =>
    [...document.querySelectorAll('input[type="password"]')].some(isVisible) ||
    /\/(login|signin|sign-in|dang-nhap)\b/i.test(location.pathname);

  const localDay = (ms) => {
    const d = new Date(ms);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };

  function banner() {
    if (document.getElementById('hc-watch-banner')) return;
    const bar = document.createElement('div');
    bar.id = 'hc-watch-banner';
    bar.textContent =
      'Tab này đang được dùng để báo hội chẩn. Xin đừng đóng; cần dùng webapp thì mở tab khác.';
    bar.style.cssText =
      'position:fixed;left:0;right:0;bottom:0;z-index:2147483647;padding:6px 12px;background:#0b5c4f;color:#fff;font:600 13px/1.4 system-ui,sans-serif;text-align:center;pointer-events:none';
    // Đặt ngoài <body> để không lẫn vào phần chữ đang đọc.
    document.documentElement.append(bar);
  }

  return {
    probe() {
      banner();
      return {
        route: location.pathname + location.hash,
        login: isLogin(),
        idleMs: Date.now() - state.lastInput,
        touched: state.lastInput > 0,
        ageMs: Date.now() - performance.timeOrigin,
        loadedDay: localDay(performance.timeOrigin),
        today: localDay(Date.now()),
      };
    },

    /** Trả tab lại cho người đang dùng. */
    release() {
      document.getElementById('hc-watch-banner')?.remove();
    },

    refresh() {
      const button = [...document.querySelectorAll('button, [role="button"], a')].find(
        (el) => same(el.textContent, 'tải lại') && isVisible(el) && !isOff(el),
      );
      button?.click();
      return Boolean(button);
    },

    read() {
      const all = tokens(document.body);
      const anchors = all.filter((t) => INVITED.test(t.text) && isVisible(t.el));
      const rows = anchors.map((t) => {
        const found = findRow(t.el);
        return found && parseRow(found);
      });
      return {
        route: location.pathname + location.hash,
        login: isLogin(),
        rows: rows.filter(Boolean),
        unparsed: rows.filter((r) => !r).length,
        total: card(all, 'tổng lượt mời'),
        urgentTotal: card(all, 'ca khẩn'),
        bell: bell(),
        hasNext: Boolean(nextButton()),
      };
    },

    nextPage() {
      const button = nextButton();
      (button?.querySelector('button, a') ?? button)?.click();
      return Boolean(button);
    },

    /** Khung HTML của trang để sửa phần đọc khi webapp đổi giao diện: chữ thành x, số thành 0. */
    sample() {
      const KEEP =
        /^(stt|ngày ?\/ ?giờ|khoa mời|khoa được mời|mhs|ns|chẩn đoán|vấn đề mời hc|kết quả hc|kết quả \/ nhận xét|chưa có người nhận tin|đã hc|đã hội chẩn|chờ báo tin|đang hc \(1 phần\)|ca khẩn|khẩn|khẩn \(x\)|không khẩn|tổng lượt mời|tải lại|ghi chú|thao tác|xem his|phù hợp|bs|khoa mời → khoa được mời)\s*:?$/i;
      const mask = (s) =>
        KEEP.test(clean(s)) ? s : s.replace(/\p{L}\p{M}*/gu, 'x').replace(/\d/g, '0');
      const copy = document.body.cloneNode(true);
      copy.querySelectorAll('script, style, noscript, iframe, img, canvas').forEach((el) => el.remove());
      for (const el of copy.querySelectorAll('*')) {
        for (const { name, value } of [...el.attributes]) {
          if (['class', 'role', 'type', 'disabled', 'aria-disabled', 'colspan', 'rowspan'].includes(name)) continue;
          if (['aria-label', 'title', 'placeholder'].includes(name)) el.setAttribute(name, mask(value));
          else el.removeAttribute(name);
        }
        if (el.tagName === 'TEXTAREA') el.textContent = mask(el.textContent);
      }
      const walker = document.createTreeWalker(copy, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_COMMENT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        n.data = n.nodeType === Node.COMMENT_NODE ? '' : mask(n.data);
      }
      return copy.outerHTML;
    },
  };
})();
