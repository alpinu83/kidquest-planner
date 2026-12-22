// 숙제 목록 + 창의 미션 (그림판 / 글쓰기 / 사진 / 퀴즈 / 영어 말하기 / 실천 체크)
import { html, useState, useEffect, useRef, Icon, Emo, Modal, toast, celebrate, Subj, Reward, Empty } from './core.js';
import * as M from '../model.js';
import * as db from '../store.js';
import { CATEGORIES } from '../../data/missions.js';
import { REWARDS } from '../../data/shop.js';
import { E, uid, normalizeAnswer, speak, sfx, vibrate, compressImage, dayLabel, todayKey, addDays } from '../util.js';
import * as SP from '../speech.js';
import { SpeakTrainer } from './speak.js';
import * as OAT from '../oat.js';
import { OatCapture } from './oat.js';
import * as OC from '../oatcheck.js';
import { OatAnswer, OatPickAfter, OatFixModal } from './oatcheck.js';

export function TaskList({ kid, date, editable = false, compact = false, allowKidAdd = false }) {
  // 지난 날짜를 열어도 반복 할 일(구몬·QT 등)이 보이게 (부모님이 나중에 체크할 수 있도록)
  const tasks = M.tasksFor(kid, date, true);
  const [adding, setAdding] = useState('');
  const isToday = date === todayKey(0);
  const run = M.runningTimer(kid);
  const [resetFor, setResetFor] = useState(null);
  const [recFor, setRecFor] = useState(null);
  const [capFor, setCapFor] = useState(null);
  const [ansFor, setAnsFor] = useState(null); // { t, sheet } 답 입력 채점
  const [pickAfter, setPickAfter] = useState(null); // { t, wrong } 통과 후 틀렸던 문제 고르기
  const [fixFor, setFixFor] = useState(null);
  const [sheets, setSheets] = useState({}); // 할일ID → 정답표 묶음 (없으면 null)
  useEffect(() => {
    let on = true;
    for (const t of tasks) {
      // 아이 화면: 채점할 숙제 · 아빠 화면도: 채점을 시작한 숙제(진행률 보여 주기)
      const c0 = OC.checkOf(kid, date, t.id);
      if ((t.id in sheets) || !((!editable && OC.wantsCheck(kid, date, t)) || (c0 && c0.status === 'open'))) continue;
      OC.sheetFor(t).then((sh) => on && setSheets((s) => ({ ...s, [t.id]: sh || null }))).catch(() => on && setSheets((s) => ({ ...s, [t.id]: null })));
    }
    return () => { on = false; };
  }, [date, tasks.map((t) => t.id + t.title).join('|')]);
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!run) return;
    const iv = setInterval(() => setTick((x) => x + 1), 1000);
    return () => clearInterval(iv);
  }, [run && run.id, run && run.date]);
  function timerTap(t) {
    const tm = M.timerOf(kid, date, t.id);
    if (tm && tm.startedAt) {
      const sec = M.stopTimer(kid.id, date, t.id);
      sfx('good'); vibrate(15);
      toast(`공부 시간 ${M.fmtDur(sec)} 기록했어요`, 'Alarm clock');
    } else {
      // 수학 숙제는 처음 시작할 때 풀기 전 쪽 사진부터 (오답노트용)
      if (!M.timerElapsed(tm) && OAT.needsPhoto(kid, date, t)) { setCapFor(t); return; }
      startNow(t);
    }
  }
  function startNow(t) {
    {
      const r = M.startTimer(kid.id, date, t);
      sfx('tap'); vibrate(10);
      toast(r.paused ? `'${r.paused}' 타이머는 멈추고 새로 시작해요` : '타이머 시작! 다 하면 정지를 누르세요', 'Alarm clock');
    }
  }
  const doneN = tasks.filter((t) => t.done).length;

  function toggle(t) {
    if (!editable && date > todayKey(0)) return toast('미래의 숙제는 그날 체크할 수 있어요', 'Spiral calendar');
    // 그저께 이전 숙제는 아이 화면에서 바꿀 수 없음 (지난 날짜 몰아서 체크하기 방지 · 어제 것은 가능)
    // 단, 이번 주에 밀린 수학·구몬은 스스로 따라잡을 수 있게 허용
    if (!editable && date < todayKey(-1) && !(M.isGateTask(t) && date >= M.weekStart())) return toast('지난 숙제는 부모님께 말씀드려 주세요', 'Thinking face');
    // 공부 할 일은 타이머로 최소 2분 이상 공부해야 완료 가능 (아이 화면)
    if (!editable && !t.done && M.isStudyTask(t) && M.timerElapsed(M.timerOf(kid, date, t.id)) < M.MIN_STUDY_SEC) {
      sfx('bad'); vibrate(30);
      const sec = M.timerElapsed(M.timerOf(kid, date, t.id));
      return toast(sec > 0 ? `공부 시간이 ${M.fmtDur(sec)}이에요. 2분 이상 공부한 다음 체크할 수 있어요` : '공부 타이머를 켜고 공부한 다음 체크할 수 있어요', 'Alarm clock', 3000);
    }
    if (!t.done && t.record) { setRecFor({ t, mode: 'new' }); return; }
    // 수학 숙제: 정답표가 있으면 답 입력하고 채점 (아이 화면)
    if (!editable && OC.wantsCheck(kid, date, t)) {
      const c = OC.checkOf(kid, date, t.id);
      if (!c || c.status === 'open') { toast('모두 맞아야 완료돼요. 먼저 채점해요', 'Memo'); openAnswer(t); return; }
    }
    afterToggle(M.toggleTask(kid.id, date, t));
  }
  // 채점 버튼: 2분 이상 공부한 뒤 답을 입력해서 채점
  function submitAnswers(t) {
    if (M.timerElapsed(M.timerOf(kid, date, t.id)) < M.MIN_STUDY_SEC) {
      sfx('bad'); vibrate(30);
      return toast('공부 타이머를 켜고 2분 이상 푼 다음 채점해요', 'Alarm clock', 3000);
    }
    if (sheets[t.id]) setAnsFor({ t, sheet: sheets[t.id] }); else openAnswer(t);
  }
  function openAnswer(t) {
    OC.sheetFor(t).then((sheet) => {
      if (sheet) setAnsFor({ t, sheet });
      else afterToggle(M.toggleTask(kid.id, date, t)); // 정답표 없는 숙제는 예전처럼 완료
    }).catch(() => afterToggle(M.toggleTask(kid.id, date, t)));
  }
  function answerPassed(t, r) {
    setAnsFor(null);
    afterToggle(M.toggleTask(kid.id, date, t, { chk: 'pass' }));
    if (r.wrong.length) {
      // 처음 틀린 문제는 사진이 있어도 자동으로 오답노트에 들어감. 사진이 있으면 그 문제 그림을 붙이는 창을 열어 줌 (안 해도 돼요)
      setTimeout(() => toast(`처음 틀렸던 ${r.wrong.length}문제는 주말 오답노트에 들어가요`, 'Memo', 3200), 1200);
      if (r.hasPhoto) setTimeout(() => setPickAfter({ t, wrong: r.wrong }), 600);
    }
  }
  function answerSkipped(t) {
    setAnsFor(null);
    OC.skipCheck(kid.id, date, t);
    afterToggle(M.toggleTask(kid.id, date, t, { chk: 'skip' }));
  }
  function afterToggle(r) {
    if (r.blocked) return toast(r.msg, 'Thinking face');
    if (r.done) {
      sfx(r.talents > 0 ? 'coin' : 'good');
      vibrate(15);
      toast((r.talents > 0 ? `달란트 +${r.talents} 획득!` : '잘했어요! 스스로 한 일 완료') + (r.studySec ? ` · 공부 ${M.fmtDur(r.studySec)}` : ''), r.talents > 0 ? 'Coin' : 'Sparkles');
      if (r.allClear) { setTimeout(() => { celebrate(1.6); toast('오늘 할 일 모두 완료! 보너스 +3', 'Trophy', 3500); }, 400); }
    }
  }
  function addOwn() {
    const v = adding.trim();
    if (!v) return;
    M.addTask(kid.id, date, { title: v, subject: '생활', talents: 0 });
    setAdding('');
    toast('할 일을 추가했어요', 'Memo');
  }

  if (!tasks.length && !allowKidAdd) return html`<${Empty} emoji="Party popper" title="오늘은 등록된 숙제가 없어요" sub="창의 미션에 도전해 볼까요?" />`;
  return html`<div>
    ${tasks.map((t) => html`<div key=${t.id} class=${'task ' + (t.done ? 'done' : '') + (compact ? ' cmp' : '')}>
      <button class=${'check ' + (t.done ? 'on' : '') + (!editable && !t.done && M.isStudyTask(t) && M.timerElapsed(M.timerOf(kid, date, t.id)) < M.MIN_STUDY_SEC ? ' locked' : '')} aria-label=${t.done ? '완료 취소' : '완료'} onClick=${() => toggle(t)}><${Icon} name="check" size=${20} stroke=${3} /></button>
      <div class="grow">
        <div class="task-title">${t.title}</div>
        <div class="task-meta">
          <${Subj} s=${t.subject || '숙제'} />
          ${t.note && html`<span>${t.note}</span>`}
          ${t.source === 'workbook' && html`<span>자동 배정</span>`}
          ${t.rec && t.rec.book && html`<button class="tm-rec" style="background:#EEF2FF;color:#3730A3" title="눌러서 기록 고치기" onClick=${() => setRecFor({ t, mode: 'edit' })}>📖 ${t.rec.book}${t.rec.ar ? ` · AR ${t.rec.ar}` : ''}${t.rec.total ? ` · ${t.rec.correct}/${t.rec.total} (${Math.round((t.rec.correct / t.rec.total) * 100)}%)` : ''}</button>`}
          ${!t.done && t.record === 'book' && html`<span>✏️ 책 제목·점수 기록 후 완료</span>`}
          ${(() => { const c = OC.checkOf(kid, date, t.id); if (!c) return ''; const n = Object.values(c.q || {}).filter((v) => v && v.st === 'ok').length;
            if (c.status === 'open') { const p = OC.progressOf(c, sheets[t.id]); const tried = p.ok + p.bad + p.lock + p.chk; const bad = p.bad + p.lock; const dad = p.chk + p.hold; return html`<span class="tm-rec" style="background:#FFF7ED;color:#9A3412" title="숙제를 다 안 했어도 채점한 만큼 보여 줘요"><span>${p.total ? `총 ${p.total}문제, ` : ''}${tried}문제 채점, <b style="color:#15803D">맞음 ${p.ok}</b>, <b style="color:#BE123C">틀림 ${bad}</b>${dad ? `, 아빠 확인 ${dad}` : ''}</span></span>`; }
            if (c.status === 'pass') return html`<span class="tm-rec" style="background:#F0FDF4;color:#15803D">✓ 답 채점 통과${c.wrong && c.wrong.length ? ` · 고친 문제 ${c.wrong.length}` : ''}</span>`;
            if (c.status === 'skip') return html`<span class="tm-rec" style="background:#FFFBEB;color:#9A6100">아빠 채점 기다림</span>`;
            if (c.status === 'fix') return html`<button class="tm-rec" style="background:#FFF1F2;color:#BE123C" onClick=${() => setFixFor({ ...c, date, taskId: t.id })}>✏️ 아빠가 표시: ${c.fix} 다시 풀기</button>`;
            if (c.status === 'redo') return html`<span class="tm-rec" style="background:#EEF2FF;color:#3730A3">아빠 확인 기다림</span>`;
            return ''; })()}
          ${(() => { const sec = M.timerElapsed(M.timerOf(kid, date, t.id)) || t.studySec || 0; const running = run && run.date === date && run.id === t.id; return sec > 0 && !running ? html`<button class="tm-rec" title="눌러서 기록 지우기" onClick=${() => setResetFor({ t, sec })}><${Icon} name="timer" size=${13} />${M.fmtDur(sec)}</button>` : ''; })()}
        </div>
      </div>
      ${!editable && !t.done && date <= todayKey(0) && sheets[t.id] && (() => { const c = OC.checkOf(kid, date, t.id); if (c && c.status !== 'open') return ''; return html`<button class="tmr" style="background:#4F46E5;color:#fff;border-color:transparent" aria-label="채점" onClick=${() => submitAnswers(t)}><${Icon} name="pencil" size=${16} /><span>${c ? '채점 이어서' : '채점'}</span></button>`; })()}
      ${M.isStudyTask(t) && !t.done && date <= todayKey(0) && !editable && (() => { const running = run && run.date === date && run.id === t.id; const sec = M.timerElapsed(M.timerOf(kid, date, t.id)); return html`<button class=${'tmr' + (running ? ' on' : '')} aria-label=${running ? '타이머 정지' : '타이머 시작'} onClick=${() => timerTap(t)}>${running ? html`<i class="dot"></i><b class="num">${M.fmtDur(sec, true)}</b><span>정지</span>` : html`<${Icon} name="timer" size=${17} /><span>${sec > 0 ? '이어서' : '시작'}</span>`}</button>`; })()}
      ${Number(t.talents) > 0 && html`<${Reward} n=${t.done && t.rec && t.bonus ? M.recReward(t, t.rec) : t.talents} />`}
      ${editable && !t.done && html`<button class="icon-btn sm" title="하루 앞으로 당기기" onClick=${() => { M.pullTask(kid.id, date, t); toast('하루 앞으로 당겼어요', 'Spiral calendar'); }}><${Icon} name="chevron-left" size=${16} /></button>`}
      ${editable && !t.done && html`<button class="icon-btn sm" title="내일로 미루기" onClick=${() => { M.postponeTask(kid.id, date, t); toast('내일로 옮겼어요', 'Spiral calendar'); }}><${Icon} name="arrow-right" size=${16} /></button>`}
      ${editable && html`<button class="icon-btn sm" title="삭제" onClick=${() => M.deleteTask(kid.id, date, t)}><${Icon} name="trash-2" size=${16} /></button>`}
    </div>`)}
    ${allowKidAdd && html`<div class="row" style="margin-top:10px">
      <input class="input" placeholder="스스로 할 일 추가 (예: 줄넘기 100개)" value=${adding} onInput=${(e) => setAdding(e.target.value)} onKeyDown=${(e) => e.key === 'Enter' && addOwn()} />
      <button class="btn" onClick=${addOwn}><${Icon} name="plus" size=${18} />추가</button>
    </div>`}
    ${!compact && tasks.length > 0 && html`<div class="small muted" style="margin-top:10px">${doneN}/${tasks.length} 완료 · 모두 끝내면 보너스 +3 달란트</div>`}
    ${ansFor && html`<${OatAnswer} kid=${kid} date=${date} task=${ansFor.t} sheet=${ansFor.sheet} onClose=${() => setAnsFor(null)} onPass=${(r) => answerPassed(ansFor.t, r)} onSkip=${() => answerSkipped(ansFor.t)} />`}
    ${pickAfter && html`<${OatPickAfter} kid=${kid} date=${date} task=${pickAfter.t} wrong=${pickAfter.wrong} onClose=${() => setPickAfter(null)} />`}
    ${fixFor && html`<${OatFixModal} kid=${kid} c=${fixFor} onClose=${() => setFixFor(null)} />`}
    ${capFor && html`<${OatCapture} kid=${kid} date=${date} task=${capFor} onClose=${() => setCapFor(null)} onDone=${() => { const t = capFor; setCapFor(null); startNow(t); }} />`}
    ${recFor && html`<${BookRecordModal} task=${recFor.t} mode=${recFor.mode} onClose=${() => setRecFor(null)} onSave=${(rec) => { if (recFor.mode === 'edit') { M.saveRecord(kid.id, date, recFor.t.id, rec); toast('기록을 고쳤어요', 'Memo'); } else { afterToggle(M.toggleTask(kid.id, date, recFor.t, { rec })); } setRecFor(null); }} />`}
    ${resetFor && html`<${Modal} title="공부 기록 초기화" icon="Alarm clock" onClose=${() => setResetFor(null)}>
      <div class="stack" style="gap:14px">
        <div><b>${resetFor.t.title}</b>의 공부 기록(<b>${M.fmtDur(resetFor.sec)}</b>)을 지우고 0부터 다시 잴까요?</div>
        <div class="row" style="justify-content:flex-end"><button class="btn" onClick=${() => setResetFor(null)}>취소</button><button class="btn danger" onClick=${() => { M.resetTimer(kid.id, date, resetFor.t.id); setResetFor(null); toast('공부 기록을 초기화했어요', 'Alarm clock'); }}>초기화</button></div>
      </div>
    <//>`}
  </div>`;
}

export function DateNav({ date, setDate }) {
  return html`<div class="row">
    <button class="icon-btn" aria-label="이전 날" onClick=${() => setDate(addDays(date, -1))}><${Icon} name="chevron-left" /></button>
    <div class="bold" style="min-width:150px;text-align:center">${dayLabel(date)}</div>
    <button class="icon-btn" aria-label="다음 날" onClick=${() => setDate(addDays(date, 1))}><${Icon} name="chevron-right" /></button>
    ${date !== todayKey(0) && html`<button class="btn sm" onClick=${() => setDate(todayKey(0))}>오늘</button>`}
  </div>`;
}

export function CreativeCards({ kid, date, small = false, onOpen }) {
  const picks = M.creativePicks(kid, date);
  return html`<div class=${small ? 'stack' : 'grid g-3'}>
    ${picks.map((m) => {
      const cat = CATEGORIES[m.cat];
      const done = M.creativeDone(kid, date, m.id);
      return html`<button key=${m.id} class=${'mission ' + (done ? 'done' : '')} style=${small ? 'flex-direction:row;align-items:center;padding:12px;text-align:left' : 'text-align:left'} onClick=${() => onOpen(m)}>
        <img class="m-emoji" src=${E(cat.e)} alt="" style=${small ? 'width:44px;height:44px' : ''} />
        <div class="grow">
          <div class="m-cat" style=${`color:${cat.color}`}>${cat.name}</div>
          <h3 style=${small ? 'font-size:15px' : ''}>${m.title}</h3>
          ${!small && html`<p>${m.desc}</p>`}
        </div>
        ${done ? html`<span class="badge good stamp" style=${small ? 'position:static;transform:none' : ''}><${Icon} name="check" size=${14} />완료${done.liked ? ' ❤' : ''}</span>` : html`<span style=${small ? '' : 'margin-top:auto'}><${Reward} n=${REWARDS.creative} /></span>`}
      </button>`;
    })}
  </div>`;
}

// ---------- 미션 실행 모달 ----------
export function MissionModal({ kid, date, mission, onClose }) {
  const done = M.creativeDone(kid, date, mission.id);
  const cat = CATEGORIES[mission.cat];
  const [busy, setBusy] = useState(false);

  async function finish(payload) {
    setBusy(true);
    try {
      const t = M.completeCreative(kid.id, date, mission, payload);
      sfx('coin');
      celebrate(1);
      toast(`창의 미션 완료! 달란트 +${t}`, 'Coin');
      onClose();
    } catch (e) {
      toast('저장 중 문제가 생겼어요: ' + e.message, 'Thinking face');
    } finally {
      setBusy(false);
    }
  }

  return html`<${Modal} title=${mission.title} icon=${cat.e} onClose=${onClose} wide=${mission.type === 'draw'}>
    <div class="stack">
      <div class="row wrap"><span class="badge" style=${`background:${cat.color}1A;color:${cat.color}`}>${cat.name}</span><${Reward} n=${REWARDS.creative} /></div>
      <p style="font-size:16px;color:var(--text-2)">${mission.desc}</p>
      ${done ? html`<${DoneView} done=${done} />` : html`
        ${mission.type === 'draw' && html`<${DrawPad} busy=${busy} onSave=${async (dataUrl) => { const id = uid('img'); setBusy(true); try { await db.putMedia(id, dataUrl); finish({ media: id }); } catch (e) { setBusy(false); toast('저장하지 못했어요. 인터넷 연결을 확인하고 다시 해 보세요', 'Thinking face'); } }} />`}
        ${mission.type === 'write' && html`<${WriteBox} min=${mission.min || 30} busy=${busy} onSave=${(text) => finish({ text })} />`}
        ${mission.type === 'photo' && html`<${PhotoBox} busy=${busy} onSave=${async (dataUrl) => { const id = uid('img'); setBusy(true); try { await db.putMedia(id, dataUrl); finish({ media: id }); } catch (e) { setBusy(false); toast('저장하지 못했어요. 인터넷 연결을 확인하고 다시 해 보세요', 'Thinking face'); } }} />`}
        ${mission.type === 'quiz' && html`<${QuizBox} mission=${mission} onSolved=${(answer) => finish({ answer })} />`}
        ${mission.type === 'speak' && html`<${SpeakBox} kid=${kid} mission=${mission} busy=${busy} onDone=${(heard) => finish({ text: heard || mission.say })} onRecorded=${async (r) => { const id = uid('aud'); setBusy(true); try { await db.putMedia(id, r.dataUrl); finish({ media: id, text: '🎤 녹음 제출 · ' + mission.say }); } catch (e) { setBusy(false); toast('녹음 업로드 실패: ' + e.message, 'Thinking face'); } }} />`}
        ${mission.type === 'check' && html`<${CheckBox} busy=${busy} onSave=${(memo) => finish({ text: memo })} />`}
      `}
    </div>
  <//>`;
}

