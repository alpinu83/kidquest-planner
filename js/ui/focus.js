// 공부 집중 모드: 숙제 타이머 시작 시 전체화면 집중 화면 (10초 무터치 시 다크 시계 모드 · 완료 시 펫 +10 XP)
import { html, useState, useEffect, useRef, Icon, Emo, Subj, toast, celebrate } from './core.js';
import { petDisplayName } from './pet.js';
import * as M from '../model.js';
import { E, sfx, vibrate } from '../util.js';

const DIM_MS = 10000;

export function FocusOverlay({ kid, run, onExit, onDone }) {
  const [, setTick] = useState(0);
  const [dim, setDim] = useState(false);
  const [ask, setAsk] = useState(null); // null | 'leave' | 'early'
  const dimRef = useRef(null);

  const pet = M.activePet(kid);
  const sec = M.timerElapsed(run.tm);
  const safeSec = M.focusSafeElapsed(run.tm);
  const maxXp = M.focusBonusXp(kid);
  const earnedXp = M.focusXpFor(safeSec, maxXp);
  const already = M.focusBonusEarned(kid, run.date, run.id);
  const broken = !!run.tm.focusBroken;
  const canEarn = !already && !broken && !!pet && maxXp > 0;
  const ready = earnedXp > 0;

  function armDim() {
    clearTimeout(dimRef.current);
    setDim(false);
    dimRef.current = setTimeout(() => setDim(true), DIM_MS);
  }

  useEffect(() => {
    const iv = setInterval(() => setTick((x) => x + 1), 1000);
    return () => clearInterval(iv);
  }, [run.date, run.id]);

  useEffect(() => {
    if (ask) {
      clearTimeout(dimRef.current);
      setDim(false);
      return;
    }
    armDim();
    return () => clearTimeout(dimRef.current);
  }, [ask, run.date, run.id]);

  function onWake(ev) {
    if (dim) {
      ev.stopPropagation();
      ev.preventDefault();
      armDim();
    } else if (!ask) {
      armDim();
    }
  }

  function finishNow() {
    const snapSec = M.focusSafeElapsed(run.tm);
    const total = M.stopTimer(kid.id, run.date, run.id);
    if (canEarn && M.focusXpFor(snapSec, maxXp) > 0) {
      const r = M.awardFocusXp(kid.id, run.date, run.id, run.tm.title, snapSec);
      if (r.ok) {
        sfx('coin'); vibrate(18); celebrate(0.8);
        toast(`집중 보너스! 펫 +${r.gain} XP · 공부 ${M.fmtDur(total)}`, 'Sparkles', 3400);
        if (onDone) onDone(r);
        return;
      }
    }
    sfx('good'); vibrate(15);
    toast(`공부 시간 ${M.fmtDur(total)} 기록했어요`, 'Alarm clock');
    if (onDone) onDone(null);
  }

  function tapFinish() {
    if (dim) { armDim(); return; }
    if (canEarn && !ready) {
      sfx('tap');
      setAsk('early');
      return;
    }
    finishNow();
  }

  function tapLeave() {
    if (dim) { armDim(); return; }
    if (canEarn) {
      sfx('bad'); vibrate(20);
      setAsk('leave');
      return;
    }
    onExit();
  }

  function confirmLeave() {
    M.breakFocus(kid.id, run.date, run.id);
    sfx('tap');
    toast('집중 모드를 나갔어요 (이번 숙제는 집중 보너스 없음)', 'Alarm clock', 2800);
    onExit();
  }

  const petImg = pet ? E(pet.species.forms[pet.stage]) : E('Sparkles');
  const petName = pet ? petDisplayName(pet) : '펫';
  const secInStep = safeSec % M.FOCUS_MIN_SEC;
  const remainMin = Math.max(1, Math.ceil((M.FOCUS_MIN_SEC - secInStep) / 60));
  const nextXp = Math.min(maxXp, earnedXp + M.FOCUS_STEP_XP);
  const maxed = earnedXp >= maxXp;

  return html`<div class=${'focus-ov' + (dim ? ' dim' : '')} onPointerDownCapture=${onWake}>
    <div class="focus-card">
      <div class="focus-top">
        <span class="focus-pill"><i class="dot"></i>공부 집중 모드</span>
        ${run.tm.subject && html`<${Subj} s=${run.tm.subject} />`}
      </div>

      <h2 class="focus-title">${run.tm.title || '공부 중'}</h2>

      <div class="focus-clock num">${M.fmtDur(sec, true)}</div>

      <div class="focus-pet">
        <img src=${petImg} alt="" width="76" height="76" />
        <div class="focus-pet-msg">
          ${dim
            ? `${petName}와 함께 집중하는 중… 🤫`
            : `${petName}가 옆에서 조용히 응원하고 있어요!`}
        </div>
      </div>

      ${maxXp > 0 && html`<div class=${'focus-bonus ' + (already ? 'done' : broken ? 'lost' : ready ? 'ready' : '')}>
        <${Emo} name=${already || ready ? 'Sparkles' : broken ? 'Thinking face' : 'Fire'} size=${18} />
        <span>
          ${already ? '이 숙제의 집중 보너스를 이미 받았어요'
            : broken ? '중간에 나가서 이번 숙제는 집중 보너스가 없어요'
            : !pet ? '집중해서 끝까지 풀어 봐요!'
            : maxed ? `지금까지 펫 +${earnedXp} XP (최대 ${maxXp} 달성!)`
            : `지금까지 펫 +${earnedXp} XP · ${remainMin}분 더 하면 +${nextXp} XP (최대 ${maxXp})`}
        </span>
      </div>`}

      ${!ask && html`<div class="focus-actions">
        <button class="btn primary lg focus-done-btn" onClick=${tapFinish}>
          <${Icon} name="check" size=${20} />다 풀었어요! (정지)
        </button>
        <button class="btn sm focus-exit-btn" onClick=${tapLeave}>잠깐 나가기</button>
      </div>`}

      ${ask === 'leave' && html`<div class="focus-confirm">
        <div class="bold" style="color:#B45309">${earnedXp > 0 ? `모은 보너스(+${earnedXp} XP)가 사라져요!` : `지금 나가면 이번 숙제 집중 보너스(최대 +${maxXp} XP)가 사라져요!`}</div>
        <div class="small muted">${petName}가 공부 끝날 때까지 기다리고 있어요. 정말 나갈까요?</div>
        <div class="row" style="gap:8px;margin-top:8px">
          <button class="btn primary grow" onClick=${() => { sfx('tap'); setAsk(null); }}>계속 집중하기</button>
          <button class="btn danger" onClick=${confirmLeave}>보너스 포기하고 나가기</button>
        </div>
      </div>`}

      ${ask === 'early' && html`<div class="focus-confirm">
        <div class="bold">아직 5분이 안 됐어요 (${M.fmtDur(sec)})</div>
        <div class="small muted">${remainMin}분만 더 집중하면 펫 +${nextXp} XP 보너스를 받아요! (5분 미만 완료 시 0 XP)</div>
        <div class="row" style="gap:8px;margin-top:8px">
          <button class="btn primary grow" onClick=${() => { sfx('tap'); setAsk(null); }}>계속 집중하기</button>
          <button class="btn" onClick=${finishNow}>그냥 정지</button>
        </div>
      </div>`}

      <div class="focus-hint">${dim ? '화면을 살짝 누르면 버튼이 나타나요' : '10초 동안 화면을 안 건드리면 눈이 편한 시계 모드로 바뀌어요'}</div>
    </div>
  </div>`;
}
