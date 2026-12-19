// 사진으로 답 읽기 + 2단계 AI 재검증 (Gemini, Cloudflare 워커를 거쳐 호출 · 키는 워커에만 있음)
// - 1단계(/ai/read): 아이가 찍은 쪽 사진에서 '아이가 쓴 답'만 읽어서 칸에 넣어 줌 (확실: 노란 칸, 애매: 후보값 표시)
// - 2단계(/ai/verify): 채점 시 사진으로 읽은 문제 중 틀리게 나온 항목만 워커에서 상위 모델로 필기 재확인 (삐져나온 숫자·루트·제곱·괄호 보정)
// - 사진 읽기가 안 되면 직접 적어서 채점 (Plan B)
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
  catch (_) { cache = { at: Date.now() - 540000, on: false, max: 0, used: 0, net: true }; }
  return cache;
}

// 사진 줄이기 + 연필 대비 보정: 긴 변 2200px JPEG → base64 (흐린 연필·작은 지수·루트·괄호까지 선명하게)
export function shrink(file, max = 2200, q = 0.86) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      const ctx = c.getContext('2d');
      try { ctx.filter = 'contrast(1.28) brightness(1.02)'; } catch (_) {}
      ctx.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', q).split(',')[1] || '');
    };
    img.onerror = (e) => { URL.revokeObjectURL(url); reject(e); };
    img.src = url;
  });
}

