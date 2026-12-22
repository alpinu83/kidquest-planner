// 답 입력 채점 규칙 (아이가 적은 답 ↔ 답지에서 옮긴 정답)
// - 정답은 아이에게 보여주지 않음
// - 모양만 다르고 값이 같은 답(9/4 ↔ 2와 1/4, 0.5 ↔ 1/2)은 '부모 확인'
// - 풀이 참조·예시 답·그림·표시·서술형은 입력 없이 '부모 확인'

const CIRC = '①②③④⑤⑥⑦⑧⑨⑩';
const KCIRC = '㉠㉡㉢㉣㉤㉥㉦㉧㉨㉩';
const JAMO = 'ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊ';
// 한글로 쓴 단위(제곱센티미터 등)도 단위로 봄. 긴 것부터 (제곱센티미터가 센티미터·미터보다 먼저)
const UNITS = '세제곱센티미터|세제곱미터|제곱킬로미터|제곱센티미터|제곱밀리미터|제곱미터|킬로미터|센티미터|밀리미터|미터|킬로그램|밀리그램|그램|밀리리터|리터|퍼센트|㎠|㎤|㎡|㎥|㎝|㎜|㎞|㎏|㎎|㎖|ℓ|cm\\^2|cm\\^3|m\\^2|m\\^3|cm²|cm2|cm³|cm3|m²|m2|m³|m3|mm|cm|km|m|kg|mg|g|mL|ml|L|l|t|°C|℃|°|%|원|개|명|권|대|봉지|상자|판|자루|장|살|마리|도|배|쪽|번|회|일|주일|주|년|점|층|가지|송이|병|컵|켤레|그루|척|채|통|봉|묶음|줄|칸|조각|시간|분|초|개월|달|바퀴|걸음|팀|모둠|반|조|군데|곳|쌍|변|면|꼭짓점|개씩';


// 영어 단위·기호 바로 뒤에 한글이 붙거나 한글 바로 뒤에 숫자가 붙으면 띄어 읽음 (4.4kg초과7.4kg이하 ↔ 4.4kg 초과 7.4kg 이하). 수식 칸이 띄어쓰기를 지워서 붙어 들어옴
const koSpace = (s) => String(s).replace(/([A-Za-z²³°℃%)])(?=[가-힣])/g, '$1 ').replace(/([가-힣])(?=[\d(])/g, '$1 ');
// 답에서 앞머리 정리
const stripHead = (s) => String(s || '').trim()
  .replace(/^\((?:위|아래|왼쪽|오른쪽|앞|뒤)[^)]{0,6}부터\)\s*/, '')
  .replace(/^약\s*/, '')
  // 손글씨·수식 칸이 기호를 LaTeX 글자로 넘기는 경우 (ad/c\lebd/c → ad/c≤bd/c)
  // \left( \right)는 먼저 지움 (\le 바꾸기가 먼저면 "\left(" → "≤ft(", 12/22 메인PC)
  .replace(/\\(?:left|right)(?=[()|[\]])/g, '')
  .replace(/\\(?:leqslant|leq|le)/g, '≤').replace(/\\(?:geqslant|geq|ge)/g, '≥').replace(/\\(?:neq|ne)/g, '≠')
  .replace(/\\times/g, '×').replace(/\\div/g, '÷').replace(/\\pm/g, '±').replace(/\\pi/g, 'π').replace(/\\%/g, '%').replace(/\^\{\\circ\}/g, '°')
  // 'a>0일때:' ↔ 'a>0일 때' (붙여 쓰기·쌍점)
  .replace(/일\s*때\s*[:：]?\s*/g, '일 때 ').trim();

