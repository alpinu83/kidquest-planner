// 답 입력 채점 화면: 아이 답 입력(OatAnswer) · 아빠가 표시한 문제(OatFixModal) · 부모 확인(OatCheckAdmin)
import { html, useState, useEffect, useRef, Icon, Emo, Modal, toast, celebrate } from './core.js';
import * as OC from '../oatcheck.js';
import * as O from '../oat.js';
import { sfx, vibrate } from '../util.js';
import { OatPicker } from './oat.js';

const md = (d) => (d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8))}` : '');
const SYMS = ['/', '와', '<', '>', '=', '≤', '≥', '²', '³', 'π', '√', '∠', '°', '±'];
const ST_UI = {
  ok: { c: '#15803D', bg: '#F0FDF4', t: '맞음' },
  bad: { c: '#BE123C', bg: '#FFF1F2', t: '다시' },
  lock: { c: '#9A6100', bg: '#FFFBEB', t: '아빠 확인' },
  chk: { c: '#9A6100', bg: '#FFFBEB', t: '아빠 확인' }
};

// ---------- 아이: 답 입력하고 채점 ----------
export function OatAnswer({ kid, date, task, sheet, onClose, onPass, onSkip }) {
  const saved = OC.checkOf(kid, date, task.id) || {};
  const [q, setQ] = useState(() => saved.q || {});
  const [inp, setInp] = useState(() => { const o = {}; for (const [k, v] of Object.entries(saved.q || {})) o[k] = (v && v.i) || []; return o; });
  const [rng, setRng] = useState(() => saved.rng || Object.fromEntries(sheet.blocks.map((b) => [b.from, [0, b.qs.length - 1]])));
  const [busy, setBusy] = useState(false);
  const focus = useRef(null); // { key, i, el }
  const s = OC.summary(sheet, q, rng);
  const graded = Object.values(q).some((v) => v && v.n);
  const shown = (b) => b.qs.filter((_, i) => i >= rng[b.from][0] && i <= rng[b.from][1]);

  function setVal(key, i, v) { setInp((o) => { const a = [...(o[key] || [])]; a[i] = v; return { ...o, [key]: a }; }); }
  function addSym(ch) {
    const f = focus.current;
    if (!f || !f.el) return toast('먼저 답 칸을 눌러 주세요', 'Thinking face');
    const el = f.el; const v = el.value || '';
    const a = el.selectionStart ?? v.length, b = el.selectionEnd ?? v.length;
    const ins = ch === '와' ? '와 ' : ch;
    const nv = v.slice(0, a) + ins + v.slice(b);
    setVal(f.key, f.i, nv);
    requestAnimationFrame(() => { try { el.focus(); el.setSelectionRange(a + ins.length, a + ins.length); } catch (_) {} });
  }
  function grade() {
    // 범위 밖 문제는 비워서 채점 (안 푼 문제)
    const use = {};
    for (const b of sheet.blocks) for (const it of shown(b)) use[it.key] = inp[it.key] || [];
    if (!Object.values(use).some((a) => a.some((v) => String(v || '').trim()))) return toast('푼 문제의 답을 먼저 적어 주세요', 'Thinking face');
    setBusy(true);
    const nq = OC.gradeRound(sheet, q, use, rng);
    setQ(nq);
    OC.saveRound(kid.id, date, task, sheet, nq, rng);
    const ns = OC.summary(sheet, nq, rng);
    if (ns.bad) { sfx('bad'); vibrate(30); toast(`다시 풀어 볼 문제 ${ns.bad}개! 고쳐 적고 다시 채점해요`, 'Thinking face', 3000); }
    else if (ns.pass) { sfx('good'); vibrate(15); toast('입력한 문제 모두 통과!', 'Party popper'); }
    setBusy(false);
  }
  function finish() {
    const r = OC.passCheck(kid.id, date, task, sheet, q, rng);
    onPass(r);
  }
  const row = (it) => {
    const c = q[it.key] || {};
    const ui = ST_UI[c.st] || null;
    const done = c.st === 'ok' || c.st === 'lock' || c.st === 'chk';
    const left = OC.MAX_TRIES - (Number(c.n) || 0);
    return html`<div key=${it.key} style=${`display:flex;align-items:center;gap:6px;padding:6px 8px;border-radius:10px;border:1px solid ${ui ? ui.c + '33' : 'var(--line)'};background:${ui ? ui.bg : '#fff'}`}>
      <b class="small" style="min-width:34px">${it.no}번</b>
      ${it.hold ? html`<span class="tiny muted grow">아빠가 채점 (${it.why})</span>`
        : html`<div class="grow row wrap" style="gap:4px;min-width:0">${it.parts.map((p, i) => p.hold ? html`<span key=${i} class="tiny muted">${p.lab} 아빠</span>`
          : html`<label key=${i} class="row" style="gap:3px;flex:1 1 90px;min-width:80px">${p.lab && html`<span class="tiny bold">${p.lab}</span>`}
            <input class="input" style="height:36px;padding:0 8px;font-size:16px;width:100%" disabled=${done} autocomplete="off" autocapitalize="off" spellcheck="false"
              value=${(inp[it.key] || [])[i] || ''} onFocus=${(e) => { focus.current = { key: it.key, i, el: e.target }; }}
              onInput=${(e) => setVal(it.key, i, e.target.value)} /></label>`)}</div>
          <span class="tiny bold" style=${`min-width:54px;text-align:right;color:${ui ? ui.c : 'var(--muted)'}`}>${ui ? (c.st === 'bad' ? `✗ 기회 ${left}` : c.st === 'ok' ? '✓ 맞음' : '아빠 확인') : ''}</span>`}
    </div>`;
  };
  return html`<${Modal} title="채점" icon="Memo" wide=${true} onClose=${onClose}>
    <div class="stack" style="gap:10px">
      <div class="small"><b>${task.title}</b> <span class="muted">${sheet.book}</span></div>
      <div class="tip small"><${Emo} name="Light bulb" size=${20} /><div>책에 푼 답을 그대로 적고 <b>채점</b>을 눌러요. 모두 맞으면 <b>숙제 완료</b>를 눌러요. 틀린 문제는 다시 풀어서 고쳐 적어요. <b>정답은 보여주지 않아요.</b> 같은 문제를 3번 틀리면 아빠가 봐요.
        <div class="tiny muted" style="margin-top:4px">분수 3/4 · 대분수 2와 3/4 · ①은 1, ㉠은 ㄱ · 답이 여러 개면 쉼표(,) · 단위는 안 써도 돼요 · 안 푼 문제는 비워 둬요</div></div></div>
      ${sheet.blocks.map((b) => html`<div key=${b.from} class="stack" style="gap:6px">
        <div class="row wrap" style="gap:8px;align-items:center"><b class="small">${b.label}</b>
          ${b.wide && html`<span class="tiny muted">오늘 푼 번호:</span>
            <select class="select" style="height:32px;width:auto" value=${rng[b.from][0]} onChange=${(e) => setRng((r) => ({ ...r, [b.from]: [Number(e.target.value), Math.max(Number(e.target.value), r[b.from][1])] }))}>${b.qs.map((x, i) => html`<option value=${i}>${x.no}번</option>`)}</select>
            <span class="tiny">~</span>
            <select class="select" style="height:32px;width:auto" value=${rng[b.from][1]} onChange=${(e) => setRng((r) => ({ ...r, [b.from]: [Math.min(Number(e.target.value), r[b.from][0]), Number(e.target.value)] }))}>${b.qs.map((x, i) => html`<option value=${i}>${x.no}번</option>`)}</select>`}
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:6px">${shown(b).map(row)}</div>
      </div>`)}
      <div class="stack" style="gap:8px;position:sticky;bottom:-24px;background:#fff;padding:10px 0 14px;margin-bottom:-14px;border-top:1px solid var(--line);z-index:2">
        <div class="row wrap" style="gap:4px">${SYMS.map((ch) => html`<button key=${ch} class="btn sm" style="height:32px;min-width:36px;padding:0 8px" onPointerDown=${(e) => e.preventDefault()} onClick=${() => addSym(ch)}>${ch}</button>`)}</div>
        ${graded && html`<div class="small">맞음 <b>${s.ok}</b> · 다시 풀기 <b style="color:#BE123C">${s.bad}</b>${s.lock + s.chk ? html` · 아빠 확인 <b>${s.lock + s.chk}</b>` : ''}${s.hold ? html` · 아빠가 채점 ${s.hold}` : ''}${s.todo ? html` · 안 푼 문제 ${s.todo}` : ''}</div>`}
        <div class="row wrap" style="gap:8px;justify-content:flex-end">
          ${!graded && html`<button class="btn sm" style="margin-right:auto;opacity:.8" onClick=${() => { if (confirm('답을 입력하지 않고 완료할까요? 아빠가 채점해요.')) onSkip(); }}>답 입력 안 하고 완료 (아빠가 채점)</button>`}
          ${s.pass && !s.bad ? html`<button class="btn" disabled=${busy} onClick=${grade}>더 적은 답 채점</button><button class="btn primary lg" onClick=${finish}><${Icon} name="check" size=${20} />숙제 완료!</button>`
            : html`<button class="btn primary lg" disabled=${busy} onClick=${grade}><${Icon} name="circle-check" size=${20} />채점</button>`}
        </div>
      </div>
    </div>
  <//>`;
}

