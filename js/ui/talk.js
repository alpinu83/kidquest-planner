// Family Talk — 가족 단체 톡방 (실시간 동기화 · 안 읽은 숫자 · 스티커)
import { html, useState, useEffect, useRef, useStore, Icon, Modal, toast } from './core.js';
import { memberInfo, memberIds, talkMsgs, markRead, sendTalk, unreadReaders, PARENTS, enablePush, testPush, thisDevicePush, notifPermission, pushSupported, isIOS, isStandalone, setPushMember, deviceId, pushLost } from '../members.js';
import { E, hhmm, DAY_NAMES, sfx } from '../util.js';

const STICKERS = ['Red heart', 'Smiling face with hearts', 'Party popper', 'Hundred points', 'Trophy', 'Thinking face', 'Sleeping face', 'Sparkles', 'Glowing star', 'Hot beverage', 'Books', 'Soccer ball'];

export function Avatar({ id, size = 40, ring = false, info = null }) {
  const m = info || memberInfo(id);
  return html`<span class="avatar" style=${`width:${size}px;height:${size}px;background:${m.soft || '#F1F5F9'};${ring ? `box-shadow:0 0 0 2px #fff,0 0 0 4px ${m.color}` : ''}`} title=${m.name}>
    <img src=${m.img} alt="" />
  </span>`;
}

