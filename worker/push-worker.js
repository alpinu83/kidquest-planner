// KidQuest Push Worker (Cloudflare Workers, 무료)
// 앱(GitHub Pages)이 보낸 요청을 받아 가족 기기들에 Web Push(앱 알림 + 아이콘 숫자)를 보냅니다.
// 필요한 환경 변수: VAPID_PUBLIC (공개키), VAPID_PRIVATE_JWK (비밀키 JWK 문자열, Secret), VAPID_SUBJECT (mailto:)
// 예약 알림(크론): FAMILY_CODE (가족 코드, Secret) · 트리거 */5 8-15 * * * (UTC = 한국 17:00~00:55, 5분마다)
const DB = 'https://kidquest-family-default-rtdb.asia-southeast1.firebasedatabase.app';
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, GET, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' };
const enc = new TextEncoder();

const b64uEnc = (buf) => {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const b64uDec = (str) => {
  const s = atob(str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4));
  const u8 = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
  return u8;
};
const concat = (...arrs) => {
  const out = new Uint8Array(arrs.reduce((n, a) => n + a.length, 0));
  let o = 0;
  for (const a of arrs) { out.set(a, o); o += a.length; }
  return out;
};

async function hkdf(salt, ikm, info, len) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, len * 8));
}

// RFC 8291 (aes128gcm) 페이로드 암호화
async function encryptPayload(payload, p256dh, auth) {
  const uaPub = b64uDec(p256dh), authSecret = b64uDec(auth);
  const asKeys = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPub = new Uint8Array(await crypto.subtle.exportKey('raw', asKeys.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPub, { name: 'ECDH', namedCurve: 'P-256' }, true, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey, $public: uaKey }, asKeys.privateKey, 256));
  const keyInfo = concat(enc.encode('WebPush: info\0'), uaPub, asPub);
  const ikm = await hkdf(authSecret, shared, keyInfo, 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const aesKey = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const plain = concat(enc.encode(payload), new Uint8Array([2]));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aesKey, plain));
  const rs = new Uint8Array([0, 0, 16, 0]); // 4096
  return concat(salt, rs, new Uint8Array([asPub.length]), asPub, cipher);
}

let signKey = null;
async function vapidJwt(aud, env) {
  if (!signKey) {
    const jwk = JSON.parse(env.VAPID_PRIVATE_JWK);
    signKey = await crypto.subtle.importKey('jwk', { ...jwk, key_ops: ['sign'] }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  }
  const header = b64uEnc(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64uEnc(enc.encode(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: env.VAPID_SUBJECT || 'mailto:admin@example.com' })));
  const data = enc.encode(`${header}.${claims}`);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, signKey, data));
  return `${header}.${claims}.${b64uEnc(sig)}`;
}

