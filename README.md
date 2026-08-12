# 인디언 포커 (Indian Poker) · THE GENIUS

tvN 「더 지니어스」의 **인디언 포커** 룰을 웹으로 구현한 풀스택 프로젝트입니다.
**상대의 카드는 보이지만 내 카드는 볼 수 없는** 심리전 카드 게임으로,
AI 대전(3단계 난이도)과 실시간 2인 멀티플레이를 모두 지원합니다.

```
┌─────────────┐    WebSocket    ┌──────────────┐
│  Frontend   │ ◄────────────►  │   Backend    │
│  React+Vite │                 │   FastAPI    │
│  (Vercel)   │      REST       │(Render/Railway)│
└─────────────┘ ◄────────────►  └──────────────┘
```

---

## 목차

1. [게임 규칙](#1-게임-규칙)
2. [주요 기능](#2-주요-기능)
3. [기술 스택](#3-기술-스택)
4. [프로젝트 구조](#4-프로젝트-구조)
5. [로컬 개발 환경 설정](#5-로컬-개발-환경-설정)
6. [배포 가이드](#6-배포-가이드-github--render--vercel)
7. [환경변수 정리](#7-환경변수-정리)
8. [설계 노트](#8-설계-노트)
9. [자주 겪는 문제](#9-자주-겪는-문제-troubleshooting)

---

## 1. 게임 규칙

### 기본

| 항목 | 값 |
|---|---|
| 덱 | 1~10 각 2장씩, 총 **20장** |
| 시작 칩 | 20개 (설정에서 변경 가능) |
| 기본 칩(앤티) | 라운드 시작 시 양쪽 1개씩 자동 지불 |
| 승리 조건 | 상대의 칩을 모두 획득 |

### 카드 공개 규칙 (핵심)

- **상대의 카드 숫자는 보인다.**
- **내 카드 숫자는 보이지 않는다.** (뒷면만 표시)
- 내 카드는 쇼다운으로 공개될 때만 확인할 수 있습니다.

### 진행

1. 라운드 시작 → 양쪽 앤티 지불 → 각자 카드 1장 배분
2. 첫 라운드의 선(先)은 무작위, 이후에는 **직전 라운드 승자**가 선
3. 자기 차례에 선택:
   - **베팅 / 레이즈** — 칩을 추가로 투입
   - **콜** — 상대 베팅을 받아 쇼다운 (낼 금액이 없으면 **체크**)
   - **다이** — 팟을 포기하고 상대에게 넘김
4. 쇼다운 시 숫자가 큰 쪽이 팟을 전부 획득. 같으면 **무승부 → 팟 이월**

### ⚠️ 10 카드 다이 벌칙

> **10** 카드를 들고 다이하면, 팟을 상대에게 넘기는 것에 **더해 10칩을 추가로 지불**합니다.
> 보유 칩이 10개보다 적으면 남은 전부를 지불하고 그 자리에서 게임이 끝납니다.

내 카드를 볼 수 없기 때문에 **모든 다이에는 이 위험이 따라붙습니다.**
이 규칙이 인디언 포커의 심리전을 만드는 핵심 장치입니다.

### 이 구현에서 확정한 세부 룰

명세가 모호할 수 있는 지점들을 다음과 같이 확정했습니다.

| 항목 | 처리 방식 |
|---|---|
| 10 벌칙과 팟 | 팟 소유권 이전 + **추가 10칩 별도 지불** (원작 방식) |
| 베팅 상한 | `min(내 잔여 칩, 상대 잔여 칩)` — 사이드팟 없음 |
| 레이즈 한도 | 라운드당 **4회** (도달 시 콜/다이만 가능) |
| 다이로 끝난 라운드 | 카드를 **뒤집지 않음**. 단 각자 라운드 내내 보고 있던 **상대 카드는 기억**에 남음 |
| 10 벌칙 다이 | 칩 이동으로 정체가 이미 드러나므로 **그 10 카드만 공개** (상대 카드는 계속 비공개) |
| 카드 카운팅 표시 | 설정으로 **공개 / 비공개** 선택. 끄면 남은 카드 분포도, 진행 기록의 카드 숫자도 사라짐 |
| 무승부 | 팟 이월 + 다음 라운드 앤티 추가 누적, 선(先)은 유지 |
| 덱 리셔플 | 남은 카드 2장 미만이면 20장 리셔플 + 카운팅 정보 초기화 |
| 턴 타임아웃(30초) | 낼 금액이 **없으면 자동 체크**, 있으면 **자동 다이** |
| 멀티 연결 끊김 | 60초 유예 후 몰수패 |

---

## 2. 주요 기능

### 싱글 플레이 (Vs AI)

| 난이도 | 동작 |
|---|---|
| **쉬움** | 거의 무작위. 상대 카드가 9 이상일 때만 조금 더 자주 접습니다. |
| **보통** | 남은 덱 기준으로 승률과 팟 오즈를 계산해 손해 보는 판은 접습니다. 10 벌칙 비용도 반영합니다. |
| **지니어스** | 카드 카운팅 + 기대값 최적화 + 폴드 에퀴티 + 상대 성향 학습 |

**지니어스 AI가 실제로 하는 계산**

- **카드 카운팅** — 공개된 카드를 제외한 미확인 카드 분포로 자기 카드의 사후확률을 계산
- **기대값 비교** — 다이 / 콜 / 여러 베팅 사이즈의 기대 칩 증감을 모두 계산해 최댓값 선택
- **폴드 에퀴티** — *상대는 내 카드를 본다*는 점을 이용해, 내 카드 분포 위에서 상대의 폴드 확률을 적분
- **10 벌칙 인식** — 다이의 기대비용에 `P(내 카드 = 10) × 10칩`을 항상 포함
- **상대 성향 학습** — 사람의 "공격적 베팅에 다이하는 비율"을 추적해 블러프 빈도를 조정 (세션 단위, DB 저장 없음)

**성격 랜덤화** — 판마다 성격이 무작위로 하나 뽑혀 공격성·블러프 빈도·리스크 성향·베팅 사이즈·함정 플레이 빈도가 달라집니다. 패턴을 읽고 대응하기 어렵게 만드는 장치입니다.

| 성격 | 특징 |
|---|---|
| 견고형 | 확실할 때만. 블러프 거의 없음 |
| 압박형 | 크게 자주 밀어붙임 |
| 함정형 | 강한 패를 체크로 숨겼다가 레이즈 |
| 계산형 | 교과서적 기대값 플레이 |
| 변덕형 | 스타일이 일정하지 않음 |

성격은 결국 최적 플레이에서 벗어나는 것이라, **지니어스는 성격을 옅게만(45%) 반영**합니다. 예측 불가능성은 얻되 강함은 유지하기 위해서입니다. 쉬움은 100%, 보통은 80%를 반영합니다. 어떤 성격이었는지는 **게임이 끝난 뒤에** 알려줍니다.

**난이도 서열 검증 (봇 대 봇 300전, 좌석은 절반씩 교대)**

| 대결 | 결과 |
|---|---|
| 무작위 vs 쉬움 | 쉬움 **74.0%** |
| 무작위 vs 보통 | 보통 **93.3%** |
| 무작위 vs 지니어스 | 지니어스 **93.7%** |
| 쉬움 vs 보통 | 보통 **86.0%** |
| 쉬움 vs 지니어스 | 지니어스 **90.7%** |
| 보통 vs 지니어스 | 지니어스 **61.3%** |

난이도가 올라갈수록 실제로 강해지는지 수치로 확인했습니다.

> **설계 노트**: 초기 구현의 지니어스 AI는 보통보다 **약했습니다.**
> 폴드 확률과 자기 승률을 독립으로 곱해 계산한 것이 원인이었습니다.
> 상대는 *내 카드를 보고* 폴드를 결정하므로, "상대가 콜했다"는 사실은
> "내 카드가 낮다"는 정보와 얽혀 있습니다. 이를 무시하면 베팅 기대값이
> 과대평가되어 근거 없이 공격적으로 변합니다.
> 지금은 자기 카드 후보마다 폴드 확률과 쇼다운 결과를 함께 계산해 합산하고,
> 켈리 기준 리스크 한도로 베팅 크기를 제한합니다.

### 실시간 멀티플레이

- 6자리 방 코드 기반 매칭 (`방 만들기` / `방 참가하기`)
- 권위 서버 — 턴 순서, 칩, 카드 배분, 베팅 룰을 모두 서버가 판정
- 30초 턴 타이머 (서버 강제)
- 재접속 지원 (60초 유예) 및 몰수패 처리
- 재대결(양쪽 수락 시 리셋)

---

## 3. 기술 스택

**Frontend**
React 18 · TypeScript · Vite 6 · Tailwind CSS 3 · Framer Motion · Lucide Icons · Zustand

**Backend**
Python 3.11 · FastAPI · Uvicorn · WebSockets · Pydantic v2 · pytest

---

## 4. 프로젝트 구조

```
gg/
├─ backend/
│  ├─ main.py              # FastAPI 앱, REST + WebSocket 라우트, CORS
│  ├─ rooms.py             # 세션/방 관리, 턴 타이머, 재접속, 봇 구동
│  ├─ game/
│  │  └─ engine.py         # ★ 순수 게임 로직 (싱글/멀티 공용, I/O 없음)
│  ├─ ai/
│  │  └─ bots.py           # Easy / Normal / Genius 봇
│  ├─ tests/
│  │  └─ test_engine.py    # 룰 유닛 테스트 (10 벌칙, 이월, 올인 클램프 등)
│  ├─ requirements.txt
│  ├─ Dockerfile           # Render / Railway 배포용
│  ├─ Procfile             # Railway / Heroku 계열 배포용
│  └─ .env.example
│
├─ frontend/
│  ├─ src/
│  │  ├─ App.tsx
│  │  ├─ store.ts          # Zustand 스토어 (화면 전환, 소켓 수명주기)
│  │  ├─ types.ts
│  │  ├─ lib/net.ts        # REST 래퍼 + 자동 재연결 WebSocket 클라이언트
│  │  └─ components/       # Lobby, GameArena, ActionBar, ShowdownOverlay …
│  ├─ vercel.json
│  └─ .env.example
│
├─ .gitignore
└─ README.md
```

> **핵심 설계**: `game/engine.py` 는 네트워크를 전혀 모릅니다.
> 싱글은 AI 어댑터가, 멀티는 WebSocket 어댑터가 같은 엔진을 감싸기 때문에
> **두 모드의 룰이 어긋날 수 없습니다.**

---

## 5. 로컬 개발 환경 설정

### 사전 요구사항

- **Node.js 18 이상** (`node --version`)
- **Python 3.10 이상** (`python --version`)

### 백엔드 실행

```bash
cd backend
python -m venv .venv
```

Windows(PowerShell):

```bash
.venv\Scripts\Activate.ps1
```

macOS / Linux:

```bash
source .venv/bin/activate
```

이어서 의존성 설치와 실행:

```bash
pip install -r requirements.txt
```

```bash
uvicorn main:app --reload --port 8000
```

- API 문서: http://localhost:8000/docs
- 헬스체크: http://localhost:8000/healthz

### 프론트엔드 실행

새 터미널에서:

```bash
cd frontend
```

```bash
npm install
```

```bash
cp .env.example .env
```

```bash
npm run dev
```

브라우저에서 http://localhost:5173 접속.

> `.env` 기본값은 `VITE_API_URL=http://localhost:8000`, `VITE_WS_URL=ws://localhost:8000` 이라
> 로컬에서는 그대로 두면 됩니다.

### 테스트

```bash
cd backend
```

```bash
python -m pytest -q
```

멀티플레이는 브라우저 창 두 개(또는 시크릿 창)로 같은 방 코드에 접속해 확인합니다.
같은 브라우저의 일반 탭 두 개는 `playerId` 를 공유하므로 **같은 좌석으로 재접속** 처리됩니다.
반드시 **시크릿 창이나 다른 브라우저**를 사용하세요.

---

## 6. 배포 가이드 (GitHub → Render → Vercel)

프론트엔드와 백엔드가 **서로 다른 플랫폼**에 올라갑니다.

```
GitHub 저장소 1개
   ├─ frontend/  →  Vercel            (정적 빌드)
   └─ backend/   →  Render / Railway  (상시 실행 서버)
```

> **왜 백엔드는 Vercel에 못 올리나?**
> Vercel은 서버리스라 요청이 끝나면 프로세스가 종료됩니다.
> 이 게임은 WebSocket 상시 연결과 메모리 내 방 상태·턴 타이머가 필요하므로
> 상시 구동되는 호스팅이 필요합니다.

### STEP 1 — GitHub에 푸시

```bash
git remote add origin https://github.com/<사용자명>/<저장소명>.git
```

```bash
git branch -M main
```

```bash
git push -u origin main
```

### STEP 2 — 백엔드 배포 (Render)

1. https://render.com 접속 → **New +** → **Web Service**
2. GitHub 저장소 연결
3. 설정값 입력:

   | 항목 | 값 |
   |---|---|
   | Name | `indian-poker-api` (자유) |
   | Root Directory | `backend` |
   | Runtime | `Docker` |
   | Instance Type | `Free` (또는 Starter) |

   > Docker 대신 Native Python으로 하려면 Runtime을 `Python 3`으로 두고
   > Build Command `pip install -r requirements.txt`,
   > Start Command `uvicorn main:app --host 0.0.0.0 --port $PORT` 를 입력하세요.

4. **Create Web Service** → 배포 완료 후 주소 확인
   예) `https://indian-poker-api.onrender.com`
5. 브라우저에서 `https://<주소>/healthz` 를 열어 `{"ok":true, ...}` 가 나오는지 확인

> 환경변수(`ALLOWED_ORIGINS`)는 프론트 주소를 알아야 하므로 **STEP 4에서** 설정합니다.

<details>
<summary>Railway를 쓰는 경우</summary>

1. https://railway.app → **New Project** → **Deploy from GitHub repo**
2. Settings → **Root Directory**를 `backend` 로 지정
3. `Dockerfile` 이 자동 인식됩니다. (또는 `Procfile` 사용)
4. Settings → Networking → **Generate Domain** 으로 공개 주소 발급
5. `PORT` 는 Railway가 자동 주입하므로 직접 설정하지 마세요.

</details>

### STEP 3 — 프론트엔드 배포 (Vercel)

1. https://vercel.com 접속 → **Add New** → **Project**
2. 같은 GitHub 저장소를 선택
3. 설정값 입력:

   | 항목 | 값 |
   |---|---|
   | Framework Preset | `Vite` |
   | Root Directory | `frontend` |
   | Build Command | `npm run build` (기본값) |
   | Output Directory | `dist` (기본값) |

4. **Environment Variables** 에 STEP 2에서 받은 백엔드 주소를 입력:

   | Key | Value |
   |---|---|
   | `VITE_API_URL` | `https://indian-poker-api.onrender.com` |
   | `VITE_WS_URL` | `wss://indian-poker-api.onrender.com` |

   > ⚠️ **`VITE_WS_URL` 은 `wss://`** 입니다. `https` 페이지에서 `ws://` 로 접속하면
   > 브라우저가 Mixed Content로 차단합니다.
   > 두 값 모두 **끝에 슬래시(`/`)를 붙이지 마세요.**

5. **Deploy** → 배포 주소 확인 (예: `https://indian-poker.vercel.app`)

### STEP 4 — 백엔드에 프론트 주소 등록 (CORS)

1. Render 대시보드 → 해당 서비스 → **Environment**
2. 환경변수 추가:

   | Key | Value |
   |---|---|
   | `ALLOWED_ORIGINS` | `https://indian-poker.vercel.app` |

3. **Save Changes** → 자동 재배포

> Vercel 프리뷰 배포(`*.vercel.app`)는 기본 정규식으로 함께 허용됩니다.
> 커스텀 도메인을 쓴다면 `ALLOWED_ORIGINS` 에 쉼표로 구분해 추가하세요.

### STEP 5 — 동작 확인

1. Vercel 주소 접속
2. `싱글 플레이` → `쉬움` 선택 → 게임이 시작되는지 확인
3. 시크릿 창을 하나 더 열고 `실시간 멀티플레이` → 한쪽은 `방 만들기`, 다른 쪽은 코드로 `참가`

---

## 7. 환경변수 정리

### 프론트엔드 (Vercel)

| 변수 | 로컬 | 배포 |
|---|---|---|
| `VITE_API_URL` | `http://localhost:8000` | `https://<backend>.onrender.com` |
| `VITE_WS_URL` | `ws://localhost:8000` | `wss://<backend>.onrender.com` |

> Vite 환경변수는 **빌드 시점에 번들에 박힙니다.** 값을 바꾸면 반드시 **재배포**하세요.

### 백엔드 (Render / Railway)

| 변수 | 기본값 | 설명 |
|---|---|---|
| `ALLOWED_ORIGINS` | `*` | 허용할 프론트 주소. 쉼표로 여러 개 지정 |
| `ALLOWED_ORIGIN_REGEX` | `https://.*\.vercel\.app` | 프리뷰 배포 허용 정규식 |
| `PORT` | `8000` | 호스팅 플랫폼이 자동 주입 (직접 설정 X) |
| `LOG_LEVEL` | `INFO` | 로그 레벨 |
| `AI_THINK_SCALE` | `1` | AI 사고 시간 배율. `0` 이면 즉답 (자동화 테스트용) |
| `ROUND_BREAK_SECONDS` | `3` | 라운드 결과를 보여주는 시간(초) |

> `AI_THINK_SCALE=0 ROUND_BREAK_SECONDS=0` 으로 띄우면 한 판이 순식간에 끝나서
> AI 성능 측정이나 자동화 테스트에 편리합니다. 운영에서는 기본값을 쓰세요.

---

## 8. 설계 노트

### 치팅 방지

서버는 좌석별로 **개인화된 상태**를 직렬화해서 보냅니다.
내 카드 값은 쇼다운 전까지 **네트워크로 전송되지 않으므로**, 개발자 도구를 열어도 볼 수 없습니다.
싱글 플레이도 서버에서 판정하기 때문에 동일하게 안전합니다.
(관련 테스트: `test_view_never_leaks_own_card_during_betting`)

### 카드 카운팅 — 좌석별 관측 기록

인디언 포커는 두 사람이 아는 정보가 **애초에 다릅니다.** 나는 상대 카드를 봤고, 상대는 내 카드를 봤습니다. 그래서 공유 카운터 하나로는 표현할 수 없고, **좌석마다 따로** 기록합니다.

| 라운드 종료 방식 | 내가 알게 되는 것 | 상대가 알게 되는 것 |
|---|---|---|
| 다이 | 상대 카드 | 내 카드 |
| 다이 + 10 벌칙 | 상대 카드 (+ 내가 물었다면 내 10) | 내 카드 (+ 자기가 물었다면 자기 10) |
| 쇼다운 | 양쪽 다 | 양쪽 다 |

**AI가 자기 카드를 훔쳐보지 못하게 하는 장치**

AI가 "상대는 무엇을 봤나"를 계산할 때 상대의 관측 기록을 그대로 쓰면, **거기서 빠진 카드가 곧 자기 카드**라 반칙이 됩니다. 그래서 관측 기록에는 끝난 라운드만 쌓고, 진행 중인 라운드는 자기 카드 후보별로 따로 계산합니다 (`unseen_counts(seat, include_current=False)`).

AI는 사람과 **정확히 같은 양의 정보**를 가집니다. 몰래 더 보지 않습니다.

### 상태 저장

방 상태는 **인메모리 dict**에 보관합니다. 서버가 재시작되면 진행 중이던 방은 사라집니다.
Redis 등으로 확장하려면 `rooms.py` 의 `SessionManager` 만 교체하면 됩니다.

---

## 9. 자주 겪는 문제 (Troubleshooting)

<details>
<summary><b>첫 접속이 너무 느립니다 / "서버에 연결하는 중"에서 멈춥니다</b></summary>

Render 무료 티어는 **15분간 요청이 없으면 슬립**합니다.
다시 깨어나는 데 30초~1분이 걸리며, 그동안 WebSocket이 붙지 않습니다.

프론트엔드는 이를 대비해 자동으로 재시도합니다(최대 12회, 약 1분).
상시 가동이 필요하면 Railway(월 $5 크레딧) 또는 Render Starter(월 $7)를 사용하세요.
</details>

<details>
<summary><b>WebSocket 연결이 즉시 끊깁니다</b></summary>

- `VITE_WS_URL` 이 `wss://` 인지 확인하세요. (`https` 사이트에서 `ws://` 는 차단됩니다)
- 주소 끝에 슬래시(`/`)가 붙어 있지 않은지 확인하세요.
- 환경변수를 바꿨다면 **Vercel에서 재배포**했는지 확인하세요. (Vite는 빌드 타임에 값을 굽습니다)
</details>

<details>
<summary><b>CORS 오류가 납니다</b></summary>

Render의 `ALLOWED_ORIGINS` 에 Vercel 주소가 **프로토콜 포함**으로 정확히 들어갔는지 확인하세요.
`https://my-app.vercel.app` ○ / `my-app.vercel.app` ✗ / 끝에 `/` ✗
</details>

<details>
<summary><b>같은 브라우저에서 두 탭을 열었더니 한 명으로 인식됩니다</b></summary>

재접속 판별에 `localStorage` 의 `playerId` 를 쓰기 때문입니다.
테스트할 때는 **시크릿 창**이나 다른 브라우저를 사용하세요.
</details>

<details>
<summary><b>방을 만들었는데 상대가 참가하면 "존재하지 않는 방"이라고 나옵니다</b></summary>

백엔드가 재시작되면 인메모리 방 목록이 초기화됩니다.
Render 무료 티어가 슬립에서 깨어난 경우 발생할 수 있으니, 방을 다시 만들어 주세요.
</details>

---

## 라이선스

개인 학습 및 팬 프로젝트 용도로 자유롭게 사용하세요.
「더 지니어스」의 게임 룰 및 상표에 대한 권리는 원저작권자(tvN)에 있습니다.