// LaTeX 인자 하나 읽기: {묶음} · \명령 · 글자 하나 (MathLive는 \frac14, \sqrt2처럼 중괄호를 빼고 내보냄)
function texArg(s, i) {
  while (s[i] === ' ') i++;
  if (s[i] === '{') { let d = 0, j = i; for (; j < s.length; j++) { if (s[j] === '{') d++; else if (s[j] === '}' && --d === 0) break; } return [s.slice(i + 1, j), j + 1]; }
  if (s[i] === '\\') { const m = /^\\[a-zA-Z]+/.exec(s.slice(i)); const t = m ? m[0] : s.slice(i, i + 2); return [t, i + t.length]; }
  return [s[i] || '', i + 1];
}
// \frac·\sqrt 인자를 모두 중괄호로 감싸기 (\frac14 → \frac{1}{4}, \sqrt x → \sqrt{x})
export function texBrace(s) {
  let out = '', i = 0;
  while (i < s.length) {
    const m = /^\\(dfrac|tfrac|frac|sqrt)(?![a-zA-Z])/.exec(s.slice(i));
    if (!m) { out += s[i]; i++; continue; }
    i += m[0].length;
    let opt = '';
    if (m[1] === 'sqrt') { while (s[i] === ' ') i++; if (s[i] === '[') { const j = s.indexOf(']', i); if (j > i) { opt = s.slice(i, j + 1); i = j + 1; } } }
    const args = [];
    for (let k = 0; k < (m[1] === 'sqrt' ? 1 : 2); k++) { const [a, j] = texArg(s, i); args.push(texBrace(a)); i = j; }
    out += '\\' + (m[1] === 'sqrt' ? 'sqrt' : 'frac') + opt + args.map((a) => `{${a}}`).join('');
  }
  return out;
}
// 분자·분모가 식(맨 앞 부호 말고 +, -가 있음)이면 괄호: \frac{x+1}{2} → (x+1)/2 (괄호가 없으면 x+(1/2)로 읽힘)
function fracSide(t) {
  t = String(t || '').trim();
  let d = 0, sum = false;
  for (let i = 0; i < t.length; i++) { const ch = t[i]; if (ch === '(') d++; else if (ch === ')') d--; else if (d === 0 && i > 0 && /[+\-±]/.test(ch) && !/[(^]/.test(t[i - 1])) sum = true; }
  if (/\s/.test(t) && !/^\(.*\)$/.test(t)) sum = true;
  return sum ? `(${t})` : t;
}
// LaTeX·손글씨 수식 표기를 앱 채점 형식(answer.js)으로 정리
export function normMath(v) {
  let s = String(v ?? '').trim();
  if (!s) return '';
  s = s.replace(/^\$+|\$+$/g, '')
    .replace(/\\m?(?:left|right)\b\s*/g, '')
    .replace(/\\(?:text|textrm|mathrm|operatorname|mbox)\s*\{([^{}]*)\}/g, '$1')
    .replace(/\{,\}/g, ',')
    .replace(/\\(?:quad|qquad)\b/g, ' ')
    .replace(/\\[,;!: ]/g, ' ')
    .replace(/[−–—]/g, '-')
    .replace(/（/g, '(').replace(/）/g, ')')
    .replace(/，/g, ',');
  s = texBrace(s);
  // 안쪽부터 바뀔 게 없을 때까지: 제곱근 → 거듭제곱 → 대분수 → 분수 (\frac{x^{2}}{3}, \frac{\sqrt{2}}{3}처럼 겹친 것도)
  for (let k = 0; k < 10; k++) {
    const before = s;
    s = s.replace(/\\sqrt\s*\{([^{}]*)\}/g, (_, g) => (/^[0-9a-zA-Zπ.]+$/.test(g.trim()) ? `√${g.trim()}` : `√(${g.trim()})`));
    s = s.replace(/\^\s*\{\s*([^{}]*?)\s*\}/g, (_, g) => (g === '2' ? '²' : g === '3' ? '³' : /^\\circ$/.test(g) ? '°' : /^-?[0-9a-zA-Z]+$/.test(g) ? '^' + g : `^(${g})`));
    // 대분수: 숫자 + \frac{숫자}{숫자} (2\frac{1}{4} → 2 1/4). 문자가 섞이면(2\frac{x}{3}, x\frac{1}{2}) 대분수로 안 봄
    s = s.replace(/(^|[^0-9a-zA-Z.^}])(\d+)\s*\\frac\s*\{\s*(\d+)\s*\}\s*\{\s*(\d+)\s*\}/g, '$1$2 $3/$4');
    s = s.replace(/(\d?)\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, (_, p, a, b) => `${p}${p && /^\s*\d+\s*$/.test(a) && /^\s*\d+\s*$/.test(b) ? ' ' : ''}${fracSide(a)}/${fracSide(b)}`);
    if (s === before) break;
  }
  s = s.replace(/sqrt\s*\(([^()]+)\)/gi, (_, g) => (/^[0-9a-zA-Z]+$/.test(g.trim()) ? `√${g.trim()}` : `√(${g.trim()})`));
  // 기호 정리
  s = s.replace(/\\pm(?![a-zA-Z])\s*/g, '±')
    .replace(/\\(?:leq?|leqslant)(?![a-zA-Z])\s*/g, '≤')
    .replace(/\\(?:geq?|geqslant)(?![a-zA-Z])\s*/g, '≥')
    .replace(/\\(?:neq?)(?![a-zA-Z])\s*/g, '≠')
    .replace(/\\lt(?![a-zA-Z])\s*/g, '<').replace(/\\gt(?![a-zA-Z])\s*/g, '>')
    .replace(/\\(?:times|cdot)(?![a-zA-Z])\s*/g, '×')
    .replace(/\\div(?![a-zA-Z])\s*/g, '÷')
    .replace(/\\pi(?![a-zA-Z])\s*/g, 'π')
    .replace(/\\angle(?![a-zA-Z])\s*/g, '∠')
    .replace(/\\degree(?![a-zA-Z])\s*/g, '°')
    .replace(/\\%/g, '%')
    .replace(/\\colon(?![a-zA-Z])\s*/g, ':')
    .replace(/\^\s*\\circ(?![a-zA-Z])\s*/g, '°')
    .replace(/\\circ(?![a-zA-Z])\s*/g, '°');
  // 거듭제곱: ^2 → ², ^3 → ³ (^{n}은 위에서)
  s = s.replace(/\^\s*2(?![0-9])/g, '²')
    .replace(/\^\s*3(?![0-9])/g, '³');
  // 남은 묶음 괄호 {x} 정리
  s = s.replace(/[{}]/g, '');
  return s.replace(/\s+/g, ' ').trim();
}