async function sendPush(sub, payload, env) {
  const body = await encryptPayload(JSON.stringify(payload), sub.keys.p256dh, sub.keys.auth);
  const jwt = await vapidJwt(new URL(sub.endpoint).origin, env);
  return fetch(sub.endpoint, {
    method: 'POST',
    headers: { TTL: '86400', Urgency: 'high', 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', Authorization: `vapid t=${jwt}, k=${env.VAPID_PUBLIC}` },
    body
  });
}

const getJson = async (path, q = '') => { const r = await fetch(`${DB}/${path}.json${q ? '?' + q : ''}`); return r.ok ? r.json() : null; };

function unreadFor(member, talk) {
  const lr = Number(((talk && talk.reads) || {})[member] || 0);
  let n = 0;
  for (const m of Object.values((talk && talk.msgs) || {})) if (m && m.by !== member && m.ts > lr) n++;
  return n;
}


// ---------- 발송 (앱 요청 · 예약 알림 공용) ----------
async function deliver(fam, b, env) {
  const subs = (await getJson(`families/${fam}/pushSubs`)) || {};
  const kind = b.kind || 'talk';
  const talk = kind === 'talk' || kind === 'weather' || kind === 'direct' ? await getJson(`families/${fam}/talk`) : null;
  const base = String(b.base || '').slice(0, 200);
  const jobs = [];
  for (const [id, s] of Object.entries(subs)) {
    if (!s || !s.endpoint || !s.keys) continue;
    let direct = null;
    if (kind === 'direct') {
      // 가족 구성원별 맞춤 알림 (저녁 숙제 알림 · 주간 리포트)
      direct = (Array.isArray(b.messages) ? b.messages.slice(0, 10) : []).find((m) => Array.isArray(m.members) && m.members.includes(s.member));
      if (!direct) continue;
    }
    if (kind === 'talk' && s.member === b.from) continue;
    if (kind === 'test' && id !== b.deviceId) continue;
    if (kind === 'weather' && s.weather === false) continue;
    const badge = s.member ? unreadFor(s.member, talk) : 0;
    let payload;
    if (kind === 'talk') {
      const url = s.member === 'dad' || s.member === 'mom' ? `${base}#/parent/talk` : `${base}#/kid/${s.member}/talk`;
      payload = { title: `가족톡 · ${String(b.fromName || '').slice(0, 20)}`, body: String(b.text || '').slice(0, 300), url, badge, tag: 'kq-talk' };
    } else if (kind === 'weather') {
      payload = { title: String(b.title || '내일 날씨').slice(0, 60), body: String(b.text || '').slice(0, 500), url: base, badge, tag: 'kq-weather' };
    } else if (kind === 'direct') {
      payload = { title: String(direct.title || 'KidQuest').slice(0, 60), body: String(direct.body || '').slice(0, 500), url: base + String(direct.url || ''), badge, tag: String(direct.tag || 'kq-direct').slice(0, 30) };
    } else {
      payload = { title: 'KidQuest 알림 테스트', body: '이 기기로 알림이 잘 와요! 🎉', url: base, badge, tag: 'kq-test' };
    }
    jobs.push(sendPush(s, payload, env).then(async (r) => {
      if (r.status === 404 || r.status === 410) await fetch(`${DB}/families/${fam}/pushSubs/${id}.json`, { method: 'DELETE' });
      return { id, status: r.status };
    }).catch((e) => ({ id, error: String(e) })));
  }
  return Promise.all(jobs);
}

// ---------- 예약 알림: 내일 날씨 · 저녁 남은 숙제 · 일요일 주간 리포트 ----------
// (예전 GitHub Actions 스크립트 scripts/weather_push.py, scripts/study_push.py 와 같은 규칙)
const APP_URL = 'https://alpinu83.github.io/kidquest-planner/';
const PARENTS = ['dad', 'mom'];
const STUDY_SUBJ = ['수학', '영어', '국어', '과학', '사회', '학습지', '숙제', '영단어'];
const STUDY_WORDS = /(풀기|풀이|읽기|문제|숙제|공부|학습|쓰기|복습|예습|구몬|빠작|단어|독해|연산|p\.\s?\d)/;
const CITIES = {
  seoul: [37.5665, 126.978, '서울'], gangnam: [37.4979, 127.0276, '서울 강남·서초'], bundang: [37.3827, 127.1189, '성남·분당'],
  dongtan: [37.2006, 127.0736, '화성·동탄'], suwon: [37.2636, 127.0286, '수원'], incheon: [37.4563, 126.7052, '인천'],
  yongin: [37.2411, 127.1776, '용인'], daejeon: [36.3504, 127.3845, '대전'], daegu: [35.8714, 128.6014, '대구'],
  busan: [35.1796, 129.0756, '부산'], gwangju: [35.1595, 126.8526, '광주'], jeju: [33.4996, 126.5312, '제주']
};
const DOW_KO = ['일', '월', '화', '수', '목', '금', '토'];
const vals = (o) => (Array.isArray(o) ? o : Object.values(o || {})).filter(Boolean);
const dowOf = (s) => new Date(s + 'T00:00:00Z').getUTCDay();
const addD = (s, n) => new Date(Date.parse(s + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const putJson = (path, v) => fetch(DB + '/' + path + '.json', { method: 'PUT', body: JSON.stringify(v) });
const isStudy = (t) => !t.noTimer && (t.source === 'workbook' || STUDY_SUBJ.includes(t.subject || '') || STUDY_WORDS.test(String(t.title || '')));
function fmt(sec) {
  sec = Math.floor(sec); const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
  if (h) return m ? h + '시간 ' + m + '분' : h + '시간';
  return m ? m + '분' : (sec === 0 ? '0분' : sec + '초');
}
const timerSec = (tm, nowMs) => !tm ? 0 : Math.max(0, Math.floor(Number(tm.total) || 0)) + (tm.startedAt ? Math.min(3 * 3600, Math.max(0, Math.floor((nowMs - Number(tm.startedAt)) / 1000))) : 0);

function workbookTask(wb, date) {
  const days = (wb.days || []).map(Number);
  if (!wb.active || !days.includes(dowOf(date))) return null;
  const base = wb.baseDate || date;
  if (date < base) return null;
  let steps = 0;
  for (let cur = base; cur < date; cur = addD(cur, 1)) if (days.includes(dowOf(cur))) steps++;
  const ppd = Number(wb.pagesPerDay) || 1, total = Number(wb.totalPages) || 0;
  const start = (Number(wb.startPage) || 1) + steps * ppd;
  if (start > total) return null;
  const end = Math.min(total, start + ppd - 1);
  return { id: 'wb_' + wb.id + '_' + date.replace(/-/g, ''), title: wb.title + ' ' + (start === end ? 'p.' + start : 'p.' + start + '~' + end), subject: wb.subject, source: 'workbook', done: false };
}
function tasksFor(kid, date) {
  const allTasks = kid.tasks || {};
  const stored = allTasks[date] || {};
  const out = {};
  for (const [tid, t] of Object.entries(stored)) if (t) out[tid] = { ...t, id: tid };
  for (const wb of vals(kid.workbooks)) { const t = workbookTask(wb, date); if (t && !out[t.id]) out[t.id] = t; }
  const dw = dowOf(date);
  const habits = {};
  for (const h of vals(kid.habits)) habits['habit_' + h.id] = h;
  for (const [tid, t] of Object.entries(out)) { const h = habits[tid]; if (h && h.weekly && h.days) t.weekly = true; }
  const doneOn = (d, tid) => !!((allTasks[d] || {})[tid] || {}).done;
  for (const [tid, h] of Object.entries(habits)) {
    if (!h.active) continue;
    if (h.dueDow !== undefined && h.dueDow !== null && h.dueDow !== '') {
      if ((h.from && date < h.from) || (h.until && date > h.until) || out[tid]) {
        if (out[tid]) { out[tid].dueDate = addD(date, (Number(h.dueDow) - dw + 7) % 7); out[tid].due = true; }
        continue;
      }
      const win = Math.max(1, Math.min(7, Number(h.window) || 6));
      const k = (Number(h.dueDow) - dw + 7) % 7;
      if (k > win - 1) continue;
      const dueDate = addD(date, k), start = addD(dueDate, -(win - 1));
      const t = { id: tid, title: h.title, subject: h.subject || '숙제', source: 'habit', done: false, due: true, dueDate, noTimer: !!h.noTimer };
      for (let i = 0; i < win; i++) { const d2 = addD(start, i); if (d2 !== date && doneOn(d2, tid)) { t.done = true; t.lockedDone = true; break; } }
      out[tid] = t;
      continue;
    }
    const days = Array.isArray(h.days) && h.days.length ? h.days.map(Number) : null;
    if (days && !days.includes(dw)) continue;
    if ((h.from && date < h.from) || (h.until && date > h.until)) continue;
    if (out[tid]) continue;
    const t = { id: tid, title: h.title, subject: h.subject || '생활', source: 'habit', done: false, weekly: !!(h.weekly && days), noTimer: !!h.noTimer };
    if (t.weekly) {
      const monday = addD(date, -((dw + 6) % 7));
      for (let i = 0; i < 7; i++) { const d = addD(monday, i); if (d !== date && doneOn(d, tid)) { t.done = true; t.lockedDone = true; break; } }
    }
    out[tid] = t;
  }
  return Object.values(out).filter((t) => !t.deleted);
}
const studiedOn = (kid, date, nowMs) => vals((kid.timers || {})[date]).reduce((n, tm) => n + timerSec(tm, nowMs), 0);
function isDue(cfg, defTime, lastKey, today, nowMin, push) {
  if (!cfg || cfg.enabled === false) return false;
  if (push[lastKey] === today) return false;
  const [hh, mm] = String(cfg.time || defTime).split(':').map(Number);
  const t = hh * 60 + mm;
  return nowMin >= t && nowMin < t + 180;
}

// 필요한 데이터만 가져오기 (최근 9일치 숙제·타이머)
async function loadKids(fam, since, withLedger) {
  const ids = Object.keys((await getJson('families/' + fam + '/kids', 'shallow=true')) || {});
  const q = 'orderBy=%22%24key%22&startAt=%22' + since + '%22';
  const kids = await Promise.all(ids.map(async (id) => {
    const p = 'families/' + fam + '/kids/' + id;
    const [profile, tasks, timers, habits, workbooks, academies, ledger] = await Promise.all([
      getJson(p + '/profile'), getJson(p + '/tasks', q), getJson(p + '/timers', q), getJson(p + '/habits'), getJson(p + '/workbooks'), getJson(p + '/academies'),
      withLedger ? getJson(p + '/ledger', 'orderBy=%22date%22&limitToFirst=1').catch(() => null) : null
    ]);
    return { id, profile, tasks: tasks || {}, timers: timers || {}, habits, workbooks, academies, ledger };
  }));
  return kids.filter((k) => k.profile).sort((a, b) => (b.profile.grade || 0) - (a.profile.grade || 0));
}

async function weatherMsg(fam, settings, kids, today) {
  const [lat, lon, city] = CITIES[settings.cityId || 'seoul'] || CITIES.seoul;
  const w = (await (await fetch('https://api.open-meteo.com/v1/forecast?latitude=' + lat + '&longitude=' + lon + '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FSeoul&forecast_days=2')).json()).daily;
  const tmin = Math.round(w.temperature_2m_min[1]), tmax = Math.round(w.temperature_2m_max[1]);
  const prob = w.precipitation_probability_max[1] || 0, code = w.weather_code[1];
  const snow = (code >= 71 && code <= 77) || code === 85 || code === 86;
  const tips = [];
  if (snow) tips.push('눈 소식 · 우산과 미끄럼 안 되는 신발');
  else if (prob >= 40 || (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95) tips.push('우산 꼭 챙기기 (비 ' + prob + '%)');
  if (tmin <= 4) tips.push('두꺼운 외투·목도리'); else if (tmin <= 12) tips.push('따뜻한 겉옷'); else if (tmax >= 27) tips.push('시원한 옷·물통');
  if (tmax - tmin >= 10) tips.push('일교차 ' + (tmax - tmin) + '도 · 겉옷 겹쳐 입기');
  if (!tips.length) tips.push('비 걱정 없는 날');
  const tm = addD(today, 1), dw = dowOf(tm);
  const lines = [city + ' 내일(' + Number(tm.slice(5, 7)) + '/' + Number(tm.slice(8)) + ' ' + DOW_KO[dw] + ') ' + tmin + '°~' + tmax + '°C · 비 ' + prob + '%', '준비물: ' + tips.join(', ')];
  for (const k of kids) {
    const acs = vals(k.academies).filter((a) => (a.days || []).map(Number).includes(dw)).sort((a, b) => String(a.start || '').localeCompare(String(b.start || '')));
    if (acs.length) lines.push(k.profile.name + ': ' + acs.map((a) => a.start + ' ' + a.title + (a.note ? '(' + a.note + ')' : '')).join(', '));
  }
  const text = lines.join('\n');
  return { title: (text.includes('우산') ? '\u2602 ' : '') + '내일 날씨·준비물', text };
}

function homeworkMsgs(kids, today, nowMs) {
  const msgs = [], parentLines = [];
  let allDone = true;
  for (const k of kids) {
    const tasks = tasksFor(k, today);
    const left = tasks.filter((t) => !t.done && !(t.due && (t.dueDate || today) > today));
    const studyLeft = left.filter(isStudy), otherLeft = left.filter((t) => !isStudy(t));
    const sec = studiedOn(k, today, nowMs);
    const studied = sec >= 60 ? ' · 공부 ' + fmt(sec) : '';
    const nm = k.profile.name || k.id;
    if (studyLeft.length) {
      allDone = false;
      const titles = studyLeft.slice(0, 4).map((t) => t.title).join(', ') + (studyLeft.length > 4 ? ' 외 ' + (studyLeft.length - 4) + '개' : '');
      msgs.push({ members: [k.id], title: '숙제가 ' + studyLeft.length + '개 남았어요', body: titles + (otherLeft.length ? '\n그 밖에 할 일 ' + otherLeft.length + '개도 남았어요' : '') + '\n타이머 켜고 시작해 볼까요?', url: '#/kid/' + k.id + '/missions', tag: 'kq-hw' });
      parentLines.push(nm + ': ' + studyLeft.length + '개 남음 (' + studyLeft.slice(0, 3).map((t) => t.title).join(', ') + (studyLeft.length > 3 ? ' 등' : '') + ')' + studied);
    } else if (tasks.length) {
      parentLines.push(nm + ': 숙제 다 했어요' + studied + (otherLeft.length ? ' (생활 할 일 ' + otherLeft.length + '개 남음)' : ''));
    }
  }
  if (parentLines.length) msgs.push({ members: PARENTS, title: allDone ? '오늘 숙제 모두 끝!' : '오늘 숙제 현황', body: parentLines.join('\n'), url: '#/parent/overview', tag: 'kq-hw' });
  return msgs;
}

function weeklyMsgs(kids, today, nowMs) {
  const monday = addD(today, -((dowOf(today) + 6) % 7));
  const msgs = [], parentLines = [];
  for (const k of kids) {
    let total = 0, done = 0, secs = 0;
    const subj = {}, seen = {}, books = [];
    const firstCands = vals(k.ledger).map((e) => e.date).filter(Boolean)
      .concat(Object.entries(k.tasks || {}).filter(([, ts]) => vals(ts).some((t) => t.done)).map(([d]) => d));
    const first = firstCands.length ? firstCands.sort()[0] : today;
    for (let i = 0; i < 7; i++) {
      const d = addD(monday, i);
      if (d > today) break;
      if (d < first) continue;
      for (const tm of vals((k.timers || {})[d])) {
        const s = timerSec(tm, nowMs);
        if (s > 0) { secs += s; let key = tm.subject || '기타'; if (key === '생활') key = '기타'; subj[key] = (subj[key] || 0) + s; }
      }
      for (const t of tasksFor(k, d)) {
        if (t.weekly || t.due) {
          const key = t.id + (t.due ? '|' + (t.dueDate || '') : '');
          const prev = seen[key] || { done: false, due: t.due ? t.dueDate : null };
          prev.done = prev.done || (!!t.done && !t.lockedDone);
          seen[key] = prev;
          continue;
        }
        total++; if (t.done) done++;
      }
      for (const t of vals((k.tasks || {})[d])) if (t.done && t.rec && t.rec.book) books.push(t.rec);
    }
    const counted = Object.values(seen).filter((v) => v.done || !(v.due && v.due > today));
    total += counted.length; done += counted.filter((v) => v.done).length;
    const rate = total ? Math.round((done * 100) / total) : 0;
    const subjTxt = Object.entries(subj).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([s, v]) => s + ' ' + fmt(v)).join(', ');
    const booksTxt = books.map((b) => { const t = Number(b.total) || 0, c = Number(b.correct) || 0; return '「' + b.book + '」' + (t ? ' ' + c + '/' + t + '(' + Math.round((c * 100) / t) + '점)' : ''); }).join(', ');
    const nm = k.profile.name || k.id;
    parentLines.push(nm + ': 공부 ' + fmt(secs) + ' · 숙제 ' + rate + '% (' + done + '/' + total + ')' + (subjTxt ? ' · ' + subjTxt : '') + (booksTxt ? '\n  영어책 ' + booksTxt : ''));
    msgs.push({ members: [k.id], title: '이번 주 공부 리포트', body: '공부 ' + fmt(secs) + ' · 숙제 ' + rate + '% 완료 (' + done + '/' + total + ')' + (booksTxt ? '\n영어책 ' + booksTxt : '') + '\n' + (rate >= 90 ? '정말 잘했어요!' : '다음 주도 화이팅!'), url: '#/kid/' + k.id, tag: 'kq-week' });
  }
  const sun = addD(monday, 6);
  msgs.push({ members: PARENTS, title: '주간 공부 리포트 (' + Number(monday.slice(5, 7)) + '/' + Number(monday.slice(8)) + '~' + Number(sun.slice(5, 7)) + '/' + Number(sun.slice(8)) + ')', body: parentLines.join('\n'), url: '#/parent/report', tag: 'kq-week' });
  return msgs;
}

// force: 'weather' | 'homework' | 'weekly' (즉시 실행) · dry: 보내지 않고 내용만 돌려줌
// ---------- 판독 고친 기록 → 아이별 글씨 주의 안내 (매일 새벽 4시 이후 한 번, 하루치 모아서 바로 반영) ----------
// 앱이 families/{fam}/aiFix/{날짜}/{id} = { kid, ai, fin, st, book, q } 를 남김 (사진 없음, 글자만)
// 최근 14일 기록에서 AI가 잘못 읽은 글자 짝(1↔7)·놓친 단위·놓친 부호를 세어 2번 이상인 것만 aiHints/{아이}.text 로 → /ai/read·/ai/verify 프롬프트에 붙음
const FIX_DAYS = 14;
function fixKinds(ai, fin) {
  const n = (s) => String(s || '').replace(/\s+/g, '').replace(/[|]/g, ',').replace(/\/(?=,|$)/g, '');
  const a = n(ai), b = n(fin);
  if (!a || !b || a === b || a.length > 40 || b.length > 40) return [];
  // 글자 맞추기 (LCS): 바뀐 글자 짝 · AI가 빠뜨린 글자 · AI가 더 읽은 글자
  const L = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const ops = []; let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { i++; j++; continue; }
    if (i < a.length && j < b.length && L[i + 1][j + 1] >= Math.max(L[i + 1][j], L[i][j + 1])) { ops.push({ t: 'sub', x: a[i], y: b[j] }); i++; j++; continue; }
    if (j < b.length && (i >= a.length || L[i][j + 1] >= L[i + 1][j])) { ops.push({ t: 'miss', y: b[j] }); j++; continue; }
    ops.push({ t: 'extra', x: a[i] }); i++;
  }
  if (ops.length > 3 || ops.filter((o) => o.t === 'sub').length > 2) return ['diff']; // 너무 많이 다르면 글씨 문제가 아니라 아이가 답을 바꾼 것일 수 있음 → 짝으로 안 셈
  const out = [];
  const missed = ops.filter((o) => o.t === 'miss').map((o) => o.y).join('');
  if (/^[a-zA-Z²³°]+$/.test(missed) && /\d[a-zA-Z²³°]+$/.test(b)) out.push('unit');
  else if (missed === '-') out.push('minus');
  else if (/^\d+$/.test(missed)) out.push('digit');
  for (const o of ops) if (o.t === 'sub') out.push('p:' + [o.x, o.y].sort().join('↔'));
  return out;
}
const HINT_TEXT = { unit: '숫자 뒤에 작게 쓴 단위 글자를 놓침', minus: '앞의 - 부호를 놓침', digit: '칸 밖이나 끝의 숫자를 놓침' };
async function aiHintsDaily(fam) {
  const kst = new Date(Date.now() + 9 * 3600000);
  const today = kst.toISOString().slice(0, 10);
  if (kst.getUTCHours() < 4) return null;
  const doneDay = await getJson('families/' + fam + '/aiHints/_day');
  if (doneDay === today) return null;
  await putJson('families/' + fam + '/aiHints/_day', today);
  const all = (await getJson('families/' + fam + '/aiFix')) || {};
  const from = new Date(kst.getTime() - FIX_DAYS * 86400000).toISOString().slice(0, 10);
  const by = {};
  for (const [d, m] of Object.entries(all)) {
    if (d < from) { await putJson('families/' + fam + '/aiFix/' + d, null); continue; } // 14일 지난 기록은 지움
    if (d >= today) continue; // 어제까지 하루치
    for (const x of Object.values(m || {})) {
      if (!x || !/^[a-z0-9_-]{1,24}$/i.test(String(x.kid || ''))) continue;
      const k = (by[x.kid] = by[x.kid] || { n: 0, c: {} });
      k.n++;
      for (const t of new Set(fixKinds(x.ai, x.fin))) if (t !== 'diff') k.c[t] = (k.c[t] || 0) + 1;
    }
  }
  const out = {};
  for (const [kid, k] of Object.entries(by)) {
    const top = Object.entries(k.c).filter(([, c]) => c >= 2).sort((p, q) => q[1] - p[1]).slice(0, 6);
    const text = top.map(([t, c]) => (t.startsWith('p:') ? t.slice(2).replace('↔', ' ↔ ') + ' 헷갈림' : HINT_TEXT[t] || t) + ` (${c}번)`).join(', ');
    out[kid] = { at: Date.now(), day: today, fixes: k.n, tips: Object.fromEntries(top), text };
    await putJson('families/' + fam + '/aiHints/' + kid, out[kid]);
  }
  return { day: today, kids: Object.keys(out).length };
}

async function runFamily(fam, env, opt = {}) {
  const kst = new Date(Date.now() + 9 * 3600000);
  const today = opt.today || kst.toISOString().slice(0, 10);
  const nowMin = kst.getUTCHours() * 60 + kst.getUTCMinutes();
  const nowMs = Date.now();
  const settings = (await getJson('families/' + fam + '/settings')) || {};
  const push = settings.push || {};
  const want = {
    weather: opt.force ? opt.force === 'weather' : isDue({ enabled: push.enabled, time: push.time }, '21:00', 'lastSent', today, nowMin, push),
    homework: opt.force ? opt.force === 'homework' : isDue(push.homework || {}, '20:00', 'hwLastSent', today, nowMin, push),
    weekly: opt.force ? opt.force === 'weekly' : dowOf(today) === 0 && isDue(push.weekly || {}, '20:30', 'weeklyLastSent', today, nowMin, push)
  };
  const log = { fam: fam.slice(0, 8) + '…', today, now: kst.toISOString().slice(11, 16), want };
  if (!want.weather && !want.homework && !want.weekly) return log;
  const real = !opt.dry && !opt.force;
  const kids = await loadKids(fam, addD(today, -9), want.weekly);
  if (want.weather) {
    if (real) await putJson('families/' + fam + '/settings/push/lastSent', today);
    const w = await weatherMsg(fam, settings, kids, today);
    log.weather = w;
    if (!opt.dry) log.weatherSent = (await deliver(fam, { kind: 'weather', title: w.title, text: w.text, base: APP_URL }, env)).length;
  }
  if (want.homework) {
    if (real) await putJson('families/' + fam + '/settings/push/hwLastSent', today);
    const m = homeworkMsgs(kids, today, nowMs);
    log.homework = m;
    if (!opt.dry && m.length) log.homeworkSent = (await deliver(fam, { kind: 'direct', messages: m, base: APP_URL }, env)).length;
  }
  if (want.weekly) {
    if (real) await putJson('families/' + fam + '/settings/push/weeklyLastSent', today);
    const m = weeklyMsgs(kids, today, nowMs);
    log.weekly = m;
    if (!opt.dry) log.weeklySent = (await deliver(fam, { kind: 'direct', messages: m, base: APP_URL }, env)).length;
  }
  return log;
}


// ---------- AI 사진 판독 (Gemini) ----------
// 아이가 찍은 문제집 사진에서 '아이가 쓴 답'만 읽어 옴. 정답은 보내지 않음 (채점은 앱 규칙이 함)
// Secret: GEMINI_KEY (구독 Pro 크레딧 키, 1순위) · GEMINI_KEY_FREE (무료 키, 백업) · 선택 변수: GEMINI_MODEL, GEMINI_MODEL_FREE, AI_DAILY_MAX (가족당 하루 최대, 기본 150)
// 요청: POST /ai/status  {family}  → {on, max, used}
//       POST /ai/read    본문 = 메타 JSON 한 줄 + "\n" + JPEG base64  → {ok, items:[{key, cells:[…], sure}], model}
//       POST /ai/locate  풀기 전 쪽 사진에서 틀린 문제 번호의 위치 찾기 (오답노트 사진 자르기용) → {ok, items:[{no, found, box:[위,왼,아래,오른 0~1000], cut}], model}
const AI_KINDS = { mixed: '대분수 (예: 2 1/4)', frac: '분수 (예: 3/4)', coord: '좌표 (예: (3,-2))', sign: '부등호 하나 (<, =, >)', num: '수', text: '수·식·글자·기호' };
const aiFamOk = (fam, env) => String(env.FAMILY_CODE || '').split(',').map((s) => s.trim()).includes(fam);
const aiToday = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
const aiModels = (env) => [env.GEMINI_MODEL, 'gemini-flash-latest', 'gemini-2.5-flash'].filter((m, i, a) => m && a.indexOf(m) === i);
// 무료 키: Flash(하루 한도 작음) → Flash-Lite(하루 한도 큼) 순서
const aiFreeModels = (env) => [env.GEMINI_MODEL_FREE, env.GEMINI_MODEL, 'gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'].filter((m, i, a) => m && a.indexOf(m) === i);
// 2단계 재검증(틀리게 읽힌 소수 문제만 정밀 확인): Pro 우선 → Flash 백업
const aiVerifyModels = (env) => [env.GEMINI_MODEL_PRO, 'gemini-2.5-pro', 'gemini-pro-latest', env.GEMINI_MODEL, 'gemini-flash-latest', 'gemini-2.5-flash'].filter((m, i, a) => m && a.indexOf(m) === i);

// 여러 번 고쳐 쓴 답·채점 표시 (하루알 12/18 실제 숙제 사진 시험 뒤 넣은 규칙과 같음)
const AI_STRUCK = '아이가 답을 여러 번 쓴 경우가 많습니다. (1) 줄이나 표시가 그어진 답은 모두 버린 답입니다: 아이가 지운 줄(가로줄·두 줄·새까맣게 칠함)과 부모가 틀렸다고 그은 표시(빗금 /, X, 색연필 줄)가 걸친 답. 표시가 숫자 일부만 지나가도 그 답 전체를 버리세요. (2) 버린 답 근처(오른쪽, 위, 아래, 맨 아래 줄)에 아무 표시 없이 다시 쓴 답이 있으면 그것이 최종 답입니다. 네모가 없어도 됩니다. 예: "9π-3"에 빗금이 있고 오른쪽에 "18π-36" → 18π-36. "54"에 줄이 있고 그 위에 "500" → 500. (3) 표시 없는 답이 하나도 없으면 빈 칸. 표시 없는 답이 둘 이상이면 나중에 쓴 쪽(보통 오른쪽·아래·덧쓴 것)을 적고 sure=false. (4) 부모가 색연필로 고쳐 쓴 글씨(예: "6→0", 화살표, 옆에 적은 바른 답)는 아이 답이 아닙니다. 읽지 마세요. 부모 표시가 있는 답밖에 없으면 빈 칸입니다. (5) 부모의 맞음 표시(동그라미, 체크)는 답을 버리는 표시가 아닙니다. 계산 낙서는 답에 넣지 마세요.';
// 이 아이 글씨에서 최근 AI가 잘못 읽은 것 (판독 고친 기록을 매일 새벽 모아 aiHints/{아이}에 둠). 값을 정해 주지 않고 '더 자세히 보라'고만 알림
const aiHintLine = (meta) => (meta.hint ? [`14. 이 아이 글씨 주의 (최근 아이가 고친 판독 기록): ${meta.hint}. 이 부분은 획을 더 자세히 보고 구분하세요. 그래도 헷갈리면 sure=false. 이 안내 때문에 보이는 값을 바꿔 읽지는 마세요.`] : []);

function aiPrompt(meta) {
  const lines = (meta.items || []).slice(0, 160).map((it) => {
    // 칸 모양(대분수·분수…)은 알려 주지 않음: 정답 모양에서 나온 힌트라서, AI가 아이 답을 정답 모양으로 고쳐 풀어 버리는 일이 있었음 (진분수 31/32 → 대분수 1 7/24)
    const cs = (it.cells || []).map((c, i) => `칸${i + 1}${c.d ? ' ' + c.d : ''}`).join(' / ');
    return `- key=${it.key} | ${it.label} | ${cs}`;
  }).join('\n');
  return [
    '이 사진은 한국 초등·중등 수학 문제집 한 쪽(또는 펼친 두 쪽)이고, 아이가 연필로 답을 적었습니다.',
    `책: ${meta.book || ''} ${meta.pages ? '· 쪽: ' + meta.pages : ''}`,
    '할 일: 아래 목록의 문제마다 아이가 손으로 쓴 "최종 답"을 그대로 옮겨 적으세요.',
    '규칙:',
    '1. 문제를 풀거나 계산하지 마세요. 아이 답이 틀려 보여도 고치지 말고 쓴 그대로 옮기세요. 아이 답은 자주 틀리고, 틀린 답을 그대로 옮기는 것이 정답입니다. 정답이 무엇일지 생각하지 마세요.',
    '1-1. 분수는 쓴 모양 그대로: 진분수(31/32)·가분수(31/24)·대분수(2 1/4)를 서로 바꾸거나 약분·통분하지 마세요. 범위·부등식·여러 값은 쓴 순서 그대로 적으세요.',
    '2. 인쇄된 글자(문제, 보기, 예시, 빈칸 안의 인쇄된 수)는 답이 아닙니다. 손글씨만 읽으세요.',
    '3. 답 칸(네모, 빈칸, 밑줄, 괄호, "답:" 옆)에 쓴 최종 답만 옮기고, 풀이 과정의 중간 계산은 옮기지 마세요.',
    '4. 중요 — 아이 글씨가 네모칸·밑줄·괄호 밖으로 삐져나오거나 칸 위·아래·옆 여백에 걸쳐 쓰여 있어도, 그 답의 일부인 숫자·부호(-, ±)·기호는 빠짐없이 끝까지 이어서 읽으세요.',
    '5. 중요 — 수학 기호를 정확히 구분하세요: 오른쪽 위에 작게 쓴 지수(예: x^2, 3^2)를 일반 숫자(x2, 32)로 합쳐 읽지 마세요. 루트(√)는 √3 또는 √(x+1)처럼 근호 범위를 정확히 적고, 괄호 ( )가 쓰여 있으면 생략하지 마세요.',
    `5-1. ${AI_STRUCK}`,
    '5-2. 사진이 옆으로 돌아가 있거나 비스듬해도 문제 번호를 찾아 그 문제 옆·아래의 답을 읽으세요.',
    '6. 답을 아예 안 쓴 문제는 cells를 빈 문자열로 두고 sure=false.',
    '7. 썼지만 흐리거나 지워졌거나, 숫자·기호 하나라도 확실하지 않으면 보이는 대로 최선의 값을 cells에 적되 sure=false로 두세요. 추측해서 sure=true로 하지 마세요.',
    '8. 표기: 분수는 분자/분모 (3/4), 대분수는 "2 1/4", 거듭제곱은 x^2·3^2, 제곱근은 √3·√(x+1), 괄호는 ( ), π, 원문자는 ①②, 기호는 ㄱㄴ㉠, 부등호는 < > = ≤ ≥, 음수는 -. 단위(cm, cm², °, 개 등)는 아이가 쓴 그대로 붙여 적고, 아이가 단위를 안 썼으면 붙이지 마세요.',
    '8-1. 중요 — 아이가 숫자 뒤에 작게·흘려 쓴 단위 글자(km, kg, m, L, cm, g 등)도 답의 일부입니다. 숫자만 읽고 끝내지 말고 그 뒤 글자까지 확인해 붙여 적으세요 (예: 1 31/35 kg, 3 1/10 m). 단, 문제·빈칸 옆에 인쇄된 단위는 아이 글씨가 아니므로 붙이지 마세요.',
    '9. 각 문제의 cells는 목록에 적힌 칸 수와 같은 개수로, 칸 순서대로 채우세요.',
    '10. 사진에 없는 쪽의 문제는 cells를 빈 문자열로, sure=false.',
    '11. 중요 — 문제마다 found를 적으세요: 그 문제 번호가 사진에 인쇄되어 보이면 true, 안 보이면 false. found=false면 cells는 빈 문자열, sure=false. 목록의 번호가 사진에 없을 때 사진에 있는 다른 번호 문제의 답을 대신 옮겨 넣지 마세요.',
    '12. box: 문제마다 아이가 쓴 답(지운 답, 다시 쓴 답 모두)을 감싸는 상자 [ymin, xmin, ymax, xmax], 사진 크기를 0~1000으로 본 값. 풀이 과정 전체가 아니라 답 부분만. 답이 없으면 빈 배열.',
    '13. order: 그 문제의 인쇄된 문제 글을 보고 적으세요. "순서대로", "차례대로", "큰 것부터", "작은 순서로"처럼 순서를 정해 쓰라는 말이 있으면 "seq", 그런 말 없이 "모두", "모든", "있는 대로" 고르거나 쓰라는 말이 있으면 "all", 둘 다 없으면 "none". ("모두 순서대로"는 "seq")',
    ...aiHintLine(meta),
    '문제 목록:',
    lines
  ].join('\n');
}

function aiVerifyPrompt(meta) {
  const lines = (meta.items || []).slice(0, 30).map((it) => {
    const cs = (it.cells || []).map((c, i) => `칸${i + 1}${c.d ? ' ' + c.d : ''}`).join(' / ');
    return `- key=${it.key} | ${it.label} | 1차판독="${it.kidRead || ''}" | ${cs}`;
  }).join('\n');
  return [
    '이 사진은 한국 초등·중등 수학 문제집 쪽이며, 1차 빠른 판독에서 오독 가능성이 있는 소수 문제만 정밀하게 다시 읽습니다.',
    `책: ${meta.book || ''} ${meta.pages ? '· 쪽: ' + meta.pages : ''}`,
    '할 일: 아래 문제들의 손글씨 답을 아주 꼼꼼히 관찰해, 아이가 실제로 쓴 답이 무엇인지 객관적으로 다시 적으세요.',
    '규칙:',
    '1. 문제를 풀거나 정답을 추측하지 마세요. 오직 사진 속 연필 획만 보고 아이가 실제로 적은 답 그대로 적으세요. 분수 모양(진분수·가분수·대분수)과 쓴 순서도 바꾸지 마세요.',
    '2. 네모칸·밑줄·괄호 밖으로 삐져나온 숫자·부호(-, ±)·기호, 오른쪽 위 작은 지수(x^2, 3^2), 루트(√), 괄호 ( ), 흐린 연필 가로획(예: 4와 11의 구분)을 아주 세밀하게 확인하세요.',
    '3. 먼저 실제로 보이는 획의 특징과 글씨를 seen에 짧게 적고, 정돈된 최종 표기를 cells에 넣으세요.',
    ...(meta.zoomN ? ['3-1. 첫 사진은 쪽 전체이고, 그다음 사진들은 문제별 답 부분을 크게 자른 것입니다(전체 사진과 같은 방향이라 옆으로 누워 있을 수 있음). 글자는 확대 사진에서 읽고, 어느 문제의 답인지와 표시는 전체 사진으로 확인하세요.'] : []),
    '4. 눈으로 보아 어떤 숫자인지 확실하면 sure=true. 글씨가 너무 흐리거나 두 숫자로 헷갈려 객관적으로 판단하기 어려우면 가장 가까운 값을 cells에 적되 반드시 sure=false로 두세요.',
    '5. cells 표기: 분수는 a/b, 대분수는 "2 1/4", 거듭제곱은 x^2, 제곱근은 √3·√(x+1), 괄호는 ( ), 음수는 -. 바깥 괄호는 빼고, 단위(개, cm, kg, km, m, L 등)는 숫자 뒤에 작게·흘려 썼어도 아이가 쓴 그대로 붙여 적되, 안 썼거나 인쇄된 단위면 붙이지 마세요. 칸 수와 같은 개수로 채우세요.',
    `4-1. ${AI_STRUCK}`,
    ...aiHintLine(meta).map((x) => x.replace(/^14\./, '6.')),
    '정밀 재판독 목록:',
    lines
  ].join('\n');
}

// 오답노트용: 인쇄된 문제 번호로 문제 범위 찾기 (손글씨·답은 안 읽음)
function aiLocatePrompt(meta) {
  const nos = (meta.nos || []).slice(0, 30).map((n) => String(n)).join(', ');
  return [
    '이 사진은 한국 수학 문제집의 한 쪽 또는 펼친 두 쪽입니다 (아이가 풀기 전에 찍은 사진).',
    `책: ${meta.book || ''} ${meta.pages ? '· 쪽: ' + meta.pages : ''}`,
    `찾을 문제 번호: ${nos}`,
    '할 일: 각 번호의 문제가 사진 어디에 있는지 찾아 영역을 알려 주세요.',
    '규칙:',
    '1. 문제 번호는 인쇄된 번호입니다. "05", "5", "5.", "05번"처럼 앞의 0이나 점이 있어도 같은 번호로 봅니다. 쪽 번호·그림 속 숫자·보기 번호(①②)와 헷갈리지 마세요.',
    '2. 영역은 그 문제의 번호부터 문제 글, 식, 보기, 그림, 표, 답 칸까지 그 문제에 속한 것을 모두 덮어야 합니다. 그림이 잘리지 않게 하세요.',
    '3. 바로 다음 문제 번호나 옆 단(왼쪽·오른쪽 칸)의 다른 문제는 넣지 마세요. 문제 사이 여백은 조금 넣어도 됩니다.',
    '4. box는 [위, 왼쪽, 아래, 오른쪽] 순서이고, 사진 전체를 0~1000으로 본 좌표입니다.',
    '5. 사진에 그 번호가 없으면 found=false. 문제 일부가 사진 밖으로 잘려 있으면 보이는 부분만 box로 주고 cut=true.',
    '6. 문제를 풀거나 내용을 옮겨 적지 마세요. 위치만 알려 주세요.'
  ].join('\n');
}
async function aiLocate(meta, img, env) {
  const schema = { type: 'OBJECT', properties: { items: { type: 'ARRAY', items: { type: 'OBJECT', properties: { no: { type: 'STRING' }, found: { type: 'BOOLEAN' }, box: { type: 'ARRAY', items: { type: 'INTEGER' } }, cut: { type: 'BOOLEAN' } }, required: ['no', 'found'] } } }, required: ['items'] };
  const r = await aiCall(aiLocatePrompt(meta), schema, img, env, { budget: 25000 });
  if (!r.ok) return r;
  const ok4 = (b) => Array.isArray(b) && b.length === 4 && b.every((v) => Number.isFinite(Number(v)));
  const norm = (n) => String(n || '').trim().replace(/번$/, '').replace(/^0+(?=\d)/, '').replace(/\s+/g, '');
  const conv = (out) => (out.items || []).filter((x) => x && x.no != null).map((x) => {
    const b = ok4(x.box) ? x.box.map((v) => Math.max(0, Math.min(1000, Math.round(Number(v))))) : null;
    const good = !!x.found && !!b && b[2] > b[0] && b[3] > b[1];
    return { no: String(x.no).slice(0, 12), found: good, box: good ? b : null, cut: !!x.cut };
  });
  let items = conv(r.out);
  // 못 찾은 번호만 상위 모델로 한 번 더 찾기 (Flash가 자주 놓침: 12/18 2개 중 0개, 12/20 2개 중 1개)
  const want = (meta.nos || []).slice(0, 30).map(String);
  const miss = want.filter((n) => !items.some((x) => x.found && norm(x.no) === norm(n)));
  let tok = r.tok || 0, model = r.model, tried = r.tried || [], retry = 0;
  if (miss.length && miss.length <= 12) {
    const r2 = await aiCall(aiLocatePrompt({ ...meta, nos: miss }), schema, img, env, { budget: 30000, think: 'low', proModels: aiVerifyModels(env) });
    if (r2.ok) {
      retry = 1; tok += r2.tok || 0; model = model + '+' + r2.model; tried = tried.concat(r2.tried || []);
      for (const x of conv(r2.out)) if (x.found && miss.some((n) => norm(n) === norm(x.no))) { items = items.filter((y) => norm(y.no) !== norm(x.no)); items.push(x); }
    }
  }
  return { ok: true, model, via: r.via, items, tok, tried, sec: r.sec, retry };
}

async function aiUse(fam, add) {
  const p = 'families/' + fam + '/aiUsage/' + aiToday();
  const cur = (await getJson(p)) || {};
  if (add) await putJson(p, { ...cur, ...Object.fromEntries(Object.entries(add).map(([k, v]) => [k, (Number(cur[k]) || 0) + v])), at: Date.now() });
  return cur;
}

async function aiCall(prompt, schema, img, env, opt = {}) {
  const mk = (think) => {
    const gc = { temperature: 0, responseMimeType: 'application/json', responseSchema: schema };
    if (think) gc.thinkingConfig = { thinkingLevel: think };
    // extras: 확대 사진 등 추가 그림 [{ text, b64 }] (전체 사진 뒤에 붙임)
    const ex = (opt.extras || []).flatMap((x) => [{ text: x.text }, { inline_data: { mime_type: 'image/jpeg', data: x.b64 } }]);
    const h = JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }, { inline_data: { mime_type: 'image/jpeg', data: '@@IMG@@' } }, ...ex] }], generationConfig: gc }).split('@@IMG@@');
    return h[0] + img + h[1];
  };
  const think = opt.think !== undefined ? opt.think : (env.AI_THINK === 'off' ? '' : (env.AI_THINK || 'low'));
  const bodyFast = mk(think), bodyPlain = think ? mk('') : bodyFast;
  const t0 = Date.now(), BUDGET = opt.budget || 80000;
  const keys = [
    { via: 'pro', key: env.GEMINI_KEY, models: opt.proModels || aiModels(env) },
    { via: 'free', key: env.GEMINI_KEY_FREE, models: opt.freeModels || aiFreeModels(env) }
  ].filter((k) => k.key);
  let last = 'off';
  const tried = [];
  for (const k of keys) {
    for (const model of k.models) {
      let r, t = '', plain = false;
      const left = BUDGET - (Date.now() - t0);
      if (left < 8000) { tried.push(k.via + ':' + model + ':skip-time'); last = 'slow'; break; }
      const call = async (body) => {
        const ctl = new AbortController();
        const tm = setTimeout(() => ctl.abort(), Math.min(45000, left));
        try {
          const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': k.key }, body, signal: ctl.signal });
          return { res, txt: await res.text() };
        } finally { clearTimeout(tm); }
      };
      try {
        let c = await call(bodyFast);
        if (think && c.res.status === 400 && /thinking/i.test(c.txt)) { plain = true; c = await call(bodyPlain); }
        r = c.res; t = c.txt;
      } catch (e) {
        const slow = e && e.name === 'AbortError';
        last = slow ? 'slow' : 'net'; tried.push(k.via + ':' + model + ':' + (slow ? 'timeout' : 'net') + ':' + Math.round((Date.now() - t0) / 1000) + 's'); continue;
      }
      if (plain) tried.push(k.via + ':' + model + ':nothink');
      if (r.status === 404) { last = 'model'; tried.push(k.via + ':' + model + ':404'); continue; }
      if (!r.ok) tried.push(k.via + ':' + model + ':' + r.status + ':' + ((/"status":\s*"([A-Z_]+)"/.exec(t) || [])[1] || '') + ':' + ((/"message":\s*"([^"]{0,120})/.exec(t) || [])[1] || ''));
      if (r.status === 429) { last = 'busy'; continue; }
      if (r.status === 401 || r.status === 402 || r.status === 403 || (r.status === 400 && /API key|API_KEY|billing|credit|quota|FAILED_PRECONDITION/i.test(t))) { last = 'key'; break; }
      if (!r.ok) { last = 'http' + r.status; continue; }
      try {
        const j = JSON.parse(t);
        const txt = (((j.candidates || [])[0] || {}).content || {}).parts?.map((p) => p.text || '').join('') || '';
        const out = JSON.parse(txt);
        return { ok: true, model, via: k.via, out, tok: (j.usageMetadata || {}).totalTokenCount || 0, tried, sec: Math.round((Date.now() - t0) / 1000) };
      } catch (_) {
        let why = '';
        try { const j = JSON.parse(t); why = ((j.promptFeedback || {}).blockReason || '') + '/' + ((((j.candidates || [])[0]) || {}).finishReason || ''); } catch (_) { why = 'nojson'; }
        last = 'parse'; tried.push(k.via + ':' + model + ':parse:' + why); continue;
      }
    }
  }
  return { error: last, tried };
}

