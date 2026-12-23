// 답 입력 채점 (v2.16.0, ①② 칸별 채점 v2.16.3)
// 수학 숙제를 다 풀고 완료를 누르면 문제별 답을 입력 → 바로 맞음/틀림 (정답은 안 보여줌)
// - 채점하면 칸이 잠김. 틀린 문제는 ✗를 눌러 지우고 다시 적기 (채점을 두 번 눌러도 기회 안 줄어요), 같은 문제 5번 틀리면 입력 잠금 → 아빠 확인
// - 입력한 문제가 모두 맞아야(또는 아빠 확인으로 넘어가야) 숙제 완료
// - 처음에 틀린 문제는 오늘 고쳐도 주말 오답노트에 자동으로 들어감 (쪽 사진이 있으면 사진에서 네모로 감싸 문제 그림을 붙일 수 있음)
// - 아빠가 책에 채점했으면 아이가 문제마다 ○/✗를 눌러 넣음 → 틀린 횟수·오답노트가 다른 채점과 똑같이 처리됨 (by: 'dad')
// - 풀이 참조·그림·예시 답·서술형 문제는 입력 없이 아빠 확인
// - "답 입력 안 하고 완료"를 고르면 아빠가 채점 → 틀린 번호 표시 → 아이가 다시 풀기 → 아빠 확인
// 저장: kids/{아이}/oat/checks/{날짜}/{할일ID} = { at, title, book, part, status, q, wrong, ... }
//   status: open(입력 중) · pass(통과) · skip(입력 안 함) · fix(아빠가 틀린 번호 표시) · redo(아이가 다시 풀었음) · closed(아빠 확인 끝)
//   q/{문제키} = { i: [칸별 입력], n: 채점 횟수, st: ok|bad|chk|lock, w: 처음에 틀렸는지, by: 'dad'(아빠 채점을 아이가 넣음) }
import * as db from './store.js';
import * as O from './oat.js';
import { partsOf, judge, cellsOf, shapeHint, cellKind, koCell, alCell, cellFill } from './answer.js';
import { uid } from './util.js';

export const MAX_TRIES = 5;
// 채점 기회는 아빠가 아이마다 정함: 1·3·5(기본)·제한 없음(0) (하루알과 같은 규칙). 바꾼 값은 다음 숙제부터: 처음 채점할 때 그 숙제 기록(max)에 고정
export const TRY_CHOICES = [1, 3, 5, 0];
export const triesOf = (kid) => { const v = ((kid && kid.limits) || {}).gradeTries; if (v === undefined || v === null || v === '') return MAX_TRIES; const n = Number(v); return n === 0 ? 0 : Number.isInteger(n) && n >= 1 && n <= 10 ? n : MAX_TRIES; };
export const setTries = (kidId, n) => db.set(`kids/${kidId}/limits/gradeTries`, n);
export const maxOf = (kid, c) => (c && c.max !== undefined && c.max !== null ? Number(c.max) : triesOf(kid));
// 쓴 기회 = 채점 횟수 - 사진 AI가 채운 답이라 안 센 횟수(fr)
export const usedOf = (c) => Math.max(0, (Number(c && c.n) || 0) - (Number(c && c.fr) || 0));
export const leftOf = (c, max) => (Number(max) === 0 ? '∞' : Math.max(0, Number(max) - usedOf(c)));
const S = () => db.getState();

