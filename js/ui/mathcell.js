// 수식 답 칸 (MathLive 0.111.4, MIT) + 단계별 수식 버튼판
// - 칸 모양(분수·대분수·좌표·부등호)을 미리 보여주지 않음: 아이가 버튼으로 직접 분수·√·제곱을 만들어 적음
// - 아이패드 기본 자판은 안 뜸 (MathLive 입력 칸이 inputmode=none). 한글 답만 [가 한글]로 그 칸을 글자 칸으로 바꿔 기본 자판 사용
// - 칸 값은 채점 글자(latexToPlain)로 넘김 → 채점 규칙(answer.js)은 그대로
// - 라이브러리(약 830KB)는 채점 창을 처음 열 때만 불러오고, 그다음부터는 서비스워커 캐시에서 바로 열림
import { html, useEffect, useRef } from './core.js';
import { latexToPlain, plainToLatex } from '../mathconv.js';

const BASE = new URL('../../vendor/mathlive/', import.meta.url).href;
let loading = null;
// 불러오기 → true(성공) / false(실패: 예전처럼 글자 칸으로 적음)
export function loadMath() {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.MathfieldElement) return Promise.resolve(true);
  if (loading) return loading;
  loading = new Promise((res) => {
    const s = document.createElement('script');
    s.src = BASE + 'mathlive.min.js';
    s.async = true;
    const done = (ok) => {
      const M = window.MathfieldElement;
      if (ok && M) {
        try { M.fontsDirectory = BASE + 'fonts/'; } catch (_) {}
        try { M.soundsDirectory = null; M.keypressSound = null; M.plonkSound = null; } catch (_) {}
      }
      if (!(ok && M)) loading = null;
      res(!!(ok && M));
    };
    s.onload = () => done(true);
    s.onerror = () => done(false);
    document.head.appendChild(s);
    setTimeout(() => { if (!window.MathfieldElement) done(false); }, 20000);
  });
  return loading;
}
export const mathReady = () => typeof window !== 'undefined' && !!window.MathfieldElement;

// 한 칸: 수식 칸(math-field)과 한글 글자 칸(input)을 같이 만들어 두고 하나만 보여 줌
// (한글로 바꿀 때 버튼을 누른 그 순간에 글자 칸에 커서를 넣어야 아이패드 자판이 뜸)
// props: k(칸 주소) · value(채점 글자) · onChange(글자) · onFocus(el) · done(잠김) · active(지금 칸) · w(너비)
export function MathCell({ k, value = '', onChange, onFocus, done = false, active = false, w = '100%' }) {
  const wrap = useRef(null);
  const ref = useRef({});
  const cb = useRef({}); cb.current = { onChange, onFocus };
  useEffect(() => {
    const box = wrap.current; if (!box) return;
    const mf = document.createElement('math-field');
    const tx = document.createElement('input');
    ref.current = { mf, tx };
    mf.dataset.k = k; tx.dataset.k = k;
    mf.dataset.kind = 'text'; tx.dataset.kind = 'text';
    mf.dataset.math = '1'; tx.dataset.tx = '1';
    tx.className = 'input'; tx.type = 'text'; tx.setAttribute('inputmode', 'text'); tx.autocomplete = 'off'; tx.setAttribute('autocapitalize', 'off'); tx.spellcheck = false;
    tx.placeholder = '한글로 적기';
    tx.style.cssText = 'display:none;height:46px;padding:0 8px;font-size:21px;width:100%;min-width:0';
    mf.className = 'kq-mf';
    try { mf.mathVirtualKeyboardPolicy = 'manual'; } catch (_) {}
    try { mf.menuItems = []; } catch (_) {}
    try { mf.smartFence = false; mf.smartSuperscript = true; mf.removeExtraneousParentheses = false; } catch (_) {}
    try { mf.inlineShortcuts = { '>=': '\\ge', '<=': '\\le', '!=': '\\ne' }; } catch (_) {}
    try { mf.value = plainToLatex(value); } catch (_) {}
    const emit = () => { const p = latexToPlain(mf.value); mf.dataset.plain = p; cb.current.onChange && cb.current.onChange(p); };
    mf.kqEmit = emit;
    mf.addEventListener('input', emit);
    mf.addEventListener('focusin', () => cb.current.onFocus && cb.current.onFocus(mf));
    tx.addEventListener('input', () => cb.current.onChange && cb.current.onChange(tx.value));
    tx.addEventListener('focus', () => cb.current.onFocus && cb.current.onFocus(tx));
    // 한글 칸 ↔ 수식 칸 (버튼 누른 순간에 바로 바꾸고 커서 넣기)
    mf.kqToText = () => {
      const p = latexToPlain(mf.value).replace(/□/g, '');
      tx.value = p; mf.style.display = 'none'; mf.dataset.off = '1'; tx.style.display = 'block'; delete tx.dataset.off;
      try { tx.focus(); tx.setSelectionRange(p.length, p.length); } catch (_) {}
      return tx;
    };
    tx.kqToMath = () => {
      try { mf.value = plainToLatex(tx.value); } catch (_) {}
      tx.style.display = 'none'; tx.dataset.off = '1'; mf.style.display = ''; delete mf.dataset.off;
      try { mf.focus(); } catch (_) {}
      emit();
      return mf;
    };
    tx.dataset.off = '1';
    box.appendChild(mf); box.appendChild(tx);
    return () => { try { box.removeChild(mf); box.removeChild(tx); } catch (_) {} };
  }, []);
  // 바깥에서 값이 바뀌면(사진으로 읽음 · ✗ 다시 적기 · 지우기) 칸에 반영
  useEffect(() => {
    const { mf, tx } = ref.current; if (!mf) return;
    const isTx = tx.style.display !== 'none';
    // 아이가 지금 적고 있는 칸은 건드리지 않음 (빠르게 누를 때 글자가 사라지거나 한글 조합이 깨지지 않게)
    if (document.activeElement === (isTx ? tx : mf)) return;
    if (isTx) { if (tx.value !== value) tx.value = value; return; }
    if (latexToPlain(mf.value) !== String(value || '')) { try { mf.value = plainToLatex(value); } catch (_) {} }
  }, [value]);
  useEffect(() => {
    const { mf, tx } = ref.current; if (!mf) return;
    if (done) { mf.setAttribute('read-only', ''); mf.dataset.off = '1'; tx.disabled = true; }
    else { mf.removeAttribute('read-only'); if (tx.style.display === 'none') delete mf.dataset.off; tx.disabled = false; }
  }, [done]);
  return html`<div ref=${wrap} class=${'kq-mcell' + (active && !done ? ' on' : '') + (done ? ' done' : '')} style=${`width:${w};min-width:0`}></div>`;
}