// 통과 후: 처음 틀린 문제를 쪽 사진에서 고르기 (사진이 있을 때)
export function OatPickAfter({ kid, date, task, wrong, onClose }) {
  const pages = O.pagesFor(kid, date, task.id);
  const [pg, setPg] = useState(pages.length === 1 ? pages[0] : null);
  if (pg) return html`<${OatPicker} kid=${kid} page=${pg} by=${kid.id} hint=${wrong} onClose=${onClose} />`;
  return html`<${Modal} title="틀렸던 문제 오답노트에 넣기" icon="Memo" onClose=${onClose}>
    <div class="stack" style="gap:10px">
      <div class="small">처음에 틀린 문제: <b>${wrong.map((w) => `${w.no}번`).join(', ')}</b></div>
      <div class="tiny muted">사진을 골라서 그 문제를 네모로 감싸요</div>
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
  const qs = sh ? OC.allQs(sh, c.rng) : [];
  const look = qs.filter((it) => q[it.key] && (q[it.key].st === 'chk' || q[it.key].st === 'lock'));
  const holds = qs.filter((it) => it.hold);
  const firstWrong = (c.wrong || []).map((w) => `${w.no}번`).join(', ');
  return html`<div class="card flat" style="padding:12px">
    <div class="row wrap" style="gap:6px;align-items:center"><b class="small grow">${md(c.date)} ${c.title}</b>
      ${c.status === 'skip' && html`<span class="badge warn">답 입력 안 함</span>`}
      ${c.status === 'redo' && html`<span class="badge accent">다시 풀었어요 · 확인해 주세요</span>`}
      ${c.status === 'pass' && html`<span class="badge good">답 입력 통과</span>`}</div>
    ${c.status === 'pass' && html`<div class="tiny muted" style="margin-top:4px">맞음 ${(c.cnt || {}).ok || 0}${firstWrong ? ` · 처음 틀림(오늘 고침): ${firstWrong}` : ''}${(c.cnt || {}).todo ? ` · 안 푼 문제 ${(c.cnt || {}).todo}` : ''}</div>`}
    ${look.length > 0 && html`<div class="stack" style="gap:4px;margin-top:8px"><b class="tiny">아빠 확인 (아이 답 ↔ 정답)</b>
      ${look.map((it) => html`<div key=${it.key} class="small">${it.no}번 <span class="tiny muted">${q[it.key].st === 'lock' ? '3번 틀림' : '모양이 달라요'}</span>: <b>${(q[it.key].i || []).filter(Boolean).join(' / ') || '-'}</b> ↔ <b>${it.ans}</b></div>`)}</div>`}
    ${holds.length > 0 && c.status !== 'skip' && html`<div class="tiny" style="margin-top:6px">책에서 확인: ${holds.map((it) => `${it.no}번(${it.why})`).join(', ')}</div>`}
    ${sh === undefined && html`<div class="tiny muted" style="margin-top:6px">정답표 확인 중…</div>`}
    ${(c.status === 'skip' || c.status === 'redo') ? html`<div class="stack" style="gap:6px;margin-top:10px">
        ${c.status === 'redo' && c.fix && html`<div class="tiny">표시했던 문제: <b>${c.fix}</b></div>`}
        <div class="row wrap" style="gap:6px;align-items:center">
          <input class="input" style="height:36px;flex:1 1 160px" placeholder="틀린 번호 (예: 3, 7, 12)" value=${fix} onInput=${(e) => setFix(e.target.value)} />
          <button class="btn" style="color:#BE123C" onClick=${() => { if (!fix.trim()) return toast('틀린 번호를 적어 주세요', 'Thinking face'); OC.parentFix(kid.id, c.date, c.taskId, fix); toast('아이에게 다시 풀기로 보냈어요', 'Memo'); }}><${Icon} name="x" size=${16} />다시 풀게 하기</button>
          <button class="btn primary" onClick=${() => { OC.parentClose(kid.id, c.date, c.taskId); sfx('good'); toast('확인 완료', 'Party popper'); }}><${Icon} name="check" size=${16} />${c.status === 'redo' ? '확인 완료' : '다 맞았어요'}</button>
        </div></div>`
      : html`<div class="row" style="justify-content:flex-end;margin-top:8px"><button class="btn sm primary" onClick=${() => { OC.parentAck(kid.id, c.date, c.taskId); toast('확인했어요', 'Memo'); }}><${Icon} name="check" size=${16} />확인했어요</button></div>`}
  </div>`;
}

export function OatCheckAdmin({ kid }) {
  const list = OC.parentList(kid);
  const fixing = OC.kidFixList(kid);
  const on = OC.ansOn(kid);
  return html`<section class="card">
    <div class="card-h"><${Icon} name="list-checks" /><div class="grow"><h2>답 입력 채점 확인 ${list.length}개</h2><div class="muted small">아이가 숙제를 끝낼 때 답을 입력하면 바로 채점돼요. 정답표가 없는 숙제는 예전처럼 완료돼요.</div></div></div>
    <label class="row small" style="margin-bottom:8px"><input type="checkbox" checked=${on} onChange=${(e) => OC.setAnsOn(kid.id, e.target.checked)} />수학 숙제 완료할 때 답 입력하고 바로 채점</label>
    ${list.length ? html`<div class="stack" style="gap:10px">${list.map((c) => html`<${CheckCard} key=${c.date + c.taskId} kid=${kid} c=${c} />`)}</div>` : html`<div class="muted small">없어요</div>`}
    ${fixing.length > 0 && html`<div class="tiny muted" style="margin-top:8px">아이가 다시 푸는 중: ${fixing.map((c) => `${md(c.date)} ${c.title} (${c.fix})`).join(' · ')}</div>`}
  </section>`;
}
