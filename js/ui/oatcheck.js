// 답 입력 채점 화면: 아이 답 입력(OatAnswer) · 아빠가 표시한 문제(OatFixModal) · 부모 확인(OatCheckAdmin)
import { html, useState, useEffect, useRef, Icon, Emo, Modal, toast, celebrate } from './core.js';
import * as OC from '../oatcheck.js';
import * as O from '../oat.js';
import { sfx, vibrate } from '../util.js';
import { OatPicker } from './oat.js';
import { InkPad } from './inkpad.js';
import * as AI from '../airead.js';
import { composeCell, splitCell } from '../answer.js';
import { MathCell, MathKb, loadMath, mathReady, mathAct } from './mathcell.js';
import { plainToLatex } from '../mathconv.js';

const md = (d) => (d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8))}` : '');
const SYMS = ['-', '(', ')', '/', '와', '<', '>', '=', '≤', '≥', '²', '³', 'π', '√', '∠', '°', '%', '±'];
const ST_UI = {
  ok: { c: '#15803D', bg: '#F0FDF4', t: '맞음' },
  bad: { c: '#BE123C', bg: '#FFF1F2', t: '다시' },
  lock: { c: '#9A6100', bg: '#FFFBEB', t: '아빠 확인' },
  chk: { c: '#9A6100', bg: '#FFFBEB', t: '아빠 확인' }
};
// 사진에서 읽은 칸 표시 (채점 전)
const AI_UI = {
  read: { c: '#B45309', bg: '#FFFBEB', t: '📷 읽음 · 책과 같은지 봐요' },
  guess: { c: '#C2410C', bg: '#FFEDD5', t: '📷 확인 필요 · 틀린 글자만 고쳐요' },
  miss: { c: '#9F1239', bg: '#FFF7ED', t: '📷 잘 안 보여요 · 직접 적어요' }
};

// ---------- 아이: 답 입력하고 채점 ----------
export function OatAnswer({ kid, date, task, sheet, onClose, onPass, onSkip }) {
  const saved = OC.checkOf(kid, date, task.id) || {};
  const [q, setQ] = useState(() => saved.q || {});
  const [inp, setInp] = useState(() => { const o = {}; for (const [k, v] of Object.entries(saved.q || {})) o[k] = (v && v.i) || []; return o; });
  const [rng, setRng] = useState(() => OC.fixRng(sheet, saved.rng, OC.shareRng(kid, task, sheet)));
  const [busy, setBusy] = useState(false);
  const [reopen, setReopen] = useState({}); // ✗를 눌러 다시 적는 문제
  const [todoConfirm, setTodoConfirm] = useState(null); // 안 푼 문제 남은 채 완료 누를 때 확인 팝업
  const focus = useRef(null); // { key, i, el }
  const box = useRef(null);
  const [fk, setFk] = useState('');
  const [pen, setPen] = useState(() => { try { return localStorage.getItem('kq2_pen') !== '0'; } catch (_) { return true; } });
  // 사진으로 답 읽기 (AI). 안 되면 지금처럼 직접 적어서 채점 (Plan B)
  const [ai, setAi] = useState(null);
  const [aiBusy, setAiBusy] = useState('');
  const [aiK, setAiK] = useState({}); // 문제키: read(확실) · guess(후보) · miss(잘 안 보임)
  const fileRef = useRef(null);
  const aiImgRef = useRef(new Map()); // 문제키 → 1차 판독에 쓴 사진 base64 (2단계 재검증용)
  const aiValRef = useRef(new Map()); // 문제키 → { v: 사진 AI가 칸에 넣은 값, raw: AI가 읽은 글자 } (아이가 고쳤는지 보기: 판독 고친 기록 · AI 답 1번 기회 안 씀)
  const boxRef = useRef({}); // 문제키 → 답 부분 위치 (2단계 확대 다시 읽기)
  const ordRef = useRef({ ...(saved.ord || {}) }); // 문제키 → 'seq'(순서대로) · 'all'(모두): 사진의 문제 글에서 읽음
  const MX = OC.maxOf(kid, saved); // 이 숙제 채점 기회 (0 = 제한 없음)
  const inpRef = useRef(inp); inpRef.current = inp;
  // 아빠가 책에 채점했어요: 문제마다 ○/✗ 눌러 넣기 (입력 채점과 똑같이 기회·오답노트 처리)
  const [dad, setDad] = useState(false);
  const [marks, setMarks] = useState({});
  // 답 모양 힌트를 끈 아이(기본): 모든 칸이 같은 수식 칸 + 단계별 수식 버튼 (분수·대분수·좌표 칸, 부등호 버튼, '소수' 같은 안내 없음)
  const neutral = !OC.shapeOn(kid);
  const [ml, setMl] = useState(() => mathReady());
  const [lv, setLvS] = useState(() => OC.kbLevel(kid));
  const penSnap = useRef(null); // 손글씨로 넣기 전 수식 칸 값 (다른 후보로 바꿀 때 되돌림)
  useEffect(() => { if (!neutral || ml) return; let on = true; loadMath().then((ok) => { if (on && ok) setMl(true); }); return () => { on = false; }; }, []);
  function setLevel(n) { sfx('tap'); setLvS(n); OC.setKbLevel(kid.id, n); }
  useEffect(() => { let on = true; AI.aiStatus().then((r) => on && setAi(r)).catch(() => {}); return () => { on = false; }; }, []);
  function togglePen() { const v = !pen; setPen(v); try { localStorage.setItem('kq2_pen', v ? '1' : '0'); } catch (_) {} if (focus.current && focus.current.el) { try { focus.current.el.blur(); } catch (_) {} } }
  const s = OC.summary(sheet, q, rng);
  const graded = Object.values(q).some((v) => v && v.n);
  const shown = (b) => b.qs.filter((_, i) => i >= rng[b.from][0] && i <= rng[b.from][1]);

  // 입력 저장: inp[문제키][칸 묶음 i] = [작은 칸 값…]. 대분수·분수·좌표 칸은 숫자 칸 여러 개(s)를 이어 붙여 저장
  const flatV = (v) => (v || []).map((x) => (Array.isArray(x) ? x.filter((y) => String(y || '').trim()).join(', ') : String(x || ''))).filter(Boolean).join(' / ');
  const cellsVal = (key, i) => { const v = (inp[key] || [])[i]; return Array.isArray(v) ? v : v ? [v] : []; };
  const subVal = (key, i, c, kind, s) => (kind === 'text' ? cellsVal(key, i)[c] || '' : splitCell(kind, cellsVal(key, i)[c])[s] || '');
  function setSub(key, i, c, kind, s, v) {
    setInp((o) => {
      const a = [...(o[key] || [])];
      const cell = Array.isArray(a[i]) ? [...a[i]] : a[i] ? [a[i]] : [];
      if (kind === 'text' || kind === 'sign') cell[c] = v;
      else { const subs = splitCell(kind, cell[c]); subs[s] = String(v).replace(/[\s/,()]/g, ''); cell[c] = composeCell(kind, subs); }
      a[i] = cell;
      return { ...o, [key]: a };
    });
    setAiK((m) => (m[key] ? { ...m, [key]: '' } : m));
  }
  const addr = (el) => { const [key, i, c, s] = el.dataset.k.split('|'); return { key, i: Number(i), c: Number(c), s: Number(s) || 0, kind: el.dataset.kind || 'text', ko: el.dataset.ko === '1', al: el.dataset.al === '1', math: el.tagName === 'MATH-FIELD', el }; };
  const isMf = (f) => !!(f && f.el && f.el.tagName === 'MATH-FIELD');
  function addSym(ch) {
    const f = pen || neutral ? target() : focus.current;
    if (!f || !f.el) return toast('먼저 답 칸을 눌러 주세요', 'Thinking face');
    const el = f.el; const v = el.value || '';
    const a = el.selectionStart ?? v.length, b = el.selectionEnd ?? v.length;
    const ins = ch === '와' ? '와 ' : ch;
    const nv = v.slice(0, a) + ins + v.slice(b);
    setSub(f.key, f.i, f.c, f.kind, f.s, nv);
    requestAnimationFrame(() => { try { el.focus(); el.setSelectionRange(a + ins.length, a + ins.length); } catch (_) {} });
  }
  // 손글씨 입력판 → 지금 고른 칸에 넣기
  const fields = () => (box.current ? [...box.current.querySelectorAll('[data-k]:not([data-off]):not(:disabled)')] : []);
  function pickField(el) {
    if (!el) return null;
    focus.current = addr(el); setFk(el.dataset.k);
    try { el.focus({ preventScroll: true }); el.scrollIntoView({ block: 'nearest' }); } catch (_) {}
    return focus.current;
  }
  function target() {
    const f = focus.current;
    if (f && f.el && f.el.isConnected && !f.el.disabled && !f.el.dataset.off) return f;
    const all = fields();
    return pickField(all.find((x) => !x.value.trim()) || all[0]);
  }
  function put(fn) {
    const f = target(); if (!f) return;
    setSub(f.key, f.i, f.c, f.kind, f.s, fn(f.el.value || ''));
  }
  function nextField() { const all = fields(); const f = target(); const i = f ? all.indexOf(f.el) : -1; const nx = all.slice(i + 1).find((x) => !x.value.trim()) || all[i + 1]; if (nx) pickField(nx); else toast('마지막 칸이에요. 채점을 눌러요', 'Memo'); }
  function penText(t, rep) {
    const f = target();
    if (isMf(f)) {
      // 수식 칸: 넣기 전 값을 기억해 두고, 다른 후보를 고르면 그 값으로 되돌린 뒤 다시 넣음
      if (rep && penSnap.current && penSnap.current.el === f.el) { try { f.el.value = penSnap.current.lx; f.el.executeCommand('moveToMathfieldEnd'); } catch (_) {} }
      else penSnap.current = { el: f.el, lx: f.el.value };
      mathAct(f.el, ['ins', plainToLatex(t)]);
      return;
    }
    put((v) => (rep ? v.slice(0, Math.max(0, v.length - rep)) : v) + t);
  }
  // 수식 버튼판: 수식 칸이면 수식으로, 글자 칸(한글·수식 칸을 못 불러왔을 때)이면 글자로
  const PLAIN = { '\\frac{#?}{#?}': '/', '#?\\frac{#?}{#?}': '와 ', '\\pi': 'π', '^{\\circ}': '°', '\\sqrt{#?}': '√', moveToSuperscript: '^', '^{2}': '²', '\\pm': '±', '\\le': '≤', '\\ge': '≥', '\\ne': '≠', '\\angle': '∠' };
  function kbAct(act) {
    const f = target(); if (!f) return toast('먼저 답 칸을 눌러 주세요', 'Thinking face');
    sfx('tap');
    if (isMf(f)) { mathAct(f.el, act); return; }
    const ins = act[0] === 'type' ? act[1] : act[0] === 'unit' ? act[2] : PLAIN[act[1]] || '';
    if (!ins) return;
    const el = f.el; const v = el.value || '';
    const a = el.selectionStart ?? v.length, b = el.selectionEnd ?? v.length;
    setSub(f.key, f.i, f.c, f.kind, f.s, v.slice(0, a) + ins + v.slice(b));
    requestAnimationFrame(() => { try { el.focus(); el.setSelectionRange(a + ins.length, a + ins.length); } catch (_) {} });
  }
  function kbKey(k) {
    const f = target(); if (!f) return;
    if (k === 'ko') {
      // 그 칸만 한글 글자 칸으로 (버튼을 누른 순간 바로 바꿔야 아이패드 기본 자판이 뜸) · 다시 누르면 수식 칸
      if (isMf(f) && f.el.kqToText) { const tx = f.el.kqToText(); focus.current = addr(tx); setFk(tx.dataset.k + '|t'); return; }
      if (f.el.kqToMath) { const mf = f.el.kqToMath(); focus.current = addr(mf); setFk(mf.dataset.k); return; }
      return toast('이 칸은 바로 글자로 적어요', 'Memo');
    }
    if (k === 'left' || k === 'right') {
      if (isMf(f)) return mathAct(f.el, ['cmd', k === 'left' ? 'moveToPreviousChar' : 'moveToNextChar']);
      const el = f.el; const p = Math.max(0, Math.min((el.value || '').length, (el.selectionStart ?? 0) + (k === 'left' ? -1 : 1)));
      try { el.focus(); el.setSelectionRange(p, p); } catch (_) {}
      return;
    }
    penKey(k);
  }
  function penKey(k) {
    if (k === 'back') {
      // 한 글자 지우기. 지금 칸이 비어 있으면 앞 칸으로 가서 지움
      const f = target(); if (!f) return;
      if (isMf(f) && f.el.value) { mathAct(f.el, ['cmd', 'deleteBackward']); return; }
      if (isMf(f)) { const all = fields(); const pv = all[all.indexOf(f.el) - 1]; if (pv && pv.dataset.k.split('|')[0] === f.key) { const p2 = pickField(pv); if (p2 && isMf(p2)) { try { p2.el.executeCommand('moveToMathfieldEnd'); } catch (_) {} mathAct(p2.el, ['cmd', 'deleteBackward']); } else if (p2) setSub(p2.key, p2.i, p2.c, p2.kind, p2.s, (pv.value || '').slice(0, -1)); } return; }
      if (!(f.el.value || '')) { const all = fields(); const pv = all[all.indexOf(f.el) - 1]; if (pv && pv.dataset.k.split('|')[0] === f.key) { const p2 = pickField(pv); if (p2) setSub(p2.key, p2.i, p2.c, p2.kind, p2.s, (pv.value || '').slice(0, -1)); } return; }
      put((v) => v.replace(/,\s$/, ',').slice(0, -1));
    }
    else if (k === 'space') { if (isMf(target())) return; put((v) => (v && !/\s$/.test(v) ? v + ' ' : v)); }
    else if (k === 'comma') nextField();
    else if (k === 'clear') { const f = target(); if (isMf(f)) mathAct(f.el, ['clear']); else put(() => ''); }
    else if (k === 'next') nextField();
    else if (k === 'miss') toast('잘 못 알아봤어요. 조금 크게 다시 써 주세요', 'Thinking face');
    else if (k === 'fail') toast('손글씨를 알아보지 못했어요. 인터넷을 확인하거나 키보드로 적어 주세요', 'Thinking face', 3200);
  }
  useEffect(() => { if (pen && !focus.current) setTimeout(() => { if (!focus.current) { const el = fields().find((x) => !x.value.trim()); if (el) { focus.current = addr(el); setFk(el.dataset.k); } } }, 50); }, [pen]);
  const filled = (v) => (Array.isArray(v) ? v.some((x) => String(x || '').trim()) : !!String(v || '').trim());
  // 적어 놓고 채점 안 한 답이 있으면 닫기 전에 한 번 묻기 (손바닥·실수로 닫혀 답이 사라지지 않게)
  function closeSafe() {
    const cur = inpRef.current || inp;
    const pend = Object.entries(cur).some(([k, v]) => (v || []).some(filled) && JSON.stringify(v) !== JSON.stringify((q[k] || {}).i || []));
    if (pend && !confirm('적어 놓은 답이 지워져요. 채점 창을 닫을까요?')) return;
    onClose();
  }
  async function readPhotos(files) {
    const list = [...(files || [])].slice(0, 4);
    if (!list.length) return;
    let nRead = 0, nGuess = 0, err = '';
    const miss = new Set();
    for (let k = 0; k < list.length; k++) {
      setAiBusy(list.length > 1 ? `사진 ${k + 1}/${list.length} 읽는 중…` : '사진 읽는 중… (10~30초)');
      const cur = inpRef.current;
      const todo = sheet.blocks.flatMap((b) => shown(b).map((it) => ({ ...it, block: b }))).filter((it) => !it.hold && !stOf(it).done && !(cur[it.key] || []).some(filled));
      if (!todo.length) break;
      let r;
      try { r = await AI.readPhoto(list[k], todo, { book: sheet.book, pages: sheet.blocks.map((b) => b.label).join(', '), keepUnit: neutral, kid: kid.id }); } catch (_) { r = { error: 'fail' }; }
      if (r.error) { err = r.error; break; }
      const got = Object.entries(r.read || {});
      const guesses = Object.entries(r.guess || {});
      setInp((o) => {
        const n = { ...o };
        for (const [key, v] of got) if (!(o[key] || []).some(filled)) n[key] = v; // 확실하지 않은 값(guess)은 넣지 않음: AI가 아이 답을 고쳐 읽는 일이 있어서 (예: 범위 순서를 바꿈)
        return n;
      });
      setAiK((m) => {
        const n = { ...m };
        for (const [key] of got) n[key] = 'read';
        for (const [key] of guesses) if (n[key] !== 'read') n[key] = 'miss';
        for (const key of r.miss || []) if (!n[key]) n[key] = 'miss';
        return n;
      });
      if (r.img) {
        for (const [key] of got) aiImgRef.current.set(key, r.img);
      }
      Object.assign(ordRef.current, r.ord || {});
      Object.assign(boxRef.current, r.box || {});
      for (const [key, v] of got) if (!(cur[key] || []).some(filled)) aiValRef.current.set(key, { v, raw: (r.ai || {})[key] || '' });
      nRead += got.length; guesses.forEach(([key]) => miss.add(key)); (r.miss || []).forEach((x) => miss.add(x));
    }
    setAiBusy('');
    if (err) {
      sfx('bad'); toast(AI.aiErrText(err), 'Thinking face', 4500);
      if (err === 'off' || err === 'key') setAi((a) => ({ ...(a || {}), on: false }));
      return;
    }
    if (nRead + nGuess) {
      sfx('good');
      const parts = [];
      if (nRead) parts.push(`확실 ${nRead}개`);
      if (nGuess) parts.push(`확인 필요 ${nGuess}개`);
      if (miss.size) parts.push(`안 보임 ${miss.size}개`);
      toast(`사진에서 답을 읽었어요 (${parts.join(' · ')}). 책과 같은지 보고 채점을 눌러요`, 'Memo', 5500);
    } else toast(miss.size ? `답이 잘 안 보였어요 (${miss.size}개). 직접 적어서 채점해요` : '사진에서 읽은 답이 없어요. 쪽 전체가 밝고 크게 보이게 다시 찍거나 직접 적어요', 'Thinking face', 4500);
  }
  async function grade() {
    // 범위 밖 문제는 비워서 채점 (안 푼 문제)
    const use = {};
    // 틀려서 잠긴 문제는 ✗를 눌러 다시 적은 것만 채점
    for (const b of sheet.blocks) for (const it of shown(b)) { if ((q[it.key] || {}).st === 'bad' && !reopen[it.key]) continue; use[it.key] = inp[it.key] || []; }
    // 새로 채점할 답(맞음·아빠 확인이 아닌 문제에 적은 답)이 없으면 안내만
    const fresh = Object.keys(use).filter((k) => !['ok', 'lock', 'chk'].includes((q[k] || {}).st) && (use[k] || []).some(filled));
    if (!fresh.length && graded) return toast(sheet.blocks.some((b) => shown(b).some((it) => (q[it.key] || {}).st === 'bad')) ? '새로 적은 답이 없어요. 틀린 문제는 ✗를 눌러 지우고 다시 적어요' : '새로 적은 답이 없어요', 'Thinking face', 3000);
    if (!Object.values(use).some((a) => a.some(filled))) return toast('푼 문제의 답을 먼저 적어 주세요', 'Thinking face');
    // 실수 걸러내기: 작은 칸을 덜 채움 · 대분수를 붙여 씀 → 이번 채점에서 빼고 안내 (기회 안 줄어요)
    const pc = OC.precheck(sheet, q, use, rng, neutral);
    for (const it of [...pc.part, ...pc.fmt]) delete use[it.key];
    setBusy(true);
    // 사진 AI가 채운 답을 고치지 않고 채점하는 문제 (틀려도 문제당 1번은 기회 안 씀)
    const sameV = (a, b) => JSON.stringify(a || []) === JSON.stringify(b || []);
    const aiUn = Object.fromEntries(Object.keys(use).filter((k) => aiValRef.current.has(k) && sameV(use[k], aiValRef.current.get(k).v)).map((k) => [k, true]));
    const gOpt = { max: MX, ord: ordRef.current, ai: aiUn };
    let nq = OC.gradeRound(sheet, q, use, rng, gOpt);
    // 2단계 블라인드 AI 정밀 재판독: 사진으로 읽은 문제 중 1차에서 틀리게 나온 항목만 정답 없이 상위 모델로 재판독
    const badPhoto = sheet.blocks.flatMap((b) => shown(b).map((it) => ({ ...it, block: b })))
      .filter((it) => nq[it.key] && nq[it.key].st === 'bad' && aiImgRef.current.has(it.key) && (use[it.key] || []).some(filled));
    let fixedN = 0, unsureKeys = [];
    if (badPhoto.length && ai && ai.on) {
      setAiBusy(`필기 정밀 재확인 중… (${badPhoto.length}개)`);
      const byImg = new Map();
      for (const it of badPhoto) {
        const im = aiImgRef.current.get(it.key);
        if (!byImg.has(im)) byImg.set(im, []);
        const kidRead = (use[it.key] || []).map((v) => (Array.isArray(v) ? v.join(', ') : v)).filter(Boolean).join(' / ');
        byImg.get(im).push({ ...it, kidRead });
      }
      const patched = {};
      for (const [im, group] of byImg.entries()) {
        const vr = await AI.verifyPhoto(im, group, { book: sheet.book, pages: sheet.blocks.map((b) => b.label).join(', '), keepUnit: neutral, kid: kid.id, boxes: boxRef.current });
        if (vr.ok) {
          if (vr.fixed) Object.assign(patched, vr.fixed);
          if (vr.unsure && vr.unsure.length) unsureKeys.push(...vr.unsure);
        }
      }
      // 다시 읽은 값으로 아이 답을 바꾸거나 다시 채점하지 않음 (AI가 틀린 답을 맞는 답으로 고쳐 읽는 일이 있었음: 응용 5-1 32번 "4,5,6" → "4, 5")
      // 다시 읽은 값이 칸에 있는 값과 다르면 = 사진을 잘못 읽었을 수 있음 → 이번 채점에서 빼고(기회 안 줄어요) 아이가 책 보고 직접 적게 함
      const same = (a, b) => JSON.stringify(a || []) === JSON.stringify(b || []);
      for (const [k, v] of Object.entries(patched)) if (!same(v, use[k])) unsureKeys.push(k);
      // 글씨가 모호해 판독 불가한 문제·다시 읽은 값이 다른 문제는 이번 채점에서 제외(기회 차감 안 함) → 아이가 직접 확인
      for (const k of unsureKeys) delete use[k];
      if (unsureKeys.length) nq = OC.gradeRound(sheet, q, use, rng, gOpt);
      if (unsureKeys.length) {
        setAiK((m) => { const n = { ...m }; for (const k of unsureKeys) n[k] = 'guess'; return n; });
      }
      for (const it of badPhoto) aiImgRef.current.delete(it.key);
      setAiBusy('');
    }
    setQ(nq);
    // 다시 적기로 연 문제 중 아직 비어 있는 것만 계속 열어 둠
    setReopen((r) => Object.fromEntries(Object.keys(r).filter((k) => !(use[k] || []).some(filled)).map((k) => [k, true])));
    OC.saveRound(kid.id, date, task, sheet, nq, rng, { ord: ordRef.current });
    // 판독 고친 기록: 사진 AI가 읽은 답을 아이가 고쳐서 채점한 것만 글자로 남김 (사진은 안 남김) → 판독 서버가 하루치를 모아 다음 날 이 아이 글씨 읽기에 씀
    for (const k of Object.keys(use)) {
      const a = aiValRef.current.get(k);
      if (!a || !nq[k] || nq[k] === q[k] || !(use[k] || []).some(filled)) continue;
      if (!sameV(use[k], a.v)) { const it = OC.allQs(sheet, rng).find((x) => x.key === k); AI.logFix(kid.id, { book: sheet.book || '', q: it ? OC.nm(it) : k, key: k, ai: a.raw || flatV(a.v), fin: flatV(use[k]), st: nq[k].st }); }
      aiValRef.current.delete(k);
    }
    const ns = OC.summary(sheet, nq, rng);
    const msg = [];
    if (pc.part.length) msg.push(`빈 칸이 남았어요: ${pc.part.map(OC.nm).join(', ')} (빈 칸을 채우고 다시 채점)`);
    if (pc.fmt.length) msg.push(neutral ? `분수를 다시 확인해요 (대분수는 자연수와 분수를 따로): ${pc.fmt.map(OC.nm).join(', ')}` : `대분수는 띄어 써요 (예: 1 1/4): ${pc.fmt.map(OC.nm).join(', ')}`);
    if (unsureKeys.length) msg.push(`글씨가 흐리거나 헷갈리는 ${unsureKeys.length}개는 책 보고 직접 확인 후 다시 채점해요`);
    if (msg.length) { sfx('bad'); toast(msg.join(' · '), 'Thinking face', 4500); }
    else if (ns.bad) { sfx('bad'); vibrate(30); toast(`${fixedN ? `필기 재확인으로 ${fixedN}개 보정 · ` : ''}다시 풀어 볼 문제 ${ns.bad}개! ✗를 눌러 지우고 다시 적어요`, 'Thinking face', 3600); }
    else if (ns.pass && ns.todo > 0) { sfx('good'); vibrate(15); toast(`입력한 ${ns.ok}문제 모두 맞음! 아직 안 푼 ${ns.todo}문제가 남아 있어요`, 'Memo', 3600); }
    else if (ns.pass) { sfx('good'); vibrate(15); toast(fixedN ? `필기 재확인으로 ${fixedN}개 보정 · 모든 문제 통과!` : '모든 문제 통과! 숙제 완료를 눌러요', 'Party popper'); }
    setBusy(false);
  }
  const dadable = (it) => { const c = q[it.key] || {}; return !(c.st === 'ok' || c.st === 'lock' || c.st === 'chk'); };
  function saveDad() {
    const mk = Object.fromEntries(Object.entries(marks).filter(([, v]) => v === 'ok' || v === 'bad'));
    if (!Object.keys(mk).length) return toast('아빠가 채점한 문제에 ○ 또는 ✗를 눌러 주세요', 'Thinking face');
    const nq = OC.dadRound(sheet, q, mk, rng, MX);
    setQ(nq); setMarks({});
    OC.saveRound(kid.id, date, task, sheet, nq, rng, { ord: ordRef.current });
    const ns = OC.summary(sheet, nq, rng);
    if (ns.bad) { sfx('bad'); vibrate(30); toast(`틀린 문제 ${ns.bad}개! 책에서 다시 풀고 아빠께 다시 채점받아서 넣어요`, 'Thinking face', 3600); }
    else if (ns.pass) { sfx('good'); vibrate(15); toast('아빠 채점을 다 넣었어요. 숙제 완료를 눌러요', 'Party popper'); }
    else toast('넣었어요', 'Memo');
  }
  // ○ 맞음 · ✗ 틀림 버튼 (한 번 더 누르면 취소)
  const dadBtns = (it) => { const m = marks[it.key]; const c = q[it.key] || {}; const set = (v) => { sfx('tap'); setMarks((o) => ({ ...o, [it.key]: m === v ? '' : v })); };
    return html`<div class="row" style="gap:6px;align-items:center;margin-left:auto">
      ${c.st === 'bad' && html`<span class="tiny bold" style="color:#BE123C;white-space:nowrap">틀렸던 문제 · 기회 ${OC.leftOf(c, MX)}</span>`}
      <button class="btn sm" style=${'height:40px;min-width:72px;font-size:17px;' + (m === 'ok' ? 'background:#15803D;color:#fff;border-color:#15803D' : 'color:#15803D')} onClick=${() => set('ok')}>○ 맞음</button>
      <button class="btn sm" style=${'height:40px;min-width:72px;font-size:17px;' + (m === 'bad' ? 'background:#BE123C;color:#fff;border-color:#BE123C' : 'color:#BE123C')} onClick=${() => set('bad')}>✗ 틀림</button>
    </div>`; };
  const holdTag = (it) => { const c = q[it.key] || {}; return c.st ? html`<span class="tiny bold" style=${`white-space:nowrap;color:${(ST_UI[c.st] || {}).c || 'var(--muted)'}`}>${c.st === 'ok' ? '✓ 맞음' : c.st === 'bad' ? '틀림 · 다시 풀기' : '아빠 확인'}</span>` : ''; };
  function doFinish() {
    const r = OC.passCheck(kid.id, date, task, sheet, q, rng);
    onPass(r);
  }
  function finish() {
    // 적어 놓고 채점 안 한 답이 있으면 먼저 채점 · 안 푼 문제가 있으면 번호 목록과 함께 확인 팝업
    const pend = sheet.blocks.flatMap((b) => shown(b)).filter((it) => !it.hold && !((q[it.key] || {}).st === 'ok' || (q[it.key] || {}).st === 'lock' || (q[it.key] || {}).st === 'chk') && (inp[it.key] || []).some(filled) && JSON.stringify(inp[it.key]) !== JSON.stringify((q[it.key] || {}).i));
    if (pend.length) { sfx('bad'); return toast(`적어 놓은 답을 먼저 채점해요: ${pend.map(OC.nm).join(', ')}`, 'Thinking face', 3200); }
    const todoList = sheet.blocks.flatMap((b) => shown(b)).filter((it) => !it.hold && !((q[it.key] || {}).n));
    if (todoList.length) { sfx('bad'); vibrate(25); setTodoConfirm(todoList); return; }
    doFinish();
  }
  const box1 = (it, i, c, m, s, done, ph = '', w = '100%') => { const k = `${it.key}|${i}|${c}|${s}`; return html`<input class="input" data-k=${k} data-kind=${m.kind} data-ko=${m.ko ? '1' : '0'} data-al=${m.al ? '1' : '0'} inputmode=${pen ? 'none' : m.kind === 'text' ? 'text' : 'numeric'} placeholder=${done ? '' : ph}
      style=${`height:${m.kind === 'text' ? 46 : 42}px;padding:0 6px;font-size:21px;width:${w};min-width:0;text-align:${m.kind === 'text' ? 'left' : 'center'}` + (pen && fk === k && !done ? ';outline:3px solid #60A5FA;outline-offset:1px' : '')} disabled=${done} autocomplete="off" autocapitalize="off" spellcheck="false"
      value=${subVal(it.key, i, c, m.kind, s)} onFocus=${(e) => { focus.current = addr(e.target); setFk(k); }}
      onInput=${(e) => setSub(it.key, i, c, m.kind, s, e.target.value)} />`; };
  // 칸 하나 (모양별): 대분수 □ □/□ · 분수 □/□ · 부등호 버튼 · 좌표 ( □ , □ ) · 글자
  const cellBox = (it, i, c, m0, done) => {
    // 답 모양 힌트 끔: 모든 칸이 같은 수식 칸 (분수·대분수·좌표 칸, 부등호 버튼, 안내 글자 없음)
    if (neutral) {
      const m = { ...m0, kind: 'text', hint: '', ko: false, al: lv >= 3 };
      const k = `${it.key}|${i}|${c}|0`;
      if (!ml) return box1(it, i, c, m, 0, done, '');
      return html`<${MathCell} k=${k} value=${cellsVal(it.key, i)[c] || ''} done=${done} active=${fk === k}
        onChange=${(v) => setSub(it.key, i, c, 'text', 0, v)} onFocus=${(el) => { focus.current = addr(el); setFk(el.dataset.k + (el.tagName === 'INPUT' ? '|t' : '')); }} />`;
    }
    const m = m0;
    const bar = html`<div style="height:2px;background:#334155;border-radius:2px;margin:2px 0"></div>`;
    const frac = (s0) => html`<div class="stack" style="width:60px;gap:0">${box1(it, i, c, m, s0, done, '', '60px')}${bar}${box1(it, i, c, m, s0 + 1, done, '', '60px')}</div>`;
    if (m.kind === 'mixed') return html`<div class="row" style="gap:3px;align-items:center">${box1(it, i, c, m, 0, done, '', '55px')}${frac(1)}</div>`;
    if (m.kind === 'frac') return frac(0);
    if (m.kind === 'coord') return html`<div class="row" style="gap:2px;align-items:center"><b>(</b>${box1(it, i, c, m, 0, done, 'x', '62px')}<b>,</b>${box1(it, i, c, m, 1, done, 'y', '62px')}<b>)</b></div>`;
    if (m.kind === 'sign') { const cur = cellsVal(it.key, i)[c] || ''; return html`<div class="row" style="gap:3px">${['<', '=', '>'].map((g) => html`<button key=${g} class=${'btn sm' + (cur === g ? ' primary' : '')} style="height:44px;min-width:50px;font-size:23px;padding:0" disabled=${done} onPointerDown=${(e) => e.preventDefault()} onClick=${() => setSub(it.key, i, c, 'sign', 0, cur === g ? '' : g)}>${g}</button>`)}</div>`; }
    if (m.kind === 'num') return box1(it, i, c, m, 0, done, m.hint, '94px');
    return box1(it, i, c, m, 0, done, m.hint);
  };
  // '칸 더' 문제: 아이가 늘린 만큼(적은 값 수와 늘린 칸 수 중 큰 쪽) 같은 모양 칸을 보여 줌
  const [more, setMore] = useState({});
  const cellList = (it, i, p) => { if (!p.more) return p.cells; const n = Math.min(12, Math.max(1, cellsVal(it.key, i).length, more[it.key + '|' + i] || 1)); return Array.from({ length: n }, () => p.cells[0]); };
  function addCell(it, i, p) { sfx('tap'); const n = cellList(it, i, p).length + 1; setMore((o) => ({ ...o, [it.key + '|' + i]: n })); setTimeout(() => { const el = fields().find((x) => x.dataset.k.startsWith(`${it.key}|${i}|${n - 1}|`)); if (el) pickField(el); }, 60); }
  const partInputs = (it, i, p, done) => html`<div class="stack" style="gap:2px;width:100%;min-width:0">${p.head ? html`<span class="tiny muted">${p.head}</span>` : ''}
      <div class="row wrap" style="gap:6px;align-items:center">${cellList(it, i, p).map((m, c, arr) => html`<div key=${c} class="row" style=${`gap:3px;align-items:center;${neutral || m.kind === 'text' ? (arr.length > 1 ? 'flex:1 1 90px;min-width:80px;max-width:210px' : 'flex:1 1 156px') : 'flex:none'}`}>${m.lab ? html`<span class="tiny bold" style="white-space:nowrap">${m.lab}${m.sep === '=' ? ' =' : ''}</span>` : ''}${cellBox(it, i, c, m, done)}</div>`)}${p.more && !done && cellList(it, i, p).length < 12 ? html`<button class="btn sm" style="height:40px;padding:0 10px;white-space:nowrap" onPointerDown=${(e) => e.preventDefault()} onClick=${() => addCell(it, i, p)}>+ 칸 더</button>` : ''}</div>${p.more && !done ? html`<span class="tiny muted">답이 여러 개면 [+ 칸 더]를 눌러 한 칸에 하나씩</span>` : ''}</div>`;
  // 문제 번호표에서 누르면 그 문제로 이동
  function jump(it) {
    const el = box.current && box.current.querySelector(`[data-q="${it.key}"]`);
    if (!el) return;
    try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (_) {}
    const f = [...el.querySelectorAll('[data-k]:not([data-off]):not(:disabled)')].find((x) => !x.value.trim());
    if (f) setTimeout(() => pickField(f), 250);
  }
  // ✗: 틀린 답 지우고 그 문제 칸 열기 → 첫 칸으로
  function reset(it) {
    sfx('tap');
    setInp((o) => ({ ...o, [it.key]: [] }));
    setReopen((r) => ({ ...r, [it.key]: true }));
    setTimeout(() => { const el = fields().find((x) => x.dataset.k.startsWith(it.key + '|')); if (el) pickField(el); }, 60);
  }
  const stOf = (it) => {
    const c = q[it.key] || {};
    const ax = !c.st && aiK[it.key] ? AI_UI[aiK[it.key]] : null;
    const ui = ST_UI[c.st] || ax || null;
    const open = c.st === 'bad' && !!reopen[it.key];
    const done = c.st === 'ok' || c.st === 'lock' || c.st === 'chk' || (c.st === 'bad' && !open);
    const left = OC.leftOf(c, MX);
    // 틀린 문제: ✗ 버튼을 누르면 답을 지우고 다시 적을 수 있음 (누르기 전에는 잠겨 있어서 채점을 또 눌러도 기회가 안 줄어요)
    const tag = ax ? html`<span class="tiny bold" style=${`text-align:right;white-space:nowrap;color:${ax.c}`}>${ax.t}</span>`
      : c.st === 'bad' && !open
      ? html`<button class="btn sm" title="지우고 다시 적기" style=${`height:32px;padding:0 8px;white-space:nowrap;color:${ui.c};border-color:${ui.c}66;background:#fff`} onClick=${() => reset(it)}><b style="font-size:16px">✗</b> 다시 · 기회 ${left}</button>`
      : html`<span class="tiny bold" style=${`min-width:54px;text-align:right;color:${ui ? ui.c : 'var(--muted)'}`}>${ui ? (c.st === 'bad' ? `다시 적기 · 기회 ${left}` : c.st === 'ok' ? '✓ 맞음' : '아빠 확인') : ''}</span>`;
    return { c, ui, done, tag };
  };
  const row = (it) => {
    const { ui, done, tag } = stOf(it);
    return html`<div key=${it.key} data-q=${it.key} class="kq-qc" style=${`display:flex;align-items:center;gap:6px;padding:6px 8px;border-radius:10px;border:1px solid ${ui ? ui.c + '33' : 'var(--line)'};background:${ui ? ui.bg : '#fff'}` + (wideOf([it]) > 6 ? ';grid-column:1/-1' : wideOf([it]) > 3.5 ? ';grid-column:span 2' : '')}>
      <b class="small" style="min-width:34px">${it.no}번</b>
      ${dad && dadable(it) ? html`<span class="tiny muted grow">${it.hold ? `풀이 보고 아빠가 채점 (${it.why})` : '아빠가 책에 채점한 대로'}</span>${dadBtns(it)}`
        : it.hold ? html`<span class="tiny muted grow">아빠가 채점 (${it.why})</span>${holdTag(it)}`
        : html`<div class="grow row wrap" style="gap:4px;min-width:0">${it.parts.map((p, i) => p.hold ? html`<span key=${i} class="tiny muted">${p.lab} 아빠</span>`
          : html`<div key=${i} class="row" style="gap:3px;flex:1 1 90px;min-width:80px">${p.lab && html`<span class="tiny bold">${p.lab}</span>`}
            ${partInputs(it, i, p, done)}</div>`)}</div>
          ${tag}`}
    </div>`;
  };
  // ①②처럼 나뉜 문제: 한 카드 안에서 칸마다 따로 맞음/틀림
  const WT = { mixed: 2.2, frac: 1.4, coord: 2, sign: 2.4, num: 1.2, text: 2 };
  const wideOf = (its) => its.reduce((n, it) => Math.max(n, ...it.parts.map((p) => (p.cells ? p.cells.reduce((w, m) => w + (neutral ? 2 : WT[m.kind] || 2), 0) : 1))), 1);
  const groupCard = (its) => html`<div key=${its[0].key} class="kq-qc" style=${'display:flex;gap:6px;padding:6px 8px;border-radius:10px;border:1px solid var(--line);background:#fff' + (wideOf(its) > 6 ? ';grid-column:1/-1' : wideOf(its) > 3.5 ? ';grid-column:span 2' : '')}>
      <b class="small" style="min-width:34px;padding-top:9px">${its[0].no}번</b>
      <div class="grow stack" style="gap:3px;min-width:0">${its.map((it) => { const { ui, done, tag } = stOf(it); return html`<div key=${it.key} data-q=${it.key} class="row" style=${`gap:4px;align-items:center;padding:2px 4px;border-radius:8px;background:${ui ? ui.bg : 'transparent'}`}>
        <span class="tiny bold" style="min-width:22px">${it.sub}</span>
        ${dad && dadable(it) ? html`<span class="tiny muted grow">${it.hold ? `아빠가 채점 (${it.why})` : ''}</span>${dadBtns(it)}` : it.hold ? html`<span class="tiny muted grow">아빠가 채점 (${it.why})</span>${holdTag(it)}` : html`<div class="grow" style="min-width:0">${partInputs(it, 0, it.parts[0], done)}</div>${tag}`}
      </div>`; })}</div>
    </div>`;
  const groupsOf = (list) => list.reduce((g, it) => { const l = g[g.length - 1]; if (it.sub && l && l[0].sub && l[0].no === it.no) l.push(it); else g.push([it]); return g; }, []);
  return html`<${Modal} title="채점" icon="Memo" wide=${true} keep=${true} onClose=${closeSafe}>
    <div class="stack" style="gap:10px" ref=${box}>
      <div class="small"><b>${task.title}</b> <span class="muted">${sheet.book}</span></div>
      ${sheet.missingPages && sheet.missingPages.length > 0 && html`<div class="tip small" style="background:#FFFBEB;border-color:#FDE68A"><${Emo} name="Warning" size=${20} /><div><b>${sheet.missingPages.join(', ')}쪽</b>은 정답표가 아직 없어 채점 목록에 나오지 않아요. 이 쪽들은 책에 풀고 부모님께 채점받아요.</div></div>`}
      <div class="tip small"><${Emo} name="Light bulb" size=${20} /><div>책에 푼 답을 그대로 적고 <b>채점</b>을 눌러요. 모두 맞으면 <b>숙제 완료</b>를 눌러요. 틀린 문제는 다시 풀어서 고쳐 적어요. <b>정답은 보여주지 않아요.</b> 채점하면 칸이 잠겨요. 틀린 문제는 <b>✗</b>를 눌러 지우고 다시 적어요. ${MX ? `같은 문제를 ${MX}번 틀리면 아빠가 봐요.` : ''}
        <div class="tiny muted" style="margin-top:4px">${neutral ? '칸마다 답 하나씩 · 분수·대분수·√·제곱은 아래 수식 버튼으로 만들어요 · 한글 답은 [가 한글] · ①은 1, ㉠은 ㄱ · 단위가 있는 답은 단위 버튼으로 단위까지 적어야 맞아요 · 안 푼 문제는 비워 둬요' : '칸마다 답 하나씩 · 분수는 책처럼 분자·분모 칸에 따로 · 부등호는 버튼으로 · ①은 1, ㉠은 ㄱ · 단위가 있는 답은 단위까지 적어야 맞아요 · 안 푼 문제는 비워 둬요'}</div></div></div>
      ${dad && html`<div class="row wrap" style="gap:8px;align-items:center;padding:10px 12px;border:2px solid #15803D;border-radius:12px;background:#F0FDF4">
        <${Emo} name="Memo" size=${22} /><div class="grow small" style="min-width:200px"><b>아빠가 책에 채점한 대로 넣어요.</b> 문제마다 <b style="color:#15803D">○ 맞음</b> 또는 <b style="color:#BE123C">✗ 틀림</b>을 누르고 <b>아빠 채점 저장</b>을 눌러요. 틀린 문제는 오답노트에 들어가고, 다시 풀어서 아빠께 채점받은 뒤 또 넣어요.</div>
        <button class="btn sm" onClick=${() => { setDad(false); setMarks({}); }}>답 입력으로 돌아가기</button></div>`}
      ${!dad && ai && ai.on && html`<div class="row wrap" style="gap:8px;align-items:center;padding:8px 10px;border:1.5px dashed #F59E0B;border-radius:12px;background:#FFFBEB">
        <label class=${'btn primary' + (aiBusy ? ' disabled' : '')} style="cursor:pointer"><${Icon} name="camera" size=${18} />${aiBusy || (Object.values(aiK || {}).includes('read') ? '다음 쪽 찍기' : '사진 찍어서 답 읽기')}
          <input ref=${fileRef} type="file" accept="image/*" class="sr" disabled=${!!aiBusy} onChange=${async (e) => { const inpEl = e.target; const f = [...(inpEl.files || [])]; try { await readPhotos(f); } finally { try { inpEl.value = ''; } catch (_) {} } }} />
        </label>
        <span class="tiny muted grow" style="min-width:200px">책 한 쪽을 밝고 크게 찍거나 사진 보관함에서 골라요. 숙제가 여러 쪽이면 <b>한 쪽 읽고 나서 다시 눌러</b> 다음 쪽을 찍어요. 읽은 답은 노란 칸에 들어가요.</span>
      </div>`}
      <div class="row wrap" style="gap:4px;align-items:center;position:sticky;top:-24px;z-index:3;background:#fff;padding:6px 0;border-bottom:1px solid var(--line)">
        ${!dad && ai && ai.on && html`<label class=${'btn sm primary' + (aiBusy ? ' disabled' : '')} style="height:30px;padding:0 10px;font-weight:800;cursor:pointer" title="사진 찍어서 답 읽기 (스크롤해도 늘 보여요)"><${Icon} name="camera" size=${15} />${aiBusy ? '읽는 중…' : Object.values(aiK || {}).some((v) => v === 'read' || v === 'guess') ? '다음 쪽 찍기' : '사진 찍기'}<input type="file" accept="image/*" class="sr" disabled=${!!aiBusy} onChange=${async (e) => { const inpEl = e.target; const f = [...(inpEl.files || [])]; try { await readPhotos(f); } finally { try { inpEl.value = ''; } catch (_) {} } }} /></label>`}
        <span class="tiny muted">오늘 문제 ${sheet.blocks.reduce((n, b) => n + shown(b).length, 0)}칸 · 눌러서 이동</span>
        ${sheet.blocks.flatMap((b) => shown(b)).map((it) => { const c = q[it.key] || {}; const ui = ST_UI[c.st]; const has = (inp[it.key] || []).some(filled); return html`<button key=${it.key} class="btn sm" style=${`height:30px;padding:0 8px;font-weight:700;color:${ui ? ui.c : it.hold ? '#9A6100' : '#334155'};background:${ui ? ui.bg : it.hold ? '#FFFBEB' : has ? '#EEF2FF' : '#fff'};border-color:${ui ? ui.c + '55' : 'var(--line)'}`} onClick=${() => jump(it)}>${it.no}${it.sub || ''}${c.st === 'ok' ? ' ✓' : c.st === 'bad' ? ' ✗' : it.hold ? ' 아빠' : ''}</button>`; })}
      </div>
      ${sheet.blocks.map((b) => html`<div key=${b.from} class="stack" style="gap:6px">
        <div class="row wrap" style="gap:8px;align-items:center"><b class="small">${b.label}</b>
          ${b.wide && html`<span class="tiny muted">오늘 푼 번호:</span>
            <select class="select" style="height:32px;width:auto" value=${rng[b.from][0]} onChange=${(e) => setRng((r) => ({ ...r, [b.from]: [Number(e.target.value), Math.max(Number(e.target.value), r[b.from][1])] }))}>${b.qs.map((x, i) => html`<option value=${i}>${OC.nm(x)}</option>`)}</select>
            <span class="tiny">~</span>
            <select class="select" style="height:32px;width:auto" value=${rng[b.from][1]} onChange=${(e) => setRng((r) => ({ ...r, [b.from]: [Math.min(Number(e.target.value), r[b.from][0]), Number(e.target.value)] }))}>${b.qs.map((x, i) => html`<option value=${i}>${OC.nm(x)}</option>`)}</select>`}
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(min(320px,100%),1fr));gap:6px">${groupsOf(shown(b)).map((g) => (g[0].sub ? groupCard(g) : row(g[0])))}</div>
      </div>`)}
      <div class="stack" style="gap:8px;position:sticky;bottom:-24px;background:#fff;padding:10px 0 14px;margin-bottom:-14px;border-top:1px solid var(--line);z-index:2">
        ${!dad && html`<div class="row" style="gap:6px;align-items:center"><button class="btn sm" style=${'height:32px;padding:0 10px;' + (pen ? 'background:#EEF2FF;color:#3730A3' : '')} onPointerDown=${(e) => e.preventDefault()} onClick=${togglePen}><${Icon} name=${pen ? 'pencil' : 'square-pen'} size=${16} />${pen ? (neutral ? '손글씨로 적는 중 · 버튼으로 바꾸기' : '손글씨로 적는 중 · 키보드로 바꾸기') : neutral ? '버튼으로 적는 중 · 손글씨로 바꾸기' : '키보드로 적는 중 · 손글씨로 바꾸기'}</button>${pen ? html`<span class="tiny muted">파란 테두리 칸에 들어가요. 칸을 눌러서 바꿔요</span>` : ''}</div>`}
        ${pen && !dad && html`<${InkPad} onText=${penText} onKey=${penKey} height=${120} autoKo=${!neutral && !!(focus.current && focus.current.ko)} al=${neutral ? lv >= 3 : !!(focus.current && focus.current.al)} k=${fk} />`}
        ${!dad && neutral && html`<${MathKb} level=${lv} setLevel=${setLevel} pen=${pen} onAct=${kbAct} onKey=${kbKey} koOn=${!!(focus.current && focus.current.el && focus.current.el.dataset.tx)} />`}
        ${!dad && !neutral && html`<div class="row wrap" style="gap:4px">${SYMS.map((ch) => html`<button key=${ch} class="btn sm" style="height:32px;min-width:36px;padding:0 8px" onPointerDown=${(e) => e.preventDefault()} onClick=${() => addSym(ch)}>${ch}</button>`)}</div>`}
        ${graded && html`<div class="small">맞음 <b>${s.ok}</b> · 다시 풀기 <b style="color:#BE123C">${s.bad}</b>${s.lock + s.chk ? html` · 아빠 확인 <b>${s.lock + s.chk}</b>` : ''}${s.hold ? html` · 아빠가 채점 ${s.hold}` : ''}${s.todo ? html` · 안 푼 문제 ${s.todo}` : ''}</div>`}
        <div class="row wrap" style="gap:8px;justify-content:flex-end">
          ${!dad && html`<button class="btn sm" style="margin-right:auto;color:#15803D;border-color:#15803D66" onClick=${() => { setDad(true); setMarks({}); }}>✓ 아빠가 책에 채점했어요 (○/✗ 넣기)</button>`}
          ${!graded && !dad && html`<button class="btn sm" style="opacity:.8" onClick=${() => { if (confirm('답을 입력하지 않고 완료할까요? 아빠가 채점해요.')) onSkip(); }}>답 입력 안 하고 완료 (아빠가 채점)</button>`}
          ${/* 한 번 채점한 뒤에는 늘 '부분 채점': 새로 적은 답과 ✗로 다시 연 답만 채점 (잠긴 틀린 문제는 빼고) */ ''}
          ${dad ? html`${s.pass && !s.bad && html`<button class="btn" onClick=${finish}><${Icon} name="check" size=${18} />숙제 완료!</button>`}<button class="btn primary lg" onClick=${saveDad}><${Icon} name="circle-check" size=${20} />아빠 채점 저장</button>`
            : s.pass && !s.bad ? (s.todo > 0
              ? html`<button class="btn" onClick=${finish}><${Icon} name="check" size=${18} />숙제 완료</button><button class="btn primary lg" disabled=${busy} onClick=${grade}><${Icon} name="circle-check" size=${20} />부분 채점</button>`
              : html`<button class="btn" disabled=${busy} onClick=${grade}>부분 채점</button><button class="btn primary lg" onClick=${finish}><${Icon} name="check" size=${20} />숙제 완료!</button>`)
            : graded ? html`<button class="btn primary lg" disabled=${busy} onClick=${grade}><${Icon} name="circle-check" size=${20} />부분 채점</button>`
            : html`<button class="btn primary lg" disabled=${busy} onClick=${grade}><${Icon} name="circle-check" size=${20} />채점</button>`}
        </div>
      </div>
    </div>
    ${todoConfirm && html`<${Modal} title="아직 안 푼 문제가 있어요!" icon="Warning" onClose=${() => setTodoConfirm(null)}>
      <div class="stack" style="gap:12px">
        <div class="tip" style="background:#FFFBEB"><${Emo} name="Eyes" size=${24} /><div>아직 답을 안 적은 문제가 <b>${todoConfirm.length}개</b> 남아 있어요. 정말 이대로 숙제를 끝낼까요?</div></div>
        <div class="small" style="padding:10px 12px;border-radius:12px;background:var(--surface-2);line-height:1.6"><b>안 푼 문제:</b> ${todoConfirm.map(OC.nm).join(', ')}</div>
        <div class="row wrap" style="gap:8px;justify-content:flex-end">
          <button class="btn" style="color:#B45309" onClick=${() => { setTodoConfirm(null); doFinish(); }}>그래도 숙제 완료</button>
          <button class="btn primary lg grow" onClick=${() => { const first = todoConfirm[0]; setTodoConfirm(null); if (first) jump(first); }}>돌아가서 마저 풀기</button>
        </div>
      </div>
    <//>`}
  <//>`;
}

