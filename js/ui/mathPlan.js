// 일자별 수학 진도표 (기본구간 · 심화구간 나란히 보기 — 주호네 진도표 양식 참고)
import { html, useState, useEffect, useMemo, useRef, Icon, Emo, Empty } from './core.js';
import * as M from '../model.js';
import { todayKey, addDays, dowOf, DAY_NAMES, vals } from '../util.js';

const MATH_RE = /(수학|원리해설|최상위|블랙라벨|에이급|개념원리|개념\+?유형|라이트\s*쎈|쎈|RPM|알피엠|일품|고쟁이|하이레벨|디딤돌|큐브|기적의|연산|구몬\s*수학|부등식|입체도형|일차함수|방정식|다항식|인수분해|유리수|무리수|피타고라스|확률|통계)/i;
const HARD_TAG_RE = /(\[심화\]|\(심화\)|심화구간|심화\s*[:\-·]|심화|고난도|경시|KMO)/i;
const BASIC_TAG_RE = /(\[기본\]|\(기본\)|기본구간|기본\s*[:\-·])/i;

const BOOKS = [
  { re: /원리\s*해설/i, name: '원리해설', bg: '#DCFCE7', fg: '#166534' },
  { re: /최상위\s*라이트/i, name: '최상위라이트', bg: '#ECFCCB', fg: '#3F6212' },
  { re: /최상위/i, name: '최상위', bg: '#FEF3C7', fg: '#92400E' },
  { re: /블랙\s*라벨/i, name: '블랙라벨', bg: '#BBF7D0', fg: '#14532D' },
  { re: /에이급|A급/i, name: '에이급', bg: '#166534', fg: '#FFFFFF' },
  { re: /개념\s*원리/i, name: '개념원리', bg: '#E0F2FE', fg: '#075985' },
  { re: /개념\s*\+?\s*유형/i, name: '개념+유형', bg: '#E0F2FE', fg: '#075985' },
  { re: /라이트\s*쎈/i, name: '라이트쎈', bg: '#EDE9FE', fg: '#5B21B6' },
  { re: /쎈/i, name: '쎈', bg: '#EDE9FE', fg: '#5B21B6' },
  { re: /RPM|알피엠/i, name: 'RPM', bg: '#FCE7F3', fg: '#9D174D' },
  { re: /일품/i, name: '일품', bg: '#1E3A5F', fg: '#FFFFFF' },
  { re: /고쟁이/i, name: '고쟁이', bg: '#312E81', fg: '#FFFFFF' },
  { re: /하이\s*레벨/i, name: '하이레벨', bg: '#4C1D95', fg: '#FFFFFF' },
  { re: /디딤돌/i, name: '디딤돌', bg: '#DBEAFE', fg: '#1E40AF' },
  { re: /큐브/i, name: '큐브', bg: '#E0E7FF', fg: '#3730A3' },
  { re: /기적/i, name: '기적', bg: '#FFEDD5', fg: '#9A3412' },
  { re: /구몬/i, name: '구몬', bg: '#F1F5F9', fg: '#334155' }
];

export function isMathTask(t) {
  if (!t || t.deleted) return false;
  if (t.subject === '수학') return true;
  const txt = `${t.title || ''} ${t.note || ''}`;
  return MATH_RE.test(txt);
}

export function hasMathPlan(kid) {
  if (!kid) return false;
  if (kid.id === 'bella') return true;
  for (const day of Object.values(kid.tasks || {})) {
    for (const t of Object.values(day || {})) if (isMathTask(t)) return true;
  }
  for (const wb of vals(kid.workbooks)) if (wb.active && isMathTask(wb)) return true;
  return false;
}

function classifyTrack(t) {
  const meta = `${t.track || ''} ${t.level || ''} ${t.section || ''}`;
  if (/hard|adv|심화/i.test(meta)) return 'hard';
  if (/basic|기본/i.test(meta)) return 'basic';
  const txt = `${t.title || ''} ${t.note || ''}`;
  if (HARD_TAG_RE.test(txt)) return 'hard';
  if (BASIC_TAG_RE.test(txt)) return 'basic';
  // 주호네 진도표 기준 교재·단계 자동 분류
  if (/(에이급|A급)/i.test(txt) && /step\s*[ab]\b/i.test(txt) && !/step\s*c\b/i.test(txt)) return 'hard';
  if (/블랙\s*라벨/i.test(txt) && /(step\s*3\b|대단원)/i.test(txt)) return 'hard';
  if (/최상위/i.test(txt) && !/라이트/i.test(txt)) return 'hard';
  if (/(일품|고쟁이|하이\s*레벨)/i.test(txt)) return 'hard';
  return 'basic';
}

