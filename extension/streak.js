// 날짜별 집중 시간 집계와 스트릭 계산: 순수 함수만. 스트릭 숫자는 저장하지 않고 days에서 매번 계산한다. (SPEC 6.4)
import { MIN } from './timer.js';

export const GOAL_MIN = 25; // 하루 집중 목표 (초기값). 브라우저 밖 작업은 집계되지 않으므로 낮게 잡는다.
export const REST_EVERY = 7; // 빠진 날끼리 이만큼 떨어져 있으면 스트릭을 유지한다 (7일에 하루 휴식)
const MAX_GAP = 2 * MIN; // 1분 알람보다 간격이 크게 벌어지면 절전/종료로 보고 버린다

const pad = (n) => String(n).padStart(2, '0');
export const dayKey = (ts) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

// last = 직전에 관찰한 활동 { ts, p }. 그때부터 now까지를 그 활동의 시간으로 더한다.
// p가 null이면(브라우저 밖, 제외 페이지, 판단 실패) 더하지 않는다.
export function addTime(days, last, now, threshold) {
  if (!last || last.p == null) return days;
  const gap = now - last.ts;
  if (gap <= 0 || gap > MAX_GAP) return days;
  const key = dayKey(last.ts);
  const day = { focus: 0, distract: 0, ...days[key] };
  day[last.p >= threshold ? 'distract' : 'focus'] += gap / 1000;
  return { ...days, [key]: day };
}

export const focusMin = (days, ts) => Math.floor((days[dayKey(ts)]?.focus || 0) / 60);

// 잔디 색 단계: 0 없음, 1 목표 미달, 2 목표 달성, 3 1시간 이상, 4 2시간 이상
export const level = (min) => (min >= 120 ? 4 : min >= 60 ? 3 : min >= GOAL_MIN ? 2 : min >= 1 ? 1 : 0);

// 이번 주를 마지막 열로 하는 [주][요일(일~토)] 배열. 아직 오지 않은 날은 null.
export function calendar(days, now, weeks) {
  const today = dayKey(now);
  const d = new Date(now);
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() - d.getDay() - (weeks - 1) * 7);
  return Array.from({ length: weeks }, () =>
    Array.from({ length: 7 }, () => {
      const key = dayKey(d);
      const min = focusMin(days, d);
      d.setDate(d.getDate() + 1);
      return key > today ? null : { key, min, level: level(min) };
    }),
  );
}

// 달성한 날의 수를 센다 (휴식일은 유지만 하고 세지 않는다). 오늘 미달성은 아직 끊긴 게 아니다.
export function streak(days, now, goalMin = GOAL_MIN) {
  const d = new Date(now);
  d.setHours(12, 0, 0, 0); // 서머타임에도 날짜가 하루씩 넘어가게 정오 기준
  const hit = () => focusMin(days, d) >= goalMin;
  let n = hit() ? 1 : 0;
  let lastMiss = -Infinity;
  for (let i = 1; ; i++) {
    d.setDate(d.getDate() - 1);
    if (hit()) n++;
    else if (i - lastMiss >= REST_EVERY) lastMiss = i;
    else return n;
  }
}
