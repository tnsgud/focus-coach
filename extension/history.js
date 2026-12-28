// 집중 기록(잔디) 화면. 저장된 days를 읽어 그리기만 한다. (SPEC 6.4)
import { GOAL_MIN, calendar, dayKey, focusMin, streak } from './streak.js';

const WEEKS = 26; // history.html의 grid 열 수와 같아야 한다
const $ = (id) => document.getElementById(id);
const el = (tag, cls, text = '') => Object.assign(document.createElement(tag), { className: cls, textContent: text });
const at = (node, row, col) => ((node.style.gridArea = `${row} / ${col}`), node);
const dur = (min) => (min >= 60 ? `${Math.floor(min / 60)}시간 ${min % 60}분` : `${min}분`);
const label = (key) =>
  new Date(key + 'T12:00:00').toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' });

function render(days) {
  const now = Date.now();
  $('streak').textContent = `${streak(days, now)}일`;
  $('today').textContent = `${focusMin(days, now)}/${GOAL_MIN}분`;
  $('hits').textContent = `${Object.keys(days).filter((k) => focusMin(days, k + 'T12:00:00') >= GOAL_MIN).length}일`;

  const nodes = [['월', 1], ['수', 3], ['금', 5]].map(([t, i]) => at(el('span', '', t), i + 2, 1));
  let lastLabel = -Infinity;
  calendar(days, now, WEEKS).forEach((week, w) => {
    // 1일이 들어 있는 주 위에 달 이름. 첫 열은 그 주의 달을 쓰되, 바로 뒤 이름과 겹치면 뺀다.
    const first = week.find((c) => c?.key.endsWith('-01')) || (w === 0 && Number(week[0].key.slice(8)) <= 14 ? week[0] : null);
    if (first && w - lastLabel >= 2) {
      nodes.push(at(el('span', '', `${Number(first.key.slice(5, 7))}월`), 1, w + 2));
      lastLabel = w;
    }
    week.forEach((c, i) => {
      if (!c) return;
      const cell = at(el('div', `cell l${c.level}${c.key === dayKey(now) ? ' today' : ''}`), i + 2, w + 2);
      cell.onpointerenter = () => showTip(cell, c);
      cell.onpointerleave = () => ($('tip').hidden = true);
      nodes.push(cell);
    });
  });
  $('tip').hidden = true;
  $('cal').replaceChildren(...nodes);

  const keys = Object.keys(days).sort().reverse();
  $('rows').replaceChildren(
    ...keys.map((k) => {
      const tr = document.createElement('tr');
      tr.append(el('td', '', label(k)), el('td', '', dur(focusMin(days, k + 'T12:00:00'))), el('td', '', dur(Math.floor(days[k].distract / 60))));
      return tr;
    }),
  );
}

function showTip(cell, c) {
  const tip = $('tip');
  tip.replaceChildren(el('b', '', c.min ? `집중 ${dur(c.min)}` : '기록 없음'), label(c.key));
  tip.hidden = false;
  const r = cell.getBoundingClientRect();
  const left = r.left + r.width / 2 - tip.offsetWidth / 2;
  tip.style.left = `${Math.max(8, Math.min(left, innerWidth - tip.offsetWidth - 8))}px`;
  tip.style.top = `${r.top - tip.offsetHeight - 6}px`;
}

const load = async () => render((await chrome.storage.local.get('days')).days || {});
chrome.storage.onChanged.addListener((ch) => ch.days && load());
load();
