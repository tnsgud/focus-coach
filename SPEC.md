# 딴짓 감지 포커스 코치 — 개발 명세서 (MVP)

기획안(`focus-coach-agent.md`)을 구현 가능한 수준으로 풀어쓴 문서. 구현 중 막히면 이 문서를 먼저 고친다.

**v2 변경 요약 (커뮤니티 피드백 반영)**
- 1분 폴링 → **탭/URL 변경 이벤트 기반** 감지 (쇼츠처럼 URL이 계속 바뀌는 경우 대응)
- 규칙 필터를 구체화: **확실한 딴짓(쇼츠, SNS)은 규칙으로 확정**, 유튜브 롱폼 등 애매한 것만 Jev
- **MVP에서 LLM 제거**: 알림 문구와 요약은 템플릿
- 알림 문구를 단정이 아닌 **질문형**으로, **말투 프리셋**(정중/친구)과 **알림 기준 시간 사용자 설정** 추가
- **로그인 제거**: 공유 키 하나로 Worker 남용만 막는다
- 타이머 규칙 명확화: 딴짓 사이트 간 이동은 누적, 관련 활동 일정 시간 지속 시에만 리셋

**2026-12-24 변경**: 판단 모델을 TypeSafe Jev에서 Cloudflare Clef로 교체 (§4.1). 아래 본문의 "Jev 호출/판단"은 이제 Clef를 뜻한다.

## 1. 목표와 범위

**목표**: 할 일 한 줄만 입력하면, 브라우저 활동이 그 할 일과 무관하게 설정 시간(기본 10분) 이상 이어질 때 "이어서 해볼까요?" 식의 알림을 보낸다.

| 포함 | 제외 |
|---|---|
| 할 일 등록, 탭 이벤트 감지, 규칙 필터 + Jev 판단, 알림 + 버튼 2개, 오탐 예외, 알림 시간·말투 설정 | 모바일, 브라우저 밖 활동 감지, 캘린더, 다중 사용자, 대시보드 웹, **LLM 호출** |

**사용자**: 본인 1명. **로그인 없음.** Worker 호출은 공유 키 하나로만 막는다 (§3.3).

**성공 기준** (기획안 iv): 오탐률, 복귀율, 딴짓 인지 시간, 지속 사용 일수.

## 2. 아키텍처

```
[Chrome 확장 MV3] --HTTPS + 공유 키--> [Cloudflare Worker] --> Clef (Workers AI)
  이벤트 감지, 타이머, 알림 판정                 /judge (무상태)
  상태: chrome.storage.local
```

- **확장**: 이벤트 감지, 규칙 필터, 판단 캐시, 딴짓 타이머, 알림 표시, 버튼 처리, 기록 저장.
- **Worker**: 공유 키 확인, Clef 호출. **상태를 갖지 않는다.**
- **MVP 결정**: 알림 판정을 확장에서 한다. 이벤트마다 타이머를 갱신해야 하고, 계정이 1개라 기기 간 동기화가 필요 없기 때문이다. DB(Supabase) 이전은 제출 이후 (§5).
- **서비스 워커 주의**: MV3 서비스 워커는 언제든 종료된다. **메모리 변수에 상태를 두지 않고 모든 상태를 `chrome.storage.local`에 저장**한다. 이벤트 리스너는 최상위에서 등록한다.

## 3. 확장 (Manifest V3)

**권한**: `tabs`, `alarms`, `notifications`, `storage`, `idle`. host_permissions는 Worker 도메인 하나만.

### 3.1 감지 (이벤트 기반)

| 트리거 | 용도 |
|---|---|
| `tabs.onActivated` | 탭 전환 |
| `tabs.onUpdated` (`changeInfo.url` 또는 `title`) | 같은 탭 안에서 URL·제목 변경 (쇼츠 스와이프, SPA) |
| `windows.onFocusChanged` | 창 전환. 포커스된 창의 활성 탭을 기준으로 한다. 창이 여러 개여도 하나의 타임라인으로 집계 |
| `idle.onStateChanged` | 자리 비움 |
| `alarms` (1분) | **같은 탭에 머무는 동안의 시간 확인과 알림 조건 검사** (이벤트가 없어도 10분이 지났는지 알아야 하므로) |