async function aiRead(meta, img, env) {
  const schema = { type: 'OBJECT', properties: { items: { type: 'ARRAY', items: { type: 'OBJECT', properties: { key: { type: 'STRING' }, found: { type: 'BOOLEAN' }, cells: { type: 'ARRAY', items: { type: 'STRING' } }, sure: { type: 'BOOLEAN' }, box: { type: 'ARRAY', items: { type: 'INTEGER' } }, order: { type: 'STRING', enum: ['seq', 'all', 'none'] } }, required: ['key', 'found', 'cells', 'sure'] } } }, required: ['items'] };
  const r = await aiCall(aiPrompt(meta), schema, img, env);
  if (!r.ok) return r;
  // 사진에 그 문제 번호가 없으면(found=false) 읽은 값을 버림: 다른 문제의 답이 엉뚱한 번호로 채점되지 않게 (12/19 기본유형 147쪽 사진이 18·19번으로 채점된 일)
  const box4 = (b) => (Array.isArray(b) && b.length === 4 && b.every((v) => Number.isFinite(Number(v))) && b[2] > b[0] && b[3] > b[1] ? b.map((v) => Math.max(0, Math.min(1000, Math.round(Number(v))))) : null);
  const items = (r.out.items || []).filter((x) => x && typeof x.key === 'string').map((x) => (x.found === false ? { key: x.key, cells: (x.cells || []).map(() => ''), sure: false, nf: true } : { key: x.key, cells: (x.cells || []).map((v) => String(v ?? '').slice(0, 60)), sure: !!x.sure, ...(box4(x.box) ? { box: box4(x.box) } : {}), ...(x.order === 'seq' || x.order === 'all' ? { order: x.order } : {}) }));
  return { ok: true, model: r.model, via: r.via, items, tok: r.tok, tried: r.tried, sec: r.sec };
}

