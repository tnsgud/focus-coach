// 배포 후 Worker 주소로 바꾸고, manifest.json의 host_permissions도 같은 주소로 맞춘다.
export const API = "https://focus-coach.qkrtnsgud0229.workers.dev";
// 로그인 대신 쓰는 공유 키. worker의 APP_SECRET과 같은 값. (확장 안에 들어가므로 비밀은 아님: Jev 호출 남용 방지용)
export const APP_SECRET = "a57da78022bfa4782f251a0a6bb5148b2b27321fb07605bb";
