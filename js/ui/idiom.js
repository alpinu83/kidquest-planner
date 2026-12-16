// 오늘의 사자성어 · 속담 미션: 뜻과 예문을 배우고 → 4문제 퀴즈로 습득
import { html, useState, useMemo, Icon, Emo, Modal, Bar, toast, celebrate, Reward } from './core.js';
import * as M from '../model.js';
import { speak, sfx, vibrate, todayKey, hhmm } from '../util.js';
import { REWARDS } from '../../data/shop.js';

export function KoreanCard({ kid, date, onOpen }) {
  const pair = M.koreanFor(kid, date);
  const done = M.koreanDone(kid, date);
  if (!pair || !pair.idiom || !pair.proverb) return null;
  return html`<section class="card kr-card">
    <button class=${'kr-row' + (done ? ' done' : '')} onClick=${onOpen}>
      <img src=${'./assets/emoji/scroll.png'} alt="" width="44" height="44" />
      <div class="grow" style="min-width:0">
        <div class="kr-cat">사자성어 · 속담 미션</div>
        <div class="kr-ref">${pair.idiom.w} <span class="kr-hanja">${pair.idiom.h}</span></div>
        <div class="kr-pre">${pair.proverb.t}</div>
      </div>
      ${done ? html`<span class="badge good"><${Icon} name="check" size=${14} />완료</span>` : html`<${Reward} n=${REWARDS.korean} />`}
    </button>
  </section>`;
}

