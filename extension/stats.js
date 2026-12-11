// 오늘 통계와 CSV 변환: 순수 함수만. 입력은 storage의 log/alerts. (SPEC 5.1, 7)

export const startOfDay = (now) => new Date(now).setHours(0, 0, 0, 0);
const since = (list, from) => (list || []).filter((e) => e.ts >= from);

// log 항목은 체류가 끝난 구간만 있으므로 지금 머무는 페이지는 빠진다. 구간은 시작 시각 기준으로 날짜를 나눈다.
export function dayStats(log, alerts, threshold, now) {
  const from = startOfDay(now);
  const l = since(log, from);
  const a = since(alerts, from);
  const count = (r) => a.filter((x) => x.reaction === r).length;
  const sec = (f) => l.filter(f).reduce((s, e) => s + (e.dwell_sec || 0), 0);
  const back = count('back');
  const returned = a.filter((x) => x.reaction === 'back' && x.returned_within_10m === true).length;
  return {
    alerts: a.length,
    back,
    returned,
    returnRate: back ? returned / back : null, // 복귀율 = 10분 내 복귀 / 돌아갈게 (SPEC 7)
    isWork: count('is_work'),
    ignored: count('ignored'),
    distractMin: Math.round(sec((e) => e.p >= threshold) / 60),
    focusMin: Math.round(sec((e) => e.p < threshold) / 60),
  };
}

const pad = (n) => String(n).padStart(2, '0');
const fmt = (ts) => {
  if (!ts) return '';
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};
const cell = (v) => {
  const s = v == null ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

const HEADER = ['type', 'time', 'domain', 'p_distract', 'dwell_sec', 'reaction', 'reacted_at', 'returned_within_10m'];

// log와 alerts를 한 파일로 합친다 (type 열로 구분). from이 있으면 그 시각 이후만. Excel용 UTF-8 BOM 포함.
export function toCsv(log, alerts, from = 0) {
  const rows = [
    ...since(log, from).map((e) => ['log', e.ts, e.domain, e.p, e.dwell_sec, '', '', '']),
    ...since(alerts, from).map((x) => ['alert', x.ts, x.domain, '', '', x.reaction, fmt(x.reactedAt), x.returned_within_10m]),
  ]
    .sort((x, y) => x[1] - y[1])
    .map((r) => ((r[1] = fmt(r[1])), r));
  return '﻿' + [HEADER, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
