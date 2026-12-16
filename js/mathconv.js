// 수식 칸(MathLive) ↔ 채점 글자 바꾸기
// - 채점(answer.js)은 예전처럼 글자("1 1/4", "3/4", "3√2", "x²")로 함 → 판정 규칙은 그대로
// - latexToPlain: 수식 칸 값(LaTeX) → 채점 글자. 아직 안 채운 네모(\placeholder)는 □로 남겨서 '빈 칸'으로 걸러냄
// - plainToLatex: 저장된 글자 답·사진·손글씨로 읽은 글자 → 수식 칸에 보여 줄 LaTeX
import { normMath } from './airead.js';

export const HOLE = '□';

// 비어 있는 네모 칸이 남았는지
export const hasHole = (s) => String(s || '').includes(HOLE) || /\\placeholder/.test(String(s || ''));

export function latexToPlain(lx) {
  let s = String(lx ?? '');
  if (!s.trim()) return '';
  // 네모 칸: 비어 있으면 □, 안에 쓴 값이 있으면 그 값
  s = s.replace(/\\placeholder\s*(?:\[[^\]]*\])?\s*\{\s*\}/g, HOLE).replace(/\\placeholder\s*(?:\[[^\]]*\])?\s*\{([^{}]*)\}/g, '$1');
  // 수식 칸 안 한글 (\text{가})
  s = s.replace(/\\(?:text|textrm|mathrm)\s*\{([^{}]*)\}/g, '$1');
  // \frac{}{} 처럼 아예 빈 묶음도 빈 칸
  s = s.replace(/\\frac\s*\{\s*\}/g, '\\frac{' + HOLE + '}').replace(/(\\frac\s*\{[^{}]*\})\s*\{\s*\}/g, '$1{' + HOLE + '}').replace(/\\sqrt\s*\{\s*\}/g, '\\sqrt{' + HOLE + '}');
  return normMath(s);
}

// ---------- 글자 → LaTeX ----------
const SYM = { '≤': '\\le ', '≥': '\\ge ', '≠': '\\ne ', '×': '\\times ', '÷': '\\div ', 'π': '\\pi ', '∠': '\\angle ', '±': '\\pm ', '°': '^{\\circ}', '%': '\\%', '∥': '\\parallel ', '⊥': '\\perp ', '…': '\\ldots ' };
const isKo = (ch) => /[가-힣ㄱ-ㅎㅏ-ㅣ㉠-㉩①-⑩]/.test(ch);

// 괄호 짝 찾기
function closeOf(s, i) { let d = 0; for (let j = i; j < s.length; j++) { if (s[j] === '(') d++; else if (s[j] === ')' && --d === 0) return j; } return -1; }

// 분수 한쪽(분자·분모) 끝 찾기: (묶음) · √묶음 · 숫자·문자 덩어리(지수 포함)
function operandEnd(s, i) {
  let j = i;
  if (s[j] === '-') j++;
  if (s[j] === '√') j++;
  if (s[j] === '(') { const k = closeOf(s, j); if (k < 0) return -1; j = k + 1; }
  else { const m = /^(?:\d+(?:\.\d+)?|[a-zA-Zπ]+)/.exec(s.slice(j)); if (!m) return -1; j += m[0].length; }
  while (j < s.length && /[²³]/.test(s[j])) j++;
  if (s[j] === '^') { if (s[j + 1] === '(') { const k = closeOf(s, j + 1); if (k > 0) j = k + 1; } else { const m = /^[0-9a-zA-Z]+/.exec(s.slice(j + 1)); if (m) j += 1 + m[0].length; } }
  return j;
}
function operandStart(s, end) {
  // end: '/' 바로 앞 위치(포함 안 함)
  let j = end - 1;
  while (j >= 0 && /[²³]/.test(s[j])) j--;
  if (j >= 0 && s[j] === ')') { let d = 0; for (; j >= 0; j--) { if (s[j] === ')') d++; else if (s[j] === '(' && --d === 0) break; } if (j < 0) return -1; }
  else { while (j > 0 && /[0-9a-zA-Zπ.]/.test(s[j - 1])) j--; if (!/[0-9a-zA-Zπ.]/.test(s[j] || '')) return -1; }
  if (j > 0 && s[j - 1] === '√') { j--; while (j > 0 && /[0-9a-zA-Zπ.]/.test(s[j - 1])) j--; }
  return j;
}
const unparen = (t) => { t = t.trim(); if (t[0] === '(' && closeOf(t, 0) === t.length - 1) return t.slice(1, -1); return t; };

