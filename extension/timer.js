// 딴짓 타이머: 순수 함수만. 상태는 호출자가 chrome.storage.local에 저장한다. (SPEC 6)
export const MIN = 60000;
export const DEFAULT_SETTINGS = { sustain_min: 10, reset_min: 2, threshold: 0.8, tone: 'polite' };
export const COOLDOWN_MIN = 30;
export const MAX_IGNORED = 3;

export const initialTimer = () => ({
  distractSince: null, // 딴짓 구간 시작
  lastRelatedSince: null, // 지금 관련 활동 중이면 그 시작 (딴짓 중이면 null)
  alerted: false, // 이 딴짓 구간에서 이미 알림
  cooldownUntil: 0,
  ignoredStreak: 0,
  streakDay: '',
  current: null, // { key, domain, p, since } 체류 기록용
});

// 관련 활동이 reset_min 이상 이어졌으면 딴짓 구간 종료
function settle(t, now, s) {
  if (t.lastRelatedSince != null && now - t.lastRelatedSince >= s.reset_min * MIN) {
    t.distractSince = null;
    t.alerted = false;
  }
  return t;
}

// p = p_distract. 브라우저 밖/자리 비움/제외 페이지는 p=0으로 넣는다.
export function observe(t, p, now, s) {
  const n = settle({ ...t }, now, s); // 이어지던 관련 구간을 먼저 정산
  if (p >= s.threshold) {
    n.distractSince ??= now;
    n.lastRelatedSince = null;
  } else {
    n.lastRelatedSince ??= now;
  }
  return settle(n, now, s);
}

export function tick(t, now, s, canAlert = true) {
  const n = settle({ ...t }, now, s);
  const day = new Date(now).toDateString();
  if (n.streakDay !== day) {
    n.streakDay = day;
    n.ignoredStreak = 0;
  }
  const due =
    canAlert &&
    n.distractSince != null &&
    n.lastRelatedSince == null &&
    !n.alerted &&
    now >= n.cooldownUntil &&
    n.ignoredStreak < MAX_IGNORED &&
    now - n.distractSince >= s.sustain_min * MIN;
  if (due) n.alerted = true;
  return { t: n, notify: due };
}

// kind: back | is_work | ignored
export function react(t, kind, now) {
  const n = { ...t, cooldownUntil: now + COOLDOWN_MIN * MIN };
  if (kind === 'ignored') {
    n.ignoredStreak += 1;
  } else {
    n.ignoredStreak = 0;
    n.distractSince = null;
    n.alerted = false;
  }
  return n;
}

// "돌아갈게" 후 10분 안에 실제 관련 활동(p<임계값)이 있었는지. p는 실제 판단된 값만.
export function resolveReturns(alerts, p, now, s) {
  return alerts.map((a) => {
    if (a.reaction !== 'back' || a.returned_within_10m != null) return a;
    if (p != null && p < s.threshold && now - a.reactedAt <= 10 * MIN) return { ...a, returned_within_10m: true };
    if (now - a.reactedAt > 10 * MIN) return { ...a, returned_within_10m: false };
    return a;
  });
}
