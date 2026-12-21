// 오답노트 화면: 풀기 전 쪽 사진 찍기 · 틀린 문제 고르기 · 주말 다시 풀기 · 부모 채점
import { html, useState, useEffect, useRef, Icon, Emo, Modal, toast, celebrate } from './core.js';
import * as O from '../oat.js';
import * as db from '../store.js';
import { compressImage, todayKey, addDays, sfx, vibrate } from '../util.js';
import { DrawPad } from './missions.js';
import * as AI from '../airead.js';

const md = (d) => (d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8))}` : '');
const PARENT_LABEL = '직접 만드는 문제 (답이 여러 개일 수 있어서 부모님이 채점)';

function useMedia(id) {
  const [src, setSrc] = useState(null);
  useEffect(() => { let on = true; setSrc(null); if (id) db.getMedia(id).then((v) => on && setSrc(v)); return () => { on = false; }; }, [id]);
  return src;
}
function Pic({ id, alt = '', style = '' }) {
  const src = useMedia(id);
  return src ? html`<img src=${src} alt=${alt} style=${'display:block;width:100%;border-radius:12px;border:1px solid var(--line);background:#fff;' + style} />`
    : html`<div class="muted small" style="padding:18px;text-align:center;border:1px dashed var(--line);border-radius:12px">${id ? '사진 불러오는 중…' : '사진 없음'}</div>`;
}

// ---------- 1) 풀기 전 쪽 사진 찍기 (수학 타이머를 처음 켤 때) ----------
export function OatCapture({ kid, date, task, onDone, onClose }) {
  const [busy, setBusy] = useState(false);
  const [ids, setIds] = useState(() => O.pagesFor(kid, date, task.id).map((p) => p.id)); // 찍은 사진 (오래된 순)
  const [local, setLocal] = useState({}); // 방금 찍은 사진은 바로 미리보기
  const [big, setBig] = useState(null); // 크게 보는 사진 id
  const shots = ids.length;
  const b = O.bookInfo(task);
  async function onFile(e) {
    const input = e.target;
    const files = Array.from((input && input.files) || []);
    if (!files.length) return;
    setBusy(true);
    try {
      for (const f of files) {
        let url = await compressImage(f, 1800, 0.72);
        if (url.length > 650000) url = await compressImage(f, 1600, 0.58);
        if (url.length > 650000) url = await compressImage(f, 1300, 0.5);
        const pid = await O.savePage(kid.id, date, task, url, kid.id);
        setLocal((m) => ({ ...m, [pid]: url }));
        setIds((a) => [...a, pid]);
        if (files.length === 1) setBig(pid);
      }
      sfx('good');
    } catch (err) {
      toast(`사진을 저장하지 못했어요${err && err.message ? ` (${err.message})` : ''}. 다시 시도해 주세요`, 'Thinking face', 3600);
    } finally {
      try { input.value = ''; } catch (_) {}
      setBusy(false);
    }
  }
  async function remove(pid) {
    setBusy(true);
    try { await O.deletePage(kid.id, pid); setIds((a) => a.filter((x) => x !== pid)); setBig(null); }
    catch (_) { toast('사진을 지우지 못했어요. 다시 해 주세요', 'Thinking face'); }
    setBusy(false);
  }
  const Img = ({ id, style = '' }) => local[id]
    ? html`<img src=${local[id]} alt="찍은 쪽 사진" style=${'display:block;width:100%;border-radius:12px;border:1px solid var(--line);background:#fff;' + style} />`
    : html`<${Pic} id=${id} alt="찍은 쪽 사진" style=${style} />`;
  if (big && ids.includes(big)) {
    const n = ids.indexOf(big) + 1;
    return html`<${Modal} title=${`찍은 사진 ${n} / ${shots}`} icon="Video camera" onClose=${() => setBig(null)}>
      <div class="stack" style="gap:12px">
        <div class="tip"><${Emo} name="Eyes" size=${22} /><div>문제 번호와 글씨가 <b>흐리지 않고 잘 보이는지</b> 확인해요. 잘린 곳이 있으면 지우고 다시 찍어요.</div></div>
        <div style="max-height:62vh;overflow:auto;border-radius:12px"><${Img} id=${big} /></div>
        <div class="row" style="gap:8px">
          <button class="btn lg" style="flex:1;color:#B91C1C" disabled=${busy} onClick=${() => remove(big)}><${Icon} name="trash-2" size=${18} />지우고 다시 찍기</button>
          <button class="btn primary lg" style="flex:1" disabled=${busy} onClick=${() => setBig(null)}><${Icon} name="check" size=${18} />잘 찍혔어요</button>
        </div>
      </div>
    <//>`;
  }
  return html`<${Modal} title="풀기 전에 사진 찍기" icon="Video camera" onClose=${onClose}>
    <div class="stack" style="gap:14px">
      <div class="tip"><${Emo} name="Memo" size=${22} /><div><b>${task.title}</b><br />오늘 풀 쪽을 <b>풀기 전에</b> 찍어 주세요.${b.pages.length ? ` (${b.pages.length}쪽)` : ''} 틀린 문제를 오답노트에 넣을 때 써요.</div></div>
      ${shots ? html`<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px">
        ${ids.map((id, i) => html`<button key=${id} class="btn" style="padding:4px;position:relative;height:auto;display:block" aria-label=${`사진 ${i + 1} 크게 보기`} onClick=${() => setBig(id)}>
          <${Img} id=${id} style="height:110px;object-fit:cover" />
          <span class="tiny" style="position:absolute;left:8px;bottom:8px;background:rgba(0,0,0,.55);color:#fff;border-radius:8px;padding:1px 6px">${i + 1}</span>
        </button>`)}
      </div>` : ''}
      <label class=${'btn primary lg block' + (busy ? ' disabled' : '')} style="cursor:pointer">
        <${Icon} name="camera" size=${20} />${busy ? '저장 중…' : shots ? '한 장 더 찍기' : '사진 찍기 · 고르기'}
        <input type="file" accept="image/*" class="sr" disabled=${busy} onChange=${onFile} />
      </label>
      <div class="row between"><span class="small">${shots ? `찍은 사진 ${shots}장 · 눌러서 크게 보기` : '아직 찍은 사진이 없어요'}</span>
        <label class="small muted" style="cursor:pointer;text-decoration:underline">여러 장 고르기<input type="file" accept="image/*" multiple class="sr" disabled=${busy} onChange=${onFile} /></label></div>
      <button class="btn lg block" disabled=${busy || !shots} onClick=${onDone}><${Icon} name="timer" size=${18} />다 찍었어요, 타이머 시작</button>
      <button class="btn sm" style="align-self:center;opacity:.75" disabled=${busy} onClick=${() => { O.skipPhoto(kid.id, date, task); onDone(); }}>사진 없이 시작 (부모님께 표시돼요)</button>
    </div>
  <//>`;
}

