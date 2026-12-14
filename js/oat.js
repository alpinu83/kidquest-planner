// 오답노트
// 1) 수학 숙제 타이머를 처음 켤 때 "풀기 전" 쪽 사진을 찍어 둠 (지울 필기가 없는 깨끗한 원본)
// 2) 채점 후 아이나 부모님이 그 사진에서 틀린 문제를 네모로 골라 저장 (책·쪽·번호 함께)
// 3) 한 주(월~일)에 틀린 문제는 다음 주 토·일에 화면 손글씨로 다시 풀기 → 모두 제출하면 달란트 +4
// 4) 채점: 정답이 저장된 문제는 Aside가 주말 저녁에 채점, 정답이 없거나 '부모 채점' 표시된 문제는 부모님이 채점
//    맞으면 졸업, 틀리면 다음 주말에 다시
// 저장 위치
//   kids/{아이}/oat/pages/{쪽사진ID} = { date, taskId, title, book, part, pages[], at, by, status }
//   kids/{아이}/oat/items/{오답ID}   = { at, date, book, part, page, no, media, from, due, status, parent, sub, rounds, log }
//   kids/{아이}/oat/skips/{날짜}/{할일ID} = 사진 없이 시작한 시각
//   kids/{아이}/oat/checks/{날짜}/{할일ID} = 답 입력 채점 기록 (js/oatcheck.js)
//   media/{가족}/{ID} = 사진 (가족 동기화 스트림에 섞이지 않게 따로 저장)
//   media/{가족}/oatAns_{책키} = 정답표 JSON 문자열 {p{쪽}: {번호: 정답}} (Aside가 답지 사진에서 옮겨 적음)
// 쪽 사진은 2주 뒤 자동 삭제, 오답 문제·풀이는 3개월마다 드라이브로 백업 후 정리 (Aside 루틴)
import * as db from './store.js';
import { todayKey, addDays, dowOf, uid, vals } from './util.js';

export const OAT_REWARD = 4;
export const PAGE_KEEP_DAYS = 14;
const DAY_MS = 86400000;
const S = () => db.getState();
const kidData = (kidId) => ((S().kids || {})[kidId]) || {};
const oatOf = (kid) => (kid && kid.oat) || {};

export const oatOn = (kid) => !!kid && ((kid.limits || {}).oatPhoto !== false);
export const isOatTask = (t) => !!t && t.subject === '수학' && !/구몬|KMA|모의고사/.test(String(t.title || '')) && !t.noTimer;