export const ansOn = (kid) => !!kid && ((kid.limits || {}).oatAnswer !== false);
export const setAnsOn = (kidId, v) => db.set(`kids/${kidId}/limits/oatAnswer`, !!v);
// 답 모양 힌트 (분수·대분수·좌표 칸, 부등호 버튼, '소수' 같은 안내): 기본은 끔 (v2.19.0) → 모든 칸이 같은 수식 칸
// kids/{아이}/limits/ansShape = true면 예전처럼 모양 칸을 보여 줌
export const shapeOn = (kid) => !!kid && (kid.limits || {}).ansShape === true;
export const setShape = (kidId, v) => db.set(`kids/${kidId}/limits/ansShape`, !!v);
// 수식 버튼 단계 1~3 (아이가 고름 · 기본: 5학년 이상 3, 4학년 2, 그 아래 1)
export const kbLevel = (kid) => { const v = Number(((kid && kid.limits) || {}).mathKb); if (v >= 1 && v <= 3) return v; const g = Number(((kid && kid.profile) || {}).grade) || 3; return g >= 5 ? 3 : g >= 4 ? 2 : 1; };
export const setKbLevel = (kidId, n) => db.set(`kids/${kidId}/limits/mathKb`, Math.max(1, Math.min(3, Number(n) || 1)));
export const checkOf = (kid, date, taskId) => ((((kid && kid.oat) || {}).checks || {})[date] || {})[taskId] || null;
export const wantsCheck = (kid, date, t) => ansOn(kid) && O.isOatTask(t) && !t.done && !t.lockedDone;

// 숙제 쪽의 정답표 묶음 (같은 번호표가 이어지는 쪽끼리 한 묶음)
export async function sheetFor(t) {
  const info = O.bookInfo(t);
  if (!info.pages.length) return null;
  const a = await O.answersFor(info.book);
  if (!a) return null;
  const sec = a[O.partKey(info.part)];
  const base = sec && typeof sec === 'object' ? sec : a;
  const same = (x, y) => !!x && !!y && JSON.stringify(x) === JSON.stringify(y);
  const blocks = [];
  const missingPages = [];
  for (const p of info.pages) {
    const tbl = base[`p${p}`];
    if (!tbl || typeof tbl !== 'object') { missingPages.push(p); continue; }
    const last = blocks[blocks.length - 1];
    if (last && same(last.tbl, tbl) && last.pages[last.pages.length - 1] === p - 1) { last.pages.push(p); continue; }
    blocks.push({ pages: [p], tbl });
  }
  if (!blocks.length) return null;
  for (const b of blocks) {
    const f = b.pages[0], l = b.pages[b.pages.length - 1];
    b.from = f;
    b.label = f === l ? `${f}쪽` : `${f}~${l}쪽`;
    // 같은 번호표가 숙제 범위 밖 쪽까지 이어지면(단원 문제 묶음) 오늘 푼 번호만 고르게 함
    b.wide = same(base[`p${f - 1}`], b.tbl) || same(base[`p${l + 1}`], b.tbl);
    // 같은 번호표가 이어지는 전체 쪽 범위 (여러 날로 나눈 숙제 찾을 때 씀)
    let s0 = f, s1 = l;
    while (same(base[`p${s0 - 1}`], b.tbl)) s0--;
    while (same(base[`p${s1 + 1}`], b.tbl)) s1++;
    b.span = [s0, s1];
    b.qs = Object.keys(b.tbl).sort((x, y) => (parseInt(x, 10) - parseInt(y, 10)) || String(x).localeCompare(String(y)))
      .map((no) => ({ key: `${f}_${String(no).replace(/[.#$\[\]\/\s]/g, '')}`, no, ans: String(b.tbl[no]), parts: partsOf(b.tbl[no]) }));
    // ①②③ · (1)(2)처럼 나뉜 문제는 칸마다 따로 채점 (안 적은 칸은 틀림이 아니라 안 푼 문제)
    b.qs = b.qs.flatMap((q) => (q.parts.length >= 2 && q.parts.every((p) => p.lab)
      ? q.parts.map((p, i) => ({ key: `${q.key}_${i + 1}`, no: q.no, sub: p.lab, ans: p.v, parts: partsOf(p.v) })) // (1) 안에 ①②가 또 있으면 그것도 칸 나눔 (채점과 같은 모양)
      : [q]));
    b.qs.forEach((q) => {
      q.hold = q.parts.every((p) => p.hold); q.why = q.hold ? q.parts[0].hold : '';
      // 쉼표로 나뉜 답은 작은 칸 여러 개로, 칸마다 답 모양(대분수·분수…) 안내
      q.parts.forEach((p) => {
        if (p.hold) return;
        const c = cellsOf(p.v) || { head: '', cells: [{ lab: '', sep: '', v: p.v }] };
        p.head = c.head;
        // 이름표 없는 여러 값(3, 5 / -3, 3)은 칸 1개로 시작하고 아이가 '칸 더'로 늘림: 칸 수가 답 개수 힌트가 되지 않게 (하루알과 같은 규칙)
        if (c.cells.length > 1 && c.cells.every((x) => !x.lab)) { const x = c.cells[0]; p.more = true; p.cells = [{ lab: '', sep: '', kind: cellKind(x.v), hint: '', ko: koCell(x.v), al: alCell(x.v) }]; return; }
        p.cells = c.cells.map((x) => ({ lab: x.lab, sep: x.sep, kind: cellKind(x.v), hint: shapeHint(x.v), ko: koCell(x.v), al: alCell(x.v) }));
      });
    });
    delete b.tbl;
  }
  const secs = Object.keys(a).filter((k) => !/^p\d+$/.test(k) && a[k] && typeof a[k] === 'object');
  return { book: info.book, part: info.part, sec: sec && typeof sec === 'object' ? O.partKey(info.part) : '', secs, pages: info.pages, missingPages, blocks };
}

