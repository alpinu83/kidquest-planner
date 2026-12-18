// 손글씨 입력판: 손가락이나 펜으로 쓰면 글자로 바꿔서 지금 고른 답 칸에 넣어 줌
// 인식은 Google 손글씨 입력(inputtools) 사용. 인터넷이 안 되면 키보드로 적으면 됨
import { html, useState, useEffect, useRef, Icon } from './core.js';

const URL_HW = 'https://inputtools.google.com/request?ime=handwriting&app=kidquest&cs=1&oe=UTF-8';
const WAIT_MS = 1300; // 손을 떼고 이만큼 쉬면 인식 (대분수 1 2/5처럼 글자 사이에 오래 멈춰도 끊기지 않게, 2.20.2)

// 숫자 모드에서 자주 헷갈리는 글자 바로잡기
const FIX = { l: '1', I: '1', '|': '1', i: '1', ']': '1', '[': '1', '!': '1', O: '0', o: '0', D: '0', Q: '0', Z: '2', z: '2', S: '5', s: '5', b: '6', G: '6', g: '9', q: '9', B: '8', T: '7', '÷': '/', '\\': '/', '·': '.', '，': ',' };
const NUM_OK = /^[0-9\s\/.,()+\-<>=×√²³π°∠≤≥:]+$/;

// 비스듬한 직선 한 획이 있으면 분수 빗금(/)으로 봄 (1과 헷갈리지 않게)
function isSlash(s) {
    if (s.length < 2) return false;
    const [x1, y1] = s[0], [x2, y2] = s[s.length - 1];
    const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy);
    if (len < 25 || Math.abs(dy) < 15) return false;
    if (Math.abs(dx) / Math.abs(dy) < 0.33 || dx * dy > 0) return false; // 오른쪽 위로 가는 선만
    let far = 0;
    for (const [x, y] of s) far = Math.max(far, Math.abs(dy * x - dx * y + x2 * y1 - y2 * x1) / len);
    return far / len < 0.12;
}
const hasSlash = (strokes) => strokes.some(isSlash);
// 문자식 칸(x, y, a, ∠A…)은 영어 글자도 받음. 이때 l·O·S 같은 글자는 숫자로 안 바꿈
const AL_OK = /^[0-9a-zA-Z\s\/.,()+\-<>=√²³π°∠≤≥≠∥⊥:^|]+$/;
const FIX_AL = { '×': 'x', '÷': '/', '\\': '/', '·': '.', '，': ',', '!': '1', ']': '1', '[': '1' };
function pickNum(cands, al = false) {
  // 5^2 → 5², sqrt → √ (손글씨 인식이 이렇게 돌려줄 때)
  for (const c of cands) { const t = [...String(c).replace(/\^\s*2/g, '²').replace(/\^\s*3/g, '³').replace(/sqrt|√‾/gi, '√')].map((ch) => (al ? FIX_AL : FIX)[ch] ?? ch).join('').trim(); if (t && (al ? AL_OK : NUM_OK).test(t)) return t; }
  return '';
}

// 오른쪽 위에 작게 쓴 마지막 숫자는 제곱으로 (3² → 인식은 "32"로 나옴). 획 위치로 판단
const SUP = { 2: '²', 3: '³' };
export function supFix(text, strokes) {
  const t = String(text || '');
  if (!/^[0-9a-zA-Z]+\d$/.test(t) || !SUP[t[t.length - 1]]) return t;
  const bx = strokes.filter((s) => s.length).map((s) => { const xs = s.map((p) => p[0]), ys = s.map((p) => p[1]); return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }; }).sort((a, b) => a.x0 - b.x0);
  const g = [];
  for (const b of bx) { const l = g[g.length - 1]; if (l && b.x0 < l.x1 - 2) { l.x1 = Math.max(l.x1, b.x1); l.y0 = Math.min(l.y0, b.y0); l.y1 = Math.max(l.y1, b.y1); } else g.push({ ...b }); }
  if (g.length !== t.length) return t;
  const a = g[g.length - 2], z = g[g.length - 1];
  const ah = a.y1 - a.y0, zh = z.y1 - z.y0;
  // 앞 글자보다 작고(0.75배 미만), 아래 끝이 앞 글자 가운데보다 위에 있으면 제곱
  if (ah > 0 && zh < ah * 0.75 && z.y1 < a.y0 + ah * 0.6) return t.slice(0, -1) + SUP[t[t.length - 1]];
  return t;
}