function DoneView({ done }) {
  const [img, setImg] = useState(null);
  useEffect(() => { if (done.media) db.getMedia(done.media).then(setImg); }, [done.media]);
  return html`<div class="stack">
    <div class="tip"><${Emo} name="Party popper" size=${22} /><div><b>완료했어요!</b> ${new Date(done.at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</div></div>
    ${done.media && (img ? (SP.isAudio(img) ? html`<audio controls src=${img} style="width:100%"></audio>` : html`<img src=${img} alt="내 작품" style="width:100%;border-radius:18px;border:1px solid var(--line)" />`) : html`<div class="muted small">작품 불러오는 중…</div>`)}
    ${done.text && html`<div class="card flat tight" style="white-space:pre-wrap">${done.text}</div>`}
    ${done.answer && html`<div class="badge good">정답: ${done.answer}</div>`}
    ${done.liked && html`<div class="tip" style="background:var(--bad-soft)"><${Emo} name="Red heart" size=${22} /><div><b>부모님 하트 칭찬!</b>${done.comment ? ` "${done.comment}"` : ''}</div></div>`}
  </div>`;
}

const COLORS = ['#171A2C', '#E11D48', '#F97316', '#EAB308', '#22C55E', '#0EA5E9', '#7C3AED', '#EC4899', '#8B5E3C', '#FFFFFF'];
export function DrawPad({ onSave, busy, submitLabel = '작품 제출하기', ratio = 0.75, minInk = 40, inkMsg = '그림을 조금 더 그려 주세요!' }) {
  const ref = useRef(null);
  const [color, setColor] = useState(COLORS[0]);
  const [size, setSize] = useState(6);
  const hist = useRef([]);
  const drawing = useRef(false);
  const last = useRef(null);
  const inked = useRef(0);

  useEffect(() => {
    const c = ref.current;
    const r = c.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = r.width * dpr;
    c.height = r.width * ratio * dpr;
    const ctx = c.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  }, []);
  const pos = (e) => {
    const r = ref.current.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top, e.pressure || 0.5];
  };
  function down(e) {
    e.preventDefault();
    ref.current.setPointerCapture(e.pointerId);
    const ctx = ref.current.getContext('2d');
    hist.current.push(ctx.getImageData(0, 0, ref.current.width, ref.current.height));
    if (hist.current.length > 25) hist.current.shift();
    drawing.current = true;
    last.current = pos(e);
    move(e);
  }
  function move(e) {
    if (!drawing.current) return;
    const ctx = ref.current.getContext('2d');
    const [x, y, p] = pos(e);
    const [lx, ly] = last.current;
    ctx.strokeStyle = color;
    ctx.lineWidth = e.pointerType === 'pen' ? size * (0.5 + p) : size;
    ctx.beginPath();
    ctx.moveTo(lx, ly);
    ctx.lineTo(x + 0.01, y + 0.01);
    ctx.stroke();
    inked.current += 1;
    last.current = [x, y];
  }
  function up() { drawing.current = false; }
  function undo() {
    const img = hist.current.pop();
    if (img) ref.current.getContext('2d').putImageData(img, 0, 0);
  }
  function clear() {
    const c = ref.current;
    const ctx = c.getContext('2d');
    hist.current.push(ctx.getImageData(0, 0, c.width, c.height));
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.restore();
  }
  function save() {
    if (inked.current < minInk) return toast(inkMsg, 'Artist palette');
    const c = ref.current;
    const out = document.createElement('canvas');
    const scale = Math.min(1, 800 / c.width);
    out.width = c.width * scale; out.height = c.height * scale;
    out.getContext('2d').drawImage(c, 0, 0, out.width, out.height);
    onSave(out.toDataURL('image/jpeg', 0.72));
  }
  return html`<div class="drawpad">
    <canvas ref=${ref} style=${ratio !== 0.75 ? `aspect-ratio:${1 / ratio}` : ''} onPointerDown=${down} onPointerMove=${move} onPointerUp=${up} onPointerCancel=${up} onPointerLeave=${up}></canvas>
    <div class="swatches">
      ${COLORS.map((c) => html`<button key=${c} class=${'sw ' + (c === color ? 'on' : '')} style=${`background:${c}`} aria-label=${c} onClick=${() => setColor(c)}></button>`)}
      <div class="seg" style="margin-left:6px">${[3, 6, 12, 22].map((s) => html`<button class=${s === size ? 'on' : ''} onClick=${() => setSize(s)}><span style=${`display:inline-block;width:${s / 1.6 + 4}px;height:${s / 1.6 + 4}px;border-radius:50%;background:currentColor`}></span></button>`)}</div>
      <span class="grow"></span>
      <button class="icon-btn" title="되돌리기" onClick=${undo}><${Icon} name="undo-2" /></button>
      <button class="icon-btn" title="모두 지우기" onClick=${clear}><${Icon} name="eraser" /></button>
    </div>
    <button class="btn primary lg block" disabled=${busy} onClick=${save}>${busy ? '저장 중…' : submitLabel}</button>
  </div>`;
}