// 부모 확인으로 넘길 답 (이유를 돌려줌, 아니면 '')
export function holdWhy(ans) {
  const s = String(ans ?? '').trim();
  if (!s) return '정답 없음';
  if (/풀이\s*참조|생략|해설/.test(s)) return '풀이 참조';
  if (/^\(?\s*예\s*[):.]?\s/.test(s) || /\(예[:\s]/.test(s) || /^예\)/.test(s)) return '답이 여러 개';
  if (/그림|수직선|그래프|작도|전개도|겨냥도|색칠|선을|이어|그리/.test(s)) return '그림';
  const rest = s.replace(/에\s*○\s*표/g, '');
  if (/[○△□×]\s*표|[○△□]/.test(rest)) return '표시';
  if (rest !== s && /[가-힣]/.test(rest.replace(new RegExp(`(\\d)\\s*(${UNITS})`, 'g'), '$1'))) return '표시';
  if (/[\u0307\u0305]/.test(s)) return '순환소수';
  if (/또는|이유|때문/.test(s)) return '서술형';
  const ko = (rest.replace(new RegExp(`(\\d)\\s*(${UNITS})`, 'g'), '$1').match(/[가-힣]/g) || []).length;
  if (ko >= 14) return '서술형';
  return '';
}

// 여러 칸 답 나누기: "(1) 4.4 (2) 7.01", "① 300, <, 310 ② 600"
export function splitParts(ans) {
  const s = String(ans ?? '').trim();
  // [식] … [답] … : 식은 아빠 확인, 답만 입력
  if (/^\[(식|답)\]/.test(s)) {
    return s.split(/\[(식|답)\]\s*/).reduce((o, v, i, a) => { if (i % 2 === 1) o.push({ lab: v, v: String(a[i + 1] || '').trim() }); return o; }, []);
  }
  // 방법1: … / 방법2: …
  if (/^방법\s*1\s*:?\s/.test(s) && /방법\s*2\s*:?\s/.test(s)) {
    return s.split(/\s*\/?\s*방법\s*(\d)\s*:?\s*/).reduce((o, v, i, a) => { if (i % 2 === 1) o.push({ lab: `방법${v}`, v: String(a[i + 1] || '').trim().replace(/\s*\/\s*$/, '') }); return o; }, []);
  }
  // (위에서부터) (1) … (2) …
  const hh = /^(\((?:위|아래|왼쪽|오른쪽|앞|뒤)[^)]{0,6}부터\))\s*(?=\(1\))/.exec(s);
  if (hh && /\(2\)/.test(s)) return splitParts(s.slice(hh[0].length)).map((p) => ({ ...p, v: `${hh[1]} ${p.v}` }));
  if (/^\(1\)/.test(s) && /\(2\)/.test(s)) {
    return s.split(/\((\d{1,2})\)/).reduce((o, v, i, a) => { if (i % 2 === 1) o.push({ lab: `(${v})`, v: String(a[i + 1] || '').trim() }); return o; }, []);
  }
  if (/^[①-⑩]\s/.test(s) && /[②-⑩]\s/.test(s)) {
    const out = [];
    const re = /([①-⑩])\s+/g;
    let m, last = null;
    while ((m = re.exec(s))) {
      if (last) out[out.length - 1].v = s.slice(last, m.index).trim();
      out.push({ lab: m[1], v: '' });
      last = m.index + m[0].length;
    }
    if (out.length) out[out.length - 1].v = s.slice(last).trim();
    if (out.length >= 2 && out.every((p) => p.v)) return out;
  }
  return [{ lab: '', v: s }];
}

