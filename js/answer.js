// 답 입력 채점 규칙 (아이가 적은 답 ↔ 답지에서 옮긴 정답)
// - 정답은 아이에게 보여주지 않음
// - 모양만 다르고 값이 같은 답(9/4 ↔ 2와 1/4, 0.5 ↔ 1/2)은 '부모 확인'
// - 풀이 참조·예시 답·그림·표시·서술형은 입력 없이 '부모 확인'

const CIRC = '①②③④⑤⑥⑦⑧⑨⑩';
const KCIRC = '㉠㉡㉢㉣㉤㉥㉦㉧㉨㉩';
const JAMO = 'ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊ';
const UNITS = 'cm\\^2|cm\\^3|m\\^2|m\\^3|cm²|cm2|cm³|cm3|m²|m2|m³|m3|mm|cm|km|m|kg|mg|g|mL|ml|L|l|t|°C|℃|°|원|개|명|권|대|봉지|상자|판|자루|장|살|마리|도|배|쪽|번|회|일|주일|주|년|점|층|가지|송이|병|컵|켤레|그루|척|채|통|봉|묶음|줄|칸|조각|시간|분|초|개월|달|바퀴|걸음|팀|모둠|반|조|군데|곳|쌍|변|면|꼭짓점|개씩';

// 답에서 앞머리 정리
const stripHead = (s) => String(s || '').trim()
  .replace(/^\((?:위|아래|왼쪽|오른쪽|앞|뒤)[^)]{0,6}부터\)\s*/, '')
  .replace(/^약\s*/, '');

// 부모 확인으로 넘길 답 (이유를 돌려줌, 아니면 '')
export function holdWhy(ans) {
  const s = String(ans ?? '').trim();
  if (!s) return '정답 없음';
  if (/풀이\s*참조|생략|해설/.test(s)) return '풀이 참조';
  if (/^\(?\s*예\s*[):.]?\s/.test(s) || /\(예[:\s]/.test(s) || /^예\)/.test(s)) return '답이 여러 개';
  if (/그림|수직선|그래프|작도|전개도|겨냥도|색칠|선을|이어|그리/.test(s)) return '그림';
  const rest = s.replace(/에\s*○\s*표/g, '');
  if (/[○△□×]\s*표|[○△□]/.test(rest)) return '표시';
  if (rest !== s && /[가-힣]/.test(rest.replace(new RegExp(`(\\d)\\s*(${UNITS})`, 'g'), '$1'))) return '표시';
  if (/[\u0307\u0305]/.test(s)) return '순환소수';
  if (/또는|이유|때문/.test(s)) return '서술형';
  const ko = (rest.replace(new RegExp(`(\\d)\\s*(${UNITS})`, 'g'), '$1').match(/[가-힣]/g) || []).length;
  if (ko >= 14) return '서술형';
  return '';
}

// 여러 칸 답 나누기: "(1) 4.4 (2) 7.01", "① 300, <, 310 ② 600"
export function splitParts(ans) {
  const s = String(ans ?? '').trim();
  if (/^\(1\)/.test(s) && /\(2\)/.test(s)) {
    return s.split(/\((\d{1,2})\)/).reduce((o, v, i, a) => { if (i % 2 === 1) o.push({ lab: `(${v})`, v: String(a[i + 1] || '').trim() }); return o; }, []);
  }
  if (/^[①-⑩]\s/.test(s) && /[②-⑩]\s/.test(s)) {
    const out = [];
    const re = /([①-⑩])\s+/g;
    let m, last = null;
    while ((m = re.exec(s))) {
      if (last) out[out.length - 1].v = s.slice(last, m.index).trim();
      out.push({ lab: m[1], v: '' });
      last = m.index + m[0].length;
    }
    if (out.length) out[out.length - 1].v = s.slice(last).trim();
    if (out.length >= 2 && out.every((p) => p.v)) return out;
  }
  return [{ lab: '', v: s }];
}