// ---------- 2) 틀린 문제 고르기 ----------
// 손가락으로 네모를 그린 뒤, 빨간 점 4개를 문제 네 귀퉁이에 맞추면 비뚤어진 사진도 반듯하게 펴서 저장 (스캔본처럼)
const rectQ = (b) => [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]]; // 왼쪽위 · 오른쪽위 · 오른쪽아래 · 왼쪽아래
const quadOf = (b) => (b && b.q) || (b ? rectQ(b) : null);
// draw=false(옮기기): 손가락으로 사진을 위아래로 넘길 수 있음. 빨간 귀퉁이 점은 언제나 끌 수 있음
function BoxImage({ src, box, setBox, marks = [], act = '', draw = true, onDrawn }) {
  const ref = useRef(null);
  const st = useRef(null); // 새 네모 그리는 중: 시작점
  const drag = useRef(-1); // 귀퉁이 점 옮기는 중: 0~3
  const clamp = (v) => Math.max(0, Math.min(1, v));
  const rel = (e) => { const r = ref.current.getBoundingClientRect(); return [clamp((e.clientX - r.left) / r.width), clamp((e.clientY - r.top) / r.height)]; };
  function down(e) {
    const h = e.target && e.target.dataset ? e.target.dataset.h : undefined;
    if (!draw && h === undefined) return; // 옮기기: 사진 넘기기는 브라우저가 처리
    e.preventDefault(); ref.current.setPointerCapture(e.pointerId);
    if (h !== undefined && box) { drag.current = Number(h); return; }
    if (!draw) { try { ref.current.releasePointerCapture(e.pointerId); } catch (_) {} return; }
    st.current = rel(e); setBox({ x: st.current[0], y: st.current[1], w: 0, h: 0 });
  }
  function move(e) {
    if (drag.current >= 0) { const p = rel(e); const i = drag.current; setBox((b) => { if (!b) return b; const q = quadOf(b).map((x) => [...x]); q[i] = p; return { ...b, q }; }); return; }
    if (!st.current) return;
    const [x, y] = rel(e); const [sx, sy] = st.current;
    setBox({ x: Math.min(x, sx), y: Math.min(y, sy), w: Math.abs(x - sx), h: Math.abs(y - sy) });
  }
  function up() {
    if (drag.current >= 0) { drag.current = -1; return; }
    if (!st.current) return;
    st.current = null; setBox((b) => (b && b.w > 0.03 && b.h > 0.015 ? { ...b, q: rectQ(b) } : null));
    onDrawn && onDrawn();
  }
  const q = quadOf(box);
  return html`<div ref=${ref} style=${`position:relative;touch-action:${draw ? 'none' : 'pan-x pan-y'};user-select:none;-webkit-user-select:none;border-radius:12px;border:1px solid var(--line);cursor:${draw ? 'crosshair' : 'grab'}`}
      onPointerDown=${down} onPointerMove=${move} onPointerUp=${up} onPointerCancel=${up}>
    <img src=${src} alt="쪽 사진" draggable="false" style="display:block;width:100%;pointer-events:none;border-radius:11px" />
    ${q && html`<svg viewBox="0 0 100 100" preserveAspectRatio="none" style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none">
      <path fill="rgba(0,0,0,.22)" fill-rule="evenodd" d=${`M0 0H100V100H0Z M${q.map((p) => `${p[0] * 100} ${p[1] * 100}`).join(' L')} Z`} />
      <polygon points=${q.map((p) => `${p[0] * 100},${p[1] * 100}`).join(' ')} fill="rgba(225,29,72,.08)" stroke="#E11D48" stroke-width="0.6" vector-effect="non-scaling-stroke" style="stroke-width:3px" />
    </svg>`}
    ${marks.length > 0 && html`<svg viewBox="0 0 100 100" preserveAspectRatio="none" style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none">${marks.map((m, i) => html`<polygon key=${i} points=${m.q.map((p) => `${p[0] * 100},${p[1] * 100}`).join(' ')} fill="none" stroke=${m.c} stroke-dasharray=${m.done ? '' : '6 4'} style="stroke-width:2.5px" vector-effect="non-scaling-stroke" />`)}</svg>`}
    ${marks.map((m, i) => html`<span key=${'l' + i} style=${`position:absolute;left:${m.q[0][0] * 100}%;top:${m.q[0][1] * 100}%;transform:translate(4px,4px);background:${m.c};color:#fff;font-weight:800;font-size:14px;padding:1px 7px;border-radius:6px;pointer-events:none;white-space:nowrap`}>${m.t}</span>`)}
    ${q && act && html`<span style=${`position:absolute;left:${q[0][0] * 100}%;top:${q[0][1] * 100}%;transform:translate(14px,-105%);background:#E11D48;color:#fff;font-weight:800;font-size:16px;padding:2px 9px;border-radius:7px;pointer-events:none;white-space:nowrap`}>${act}</span>`}
    ${box && box.q && q.map((p, i) => html`<div key=${i} data-h=${i} title="귀퉁이를 끌어서 맞춰요" style=${`position:absolute;left:${p[0] * 100}%;top:${p[1] * 100}%;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;background:rgba(225,29,72,.85);border:3px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4);touch-action:none`}></div>`)}
  </div>`;
}
// 네 귀퉁이(사진 비율 0~1)를 반듯한 직사각형으로 펴기 → 배경을 하얗게, 글씨를 진하게 → JPEG
async function cropData(src, b, maxW = 1400) {
  const im = new Image();
  im.src = src;
  await im.decode();
  const W0 = im.naturalWidth, H0 = im.naturalHeight;
  const q = quadOf(b).map(([x, y]) => [x * W0, y * H0]);
  const dist = (a, c) => Math.hypot(a[0] - c[0], a[1] - c[1]);
  let w = Math.max(dist(q[0], q[1]), dist(q[3], q[2])), h = Math.max(dist(q[0], q[3]), dist(q[1], q[2]));
  const sc = Math.min(1.5, maxW / w, 1800 / h);
  w = Math.max(8, Math.round(w * sc)); h = Math.max(8, Math.round(h * sc));
  const sc0 = document.createElement('canvas'); sc0.width = W0; sc0.height = H0;
  const s0 = sc0.getContext('2d'); s0.fillStyle = '#fff'; s0.fillRect(0, 0, W0, H0); s0.drawImage(im, 0, 0);
  const S = s0.getImageData(0, 0, W0, H0).data;
  // 단위 사각형 → 네 귀퉁이 (투시 변환)
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q;
  const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
  const den = dx1 * dy2 - dx2 * dy1 || 1e-9;
  const g = (dx3 * dy2 - dx2 * dy3) / den, hh = (dx1 * dy3 - dx3 * dy1) / den;
  const a = x1 - x0 + g * x1, bb = x3 - x0 + hh * x3, d = y1 - y0 + g * y1, e = y3 - y0 + hh * y3;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  const out = ctx.createImageData(w, h); const D = out.data;
  for (let j = 0; j < h; j++) {
    const v = (j + 0.5) / h;
    for (let i = 0; i < w; i++) {
      const u = (i + 0.5) / w, z = g * u + hh * v + 1;
      let sx = (a * u + bb * v + x0) / z - 0.5, sy = (d * u + e * v + y0) / z - 0.5;
      sx = Math.max(0, Math.min(W0 - 1.001, sx)); sy = Math.max(0, Math.min(H0 - 1.001, sy));
      const ix = sx | 0, iy = sy | 0, fx = sx - ix, fy = sy - iy;
      const p = (iy * W0 + ix) * 4, p2 = p + W0 * 4, o = (j * w + i) * 4;
      for (let k = 0; k < 3; k++) D[o + k] = (S[p + k] * (1 - fx) + S[p + 4 + k] * fx) * (1 - fy) + (S[p2 + k] * (1 - fx) + S[p2 + 4 + k] * fx) * fy;
      D[o + 3] = 255;
    }
  }
  whiten(D, w, h);
  ctx.putImageData(out, 0, 0);
  return c.toDataURL('image/jpeg', 0.85);
}
// 그림자·누런 빛 없애기: 칸마다 가장 밝은 색(종이색)을 찾아 그 색으로 나눔 → 종이는 하얗게, 글씨는 진하게 (색칠한 그림은 색 유지)
function whiten(D, w, h) {
  const cell = Math.max(12, Math.round(Math.max(w, h) / 48));
  const gw = Math.ceil(w / cell), gh = Math.ceil(h / cell);
  let bg = new Float32Array(gw * gh * 3);
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    const m = [0, 0, 0];
    for (let y = gy * cell; y < Math.min(h, (gy + 1) * cell); y += 2) for (let x = gx * cell; x < Math.min(w, (gx + 1) * cell); x += 2) {
      const p = (y * w + x) * 4; for (let k = 0; k < 3; k++) if (D[p + k] > m[k]) m[k] = D[p + k];
    }
    for (let k = 0; k < 3; k++) bg[(gy * gw + gx) * 3 + k] = m[k];
  }
  // 이웃 칸과 비교해 큰 값(글씨만 있는 칸 보정) → 부드럽게
  const pass = (fn) => { const n = new Float32Array(bg.length); for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) for (let k = 0; k < 3; k++) { const vs = []; for (let yy = Math.max(0, gy - 1); yy <= Math.min(gh - 1, gy + 1); yy++) for (let xx = Math.max(0, gx - 1); xx <= Math.min(gw - 1, gx + 1); xx++) vs.push(bg[(yy * gw + xx) * 3 + k]); n[(gy * gw + gx) * 3 + k] = fn(vs); } bg = n; };
  pass((vs) => Math.max(...vs)); pass((vs) => vs.reduce((s, x) => s + x, 0) / vs.length);
  for (let y = 0; y < h; y++) {
    const gyf = Math.max(0, Math.min(gh - 1.001, (y + 0.5) / cell - 0.5)), gy = gyf | 0, fy = gyf - gy, gy2 = Math.min(gh - 1, gy + 1);
    for (let x = 0; x < w; x++) {
      const gxf = Math.max(0, Math.min(gw - 1.001, (x + 0.5) / cell - 0.5)), gx = gxf | 0, fx = gxf - gx, gx2 = Math.min(gw - 1, gx + 1);
      const p = (y * w + x) * 4;
      for (let k = 0; k < 3; k++) {
        const b0 = bg[(gy * gw + gx) * 3 + k] * (1 - fx) + bg[(gy * gw + gx2) * 3 + k] * fx, b1 = bg[(gy2 * gw + gx) * 3 + k] * (1 - fx) + bg[(gy2 * gw + gx2) * 3 + k] * fx;
        let t = D[p + k] / Math.max(40, b0 * (1 - fy) + b1 * fy);
        t = t >= 0.93 ? 1 : Math.pow(t / 0.93, 1.6);
        D[p + k] = Math.round(Math.min(1, t) * 255);
      }
    }
  }
}

export function OatPicker({ kid, page, by, onClose, hint = null }) {
  const src = useMedia(page.id);
  // 넣을 문제 목록: 통과 직후엔 hint, 홈에서 열면 그 숙제 채점 기록의 '처음 틀린 문제'
  const wrongs = (() => { const ck = (((kid.oat || {}).checks || {})[page.date] || {})[page.taskId] || {}; const nn = ck.noNote || {}; const h = hint && hint.length ? hint : ck.wrong || []; return h.filter((w) => !nn[w.key]).filter((w, i, a) => a.findIndex((x) => O.normNo(x.no) === O.normNo(w.no)) === i); })();
  // AI가 풀기 전 사진에서 틀린 문제 위치를 찾아 네모를 미리 놓아 줌 → 아이는 확인만 ('N번 맞아요')
  const [auto, setAuto] = useState(null); // null · { busy } · { list:[{no, q, page}], miss:[no], err }
  const [doneNos, setDoneNos] = useState([]);
  const [box, setBox] = useState(null);
  const [pg, setPg] = useState(page.pages && page.pages.length === 1 ? String(page.pages[0]) : '');
  const [no, setNo] = useState('');
  const [own, setOwn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pv, setPv] = useState(null); // 펴서 본 미리보기
  const [draw, setDraw] = useState(true); // 네모 그리기 · 사진 옮기기(넘기기)
  useEffect(() => { setPv(null); }, [box]);
  const live = O.pagesOf(kid).find((p) => p.id === page.id) || page;
  const saved = O.itemsFromPage(kid, page.id);
  const isDone = (no) => doneNos.includes(O.normNo(no)) || saved.some((it) => O.normNo(it.no) === O.normNo(no));
  const pad = (b) => { const [t, l, bt, r] = b.map((v) => v / 1000); const x = Math.max(0, l - 0.012), y = Math.max(0, t - 0.012), x2 = Math.min(1, r + 0.012), y2 = Math.min(1, bt + 0.012); return { x, y, w: x2 - x, h: y2 - y, q: [[x, y], [x2, y], [x2, y2], [x, y2]] }; };
  const nextAuto = (list, skip = []) => list.find((a) => !isDone(a.no) && !skip.includes(a.no));
  // 넣을 문제 번호를 누르면: AI가 찾은 문제는 그 네모로, 못 찾은 문제는 번호를 넣고 손가락으로 네모 그리기
  function pickWrong(w, a) {
    if (a) { goAuto(a); return; }
    setNo(String(w.no)); setBox(null); setPv(null); setDraw(true);
    if (w.page && page.pages && page.pages.map(String).includes(String(w.page))) setPg(String(w.page));
    toast(`${w.no}번 문제를 손가락으로 끌어서 네모로 감싸요`, 'Memo', 3000);
  }
  function goAuto(a) { if (!a) { setBox(null); setNo(''); setDraw(true); return; } setBox({ ...a.box }); setNo(String(a.no)); setPv(null); setDraw(false); }
  useEffect(() => {
    if (!src || auto || !wrongs.length) return;
    const todo = wrongs.filter((w) => !isDone(w.no));
    if (!todo.length) return;
    let on = true;
    setAuto({ busy: true });
    (async () => {
      const st = await AI.aiStatus().catch(() => ({}));
      if (!st || !st.on) { on && setAuto({ list: [], miss: [], err: 'off' }); return; }
      const r = await AI.locatePhoto(src, todo.map((w) => String(w.no)), { book: page.book || '', pages: (page.pages || []).join(', ') });
      if (!on) return;
      if (!r.ok) { setAuto({ list: [], miss: [], err: r.error || 'fail' }); return; }
      const by = Object.fromEntries((r.items || []).filter((x) => x.found && x.box).map((x) => [O.normNo(x.no), x]));
      const list = [], miss = [];
      for (const w of todo) { const f = by[O.normNo(w.no)]; if (f) list.push({ no: String(w.no), page: w.page, box: pad(f.box), cut: f.cut }); else miss.push(String(w.no)); }
      setAuto({ list, miss });
      goAuto(list[0]);
    })();
    return () => { on = false; };
  }, [src]);
  const autoCur = auto && auto.list && box && box.q ? auto.list.find((a) => O.normNo(a.no) === O.normNo(no)) : null;
  const marks = auto && auto.list ? auto.list.filter((a) => a !== autoCur).map((a) => ({ q: a.box.q, t: isDone(a.no) ? `${a.no}번 ✓` : `${a.no}번`, c: isDone(a.no) ? '#15803D' : '#64748B', done: isDone(a.no) })) : [];
  async function save() {
    if (!box) return toast('틀린 문제를 손가락으로 끌어서 네모로 감싸 주세요', 'Thinking face');
    const pgUse = pg || (autoCur && autoCur.page ? String(autoCur.page) : '');
    if (!pgUse) return toast('몇 쪽인지 골라 주세요', 'Thinking face');
    if (!O.normNo(no)) return toast('문제 번호를 적어 주세요', 'Thinking face');
    setBusy(true);
    try {
      const url = await cropData(src, box);
      await O.addItem(kid.id, page, { pageNo: pg || pgUse, no, dataUrl: url, parentMade: own, by });
      sfx('good'); vibrate(10);
      toast(`${O.normNo(no)}번 사진을 오답노트에 넣었어요`, 'Memo');
      const dn = [...doneNos, O.normNo(no)]; setDoneNos(dn);
      setOwn(false); setPv(null);
      const nx = auto && auto.list ? auto.list.find((a) => !dn.includes(O.normNo(a.no)) && !saved.some((it) => O.normNo(it.no) === O.normNo(a.no))) : null;
      if (nx) goAuto(nx); else { setBox(null); setNo(''); setDraw(true); if (auto && auto.list && auto.list.length) toast('틀린 문제를 다 넣었어요! 맨 아래 [다 골랐어요]를 눌러요', 'Memo', 3600); }
    } catch (_) {
      toast('저장하지 못했어요. 인터넷 연결을 확인해 주세요', 'Thinking face');
    }
    setBusy(false);
  }
  function finish(none) {
    O.setPageDone(kid.id, page.id, true);
    toast(none ? '틀린 문제 없음! 멋져요' : '다 골랐어요. 다음 주 주말에 다시 풀어요', none ? 'Party popper' : 'Memo');
    onClose();
  }
  return html`<${Modal} title="틀린 문제 고르기" icon="Memo" wide=${true} onClose=${onClose}>
    <div class="stack" style="gap:12px">
      <div class="small"><b>${page.book}${page.part ? ' · ' + page.part : ''}</b> <span class="muted">${md(page.date)} 숙제 · ${page.title}</span></div>
      ${wrongs.length > 0 && html`<div class="stack" style="gap:4px"><div class="row wrap" style="gap:6px;align-items:center"><b class="small">넣을 문제 (채점에서 틀린 문제)</b>${wrongs.map((w) => { const did = isDone(w.no); const a = auto && auto.list ? auto.list.find((x) => O.normNo(x.no) === O.normNo(w.no)) : null; const cur = !did && O.normNo(no) === O.normNo(w.no); return html`<button key=${w.key || w.no} class=${'btn sm' + (did ? '' : ' primary')} style=${'height:32px' + (cur ? ';outline:3px solid #F59E0B;outline-offset:1px' : '')} disabled=${did} onClick=${() => pickWrong(w, a)}>${did ? '✓ ' : a ? '📍 ' : ''}${w.no}번${w.pages && page.pages && page.pages.length > 1 ? ` (${w.pages})` : ''}</button>`; })}</div><span class="tiny muted">번호를 누르면 그 문제로 가요 · 📍 AI가 사진에서 찾은 문제 · 표시 없는 번호는 손가락으로 네모를 그려요</span></div>`}
      ${src ? html`<div class="row wrap oatpk-mode" style="gap:6px;align-items:center"><button class=${'btn sm' + (draw ? ' primary' : '')} style="height:34px" onClick=${() => setDraw(true)}><${Icon} name="scan-line" size=${16} />네모 그리기</button><button class=${'btn sm' + (!draw ? ' primary' : '')} style="height:34px" onClick=${() => setDraw(false)}><${Icon} name="grip-vertical" size=${16} />사진 넘기기</button><span class="tiny muted">${draw ? '손가락으로 끌어서 네모를 그려요' : '사진을 위아래로 넘겨요 · 빨간 점은 끌 수 있어요'}</span></div>` : ''}
      <div class="oatpk">
        <div class="oatpk-img stack" style="gap:8px">
          ${src ? html`<${BoxImage} src=${src} box=${box} setBox=${setBox} marks=${marks} act=${autoCur ? `${autoCur.no}번` : ''} draw=${draw} onDrawn=${() => setDraw(false)} />` : html`<${Pic} id=${null} />`}
        </div>
        <div class="oatpk-side stack" style="gap:10px">
        <div class="tip small"><${Emo} name="Thinking face" size=${20} /><div>채점이 끝난 교재를 보면서, 틀린 문제를 사진에서 <b>손가락으로 끌어 네모로</b> 감싸요. 그다음 <b>빨간 점 4개를 문제 네 귀퉁이에</b> 맞추면 비뚤어진 사진도 반듯하게 펴져요. 문제 글과 그림이 다 들어가게 해 주세요.</div></div>
          ${auto && auto.busy && html`<div class="tip small"><${Emo} name="Eyes" size=${20} /><div>AI가 사진에서 틀린 문제를 찾는 중이에요… (5~30초)</div></div>`}
        ${auto && auto.list && auto.list.length > 0 && html`<div class="tip small" style="background:#F0FDF4"><${Emo} name="Eyes" size=${20} /><div>AI가 틀린 문제를 찾아 표시했어요. <b>번호와 범위가 맞는지</b> 보고 <b>맞아요</b>를 눌러요. 그림이 잘렸으면 빨간 점을 끌어서 고쳐요.${auto.miss.length ? html`<br />이 사진에서 못 찾은 문제: <b>${auto.miss.map((n) => n + '번').join(', ')}</b> (다른 사진에 있거나, 직접 네모로 감싸요)` : ''}</div></div>`}
        ${auto && !auto.busy && auto.list && !auto.list.length && (auto.err || (auto.miss && auto.miss.length)) ? html`<div class="tip small" style="background:#FFFBEB"><${Emo} name="Thinking face" size=${20} /><div>AI가 이 사진에서 틀린 문제를 못 찾았어요${auto.miss && auto.miss.length ? html`: <b>${auto.miss.map((n) => n + '번').join(', ')}</b>` : ''}. 위의 번호를 누르고 손가락으로 네모를 그려요. (다른 쪽 사진에 있는 문제일 수도 있어요)</div></div>` : ''}
          ${box && box.q && html`<div class="row wrap" style="gap:8px;align-items:center"><button class="btn sm" onClick=${async () => { try { setPv(await cropData(src, box)); } catch (_) { toast('미리보기를 만들지 못했어요', 'Thinking face'); } }}><${Icon} name="image" size=${16} />반듯하게 펴서 보기</button><span class="tiny muted">오답노트에는 이렇게 들어가요</span></div>`}
          ${pv && html`<img src=${pv} alt="펴서 본 문제" style="display:block;max-width:100%;max-height:46vh;object-fit:contain;border-radius:10px;border:2px solid #15803D;background:#fff" />`}
          <div class="row wrap" style="gap:6px;align-items:center"><b class="small" style="min-width:34px">쪽</b>
            ${page.pages && page.pages.length ? page.pages.map((p) => html`<button key=${p} class=${'btn sm' + (String(p) === pg ? ' primary' : '')} style="height:34px;padding:0 10px" onClick=${() => setPg(String(p))}>${p}</button>`)
              : html`<input class="input" style="width:110px;height:38px" inputmode="numeric" placeholder="예: 123" value=${pg} onInput=${(e) => setPg(e.target.value.replace(/[^0-9]/g, ''))} />`}
          </div>
          <label class="row small" style="gap:6px"><input type="checkbox" checked=${own} onChange=${(e) => setOwn(e.target.checked)} />${PARENT_LABEL}</label>
          <div class="oatpk-bar stack" style="gap:8px">
            ${autoCur && html`<div class="row wrap" style="gap:8px;align-items:center"><button class="btn primary lg" disabled=${busy || !src} onClick=${save}><${Icon} name="check" size=${20} />${busy ? '저장 중…' : `${autoCur.no}번 맞아요`}</button><button class="btn sm" onClick=${() => { const nx = nextAuto(auto.list, [autoCur.no]); goAuto(nx && nx !== autoCur ? nx : null); }}>건너뛰기</button><span class="tiny muted">${auto.list.filter((a) => isDone(a.no)).length}/${auto.list.length} 확인</span></div>`}
            <div class="row" style="gap:6px;align-items:center"><b class="small" style="min-width:34px">번호</b>
              <input class="input" style="width:120px;height:38px" placeholder="예: 7 또는 8(1)" value=${no} onInput=${(e) => setNo(e.target.value)} />
              <button class="btn primary" style="margin-left:auto" disabled=${busy || !src} onClick=${save}><${Icon} name="plus" size=${18} />${busy ? '저장 중…' : '오답노트에 넣기'}</button>
            </div>
          </div>
        </div>
      </div>
      ${saved.length > 0 && html`<div class="stack" style="gap:6px"><b class="small">이 사진에서 넣은 문제 ${saved.length}개</b>
        <div class="row wrap" style="gap:8px">${saved.map((it) => html`<div key=${it.id} class="card flat tight" style="width:150px;padding:6px">
          <${Pic} id=${it.media} style="max-height:90px;object-fit:contain" />
          <div class="row tiny" style="margin-top:4px;gap:4px"><span class="grow">${it.page}쪽 ${it.no}번${it.parent ? ' · 부모채점' : ''}</span>
            <button class="icon-btn sm" title="빼기" onClick=${() => O.deleteItem(kid.id, it)}><${Icon} name="x" size=${14} /></button></div>
        </div>`)}</div></div>`}
      <div class="row" style="justify-content:flex-end;gap:8px;flex-wrap:wrap;align-items:center;position:sticky;bottom:-24px;background:#fff;padding:10px 0 14px;margin-bottom:-14px;border-top:1px solid var(--line);z-index:2">
        ${live.status !== 'done' && saved.length > 0 ? html`<span class="small muted grow">틀린 문제를 다 넣었으면 눌러요 →</span>` : ''}
        ${live.status === 'done' ? html`<span class="badge good">다 고른 사진</span><button class="btn" onClick=${onClose}>닫기</button>`
          : saved.length ? html`<button class="btn primary" onClick=${() => finish(false)}><${Icon} name="check" size=${18} />다 골랐어요</button>`
            : html`<button class="btn" onClick=${() => finish(true)}>틀린 문제 없음</button>`}
      </div>
    </div>
  <//>`;
}

function PageList({ kid, pages, onPick }) {
  if (!pages.length) return html`<div class="muted small">고를 사진이 없어요</div>`;
  return html`<div class="stack" style="gap:8px">${pages.map((p) => {
    const n = O.itemsFromPage(kid, p.id).length;
    return html`<button key=${p.id} class="list-row" style="text-align:left;width:100%" onClick=${() => onPick(p)}>
      <${Icon} name="image" size=${18} />
      <div class="grow" style="min-width:0"><div class="small bold" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${md(p.date)} · ${p.title}</div>
        <div class="tiny muted">${p.book}${n ? ` · 넣은 문제 ${n}개` : ''}</div></div>
      ${p.status === 'done' ? html`<span class="badge good">완료</span>` : html`<span class="badge warn">고르기</span>`}
    </button>`;
  })}</div>`;
}

// ---------- 3) 주말 다시 풀기 ----------
export function OatRetry({ kid, item, onClose }) {
  const [busy, setBusy] = useState(false);
  const it = O.itemsOf(kid).find((x) => x.id === item.id) || item;
  async function submit(url) {
    setBusy(true);
    try {
      const got = await O.submitRetry(kid.id, it, url);
      sfx('coin'); vibrate(15);
      if (got > 0) { celebrate(1.4); toast(`이번 주 오답 다시 풀기 끝! 달란트 +${got}`, 'Coin', 3500); } else toast('제출했어요! 채점을 기다려요', 'Memo');
      onClose();
    } catch (_) {
      setBusy(false);
      toast('제출하지 못했어요. 인터넷 연결을 확인해 주세요', 'Thinking face');
    }
  }
  return html`<${Modal} title="오답 다시 풀기" icon="Memo" wide=${true} onClose=${onClose}>
    <div class="stack" style="gap:10px">
      <div class="small"><b>${O.itemLabel(it)}</b>${it.last && it.last.ok === false ? html` <span class="badge bad">지난번에 다시 틀렸어요</span>` : ''}</div>
      ${it.media ? html`<${Pic} id=${it.media} alt="문제" style="max-height:38vh;object-fit:contain" />` : html`<div class="tip"><${Emo} name="Open book" size=${22} /><div>문제 사진이 없어요. 책 <b>${O.itemLabel(it)}</b>을 펴서 다시 풀어요.</div></div>`}
      ${it.sub ? html`${O.forParent(it) ? html`<div class="tip"><${Emo} name="Eyes" size=${22} /><div><b>부모 확인</b> · 아빠·엄마가 직접 보고 채점해 줄 거예요.</div></div>` : html`<div class="tip"><${Emo} name="Hourglass done" size=${22} /><div>제출했어요. 채점을 기다리는 중이에요.</div></div>`}<${Pic} id=${it.sub.media} alt="내 풀이" />`
        : html`<div class="tiny muted">아래 칸에 풀이와 답을 써요. 공책에 풀었다면 마지막 답만 써도 돼요.</div>
          <${DrawPad} busy=${busy} ratio=${0.55} minInk=${8} submitLabel="풀이 제출하기" inkMsg="풀이나 답을 써 주세요!" onSave=${submit} />`}
    </div>
  <//>`;
}

// ---------- 아이 홈 카드 ----------
export function OatCard({ kid }) {
  const [open, setOpen] = useState(null); // 'pick' | 'retry'
  const [pick, setPick] = useState(null);
  const [retry, setRetry] = useState(null);
  const today = todayKey(0);
  const toPick = O.pagesToPick(kid);
  const due = O.dueItems(kid, today);
  const left = due.filter((it) => !it.sub);
  const waiting = O.waitingGrade(kid);
  const held = waiting.filter(O.forParent).length;
  const grading = waiting.length - held;
  const next = O.upcoming(kid, today).length;
  if (!toPick.length && !due.length && !grading && !held && !next) return null;
  return html`<section class="card tight oat-strip" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;flex:none">
    <div class="row" style="gap:10px;align-items:center;flex:1 1 220px;min-width:0"><${Emo} name="Memo" size=${28} /><div class="grow" style="min-width:0"><b>오답노트</b>
      <div class="tiny muted">${[left.length ? `이번 주말 다시 풀 문제 ${left.length}개 (다 풀면 +${O.OAT_REWARD})` : due.length ? '이번 주말 문제 모두 제출!' : next ? `다음 주말에 풀 문제 ${next}개` : '', grading ? `채점 기다리는 중 ${grading}개` : '', held ? `부모 확인 ${held}개` : ''].filter(Boolean).join(' · ')}</div></div></div>
    <div class="row wrap" style="gap:8px">
      ${toPick.length > 0 && html`<button class="btn sm" onClick=${() => setOpen('pick')}><${Icon} name="square-pen" size=${16} />틀린 문제 고르기 ${toPick.length}</button>`}
      ${due.length > 0 && html`<button class=${'btn sm' + (left.length ? ' primary' : '')} onClick=${() => setOpen('retry')}><${Icon} name="pencil" size=${16} />다시 풀기 ${due.length - left.length}/${due.length}</button>`}
    </div>
    ${open === 'pick' && html`<${Modal} title="틀린 문제 고르기" icon="Memo" onClose=${() => setOpen(null)}>
      <div class="tiny muted" style="margin-bottom:8px">채점이 끝난 숙제를 골라요. 사진은 2주 동안 보관돼요.</div>
      <${PageList} kid=${kid} pages=${toPick} onPick=${(p) => { setOpen(null); setPick(p); }} />
    <//>`}
    ${open === 'retry' && html`<${Modal} title="이번 주말 오답 다시 풀기" icon="Memo" onClose=${() => setOpen(null)}>
      <div class="tiny muted" style="margin-bottom:8px">모두 제출하면 달란트 +${O.OAT_REWARD} · 다 풀어야 펫 간식·펫 월드가 열려요</div>
      <div class="stack" style="gap:8px">${due.map((it) => html`<button key=${it.id} class="list-row" style="text-align:left;width:100%" onClick=${() => { setOpen(null); setRetry(it); }}>
        <${Icon} name=${it.sub ? 'circle-check' : 'pencil'} size=${18} /><div class="grow small">${O.itemLabel(it)}</div>
        ${it.sub ? (O.forParent(it) ? html`<span class="badge warn">부모 확인</span>` : html`<span class="badge good">제출함</span>`) : html`<span class="badge warn">풀기</span>`}</button>`)}</div>
    <//>`}
    ${pick && html`<${OatPicker} kid=${kid} page=${pick} by=${kid.id} onClose=${() => setPick(null)} />`}
    ${retry && html`<${OatRetry} kid=${kid} item=${retry} onClose=${() => setRetry(null)} />`}
  </section>`;
}

// ---------- 4) 부모 관리: 오답노트 ----------
function GradeCard({ kid, it }) {
  const [ans, setAns] = useState(undefined);
  useEffect(() => { let on = true; O.answerOf(it).then((a) => on && setAns(a)); return () => { on = false; }; }, [it.id, it.book, it.page, it.no]);
  return html`<div class="card flat" style="padding:12px">
    <div class="row wrap" style="gap:6px;align-items:center"><b class="small grow">${O.itemLabel(it)}</b>
      ${it.parent && html`<span class="badge warn">부모 채점</span>`}
      ${!it.parent && it.sub && it.sub.hold && html`<span class="badge warn">부모 확인${it.sub.hold.why ? ` · ${it.sub.hold.why}` : ''}</span>`}
      <span class="tiny muted">${it.sub ? `${new Date(it.sub.at).getMonth() + 1}/${new Date(it.sub.at).getDate()} 제출 · ${it.sub.round || 1}번째` : ''}</span></div>
    <div class="grid g-2" style="gap:10px;margin-top:8px">
      <div><div class="tiny muted">문제</div><${Pic} id=${it.media} /></div>
      <div><div class="tiny muted">아이 풀이</div><${Pic} id=${it.sub && it.sub.media} /></div>
    </div>
    <div class="row wrap" style="gap:8px;margin-top:10px;align-items:center">
      <span class="small grow">정답: ${ans === undefined ? '확인 중…' : ans ? html`<b>${String(ans)}</b>${it.parent ? html` <span class="tiny muted">(예시 답)</span>` : ''}` : html`<span class="muted">저장된 정답 없음</span>`}</span>
      <button class="btn" style="color:#BE123C" onClick=${() => { O.gradeItem(kid.id, it, false, 'parent'); toast('다음 주말에 다시 풀어요', 'Memo'); }}><${Icon} name="x" size=${18} />틀림</button>
      <button class="btn primary" onClick=${() => { O.gradeItem(kid.id, it, true, 'parent'); sfx('good'); toast('졸업! 오답노트에서 빠져요', 'Party popper'); }}><${Icon} name="check" size=${18} />맞음</button>
    </div>
  </div>`;
}

export function OatAdmin({ kid }) {
  const [pick, setPick] = useState(null);
  const [showAll, setShowAll] = useState(false);
  const today = todayKey(0);
  const on = O.oatOn(kid);
  const grade = O.waitingGrade(kid);
  const pages = O.pagesOf(kid);
  const open = O.itemsOf(kid).filter((it) => it.status !== 'done');
  const done = O.itemsOf(kid).filter((it) => it.status === 'done');
  const skips = Object.entries((kid.oat || {}).skips || {}).filter(([d]) => d >= addDays(today, -14))
    .flatMap(([d, m]) => Object.keys(m || {}).map((tid) => ({ d, tid }))).sort((a, b) => (a.d < b.d ? 1 : -1)).slice(0, 8);
  const titleOf = (d, tid) => (((kid.tasks || {})[d] || {})[tid] || {}).title || tid;
  const byDue = {};
  for (const it of open) if (!it.sub) (byDue[it.due] = byDue[it.due] || []).push(it);
  return html`<div class="stack">
    <section class="card">
      <div class="card-h"><${Emo} name="Memo" size=${28} /><div class="grow"><h2>오답노트</h2><div class="muted small">풀기 전 사진 → 채점 후 틀린 문제 고르기 → 다음 주 주말에 다시 풀기 (다 풀면 +${O.OAT_REWARD})</div></div></div>
      <label class="row small"><input type="checkbox" checked=${on} onChange=${(e) => db.set(`kids/${kid.id}/limits/oatPhoto`, e.target.checked)} />수학 숙제 타이머를 켤 때 풀기 전 사진 찍기</label>
      <div class="tiny muted" style="margin-top:6px">쪽 사진은 2주 뒤 자동으로 지워져요. 정답이 저장된 문제는 Aside가 주말 저녁에 채점하고, 정답이 없거나 '부모 채점' 표시된 문제, Aside가 애매해서 넘긴 '부모 확인' 문제는 여기서 채점해 주세요.</div>
    </section>

    <section class="card">
      <div class="card-h"><${Icon} name="circle-check" /><div class="grow"><h2>채점 기다리는 풀이 ${grade.length}개</h2></div></div>
      ${grade.length ? html`<div class="stack" style="gap:10px">${grade.map((it) => html`<${GradeCard} key=${it.id} kid=${kid} it=${it} />`)}</div>` : html`<div class="muted small">없어요</div>`}
    </section>

    <section class="card">
      <div class="card-h"><${Icon} name="image" /><div class="grow"><h2>쪽 사진 (최근 2주)</h2><div class="muted small">아이가 고르지 않았으면 여기서 틀린 문제를 골라 넣을 수 있어요</div></div></div>
      <${PageList} kid=${kid} pages=${pages} onPick=${setPick} />
      ${skips.length > 0 && html`<div class="tiny muted" style="margin-top:8px">사진 없이 시작: ${skips.map((s) => `${md(s.d)} ${titleOf(s.d, s.tid)}`).join(' · ')}</div>`}
    </section>

    <section class="card">
      <div class="card-h"><${Icon} name="calendar-days" /><div class="grow"><h2>다시 풀 예정</h2><div class="muted small">남은 오답 ${open.length}개 · 졸업 ${done.length}개</div></div>
        <button class="btn sm" onClick=${() => setShowAll(!showAll)}>${showAll ? '접기' : '전체 보기'}</button></div>
      ${Object.keys(byDue).sort().map((d) => html`<div key=${d} class="small" style="margin-top:4px">${md(d)}(토)부터: <b>${byDue[d].length}문제</b> <span class="tiny muted">${byDue[d].map((it) => O.itemLabel(it)).slice(0, 4).join(' / ')}${byDue[d].length > 4 ? ' 외' : ''}</span></div>`)}
      ${!open.length && html`<div class="muted small">없어요</div>`}
      ${showAll && html`<div class="stack" style="gap:8px;margin-top:10px">${open.map((it) => html`<div key=${it.id} class="list-row" style="flex-wrap:wrap">
        <div style="width:120px"><${Pic} id=${it.media} style="max-height:80px;object-fit:contain" /></div>
        <div class="grow small" style="min-width:140px">${O.itemLabel(it)}<div class="tiny muted">${md(it.date)} 숙제 · ${it.sub ? '채점 대기' : md(it.due) + '(토)부터'}${it.rounds ? ` · ${it.rounds}번 풀었음` : ''}</div>
          <label class="row tiny" style="gap:4px;margin-top:4px"><input type="checkbox" checked=${!!it.parent} onChange=${(e) => O.setParentMade(kid.id, it, e.target.checked)} />부모 채점 (직접 만드는 문제)</label></div>
        <button class="icon-btn sm" title="오답노트에서 빼기" onClick=${() => { if (confirm('이 문제를 오답노트에서 뺄까요?')) O.deleteItem(kid.id, it); }}><${Icon} name="trash-2" size=${16} /></button>
      </div>`)}</div>`}
    </section>
    ${pick && html`<${OatPicker} kid=${kid} page=${pick} by="parent" onClose=${() => setPick(null)} />`}
  </div>`;
}

export const oatParentBadge = (kids) => kids.reduce((n, k) => n + O.waitingGrade(k).length, 0);
