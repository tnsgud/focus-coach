// MV3 서비스 워커. 언제든 종료되므로 메모리에 상태를 두지 않고 모두 chrome.storage.local에 둔다.
import { API, APP_SECRET } from './config.js';
import { DEFAULT_SETTINGS, MIN, COOLDOWN_MIN, initialTimer, observe, tick, react, resolveReturns } from './timer.js';
import { DISTRACT, WORK, EXCLUDED, matchRule, pageKey } from './rules.js';
import { pickMessage } from './messages.js';
import { addTime } from './streak.js';

const DEBOUNCE_MS = 3000; // 이 시간 이상 머문 뒤에만 판단 (초기값)
const ASK_TASK_MIN = 30;
const LOG_KEEP_MS = 7 * 24 * 3600 * 1000;
const LOG_MAX = 5000;
const KEYS = ['task', 'settings', 'timer', 'cache', 'exceptions', 'log', 'alerts', 'pendingAlert', 'lastAsk', 'days', 'lastSeen'];
const ls = chrome.storage.local;

// 이벤트/알람/알림 처리를 한 줄로 세워 storage 경합을 막는다.
let queue = Promise.resolve();
const enqueue = (fn) =>
  (queue = queue
    .then(() => ls.set({ lastStart: Date.now() }))
    .then(fn)
    .then(() => ls.set({ lastRun: Date.now() }))
    .catch((e) => {
      console.error('[focus-coach]', e);
      return ls.set({ lastError: `${new Date().toISOString()} ${e?.message || e}` });
    }));

// ---- 이벤트 (최상위에서 등록) ----
let lastEvent = 0;
function onActivity() {
  lastEvent = Date.now();
  setTimeout(() => {
    if (Date.now() - lastEvent >= DEBOUNCE_MS - 100) enqueue(handle);
  }, DEBOUNCE_MS);
}
chrome.tabs.onActivated.addListener(onActivity);
chrome.tabs.onUpdated.addListener((_id, info, tab) => {
  if (tab.active && (info.url || info.title)) onActivity();
});
chrome.windows.onFocusChanged.addListener(onActivity);
chrome.idle.onStateChanged.addListener(() => enqueue(handle));
chrome.alarms.onAlarm.addListener((a) => a.name === 'tick' && enqueue(handle));
chrome.runtime.onInstalled.addListener(ensureAlarm);
chrome.runtime.onStartup.addListener(ensureAlarm);
ensureAlarm();

// 알림 API가 없는 브라우저에서도 서비스 워커 전체가 죽지 않게 한다.
if (chrome.notifications) {
  chrome.notifications.onButtonClicked.addListener((id, i) => enqueue(() => reactTo(id, i === 0 ? 'back' : 'is_work')));
  chrome.notifications.onClosed.addListener((id, byUser) => byUser && enqueue(() => reactTo(id, 'ignored')));
  chrome.notifications.onClicked.addListener((id) => {
    if (id === 'ask-task') chrome.action.openPopup?.().catch(() => {});
  });
}

async function ensureAlarm() {
  if (!(await chrome.alarms.get('tick'))) chrome.alarms.create('tick', { periodInMinutes: 1 });
}

// ---- 현재 활동 ----
// 포커스된 창의 활성 탭. 브라우저 밖이거나 자리 비움이면 null.
async function activeTab() {
  const [idle, win] = await Promise.all([chrome.idle.queryState(60), chrome.windows.getLastFocused().catch(() => null)]);
  if (idle !== 'active' || !win || !win.focused) return null;
  const [tab] = await chrome.tabs.query({ active: true, windowId: win.id });
  return tab || null;
}

async function judge(task, url, title) {
  try {
    const r = await fetch(API + '/judge', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + APP_SECRET },
      body: JSON.stringify({ task, url, title: title || '' }),
    });
    if (!r.ok) return null;
    return (await r.json()).p_distract;
  } catch {
    return null; // 서버 불가: 판단 건너뜀 (캐시 안 함, 다음에 재시도)
  }
}