// 저장된 '오늘 푼 번호' 범위 검사: 묶음이 아닌 쪽은 항상 전부, 정답표가 바뀌어 범위가 맞지 않으면 기본값
export function fixRng(sheet, rng, base = null) {
  const out = {};
  for (const b of (sheet ? sheet.blocks : [])) {
    const L = b.qs.length;
    const r = rng && rng[b.from];
    const d = (base && base[b.from]) || [0, Math.max(0, L - 1)];
    out[b.from] = b.wide && Array.isArray(r) && r[0] >= 0 && r[1] < L && r[0] <= r[1] ? r : d;
  }
  return out;
}

// 제목의 문제 번호 범위: "실력다지기 1~15" → {a:1,b:15}, "~34" → {a:null,b:34}
const nosOf = (title) => { const m = /(?:^|\s)(\d+)?\s*~\s*(\d+)(?=\s|$)/.exec(String(title || '').replace(/\s*p\.\s*\d.*$/, '')); return m ? { a: m[1] ? Number(m[1]) : null, b: Number(m[2]) } : null; };

// 같은 번호표 묶음(Step·단평 등)을 여러 날 숙제로 나눴으면 날짜 순서대로 문제를 똑같이 나눔 (이틀이면 반반, 사흘이면 3등분)
// 제목에 "1~15"처럼 번호가 있으면 그 번호를 씀. 아이가 '오늘 푼 번호'로 바꿀 수 있음
export function shareRng(kid, task, sheet) {
  const out = {};
  const info = O.bookInfo(task);
  const secOf = (part) => { const k = O.partKey(part); return (sheet.secs || []).includes(k) ? k : ''; };
  for (const b of sheet.blocks) {
    const L = b.qs.length;
    out[b.from] = [0, Math.max(0, L - 1)];
    if (!b.wide || !L || !b.span) continue;
    const nos = [...new Set(b.qs.map((q) => String(q.no)))];
    // 같은 묶음을 나눠 가진 숙제들 (같은 아이 · 같은 책 · 같은 파트 · 쪽이 묶음 안)
    const sib = [];
    for (const [d, day] of Object.entries((kid && kid.tasks) || {})) for (const [id, t2] of Object.entries(day || {})) {
      if (!t2 || !O.isOatTask(t2)) continue;
      const bi = O.bookInfo(t2);
      if (bi.book !== info.book || secOf(bi.part) !== (sheet.sec || '')) continue;
      const ps = bi.pages.filter((p) => p >= b.span[0] && p <= b.span[1]);
      if (!ps.length) continue;
      // 같은 쪽을 다시 내준 숙제(다시 풀기·밀린 것)는 한 번만 셈
      const key = `${Math.min(...ps)}-${Math.max(...ps)}`;
      const g = sib.find((x) => x.key === key);
      if (g) g.ids.push(t2.id || id); else sib.push({ key, ids: [t2.id || id], p: Math.min(...ps), q: Math.max(...ps), nos: nosOf(t2.title) });
    }
    sib.sort((x, y) => x.p - y.p || x.q - y.q);
    const k = sib.findIndex((x) => x.ids.includes(task.id));
    if (k < 0) continue;
    let lo = 0, hi = nos.length - 1;
    const ex = sib[k].nos;
    if (ex) {
      const prevEnd = Math.max(0, ...sib.slice(0, k).map((x) => (x.nos ? x.nos.b : 0)));
      const a = ex.a != null ? ex.a : prevEnd + 1;
      const inR = nos.map((n) => { const v = parseInt(n, 10); return v >= a && v <= ex.b; });
      lo = inR.indexOf(true); hi = inR.lastIndexOf(true);
      if (lo < 0) continue;
    } else {
      if (sib.length < 2) continue;
      const N = sib.length;
      lo = Math.floor((k * nos.length) / N); hi = Math.floor(((k + 1) * nos.length) / N) - 1;
      if (hi < lo) continue;
    }
    const first = b.qs.findIndex((q) => String(q.no) === nos[lo]);
    let last = -1; b.qs.forEach((q, i) => { if (String(q.no) === nos[hi]) last = i; });
    if (first >= 0 && last >= first) out[b.from] = [first, last];
  }
  return out;
}