// 통과 후: 처음 틀린 문제를 쪽 사진에서 고르기 (사진이 있을 때)
export function OatPickAfter({ kid, date, task, wrong, onClose }) {
  const pages = O.pagesFor(kid, date, task.id);
  const [pg, setPg] = useState(pages.length === 1 ? pages[0] : null);
  const one = wrong.filter((w, i, a) => a.findIndex((x) => x.no === w.no && x.page === w.page) === i); // ①② 둘 다 틀려도 한 문제
  if (pg) return html`<${OatPicker} kid=${kid} page=${pg} by=${kid.id} hint=${one} onClose=${onClose} />`;
  return html`<${Modal} title="틀렸던 문제 사진 붙이기" icon="Memo" onClose=${onClose}>
    <div class="stack" style="gap:10px">
      <div class="small">처음에 틀린 문제: <b>${wrong.map((w) => `${w.no}번${w.sub ? ' ' + w.sub : ''}`).join(', ')}</b></div>
      <div class="tiny muted">오답노트에는 벌써 들어갔어요. 사진을 골라서 그 문제를 네모로 감싸면 문제 그림도 같이 들어가요</div>
      ${pages.map((p) => html`<button key=${p.id} class="list-row" style="text-align:left;width:100%" onClick=${() => setPg(p)}><${Icon} name="image" size=${18} /><div class="grow small">${p.title}</div></button>`)}
      <button class="btn" onClick=${onClose}>나중에 할게요</button>
    </div>
  <//>`;
}