// 비교용으로 모양 맞추기
export function canon(x, spaceMixed = true) {
  let s = stripHead(x);
  s = s.replace(/에\s*○\s*표/g, '');
  s = s.replace(/[①-⑩]/g, (c) => String(CIRC.indexOf(c) + 1));
  s = s.replace(/[㉠-㉩]/g, (c) => JAMO[KCIRC.indexOf(c)]);
  s = s.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g, (m) => '^' + [...m].map((c) => '⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(c)).join('')).replace(/\^\s*\(?(\d+)\)?/g, '^$1');
  s = s.replace(/<=|=</g, '≤').replace(/>=|=>/g, '≥').replace(/[−–—]/g, '-').replace(/루트\s*/g, '√').replace(/\bpi\b|파이/gi, 'π').replace(/[*·](?=[a-zA-Z(])/g, '');
  s = s.replace(/[（]/g, '(').replace(/[）]/g, ')').replace(/[，、]/g, ',').replace(/[＜]/g, '<').replace(/[＞]/g, '>').replace(/[＝]/g, '=');
  s = s.replace(/(\d)\s*(?:와|과)\s*(\d+)\s*\/\s*(\d+)/g, '$1+$2/$3'); // 대분수 2와 1/4
  if (spaceMixed) s = s.replace(/(\d)\s+(\d+)\s*\/\s*(\d+)/g, '$1+$2/$3'); // 2 1/4
  s = s.replace(/(\d+)\s*분의\s*(\d+)/g, '$2/$1'); // 4분의 3
  s = s.replace(new RegExp(`([\\dπ)])\\s*(?:${UNITS})(?![가-힣A-Za-z])`, 'g'), '$1');
  s = s.replace(/(\d),(\d{3})(?!\d)/g, '$1$2'); // 12,000
  s = s.toLowerCase();
  s = s.replace(/\s+\/\s*|\s*\/\s+/g, ',').replace(/\s*([,·;])\s*/g, ',').replace(/\s+/g, ',').replace(/,+/g, ',').replace(/^,|,$/g, '').replace(/[.。]$/, '');
  return s;
}

function numVal(t) {
  const neg = /^-/.test(t) ? -1 : 1;
  t = t.replace(/^-/, '');
  const m = /^(\d+(?:\.\d+)?)(?:\+(\d+)\/(\d+))?$/.exec(t);
  if (m) return neg * (m[2] ? Number(m[1]) + Number(m[2]) / Number(m[3]) : Number(m[1]));
  const f = /^(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)$/.exec(t);
  if (f && Number(f[2])) return neg * (Number(f[1]) / Number(f[2]));
  return null;
}
const sameNums = (a, b) => a.length === b.length && a.every((v, i) => v !== null && b[i] !== null && Math.abs(v - b[i]) < 1e-9);

// 한 칸 비교: 'ok' | 'chk'(값은 같고 모양이 다름 → 부모 확인) | 'bad' | ''(빈칸)
function judgeCanon(a, b) {
  if (a === b) return 'ok';
  const ta = a.split(','), tb = b.split(',');
  if (ta.length === tb.length && [...ta].sort().join(',') === [...tb].sort().join(',')) return 'ok';
  if (a.replace(/,/g, '') === b.replace(/,/g, '')) return 'ok';
  const na = ta.map(numVal), nb = tb.map(numVal);
  if (sameNums(na, nb)) return 'chk';
  const sa = [...na].sort((x, y) => x - y), sb = [...nb].sort((x, y) => x - y);
  if (sameNums(sa, sb)) return 'chk';
  // '넓이 18π, 둘레 …'처럼 이름표만 빼고 값이 같으면 부모 확인
  const strip = (t) => t.filter((x) => !/^[가-힣:]+$/.test(x)).join(',');
  if (strip(ta) && strip(ta) === strip(tb) && ta.length !== tb.length) return 'chk';
  return 'bad';
}
// 한 칸 비교: 'ok' | 'chk'(값은 같고 모양이 다름 → 부모 확인) | 'bad' | ''(빈칸)
// 아이 입력은 띄어쓰기 해석을 몇 가지로 바꿔 보고 가장 좋은 결과를 씀
export function judgeOne(ans, input) {
  const raw = String(input ?? '');
  if (!canon(raw)) return '';
  const a = canon(ans);
  const tries = [canon(raw), canon(raw, false), canon(raw.replace(/(\d)\s*\/\s*(\d)/g, '$1/$2'))];
  const rs = tries.map((b) => judgeCanon(a, b));
  return rs.includes('ok') ? 'ok' : rs.includes('chk') ? 'chk' : 'bad';
}

// 한 문제(여러 칸일 수 있음)의 입력 칸 정보
export function partsOf(ans) {
  return splitParts(ans).map((p) => ({ ...p, hold: holdWhy(p.v) }));
}
// 한 문제 채점: inputs = 칸별 입력 배열. 부모 확인 칸은 건너뜀
export function judge(ans, inputs = []) {
  const ps = partsOf(ans);
  const res = ps.map((p, i) => (p.hold ? 'hold' : judgeOne(p.v, inputs[i] || '')));
  const graded = res.filter((r) => r !== 'hold');
  if (!graded.length) return { st: 'hold', res };
  if (graded.every((r) => r === '')) return { st: '', res };
  if (graded.some((r) => r === '' || r === 'bad')) return { st: 'bad', res };
  if (graded.some((r) => r === 'chk')) return { st: 'chk', res };
  return { st: 'ok', res };
}