function parseMathItem(kid, date, t) {
  let raw = String(t.title || '').trim();
  const note = String(t.note || '').trim();
  const track = classifyTrack(t);

  // 앞쪽 태그 제거 ([기본], [심화], 수학:, 기본 - 등)
  raw = raw
    .replace(/^\s*\[?\s*(?:기본구간|심화구간|기본|심화|수학)\s*\]?\s*[:\-·]?\s*/i, '')
    .replace(/^\s*\((?:기본구간|심화구간|기본|심화)\)\s*[:\-·]?\s*/i, '')
    .trim();

  // Week / Day 추출
  const combined = `${t.title || ''} ${note}`;
  const weekM = combined.match(/(?:Week|W)\s*(\d+)/i);
  const dayM = combined.match(/Day\s*(\d+)/i);
  const unitM = combined.match(/\b([1-3]-[12])\b/);

  // 교재 추출
  let book = null;
  for (const b of BOOKS) {
    if (b.re.test(raw)) {
      book = b;
      raw = raw.replace(b.re, '').replace(/^\s*[:\-·|/]\s*/, '').trim();
      break;
    }
  }
  if (!book && note) {
    for (const b of BOOKS) {
      if (b.re.test(note)) { book = b; break; }
    }
  }

  // 페이지 추출 (p.60~61, p60-61, 60~61쪽, 60 ~ 61)
  let pages = '';
  const pMatch = raw.match(/(?:p\.?\s*)(\d+\s*[~\-]\s*\d+|\d+)/i)
    || raw.match(/(\d+\s*[~\-]\s*\d+)\s*(?:p|쪽)/i)
    || raw.match(/\s(\d+\s*~\s*\d+)(?:\s|$)/);
  if (pMatch) {
    pages = pMatch[1].replace(/\s+/g, '').replace('-', '~');
    raw = raw.replace(pMatch[0], ' ').replace(/\s{2,}/g, ' ').trim();
  } else if (note) {
    const np = note.match(/(?:p\.?\s*)(\d+\s*[~\-]\s*\d+|\d+)/i);
    if (np) pages = np[1].replace(/\s+/g, '').replace('-', '~');
  }

  // 문제 수 / 인강 시간 추출
  let count = '';
  const cntM = `${raw} ${note}`.match(/(\d+\s*문제)/);
  if (cntM) {
    count = cntM[1].replace(/\s+/g, '');
    raw = raw.replace(cntM[0], ' ').replace(/\s{2,}/g, ' ').trim();
  }

  // 내용 정리
  let content = raw.replace(/^[\s·\-|/:,]+|[\s·\-|/:,]+$/g, '').trim();
  if (!content) content = String(t.title || '').trim();

  const sec = M.timerElapsed(M.timerOf(kid, date, t.id)) || t.studySec || 0;
  return {
    id: t.id,
    date,
    track,
    book,
    content,
    pages,
    count,
    note,
    unit: unitM ? unitM[1] : '',
    weekLabel: weekM ? `Week ${weekM[1]}` : '',
    dayNum: dayM ? Number(dayM[1]) : null,
    done: !!t.done,
    studySec: sec,
    task: t
  };
}

function weekKeyOf(date) {
  const dow = dowOf(date);
  return addDays(date, -((dow + 6) % 7)); // 월요일 기준 주 시작일
}
function fmtWeekBanner(monDate) {
  const sun = addDays(monDate, 6);
  const d1 = new Date(monDate + 'T00:00:00');
  const d2 = new Date(sun + 'T00:00:00');
  const wkOfMonth = Math.ceil(d1.getDate() / 7);
  return `${d1.getMonth() + 1}월 ${wkOfMonth}주 (${d1.getMonth() + 1}/${d1.getDate()}~${d2.getMonth() + 1}/${d2.getDate()})`;
}
function fmtShortDate(date) {
  const d = new Date(date + 'T00:00:00');
  return { md: `${d.getMonth() + 1}/${d.getDate()}`, dow: DAY_NAMES[d.getDay()] };
}