// 의미 없는 글(자음만, 같은 글자 반복, 키보드 마구 누르기)은 제출 불가
export function writingProblem(text, min) {
  const core = String(text || '').replace(/\s/g, '');
  if (core.length < min) return '';
  const jamo = (core.match(/[\u3131-\u318E]/g) || []).length;
  if (jamo / core.length > 0.15) return 'ㅂㅈㄷ처럼 자음·모음만 쓴 글은 제출할 수 없어요. 완성된 글자로 써 주세요.';
  if (/(.)\1{4,}/.test(core)) return '같은 글자를 계속 반복하면 안 돼요.';
  if (new Set(core).size < Math.min(12, Math.ceil(core.length / 3))) return '여러 가지 단어를 써서 문장으로 써 주세요.';
  const words = String(text).trim().split(/\s+/).filter((w) => /[가-힣a-zA-Z]{2,}/.test(w));
  if (words.length < Math.max(3, Math.floor(min / 10))) return '띄어쓰기를 한 문장으로 써 주세요.';
  return '';
}
function WriteBox({ min, onSave, busy }) {
  const [text, setText] = useState('');
  const len = text.replace(/\s/g, '').length;
  const problem = writingProblem(text, min);
  return html`<div class="stack">
    <textarea class="textarea" style="min-height:180px" placeholder="여기에 자유롭게 써 보세요" value=${text} onInput=${(e) => setText(e.target.value)}></textarea>
    ${problem && html`<div class="tip small" style="background:var(--warn-soft)"><${Emo} name="Thinking face" size=${20} /><div>${problem}</div></div>`}
    <div class="row between"><span class=${'small ' + (len >= min ? '' : 'muted')}>${len} / ${min}자 이상</span>
      <button class="btn primary" disabled=${len < min || !!problem || busy} onClick=${() => onSave(text.trim())}>제출하기</button></div>
  </div>`;
}