async function aiVerify(meta, img, env) {
  const schema = { type: 'OBJECT', properties: { items: { type: 'ARRAY', items: { type: 'OBJECT', properties: { key: { type: 'STRING' }, seen: { type: 'STRING' }, cells: { type: 'ARRAY', items: { type: 'STRING' } }, sure: { type: 'BOOLEAN' } }, required: ['key', 'seen', 'cells', 'sure'] } } }, required: ['items'] };
  // 확대 사진 (앱이 1차 box로 잘라 보냄, 최대 8장)
  const zoom = (Array.isArray(meta.zoom) ? meta.zoom : []).filter((z) => z && typeof z.b64 === 'string' && z.b64.length > 500 && z.b64.length < 900000).slice(0, 8);
  meta.zoomN = zoom.length;
  const extras = zoom.map((z) => ({ text: `key=${String(z.key || '').slice(0, 40)} 답 부분 확대:`, b64: z.b64 }));
  const r = await aiCall(aiVerifyPrompt(meta), schema, img, env, { think: 'medium', budget: 60000, proModels: aiVerifyModels(env), extras });
  if (!r.ok) return r;
  const items = (r.out.items || []).filter((x) => x && typeof x.key === 'string').map((x) => ({ key: x.key, seen: String(x.seen || '').slice(0, 60), cells: (x.cells || []).map((v) => String(v ?? '').slice(0, 60)), sure: !!x.sure }));
  return { ok: true, model: r.model, via: r.via, items, tok: r.tok, tried: r.tried, sec: r.sec, zoom: zoom.length };
}