function collectMathRows(kid) {
  const byDate = new Map();
  const storedDates = Object.keys(kid.tasks || {}).filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k));

  for (const date of storedDates) {
    const day = (kid.tasks || {})[date] || {};
    for (const [id, t] of Object.entries(day)) {
      if (!isMathTask(t)) continue;
      if (!byDate.has(date)) byDate.set(date, new Map());
      byDate.get(date).set(id, { ...t, id });
    }
  }

  // 활성화된 수학 문제집 자동 배정도 일정 범위에 포함
  const mathWbs = vals(kid.workbooks).filter((wb) => wb.active && isMathTask(wb));
  if (mathWbs.length) {
    const today = todayKey(0);
    const allDates = [...byDate.keys()].sort();
    const minDate = allDates.length && allDates[0] < addDays(today, -7) ? allDates[0] : addDays(today, -7);
    const maxDate = allDates.length && allDates[allDates.length - 1] > addDays(today, 30) ? allDates[allDates.length - 1] : addDays(today, 30);
    let cur = minDate;
    let guard = 0;
    while (cur <= maxDate && guard < 150) {
      for (const wb of mathWbs) {
        const wt = M.workbookTaskFor(wb, cur);
        if (wt) {
          if (!byDate.has(cur)) byDate.set(cur, new Map());
          if (!byDate.get(cur).has(wt.id)) byDate.get(cur).set(wt.id, { ...wt, done: false, virtual: true });
        }
      }
      cur = addDays(cur, 1);
      guard++;
    }
  }

  const dates = [...byDate.keys()].sort();
  return dates.map((date, idx) => {
    const rawTasks = [...byDate.get(date).values()]
      .sort((a, b) => ((a.order ?? 5) - (b.order ?? 5)) || String(a.title).localeCompare(String(b.title)));
    const items = rawTasks.map((t) => parseMathItem(kid, date, t));
    const basic = items.filter((x) => x.track === 'basic');
    const hard = items.filter((x) => x.track === 'hard');
    const weekTag = items.find((x) => x.weekLabel)?.weekLabel || '';
    const dayNum = items.find((x) => x.dayNum != null)?.dayNum ?? (idx + 1);
    return {
      date,
      weekKey: weekTag || weekKeyOf(date),
      weekLabel: weekTag || fmtWeekBanner(weekKeyOf(date)),
      dayNum,
      basic,
      hard,
      allDone: items.length > 0 && items.every((x) => x.done),
      anyDone: items.some((x) => x.done)
    };
  });
}

function TrackCell({ items, isPast, onPick, divider = false }) {
  const divCls = divider ? ' mp-div' : '';
  if (!items.length) return html`<td class=${'mp-cell mp-empty' + divCls} colspan="4">—</td>`;
  return html`
    <td class="mp-cell mp-main">
      ${items.map((it) => html`<div key=${it.id} class=${'mp-item' + (it.done ? ' done' : '')} onClick=${onPick}>
        <div class="mp-item-top">
          ${it.book && html`<span class="mp-book" style=${`background:${it.book.bg};color:${it.book.fg}`}>${it.book.name}</span>`}
          ${it.unit && html`<span class="mp-unit">${it.unit}</span>`}
          <span class="mp-content">${it.content}</span>
        </div>
        ${it.count && html`<div class="mp-sub">${it.count}</div>`}
      </div>`)}
    </td>
    <td class="mp-cell mp-num">
      ${items.map((it) => html`<div key=${it.id} class=${'mp-line' + (it.done ? ' done' : '')}>${it.pages || '—'}</div>`)}
    </td>
    <td class="mp-cell mp-time">
      ${items.map((it) => html`<div key=${it.id} class="mp-line">${it.studySec > 0 ? M.fmtDur(it.studySec) : '—'}</div>`)}
    </td>
    <td class=${'mp-cell mp-chk' + divCls}>
      ${items.map((it) => html`<div key=${it.id} class="mp-line">
        ${it.done
          ? html`<span class="mp-st ok" title="완료"><${Icon} name="check" size=${13} stroke=${3} /></span>`
          : isPast
            ? html`<span class="mp-st late" title="미완료">밀림</span>`
            : html`<span class="mp-st todo" title="예정"></span>`}
      </div>`)}
    </td>
  `;
}