export function KoreanModal({ kid, date, onClose }) {
  const pair = useMemo(() => M.koreanFor(kid, date), [kid.id, date]);
  const done = M.koreanDone(kid, date);
  const quiz = useMemo(() => M.koreanQuiz(kid, date, pair), [kid.id, date, pair.idiom.id, pair.proverb.id]);
  const isToday = date === todayKey(0);
  const [step, setStep] = useState(done ? 'done' : 'learn');
  const [qi, setQi] = useState(0);
  const [picked, setPicked] = useState(null);
  const [wrong, setWrong] = useState(false);
  const [mistakes, setMistakes] = useState(0);

  const { idiom, proverb } = pair;
  const cur = quiz[qi];

  function startQuiz() {
    sfx('tap');
    setQi(0); setPicked(null); setWrong(false); setMistakes(0);
    setStep('quiz');
  }

  function choose(choice) {
    if (picked === cur.ans) return;
    if (choice === cur.ans) {
      setPicked(choice);
      setWrong(false);
      sfx('good');
      vibrate(12);
      setTimeout(() => {
        if (qi + 1 < quiz.length) {
          setQi(qi + 1);
          setPicked(null);
          setWrong(false);
        } else {
          finish();
        }
      }, 550);
    } else {
      setPicked(choice);
      setWrong(true);
      setMistakes((m) => m + 1);
      sfx('bad');
      vibrate(35);
    }
  }

  function finish() {
    if (!isToday) {
      toast('연습 완료! 오늘 날짜에서 완료하면 달란트를 받아요', 'Glowing star');
      setStep('done');
      return;
    }
    const t = M.completeKorean(kid.id, date, pair, mistakes);
    if (t > 0) {
      sfx('coin');
      celebrate(1);
      toast(`사자성어·속담 미션 완료! 달란트 +${t}`, 'Coin');
    } else {
      sfx('good');
      toast('복습 완료! 아주 잘했어요', 'Glowing star');
    }
    setStep('done');
  }

  return html`<${Modal} title="오늘의 사자성어 · 속담" icon="Scroll" onClose=${onClose}>
    <div class="stack kr-modal" style="gap:12px">
      <div class="row between wrap" style="gap:6px">
        <div class="bv-steps">
          <span class=${step === 'learn' ? 'on' : 'ok'}>1. 배우기</span>
          <span class=${step === 'quiz' ? 'on' : step === 'done' ? 'ok' : ''}>2. 퀴즈 4문제</span>
          <span class=${step === 'done' ? 'ok' : ''}>3. 완료</span>
        </div>
        <${Reward} n=${REWARDS.korean} />
      </div>

      ${step === 'learn' && html`
        <div class="kr-box idiom">
          <div class="row between">
            <span class="badge accent">오늘의 사자성어</span>
            <button class="btn sm" onClick=${() => speak(`${idiom.w}. ${idiom.m}. 예문. ${idiom.ex}`, 'ko-KR', 0.9)}><${Icon} name="volume-2" size=${15} />듣기</button>
          </div>
          <div class="kr-word">${idiom.w} <span class="kr-hanja-lg">${idiom.h}</span></div>
          <div class="row wrap" style="gap:5px;margin-top:6px">
            ${idiom.c.map((ch, i) => html`<span key=${i} class="kr-char">${ch}</span>`)}
          </div>
          <div class="kr-mean">${idiom.m}</div>
          <div class="kr-ex">💬 ${idiom.ex}</div>
        </div>

        <div class="kr-box proverb">
          <div class="row between">
            <span class="badge good">오늘의 속담</span>
            <button class="btn sm" onClick=${() => speak(`${proverb.t}. ${proverb.m}. 예문. ${proverb.ex}`, 'ko-KR', 0.9)}><${Icon} name="volume-2" size=${15} />듣기</button>
          </div>
          <div class="kr-prov">“${proverb.t}”</div>
          <div class="kr-mean">${proverb.m}</div>
          <div class="kr-ex">💬 ${proverb.ex}</div>
        </div>

        <div class="row between wrap" style="gap:8px;margin-top:4px">
          <span class="tiny muted">지금까지 익힌 사자성어·속담 ${pair.learnedCount}세트</span>
          <button class="btn primary lg grow" onClick=${startQuiz}><${Icon} name="play" size=${18} />뜻 익혔어요 · 문제 풀기 (4문제)</button>
        </div>
      `}

      ${step === 'quiz' && cur && html`
        <${Bar} pct=${((qi + 1) / quiz.length) * 100} />
        <div class="row between">
          <span class="badge accent">${cur.tag}</span>
          <span class="small muted bold">${qi + 1} / ${quiz.length}</span>
        </div>
        <div class="kr-q">${cur.q}</div>
        <div class="stack" style="gap:8px">
          ${cur.choices.map((ch, idx) => {
            const isOk = picked === cur.ans && ch === cur.ans;
            const isBad = wrong && picked === ch;
            return html`<button key=${idx} class=${'kr-opt' + (isOk ? ' ok' : '') + (isBad ? ' bad' : '')} onClick=${() => choose(ch)}>
              <span class="kr-opt-n">${idx + 1}</span>
              <span class="grow" style="text-align:left">${ch}</span>
            </button>`;
          })}
        </div>
        ${wrong && html`<div class="tip small" style="background:#FFFBEB"><${Emo} name="Light bulb" size=${18} /><div><b>힌트:</b> ${cur.hint}</div></div>`}
        <div class="row" style="justify-content:flex-start">
          <button class="btn sm" onClick=${() => setStep('learn')}><${Icon} name="chevron-left" size=${15} />뜻 다시 보기</button>
        </div>
      `}

      ${step === 'done' && html`
        <div class="tip" style="background:var(--good-soft)">
          <${Emo} name="Party popper" size=${24} />
          <div>
            <b>오늘의 사자성어·속담 완료!</b>
            ${done && done.at ? html`<div class="tiny muted">${hhmm(done.at)} 완료${done.mistakes === 0 ? ' · 한 번에 만점!' : ''}</div>` : ''}
          </div>
        </div>
        <div class="kr-box idiom">
          <div class="kr-word" style="font-size:20px">${idiom.w} <span class="kr-hanja-lg" style="font-size:15px">${idiom.h}</span></div>
          <div class="kr-mean">${idiom.m}</div>
        </div>
        <div class="kr-box proverb">
          <div class="kr-prov" style="font-size:17px">“${proverb.t}”</div>
          <div class="kr-mean">${proverb.m}</div>
        </div>
        <div class="row" style="gap:8px">
          <button class="btn grow" onClick=${() => setStep('learn')}>뜻 다시 보기</button>
          <button class="btn primary grow" onClick=${startQuiz}>퀴즈 다시 풀기</button>
        </div>
      `}
    </div>
  <//>`;
}