// ---------- 책·쪽 정보 (숙제 제목/메모에서) ----------
// 예) 제목 "최상위 하이레벨 p.95-97", 메모 "심화과정 · 5-2 1수범위어림하기 · (24)" → 책 "최상위 5-2", 부분 "하이레벨"
const UNIT_GS = [['평면도형', '1-2'], ['원과 부채꼴', '1-2'], ['식의 계산', '2-1'], ['약분과통분', '5-1']];
export function bookInfo(t) {
  const title = String((t && t.title) || '');
  const note = String((t && t.note) || '');
  const name = title.replace(/\s*p\.\s*\d.*$/, '').replace(/\s*\(.*$/, '').trim() || '수학';
  const [series, ...rest] = name.split(/\s+/);
  let gs = (note.match(/(?:^|\s|·)(\d-\d)(?=\s|$)/) || [])[1] || '';
  if (!gs) for (const [u, g] of UNIT_GS) if (note.includes(u)) { gs = g; break; }
  const pages = [];
  for (const m of title.matchAll(/p\.\s*(\d+)(?:\s*[-~]\s*(\d+))?/g)) {
    const a = Number(m[1]);
    const b = Math.min(a + 15, Number(m[2] || m[1]));
    for (let p = a; p <= b; p++) if (!pages.includes(p)) pages.push(p);
  }
  return { book: gs ? `${series} ${gs}` : series, part: rest.join(' '), pages };
}
export const bookKey = (book) => String(book || '').trim().replace(/[.#$\[\]\/\s]+/g, '_');
export const partKey = (part) => String(part || '').toLowerCase().replace(/[.#$\[\]\/\s]+/g, '');
export const normNo = (no) => String(no || '').trim().replace(/번$/, '').replace(/^0+(?=\d)/, '').replace(/\s+/g, '');
export const itemLabel = (it) => [it.book, it.pages || (it.page ? `${it.page}쪽` : ''), it.no ? `${normNo(it.no)}번` : ''].filter(Boolean).join(' · ');

// ---------- 주말 계산 (월~일 한 주) ----------
export const satOf = (d) => addDays(d, -((dowOf(d) + 6) % 7) + 5); // 그 주 토요일 (일요일이면 어제)
export const isWeekend = (d = todayKey(0)) => dowOf(d) === 6 || dowOf(d) === 0;
export const dueFor = (date) => addDays(satOf(date), 7); // 다음 주 토요일
export const nextWeekendFrom = (d = todayKey(0)) => (isWeekend(d) ? addDays(satOf(d), 7) : satOf(d));

// ---------- 조회 ----------
export const pagesOf = (kid) => vals(oatOf(kid).pages).sort((a, b) => (b.at || 0) - (a.at || 0));
export const itemsOf = (kid) => vals(oatOf(kid).items).sort((a, b) => (a.at || 0) - (b.at || 0));
export const pagesFor = (kid, date, taskId) => pagesOf(kid).filter((p) => p.date === date && p.taskId === taskId);
export const skipped = (kid, date, taskId) => !!((oatOf(kid).skips || {})[date] || {})[taskId];
export const needsPhoto = (kid, date, t) => oatOn(kid) && isOatTask(t) && !t.done && date <= todayKey(0) && !pagesFor(kid, date, t.id).length && !skipped(kid, date, t.id);
export const itemsFromPage = (kid, pid) => itemsOf(kid).filter((it) => it.from === pid);
// 틀린 문제를 아직 고르지 않은 쪽 사진 (최근 2주)
export const pagesToPick = (kid) => pagesOf(kid).filter((p) => p.status !== 'done');
// 이번 주말에 다시 풀 문제 (주말에만)
export function dueItems(kid, date = todayKey(0)) {
  if (!isWeekend(date)) return [];
  return itemsOf(kid).filter((it) => it.status !== 'done' && it.due && it.due <= date);
}
export const waitingSubmit = (kid, date = todayKey(0)) => dueItems(kid, date).filter((it) => !it.sub);
export const waitingGrade = (kid) => itemsOf(kid).filter((it) => it.status !== 'done' && it.sub);
// 부모 확인: 부모 채점 문제이거나, Aside가 애매해서 넘긴 풀이 (sub.hold = {by, at, why})
export const forParent = (it) => !!(it && (it.parent || (it.sub && it.sub.hold)));
export const upcoming = (kid, date = todayKey(0)) => itemsOf(kid).filter((it) => it.status !== 'done' && !it.sub && it.due && it.due > date);
// 주말 수학 게이트: 다시 풀 오답을 다 제출해야 펫 간식·월드 열림
export const oatGateLeft = (kid, date = todayKey(0)) => (oatOn(kid) || itemsOf(kid).length ? waitingSubmit(kid, date).length : 0);

// ---------- 쓰기 ----------
export async function savePage(kidId, date, t, dataUrl, by) {
  const pid = uid('pg');
  await db.putMedia(pid, dataUrl);
  const b = bookInfo(t);
  db.set(`kids/${kidId}/oat/pages/${pid}`, { id: pid, date, taskId: t.id, title: t.title || '', book: b.book, part: b.part, pages: b.pages, at: Date.now(), by: by || kidId, status: 'new' });
  return pid;
}
// 잘못 찍은 쪽 사진 지우기 (찍는 창에서 다시 찍을 때)
export async function deletePage(kidId, pid) {
  db.set(`kids/${kidId}/oat/pages/${pid}`, null);
  await db.deleteMedia(pid);
}
export function skipPhoto(kidId, date, t) {
  db.set(`kids/${kidId}/oat/skips/${date}/${t.id}`, Date.now());
}
export async function addItem(kidId, page, { pageNo, no, dataUrl, parentMade = false, by }) {
  // 채점에서 자동으로 들어간 같은 문제(사진 없음)가 있으면 새로 만들지 않고 그 문제에 사진만 붙임
  const ex = Object.values(((kidData(kidId).oat || {}).items) || {}).find((x) => x && !x.media && x.auto && x.taskId === (page.taskId || '') && x.date === page.date && normNo(x.no) === normNo(no));
  if (ex) {
    await db.putMedia(ex.id, dataUrl);
    const pg = pageNo ? Number(pageNo) || String(pageNo) : ex.page;
    db.multi({ [`kids/${kidId}/oat/items/${ex.id}/media`]: ex.id, [`kids/${kidId}/oat/items/${ex.id}/from`]: page.id, [`kids/${kidId}/oat/items/${ex.id}/page`]: pg, [`kids/${kidId}/oat/items/${ex.id}/parent`]: !!parentMade });
    return { ...ex, media: ex.id, from: page.id, page: pg, parent: !!parentMade };
  }
  const oid = uid('oq');
  await db.putMedia(oid, dataUrl);
  const it = {
    id: oid, at: Date.now(), date: page.date, book: page.book || '', part: page.part || '', page: pageNo ? Number(pageNo) || String(pageNo) : null,
    no: normNo(no), media: oid, from: page.id, taskId: page.taskId || '', due: dueFor(page.date), status: 'open', parent: !!parentMade, rounds: 0, by: by || kidId
  };
  db.set(`kids/${kidId}/oat/items/${oid}`, it);
  return it;
}
export function setPageDone(kidId, pid, done = true) {
  db.set(`kids/${kidId}/oat/pages/${pid}/status`, done ? 'done' : 'new');
}
export async function deleteItem(kidId, it) {
  db.set(`kids/${kidId}/oat/items/${it.id}`, null);
  if (it.media) await db.deleteMedia(it.media);
  if (it.sub && it.sub.media) await db.deleteMedia(it.sub.media);
}
export function setParentMade(kidId, it, v) {
  db.set(`kids/${kidId}/oat/items/${it.id}/parent`, !!v);
}

// 아이가 다시 푼 풀이 제출 → 이번 주말 문제를 모두 내면 달란트 +4 (주말당 한 번)
export async function submitRetry(kidId, it, dataUrl) {
  const sid = uid('os');
  await db.putMedia(sid, dataUrl);
  const round = (Number(it.rounds) || 0) + 1;
  db.multi({
    [`kids/${kidId}/oat/items/${it.id}/sub`]: { media: sid, at: Date.now(), round },
    [`kids/${kidId}/oat/items/${it.id}/rounds`]: round
  });
  return maybeReward(kidId);
}
export function maybeReward(kidId, date = todayKey(0)) {
  if (!isWeekend(date)) return 0;
  const kid = { id: kidId, ...kidData(kidId) };
  const due = dueItems(kid, date);
  if (!due.length || due.some((it) => !it.sub)) return 0;
  const id = `oat_${satOf(date).replace(/-/g, '')}`;
  if ((kid.ledger || {})[id]) return 0;
  db.set(`kids/${kidId}/ledger/${id}`, { id, ts: Date.now(), date, kind: 'earn', talents: OAT_REWARD, reason: `[수학] 오답 다시 풀기 ${due.length}문제 모두 완료` });
  return OAT_REWARD;
}

// 채점: 맞으면 졸업, 틀리면 다음 주말에 다시 (by: 'parent' | 'aside')
export function gradeItem(kidId, it, ok, by = 'parent', memo = '') {
  if (!it.sub) return;
  const r = it.sub.round || (Number(it.rounds) || 1);
  const base = `kids/${kidId}/oat/items/${it.id}`;
  const log = { ok: !!ok, by, at: Date.now(), media: it.sub.media, ...(memo ? { memo } : {}) };
  if (ok) {
    db.multi({ [`${base}/log/r${r}`]: log, [`${base}/status`]: 'done', [`${base}/doneAt`]: Date.now(), [`${base}/sub/ok`]: true, [`${base}/sub/by`]: by });
  } else {
    db.multi({ [`${base}/log/r${r}`]: log, [`${base}/sub`]: null, [`${base}/due`]: nextWeekendFrom(todayKey(0)), [`${base}/last`]: { ok: false, at: Date.now(), by, media: it.sub.media, ...(memo ? { memo } : {}) } });
  }
}

// ---------- 정답 (Aside가 답지에서 옮겨 적은 것) ----------
const ansCache = new Map();
export function answersFor(book) {
  const k = bookKey(book);
  if (!k) return Promise.resolve(null);
  if (!ansCache.has(k)) ansCache.set(k, db.getMedia(`oatAns_${k}`).then((v) => {
    if (typeof v === 'string') { try { v = JSON.parse(v); } catch (_) { v = null; } }
    return v && typeof v === 'object' ? v : null;
  }));
  return ansCache.get(k);
}
export async function answerOf(it) {
  const a = await answersFor(it.book);
  if (!a || !it.page || !it.no) return null;
  // 블랙라벨처럼 Step·대단원평가마다 번호가 따로면 part별 표({step2: {p50: …}})를 먼저 봄
  const sec = a[partKey(it.part)];
  const pg = (sec && typeof sec === 'object' ? sec : a)[`p${it.page}`] || {};
  return pg[normNo(it.no)] ?? pg[it.no] ?? null;
}

// ---------- 정리: 2주 지난 쪽 사진 삭제 (하루 한 번, 온라인일 때) ----------
export async function purgeOldPages() {
  const day = todayKey(0);
  try { if (localStorage.getItem('kq2_oat_purge') === day) return 0; } catch (_) {}
  const cut = Date.now() - PAGE_KEEP_DAYS * DAY_MS;
  let n = 0;
  for (const [kidId, k] of Object.entries(S().kids || {})) {
    for (const p of vals((k && k.oat && k.oat.pages) || {})) {
      if (!p || !p.id || !(p.at < cut)) continue;
      await db.deleteMedia(p.id);
      db.set(`kids/${kidId}/oat/pages/${p.id}`, null);
      n++;
    }
  }
  try { localStorage.setItem('kq2_oat_purge', day); } catch (_) {}
  return n;
}