// 한 칸 답을 여러 작은 칸으로 나누기: "(위에서부터) 760, 800 / 810, 900" → 머리말 + [760, 800, 810, 900]
// 아이가 쉼표를 안 적어도 되게. 기호 고르기(①, ③ / ㄱ, ㄷ)는 몇 개인지 드러나지 않게 한 칸 그대로
// 괄호 안 쉼표((1,3), A(0, -4))와 천 단위 쉼표(12,000)는 나누지 않음. "x=2", "넓이: 18" 같은 이름표는 칸 앞에 따로 보여 줌
function splitTop(s) {
  const out = []; let cur = '', d = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if ('([{'.includes(ch)) d++;
    else if (')]}'.includes(ch)) d = Math.max(0, d - 1);
    if (d === 0 && ch === ',' && !(/\d$/.test(cur) && /^\d{3}(?!\d)/.test(s.slice(i + 1)))) { out.push(cur); cur = ''; continue; }
    if (d === 0 && ch === '/' && /\s$/.test(cur) && /^\s/.test(s.slice(i + 1))) { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
}
export function cellsOf(v) {
  const s0 = String(v ?? '').trim();
  const hm = /^\(((?:위|아래|왼쪽|오른쪽|앞|뒤)[^)]{0,6}부터)\)\s*/.exec(s0);
  const head = hm ? hm[1] : '';
  const s = hm ? s0.slice(hm[0].length) : s0;
  const raw = splitTop(s);
  if (raw.length < 2) {
    // 한 칸 답도 'x=2'처럼 문자 이름표가 있으면 이름표를 칸 앞에 (아이는 값만 적음)
    const m1 = /^(∠?[a-zA-Z]{1,2})\s*=\s*([^=<>≤≥≠]+)$/.exec(s);
    if (m1 && !/[a-zA-Z]/.test(m1[2].replace(/π|cm|mm|km|kg|mL|m|g|L/g, ''))) return { head, cells: [{ lab: m1[1], sep: '=', v: m1[2].trim() }] };
    return null;
  }
  if (raw.every((x) => /^([①-⑩]|[㉠-㉩]|[ㄱ-ㅎ]|[가-하])$/.test(x))) return null;
  const cells = raw.map((x) => {
    let m = /^(∠?[a-zA-Z]{1,4}|호\s?[A-Z]{2}|[㉠-㉩])\s*=\s*([^=]+)$/.exec(x);
    if (m) return { lab: m[1], sep: '=', v: m[2].trim() };
    m = /^([가-힣㉠-㉩㉮-㉻ㄱ-ㅎA-Za-z0-9][^:]{0,11}?)\s*:\s*(.+)$/.exec(x);
    if (m) return { lab: m[1].trim(), sep: ': ', v: m[2].trim() };
    m = /^(넓이|둘레|부피|겉넓이|밑넓이|옆넓이|길이|높이|\([가-하]\))\s+(.+)$/.exec(x);
    if (m) return { lab: m[1], sep: ' ', v: m[2].trim() };
    return { lab: '', sep: '', v: x };
  });
  return { head, cells };
}
// 작은 칸 입력을 정답과 같은 모양으로 이어 붙이기 (이름표 포함)
export function joinCells(v, arr) {
  const c = cellsOf(v);
  return (arr || []).map((y, i) => { const t = String(y || '').trim(); if (!t) return ''; const cl = c && c.cells[i]; if (!cl || !cl.lab) return t; const pre = (cl.lab + cl.sep).replace(/\s/g, ''); return t.replace(/\s/g, '').toLowerCase().startsWith(pre.toLowerCase()) ? t : cl.lab + cl.sep + t; }).filter(Boolean).join(', ');
}
// 칸 모양: 대분수(□ □/□) · 분수(□/□) · 부등호 버튼 · 좌표 ( □ , □ ) · 글자칸
// 값은 안 보여주고 모양만 책처럼 보여 줘서 띄어쓰기·빗금 실수를 막음
const bare = (v) => stripHead(v).replace(new RegExp('(\\d|π|\\))\\s*(?:' + UNITS + ')$'), '$1').trim();
export function cellKind(v) {
  const s = bare(v);
  if (/^\d+\s*(?:와|과|\s)\s*\d+\s*\/\s*\d+$/.test(s)) return 'mixed';
  if (/^\d+\s*\/\s*\d+$/.test(s)) return 'frac';
  if (/^[<>=]$/.test(s)) return 'sign';
  if (/^-?\d+(\.\d+)?$/.test(s)) return 'num';
  if (/^\(\s*-?[\w./]+\s*,\s*-?[\w./]+\s*\)$/.test(s)) return 'coord';
  return 'text';
}
export function shapeHint(v) {
  const s = bare(v);
  if (/^-?\d+\s*\/\s*\d+$/.test(s)) return '분수';
  if (/^\d+\s*(?:와|과|\s)\s*\d+\s*\/\s*\d+$/.test(s)) return '대분수';
  if (/^-?\d*\.\d+$/.test(s)) return '소수';
  if (/^[≤≥<>=]$/.test(s)) return '부등호';
  if (/^[㉠-㉩]$/.test(s)) return '기호 (ㄱ, ㄴ…)';
  if (/[a-zA-Zπ√^²³]/.test(s)) return '식 (기호 버튼)';
  return '';
}
// 영어 문자(x, y, a, ∠A…)가 든 답이면 손글씨판이 문자도 받음
export const alCell = (v) => /[a-zA-Z]/.test(bare(v).replace(new RegExp('(\\d|π|\\))\\s*(?:' + UNITS + ')(?![a-zA-Z])', 'g'), '$1'));
// 한글 답이면 손글씨판을 한글로
export const koCell = (v) => /[가-힣]/.test(bare(v)) && !/^[\d\s.,/와과]+$/.test(bare(v));
// 칸 입력을 정답 비교용 글자로: 대분수 "w n/d", 분수 "n/d", 좌표 "(x,y)" (입력칸은 숫자만)
export function composeCell(kind, subs) {
  const t = (subs || []).map((x) => String(x || '').trim());
  if (kind === 'mixed') return t.some(Boolean) ? `${t[0]} ${t[1]}/${t[2]}` : '';
  if (kind === 'frac') return t.some(Boolean) ? `${t[0]}/${t[1]}` : '';
  if (kind === 'coord') return t.some(Boolean) ? `(${t[0]},${t[1]})` : '';
  return t[0] || '';
}
export function splitCell(kind, v) {
  const s = String(v || '');
  if (kind === 'mixed') { const m = /^(\S*) (\S*)\/(\S*)$/.exec(s); return m ? [m[1], m[2], m[3]] : [s, '', '']; }
  if (kind === 'frac') { const m = /^(\S*)\/(\S*)$/.exec(s); return m ? [m[1], m[2]] : [s, '']; }
  if (kind === 'coord') { const m = /^\((.*),(.*)\)$/.exec(s); return m ? [m[1], m[2]] : [s, '']; }
  return [s];
}
// 칸 상태: '' 비었음 · 'part' 덜 채움 · 'full'
export function cellFill(kind, v) {
  const sub = splitCell(kind, v).map((x) => String(x || '').trim());
  const n = sub.filter(Boolean).length;
  // 대분수 칸에서 자연수 칸을 비우고 분수만 적음(진분수·가분수) → 다 채운 것으로 봄 (0을 안 적어도 됨)
  if (kind === 'mixed' && !sub[0] && sub[1] && sub[2]) return 'full';
  return !n ? '' : n < sub.length ? 'part' : 'full';
}

