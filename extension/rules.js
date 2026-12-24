// 규칙 필터 (SPEC 3.1). 항목은 "호스트" 또는 "호스트/경로접두사".
// 유튜브 롱폼(/watch)은 일부러 넣지 않는다: 강의 영상이 있어 Clef가 제목으로 판단한다.
export const DISTRACT = [
  'youtube.com/shorts',
  'tiktok.com',
  'instagram.com',
  'facebook.com',
  'x.com/home',
  'twitter.com/home',
];
export const WORK = [
  'localhost',
  '127.0.0.1',
  'github.com',
  'developer.mozilla.org',
  'stackoverflow.com',
  // 사내 도메인을 여기에 추가
];

export function matchRule(list, u) {
  const host = u.hostname.replace(/^www\./, '');
  return list.some((r) => {
    const [h, ...p] = r.split('/');
    return (host === h || host.endsWith('.' + h)) && (p.length === 0 || u.pathname.startsWith('/' + p.join('/')));
  });
}

// 활동 구분과 판단 캐시에 쓰는 키. 쿼리는 버리되, 유튜브 영상은 ?v= 로만 구분되므로 영상 ID를 남긴다.
// 이 키는 확장 안에서만 쓰고 서버로 보내지 않는다.
export function pageKey(u) {
  const clean = u.origin + u.pathname;
  const v = matchRule(['youtube.com/watch'], u) && u.searchParams.get('v');
  return v ? `${clean}?v=${v}` : clean;
}

// 제외 도메인 (SPEC 3.1: 코드에 고정). 판단하지 않고 중립(p=0)으로 취급한다.
export const EXCLUDED = ['mail.google.com', 'outlook.live.com', 'mail.naver.com'];