// ---------- 아이: 아빠가 표시한 문제 다시 풀기 ----------
export function OatFixModal({ kid, c, onClose }) {
  return html`<${Modal} title="아빠가 표시한 문제" icon="Memo" onClose=${onClose}>
    <div class="stack" style="gap:12px">
      <div class="small"><b>${md(c.date)} ${c.title}</b></div>
      <div class="tip"><${Emo} name="Pencil" size=${22} /><div>틀린 문제: <b>${c.fix || '아빠께 여쭤봐요'}</b><br />책에서 다시 풀고 아래 버튼을 눌러요. 아빠가 확인해요.</div></div>
      <button class="btn primary lg block" onClick=${() => { OC.kidRedo(kid.id, c.date, c.taskId); sfx('good'); toast('아빠께 확인을 부탁했어요', 'Memo'); onClose(); }}><${Icon} name="check" size=${20} />다시 풀었어요</button>
    </div>
  <//>`;
}

export function OatFixStrip({ kid }) {
  const [open, setOpen] = useState(null);
  const list = OC.kidFixList(kid);
  if (!list.length) return null;
  return html`<section class="card tight" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;flex:none;border:1.5px solid #FDA4AF">
    <${Emo} name="Pencil" size=${26} /><div class="grow" style="min-width:0"><b>아빠가 표시한 문제 다시 풀기</b><div class="tiny muted">다시 풀어야 수학 잠금이 풀려요</div></div>
    <div class="row wrap" style="gap:6px">${list.map((c) => html`<button key=${c.date + c.taskId} class="btn sm primary" onClick=${() => setOpen(c)}>${md(c.date)} ${c.title}</button>`)}</div>
    ${open && html`<${OatFixModal} kid=${kid} c=${open} onClose=${() => setOpen(null)} />`}
  </section>`;
}

