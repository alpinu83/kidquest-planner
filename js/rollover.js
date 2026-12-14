// 수학 진도표(math_YYYYMMDD_a|b) 주간 이월 규칙
// 1) 월~금에 못 한 것은 그 주 주말까지 하기 (잠금 규칙 그대로, 여기서는 건드리지 않음)
// 2) 그 주 일요일이 지나도 못 한 것은 다음 주로 넘김
//    - 기본(_a)·심화(_b) 둘 다 같은 방식: 못 한 것을 맨 앞에 끼워 넣고, 뒤 일정을 통째로 한 칸씩 밀기
//      (각 숙제가 다음 숙제의 날짜를 받음 → 하루에 기본 1개·심화 1개를 넘지 않음)
//    - 맨 끝은 그 숙제가 평소 있던 요일에 이어 붙임 (토·일·쉬는 기간 제외)
// 3) 한 날에 같은 종류가 2개 이상 쌓여 있으면(예전 방식으로 얹힌 것) 같은 방식으로 풀어 놓음
import * as db from './store.js';

export const PLAN_ID = /^math_\d{8}_(a|b)$/;
const OFF_RANGES = [['2026-12-25', '2027-01-03']]; // 여행 등 숙제 없는 기간

const pad = (n) => String(n).padStart(2, '0');
function addD(s, n) { const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
const dow = (s) => new Date(s + 'T00:00:00').getDay();
// 토·일은 진도표 숙제 없음 (주말은 주중에 밀린 것 따라잡는 날)
const isOff = (s) => dow(s) === 0 || dow(s) === 6 || OFF_RANGES.some(([a, b]) => s >= a && s <= b);
const mondayOf = (s) => addD(s, -((dow(s) + 6) % 7));

// 기본 숙제 양(대략 쪽수): 제목의 p.X-Y > 메모의 N장 > N문제 > 모르면 3
export function planLoad(t) {
  if (!t) return 0;
  const m = String(t.title || '').match(/p\.\s*(\d+)\s*(?:[-~]\s*(\d+))?/);
  if (m) return m[2] ? Math.max(1, Number(m[2]) - Number(m[1]) + 1) : 1;
  const note = String(t.note || '');
  const j = note.match(/(\d+(?:\.\d+)?)\s*장/); if (j) return Number(j[1]) * 2;
  const q = note.match(/(\d+)\s*문제/); if (q) return Math.ceil(Number(q[1]) / 3);
  return 3;
}

// 한 종류(기본 또는 심화) 통째로 밀기: 못 한 것 + 앞으로 할 것을 순서대로 날짜 칸에 하나씩
function shiftTrack(late, fut, start, mon) {
  // 순서는 원래 진도표 순서(숙제 번호의 날짜) → 책 쪽 순서가 섞이지 않음
  const list = [...late, ...fut].sort((x, y) => x.id.localeCompare(y.id));
  if (!list.length) return [];
  // 날짜 칸 = 앞으로 할 숙제가 있는 날(같은 날은 한 칸) → 모자라면 평소 요일로 뒤에 이어 붙임
  const slots = [...new Set(fut.map((r) => r.d))].sort();
  const wd = new Set(slots.map(dow));
  const okDay = (d) => !isOff(d) && (!wd.size || wd.has(dow(d)));
  let nx = slots.length ? addD(slots[slots.length - 1], 1) : start;
  for (let g = 0; slots.length < list.length && g < 3000; g++) { if (okDay(nx)) slots.push(nx); nx = addD(nx, 1); }
  const moves = [];
  list.forEach((r, i) => { const to = slots[i]; if (to && to !== r.d) moves.push({ ...r, to, late: r.d < mon }); });
  return moves;
}

export function rolloverCalc(tasks, cfg, today, hour) {
  const mon = mondayOf(today);
  let start = hour >= 15 ? addD(today, 1) : today; // 오후에 처음 열리면 내일부터
  while (isOff(start)) start = addD(start, 1);
  const rows = [];
  for (const [d, day] of Object.entries(tasks || {})) for (const [id, t] of Object.entries(day || {})) if (t && !t.deleted && !t.superseded && PLAN_ID.test(id)) rows.push({ d, id, t, tr: id.slice(-1) });
  const byOrder = (x, y) => x.d.localeCompare(y.d) || x.id.localeCompare(y.id);
  const late = rows.filter((r) => r.d < mon && !r.t.done).sort(byOrder);
  const moves = [], cnt = { a: 0, b: 0 };
  for (const tr of ['a', 'b']) {
    const lt = late.filter((r) => r.tr === tr);
    const fut = rows.filter((r) => r.tr === tr && r.d >= start && !r.t.done).sort(byOrder);
    const per = {};
    for (const r of fut) per[r.d] = (per[r.d] || 0) + 1;
    const stacked = Object.values(per).some((n) => n > 1);
    if (!lt.length && !stacked) continue;
    cnt[tr] = lt.length;
    moves.push(...shiftTrack(lt, fut, start, mon));
  }
  if (!moves.length) return null;
  return { mon, start, moves, a: cnt.a, b: cnt.b };
}

export function runRollover(kid, now) {
  now = now || new Date();
  const cfg = kid && kid.limits && kid.limits.mathRollover;
  if (!cfg || cfg.on === false) return null;
  const today = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());
  const r = rolloverCalc(kid.tasks, cfg, today, now.getHours());
  if (!r || !r.moves.length) return null;
  const up = {};
  for (const m of r.moves) {
    const t = { ...m.t };
    if (m.late && !String(t.note || '').startsWith('↪')) t.note = '↪ ' + Number(m.d.slice(5, 7)) + '/' + Number(m.d.slice(8)) + ' 밀린 것' + (t.note ? ' · ' + t.note : '');
    up['kids/' + kid.id + '/tasks/' + m.d + '/' + m.id] = null;
    up['kids/' + kid.id + '/tasks/' + m.to + '/' + m.id] = t;
  }
  up['kids/' + kid.id + '/limits/mathRollover/last'] = { at: Date.now(), week: r.mon, a: r.a, b: r.b, moved: r.moves.length };
  db.multi(up);
  return r;
}
