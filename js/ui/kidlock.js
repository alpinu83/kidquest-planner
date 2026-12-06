// 아이별 비밀번호: 프로필에 들어갈 때 4자리 확인 · 아이가 직접 설정/변경
import { html, useState, useEffect, Icon, Modal, toast } from './core.js';
import * as M from '../model.js';
import { getMe, setMe } from '../members.js';
import { E, sfx, vibrate } from '../util.js';

function Pad({ value, onPress, onBack, err }) {
  return html`<div>
    <div class="pin-dots" style=${err ? 'animation:shake .4s' : ''}>${[0, 1, 2, 3].map((i) => html`<i class=${i < value.length ? 'on' : ''}></i>`)}</div>
    <div class="pin-pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => html`<button onClick=${() => onPress(String(n))}>${n}</button>`)}<span></span><button onClick=${() => onPress('0')}>0</button><button onClick=${onBack}><${Icon} name="undo-2" /></button></div>
  </div>`;
}

// 비밀번호가 있는 프로필에 들어갈 때 보이는 화면
export function KidLockScreen({ kid, onBack, onUnlock }) {
  const [v, setV] = useState('');
  const [err, setErr] = useState(false);
  const [trust, setTrust] = useState(getMe() === kid.id);
  const lockKey = 'kq2_kidpin_lock_' + kid.id;
  const failKey = 'kq2_kidpin_fail_' + kid.id;
  const lockUntil = () => Number(sessionStorage.getItem(lockKey) || 0);
  const [, force] = useState(0);
  useEffect(() => { const t = setInterval(() => force((x) => x + 1), 1000); return () => clearInterval(t); }, []);
  const locked = lockUntil() > Date.now();
  async function press(d) {
    if (locked || v.length >= 4) return;
    const nv = v + d;
    setV(nv);
    if (nv.length < 4) return;
    const hash = await M.kidPinHash(kid.id, nv);
    const l = M.kidLock(kid);
    if (l && hash === l.hash) {
      sessionStorage.setItem('kq2_kid_ok_' + kid.id, hash);
      sessionStorage.removeItem(failKey);
      if (trust) localStorage.setItem('kq2_kid_trust_' + kid.id, hash);
      else localStorage.removeItem('kq2_kid_trust_' + kid.id);
      setMe(kid.id);
      sfx('good');
      onUnlock && onUnlock();
    } else {
      // 5번 틀리면 1분 잠금
      const fails = Number(sessionStorage.getItem(failKey) || 0) + 1;
      sessionStorage.setItem(failKey, String(fails));
      if (fails >= 5) { sessionStorage.setItem(lockKey, String(Date.now() + 60000)); sessionStorage.setItem(failKey, '0'); }
      sfx('bad'); vibrate(30);
      setErr(true);
      setTimeout(() => { setV(''); setErr(false); }, 500);
    }
  }
  const waitSec = Math.ceil((lockUntil() - Date.now()) / 1000);
  return html`<div class="picker"><div class="picker-inner fade-in" style="max-width:360px;text-align:center">
    <img src=${E('Locked')} width="72" height="72" alt="" />
    <h2 style="font-size:24px;font-weight:900;margin-top:8px">${kid.profile.name}의 비밀번호</h2>
    <div class="muted small" style="margin-top:4px">${locked ? `여러 번 틀려서 잠겼어요 · ${waitSec}초 뒤 다시` : '4자리 숫자를 눌러 주세요'}</div>
    <${Pad} value=${v} err=${err} onPress=${press} onBack=${() => setV(v.slice(0, -1))} />
    <label class="row small" style="justify-content:center;margin-top:12px"><input type="checkbox" checked=${trust} onChange=${(e) => setTrust(e.target.checked)} />내 기기예요 · 이 기기에서는 다시 묻지 않기</label>
    <div class="row" style="justify-content:center;margin-top:14px"><button class="btn" onClick=${onBack}><${Icon} name="chevron-left" size=${18} />다른 사람 선택</button></div>
    <div class="tiny muted" style="margin-top:10px">비밀번호를 잊었으면 부모님께 초기화를 부탁하세요.</div>
  </div></div>`;
}

// 아이가 직접 비밀번호를 만들거나 바꾸는 창
export function KidPinSetModal({ kid, onClose }) {
  const has = !!M.kidLock(kid);
  const [step, setStep] = useState(1);
  const [first, setFirst] = useState('');
  const [v, setV] = useState('');
  const [err, setErr] = useState(false);
  async function press(d) {
    if (v.length >= 4) return;
    const nv = v + d;
    setV(nv);
    if (nv.length < 4) return;
    if (step === 1) { setTimeout(() => { setFirst(nv); setV(''); setStep(2); }, 150); return; }
    if (nv !== first) {
      sfx('bad'); setErr(true);
      toast('두 번 누른 번호가 달라요. 처음부터 다시 해요', 'Thinking face');
      setTimeout(() => { setV(''); setFirst(''); setStep(1); setErr(false); }, 600);
      return;
    }
    const hash = await M.setKidPin(kid.id, nv);
    if (getMe() === kid.id) localStorage.setItem('kq2_kid_trust_' + kid.id, hash);
    sfx('good');
    toast('비밀번호를 저장했어요. 다른 기기에서 내 프로필을 열 때 물어봐요', 'Locked', 3500);
    onClose();
  }
  return html`<${Modal} title=${has ? '비밀번호 바꾸기' : '내 비밀번호 만들기'} icon="Locked" onClose=${onClose}>
    <div class="muted small" style="text-align:center">${step === 1 ? '새 비밀번호 4자리를 눌러 주세요' : '한 번 더 똑같이 눌러 주세요'}</div>
    <${Pad} value=${v} err=${err} onPress=${press} onBack=${() => setV(v.slice(0, -1))} />
    ${has && html`<div class="row" style="justify-content:center;margin-top:12px"><button class="btn sm" onClick=${() => { M.clearKidPin(kid.id); localStorage.removeItem('kq2_kid_trust_' + kid.id); toast('비밀번호를 껐어요', 'Locked'); onClose(); }}>비밀번호 끄기</button></div>`}
    <div class="tiny muted" style="text-align:center;margin-top:8px">언니·오빠·동생이 내 프로필을 열지 못하게 해요. 부모님은 부모 관리에서 초기화할 수 있어요.</div>
  <//>`;
}