// 화면에 보이는 문제 이름: 4번 ②
export const nm = (it) => `${it.no}번${it.sub ? ' ' + it.sub : ''}`;

// rng = { 블록 첫쪽: [시작 index, 끝 index] } 단원 묶음에서 오늘 푼 번호 범위 (없으면 전부)
export const inRange = (b, i, rng) => { const r = rng && rng[b.from]; return !r || (i >= r[0] && i <= r[1]); };
export const allQs = (sheet, rng = null) => (sheet ? sheet.blocks.flatMap((b) => b.qs.map((q, i) => ({ ...q, block: b, idx: i })).filter((q) => inRange(b, q.idx, rng))) : []);

// 한 번 채점 (순수 함수) → 새 q
// opt: { max: 이 숙제 기회 수(0=제한 없음), ord: {문제키: 'seq'|'all'} 사진에서 읽은 '순서대로'·'모두', ai: {문제키: true} 사진 AI가 채운 답을 고치지 않고 채점 }
export function gradeRound(sheet, q0, inputs, rng = null, opt = {}) {
  const mx = opt.max === undefined || opt.max === null ? MAX_TRIES : Number(opt.max);
  const q = { ...(q0 || {}) };
  for (const it of allQs(sheet, rng)) {
    if (it.hold) continue;
    const cur = q[it.key] || {};
    if (cur.st === 'ok' || cur.st === 'lock' || cur.st === 'chk') continue;
    const inp = (inputs[it.key] || []).map((v) => (Array.isArray(v) ? v.map((x) => String(x || '')) : String(v || '')));
    // 지난번에 틀린 답을 그대로 다시 채점하면 기회를 쓰지 않음
    if (cur.st === 'bad' && JSON.stringify(inp) === JSON.stringify(cur.i || [])) continue;
    const j = judge(it.ans, inp, { order: (opt.ord || {})[it.key] || '' });
    // 빈 칸·이번에 안 넣은 문제는 지난 기록 그대로 (지난 답을 지우지 않음)
    if (j.st === '' || j.st === 'hold' || j.st === 'fmt') continue;
    const n = (Number(cur.n) || 0) + 1;
    let st = j.st;
    // 사진 AI가 채운 답이 틀리면 문제당 1번은 기회를 안 씀 (AI가 잘못 읽었을 수 있어서, 하루알과 같은 규칙)
    const free = st === 'bad' && !!(opt.ai || {})[it.key] && !cur.af;
    const fr = (Number(cur.fr) || 0) + (free ? 1 : 0);
    const used = n - fr;
    if (st === 'bad' && mx > 0 && used >= mx) st = 'lock';
    const rec = { i: inp, n, st, r: j.res, w: !!cur.w || (!free && used === 1 && st !== 'ok' && st !== 'chk') };
    if (fr) rec.fr = fr;
    if (free || cur.af) rec.af = true;
    q[it.key] = rec;
  }
  return q;
}