function dateHeader(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 ${DAY_NAMES[d.getDay()]}요일`;
}

function TalkInput({ me, color }) {
  const inputRef = useRef(null);
  const [text, setText] = useState('');
  const [stickers, setStickers] = useState(false);

  function send() {
    const v = text.trim();
    if (!v) return;
    sendTalk(me, { text: v.slice(0, 1000) });
    setText('');
    sfx('tap');
    if (inputRef.current) { inputRef.current.style.height = ''; inputRef.current.focus(); }
  }
  function sendSticker(s) {
    sendTalk(me, { sticker: s });
    setStickers(false);
    sfx('good');
  }
  function onKey(e) {
    if (e.isComposing || e.keyCode === 229) return; // 한글 조합 중 Enter 무시
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
  }
  function autoGrow(e) {
    const el = e.target;
    setText(el.value);
    if (!el.value) { if (el.style.height) el.style.height = ''; return; }
    el.style.height = 'auto';
    const next = Math.min(120, el.scrollHeight) + 'px';
    if (el.style.height !== next) el.style.height = next;
  }

  return html`
    ${stickers && html`<div class="talk-stickers">${STICKERS.map((s) => html`<button key=${s} onClick=${() => sendSticker(s)}><img src=${E(s)} alt="" /></button>`)}</div>`}
    <div class="talk-input">
      <button class=${'icon-btn' + (stickers ? ' on' : '')} aria-label="스티커" onClick=${() => setStickers(!stickers)}><${Icon} name="smile" size=${22} /></button>
      <textarea ref=${inputRef} rows="1" class="textarea" placeholder="메시지 입력" value=${text} onInput=${autoGrow} onKeyDown=${onKey}></textarea>
      <button class="btn primary" style=${`background:${color}`} disabled=${!text.trim()} onClick=${send} aria-label="보내기"><${Icon} name="send" size=${18} /></button>
    </div>`;
}

export function TalkView({ me }) {
  useStore();
  const msgs = talkMsgs();
  const ids = memberIds();
  const listRef = useRef(null);
  const [away, setAway] = useState(false); // 예전 메시지 보는 중 (아래에서 멀리 올라감)
  const [newCount, setNewCount] = useState(0);
  const [help, setHelp] = useState(false);
  const lastTs = msgs.length ? msgs[msgs.length - 1].ts : 0;
  const lastBy = msgs.length ? msgs[msgs.length - 1].by : null;
  const first = useRef(true);

  // 구성원 정보(펫 XP 계산 포함)는 메시지마다 다시 계산하지 않고 렌더당 1회만 계산
  const byId = {};
  for (const id of ids) byId[id] = memberInfo(id);
  const infoOf = (id) => byId[id] || (byId[id] = memberInfo(id));
  const meInfo = infoOf(me);

  const distFromBottom = () => { const el = listRef.current; return el ? el.scrollHeight - el.scrollTop - el.clientHeight : 0; };
  function toBottom(smooth = true) {
    const el = listRef.current;
    if (!el) return;
    if (smooth && el.scrollTo) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' }); else el.scrollTop = el.scrollHeight;
    setNewCount(0);
    setAway(false);
  }
  function onScroll() {
    const far = distFromBottom() > 240;
    if (far !== away) setAway(far);
    if (!far && newCount) setNewCount(0);
  }

  useEffect(() => {
    // 처음 열 때, 내가 보낸 메시지, 또는 맨 아래 근처에 있을 때만 자동으로 내려감
    if (first.current || lastBy === me || distFromBottom() < 240) { toBottom(!first.current); first.current = false; }
    else setNewCount((n) => n + 1);
    if (document.visibilityState === 'visible') markRead(me);
  }, [lastTs, me]);
  useEffect(() => {
    const on = () => document.visibilityState === 'visible' && markRead(me);
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, [me]);

  const rows = [];
  let prev = null;
  let prevDay = '';
  for (const m of msgs) {
    const day = new Date(m.ts).toDateString();
    if (!prev || prevDay !== day) rows.push(html`<div class="talk-day" key=${'d' + m.ts}><span>${dateHeader(m.ts)}</span></div>`);
    const mine = m.by === me;
    const head = !prev || prev.by !== m.by || m.ts - prev.ts > 3 * 60000 || prevDay !== day;
    const who = infoOf(m.by);
    const unread = unreadReaders(m, ids);
    const meta = html`<div class="talk-meta">${unread > 0 && html`<b>${unread}</b>`}<span>${hhmm(m.ts)}</span></div>`;
    const body = m.sticker
      ? html`<img class="talk-sticker" src=${E(m.sticker)} alt="" />`
      : html`<div class="talk-bubble" style=${mine ? `background:${meInfo.color}` : ''}>${m.text}</div>`;
    rows.push(html`<div key=${m.id} class=${'talk-row ' + (mine ? 'mine' : 'other') + (head ? ' head' : '')}>
      ${!mine && html`<div class="talk-av">${head && html`<${Avatar} id=${m.by} info=${who} size=${40} />`}</div>`}
      <div class="talk-col">
        ${!mine && head && html`<div class="talk-name">${who.name}</div>`}
        <div class="talk-line">${mine && meta}${body}${!mine && meta}</div>
      </div>
    </div>`);
    prev = m;
    prevDay = day;
  }

  return html`<div class="talk fade-in">
    <div class="talk-top">
      <div class="talk-members">${ids.map((id) => html`<${Avatar} key=${id} id=${id} info=${infoOf(id)} size=${30} ring=${id === me} />`)}</div>
      <div class="grow"><b>우리 가족 톡</b><div class="tiny muted">${ids.map((id) => infoOf(id).name).join(' · ')}</div></div>
      <div class="tiny muted">나: <b style=${`color:${meInfo.color}`}>${meInfo.name}</b></div>
      <button class="icon-btn sm" aria-label="알림 설정" title="알림 설정" onClick=${() => setHelp(true)}><${Icon} name="bell" size=${17} /></button>
    </div>
    ${help && html`<${NotifyHelp} me=${me} onClose=${() => setHelp(false)} />`}
    <div class="talk-list" ref=${listRef} onScroll=${onScroll}>
      ${msgs.length === 0 && html`<div class="empty"><img src=${E('Speech balloon')} alt="" /><div class="bold" style="color:var(--text-2)">첫 메시지를 보내 보세요!</div><div class="small">가족 모두가 같은 방에서 이야기해요</div></div>`}
      ${rows}
    </div>
    ${(away || newCount > 0) && html`<button class=${'talk-down' + (newCount ? ' has-new' : '')} aria-label="최근 메시지로" onClick=${() => toBottom(true)}>${newCount ? html`<span>새 메시지 ${newCount}</span>` : ''}<${Icon} name="chevron-down" size=${22} stroke=${2.6} /></button>`}
    <${TalkInput} me=${me} color=${meInfo.color} />
  </div>`;
}

// 부모 화면에서 아이 기기로 들어온 경우: 아빠/엄마 중 누구인지 한 번 고르기 (비밀번호 없음)
export function WhoAmIParent({ onPick }) {
  return html`<div class="card" style="max-width:420px;margin:24px auto;text-align:center">
    <div class="bold" style="font-size:18px;margin-bottom:12px">누구로 대화할까요?</div>
    <div class="row" style="justify-content:center;gap:16px">${PARENTS.map((p) => html`<button key=${p.id} class="who-btn" onClick=${() => onPick(p.id)}><${Avatar} id=${p.id} size=${64} /><b>${memberInfo(p.id).name}</b></button>`)}</div>
  </div>`;
}

// 이 기기에서 알림 받기 (앱 자체 푸시 + 아이콘 숫자)
export function PushPanel({ me, compact = false }) {
  useStore();
  const [perm, setPerm] = useState(notifPermission());
  const [busy, setBusy] = useState(false);
  const mine = thisDevicePush();
  const on = perm === 'granted' && mine;
  const needHome = isIOS() && !isStandalone();
  async function turnOn() {
    setBusy(true);
    const r = await enablePush(me);
    setBusy(false);
    setPerm(notifPermission());
    if (r.ok) { toast('이 기기에서 알림을 받아요!', 'Speech balloon'); testPush(); }
    else if (r.reason === 'ios-home') toast('홈 화면에 추가한 KidQuest 앱에서 눌러 주세요', 'Thinking face');
    else if (r.reason === 'denied') toast('기기 설정에서 KidQuest 알림을 허용해 주세요', 'Thinking face');
    else toast('알림을 켜지 못했어요' + (r.msg ? ': ' + r.msg : ''), 'Thinking face');
  }
  return html`<div class="stack" style="gap:10px">
    ${needHome && html`<div class="tip small"><${Icon} name="info" size=${16} /><div>아이패드·아이폰은 <b>Safari 공유 → 홈 화면에 추가</b>한 뒤, 홈 화면의 <b>KidQuest 앱</b>에서 알림을 켤 수 있어요.</div></div>`}
    ${!needHome && !pushSupported() && html`<div class="tip small">이 브라우저는 알림을 지원하지 않아요. 홈 화면에 추가한 앱이나 Chrome·Safari 최신 버전에서 열어 주세요.</div>`}
    <div class="row wrap" style="gap:8px">
      <button class="btn ${on ? '' : 'primary'}" disabled=${busy || needHome || !pushSupported()} onClick=${turnOn}><${Icon} name="bell" size=${18} />${on ? `알림 켜짐 ✓ (${memberInfo(mine.member).name})` : perm === 'denied' ? '기기 설정에서 알림 허용 필요' : '이 기기에서 알림 받기'}</button>
      ${on && me && mine.member !== me && html`<button class="btn primary" onClick=${() => { setPushMember(deviceId(), me); toast(`이 기기 알림을 ${memberInfo(me).name}(으)로 받아요`, 'Speech balloon'); testPush(); }}><${Icon} name="bell" size=${18} />${memberInfo(me).name}(으)로 알림 받기</button>`}
    </div>
    ${on && me && mine.member !== me && html`<div class="tip small" style="background:var(--warn-soft)"><div>지금 이 기기의 알림은 <b>${memberInfo(mine.member).name}</b> 앞으로 와요. 다른 사람 화면을 봐도 알림 주인은 바뀌지 않아요.</div></div>`}
    ${!compact && html`<div class="tiny muted">켜 두면 가족톡이 오거나 내일 날씨 알림이 올 때 앱이 꺼져 있어도 알림이 오고, 앱 아이콘에 안 읽은 톡 숫자가 표시돼요.</div>`}
  </div>`;
}
export function NotifyHelp({ me, onClose }) {
  return html`<${Modal} title=${memberInfo(me).name + '의 알림'} icon="Speech balloon" onClose=${onClose}><${PushPanel} me=${me} /><//>`;
}