// 반환: { key, domain, p, real } | null(판단 실패)
// real=false는 중립 활동(브라우저 밖, 시크릿, 제외 도메인, 내부 페이지)이며 p=0으로 취급한다.
async function classify(tab, task, cache, exceptions) {
  const neutral = (key) => ({ key, domain: null, p: 0, real: false });
  if (!tab) return neutral('away');
  let u = null;
  try {
    u = new URL(tab.url);
  } catch {}
  if (!u || !/^https?:$/.test(u.protocol) || tab.incognito || matchRule(EXCLUDED, u)) return neutral('neutral');
  const domain = u.hostname.replace(/^www\./, '');
  const key = pageKey(u);
  let p;
  if (exceptions.includes(domain)) p = 0;
  else if (matchRule(DISTRACT, u)) p = 1;
  else if (matchRule(WORK, u)) p = 0;
  else if (cache[key]) p = cache[key].p;
  else {
    p = await judge(task, u.origin + u.pathname, tab.title);
    if (p == null) return null;
    cache[key] = { p, ts: Date.now() };
  }
  return { key, domain, p, real: true };
}

const setReaction = (alerts, ts, reaction, now) =>
  alerts.map((a) => (a.ts === ts ? { ...a, reaction, reactedAt: now } : a));

// ---- 메인 ----
async function handle() {
  const now = Date.now();
  const st = await ls.get(KEYS);
  const s = { ...DEFAULT_SETTINGS, ...st.settings };
  const tab = await activeTab();

  if (!st.task) {
    // 할 일 미등록: 30분마다 한 번만 묻는다 (브라우저를 쓰는 중일 때만)
    if (tab && now - (st.lastAsk || 0) >= ASK_TASK_MIN * MIN) {
      await ls.set({ lastAsk: now });
      chrome.notifications.create('ask-task', {
        type: 'basic',
        iconUrl: 'icon.png',
        title: '딴짓 감지 포커스 코치',
        message: '지금 할 일이 있나요?',
      });
    }
    return;
  }

  let t = st.timer || initialTimer();
  let alerts = st.alerts || [];
  const cache = st.cache || {};
  let log = st.log || [];
  let pending = st.pendingAlert || null;

  // 반응 없이 오래 방치된 알림은 무시로 처리
  if (pending && now - pending.ts > COOLDOWN_MIN * MIN) {
    t = react(t, 'ignored', now);
    alerts = setReaction(alerts, pending.ts, 'ignored', now);
    chrome.notifications.clear(pending.id);
    pending = null;
  }

  const c = await classify(tab, st.task.title, cache, st.exceptions || []);
  if (c) {
    const cur = t.current;
    if (cur && cur.key !== c.key && cur.domain) {
      log.push({ ts: cur.since, domain: cur.domain, p: cur.p, dwell_sec: Math.round((now - cur.since) / 1000) });
    }
    t = { ...t, current: cur && cur.key === c.key ? { ...cur, p: c.p } : { key: c.key, domain: c.domain, p: c.p, since: now } };
    t = observe(t, c.p, now, s);
    alerts = resolveReturns(alerts, c.real ? c.p : null, now, s);
  }

  const r = tick(t, now, s, !pending);
  t = r.t;
  if (r.notify) {
    const domain = t.current?.domain ?? null;
    const id = `alert-${now}`;
    await chrome.notifications.create(id, {
      type: 'basic',
      iconUrl: 'icon.png',
      title: '딴짓 감지 포커스 코치',
      message: pickMessage(s.tone, st.task.title),
      buttons: [{ title: '돌아갈게' }, { title: '이건 일이야' }],
      requireInteraction: true,
    });
    alerts = [...alerts, { ts: now, domain, reaction: null, reactedAt: null, returned_within_10m: null }];
    pending = { id, ts: now, domain };
  }

  log = log.filter((e) => e.ts > now - LOG_KEEP_MS).slice(-LOG_MAX);
  // 스트릭용 집계: 직전 활동에 지난 시간을 더하고, 지금 활동을 다음 번 기준으로 남긴다
  const days = addTime(st.days || {}, st.lastSeen, now, s.threshold);
  const lastSeen = { ts: now, p: c?.real ? c.p : null };
  await ls.set({ timer: t, alerts, cache, log, pendingAlert: pending, days, lastSeen });
}

async function reactTo(id, kind) {
  const st = await ls.get(KEYS);
  const p = st.pendingAlert;
  if (!p || p.id !== id) return;
  const now = Date.now();
  const upd = {
    timer: react(st.timer || initialTimer(), kind, now),
    alerts: setReaction(st.alerts || [], p.ts, kind, now),
    pendingAlert: null,
  };
  if (kind === 'is_work' && p.domain) upd.exceptions = [...new Set([...(st.exceptions || []), p.domain])];
  await ls.set(upd);
  chrome.notifications.clear(id);
}
