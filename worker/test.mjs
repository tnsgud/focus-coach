// 실행: node test.mjs  (Clef는 env.AI 스텁으로 대체)
import assert from 'node:assert/strict';
import worker from './src/index.js';

const env = { APP_SECRET: 'shared-key', AI: {} };
const call = (path, body, key) =>
  worker.fetch(
    new Request('http://x' + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(key && { authorization: 'Bearer ' + key }) },
      body: JSON.stringify(body),
    }),
    env,
  );
const body = { task: 'Next.js 미들웨어 수정', url: 'https://youtube.com/watch', title: '웃긴 영상' };

// 공유 키 없음/오답 → 401, /login 같은 경로는 404
assert.equal((await call('/judge', body)).status, 401);
assert.equal((await call('/judge', body, 'wrong')).status, 401);
assert.equal((await call('/login', body, 'shared-key')).status, 404);

// 잘못된 입력 → 400
assert.equal((await call('/judge', { task: '', url: 'u', title: '' }, 'shared-key')).status, 400);

// Clef 스텁
env.AI.run = async (model, input) => {
  assert.equal(model, '@cf/cloudflare/clef');
  assert.equal(input.model, 'clef');
  assert.equal(input.state.page.title, body.title);
  assert.deepEqual(Object.keys(input.questions), ['related', 'work', 'fun']);
  return { answers: { related: { noul: 0.1 }, work: { noul: 0.2 }, fun: { noul: 0.9 } } };
};
let r = await call('/judge', body, 'shared-key');
const j = await r.json();
assert.equal(r.status, 200);
assert.ok(Math.abs(j.p_distract - 0.9 * 0.9) < 1e-9);

// Clef 실패(한도 초과 등) → 502
console.error = () => {};
env.AI.run = async () => {
  throw new Error('x');
};
assert.equal((await call('/judge', body, 'shared-key')).status, 502);

console.log('worker ok');
