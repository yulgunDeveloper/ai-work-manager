# AI Work Manager

오늘의 업무를 Notion을 열지 않고 보고 처리하는 개인용 웹 앱입니다. 녹음 분석은 기존 ChatGPT에서 하고, 업무 원본은 Notion, 일정 원본은 Google Calendar에 둡니다. 기존 구독 외 추가 비용 0원으로 동작하도록 구성했습니다.

```
브라우저 ─▶ Cloudflare Worker 한 주소 (웹 화면 + /api 같은 출처)
   │  로그인: Google 로그인 1회 → HttpOnly 보안 쿠키 세션(30일, 사용 시 연장, 서버 KV에 해시만 저장)
   ▼
Cloudflare Worker  ── 본인 확인 · 입력 검증 · 충돌 검사 · 변경 이력 ──▶ Notion API (DB 6개)
   │  캘린더 읽기 전용 토큰(같은 계정인지 Worker가 확인)
   └──────────────────────────────────────────────────────────────▶ Google Calendar API (조회만)
ChatGPT 프로젝트 ── 녹음 분석 · Notion 기록 · 일정 동기화 (Notion의 "GPT 업무 처리 지침" 페이지)
옛 주소 GitHub Pages ── 새 주소로 이동(#/경로 유지)만 담당
```

화면: 하단 메뉴 **오늘 · 업무 · 기록 · 더보기**. 기록 = 회의록·녹취록·업무일지·지식·결정, 프로젝트는 더보기에 있습니다. 상태는 할 일·진행 중·대기·완료·취소, 우선순위는 높음·보통·낮음이며 중요 표시는 따로 둡니다(예전 Notion 값 INBOX·HOLD·P0~P4는 읽을 때 새 값으로 바꿔 보여 주고 원본은 그대로 둡니다).

## 저장소 구성

| 경로 | 내용 |
|---|---|
| `shared/` | 웹과 Worker가 같이 쓰는 도메인 로직: 한국 날짜, 지연 판단, 홈 집계, 입력 검증, API 타입 |
| `worker/` | Cloudflare Worker API (`/api/me`, `home`, `tasks`, `projects`, `records`, `calendar`) |
| `worker/src/testing/` | 테스트·로컬 개발용 인메모리 Notion과 **가상** 시드 데이터 (배포 번들에 포함되지 않음) |
| `web/` | React + TypeScript + Vite 웹 앱 (해시 라우팅, 모바일 하단 탭 / PC 사이드바·분할 상세, `query.ts` 화면 캐시) |
| `pages/` | 옛 GitHub Pages 주소에서 새 주소로 넘겨 주는 페이지 |
| `perf/` | 화면 전환 시간·호출 수 측정 스크립트와 결과(개선 전·후) |
| `dev/mock-server.ts` | 실제 Worker 코드를 가상 Notion에 붙여 띄우는 로컬 API |
| `e2e/` | Playwright 브라우저 테스트 (데스크톱 + 360px 모바일) |
| `docs/` | 설치·배포 안내, 테스트 결과 보고 |

## 로컬에서 실행 (가상 데이터)

```bash
npm install
```

```bash
npm run dev
```

`http://localhost:5173/` 를 열고 **개발용 로그인**을 누릅니다(Vite가 `/api`를 로컬 API로 넘겨 운영과 같은 출처·쿠키 방식으로 동작). 개발용 로그인과 가상 데이터는 운영 빌드에 들어가지 않습니다(`npm run check:secrets`가 확인).

## 검증

```bash
npm run verify
```

```bash
npm run e2e
```

`verify`는 타입 검사 → 단위·API 테스트 → 빌드 → 비밀값·공개 번들 검사를 순서대로 실행합니다.

## 배포

[docs/SETUP.md](docs/SETUP.md)를 따라 Notion 통합, Google OAuth 클라이언트, Worker 비밀값·세션 KV를 설정합니다. 웹 화면과 API는 `npm run build` 후 `worker`에서 `npx wrangler deploy` 한 번으로 함께 배포됩니다. 성능 측정: `PERF_LABEL=after npx playwright test -c perf`. 테스트 결과와 구현 범위는 [docs/TEST_REPORT.md](docs/TEST_REPORT.md)에 있습니다.
