// 수학 진도표(math_YYYYMMDD_a|b) 주간 이월 규칙
// 1) 월~금에 못 한 것은 그 주 주말까지 하기 (잠금 규칙 그대로, 여기서는 건드리지 않음)
// 2) 그 주 일요일이 지나도 못 한 것은 다음 주로 넘김
//    - 기본(_a): 앞으로 남은 기본 일정을 뒤로 밀고, 못 한 것을 맨 앞에 끼워 넣기
//    - 심화(_b): 고른 요일(기본: 월·목·금, 화·수는 학원) 중 기본 양이 적은 날에 하루 1개씩 얹기
import * as db from './store.js';

export const PLAN_ID = /^math_\d{8}_(a|b)$/;
export const ROLL_DEFAULT_DAYS = [1, 4, 5];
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

export function rolloverCalc(tasks, cfg, today, hour) {
  cfg = cfg || {};
  const mon = mondayOf(today);
  let start = hour >= 15 ? addD(today, 1) : today; // 오후에 처음 열리면 내일부터
  while (isOff(start)) start = addD(start, 1);
  const rows = [];
  for (const [d, day] of Object.entries(tasks || {})) for (const [id, t] of Object.entries(day || {})) if (t && !t.deleted && !t.superseded && PLAN_ID.test(id)) rows.push({ d, id, t, tr: id.slice(-1) });
  const byOrder = (x, y) => x.d.localeCompare(y.d) || x.id.localeCompare(y.id);
  const late = rows.filter((r) => r.d < mon && !r.t.done).sort(byOrder);
  if (!late.length) return null;
  const moves = [];
  // 기본: 끼워 넣고 뒤로 밀기
  const lateA = late.filter((r) => r.tr === 'a');
  const futA = rows.filter((r) => r.tr === 'a' && r.d >= start && !r.t.done).sort(byOrder);
  const slots = futA.map((r) => r.d);
  let nx = slots.length ? addD(slots[slots.length - 1], 1) : start;
  while (slots.length < lateA.length + futA.length) { if (!isOff(nx)) slots.push(nx); nx = addD(nx, 1); }
  const aOn = {};
  for (const r of rows) if (r.tr === 'a' && r.d >= start && r.t.done) aOn[r.d] = (aOn[r.d] || 0) + planLoad(r.t);
  [...lateA, ...futA].forEach((r, i) => { const to = slots[i]; aOn[to] = (aOn[to] || 0) + planLoad(r.t); if (to !== r.d) moves.push({ ...r, to, late: r.d < mon }); });
  // 심화: 기본 양이 적은 날에 하루 1개씩
  const lateB = late.filter((r) => r.tr === 'b');
  if (lateB.length) {
    const days = (cfg.days && cfg.days.length ? cfg.days : ROLL_DEFAULT_DAYS).map(Number);
    const bOn = {};
    for (const r of rows) if (r.tr === 'b' && r.d >= start) bOn[r.d] = (bOn[r.d] || 0) + 1;
    let end = addD(start, 13), cand = [];
    for (let g = 0; g < 40; g++) {
      cand = [];
      for (let d = start; d <= end; d = addD(d, 1)) if (!isOff(d) && days.includes(dow(d))) cand.push(d);
      if (cand.length >= lateB.length) break;
      end = addD(end, 7);
    }
    const score = (d) => (aOn[d] || 0) + Math.max(0, (bOn[d] || 0) - 1) * 3;
    const pick = cand.slice().sort((x, y) => score(x) - score(y) || x.localeCompare(y)).slice(0, lateB.length).sort();
    lateB.forEach((r, i) => { if (pick[i]) moves.push({ ...r, to: pick[i], late: true }); });
  }
  return { mon, start, moves, a: lateA.length, b: lateB.length };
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