// ---------- 분수 덩어리 나누기 (2.20.3) ----------
// "1 2/5"를 통째로 인식하면 "125", "12/5", "1215"처럼 섞여 나옴 → 자연수·분자·분모를 따로 인식해서 합침
// ① 위아래로 쓴 분수: 가로 막대 위 = 분자, 아래 = 분모, 막대 왼쪽 = 자연수
// ② 한 줄로 쓴 분수(빗금 /): 빗금 오른쪽 = 분모, 왼쪽에서 크게 띄운 곳 앞 = 자연수, 뒤 = 분자
const boxOf = (s) => { const xs = s.map((p) => p[0]), ys = s.map((p) => p[1]); const b = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }; b.w = b.x1 - b.x0; b.h = b.y1 - b.y0; b.cx = (b.x0 + b.x1) / 2; b.cy = (b.y0 + b.y1) / 2; return b; };
const spanW = (os) => (os.length ? Math.max(...os.map((o) => o.b.x1)) - Math.min(...os.map((o) => o.b.x0)) : 0);
// 가로 막대: 비스듬해도(25도까지) 곧은 선이면 막대로 봄 (2.20.4: 아이가 살짝 기울여 그으면 못 찾던 문제)
function isBar(o) {
  const { s, b } = o;
  if (b.w < 16 || b.h > Math.max(7, b.w * 0.47)) return false;
  const [x1, y1] = s[0], [x2, y2] = s[s.length - 1];
  const len = Math.hypot(x2 - x1, y2 - y1);
  if (len < b.w * 0.8) return false; // 갔다가 되돌아온 선은 아님
  let far = 0;
  for (const [x, y] of s) far = Math.max(far, Math.abs((y2 - y1) * x - (x2 - x1) * y + x2 * y1 - y2 * x1) / len);
  return far <= Math.max(4, len * 0.15);
}
function stacked(all) {
  const bars = all.filter(isBar).sort((a, c) => c.b.w - a.b.w); // 긴 막대부터 (5의 윗줄 같은 짧은 줄은 뒤로)
  const used = new Set(); const fr = [];
  for (const bar of bars) {
    if (used.has(bar)) continue;
    const { x0, x1, w } = bar.b; const pad = w * 0.15;
    const [bx1, by1] = bar.s[0], [bx2, by2] = bar.s[bar.s.length - 1];
    const yAt = (x) => (bx2 === bx1 ? (by1 + by2) / 2 : by1 + ((by2 - by1) * (x - bx1)) / (bx2 - bx1)); // 비스듬한 막대의 그 위치 높이
    const cross = (o) => { const y = yAt(o.b.cx); return Math.min(y - o.b.y0, o.b.y1 - y) > o.b.h * 0.25; }; // 막대를 위아래로 크게 가로지르는 획(옆의 자연수 1 등)은 분자·분모 아님
    const near = all.filter((o) => o !== bar && !used.has(o) && o.b.cx >= x0 - pad && o.b.cx <= x1 + pad && !cross(o));
    const up = near.filter((o) => o.b.cy < yAt(o.b.cx) - 2), dn = near.filter((o) => o.b.cy > yAt(o.b.cx) + 2);
    if (!up.length || !dn.length) continue; // 빼기(-)·등호(=)는 위아래 중 한쪽이 비어 있음
    if (w < Math.max(spanW(up), spanW(dn)) * 0.5) continue; // 분자·분모보다 너무 짧으면 분수 막대가 아님
    [bar, ...up, ...dn].forEach((o) => used.add(o));
    const xs = [bar, ...up, ...dn].map((o) => o.b);
    fr.push({ x0: Math.min(...xs.map((b) => b.x0)), x1: Math.max(...xs.map((b) => b.x1)), num: up.map((o) => o.s), den: dn.map((o) => o.s) });
  }
  if (!fr.length) return null;
  fr.sort((a, c) => a.x0 - c.x0);
  const rest = all.filter((o) => !used.has(o));
  const mid = fr.map((f) => (f.x0 + f.x1) / 2);
  const parts = [];
  for (let i = 0; i <= fr.length; i++) {
    const g = rest.filter((o) => o.b.cx > (i ? mid[i - 1] : -Infinity) && o.b.cx <= (i < fr.length ? mid[i] : Infinity)).map((o) => o.s);
    if (g.length) parts.push({ ink: g });
    if (i < fr.length) parts.push({ num: fr[i].num, den: fr[i].den });
  }
  return parts;
}
// 획을 글자 단위로 묶기 (옆으로 겹치는 획은 한 글자)
function chars(os) {
  const g = [];
  for (const o of [...os].sort((a, c) => a.b.x0 - c.b.x0)) { const l = g[g.length - 1]; if (l && o.b.x0 < l.x1 - 2) { l.x1 = Math.max(l.x1, o.b.x1); l.h = Math.max(l.h, o.b.h); l.s.push(o.s); } else g.push({ x0: o.b.x0, x1: o.b.x1, h: o.b.h, s: [o.s] }); }
  return g;
}
function inline(all) {
  const sl = all.filter((o) => isSlash(o.s));
  if (sl.length !== 1) return null;
  const s = sl[0];
  const left = all.filter((o) => o !== s && o.b.cx < s.b.cx), right = all.filter((o) => o !== s && o.b.cx > s.b.cx);
  if (!left.length || !right.length) return null;
  const cs = chars(left);
  let cut = -1, best = 0;
  const hh = Math.max(...cs.map((c) => c.h), 1);
  for (let i = 1; i < cs.length; i++) { const gap = cs[i].x0 - cs[i - 1].x1; if (gap > best) { best = gap; cut = i; } }
  const parts = [];
  if (cut > 0 && best > hh * 0.4) { parts.push({ ink: cs.slice(0, cut).flatMap((c) => c.s) }); parts.push({ num: cs.slice(cut).flatMap((c) => c.s), den: right.map((o) => o.s) }); }
  else parts.push({ num: left.map((o) => o.s), den: right.map((o) => o.s) });
  return parts;
}
export function splitFrac(strokes) {
  const all = strokes.filter((s) => s.length > 1).map((s) => ({ s, b: boxOf(s) }));
  if (all.length < 2) return null;
  return stacked(all) || inline(all);
}
// 덩어리마다 따로 인식해서 합침 → 후보 목록 (첫 번째가 가장 그럴듯한 것). 분자·분모·자연수는 숫자만 된 후보를 먼저
async function recognizeParts(parts, w, h, al) {
  const one = async (sk) => {
    const c = await recognize(sk, w, h, 'en');
    const l = [...new Set(c.map((x) => pickNum([x], al)).filter(Boolean).map((x) => x.replace(/\s+/g, '')).filter((x) => /[0-9a-zA-Zπ√]/.test(x) && !/^[.,]|[.,]$/.test(x) && !x.includes('/')))];
    const dg = l.filter((x) => /^\d+$/.test(x));
    if (dg.length) return [...dg, ...l.filter((x) => !dg.includes(x))];
    if (l.length) return l;
    const raw = c.map((x) => pickNum([x], al).replace(/[\s/.,]+/g, '')).find(Boolean); // 걸러서 남은 게 없으면 첫 후보라도 (통째 인식으로 돌아가지 않게)
    return [raw || '?'];
  };
  const got = await Promise.all(parts.map(async (p) => (p.ink ? { ink: await one(p.ink) } : { num: await one(p.num), den: await one(p.den) })));
  const build = (pick) => {
    let s = '';
    got.forEach((g, i) => {
      const k = pick[i] || 0;
      if (g.ink) s += g.ink[Math.min(k, g.ink.length - 1)];
      else { const n = g.num[Math.min(k === 1 ? 1 : 0, g.num.length - 1)], d = g.den[Math.min(k === 2 ? 1 : 0, g.den.length - 1)]; if (s && /\d$/.test(s)) s += ' '; s += n + '/' + d; }
    });
    return s.trim();
  };
  const list = [build([])];
  got.forEach((g, i) => { for (const k of g.ink ? [1] : [1, 2]) { const pick = []; pick[i] = k; list.push(build(pick)); } }); // 한 덩어리만 다른 후보로 바꾼 것들 (이 글자였나요?)
  return [...new Set(list.filter((x) => x && !x.includes('?')))];
}

