import { DEFAULT_SETTINGS, MIN, initialTimer } from './timer.js';
import { dayStats, toCsv, startOfDay } from './stats.js';
import { GOAL_MIN, focusMin, streak } from './streak.js';

const $ = (id) => document.getElementById(id);
const ls = chrome.storage.local;
const VAGUE = /^(공부|작업|일|업무|개발)$/;

// 할 일이 바뀌면 타이머, 판단 캐시, 예외를 비운다 (관련성은 할 일마다 다르다)
const resetFor = (task) => ls.set({ task, timer: initialTimer(), cache: {}, exceptions: [], pendingAlert: null, lastSeen: null });

function renderExc(list) {
  $('exc').replaceChildren(...(list.length ? ['일로 처리한 사이트: '] : []), ...list.map((d) => {
    const b = document.createElement('button');
    b.textContent = d + ' ✕';
    b.style.cssText = 'width:auto;margin:2px';
    b.onclick = async () => {
      const { exceptions = [] } = await ls.get('exceptions');
      await ls.set({ exceptions: exceptions.filter((x) => x !== d) });
      render();
    };
    return b;
  }));
}

async function render() {
  const { task, settings, timer, exceptions, log, alerts, days = {} } = await ls.get(['task', 'settings', 'timer', 'exceptions', 'log', 'alerts', 'days']);
  renderExc(exceptions || []);
  const now = Date.now();
  const today = focusMin(days, now);
  $('streak').textContent = `🔥 ${streak(days, now)}일 연속 · 오늘 ${today}/${GOAL_MIN}분${today >= GOAL_MIN ? ' 달성' : ''}`;
  const s = { ...DEFAULT_SETTINGS, ...settings };
  const d = dayStats(log, alerts, s.threshold, Date.now());
  const rate = d.returnRate == null ? '-' : Math.round(d.returnRate * 100) + '%';
  $('stats').textContent =
    `알림 ${d.alerts}회 (돌아갈게 ${d.back} · 이건 일이야 ${d.isWork} · 무시 ${d.ignored})\n` +
    `10분 내 복귀 ${d.returned}회 · 복귀율 ${rate}\n딴짓 ${d.distractMin}분 · 집중 ${d.focusMin}분 (지금 페이지 제외)`;
  if (document.activeElement !== $('sustain')) $('sustain').value = s.sustain_min;
  $('tone').value = s.tone;
  if (task && document.activeElement !== $('task')) $('task').value = task.title;

  let text = '할 일을 입력하면 감지를 시작해요.';
  if (task) {
    const t = timer || initialTimer();
    text =
      t.distractSince && !t.lastRelatedSince
        ? `딴짓 누적 ${Math.floor((Date.now() - t.distractSince) / MIN)}분`
        : '집중 중';
  }
  $('status').textContent = text;
}

$('taskForm').onsubmit = async (e) => {
  e.preventDefault();
  const title = $('task').value.trim();
  if (!title) return;
  $('hint').hidden = !(title.length < 8 || VAGUE.test(title)); // 등록은 허용
  await resetFor({ title, started_at: Date.now() });
  render();
};

$('done').onclick = async () => {
  await resetFor(null);
  await ls.remove('task');
  $('task').value = '';
  render();
};

$('sustain').onchange = async () => {
  const v = Math.min(120, Math.max(1, Number($('sustain').value) || DEFAULT_SETTINGS.sustain_min));
  const { settings } = await ls.get('settings');
  await ls.set({ settings: { ...DEFAULT_SETTINGS, ...settings, sustain_min: v } });
  render();
};

$('tone').onchange = async () => {
  const { settings } = await ls.get('settings');
  await ls.set({ settings: { ...DEFAULT_SETTINGS, ...settings, tone: $('tone').value } });
};

// downloads 권한 없이 <a download>로 저장한다
$('csv').onclick = async () => {
  const { log, alerts } = await ls.get(['log', 'alerts']);
  const today = $('range').value === 'today';
  const url = URL.createObjectURL(new Blob([toCsv(log, alerts, today ? startOfDay(Date.now()) : 0)], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `focus-coach-${today ? new Date().toLocaleDateString('sv') : 'all'}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
};

// 진단: Aside 등에서 알림이 안 뜰 때 원인 확인용
$('diag').onclick = async () => {
  const out = [
    `notifications: ${typeof chrome.notifications}`,
    `alarms: ${typeof chrome.alarms}`,
    `idle: ${typeof chrome.idle}`,
  ];
  try {
    await chrome.notifications.create('diag', {
      type: 'basic', iconUrl: 'icon.png', title: '테스트', message: '알림 테스트',
      buttons: [{ title: 'A' }, { title: 'B' }], requireInteraction: true,
    });
    out.push('notifications.create: ok');
  } catch (e) {
    out.push('notifications.create 오류: ' + e.message);
  }
  try {
    await chrome.notifications.create('diag2', { type: 'basic', iconUrl: 'icon.png', title: '테스트(버튼 없음)', message: '버튼 없는 알림' });
    out.push('버튼 없는 알림: ok');
  } catch (e) {
    out.push('버튼 없는 알림 오류: ' + e.message);
  }
  out.push('alarm tick: ' + JSON.stringify(await chrome.alarms?.get('tick')));
  const d = await ls.get(['lastStart', 'lastRun', 'lastError', 'task', 'timer', 'pendingAlert', 'alerts', 'exceptions']);
  out.push('마지막 시작: ' + (d.lastStart ? new Date(d.lastStart).toLocaleTimeString() : '없음'));
  out.push('할 일: ' + (d.task ? d.task.title : '없음'));
  out.push('마지막 처리: ' + (d.lastRun ? new Date(d.lastRun).toLocaleTimeString() : '없음 (서비스 워커 미동작?)'));
  out.push('마지막 오류: ' + (d.lastError || '없음'));
  const t = d.timer || {};
  out.push(`딴짓 시작: ${t.distractSince ? new Date(t.distractSince).toLocaleTimeString() : '-'} / 관련 시작: ${t.lastRelatedSince ? new Date(t.lastRelatedSince).toLocaleTimeString() : '-'}`);
  out.push(`alerted: ${t.alerted} / 쿨다운 끝: ${t.cooldownUntil ? new Date(t.cooldownUntil).toLocaleTimeString() : '-'} / 무시 연속: ${t.ignoredStreak}`);
  out.push('예외 도메인: ' + JSON.stringify(d.exceptions || []));
  out.push('대기 중 알림: ' + (d.pendingAlert ? JSON.stringify(d.pendingAlert) : '없음'));
  out.push('알림 기록: ' + (d.alerts || []).length + '건');
  out.push('timer: ' + JSON.stringify(d.timer && { since: d.timer.distractSince, cur: d.timer.current?.domain, p: d.timer.current?.p }));
  $('diagOut').textContent = out.join('\n');
};

render();
setInterval(render, 5000);