// 비교용으로 모양 맞추기
export function canon(x, spaceMixed = true) {
  let s = koSpace(stripHead(x));
  s = s.replace(/에\s*○\s*표/g, '');
  s = s.replace(/[①-⑩]/g, (c) => String(CIRC.indexOf(c) + 1));
  s = s.replace(/[㉠-㉩]/g, (c) => JAMO[KCIRC.indexOf(c)]);
  const SUPS = '⁰¹²³⁴⁵⁶⁷⁸⁹ⁿ⁺⁻', PLAIN = '0123456789n+-';
  s = s.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹ⁿ⁺⁻]+/g, (m) => { const t = [...m].map((c) => PLAIN[SUPS.indexOf(c)]).join(''); return '^' + (/^(\d+|[a-z])$/.test(t) ? t : `(${t})`); }).replace(/\^\s*\(?(\d+)\)?/g, '^$1');
  s = s.replace(/!=|=\/=/g, '≠').replace(/\.{3}|⋯/g, '…').replace(/[｜∣]/g, '|');
  s = s.replace(/<=|=</g, '≤').replace(/>=|=>/g, '≥').replace(/[−–—]/g, '-').replace(/루트\s*/g, '√').replace(/\bpi\b|파이/gi, 'π').replace(/[*·](?=[a-zA-Z(])/g, '');
  s = s.replace(/[（]/g, '(').replace(/[）]/g, ')').replace(/[，、]/g, ',').replace(/[＜]/g, '<').replace(/[＞]/g, '>').replace(/[＝]/g, '=');
  s = s.replace(/(\d)\s*(?:와|과)\s*(\d+)\s*\/\s*(\d+)/g, '$1+$2/$3'); // 대분수 2와 1/4
  if (spaceMixed) s = s.replace(/(\d)\s+(\d+)\s*\/\s*(\d+)/g, '$1+$2/$3'); // 2 1/4
  s = s.replace(/(\d+)\s*분의\s*(\d+)/g, '$2/$1'); // 4분의 3
  // 손글씨 인식이 단위를 Cm2 · cm 2 · cm₂처럼 바꿔도 끝의 길이·넓이·부피 단위는 빼고 비교
  s = s.replace(/([\dπ)])\s*[ckm]?m\s*\^?\s*[23²³₂₃]?\s*$/i, '$1');
  s = s.replace(new RegExp(`([\\dπ)])\\s*(?:${UNITS})(?![가-힣A-Za-z])`, 'g'), '$1');
  s = s.replace(/(\d),(\d{3})(?!\d)/g, '$1$2'); // 12,000
  s = s.toLowerCase();
  s = s.replace(/\s+\/\s*|\s*\/\s+/g, ',').replace(/\s*([,·;])\s*/g, ',').replace(/\s+/g, ',').replace(/,+/g, ',').replace(/^,|,$/g, '').replace(/[.。]$/, '');
  return s;
}

