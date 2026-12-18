// 손글씨 입력판: 손가락이나 펜으로 쓰면 글자로 바꿔서 지금 고른 답 칸에 넣어 줌
// 인식은 Google 손글씨 입력(inputtools) 사용. 인터넷이 안 되면 키보드로 적으면 됨
import { html, useState, useEffect, useRef, Icon } from './core.js';

const URL_HW = 'https://inputtools.google.com/request?ime=handwriting&app=kidquest&cs=1&oe=UTF-8';
const WAIT_MS = 1300; // 손을 떼고 이만큼 쉬면 인식 (대분수 1 2/5처럼 글자 사이에 오래 멈춰도 끊기지 않게, 2.20.2)

// 숫자 모드에서 자주 헷갈리는 글자 바로잡기
const FIX = { l: '1', I: '1', '|': '1', i: '1', ']': '1', '[': '1', '!': '1', O: '0', o: '0', D: '0', Q: '0', Z: '2', z: '2', S: '5', s: '5', b: '6', G: '6', g: '9', q: '9', B: '8', T: '7', '÷': '/', '\\': '/', '·': '.', '，': ',' };
const NUM_OK = /^[0-9\s\/.,()+\-<>=×√²³π°∠≤≥:]+$/;

// 비스듬한 직선 한 획이 있으면 분수 빗금(/)으로 봄 (1과 헷갈리지 않게)
function hasSlash(strokes) {
  return strokes.some((s) => {
    if (s.length < 2) return false;
    const [x1, y1] = s[0], [x2, y2] = s[s.length - 1];
    const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy);
    if (len < 25 || Math.abs(dy) < 15) return false;
    if (Math.abs(dx) / Math.abs(dy) < 0.33 || dx * dy > 0) return false; // 오른쪽 위로 가는 선만
    let far = 0;
    for (const [x, y] of s) far = Math.max(far, Math.abs(dy * x - dx * y + x2 * y1 - y2 * x1) / len);
    return far / len < 0.12;
  });
}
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
      const cands = await recognize(sk, r.width, r.height, ko ? 'ko' : 'en');
      if (stale()) { if (myRun === runSeq.current) setBusy(false); return; } // 아이가 이어 쓰는 중: 다음에 손 뗄 때 전부 다시 인식
      let list = ko ? cands.map((x) => String(x).trim()).filter(Boolean) : [...new Set(cands.map((x) => pickNum([x], al)).filter(Boolean))];
      if (!ko) list = [...new Set(list.map((x) => supFix(x, sk)))];
      if (!ko && hasSlash(sk)) { const w = list.filter((x) => x.includes('/')); if (w.length) list = [...w, ...list.filter((x) => !x.includes('/'))]; }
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