**이벤트 처리 흐름**
1. 현재 포커스 창의 활성 탭을 읽는다. 정제 URL = `origin + pathname` (쿼리, 해시 제거). 단, 유튜브 `/watch`는 캐시와 활동 구분 키에 영상 ID(`v`)를 남긴다 (서버에는 보내지 않음).
2. **제외 조건**이면 구간을 끝내고 종료: 시크릿 탭, 제외 도메인(코드에 고정: 은행, 메일), 등록된 할 일 없음.
3. **브라우저 밖 포커스**(`WINDOW_ID_NONE`) 또는 `idle != active`가 **2분 이상** 지속되면 딴짓 타이머를 리셋한다 (브라우저 밖에서 일하는 중으로 간주). 초기값, 조정 대상.
4. **판단 (위에서부터 첫 일치)**
   1. 작업 예외 도메인(`exceptions`, 이 할 일 동안) → 관련
   2. **확실한 딴짓 규칙** → 딴짓 (p=1.0, Jev 호출 안 함)
   3. **확실한 업무 화이트리스트** → 관련 (p=0.0, Jev 호출 안 함)
   4. 판단 캐시에 같은 정제 URL이 있으면 재사용
   5. 그 외 → Jev 호출, 결과를 캐시
5. 구간 기록 `{ts, domain, p, dwell}`을 저장하고 타이머를 갱신한다 (§6).

**규칙 목록 (기본값, 코드에 상수로)**
- 확실한 딴짓: `youtube.com/shorts/*`, `tiktok.com`, `instagram.com`, `facebook.com`, `x.com`·`twitter.com`의 피드. 유튜브 롱폼(`/watch`)은 **포함하지 않는다** (강의 영상이 있으므로 Jev가 제목으로 판단).
- 확실한 업무: `localhost`, `github.com`, `developer.mozilla.org`, `stackoverflow.com`, 사내 도메인.

**Jev 호출 최소화**
- 같은 정제 URL은 캐시 재사용 (제목이 바뀌어도 URL이 같으면 재호출 안 함). 한 번 판단한 곳에 오래 머물러도 시간은 계속 누적된다.
- 이벤트 후 **3초 이상 머문 경우에만** 호출 (빠른 탭 넘김 방지). 초기값.
- 캐시는 할 일이 바뀌면 비운다 (관련성은 할 일에 따라 달라지므로).

### 3.2 팝업

- 할 일 입력창 1개 + "완료/교체" 버튼 + 현재 상태 한 줄 (딴짓 누적 N분).
- 설정: **알림 기준 시간(분, 기본 10)**, **말투 프리셋(정중/친구)**.
- 입력 placeholder에 예시 ("Next.js 미들웨어 인증 로직 수정"). 8자 미만이거나 "공부", "작업" 같은 모호어면 예시를 띄우되 등록은 허용.
- 할 일 미등록 시 감지하지 않고, 30분마다 1회만 "지금 할 일이 있나요?" 알림 (버튼 없음, 클릭하면 팝업 열기).

### 3.3 인증 (로그인 없음)

- 로그인 화면, 계정, 토큰이 없다. 팝업은 바로 할 일 입력 화면이다.
- Worker URL은 공개라서 아무나 `/judge`를 호출하면 Jev 사용량이 소모된다. 이를 막기 위해 **공유 키** 하나를 `config.js`의 `APP_SECRET`에 두고 `Authorization: Bearer`로 보낸다. Worker는 같은 값(`APP_SECRET` secret)과 일치할 때만 응답한다.
- 한계: 공유 키는 확장 파일에 들어 있으므로 확장을 열어본 사람은 알 수 있다. 본인 1명이 쓰는 MVP에서의 남용 방지용이며 보안 장치로 보지 않는다.

### 3.4 알림 표시

`chrome.notifications.create` (type basic, 버튼 2개 `[돌아갈게]`, `[이건 일이야]`, `requireInteraction: true`). 문구는 §6 템플릿.

**리스크**: Aside 등 일부 Chromium 파생 브라우저는 `chrome.notifications` 버튼이 동작하지 않을 수 있다. 첫날 Aside에서 먼저 검증하고, 안 되면 content script로 페이지 내 토스트를 대체 수단으로 쓴다.

## 4. Worker API

모든 요청에 `Authorization: Bearer <APP_SECRET>`. 불일치하면 401. 정의되지 않은 경로는 404.

