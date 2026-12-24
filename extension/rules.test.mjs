// 실행: node rules.test.mjs
import assert from 'node:assert/strict';
import { pageKey } from './rules.js';

const key = (s) => pageKey(new URL(s));

// 유튜브 영상은 영상마다 다른 키, 재생 위치·재생목록이 달라도 같은 영상이면 같은 키
assert.notEqual(key('https://www.youtube.com/watch?v=aaa'), key('https://www.youtube.com/watch?v=bbb'));
assert.equal(key('https://www.youtube.com/watch?v=aaa'), key('https://www.youtube.com/watch?list=x&v=aaa&t=30s#c'));
assert.equal(key('https://m.youtube.com/watch?v=aaa'), 'https://m.youtube.com/watch?v=aaa');

// 그 외에는 쿼리와 해시를 버린다
assert.equal(key('https://www.youtube.com/results?search_query=q'), 'https://www.youtube.com/results');
assert.equal(key('https://example.com/watch?v=aaa#h'), 'https://example.com/watch');

console.log('rules ok');