function conv(s) {
  // 분수 a/b → \frac{a}{b} (가장 바깥 / 부터 하나씩)
  for (let guard = 0; guard < 20; guard++) {
    let d = 0, at = -1;
    for (let i = 0; i < s.length; i++) { if (s[i] === '(') d++; else if (s[i] === ')') d--; else if (s[i] === '/' && d === 0) { at = i; break; } }
    if (at < 0) break;
    const a0 = operandStart(s, at), b1 = operandEnd(s, at + 1);
    if (a0 < 0 || b1 < 0) { s = s.slice(0, at) + '\u0001' + s.slice(at + 1); continue; } // 못 바꾸면 그대로 둠
    const num = s.slice(a0, at), den = s.slice(at + 1, b1);
    s = s.slice(0, a0) + '\u0002' + JSON.stringify([unparen(num), unparen(den)]) + '\u0003' + s.slice(b1);
  }
  s = s.replace(/\u0001/g, '/');
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\u0002') { const j = s.indexOf('\u0003', i); const [a, b] = JSON.parse(s.slice(i + 1, j)); out += `\\frac{${conv(a)}}{${conv(b)}}`; i = j; continue; }
    if (ch === '√') {
      if (s[i + 1] === '(') { const k = closeOf(s, i + 1); if (k > 0) { out += `\\sqrt{${conv(s.slice(i + 2, k))}}`; i = k; continue; } }
      const m = /^[0-9a-zA-Zπ.]+/.exec(s.slice(i + 1));
      if (m) { out += `\\sqrt{${conv(m[0])}}`; i += m[0].length; continue; }
      out += '\\sqrt{}'; continue;
    }
    if (ch === '²' || ch === '³') { out += `^{${ch === '²' ? 2 : 3}}`; continue; }
    if (ch === '^') {
      if (s[i + 1] === '(') { const k = closeOf(s, i + 1); if (k > 0) { out += `^{${conv(s.slice(i + 2, k))}}`; i = k; continue; } }
      const m = /^-?(?:\d+|[a-zA-Z])/.exec(s.slice(i + 1));
      if (m) { out += `^{${m[0]}}`; i += m[0].length; continue; }
      out += '^'; continue;
    }
    if (isKo(ch)) { let j = i; while (j < s.length && (isKo(s[j]) || (s[j] === ' ' && isKo(s[j + 1] || '')))) j++; out += `\\text{${s.slice(i, j)}}`; i = j - 1; continue; }
    if (SYM[ch]) { out += SYM[ch]; continue; }
    if (ch === '{' || ch === '}') { out += '\\' + ch; continue; }
    if (ch === '\\') continue;
    out += ch;
  }
  return out;
}

export function plainToLatex(v) {
  let s = String(v ?? '').trim();
  if (!s) return '';
  s = s.replace(/[−–—]/g, '-').replace(/（/g, '(').replace(/）/g, ')').replace(/，/g, ',').replace(/루트\s*/g, '√');
  // 대분수: 2와 1/4, 2 1/4 → 2\frac{1}{4} (숫자만)
  s = s.replace(/(^|[^0-9a-zA-Z.])(\d+)\s*(?:와|과|\s)\s*(\d+)\s*\/\s*(\d+)(?![0-9])/g, (_, p, w, n, d) => `${p}${w}\u0002${JSON.stringify([n, d])}\u0003`);
  // 띄운 빗금은 분수 그대로 (3 / 4)
  s = s.replace(/(\S)\s*\/\s*(\S)/g, '$1/$2');
  const out = conv(s);
  return out.replace(/\s+/g, ' ').trim();
}