| 엔드포인트 | 역할 | 시기 |
|---|---|---|
| `POST /judge` | `{task, url, title}` → `{p_related, p_work, p_fun, p_distract}` | 이번 주 |
| `/sync` 계열 (기록 업로드, 요약 조회) | Supabase 이전 시 설계 | 제출 이후 |

### 4.1 `/judge`

1. Jev 호출: 할 일 + 제목 + 정제 URL로 3개 질문을 판단.
   - Q1 할 일과 관련 있는가 → `p_related`
   - Q2 학습·업무용 콘텐츠인가 → `p_work`
   - Q3 엔터테인먼트인가 → `p_fun`
2. `p_distract = (1 - p_related) * max(p_fun, 1 - p_work)`. 업무·학습 콘텐츠(강의 영상)는 관련성이 낮아도 점수가 내려가게 한 식. **근거 없는 초기값**이며 실사용 기록으로 수정한다.
3. 4개 값을 그대로 반환. 저장하지 않는다.

**Clef 연동**: Workers AI 바인딩 `env.AI.run('@cf/cloudflare/clef', …)`, 질문 3개를 `type: noul`로 한 요청에 보낸다. 응답 `answers.<id>.noul`이 0~1 확률이다. 호출은 1회라 비용이 3배가 되지 않는다.

## 5. 데이터

### 5.1 이번 주: `chrome.storage.local`

```
task        { title, started_at }                 // 활성 할 일 1개
settings    { sustain_min: 10, reset_min: 2, threshold: 0.8, tone: 'polite' | 'friend' }
timer       { distractSince, lastRelatedSince, cooldownUntil, ignoredStreak,
              current: { url, since, p } }
cache       { [url]: { p, ts } }                  // 할 일 변경 시 초기화
exceptions  [ domain ]                            // 할 일 변경 시 초기화
log         [ { ts, domain, p, dwell_sec } ]      // 최근 7일만. URL·제목은 저장하지 않음
alerts      [ { ts, domain, reaction, returned_within_10m } ]
days        { 'YYYY-MM-DD': { focus, distract } } // 초 단위 하루 집계. 계속 보관 (§6.4)
lastSeen    { ts, p }                             // 직전 활동. 집계 대상이 아니면 p=null. 할 일 변경 시 초기화
```

`log`가 §7 지표와 임계값 재계산의 근거다.

### 5.2 제출 이후: Supabase 이전

단일 사용자라 `user_id`는 두지 않는다. RLS는 켜고 Worker가 service key로만 접근한다.

```sql
tasks(id uuid pk, title text, started_at timestamptz, ended_at timestamptz null)

activity(id bigserial pk, task_id uuid, ts timestamptz,
         domain text, dwell_sec int, p_related real, p_work real, p_fun real, p_distract real)

alerts(id uuid pk, task_id uuid, created_at timestamptz, threshold real,
       message text, domain text, reaction text null,   -- back | is_work | ignored
       reacted_at timestamptz null, returned_within_10m boolean null)

work_exceptions(task_id uuid, domain text, created_at timestamptz, primary key(task_id, domain))

daily_summary(date date pk, per_task jsonb, top_distract jsonb,
              alert_count int, back_count int, false_positive_count int, hourly jsonb)
```

URL과 제목은 DB에 올리지 않는다 (도메인과 확률만).

## 6. 알림 규칙

### 6.1 타이머

상태: `distractSince`(딴짓 구간 시작), `lastRelatedSince`(관련 활동 시작).

- **딴짓 활동**(`p >= threshold`)으로 전환/유지: `distractSince`가 없으면 now로 설정, `lastRelatedSince = null`.
- **관련 활동**(`p < threshold`): `lastRelatedSince`가 없으면 now로 설정. 이 상태가 `reset_min`(기본 2분) 이상 이어지면 `distractSince = null`. **잠깐 일하러 돌아간 것은 리셋하지 않는다.**
- **딴짓 사이트끼리 이동**: 리셋하지 않고 누적. (유튜브 9분 → 커뮤니티로 이동하면 1분 뒤 알림)
- 알림 조건 (이벤트 처리 시와 1분 alarm마다 검사): `now - distractSince >= sustain_min` 이고 쿨다운 아님.

**판정 방식 (결정)**: 연속 시간 누적 방식이다. 점수 평균이나 슬라이딩 윈도우는 **일단 쓰지 않기로 했다** (§12 참고).

