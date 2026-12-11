// 실행: node stats.test.mjs
import assert from 'node:assert/strict';
import { dayStats, toCsv, startOfDay } from './stats.js';

const now = new Date('2026-12-11T15:00:00').getTime();
const today = (h, m = 0) => new Date(`2026-12-11T${pad(h)}:${pad(m)}:00`).getTime();
function pad(n) { return String(n).padStart(2, '0'); }
const yesterday = new Date('2026-12-10T23:50:00').getTime();

const log = [
  { ts: yesterday, domain: 'youtube.com', p: 1, dwell_sec: 600 }, // 어제: 제외
  { ts: today(9), domain: 'youtube.com', p: 1, dwell_sec: 300 },
  { ts: today(10), domain: 'x.com', p: 0.9, dwell_sec: 330 },
  { ts: today(11), domain: 'github.com', p: 0, dwell_sec: 1200 },
];
const alerts = [
  { ts: yesterday, domain: 'youtube.com', reaction: 'back', returned_within_10m: true },
  { ts: today(9, 10), domain: 'youtube.com', reaction: 'back', reactedAt: today(9, 11), returned_within_10m: true },
  { ts: today(10, 10), domain: 'x.com', reaction: 'back', reactedAt: today(10, 11), returned_within_10m: false },
  { ts: today(12), domain: 'news.example, "a"', reaction: 'is_work', reactedAt: today(12, 1), returned_within_10m: null },
  { ts: today(13), domain: 'reddit.com', reaction: null, reactedAt: null, returned_within_10m: null },
];

// 1. 오늘 지표
assert.deepEqual(dayStats(log, alerts, 0.8, now), {
  alerts: 4, back: 2, returned: 1, returnRate: 0.5, isWork: 1, ignored: 0,
  distractMin: 11, focusMin: 20, // (300+330)/60 = 10.5 → 11
});
// 기록 없음: 복귀율은 null (0으로 나누지 않음)
assert.equal(dayStats([], undefined, 0.8, now).returnRate, null);

// 2. CSV: BOM, 헤더, 시간순, 오늘 필터, 쉼표/따옴표 이스케이프
const all = toCsv(log, alerts);
assert.ok(all.startsWith('﻿type,time,domain,'));
const lines = all.slice(1).trimEnd().split('\r\n');
assert.equal(lines.length, 1 + log.length + alerts.length);
assert.equal(lines[1], 'log,2026-12-10 23:50:00,youtube.com,1,600,,,');
assert.ok(lines.includes('alert,2026-12-11 12:00:00,"news.example, ""a""",,,is_work,2026-12-11 12:01:00,'));

const day = toCsv(log, alerts, startOfDay(now)).slice(1).trimEnd().split('\r\n');
assert.equal(day.length, 1 + 3 + 4);
assert.ok(!day.some((l) => l.includes('2026-12-10')));
assert.equal(day[1], 'log,2026-12-11 09:00:00,youtube.com,1,300,,,');

console.log('stats ok');
