// 실행: node streak.test.mjs
import assert from 'node:assert/strict';
import { addTime, dayKey, focusMin, streak } from './streak.js';

const now = new Date('2026-12-28T15:00:00').getTime();
const SEC = 1000;

// 1. 누적: 직전 활동의 p에 따라 집중/딴짓으로 나뉜다
let days = addTime({}, { ts: now, p: 0 }, now + 60 * SEC, 0.8);
days = addTime(days, { ts: now + 60 * SEC, p: 0.8 }, now + 90 * SEC, 0.8);
assert.deepEqual(days, { '2026-12-28': { focus: 60, distract: 30 } });

// 2. 더하지 않는 경우: 첫 실행, 중립/판단 실패, 절전으로 벌어진 간격, 시계가 뒤로 감
for (const last of [undefined, null, { ts: now, p: null }, { ts: now - 121 * SEC, p: 0 }, { ts: now + SEC, p: 0 }]) {
  assert.equal(addTime(days, last, now, 0.8), days);
}

// 3. 자정을 넘긴 구간은 시작한 날에 더한다
const late = new Date('2026-12-28T23:59:30').getTime();
assert.deepEqual(addTime({}, { ts: late, p: 0 }, late + 60 * SEC, 0.8), { '2026-12-28': { focus: 60, distract: 0 } });

// 4. 스트릭. 문자열은 오늘부터 과거 순서: O = 달성, x = 미달성
const make = (s) => {
  const out = {};
  const d = new Date(now);
  for (const c of s) {
    out[dayKey(d)] = { focus: (c === 'O' ? 25 : 24) * 60, distract: 0 };
    d.setDate(d.getDate() - 1);
  }
  return out;
};
const count = (s) => streak(make(s), now);
assert.equal(streak({}, now), 0);
assert.equal(count('O'), 1);
assert.equal(count('OOO'), 3);
assert.equal(count('xOOO'), 3); // 오늘은 아직 끊긴 게 아님
assert.equal(count('OOxOO'), 4); // 하루 휴식은 유지
assert.equal(count('OxxOO'), 1); // 이틀 연속이면 끊김
assert.equal(count('xxOO'), 2); // 어제만 빠졌고 오늘은 진행 중
assert.equal(count('xxxOO'), 0);
assert.equal(count('OxOOOOOOxO'), 8); // 7일 간격으로 빠짐: 유지
assert.equal(count('OxOOOOOxO'), 6); // 6일 간격으로 빠짐: 끊김

// 5. 화면 표시용 분은 내림: 목표 직전에 25분으로 보이지 않게
assert.equal(focusMin({ '2026-12-28': { focus: 1499, distract: 0 } }, now), 24);
assert.equal(focusMin({}, now), 0);

console.log('streak ok');