async function aiRoute(req, env, path) {
  const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
  const text = await req.text();
  const nl = text.indexOf('\n');
  let meta;
  try { meta = JSON.parse(nl < 0 ? text : text.slice(0, nl)); } catch (_) { return json({ error: 'bad' }, 400); }
  const fam = String(meta.family || '');
  if (!/^kq-[a-z0-9]{20,}$/.test(fam) || !aiFamOk(fam, env)) return json({ error: 'family' }, 403);
  const max = Number(env.AI_DAILY_MAX) || 150;
  // 이 아이 글씨 주의 안내 (매일 새벽 판독 고친 기록으로 만듦). 읽기·다시 읽기에만 씀
  if ((path === '/ai/read' || path === '/ai/verify') && /^[a-z0-9_-]{1,24}$/i.test(String(meta.kid || ''))) {
    try { const h = await getJson('families/' + fam + '/aiHints/' + meta.kid); meta.hint = h && typeof h.text === 'string' ? h.text.slice(0, 300) : ''; } catch (_) { meta.hint = ''; }
  } else meta.hint = '';
  if (path === '/ai/status') {
    const u = await aiUse(fam);
    return json({ on: !!(env.GEMINI_KEY || env.GEMINI_KEY_FREE), pro: !!env.GEMINI_KEY, free: !!env.GEMINI_KEY_FREE, max, used: Number(u.n) || 0 });
  }
  if (path !== '/ai/read' && path !== '/ai/verify' && path !== '/ai/locate') return json({ error: 'path' }, 404);
  if (!env.GEMINI_KEY && !env.GEMINI_KEY_FREE) return json({ error: 'off' });
  const img = nl < 0 ? '' : text.slice(nl + 1).replace(/^data:image\/\w+;base64,/, '').trim();
  if (img.length < 1000) return json({ error: 'noimg' }, 400);
  if (img.length > 6000000) return json({ error: 'big' }, 413);
  const u = await aiUse(fam);
  if ((Number(u.n) || 0) >= max) return json({ error: 'limit', max });
  if (path === '/ai/locate') {
    const r = await aiLocate(meta, img, env);
    await aiUse(fam, r.ok ? { n: 1, locate: 1, tok: r.tok || 0 } : { n: 1, fail: 1 });
    try { await putJson('families/' + fam + '/aiUsage/' + aiToday() + '/locateLast', { at: Date.now(), ok: !!r.ok, sec: r.sec || 0, model: r.model || '', error: r.error || '', nos: (meta.nos || []).slice(0, 30), found: (r.items || []).filter((x) => x.found).length, retry: r.retry || 0, foundNos: (r.items || []).filter((x) => x.found).map((x) => x.no).slice(0, 30) }); } catch (_) {}
    return json(r);
  }
  if (path === '/ai/verify') {
    const r = await aiVerify(meta, img, env);
    await aiUse(fam, r.ok ? { n: 1, verify: 1, tok: r.tok || 0 } : { n: 1, fail: 1 });
    try { await putJson('families/' + fam + '/aiUsage/' + aiToday() + '/reads/' + Date.now(), { t: 'verify', ok: !!r.ok, zoom: r.zoom || 0, model: r.model || '', error: r.error || '', in: (meta.items || []).slice(0, 30).map((x) => x.key + '=' + (x.kidRead || '')), out: (r.items || []).slice(0, 30).map((x) => x.key + '=' + x.cells.join('|') + (x.sure ? '' : '?') + (x.seen ? ' [' + x.seen + ']' : '')) }); } catch (_) {}
    try { await putJson('families/' + fam + '/aiUsage/' + aiToday() + '/verify', { at: Date.now(), ok: !!r.ok, sec: r.sec || 0, model: r.model || '', n: (r.items || []).length, sure: (r.items || []).filter((x) => x.sure).length }); } catch (_) {}
    return json(r);
  }
  // 받았다는 표시 (요청이 워커까지 왔는지 확인용)
  try { await putJson('families/' + fam + '/aiUsage/' + aiToday() + '/pending', { at: Date.now(), items: (meta.items || []).length, img: img.length }); } catch (_) {}
  const r = await aiRead(meta, img, env);
  await aiUse(fam, r.ok ? { n: 1, tok: r.tok || 0, [r.via]: 1 } : { n: 1, fail: 1 });
  try { await putJson('families/' + fam + '/aiUsage/' + aiToday() + '/done', { at: Date.now(), ok: !!r.ok, sec: r.sec || 0, via: r.via || '', model: r.model || '', error: r.error || '', tried: (r.tried || []).slice(0, 12), out: (r.items || []).slice(0, 60).map((x) => x.key + '=' + x.cells.join('|') + (x.sure ? '' : '?')) }); } catch (_) {}
  // 판독 기록 (하루치 전부, 짧은 글자만): 사진은 앱이 작게 줄여 media/ai_r{slot}에 보관 (원본은 DB 한 칸 크기 제한을 넘어서 저장 안 됨)
  try { await putJson('families/' + fam + '/aiUsage/' + aiToday() + '/reads/' + Date.now(), { t: 'read', slot: Number.isInteger(meta.slot) ? meta.slot : null, ok: !!r.ok, model: r.model || '', error: r.error || '', out: (r.items || []).slice(0, 80).map((x) => x.key + '=' + x.cells.join('|') + (x.sure ? '' : '?')) }); } catch (_) {}
  if (!r.ok) {
    const info = { at: Date.now(), error: r.error, tried: (r.tried || []).slice(0, 12), items: (meta.items || []).length, img: img.length };
    console.log('ai-fail ' + JSON.stringify(info));
    try { await putJson('families/' + fam + '/aiUsage/' + aiToday() + '/last', info); } catch (_) {}
  }
  return json(r);
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    if (req.method !== 'POST') return new Response('KidQuest push worker OK', { headers: CORS });
    const path = new URL(req.url).pathname;
    if (path.startsWith('/ai/')) return aiRoute(req, env, path);
    let b;
    try { b = await req.json(); } catch (_) { return new Response('bad json', { status: 400, headers: CORS }); }
    const fam = String(b.family || '');
    if (!/^kq-[a-z0-9]{20,}$/.test(fam)) return new Response('bad family', { status: 400, headers: CORS });
    const json = (o) => new Response(JSON.stringify(o), { headers: { ...CORS, 'Content-Type': 'application/json' } });
    if (b.kind === 'run') {
      // 예약 알림 수동 실행/미리보기: {family, kind:'run', force:'weather'|'homework'|'weekly', dry:true, today}
      try { return json(await runFamily(fam, env, { force: ['weather', 'homework', 'weekly'].includes(b.force) ? b.force : '', dry: b.dry !== false, today: /^\d{4}-\d{2}-\d{2}$/.test(b.today || '') ? b.today : '' })); }
      catch (e) { return json({ error: String(e && e.stack || e) }); }
    }
    const results = await deliver(fam, b, env);
    return json({ sent: results.length, results });
  },
  async scheduled(event, env, ctx) {
    const fams = String(env.FAMILY_CODE || '').split(',').map((s) => s.trim()).filter((s) => /^kq-[a-z0-9]{20,}$/.test(s));
    ctx.waitUntil(Promise.all(fams.map((f) => runFamily(f, env).then((l) => console.log(JSON.stringify(l))).catch((e) => console.log('error', String(e))))));
    ctx.waitUntil(Promise.all(fams.map((f) => aiHintsDaily(f).then((l) => l && console.log('aiHints ' + JSON.stringify(l))).catch((e) => console.log('aiHints error', String(e))))));
  }
};