// 알림이 꺼졌을 때 화면 아래쪽에 뜨는 안내 (Android Chrome은 잘 안 여는 사이트의 알림 권한을 자동으로 끄기도 함)
export function PushLostBanner() {
  useStore();
  const [hide, setHide] = useState(() => { try { return sessionStorage.getItem('kq2_pushlost_hide') === '1'; } catch (_) { return false; } });
  const [busy, setBusy] = useState(false);
  const lost = pushLost();
  if (!lost || hide) return null;
  const name = memberInfo(lost.who).name;
  const android = /Android/.test(navigator.userAgent);
  const close = () => { try { sessionStorage.setItem('kq2_pushlost_hide', '1'); } catch (_) {} setHide(true); };
  async function fix() {
    setBusy(true);
    const r = await enablePush(lost.who);
    setBusy(false);
    if (r.ok) { toast(name + ' 알림을 다시 켰어요', 'Speech balloon'); testPush(); }
    else if (r.reason === 'ios-home') toast('홈 화면에 추가한 KidQuest 앱에서 눌러 주세요', 'Thinking face');
    else if (r.reason === 'denied') toast('기기 설정 → 알림에서 KidQuest(또는 Chrome) 알림을 허용해 주세요', 'Thinking face');
    else toast('알림을 켜지 못했어요' + (r.msg ? ': ' + r.msg : ''), 'Thinking face');
  }
  return html`<div style="position:fixed;left:10px;right:10px;bottom:calc(env(safe-area-inset-bottom) + 84px);z-index:80;max-width:560px;margin:0 auto;background:#FEE2E2;border:1px solid #FCA5A5;border-radius:16px;padding:10px 12px;box-shadow:0 6px 20px rgba(0,0,0,.12)">
    <div class="row" style="gap:8px;align-items:flex-start">
      <${Icon} name="bell" size=${20} />
      <div class="grow small"><b>${lost.why === 'noparent' ? '부모님 알림 받는 기기가 없어요' : '이 기기 알림이 꺼졌어요'}</b>
        <div class="tiny">저녁 숙제 미완료 알림과 일요일 주간 리포트를 못 받아요.${lost.perm === 'denied' ? ' 기기 설정 → 알림에서 KidQuest(Chrome) 알림을 먼저 허용해 주세요.' : ''}${android && !isStandalone() ? ' Chrome 탭에서 쓰면 잘 안 여는 사이트로 보고 알림이 자동으로 꺼질 수 있어요. Chrome 메뉴(⋮) → 홈 화면에 추가(앱 설치) 후 그 앱에서 켜 두면 자동으로 꺼지지 않아요.' : ''}</div></div>
      <button class="icon-btn sm" title="닫기" onClick=${close}><${Icon} name="x" size=${14} /></button>
    </div>
    <div class="row" style="gap:6px;margin-top:8px"><button class="btn sm primary" disabled=${busy || lost.perm === 'denied'} onClick=${fix}><${Icon} name="bell" size=${14} />${name}(으)로 알림 다시 켜기</button></div>
  </div>`;
}