function PhotoBox({ onSave, busy }) {
  const [img, setImg] = useState(null);
  async function onFile(e) {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    try { setImg(await compressImage(f, 900, 0.72)); } catch (_) { toast('사진을 불러오지 못했어요. 다른 사진으로 해 보세요', 'Thinking face'); }
  }
  return html`<div class="stack">
    ${img ? html`<img src=${img} alt="미리보기" style="width:100%;border-radius:18px;border:1px solid var(--line)" />` : html`<label class="card flat" style="display:grid;place-items:center;gap:6px;padding:30px;cursor:pointer;border-style:dashed">
      <${Emo} name="Video camera" size=${56} /><b>사진 찍기 / 앨범에서 고르기</b><span class="small muted">찍은 사진은 가족만 볼 수 있어요</span>
      <input type="file" accept="image/*" class="sr" onChange=${onFile} />
    </label>`}
    ${img && html`<div class="row"><label class="btn"><${Icon} name="camera" size=${18} />다시 찍기<input type="file" accept="image/*" class="sr" onChange=${onFile} /></label><span class="grow"></span><button class="btn primary" disabled=${busy} onClick=${() => onSave(img)}>${busy ? '업로드 중…' : '인증하기'}</button></div>`}
  </div>`;
}

// 정답 비교: 띄어쓰기·대소문자·쉼표 무시, 끝의 단위(개, 원, 명…)는 있어도 없어도 정답. 다른 숫자가 섞인 답(125 ≠ 25)은 오답
export function quizMatch(answers, input) {
  const canon = (s) => normalizeAnswer(String(s || '').replace(/,/g, '')).replace(/(개|명|살|원|도|점|번|마리|장|권|cm|m|kg|시|분|초|층|가지)$/i, '');
  const v = canon(input);
  if (!v) return false;
  return answers.some((a) => canon(a) === v);
}
function QuizBox({ mission, onSolved }) {
  const [ans, setAns] = useState('');
  const [tries, setTries] = useState(0);
  const [wrong, setWrong] = useState(false);
  function check() {
    const ok = quizMatch(mission.answers || [], ans);
    if (ok) { sfx('good'); onSolved(ans.trim()); }
    else { sfx('bad'); vibrate(30); setTries((t) => t + 1); setWrong(true); setTimeout(() => setWrong(false), 500); }
  }
  return html`<div class="stack">
    <input class="input" style=${`font-size:20px;height:56px;text-align:center;${wrong ? 'animation:shake .4s;border-color:var(--bad)' : ''}`} placeholder="정답을 입력하세요" value=${ans} onInput=${(e) => setAns(e.target.value)} onKeyDown=${(e) => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Enter') check(); }} />
    ${tries >= 1 && mission.hint && html`<div class="tip"><${Emo} name="Light bulb" size=${22} /><div><b>힌트</b> ${mission.hint}</div></div>`}
    ${tries >= 3 && html`<div class="small muted">정답 예시: ${mission.answers[0]} (다시 입력해 보세요!)</div>`}
    <button class="btn primary lg" onClick=${check}>정답 확인</button>
  </div>`;
}