// 지금 칸에 버튼 동작 하기
export function mathAct(el, act) {
  if (!el) return false;
  const isMf = el.tagName === 'MATH-FIELD';
  if (!isMf) return false;
  try { el.focus(); } catch (_) {}
  const [kind, arg] = act;
  // 빈 네모(□)가 남아 있는데 커서가 맨 끝이면 (칸 오른쪽 빈 곳을 누름) 그 네모로 가서 적음
  if ((kind === 'type' || kind === 'ins') && /\\placeholder\s*\{\s*\}/.test(el.value || '')) {
    try { if (el.position >= el.lastOffset) { el.executeCommand('moveToMathfieldStart'); el.executeCommand('moveToNextPlaceholder'); } } catch (_) {}
  }
  try {
    // 한글 글자(\text{초과}) 안에 커서가 있으면 수식으로 바꾼 뒤 넣음 (안 그러면 단위·기호가 \operatorname{kg} 같은 글자 그대로 들어갔음)
    if ((kind === 'unit' || kind === 'ins') && el.mode === 'text') { try { el.executeCommand(['switchMode', 'math']); } catch (_) {} }
    if (kind === 'unit') { for (let k = 0; k < 4; k++) el.executeCommand('moveAfterParent'); el.executeCommand(['insert', arg, { focus: true, feedback: false, format: 'latex', selectionMode: 'after' }]); }
    else if (kind === 'type') el.executeCommand(['typedText', arg, { focus: true, feedback: false, simulateKeystroke: true }]);
    else if (kind === 'ins') el.executeCommand(['insert', arg, { focus: true, feedback: false, format: 'latex', selectionMode: arg.includes('#?') ? 'placeholder' : 'after' }]);
    else if (kind === 'cmd') el.executeCommand(arg);
    else if (kind === 'clear') { el.value = ''; }
  } catch (_) {}
  if (el.kqEmit) el.kqEmit();
  return true;
}

// 단계별 버튼 (아이가 고른 단계로 늘 같은 버튼: 문제마다 바뀌지 않아서 답 모양이 드러나지 않음)
const K = (t, act, tip = '', wide = false) => ({ t, act, tip, wide });
// 한 줄로 보이므로 1 2 3 … 9 0 순서 (계산기 7 8 9 순서는 한 줄이면 어색함)
const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'].map((d) => K(d, ['type', d]));
const L1 = [K('.', ['type', '.']), K('분수', ['ins', '\\frac{#?}{#?}'], '분수 □/□', true), K('대분수', ['ins', '#?\\frac{#?}{#?}'], '대분수 □ □/□', true), K('<', ['type', '<']), K('=', ['type', '=']), K('>', ['type', '>'])];
const L2 = [K('+', ['type', '+']), K('−', ['type', '-']), K('(', ['type', '(']), K(')', ['type', ')']), K(',', ['type', ',']), K(':', ['type', ':']), K('π', ['ins', '\\pi']), K('°', ['ins', '^{\\circ}'])];
const L3 = [K('√', ['ins', '\\sqrt{#?}']), K('xⁿ', ['cmd', 'moveToSuperscript'], '제곱 (위 작은 칸)'), K('x²', ['ins', '^{2}']), K('x', ['type', 'x']), K('y', ['type', 'y']), K('a', ['type', 'a']), K('b', ['type', 'b']), K('±', ['ins', '\\pm']), K('≤', ['ins', '\\le']), K('≥', ['ins', '\\ge']), K('≠', ['ins', '\\ne']), K('∠', ['ins', '\\angle'])];