### 6.2 알림 규칙 표

| 항목 | 값 |
|---|---|
| 임계값 | 0.8 (`settings.threshold`) |
| 지속 시간 | 기본 10분, **사용자가 팝업에서 조절** (`sustain_min`) |
| 리셋 | 관련 활동 2분 이상 지속, 또는 브라우저 밖/자리 비움 2분 이상 |
| 재알림 | 같은 딴짓 구간에서는 1회. 반응 후 30분 쿨다운 |
| 이건 일이야 | `exceptions`에 도메인 추가 (이 할 일 동안), 알림 `reaction=is_work` (오탐), 타이머 리셋 |
| 돌아갈게 | `reaction=back`, 타이머 리셋. 이후 10분 안에 관련 활동이 있으면 `returned_within_10m=true` |
| 무시 | 알림 닫힘/타임아웃 시 `ignored`, `ignoredStreak++` |
| 연속 무시 3회 | 이후 알림 중단 (기록만). 다음 날 리셋 |

### 6.3 알림 문구 (템플릿, LLM 없음)

질문형. 단정하거나 질책하지 않는다. `{task}`는 등록한 할 일 제목. 알림마다 프리셋 안에서 무작위로 고른다.

| 프리셋 | 예시 |
|---|---|
| 정중 (`polite`) | "지금 하던 '{task}' 이어서 해 볼까요?" / "'{task}' 다시 시작해 볼까요?" |
| 친구 (`friend`) | "님님 근데 아까 '{task}' 해야 한다고 안 함?" / "'{task}' 하다 말았는데 괜찮은 거 맞음?" |

문구는 상수 배열로 `extension/messages.js`에 둔다. 프리셋을 늘리려면 배열만 추가한다.

> 기획안의 "바로 시작할 수 있는 다음 행동 하나"(예: "미들웨어 파일 열기부터")는 LLM이 필요해 MVP에서 뺀다. LLM 복귀는 §12 참고.

### 6.4 스트릭

- **달성 기준**: 하루 관련 활동(`p < threshold`) 25분 이상. "딴짓 안 하기"는 확장을 안 쓴 날이 유리해지므로 쓰지 않는다. 25분은 초기값.
- **집계**: `handle()`이 실행될 때마다 직전 활동에 지난 시간을 더한다. 간격이 2분을 넘으면(절전, 브라우저 종료) 버린다. 브라우저 밖, 자리 비움(60초 이상 입력 없음, 영상 시청 포함), 제외 페이지, 판단 실패, 할 일 미등록 시간은 세지 않는다. `log`는 7일만 보관하고 절전 시간이 섞일 수 있어 쓰지 않는다.
- **계산**: 스트릭 숫자는 저장하지 않고 `days`에서 매번 계산한다. 날짜 경계는 자정. 오늘 미달성은 아직 끊긴 것이 아니다.
- **휴식**: 빠진 날끼리 7일 이상 떨어져 있으면 유지한다. 휴식일은 일수에 세지 않는다.
- 팝업에 한 줄로 표시하고, "기록 보기"로 잔디 화면(`history.html`)을 연다. 알림은 보내지 않는다.
- **잔디 화면**: 최근 26주, 일요일 시작. 색은 집중 시간에 따라 기록 없음 / 25분 미만 / 25분 이상(달성) / 1시간 이상 / 2시간 이상 5단계. 같은 값을 표로도 볼 수 있다. `days`를 읽기만 한다.

## 7. 지표 수집 방법

| 지표 | 산출 |
|---|---|
| 오탐률 | `is_work` 알림 수 / 전체 알림 수 |
| 복귀율 | `returned_within_10m` 참 / `back` 수 |
| 딴짓 인지 시간 | `distractSince` ~ 알림 시각 또는 자발 복귀 시각 |
| 지속 사용 | `log`에 기록이 있는 날 수 |
| 임계값 비교 | `log`에 확률이 있으므로 0.7/0.8/0.9로 재계산해 가상 알림 수 비교 |

## 8. 하루 요약 (제출 이후)

템플릿 기반. 할 일별 집중 분과 딴짓 분, 상위 딴짓 도메인 3개, 알림 수와 복귀율, 딴짓이 많았던 시간대 한 줄. LLM 없이 집계 수치를 문장 틀에 채운다. Supabase 이전 후 cron으로 생성.

