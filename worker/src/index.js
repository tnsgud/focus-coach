// 무상태 Worker: POST /judge 하나. 상태는 확장(chrome.storage.local)에 있다.
// 로그인은 없다. 공개 URL이라 TypeSafe 키 소모를 막는 공유 키(APP_SECRET)만 확인한다.
const enc = new TextEncoder();
const json = (o, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });

const same = (a, b) => a.length === b.length && a.reduce((d, x, i) => d | (x ^ b[i]), 0) === 0;

async function judge(req, env) {
  const b = await req.json().catch(() => ({}));
  if (![b.task, b.url, b.title].every((v) => typeof v === 'string') || !b.task || !b.url) {
    return json({ error: 'bad_request' }, 400);
  }
  const state = { task: b.task.slice(0, 200), page: { url: b.url.slice(0, 500), title: b.title.slice(0, 300) } };
  let r;
  try {
    r = await fetch('https://api.typesafe.ai/v1/systemone', {
      method: 'POST',
      headers: { authorization: `Bearer ${env.TYPESAFE_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'jev-latest',
        state,
        questions: {
          related: {
            type: 'noul',
            instructions: 'Is the web page `page` related to the work described in `task`?',
            criteria: {
              true: 'The page is something a person doing `task` would plausibly open while working on it',
              false: 'The page has nothing to do with `task`',
            },
          },
          work: {
            type: 'noul',
            instructions:
              'Is the web page `page` educational or professional content (documentation, tutorials, lectures, technical articles, work tools)?',
          },
          fun: {
            type: 'noul',
            instructions:
              'Is the web page `page` mainly entertainment or casual social browsing (memes, vlogs, streaming, community feeds, games, celebrity news)?',
          },
        },
      }),
    });
  } catch {
    return json({ error: 'upstream_unreachable' }, 502);
  }
  if (!r.ok) return json({ error: 'upstream_error', status: r.status }, 502);
  const a = (await r.json()).answers;
  const p_related = a.related.noul;
  const p_work = a.work.noul;
  const p_fun = a.fun.noul;
  // 초기 식 (SPEC 4.1). 실사용 기록으로 수정한다.
  const p_distract = (1 - p_related) * Math.max(p_fun, 1 - p_work);
  return json({ p_related, p_work, p_fun, p_distract });
}

export default {
  async fetch(req, env) {
    const { pathname } = new URL(req.url);
    if (req.method !== 'POST' || pathname !== '/judge') return json({ error: 'not_found' }, 404);
    const key = (req.headers.get('authorization') || '').replace(/^Bearer /, '');
    if (!same(enc.encode(key), enc.encode(env.APP_SECRET))) return json({ error: 'unauthorized' }, 401);
    return judge(req, env);
  },
};