// 단위 버튼 (늘 같은 버튼: 문제마다 바뀌지 않아서 답에 단위가 있는지 드러나지 않음). 답지에 단위가 있으면 단위까지 맞아야 정답
// \operatorname로 넣어야 뒤에 숫자를 이어 적어도 단위 밖으로 나가고, 지우기 한 번에 단위가 통째로 지워짐
// 단위는 분수·제곱·√ 안이 아니라 바깥에 붙임 (분모 18을 적고 km를 누르면 18 km가 분모에 들어가 틀림이 됐음: 서완 응용 108쪽 37번)
const UN = (t, lx, sup = '') => K(t, ['unit', '\\,\\operatorname{' + lx + '}' + (sup ? '^{' + sup + '}' : ''), ' ' + t]);
const PCT = K('%', ['unit', '\\%', '%']);
const UNITS_KB = [PCT, UN('cm', 'cm'), UN('m', 'm'), UN('mm', 'mm'), UN('km', 'km'), UN('cm²', 'cm', '2'), UN('m²', 'm', '2'), UN('km²', 'km', '2'), UN('cm³', 'cm', '3'), UN('m³', 'm', '3'), UN('g', 'g'), UN('kg', 'kg'), UN('mL', 'mL'), UN('L', 'L'), UN('개', '개'), UN('명', '명'), UN('원', '원'), UN('배', '배'), UN('점', '점'), UN('번', '번'), UN('시간', '시간'), UN('분', '분'), UN('초', '초')];
const DEG = K('°', ['ins', '^{\\circ}']);

// props: level 1~3 · setLevel · pen(손글씨 중: 숫자·지우기는 손글씨판에 있음) · onAct(act) · onKey('back'|'clear'|'next'|'left'|'right'|'ko')
export function MathKb({ level = 1, setLevel, pen = false, onAct, onKey, koOn = false }) {
  const syms = [...L1, ...(level >= 2 ? L2 : []), ...(level >= 3 ? L3 : [])];
  const b = (x, st = '') => html`<button key=${x.t} class="btn sm kq-kb" title=${x.tip || x.t} style=${(x.wide ? 'min-width:64px;' : '') + st} onPointerDown=${(e) => e.preventDefault()} onClick=${() => onAct(x.act)}>${x.t === '분수' ? html`<span class="kq-fr"><i>□</i><i>□</i></span>` : x.t === '대분수' ? html`<span class="kq-fr2">□<span class="kq-fr"><i>□</i><i>□</i></span></span>` : x.t}</button>`;
  const c = (k, label, st = '') => html`<button key=${k} class="btn sm kq-kb" style=${st} onPointerDown=${(e) => e.preventDefault()} onClick=${() => onKey(k)}>${label}</button>`;
  return html`<div class="stack kq-kbw" style="gap:5px">
    ${!pen && html`<div class="row wrap kq-kbd" style="gap:4px;align-items:center">${DIGITS.map((x) => b(x))}</div>`}
    <div class="row wrap kq-kbs" style="gap:4px;align-items:center">${syms.map((x) => b(x))}</div>
    <div class="row wrap kq-kbu" style="gap:4px;align-items:center"><span class="tiny muted" style="margin-right:2px">단위</span>${[...(level >= 2 ? [] : [DEG]), ...UNITS_KB].map((x) => b(x, 'min-width:0;padding:0 8px'))}</div>
    <div class="row wrap" style="gap:4px;align-items:center">
      ${c('left', '←')}${c('right', '→')}
      ${!pen && c('back', '⌫ 지우기', 'font-weight:700')}
      ${!pen && c('clear', '칸 지우기')}
      ${!pen && c('ko', koOn ? '123 수식' : '가 한글', 'min-width:64px')}
      <span class="tiny muted" style="margin-left:auto">버튼</span>
      ${[1, 2, 3].map((n) => html`<button key=${'lv' + n} class=${'btn sm' + (level === n ? ' primary' : '')} style="height:30px;min-width:34px;padding:0 6px" title=${`${n}단계 버튼`} onPointerDown=${(e) => e.preventDefault()} onClick=${() => setLevel && setLevel(n)}>${n}</button>`)}
      ${!pen && c('next', '다음 칸 →', 'background:#EEF2FF;color:#3730A3')}
    </div>
  </div>`;
}