async function recognize(strokes, w, h, lang) {
  const ink = strokes.map((s) => [s.map((p) => p[0]), s.map((p) => p[1]), s.map((p) => p[2])]);
  const r = await fetch(URL_HW, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ options: 'enable_pre_space', requests: [{ writing_guide: { writing_area_width: Math.round(w), writing_area_height: Math.round(h) }, ink, language: lang }] }),
  });
  const j = await r.json();
  if (!Array.isArray(j) || j[0] !== 'SUCCESS') throw new Error('hw');
  return (j[1] && j[1][0] && j[1][0][1]) || [];
}

// onText(text, replaceLen): 인식한 글자를 칸에 넣기 (replaceLen > 0이면 방금 넣은 글자를 바꿈)
// onKey(k): 'back' | 'space' | 'comma' | 'next' | 'clear'
export function InkPad({ onText, onKey, height = 150, autoKo = false, al = false, k = '' }) {
  const cv = useRef(null);
  const strokes = useRef([]);
  const cur = useRef(null);
  const t0 = useRef(0);
  const timer = useRef(null);
  const gen = useRef(0); // 획을 새로 그을 때마다 +1 (인식 중에 이어 쓰면 그 결과는 버림)
  const runSeq = useRef(0); // 가장 최근 인식만 칸에 넣기 (같은 글씨를 두 번 넣지 않게)
  const [ko, setKo] = useState(false);
  const [busy, setBusy] = useState(false);
  const [alts, setAlts] = useState([]); // 다른 후보
  const last = useRef(''); // 방금 넣은 글자 (후보로 바꿀 때)
  useEffect(() => { setKo(!!autoKo); }, [k, autoKo]); // 칸을 옮기면 그 칸 답 모양(한글/숫자)에 맞춤

  function ctx() {
    const c = cv.current; if (!c) return null;
    const r = c.getBoundingClientRect(); const dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.round(r.width * dpr)) { c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr); }
    const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.lineWidth = 4; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#1E293B';
    return g;
  }
  function clearInk() { strokes.current = []; const c = cv.current; if (c) c.getContext('2d').clearRect(0, 0, c.width, c.height); }
  useEffect(() => () => clearTimeout(timer.current), []);

  const pt = (e) => { const r = cv.current.getBoundingClientRect(); return [Math.round(e.clientX - r.left), Math.round(e.clientY - r.top), Date.now() - t0.current]; };
  function down(e) {
    e.preventDefault(); clearTimeout(timer.current);
    gen.current += 1;
    try { cv.current.setPointerCapture(e.pointerId); } catch (_) {}
    if (!strokes.current.length) t0.current = Date.now();
    cur.current = [pt(e)]; strokes.current.push(cur.current);
    const g = ctx(); if (g) { g.beginPath(); g.arc(cur.current[0][0], cur.current[0][1], 2, 0, 7); g.fillStyle = '#1E293B'; g.fill(); }
  }
  function move(e) {
    if (!cur.current) return; e.preventDefault();
    const p = pt(e); const q = cur.current[cur.current.length - 1];
    cur.current.push(p);
    const g = ctx(); if (g) { g.beginPath(); g.moveTo(q[0], q[1]); g.lineTo(p[0], p[1]); g.stroke(); }
  }
  function up() {
    if (!cur.current) return; cur.current = null;
    clearTimeout(timer.current); timer.current = setTimeout(run, WAIT_MS);
  }
  async function run() {
    if (!strokes.current.length) return;
    const c = cv.current; const r = c.getBoundingClientRect();
    const sk = strokes.current.slice(); // 지금까지 쓴 획 (인식 중에 이어 쓴 획은 안 섞임)
    const myGen = gen.current, myRun = ++runSeq.current;
    const stale = () => myGen !== gen.current || myRun !== runSeq.current;
    setBusy(true);
    try {
      // 분수(위아래로 쓴 것, 빗금으로 쓴 것)는 자연수·분자·분모를 따로 인식해서 합침
      const parts = ko ? null : splitFrac(sk);
      let list = parts ? await recognizeParts(parts, r.width, r.height, al) : [];
      if (!list.length) {
        const cands = await recognize(sk, r.width, r.height, ko ? 'ko' : 'en');
        list = ko ? cands.map((x) => String(x).trim()).filter(Boolean) : [...new Set(cands.map((x) => pickNum([x], al)).filter(Boolean))];
        if (!ko) list = [...new Set(list.map((x) => supFix(x, sk)))];
        if (!ko && hasSlash(sk)) { const w = list.filter((x) => x.includes('/')); if (w.length) list = [...w, ...list.filter((x) => !x.includes('/'))]; }
      }
      if (stale()) { if (myRun === runSeq.current) setBusy(false); return; } // 아이가 이어 쓰는 중: 다음에 손 뗄 때 전부 다시 인식
      if (!list.length) { setAlts([]); onKey && onKey('miss'); }
      else { onText(list[0], 0); last.current = list[0]; setAlts(list.slice(1, 5)); }
    } catch (_) { if (stale()) { if (myRun === runSeq.current) setBusy(false); return; } onKey && onKey('fail'); }
    clearInk(); // 이어 쓴 획이 없을 때만 여기까지 옴
    setBusy(false);
  }
  function pickAlt(a) { onText(a, last.current.length); last.current = a; setAlts([]); }
  const kb = (k, label, icon, style = '') => html`<button class="btn sm" style=${'height:36px;padding:0 10px;' + style} onPointerDown=${(e) => e.preventDefault()} onClick=${() => { clearTimeout(timer.current); if (strokes.current.length) run(); setAlts([]); onKey && onKey(k); }}>${icon ? html`<${Icon} name=${icon} size=${16} />` : ''}${label}</button>`;
  return html`<div class="stack" style="gap:6px">
    <div style="position:relative">
      <canvas ref=${cv} style=${`display:block;width:100%;height:${height}px;border:2px dashed #93C5FD;border-radius:14px;background:#F8FAFC;touch-action:none;cursor:crosshair`}
        onPointerDown=${down} onPointerMove=${move} onPointerUp=${up} onPointerCancel=${up} onPointerLeave=${(e) => cur.current && up(e)}></canvas>
      <div class="tiny muted" style="position:absolute;left:12px;top:8px;pointer-events:none">${busy ? '알아보는 중…' : ko ? '여기에 한글을 써요' : al ? '여기에 숫자·문자(x, y, a…)를 써요 · 파란 테두리 칸에 들어가요' : '여기에 숫자를 써요 · 파란 테두리 칸에 들어가요'}</div>
    </div>
    ${alts.length ? html`<div class="row wrap" style="gap:4px;align-items:center"><span class="tiny muted">이 글자였나요?</span>${alts.map((a) => html`<button key=${a} class="btn sm" style="height:30px;padding:0 10px" onPointerDown=${(e) => e.preventDefault()} onClick=${() => pickAlt(a)}>${a}</button>`)}</div>` : ''}
    <div class="row wrap" style="gap:4px">
      ${kb('back', '⌫ 한 글자 지우기', '', 'font-weight:700')}
      ${kb('space', '띄어쓰기')}
      ${kb('comma', ',', '', 'min-width:40px;font-weight:700')}
      ${kb('clear', '칸 지우기', 'eraser')}
      <button class="btn sm" style="height:36px;padding:0 10px" onPointerDown=${(e) => e.preventDefault()} onClick=${() => setKo((v) => !v)}>${ko ? '123 숫자' : '가 한글'}</button>
      ${kb('next', '다음 칸', 'arrow-right', 'margin-left:auto;background:#EEF2FF;color:#3730A3')}
    </div>
  </div>`;
}
