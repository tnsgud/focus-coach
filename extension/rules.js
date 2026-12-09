// 규칙 필터 (SPEC 3.1). 항목은 "호스트" 또는 "호스트/경로접두사".
// 유튜브 롱폼(/watch)은 일부러 넣지 않는다: 강의 영상이 있어 Jev가 제목으로 판단한다.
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

// 제외 도메인 (SPEC 3.1: 코드에 고정). 판단하지 않고 중립(p=0)으로 취급한다.
export const EXCLUDED = ['mail.google.com', 'outlook.live.com', 'mail.naver.com'];