function numVal(t) {
  const neg = /^-/.test(t) ? -1 : 1;
  t = t.replace(/^-/, '');
  // .5처럼 앞의 0을 뺀 소수도 값으로 읽음 → 0.5와 같으면 아빠 확인(chk), 맞음으로는 안 감 (하루알과 같은 규칙)
  const m = /^(\d*\.\d+|\d+(?:\.\d+)?)(?:\+(\d+)\/(\d+))?$/.exec(t);
  if (m) return neg * (m[2] ? Number(m[1]) + Number(m[2]) / Number(m[3]) : Number(m[1]));
  const pw = /^(\d+)\^(\d+)$/.exec(t);
  if (pw && Number(pw[2]) <= 12) return neg * Math.pow(Number(pw[1]), Number(pw[2]));
  const f = /^(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)$/.exec(t);
  if (f && Number(f[2])) return neg * (Number(f[1]) / Number(f[2]));
  return null;
}
const sameNums = (a, b) => a.length === b.length && a.every((v, i) => v !== null && b[i] !== null && Math.abs(v - b[i]) < 1e-9);

// 한 칸 비교: 'ok' | 'chk'(값은 같고 모양이 다름 → 부모 확인) | 'bad' | ''(빈칸)
// 문자식 항 순서만 다르면 맞음 (3x²-13x+8 ↔ 8-13x+3x²)
// 한 항 안 문자 순서도 상관없음 (-9x^6y^7 ↔ -9y^7x^6)
function normTerm(t) {
  const m = /^([+-])(\d*(?:\.\d+)?(?:\/\d+)?)((?:[a-zπ](?:\^\d+)?)+)$/.exec(t);
  if (!m) return t;
  return m[1] + m[2] + m[3].match(/[a-zπ](?:\^\d+)?/g).sort().join('');
}
// 식 · 등식 · 부등식: 변마다 항 순서 무관하게 맞춤 (3x+6≤11 ↔ 6+3x≤11)
function exprKey(s) {
  if (!/[a-zπ]/.test(s) || /,/.test(s)) return null;
  const sides = s.split(/(≤|≥|<|>|=|≠)/);
  return sides.map((x, i) => (i % 2 ? x : (terms1(x) || x))).join('');
}
// 좌우를 바꿔 쓴 등식·부등식 (x≥-2 ↔ -2≤x): 아빠 확인
const FLIP = { '≤': '≥', '≥': '≤', '<': '>', '>': '<', '=': '=', '≠': '≠' };
function flipKey(s) {
  const k = exprKey(s); if (!k) return null;
  const sides = k.split(/(≤|≥|<|>|=|≠)/);
  if (sides.length < 3) return null;
  return sides.reverse().map((x, i) => (i % 2 ? FLIP[x] : x)).join('');
}
// 문자열 전체를 감싼 괄호 한 겹 벗기기 ((a)+(b)처럼 따로 닫히는 괄호는 그대로)
function unwrap(s) {
  const m = /^\((.*)\)$/.exec(s); if (!m) return s;
  let d = 0; for (const ch of m[1]) { if (ch === '(') d++; if (ch === ')' && --d < 0) return s; }
  return d === 0 ? m[1] : s;
}
function terms(s) { return /[,=<>≤≥≠]/.test(s) ? null : terms1(s); }
function terms1(s) {
  if (!/[a-zπ]/.test(s) || /[,=<>≤≥≠]/.test(s)) return null;
  let d = 0, cur = '', out = [];
  for (const ch of s) { if (ch === '(') d++; if (ch === ')') d--; if (d === 0 && (ch === '+' || ch === '-') && cur) { out.push(cur); cur = ''; } cur += ch; }
  out.push(cur);
  return out.map((t) => normTerm(/^[+-]/.test(t) ? t : '+' + t)).sort().join('');
}
// π 앞 분수 계수는 모양만 다른 같은 값: (27/2)π ↔ 27/2π ↔ 27π/2 (책 답지는 분수 아래위로 쓰고 π를 옆에 씀)
const piFrac = (s) => s.replace(/\((\d+)\/(\d+)\)π/g, '$1/$2π').replace(/(\d+)π\/(\d+)(?![\d/])/g, '$1/$2π');
function judgeCanon(a, b, order = '') {
  a = piFrac(a); b = piFrac(b);
  if (a === b) return 'ok';
  { const ta = terms(a), tb = terms(b); if (ta && tb && ta === tb) return 'ok'; }
  // 단위 때문에 씌운 바깥 괄호는 빼고 비교: (58π+88) cm² ↔ (88+58π) ↔ 88+58π (항 순서만 다르면 맞음). 좌표처럼 쉼표 있는 답은 제외
  { const ua = unwrap(a), ub = unwrap(b); if ((ua !== a || ub !== b) && !/,/.test(ua + ub)) { if (ua === ub) return 'ok'; const ta = terms(ua), tb = terms(ub); if (ta && tb && ta === tb) return 'ok'; } }
  { const ea = exprKey(a), eb = exprKey(b); if (ea && eb && ea === eb) return 'ok'; if (ea && eb && flipKey(b) === ea) return 'chk'; }
  // 점 이름이나 괄호를 빼고 적은 좌표 (P(16/9) ↔ 16/9, (3,2) ↔ 3,2): 아빠 확인
  { const core = a.replace(/^[a-z]?\((.*)\)$/, '$1'); if (core !== a && (b === core || b.replace(/^[a-z]?\((.*)\)$/, '$1') === core)) return a.replace(/\(.*\)$/, '') === b.replace(/\(.*\)$/, '') ? 'ok' : 'chk'; }
  // ±3 ↔ 3, -3
  if (/^±/.test(a)) { const v = a.slice(1); const tb2 = b.split(',').map((x) => x.replace(/^\+/, '')).sort().join(','); if (tb2 === ['-' + v, v].sort().join(',')) return 'chk'; }
  const ta = a.split(','), tb = b.split(',');
  // 여러 값 답의 순서: 문제에 '순서대로'(seq)면 답지 순서 그대로, '모두'(all)면 순서 무관, 알 수 없으면 순서만 다를 때 아빠 확인. x=3처럼 이름표 붙은 값은 늘 순서 무관 (하루알과 같은 규칙)
  if (ta.length === tb.length && [...ta].sort().join(',') === [...tb].sort().join(',')) {
    if (ta.join(',') === tb.join(',') || order === 'all' || ta.every((t) => /[=:]/.test(t))) return 'ok';
    return order === 'seq' ? 'bad' : 'chk';
  }
  if (a.replace(/,/g, '') === b.replace(/,/g, '')) return 'ok';
  const na = ta.map(numVal), nb = tb.map(numVal);
  if (sameNums(na, nb)) return 'chk';
  const sa = [...na].sort((x, y) => x - y), sb = [...nb].sort((x, y) => x - y);
  if (sameNums(sa, sb)) return 'chk';
  // '넓이 18π, 둘레 …'처럼 이름표만 빼고 값이 같으면 부모 확인
  const strip = (t) => t.filter((x) => !/^[가-힣:]+$/.test(x)).join(',');
  if (strip(ta) && strip(ta) === strip(tb) && ta.length !== tb.length) return 'chk';
  // 같은 글자를 순서만 바꿔 쓴 기호 답 (∠BOP ↔ ∠POB, 변 ㄴㄷ ↔ ㄷㄴ, l∥n ↔ n∥l): 맞을 수도 있어서 아빠 확인
  const letters = (t) => [...t.replace(/^(변|면|선분|직선|반직선|각|꼭짓점|점)/, '').replace(/[,\s]/g, '')].sort().join('');
  if (/[a-zㄱ-ㅎ∠∥⊥]/.test(a) && !/\d/.test(a) && letters(a) === letters(b)) return 'chk';
  // 한글이 섞인 긴 답에서 숫자가 모두 같으면 아빠 확인 (6 %의 소금물 50 g ↔ 6%, 50g)
  if (/[가-힣]/.test(a)) { const na2 = a.match(/\d+(?:\.\d+)?/g), nb2 = b.match(/\d+(?:\.\d+)?/g); if (na2 && nb2 && na2.join(',') === nb2.join(',')) return 'chk'; }
  return 'bad';
}