// ---------- 부모: 답 입력 채점 확인 ----------
function useSheet(kid, c) {
  const [sh, setSh] = useState(undefined);
  useEffect(() => {
    let on = true;
    const t = (((kid.tasks || {})[c.date] || {})[c.taskId]) || { title: c.title, subject: '수학' };
    OC.sheetFor({ ...t, id: c.taskId }).then((v) => on && setSh(v || null)).catch(() => on && setSh(null));
    return () => { on = false; };
  }, [c.date, c.taskId]);
  return sh;
}

function CheckCard({ kid, c }) {
  const sh = useSheet(kid, c);
  const [fix, setFix] = useState(c.fix || '');
  const q = c.q || {};
  const qs = sh ? OC.allQs(sh, OC.fixRng(sh, c.rng)) : [];
  const look = qs.filter((it) => q[it.key] && (q[it.key].st === 'chk' || q[it.key].st === 'lock'));
  const holds = qs.filter((it) => it.hold);
  const firstWrong = (c.wrong || []).map((w) => `${w.no}번${w.sub ? ' ' + w.sub : ''}`).join(', ');
  return html`<div class="card flat" style="padding:12px">
    <div class="row wrap" style="gap:6px;align-items:center"><b class="small grow">${md(c.date)} ${c.title}</b>
      ${c.status === 'skip' && html`<span class="badge warn">답 입력 안 함</span>`}
      ${c.status === 'redo' && html`<span class="badge accent">다시 풀었어요 · 확인해 주세요</span>`}
      ${c.status === 'pass' && html`<span class="badge good">답 입력 통과</span>`}</div>
    ${c.status === 'pass' && html`<div class="tiny muted" style="margin-top:4px">맞음 ${(c.cnt || {}).ok || 0}${firstWrong ? ` · 처음 틀림(오늘 고침): ${firstWrong}` : ''}${(c.cnt || {}).todo ? ` · 안 푼 문제 ${(c.cnt || {}).todo}` : ''}${Object.values(q).some((v) => v && v.by === 'dad') ? ` · 아빠 채점(○/✗) 넣은 문제 ${Object.values(q).filter((v) => v && v.by === 'dad').length}` : ''}</div>`}
    ${look.length > 0 && html`<div class="stack" style="gap:4px;margin-top:8px"><b class="tiny">아빠 확인 (아이 답 ↔ 정답)</b>
      ${look.map((it) => html`<div key=${it.key} class="small">${OC.nm(it)} <span class="tiny muted">${q[it.key].st === 'lock' ? `${OC.usedOf(q[it.key])}번 틀림` : '모양이 달라요'}</span>: <b>${(q[it.key].i || []).map((v) => (Array.isArray(v) ? v.join(', ') : v)).filter(Boolean).join(' / ') || '-'}</b> ↔ <b>${it.ans}</b></div>`)}</div>`}
    ${holds.length > 0 && c.status !== 'skip' && html`<div class="tiny" style="margin-top:6px">책에서 확인: ${holds.map((it) => `${OC.nm(it)}(${it.why})`).join(', ')}</div>`}
    ${sh === undefined && html`<div class="tiny muted" style="margin-top:6px">정답표 확인 중…</div>`}
    ${(c.status === 'skip' || c.status === 'redo') ? html`<div class="stack" style="gap:6px;margin-top:10px">
        ${c.status === 'redo' && c.fix && html`<div class="tiny">표시했던 문제: <b>${c.fix}</b></div>`}
        <div class="row wrap" style="gap:6px;align-items:center">
          <input class="input" style="height:36px;flex:1 1 160px" placeholder="틀린 번호 (예: 3, 7, 12)" value=${fix} onInput=${(e) => setFix(e.target.value)} />
          <button class="btn" style="color:#BE123C" onClick=${() => { if (!fix.trim()) return toast('틀린 번호를 적어 주세요', 'Thinking face'); OC.parentFix(kid.id, c.date, c.taskId, fix); toast('아이에게 다시 풀기로 보냈어요', 'Memo'); }}><${Icon} name="x" size=${16} />다시 풀게 하기</button>
          <button class="btn primary" onClick=${() => { OC.parentClose(kid.id, c.date, c.taskId); sfx('good'); toast('확인 완료', 'Party popper'); }}><${Icon} name="check" size=${16} />${c.status === 'redo' ? '확인 완료' : '다 맞았어요'}</button>
        </div></div>`
      : html`<div class="row wrap" style="gap:6px;justify-content:flex-end;margin-top:8px">
          <button class="btn sm" style="color:#B45309;border-color:#F59E0B66" onClick=${() => { if (confirm(`${md(c.date)} ${c.title} 완료를 취소하고 다시 채점할 수 있게 열까요? (이미 맞은 답은 그대로 남아요)`)) { OC.parentReopen(kid.id, c.date, c.taskId); toast('완료를 취소하고 다시 채점할 수 있게 열었어요', 'Memo'); } }}><${Icon} name="rotate-ccw" size=${15} />완료 취소 · 다시 채점</button>
          <button class="btn sm primary" onClick=${() => { OC.parentAck(kid.id, c.date, c.taskId); toast('확인했어요', 'Memo'); }}><${Icon} name="check" size=${16} />확인했어요</button>
        </div>`}
  </div>`;
}