export function MathPlanTable({ kid, onPickDate }) {
  const [filter, setFilter] = useState('all'); // all | todo | done
  const today = todayKey(0);
  const rows = useMemo(() => collectMathRows(kid), [kid]);
  const wrapRef = useRef(null);
  const focusRef = useRef(null);

  const stats = useMemo(() => {
    let bAll = 0, bDone = 0, hAll = 0, hDone = 0;
    for (const r of rows) {
      bAll += r.basic.length;
      bDone += r.basic.filter((x) => x.done).length;
      hAll += r.hard.length;
      hDone += r.hard.filter((x) => x.done).length;
    }
    const total = bAll + hAll;
    const done = bDone + hDone;
    return { bAll, bDone, hAll, hDone, total, done, pct: total ? Math.round((done / total) * 100) : 0 };
  }, [rows]);

  const visible = useMemo(() => {
    if (filter === 'todo') return rows.filter((r) => !r.allDone);
    if (filter === 'done') return rows.filter((r) => r.anyDone);
    return rows;
  }, [rows, filter]);

  // 오늘 또는 가장 가까운 예정 날짜 찾기
  const focusDate = useMemo(() => {
    const exact = visible.find((r) => r.date === today);
    if (exact) return exact.date;
    const next = visible.find((r) => r.date > today);
    if (next) return next.date;
    return visible.length ? visible[visible.length - 1].date : null;
  }, [visible, today]);

  function scrollToFocus() {
    if (focusRef.current) {
      focusRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }
  useEffect(() => {
    if (focusRef.current) {
      focusRef.current.scrollIntoView({ behavior: 'auto', block: 'center' });
    }
  }, [focusDate]);

  if (!rows.length) {
    return html`<section class="card fill">
      <div class="card-h"><${Emo} name="Abacus" size=${28} /><div class="grow"><h2>수학 진도표</h2><div class="muted small">일자별 기본 · 심화 한눈에 보기</div></div></div>
      <${Empty} emoji="Abacus" title="등록된 수학 숙제가 아직 없어요" sub="일자별 수학 숙제가 등록되면 기본구간과 심화구간 표로 자동 정리돼요" />
    </section>`;
  }

  let lastWeek = null;

  return html`<section class="card fill mp-card">
    <div class="mp-head">
      <div class="row between wrap" style="gap:8px">
        <div class="row" style="gap:8px;min-width:0">
          <${Emo} name="Abacus" size=${26} />
          <div style="min-width:0">
            <h2 style="font-size:17px;line-height:1.2">${kid.profile.name} 수학 진도표</h2>
            <div class="tiny muted">전체 ${stats.done}/${stats.total} (${stats.pct}%) · 기본 ${stats.bDone}/${stats.bAll}${stats.hAll > 0 ? ` · 심화 ${stats.hDone}/${stats.hAll}` : ''}</div>
          </div>
        </div>
        <div class="row" style="gap:6px">
          <div class="mp-filters">
            <button class=${filter === 'all' ? 'on' : ''} onClick=${() => setFilter('all')}>전체</button>
            <button class=${filter === 'todo' ? 'on' : ''} onClick=${() => setFilter('todo')}>미완료</button>
            <button class=${filter === 'done' ? 'on' : ''} onClick=${() => setFilter('done')}>완료</button>
          </div>
          <button class="btn sm" onClick=${scrollToFocus} title="오늘 날짜로 이동">오늘</button>
        </div>
      </div>
    </div>

    <div class="mp-wrap" ref=${wrapRef}>
      <table class="mp-table">
        <thead>
          <tr class="mp-th-top">
            <th class="mp-sticky mp-th-date" rowspan="2">일자</th>
            <th class="mp-th-basic" colspan="4">기본구간</th>
            <th class="mp-th-hard" colspan="4">심화구간</th>
          </tr>
          <tr class="mp-th-sub">
            <th class="mp-sub-basic">교재 · 학습내용</th>
            <th class="mp-sub-basic mp-w-pg">페이지</th>
            <th class="mp-sub-basic mp-w-tm">시간</th>
            <th class="mp-sub-basic mp-w-ok">완료</th>
            <th class="mp-sub-hard">교재 · 학습내용</th>
            <th class="mp-sub-hard mp-w-pg">페이지</th>
            <th class="mp-sub-hard mp-w-tm">시간</th>
            <th class="mp-sub-hard mp-w-ok">완료</th>
          </tr>
        </thead>
        <tbody>
          ${visible.map((r) => {
            const showWeek = r.weekKey !== lastWeek;
            lastWeek = r.weekKey;
            const isToday = r.date === today;
            const isPast = r.date < today;
            const sd = fmtShortDate(r.date);
            const pick = () => onPickDate && onPickDate(r.date);
            return html`
              ${showWeek && html`<tr key=${'w_' + r.weekKey} class="mp-week-row">
                <td colspan="9"><span class="mp-week-pill">${r.weekLabel}</span></td>
              </tr>`}
              <tr key=${r.date} ref=${r.date === focusDate ? focusRef : null}
                  class=${'mp-row' + (isToday ? ' today' : '') + (r.allDone ? ' all-done' : '')}>
                <td class="mp-sticky mp-date" onClick=${pick} title="눌러서 이 날짜 숙제로 이동">
                  <div class="mp-day-n">${isToday ? html`<span class="mp-today-tag">오늘</span>` : `D${r.dayNum}`}</div>
                  <div class="mp-md">${sd.md} <span class=${'mp-dow' + (sd.dow === '토' ? ' sat' : sd.dow === '일' ? ' sun' : '')}>(${sd.dow})</span></div>
                </td>
                <${TrackCell} items=${r.basic} isPast=${isPast} onPick=${pick} divider=${true} />
                <${TrackCell} items=${r.hard} isPast=${isPast} onPick=${pick} />
              </tr>
            `;
          })}
        </tbody>
      </table>
    </div>
    <div class="mp-foot tiny muted">날짜나 항목을 누르면 해당 일자의 숙제 화면으로 이동해요 · 좌우로 밀면 기본·심화 구간을 함께 볼 수 있어요</div>
  </section>`;
}