// 단위 확인: 답지에 단위가 있으면 아이 답에도 같은 단위가 있어야 정답 (없거나 다르면 틀림)
// 같은 단위의 다른 모양은 같게 봄: ㎠ = cm² = cm2 = cm^2 = 제곱센티미터, ° = 도, ℓ = L = l
const U_ALIAS = [
  ['cm3', /^(?:세제곱센티미터|㎤|cm\s*(?:\^\s*3|³|₃|3))$/i], ['m3', /^(?:세제곱미터|㎥|m\s*(?:\^\s*3|³|₃|3))$/i],
  ['km2', /^(?:제곱킬로미터|km\s*(?:\^\s*2|²|₂|2))$/i], ['cm2', /^(?:제곱센티미터|㎠|cm\s*(?:\^\s*2|²|₂|2))$/i], ['mm2', /^(?:제곱밀리미터|mm\s*(?:\^\s*2|²|₂|2))$/i], ['m2', /^(?:제곱미터|㎡|m\s*(?:\^\s*2|²|₂|2))$/i],
  ['km', /^(?:킬로미터|㎞|km)$/i], ['cm', /^(?:센티미터|㎝|cm)$/i], ['mm', /^(?:밀리미터|㎜|mm)$/i], ['m', /^(?:미터|m)$/i],
  ['kg', /^(?:킬로그램|㎏|kg)$/i], ['mg', /^(?:밀리그램|㎎|mg)$/i], ['g', /^(?:그램|g)$/i], ['ml', /^(?:밀리리터|㎖|ml)$/i], ['l', /^(?:리터|ℓ|l)$/i],
  ['°c', /^(?:°c|℃)$/i], ['°', /^(?:°|도)$/], ['%', /^(?:%|퍼센트)$/],
];
const U_RE = new RegExp('(?<=[\\dπ)²³])\\s*(세제곱센티미터|세제곱미터|제곱킬로미터|제곱센티미터|제곱밀리미터|제곱미터|[ckm]?m\\s*(?:\\^\\s*[23]|[²³₂₃]|[23](?![\\d.]))|°C|℃|' + UNITS.replace(/\\\^/g, '^') + ')(?![가-힣A-Za-z])(?!\\s*[-+=<>≤≥/^*])', 'gi');
function unitOf(u) { const t = u.replace(/\s+/g, ''); for (const [k, re] of U_ALIAS) if (re.test(t)) return k; return t.toLowerCase(); }
export function unitSig(s) {
  const t = koSpace(stripHead(s)).replace(/[−–—]/g, '-');
  const out = []; let m; U_RE.lastIndex = 0;
  while ((m = U_RE.exec(t))) { if (m[1] === '대' && /^\s*\d/.test(t.slice(U_RE.lastIndex))) continue; out.push(unitOf(m[1])); }
  return out;
}
// 답지 단위가 아이 답에 다 있는지 (순서 무관)
function unitsOk(ans, input) {
  if (!unitSig(ans).length) return true;
  // 칸(쉼표·' / ')마다 단위 묶음을 비교. 칸 수가 다르면 전체 단위 종류만 비교
  const toks = (s) => splitTop(stripHead(s)).map((x) => [...new Set(unitSig(x))].sort().join('+'));
  const a = toks(ans), b = toks(input);
  if (a.length === b.length) return [...a].sort().join('|') === [...b].sort().join('|');
  const set = (s) => [...new Set(unitSig(s))].sort().join('+');
  return set(ans) === set(input);
}
// 한 칸 비교: 'ok' | 'chk'(값은 같고 모양이 다름 → 부모 확인) | 'bad' | ''(빈칸)
// 아이 입력은 띄어쓰기 해석을 몇 가지로 바꿔 보고 가장 좋은 결과를 씀
export function judgeOne(ans, input, order = '') {
  const raw = String(input ?? '');
  if (!canon(raw)) return '';
  const a = canon(ans);
  const tries = [canon(raw), canon(raw, false), canon(raw.replace(/(\d)\s*\/\s*(\d)/g, '$1/$2'))];
  if (/\^/.test(a) && /[a-zA-Zπ)]\d/.test(raw)) tries.push(canon(raw.replace(/([a-zA-Zπ)])(\d+)/g, '$1^$2'))); // 손글씨 x2 → x²
  const rs = tries.map((b) => judgeCanon(a, b, order));
  // 값이 맞아도 답지의 단위를 안 썼거나 다르게 쓰면 틀림
  if ((rs.includes('ok') || rs.includes('chk')) && !unitsOk(ans, raw)) return 'bad';
  if (rs.includes('ok')) return 'ok';
  if (rs.includes('chk')) return 'chk';
  // 한글 문장 답(쉼표 없음): 띄어쓰기와 끝의 '이다' ↔ '다'는 같게 봄 (해는 모든 수이다 ↔ 해는 모든수다)
  if (/[가-힣]{2,}/.test(String(ans)) && !/[,，、]/.test(String(ans))) {
    const ks = (x) => canon(x).replace(/,/g, '').replace(/이다$/, '다');
    if (ks(ans) && ks(ans) === ks(raw)) return 'ok';
  }
  // 대분수를 붙여 쓴 실수(11/4 → 1 1/4)는 틀림으로 세지 않고 다시 쓰게 함
  if (/\d\s*(?:와|과|\s)\s*\d+\s*\/\s*\d+/.test(String(ans)) && /(^|[\s,])\d{2,}\s*\/\s*\d+/.test(raw)) {
    const fixes = new Set();
    raw.replace(/(^|[\s,])(\d{2,})\s*\/\s*(\d+)/g, (m, pre, n, d) => { for (let k = 1; k < n.length; k++) fixes.add(raw.replace(m, () => pre + n.slice(0, k) + ' ' + n.slice(k) + '/' + d)); return m; });
    for (const f of fixes) if (judgeCanon(a, canon(f)) === 'ok') return 'fmt';
  }
  return 'bad';
}

// 한 문제(여러 칸일 수 있음)의 입력 칸 정보
export function partsOf(ans) {
  return splitParts(ans).map((p) => ({ ...p, hold: holdWhy(p.v) }));
}
// 한 문제 채점: inputs = 칸별 입력 배열. 부모 확인 칸은 건너뜀
export function judge(ans, inputs = [], opts = {}) {
  const ps = partsOf(ans);
  const order = opts && (opts.order === 'seq' || opts.order === 'all') ? opts.order : '';
  const flat = (x, p) => (Array.isArray(x) ? joinCells(p.v, x) : String(x || ''));
  const res = ps.map((p, i) => (p.hold ? 'hold' : judgeOne(p.v, flat(inputs[i], p), order)));
  const graded = res.filter((r) => r !== 'hold');
  if (!graded.length) return { st: 'hold', res };
  if (graded.every((r) => r === '')) return { st: '', res };
  if (graded.some((r) => r === 'fmt')) return { st: 'fmt', res };
  if (graded.some((r) => r === '' || r === 'bad')) return { st: 'bad', res };
  if (graded.some((r) => r === 'chk')) return { st: 'chk', res };
  return { st: 'ok', res };
}