## 9. 프라이버시·보안

- 수집: 정제 URL + 탭 제목만 Jev 판단에 사용. 본문, 캡처, 쿠키는 수집하지 않는다.
- **저장**: `log`에는 도메인, 확률, 체류 시간만 남기고 URL·제목은 저장하지 않는다.
- 시크릿 탭, 제외 도메인은 판단 자체를 하지 않는다.
- 모델 API 키 없음 (Workers AI 바인딩 사용). 확장에 있는 건 공유 키뿐이다 (§3.3).
- 전송은 HTTPS 전용 (배포 시). Worker는 CORS 헤더를 주지 않는다 (확장은 host_permissions로 호출).

## 10. 프로젝트 구조

```
focus-coach/
  extension/    manifest.json, background.js, rules.js, messages.js, popup.html/js
  worker/       src/index.js, wrangler.toml
  SPEC.md
```

확장은 번들러 없이 순수 JS. Worker만 `wrangler`. `db/`는 Supabase 이전 시 추가.

## 11. 일정

**중간 제출(이번 주, 월~금) 기준.** 이번 주는 "핵심 루프가 실제로 돈다"까지만 만든다.

| 요일 | 산출물 | 완료 확인 |
|---|---|---|
| 월 | 확장 골격, **탭/창/URL 이벤트 감지**, 1분 alarm, **Aside 알림 버튼 검증**, Jev 호출 형식 확인 | 탭 전환·쇼츠 스와이프 시 이벤트 로그, 알림 버튼 동작, Jev 응답 확인 |
| 화 | Worker `/judge`, 규칙 필터, 판단 캐시, 팝업 할 일 입력 | 공유 키 없이는 401, 규칙에 걸리는 URL은 Jev 호출 안 함, 샘플 URL 10개 확률이 직관과 맞음 |
| 수 | 타이머 규칙(§6.1), 알림 템플릿·말투 프리셋, 알림 시간 설정, 버튼 반응, "이건 일이야" 예외 | 실제 딴짓 후 설정 시간에 알림, 딴짓 사이트 이동에도 타이머 유지, 예외 도메인 재알림 없음 |
| 목 | 본인 실사용 시작, 오탐/누락 기록, 임계값 조정 | 하루치 알림 로그 확보 |
| 금 | 제출 자료 정리: 실사용 결과(알림 수, 오탐 수), 기획안 수정, 시연 | 제출 |

**제출 이후**: Supabase 이전, 하루 요약, 제외 도메인 UI, Jev 일일 호출 상한, 임계값 0.7/0.8/0.9 비교.

## 12. 열린 질문

1. **p_distract 계산식**: §4.1의 식은 근거 없는 초기값. `log`의 확률과 본인 라벨로 검증.
2. ~~Jev 질문 3개 한 번에 가능한가~~ → 가능 (§4.1). 질문 문구의 정확도는 샘플 URL로 검증 필요.
3. **누적 시간 vs 점수 평균**: 커뮤니티에서 슬라이딩 윈도우/고정 10분 평균 점수 방식이 제안됨. "딴짓 연속 누적 + 관련 2분 이상이면 리셋"으로 구현하기로 결정했다 (일단 평균 방식은 미사용). 이후 필요하면 `log`로 평균 방식과 알림 시점을 비교한다.
4. **Aside 호환성**: 알림 버튼 미지원 시 페이지 내 토스트 범위 (content script = `<all_urls>` 권한 필요).
5. **Jev 호출량·비용**: 이벤트 방식이라 호출이 폴링보다 늘 수 있다. 3초 대기와 URL 캐시로 줄이되 실제 호출 수를 `log`로 확인해 비용을 재계산. 기획안의 월 3,000~5,000원은 미검증.
6. **규칙 목록의 범위**: 기본 딴짓/업무 목록의 오분류(예: 업무용 X 계정)는 "이건 일이야"로 해결할지 목록을 편집 가능하게 할지.
7. **LLM 복귀 조건**: 다른 사람에게 서비스하거나, "다음 행동 하나" 문구가 필요해지면 알림 문구 생성에만 LLM을 다시 쓴다.
8. **다음 할 일 상기** (커뮤니티 아이디어): 현재 할 일 이후의 일을 같이 알려주는 기능. MVP 이후 검토.
