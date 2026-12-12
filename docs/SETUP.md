# 설치·배포 안내

모든 단계는 무료 플랜 기준입니다. 유료 전환이 필요한 설정은 없습니다. 배포 전 각 서비스의 현재 무료 한도를 확인하세요.

## 1. Notion 통합 (Worker가 읽고 쓰는 권한)

1. https://www.notion.so/profile/integrations 에서 **내부 통합**을 만듭니다. 기능은 *콘텐츠 읽기·업데이트·삽입*만 켭니다(사용자 정보 읽기는 끕니다).
2. Notion의 **AI Work Manager · 오늘** 페이지 → `···` → *연결* → 방금 만든 통합을 추가합니다. 하위 DB 6개가 함께 연결됩니다.
3. 통합 토큰(`ntn_…`)은 다음 4단계에서 Worker 비밀값으로만 저장합니다. 저장소나 채팅에 붙여넣지 않습니다.

DB 식별자(data source ID)는 비밀값이 아니며 `worker/wrangler.toml`에 이미 들어 있습니다.

| DB | data source ID |
|---|---|
| 업무 관리 | `43422e13-d20e-81b6-84cf-000bd69bb06e` |
| 프로젝트 | `43422e13-d20e-817c-943e-000be27f0ba4` |
| 업무일지 | `43422e13-d20e-81b0-94cd-000b0002900a` |
| 업무 지식 | `43422e13-d20e-8123-8ca7-000be5f882c1` |
| 의사결정 | `43422e13-d20e-8179-9139-000b5467263b` |

## 2. Google OAuth 클라이언트

1. Google Cloud Console → *API 및 서비스* → **Google Calendar API** 사용 설정.
2. *OAuth 동의 화면*: 외부 · 테스트 모드, 테스트 사용자에 본인 계정만 추가합니다. 범위는 `openid`, `email`, `profile`, `.../auth/calendar.readonly`.
3. *사용자 인증 정보* → **OAuth 클라이언트 ID**(웹 애플리케이션). *승인된 JavaScript 원본*에 `https://yulgundeveloper.github.io` 추가. 리디렉션 URI는 필요 없습니다.
4. 클라이언트 ID(`…apps.googleusercontent.com`)를 메모합니다. 클라이언트 **보안 비밀은 사용하지 않습니다**.

## 3. 내 Google 계정 sub 확인

Worker는 미리 등록한 계정만 허용합니다(첫 방문자 자동 등록 없음). 4단계 배포 후 앱에 로그인하면 `403 이 계정은 접근이 허용되지 않았습니다`가 뜹니다. 이 응답에는 sub가 나오지 않으므로, 아래처럼 Worker 로그에서 확인하지 말고 Google 토큰 정보를 직접 조회합니다.

- https://developers.google.com/oauthplayground 에서 `openid` 범위로 본인 로그인 → *Exchange* → 응답의 `id_token`을 https://oauth2.googleapis.com/tokeninfo?id_token=… 에 넣으면 `sub` 값이 나옵니다.

## 4. Cloudflare Worker

```bash
cd worker
```

```bash
npx wrangler login
```

```bash
npx wrangler secret put NOTION_TOKEN
```

```bash
npx wrangler secret put GOOGLE_CLIENT_ID
```

```bash
npx wrangler secret put ALLOWED_SUBS
```

`ALLOWED_SUBS`에는 3단계의 sub 값을 넣습니다(여러 개면 쉼표). 그다음 배포합니다.

```bash
npx wrangler deploy
```

출력되는 `https://ai-work-manager-api.<계정>.workers.dev` 주소를 메모합니다. `wrangler.toml`의 `ALLOWED_ORIGINS`는 GitHub Pages 출처(`https://yulgundeveloper.github.io`)로 이미 설정돼 있습니다. GitHub Actions로 배포하려면 저장소 Secrets에 `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`를 넣고 *Deploy API* 워크플로를 수동 실행합니다.

## 5. GitHub Pages

1. 저장소 *Settings → Pages → Source*를 **GitHub Actions**로 바꿉니다(현재는 브랜치 배포).
2. *Settings → Secrets and variables → Actions → Variables*에 추가합니다. 둘 다 공개 값입니다.
   - `VITE_API_BASE` = 4단계 Worker 주소
   - `VITE_GOOGLE_CLIENT_ID` = 2단계 클라이언트 ID
3. `main`에 병합하면 *Deploy web* 워크플로가 검사 후 배포합니다. 주소: `https://yulgundeveloper.github.io/ai-work-manager/`

저장소가 **공개** 상태입니다. 공개 저장소에는 UI 코드와 가상 테스트 데이터만 있고 업무 데이터·비밀값은 없습니다(`npm run check:secrets`). 회사 정책상 소스 공개가 어렵다면 저장소를 비공개로 돌리고 운영 배포를 멈춘 뒤 로컬에서만 사용하세요(GitHub Free의 비공개 저장소는 Pages를 쓸 수 없습니다).

## 6. 실제 주소에서 확인할 것

로그인 → 새로고침 → 다른 계정 거부(403) → 업무 저장 → 완료 → 로그아웃 후 뒤로가기. 문제가 생기면 Cloudflare 대시보드에서 직전 Worker 버전으로 *Rollback*, Pages는 직전 성공 워크플로를 *Re-run* 합니다. Notion 데이터는 배포와 무관하게 보존됩니다.

## ChatGPT 쪽 설정

ChatGPT 프로젝트 지침에 Notion의 **GPT 업무 처리 지침** 페이지 내용을 넣고, ChatGPT에 Notion·Google Calendar 커넥터를 연결합니다. 웹에서 마감일을 바꾼 업무는 ‘캘린더 반영 대기’로 표시됩니다. ChatGPT에서 `일정 동기화`라고 요청하면 반영됩니다.