// 아빠가 책에 채점한 결과 넣기 (순수 함수): marks = { 문제키: 'ok' | 'bad' } → 새 q
// 입력 채점과 똑같이: 틀리면 기회 1번 씀 · 5번(MAX_TRIES) 틀리면 아빠 확인 · 처음에 틀리면 오답노트 · 풀이 참조 문제도 넣을 수 있음
export function dadRound(sheet, q0, marks, rng = null, max = MAX_TRIES) {
  const q = { ...(q0 || {}) };
  for (const it of allQs(sheet, rng)) {
    const m = marks[it.key];
    if (m !== 'ok' && m !== 'bad') continue;
    const cur = q[it.key] || {};
    if (cur.st === 'ok' || cur.st === 'lock' || cur.st === 'chk') continue;
    const n = (Number(cur.n) || 0) + 1;
    const used = n - (Number(cur.fr) || 0);
    let st = m;
    if (st === 'bad' && Number(max) > 0 && used >= Number(max)) st = 'lock';
    q[it.key] = { i: cur.i || [], n, st, r: [m], w: !!cur.w || (used === 1 && m === 'bad'), by: 'dad', ...(cur.fr ? { fr: cur.fr, af: true } : {}) };
  }
  return q;
}

// 채점 전에 걸러낼 실수: 작은 칸 일부만 적음(part) · 대분수를 붙여 씀(fmt) → 기회 안 줄임
// neutral: 모양 힌트를 끈 수식 칸 → 칸마다 통째 값. 안 채운 네모(□)가 남았거나, 여러 칸 중 일부만 적으면 덜 채움
const fillOf = (neutral, kind, v) => (neutral ? (!String(v || '').trim() ? '' : String(v).includes('□') ? 'part' : 'full') : cellFill(kind, v));
export function precheck(sheet, q0, inputs, rng = null, neutral = false) {
  const out = { part: [], fmt: [] };
  for (const it of allQs(sheet, rng)) {
    if (it.hold) continue;
    const cur = (q0 || {})[it.key] || {};
    if (cur.st === 'ok' || cur.st === 'lock' || cur.st === 'chk') continue;
    const inp = inputs[it.key] || [];
    const pSts = it.parts.map((p, i) => {
      if (p.hold || !p.cells) return null;
      const arr = Array.isArray(inp[i]) ? inp[i] : [inp[i]];
      const st = p.more ? arr.map((v) => fillOf(neutral, p.cells[0].kind, v)).filter(Boolean) : p.cells.map((m, c) => fillOf(neutral, m.kind, arr[c]));
      if (!st.some(Boolean)) return '';
      return st.every((x) => x === 'full') ? 'full' : 'part';
    }).filter((x) => x !== null);
    if (pSts.some(Boolean) && pSts.some((x) => x !== 'full')) { out.part.push(it); continue; }
    if (judge(it.ans, inp).st === 'fmt') out.fmt.push(it);
  }
  return out;
}

export function summary(sheet, q = {}, rng = null) {
  const s = { ok: 0, bad: 0, lock: 0, chk: 0, hold: 0, todo: 0, wrong: [] };
  for (const it of allQs(sheet, rng)) {
    const c = q[it.key];
    if (it.hold && !(c && c.n)) { s.hold++; continue; } // 풀이 참조 문제도 아빠 채점(○/✗)을 넣었으면 다른 문제처럼 셈
    if (!c || !c.n) { s.todo++; continue; }
    s[c.st] = (s[c.st] || 0) + 1;
    if (c.w) s.wrong.push(it);
  }
  s.tried = s.ok + s.bad + s.lock + s.chk;
  s.pass = s.tried > 0 && s.bad === 0;
  return s;
}