function SpeakBox({ kid, mission, busy, onDone, onRecorded }) {
  const noWay = !SP.srUsable() && !SP.canRecord();
  return html`<div class="stack">
    <${SpeakTrainer} target=${mission.say} grade=${kid.profile?.grade} allowRecord=${true} passLabel="미션 완료!" onPass=${({ heard, pct }) => !busy && onDone(`${heard} (${Math.round(pct * 100)}%)`)} onRecorded=${(r) => !busy && onRecorded(r)} />
    ${noWay && html`<button class="btn primary lg" disabled=${busy} onClick=${() => onDone('따라 말하기 3번 (채점 불가 기기)')}>3번 따라 말했어요!</button>`}
  </div>`;
}

function CheckBox({ onSave, busy }) {
  const [memo, setMemo] = useState('');
  return html`<div class="stack">
    <input class="input" placeholder="한 줄 소감 (선택)" value=${memo} onInput=${(e) => setMemo(e.target.value)} />
    <button class="btn primary lg" disabled=${busy} onClick=${() => onSave(memo.trim())}><${Icon} name="check" size=${20} />했어요!</button>
  </div>`;
}


// 영어책 등 기록형 할 일: 완료 전에 책 제목·점수 기록
function BookRecordModal({ task, mode, onClose, onSave }) {
  const r0 = (task && task.rec) || {};
  const [book, setBook] = useState(r0.book || '');
  const [correct, setCorrect] = useState(r0.correct != null ? String(r0.correct) : '');
  const [total, setTotal] = useState(r0.total != null ? String(r0.total) : '');
  const [ar, setAr] = useState(r0.ar != null ? String(r0.ar) : '');
  const bonus = task && task.bonus;
  const arN = parseFloat(ar);
  const c = parseInt(correct, 10), n = parseInt(total, 10);
  const valid = book.trim().length > 0 && Number.isFinite(c) && Number.isFinite(n) && n > 0 && c >= 0 && c <= n && (!bonus || !ar || (Number.isFinite(arN) && arN > 0 && arN < 20));
  const rec = () => ({ book: book.trim(), correct: c, total: n, ...(bonus && Number.isFinite(arN) ? { ar: Math.round(arN * 10) / 10 } : {}), at: Date.now() });
  const big = valid && bonus && M.bonusOk(bonus, rec());
  const pct = valid ? Math.round((c / n) * 100) : null;
  return html`<${Modal} title=${mode === 'edit' ? '영어책 기록 고치기' : '영어책 다 읽었어요!'} icon="Open book" onClose=${onClose}>
    <div class="stack">
      <div class="field"><label>읽은 책 제목</label><input class="input" placeholder="예: Magic Tree House #3" value=${book} onInput=${(e) => setBook(e.target.value)} /></div>
      ${bonus && html`<div class="field"><label>AR 지수 (책 레벨)</label><input class="input" inputmode="decimal" placeholder="예: 3.5" value=${ar} onInput=${(e) => setAr(e.target.value.replace(/[^0-9.]/g, ''))} /><div class="tiny muted" style="margin-top:4px">AR ${bonus.ar} 이상 책이고 틀린 문제가 ${bonus.maxWrong}개 이하면 달란트 +${bonus.talents} (아니면 +${task.talents})</div></div>`}
      <div class="row" style="gap:10px;align-items:flex-end">
        <div class="field grow"><label>맞은 문제 수</label><input class="input" type="number" inputmode="numeric" min="0" value=${correct} onInput=${(e) => setCorrect(e.target.value.replace(/[^0-9]/g, ''))} /></div>
        <span class="bold" style="padding-bottom:12px">/</span>
        <div class="field grow"><label>전체 문제 수</label><input class="input" type="number" inputmode="numeric" min="1" value=${total} onInput=${(e) => setTotal(e.target.value.replace(/[^0-9]/g, ''))} /></div>
      </div>
      ${correct && total && !valid && book.trim() && html`<div class="tiny" style="color:var(--bad)">맞은 문제 수가 전체보다 많을 수 없어요</div>`}
      ${pct != null && html`<div class="tip"><b>점수 ${pct}점</b>${pct >= 90 ? ' · 최고예요! 🎉' : pct >= 70 ? ' · 잘했어요!' : ' · 틀린 문제 다시 확인해 봐요'}</div>`}
      ${bonus && valid && html`<div class="tip small" style=${big ? 'background:#F0FDF4' : ''}>${big ? html`<b>보너스! 달란트 +${bonus.talents}</b>` : html`달란트 +${task.talents}`}</div>`}
      <button class="btn primary lg" disabled=${!valid} onClick=${() => onSave(rec())}>${mode === 'edit' ? '저장' : '기록하고 완료 체크'}</button>
    </div>
  <//>`;
}
