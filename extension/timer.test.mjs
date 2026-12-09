// 실행: node timer.test.mjs
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS as S, MIN, initialTimer, observe, tick, react, resolveReturns } from './timer.js';

const T0 = new Date('2026-12-08T10:00:00').getTime();
const at = (m) => T0 + m * MIN;
const run = (events) => {
  // events: [분, p] 또는 [분, 'tick']
  let t = initialTimer();
  const fired = [];
  for (const [m, e] of events) {
    if (e === 'tick') {
      const r = tick(t, at(m), S);
      t = r.t;
      if (r.notify) fired.push(m);
    } else t = observe(t, e, at(m), S);
  }
  return { t, fired };
};

// 1. 같은 딴짓 페이지에 머물면 10분에 알림, 한 구간에 1회
let r = run([[0, 1], [5, 'tick'], [9, 'tick'], [10, 'tick'], [11, 'tick'], [20, 'tick']]);
assert.deepEqual(r.fired, [10]);

// 2. 딴짓 사이트끼리 이동해도 누적 (유튜브 9분 → 커뮤니티 → 1분 뒤 알림)
r = run([[0, 1], [9, 1], [9.5, 'tick'], [10, 'tick']]);
assert.deepEqual(r.fired, [10]);

// 3. 관련 활동 1분은 리셋하지 않음 / 2분 이상이면 리셋
r = run([[0, 1], [8, 0], [9, 1], [10, 'tick']]);
assert.deepEqual(r.fired, [10]);
r = run([[0, 1], [8, 0], [10.5, 1], [11, 'tick'], [19, 'tick']]);
assert.deepEqual(r.fired, []); // 10.5분에 새 구간 시작 → 20.5분 전엔 알림 없음
r = run([[0, 1], [8, 0], [10.5, 1], [20.5, 'tick']]);
assert.deepEqual(r.fired, [20.5]);

// 4. 관련 페이지에 머무는 중엔 알림 없음 (딴짓 시작 후 9분에 일하러 감)
r = run([[0, 1], [9, 0], [10, 'tick'], [11, 'tick']]);
assert.deepEqual(r.fired, []);

// 5. 알림 반응 → 쿨다운 30분
let t = observe(initialTimer(), 1, at(0), S);
let k = tick(t, at(10), S);
assert.ok(k.notify);
t = react(k.t, 'back', at(10));
t = observe(t, 1, at(10), S); // 아직 딴짓 페이지 → 새 구간
assert.ok(!tick(t, at(20), S).notify); // 쿨다운
assert.ok(tick(t, at(40), S).notify); // 쿨다운 후 재알림

// 6. 연속 무시 3회 → 알림 중단, 이건 일이야는 streak 초기화
t = { ...initialTimer(), streakDay: new Date(T0).toDateString() };
for (let i = 0; i < 3; i++) t = react(t, 'ignored', at(0));
t = observe(t, 1, at(100), S);
assert.ok(!tick(t, at(200), S).notify);
t = react(t, 'is_work', at(200));
assert.equal(t.ignoredStreak, 0);
// 다음 날 streak 리셋
t = initialTimer();
t.ignoredStreak = 3; t.streakDay = new Date(T0).toDateString();
const next = T0 + 24 * 60 * MIN;
t = observe(t, 1, next, S);
assert.ok(tick(t, next + 10 * MIN, S).notify);

// 7. 자리 비움(p=0 입력)이 2분 이상이면 리셋
r = run([[0, 1], [5, 0], [7.5, 'tick'], [8, 1], [18, 'tick']]);
assert.deepEqual(r.fired, [18]); // 8분에 새 구간 → 18분

// 8. 복귀 판정
const a = [{ reaction: 'back', reactedAt: at(0), returned_within_10m: null }];
assert.equal(resolveReturns(a, 0.1, at(5), S)[0].returned_within_10m, true);
assert.equal(resolveReturns(a, null, at(11), S)[0].returned_within_10m, false);
assert.equal(resolveReturns(a, 0.95, at(5), S)[0].returned_within_10m, null);

console.log('timer ok');