const base = (kidId, date, taskId) => `kids/${kidId}/oat/checks/${date}/${taskId}`;
const head = (t, sheet) => ({ title: t.title || '', book: (sheet && sheet.book) || '', part: (sheet && sheet.part) || '' });

// 채점 진행률 (숙제 목록·아빠 화면에 보여 줌): 전체 문제 · 푼 문제 · 맞음 · 틀림 · 아빠 확인
export function cntOf(s) {
  return { total: s.ok + s.bad + s.lock + s.chk + s.hold + s.todo, ok: s.ok, bad: s.bad, lock: s.lock, chk: s.chk, hold: s.hold, todo: s.todo };
}
// 기록 하나의 진행률: 정답표가 있으면 지금 정답표로 다시 셈, 없으면 저장된 cnt, 그것도 없으면 푼 문제만
export function progressOf(c, sheet = null) {
  if (!c) return null;
  if (sheet) return cntOf(summary(sheet, c.q || {}, c.rng || null));
  if (c.cnt && c.cnt.total) return c.cnt;
  const qs = Object.values(c.q || {}).filter((v) => v && v.n);
  const n = (st) => qs.filter((v) => v.st === st).length;
  return { total: 0, ok: n('ok'), bad: n('bad'), lock: n('lock'), chk: n('chk'), hold: 0, todo: 0 };
}

// extra: { ord: 사진에서 읽은 순서 규칙 {문제키: 'seq'|'all'} }. 기회 수(max)는 처음 저장할 때 고정
export function saveRound(kidId, date, t, sheet, q, rng = null, extra = {}) {
  const kid = { id: kidId, ...((S().kids || {})[kidId] || {}) };
  const old = checkOf(kid, date, t.id) || {};
  q = dropNoNote(q, old);
  const ord = { ...(old.ord || {}), ...((extra && extra.ord) || {}) };
  db.set(base(kidId, date, t.id), { ...old, ...head(t, sheet), at: old.at || Date.now(), upd: Date.now(), status: 'open', q, rng: rng || null, cnt: cntOf(summary(sheet, q, rng)), max: maxOf(kid, old), ...(Object.keys(ord).length ? { ord } : {}) });
}

// 통과: 처음 틀린 문제는 주말 오답노트에 자동 등록 (쪽 사진이 있으면 아이가 사진에서 네모로 감싸 그림을 붙임 → oat.js addItem)
// 아빠가 '오답노트에서 빼기'로 정한 문제(checks/…/noNote/{문제키}=true): 열려 있던 채점 창이 예전 기록(w)을 다시 써도 오답노트에 안 들어가게
const dropNoNote = (q, old) => { const nn = (old && old.noNote) || {}; const out = { ...(q || {}) }; for (const k of Object.keys(nn)) if (nn[k] && out[k]) out[k] = { ...out[k], w: false }; return out; };