export function OatCheckAdmin({ kid }) {
  const list = OC.parentList(kid);
  const fixing = OC.kidFixList(kid);
  const on = OC.ansOn(kid);
  return html`<section class="card">
    <div class="card-h"><${Icon} name="list-checks" /><div class="grow"><h2>답 입력 채점 확인 ${list.length}개</h2><div class="muted small">아이가 숙제를 끝낼 때 답을 입력하면 바로 채점돼요. 정답표가 없는 숙제는 예전처럼 완료돼요.</div></div></div>
    <label class="row small" style="margin-bottom:8px"><input type="checkbox" checked=${on} onChange=${(e) => OC.setAnsOn(kid.id, e.target.checked)} />수학 숙제 완료할 때 답 입력하고 바로 채점</label>
    ${on && html`<div class="stack" style="gap:6px;margin-bottom:10px;padding:8px 10px;border:1px solid var(--line);border-radius:10px">
      <label class="row small" style="gap:6px"><input type="checkbox" checked=${OC.shapeOn(kid)} onChange=${(e) => OC.setShape(kid.id, e.target.checked)} />답 모양 힌트 보여 주기 <span class="tiny muted">(분수·대분수·좌표 칸, 부등호 버튼. 끄면 모든 칸이 같은 수식 칸이고 아이가 버튼으로 분수·√를 만들어요)</span></label>
      ${!OC.shapeOn(kid) && html`<div class="row wrap small" style="gap:6px;align-items:center">수식 버튼 단계 ${[1, 2, 3].map((n) => html`<button key=${n} class=${'btn sm' + (OC.kbLevel(kid) === n ? ' primary' : '')} style="height:30px;min-width:34px;padding:0 8px" onClick=${() => OC.setKbLevel(kid.id, n)}>${n}</button>`)}
        <span class="tiny muted">1: 숫자·분수·대분수·부등호 · 2: + 괄호·쉼표·π·° · 3: + √·제곱·문자·±·≤≥. 아이도 채점 창에서 바꿀 수 있어요</span></div>`}
    </div>`}
    ${on && html`<div class="row wrap small" style="gap:6px;align-items:center;margin-bottom:10px"><b>채점 기회</b>${OC.TRY_CHOICES.map((n) => html`<button key=${n} class=${'btn sm' + (OC.triesOf(kid) === n ? ' primary' : '')} style="height:30px;min-width:40px;padding:0 8px" onClick=${() => { OC.setTries(kid.id, n); toast(`채점 기회: ${n ? n + '번' : '제한 없음'} (다음 숙제부터)`, 'Memo'); }}>${n ? n + '번' : '제한 없음'}</button>`)}<span class="tiny muted">같은 문제를 이만큼 틀리면 아빠 확인으로 넘어가요. 다음 숙제부터 적용 · 형식 실수, 같은 틀린 답 다시 채점, 사진 AI가 채운 답이 처음 틀린 것은 안 세요</span></div>`}
    ${list.length ? html`<div class="stack" style="gap:10px">${list.map((c) => html`<${CheckCard} key=${c.date + c.taskId} kid=${kid} c=${c} />`)}</div>` : html`<div class="muted small">없어요</div>`}
    ${fixing.length > 0 && html`<div class="tiny muted" style="margin-top:8px">아이가 다시 푸는 중: ${fixing.map((c) => `${md(c.date)} ${c.title} (${c.fix})`).join(' · ')}</div>`}
  </section>`;
}