const KD = { mixed: 'mixed', frac: 'frac', coord: 'coord', sign: 'sign', num: 'num' };
const TRAILING_UNIT = /\s*(?:[ckm]?m\s*(?:\^\s*\(?[23]\)?|[²³])|cm|mm|km|m|kg|mg|g|mL|ml|L|ℓ|°C|℃|°|원|개|명|권|대|봉지|상자|자루|장|살|마리|도|배|쪽|번|회|일|주|년|점|층|가지|송이|병|컵|시간|분|초|조각|개씩)$/;
const stripOuterParen = (s) => (/^\([^()]+\)$/.test(s) ? s.slice(1, -1).trim() : s);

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
// keepUnit: 수식 칸(모양 힌트 끔)에서는 아이가 쓴 단위를 값 뒤에 그대로 붙여 둠 (2.21.0부터 단위까지 맞아야 정답)
export function fitCell(kind, v, keepUnit = false) {
  const r = fitCell0(kind, v);
  if (!keepUnit || !r || kind === 'coord' || kind === 'text') return r;
  const um = stripOuterParen(normMath(v)).match(TRAILING_UNIT);
  return um ? `${r.trim()} ${um[0].trim()}` : r;
}
function fitCell0(kind, v) {
  let s = normMath(v);
  if (!s) return '';
  if (kind !== 'coord' && kind !== 'text') s = stripOuterParen(s).replace(TRAILING_UNIT, '').trim();
  if (kind === 'mixed') {
    const m = /^(-?\d+)\s*(?:와|과|\s)\s*(\d+)\s*\/\s*(\d+)$/.exec(s);
    if (m) return `${m[1]} ${m[2]}/${m[3]}`;
    // 진분수·가분수로 쓴 답(31/32, 31/24)도 쓴 그대로: 자연수 칸은 비우고 분수 칸에 (모양을 바꾸지 않음)
    const f = /^(\d+)\s*\/\s*(\d+)$/.exec(s);
    return f ? ` ${f[1]}/${f[2]}` : '';
  }
  if (kind === 'frac') {
    if (/^-?\d+\s*(?:와|과|\s)\s*\d+\s*\/\s*\d+$/.test(s)) return ''; // 분수 칸에 대분수로 읽힘 → 붙여서 17/24로 만들지 않고 직접 적게 함
    const m = /^\(?\s*([^/()]+?)\s*\)?\s*\/\s*\(?\s*([^/()]+?)\s*\)?$/.exec(s);
    return m ? `${m[1].replace(/\s+/g, '')}/${m[2].replace(/\s+/g, '')}` : '';
  }
  if (kind === 'coord') { const m = /^\(?\s*([^,()]+?)\s*,\s*([^,()]+?)\s*\)?$/.exec(s); return m ? `(${m[1].trim()},${m[2].trim()})` : ''; }
  if (kind === 'sign') return /^[<>=≤≥]$/.test(s) ? s : '';
  if (kind === 'num') return s.replace(/^-\s+/, '-');
  return s;
}

function packParts(map, vals) {
  const parts = [];
  map.forEach((cm, n) => { parts[cm.i] = parts[cm.i] || []; parts[cm.i][cm.c] = vals[n]; });
  return parts;
}

// 판독한 사진을 작게(긴 변 1400px) 줄여서 media/ai_r0~9에 보관 (DB 한 칸 크기 제한 때문에 원본 크기는 못 넣음)
function keepPhoto(b64, slot) {
  try {
    const im = new Image();
    im.onload = () => {
      try {
        const sc = Math.min(1, 1400 / Math.max(im.naturalWidth, im.naturalHeight));
        const c = document.createElement('canvas'); c.width = Math.round(im.naturalWidth * sc); c.height = Math.round(im.naturalHeight * sc);
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
        let u = c.toDataURL('image/jpeg', 0.72);
        if (u.length > 650000) u = c.toDataURL('image/jpeg', 0.5);
        if (u.length < 680000) Promise.resolve(db.putMedia('ai_r' + slot, u)).catch(() => {});
      } catch (_) {}
    };
    im.src = 'data:image/jpeg;base64,' + b64;
  } catch (_) {}
}

