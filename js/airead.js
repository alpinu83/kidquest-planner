// 사진으로 답 읽기 (Gemini, Cloudflare 워커를 거쳐 호출 · 키는 워커에만 있음)
// - 아이가 찍은 쪽 사진에서 '아이가 쓴 답'만 읽어서 빈 칸에 넣어 줌. 정답은 보내지 않음
// - 채점은 지금처럼 앱 규칙(answer.js)이 함. 사진 읽기가 안 되면(인터넷·한도·키 없음) 직접 적어서 채점 (Plan B)
import { PUSH_URL } from './config.js';
import * as db from './store.js';

const BASE = PUSH_URL.replace(/\/$/, '') + '/ai/';
let cache = null; // { at, on, max, used }

function post(path, meta, img = '', ms = 15000) {
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const tm = ctl ? setTimeout(() => ctl.abort(), ms) : 0;
  // text/plain이라 사전 요청(preflight) 없이 바로 감
  return fetch(BASE + path, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ family: db.getFamily(), ...meta }) + (img ? '\n' + img : ''), signal: ctl ? ctl.signal : undefined })
    .then((r) => r.json())
    .finally(() => clearTimeout(tm));
}

// 사진 읽기를 쓸 수 있는지 (10분 기억)
export async function aiStatus(force = false) {
  if (!force && cache && Date.now() - cache.at < 600000) return cache;
  try { const r = await post('status', {}, '', 6000); cache = { at: Date.now(), on: !!r.on, max: r.max || 0, used: r.used || 0 }; }
  catch (_) { cache = { at: Date.now() - 540000, on: false, max: 0, used: 0, net: true }; } // 인터넷 문제면 1분 뒤 다시 확인
  return cache;
}

// 사진 줄이기: 긴 변 1600px JPEG → base64 (워커·모델로 보내기 좋게)
export function shrink(file, max = 1600, q = 0.82) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', q).split(',')[1] || '');
    };
    img.onerror = (e) => { URL.revokeObjectURL(url); reject(e); };
    img.src = url;
  });
}

const KD = { mixed: 'mixed', frac: 'frac', coord: 'coord', sign: 'sign', num: 'num' };
// 채점 화면의 문제 목록 → 모델에 보낼 설명 (정답 없이 번호·칸 모양만)
export function metaOf(items) {
  return items.map((it) => {
    const cells = [];
    it.parts.forEach((p, i) => {
      if (p.hold || !p.cells) return;
      p.cells.forEach((m, c) => cells.push({ i, c, d: [it.parts.length > 1 ? p.lab : '', m.lab ? m.lab + (m.sep || '').trim() : ''].filter(Boolean).join(' '), k: KD[m.kind] || 'text' }));
    });
    return { key: it.key, label: `${it.block.label} ${it.no}번${it.sub ? ' ' + it.sub : ''}`, cells, map: cells.map(({ i, c, k }) => ({ i, c, k })) };
  }).filter((x) => x.cells.length);
}

// 모델이 읽은 값을 칸 모양에 맞추기
export function fitCell(kind, v) {
  let s = String(v ?? '').trim().replace(/\s+/g, ' ');
  if (!s) return '';
  if (kind === 'mixed') { const m = /^(\d+)\s*(?:와|과|\s)\s*(\d+)\s*\/\s*(\d+)$/.exec(s); return m ? `${m[1]} ${m[2]}/${m[3]}` : ''; }
  if (kind === 'frac') { const m = /^(-?\d+)\s*\/\s*(\d+)$/.exec(s); return m ? `${m[1]}/${m[2]}` : ''; }
  if (kind === 'coord') { const m = /^\(?\s*([^,()]+?)\s*,\s*([^,()]+?)\s*\)?$/.exec(s); return m ? `(${m[1]},${m[2]})` : ''; }
  if (kind === 'sign') return /^[<>=]$/.test(s) ? s : '';
  return s;
}

// 사진 한 장 읽기 → { ok, read: {key: [[칸…]…]}, miss: [key…] } · 실패하면 { error }
export async function readPhoto(file, items, info = {}) {
  const meta = metaOf(items);
  if (!meta.length) return { error: 'none' };
  let img;
  try { img = await shrink(file); } catch (_) { return { error: 'img' }; }
  let r;
  try { r = await post('read', { book: info.book || '', pages: info.pages || '', items: meta.map(({ key, label, cells }) => ({ key, label, cells: cells.map(({ d, k }) => ({ d, k })) })) }, img, 90000); }
  catch (e) { return { error: e && e.name === 'AbortError' ? 'slow' : 'net' }; }
  if (cache) cache.used = (cache.used || 0) + 1;
  if (!r || !r.ok) return { error: (r && r.error) || 'fail' };
  const byKey = Object.fromEntries((r.items || []).map((x) => [x.key, x]));
  const read = {}, miss = [];
  for (const m of meta) {
    const x = byKey[m.key];
    const vals = m.map.map((cm, n) => fitCell(cm.k, x && x.cells ? x.cells[n] : ''));
    // 확실하다고 한 것 중 모든 칸이 칸 모양에 맞을 때만 넣음. 아니면 직접 적기
    // 뭔가 썼는데 확실하지 않으면 '못 읽음' (아예 안 쓴 문제는 표시 안 함)
    if (!x || !x.sure || vals.some((v) => !v)) { if (x && (x.cells || []).some((v) => String(v || '').trim())) miss.push(m.key); continue; }
    const parts = [];
    m.map.forEach((cm, n) => { parts[cm.i] = parts[cm.i] || []; parts[cm.i][cm.c] = vals[n]; });
    read[m.key] = parts;
  }
  return { ok: true, read, miss, model: r.model };
}

export const AI_ERR = {
  off: '사진 읽기가 아직 준비 안 됐어요. 직접 적어서 채점해요',
  key: '사진 읽기 설정에 문제가 있어요. 직접 적어서 채점해요 (아빠에게 알려 주세요)',
  limit: '오늘 사진 읽기를 다 썼어요. 직접 적어서 채점해요',
  busy: '사진 읽기가 지금 바빠요. 잠시 뒤 다시 찍거나 직접 적어요',
  net: '인터넷이 안 돼서 사진을 못 읽었어요. 직접 적어서 채점해요',
  slow: '사진 읽기가 너무 오래 걸려요. 직접 적어서 채점해요',
  img: '사진을 열지 못했어요. 다시 찍어 주세요',
  none: '사진으로 읽을 문제가 없어요',
  big: '사진이 너무 커요. 다시 찍어 주세요'
};
export const aiErrText = (e) => AI_ERR[e] || '사진을 못 읽었어요. 직접 적어서 채점해요';