export function passCheck(kidId, date, t, sheet, q, rng = null) {
  q = dropNoNote(q, checkOf({ ...((S().kids || {})[kidId] || {}) }, date, t.id));
  const s = summary(sheet, q, rng);
  const kid = { id: kidId, ...((S().kids || {})[kidId] || {}) };
  const hasPhoto = O.pagesFor(kid, date, t.id).length > 0;
  const wrong = s.wrong.map((it) => ({ key: it.key, no: String(it.no), sub: it.sub || null, page: it.block.from, pages: it.block.label }));
  const ups = {
    [base(kidId, date, t.id)]: {
      ...(checkOf(kid, date, t.id) || {}), ...head(t, sheet), at: (checkOf(kid, date, t.id) || {}).at || Date.now(), upd: Date.now(),
      status: 'pass', passAt: Date.now(), q, rng: rng || null, wrong, cnt: cntOf(s), viaPhoto: hasPhoto
    }
  };
  {
    const seen = new Set(); // 같은 번호의 ①② 둘 다 틀려도 오답노트에는 한 문제로
    // 이미 오답노트에 있는 문제(사진에서 먼저 넣었거나 다시 통과)는 또 넣지 않음
    const have = Object.values(((kid.oat || {}).items) || {}).filter((x) => x && x.taskId === t.id && x.date === date);
    for (const w of wrong) {
      if (seen.has(w.page + '_' + w.no)) continue;
      seen.add(w.page + '_' + w.no);
      if (have.some((x) => O.normNo(x.no) === O.normNo(w.no))) continue;
      const oid = uid('oq');
      ups[`kids/${kidId}/oat/items/${oid}`] = {
        id: oid, at: Date.now(), date, book: sheet.book || '', part: sheet.part || '', page: w.page, pages: w.pages, no: O.normNo(w.no), media: null, from: `chk_${date}_${t.id}`,
        taskId: t.id, due: O.dueFor(date), status: 'open', parent: false, rounds: 0, by: kidId, auto: true
      };
    }
  }
  db.multi(ups);
  return { wrong, hasPhoto };
}

export function skipCheck(kidId, date, t) {
  db.set(base(kidId, date, t.id), { title: t.title || '', at: Date.now(), upd: Date.now(), status: 'skip' });
}

// ---------- 부모 ----------
export function parentFix(kidId, date, taskId, fix) {
  db.multi({ [`${base(kidId, date, taskId)}/status`]: 'fix', [`${base(kidId, date, taskId)}/fix`]: String(fix || '').trim(), [`${base(kidId, date, taskId)}/fixAt`]: Date.now() });
}
export function kidRedo(kidId, date, taskId) {
  db.multi({ [`${base(kidId, date, taskId)}/status`]: 'redo', [`${base(kidId, date, taskId)}/redoAt`]: Date.now() });
}
export function parentClose(kidId, date, taskId) {
  db.multi({ [`${base(kidId, date, taskId)}/status`]: 'closed', [`${base(kidId, date, taskId)}/closedAt`]: Date.now() });
}

export function checksOf(kid) {
  const out = [];
  for (const [d, m] of Object.entries(((kid && kid.oat) || {}).checks || {})) for (const [tid, c] of Object.entries(m || {})) if (c) out.push({ ...c, date: d, taskId: tid });
  return out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (b.at || 0) - (a.at || 0)));
}
// 아빠가 볼 것: 입력 안 함, 다시 풀었음, 통과했지만 아빠 확인 문제·안 푼 문제가 남은 것
export const needsParent = (c) => c.status === 'skip' || c.status === 'redo' || (c.status === 'pass' && !c.ack && c.cnt && (c.cnt.chk || c.cnt.lock || c.cnt.hold || c.cnt.todo));
export const parentList = (kid) => checksOf(kid).filter(needsParent);
export function parentAck(kidId, date, taskId) {
  db.multi({ [`${base(kidId, date, taskId)}/ack`]: Date.now() });
}
export function parentReopen(kidId, date, taskId) {
  const ledgerId = `task_${date.replace(/-/g, '')}_${taskId}`;
  db.multi({
    [`${base(kidId, date, taskId)}/status`]: 'open',
    [`${base(kidId, date, taskId)}/ack`]: null,
    [`kids/${kidId}/tasks/${date}/${taskId}/done`]: false,
    [`kids/${kidId}/tasks/${date}/${taskId}/doneAt`]: null,
    [`kids/${kidId}/ledger/${ledgerId}`]: null
  });
}
// 아빠가 틀린 번호를 표시했는데 아직 다시 안 풀었으면 수학 잠금 유지
export const blocksGate = (kid, date, taskId) => { const c = checkOf(kid, date, taskId); return !!c && c.status === 'fix'; };
export const kidFixList = (kid) => checksOf(kid).filter((c) => c.status === 'fix');
export const parentBadge = (kids) => kids.reduce((n, k) => n + parentList(k).length, 0);