// 1단계: 사진 한 장 읽기 → { ok, read, guess, miss, model, img } · 실패하면 { error }
export async function readPhoto(file, items, info = {}) {
  const meta = metaOf(items);
  if (!meta.length) return { error: 'none' };
  let img;
  try { img = await shrink(file); } catch (_) { return { error: 'img' }; }
  // 판독 사진 보관 (최근 10장, 돌려 씀): 잘못 읽었을 때 아빠·Aside가 같은 사진과 판독 기록(aiUsage/날짜/reads)으로 확인
  const slot = Math.floor(Date.now() / 1000) % 10;
  keepPhoto(img, slot);
  let r;
  try { r = await post('read', { book: info.book || '', pages: info.pages || '', items: meta.map(({ key, label, cells }) => ({ key, label, cells: cells.map(({ d }) => ({ d })) })), slot }, img, 90000); }
  catch (e) { return { error: e && e.name === 'AbortError' ? 'slow' : 'net' }; }
  if (cache) cache.used = (cache.used || 0) + 1;
  if (!r || !r.ok) return { error: (r && r.error) || 'fail' };
  const byKey = Object.fromEntries((r.items || []).map((x) => [x.key, x]));
  const read = {}, guess = {}, miss = [];
  for (const m of meta) {
    const x = byKey[m.key];
    const rawCells = (x && x.cells) || [];
    const vals = m.map.map((cm, n) => fitCell(cm.k, rawCells[n] || '', !!info.keepUnit));
    const hasRaw = rawCells.some((v) => String(v || '').trim());
    const hasAny = vals.some(Boolean);
    if (x && x.sure && vals.every(Boolean)) {
      read[m.key] = packParts(m.map, vals);
    } else if (hasAny) {
      guess[m.key] = packParts(m.map, vals);
    } else if (hasRaw) {
      miss.push(m.key);
    }
  }
  return { ok: true, read, guess, miss, model: r.model, img };
}

// 2단계: 블라인드 정밀 재판독 (정답을 전혀 보내지 않고 상위 모델이 사진 속 획만 객관적으로 재확인)
// → { ok, fixed: 확실히 다시 읽은 값, unsure: 글씨가 헷갈려 직접 확인이 필요한 키 목록 }
export async function verifyPhoto(img, items, info = {}) {
  if (!img || !items || !items.length) return { ok: false };
  const meta = metaOf(items);
  if (!meta.length) return { ok: false };
  const payload = meta.map((m) => {
    const it = items.find((x) => x.key === m.key);
    return {
      key: m.key,
      label: m.label,
      kidRead: it.kidRead || '',
      cells: m.cells.map(({ d }) => ({ d }))
    };
  });
  let r;
  try { r = await post('verify', { book: info.book || '', pages: info.pages || '', items: payload }, img, 65000); }
  catch (_) { return { ok: false }; }
  if (!r || !r.ok) return { ok: false };
  const fixed = {}, unsure = [];
  const byKey = Object.fromEntries((r.items || []).map((x) => [x.key, x]));
  for (const m of meta) {
    const x = byKey[m.key];
    if (!x) continue;
    const vals = m.map.map((cm, n) => fitCell(cm.k, (x.cells || [])[n] || '', !!info.keepUnit));
    if (!x.sure || !vals.every(Boolean)) {
      unsure.push(m.key);
      continue;
    }
    fixed[m.key] = packParts(m.map, vals);
  }
  return { ok: true, fixed, unsure, model: r.model };
}

// 오답노트: 풀기 전 쪽 사진에서 틀린 문제 번호 위치 찾기 → { ok, items:[{no, found, box:[위,왼,아래,오른 0~1000], cut}] } · 실패하면 { error }
export async function locatePhoto(img, nos, info = {}) {
  const b64 = String(img || '').replace(/^data:image\/\w+;base64,/, '');
  if (b64.length < 1000 || !nos || !nos.length) return { error: 'none' };
  let r;
  try { r = await post('locate', { book: info.book || '', pages: info.pages || '', nos: nos.map(String) }, b64, 60000); }
  catch (e) { return { error: e && e.name === 'AbortError' ? 'slow' : 'net' }; }
  if (cache) cache.used = (cache.used || 0) + 1;
  if (!r || !r.ok) return { error: (r && r.error) || 'fail' };
  return { ok: true, items: r.items || [], model: r.model };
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
