# PRD — front_back 통합 CRUD · 인증 · 문의 웹 애플리케이션

| 항목 | 내용 |
| :--- | :--- |
| **문서 버전** | v1.0 (현재 구현 코드 기준 역산·정리) |
| **작성일** | 2026-12-29 |
| **기준 코드베이스** | [front_back](file:///e:/react_class/front_back) (JS 25개 파일 · 3,027줄, `backend` 445줄 + `frontend` 2,582줄) |
| **기술 스택** | React 19.3.1 · React Router 8.5.4 · Axios · Express 5.3.0 · MySQL · JWT · bcrypt |
| **현재 상태** | 코드 리뷰 및 Phase 1~3 리팩토링 완료 (`CI=true` 빌드 경고 0 · 스모크 테스트 8/8 PASS) / MySQL 실연동 검증 대기 |
| **참고 문서** | [코드리뷰.pptx](file:///e:/react_class/코드리뷰.pptx) (초기 점검), [코드리뷰_최종.pptx](file:///e:/react_class/코드리뷰_최종.pptx) (Before/After 최종) |

---

## 1. 제품 개요 및 배경

### 1.1 한 줄 정의
상품(`Goods`), 서점(`Bookstore`), 과일(`Fruits`), 라면(`Noodle`) **4개 도메인의 MySQL CRUD**, **JWT 기반 회원가입·로그인(기본형/확장형)**, **개인정보 보호가 적용된 고객 문의(Q&A)** 기능을 하나의 SPA(React)와 REST API(Express)로 통합한 풀스택 웹 애플리케이션입니다.

### 1.2 제품 목적 및 핵심 가치
- **데이터 관리 효율화**: 4종 도메인 테이블을 단일 대시보드 내비게이션과 실시간 건수 배지(`AlterContext`)로 직관적으로 조회·등록·수정·삭제할 수 있습니다.
- **보안 기본기 내재화**: 데이터 변경(`POST`/`PUT`/`DELETE`)과 개인정보 포함 문의 내역(`GET /api/question`)은 JWT 인증을 거쳐야만 접근 가능하도록 보호합니다.
- **사용자 친화적 피드백**: 입력값 검증, 로딩/빈 데이터/에러 상태 UI, 401 인증 유도, 404 폴백 안내를 일관되게 제공합니다.

### 1.3 범위 및 비목표 (Non-Goals — v1.0 기준 제외)
- 실제 소셜 OAuth 2.0(네이버·카카오·구글) 토큰 교환 및 콜백 처리 *(UI 버튼 및 준비 중 안내만 제공)*
- 아이디/비밀번호 찾기(본인확인·이메일 발송·재설정) 백엔드 기능 *(안내 페이지로 연결)*
- 관리자/일반 사용자 간 역할 기반 권한 분리(RBAC) 및 `users`/`users2` 통합
- 파일 업로드, 검색·정렬·필터링, 다국어(i18n), 실시간 알림(WebSocket)

---

## 2. 타깃 사용자 및 권한 정책

| 사용자 유형 | 설명 | 허용 동작 | 제한 동작 |
| :--- | :--- | :--- | :--- |
| **비로그인 방문자** | 인증 토큰이 없거나 만료된 일반 방문자 | • 메인 화면 조회<br>• 4종 카탈로그 목록·건수 배지 조회(`GET`)<br>• 회원가입·로그인<br>• 문의사항 접수(`POST /api/question`) | • 4종 데이터 등록·수정·삭제 (`401`)<br>• 문의 내역 목록 조회 (`401`, 안내 문구 표시) |
| **인증 회원** | 유효한 JWT(만료 1시간)를 보유한 로그인 사용자 | • 비로그인 방문자의 모든 권한<br>• 4종 데이터 등록·수정·삭제<br>• 마스킹된 문의 내역 목록 조회(페이지네이션) | • 타인 원문 개인정보 열람 불가(마스킹 적용)<br>• 토큰 만료 시 자동 로그아웃 및 재로그인 필요 |
| **운영자/개발자** *(향후)* | DB 스키마·환경변수·보안 정책 관리 담당 | • `.env` 설정 및 MySQL 스키마 관리<br>• 추후 RBAC 도입 시 문의 원문 열람/답변 권한 부여 | — |

---

## 3. 정보 구조(IA) 및 사용자 흐름

### 3.1 헤더 GNB 및 실시간 배지
- **상단 타이틀**: `Frontend(React) + Backend(MySQL) Setting, DB CRUD`
- **내비게이션 메뉴(8개)**: `Main` · `Goods [배지]` · `Bookstore [배지]` · `Fruits [배지]` · `Noodle [배지]` · `LOGIN` · `LOGIN2` · `Question`
- **배지 동작**: 앱 최초 마운트 시 `AlterContext`가 `Promise.allSettled`로 4개 도메인 목록을 병렬 조회하고, 각 도메인 페이지 재조회 시 건수를 실시간 동기화합니다(`0`건일 때 배지 숨김).

### 3.2 핵심 사용자 흐름
```mermaid
flowchart LR
  Visitor["방문자"] --> Main["Main (/)"]
  Visitor --> Catalog["4종 목록 조회 (GET)"]
  Visitor --> QPost["문의 접수 (POST /api/question)"]
  Visitor --> Auth["LOGIN / LOGIN2 · 회원가입"]
  Auth -->|"JWT 발급 (1h)"| Token["localStorage 저장"]
  Token --> CUD["4종 등록 · 수정 · 삭제 (Bearer)"]
  Token --> QList["문의 내역 조회 (마스킹 · 5건/페이지)"]
  CUD -->|"401 만료/무인증"| Auth
```

### 3.3 전체 프론트엔드 라우트 명세 (총 21개 `<Route>`)

| 경로 | 컴포넌트 | 인증 UX | 역할 |
| :--- | :--- | :--- | :--- |
| `/` | `Main` | 공개 | 환영 문구, 로그인/로그아웃 CTA, 메인 비주얼 이미지 |
| `/goods` | `Goods` | 목록 공개 / 수정·삭제 시 토큰 필요 | 상품 목록 조회 및 삭제 |
| `/goodscreate` | `GoodsCreate` | 제출 시 토큰 필요 (`401` → `/login`) | 상품 등록 |
| `/goods/:g_code` | `GoodsUpdate` | 제출 시 토큰 필요 (`401` → `/login`) | 상품 수정 |
| `/bookstore` | `Bookstore` | 목록 공개 / 수정·삭제 시 토큰 필요 | 서점 목록 조회 및 삭제 |
| `/bookstorecreate` | `BookstoreCreate` | 제출 시 토큰 필요 (`401` → `/login`) | 서점 등록 |
| `/bookstore/:code` | `BookstoreUpdate` | 제출 시 토큰 필요 (`401` → `/login`) | 서점 수정 |
| `/fruits` | `Fruits` | 목록 공개 / 수정·삭제 시 토큰 필요 | 과일 목록 조회 및 삭제 |
| `/fruitscreate` | `FruitsCreate` | 제출 시 토큰 필요 (`401` → `/login`) | 과일 등록 |
| `/fruits/:num` | `FruitsUpdate` | 제출 시 토큰 필요 (`401` → `/login`) | 과일 수정 |
| `/noodle` | `Noodle` | 목록 공개 / 수정·삭제 시 토큰 필요 | 라면 목록 조회 및 삭제 |
| `/noodlecreate` | `NoodleCreate` | 제출 시 토큰 필요 (`401` → `/login`) | 라면 등록 |
| `/noodle/:num` | `NoodleUpdate` | 제출 시 토큰 필요 (`401` → `/login`) | 라면 수정 |
| `/login` | `Login` | 공개 | 기본 로그인 (`users` 테이블) |
| `/register` | `Join` | 공개 | 기본 회원가입 (`users` 테이블) |
| `/login2` | `Login2` | 공개 | 확장 로그인 (`users2` + 소셜 UI 플레이스홀더) |
| `/register2` | `Join2` | 공개 | 확장 회원가입 (`users2` + 연락처·이메일·RESET) |
| `/id_search` | `PageNotice` | 공개 | 아이디 찾기 준비 중 안내 |
| `/pw_search` | `PageNotice` | 공개 | 비밀번호 찾기 준비 중 안내 |
| `/question` | `Question` + `QuestionList` | 접수 공개 / 내역 조회는 인증 필수 | 문의 접수 및 마스킹 내역 로그 |
| `*` | `PageNotice` | 공개 | 404 폴백 안내 및 메인 복귀 링크 |

---

## 4. 기능 요구사항 상세 (Functional Requirements)

### FR-01. 메인 화면 (`Main.js`) — 구현 완료
- 유효한 JWT가 있으면 `"{username || '회원'}님, 환영합니다."`와 `LOGOUT` 버튼을 표시한다.
- 토큰이 없거나 만료되었으면(`getValidToken()`) 저장된 인증 정보를 자동 삭제하고 `"로그인이 필요합니다."`와 `LOGIN` 링크(`/login`)를 표시한다.
- `LOGOUT` 클릭 시 `token`, `username`을 삭제하고 `/login`으로 이동한다.

### FR-02. 상품 관리 — Goods (`Goods*`) — 구현 완료
- **목록(`/goods`)**: `CODE No.`, `NAME`, `PRICE`(천 단위 콤마), `EDIT`(`EDIT`/`DELETE` 버튼) 표시. 로딩·빈 데이터(`"등록된 상품이 없습니다."`)·에러 UI 제공.
- **등록(`/goodscreate`)**: `g_code`(text, 필수), `g_name`(text, 필수), `g_cost`(number, 필수, `Number` 변환 후 전송).
- **수정(`/goods/:g_code`)**: `g_code`(readOnly), `g_name`(text, 필수), `g_cost`(number, 필수). 단건 조회 후 폼 채움, 버튼명 `SUBMIT`.
- **삭제**: `window.confirm('정말 삭제하시겠습니까?')` 확인 후 `DELETE /goods/:g_code` 호출, 성공 시 목록 및 헤더 배지 갱신.

### FR-03. 서점 관리 — Bookstore (`Bookstore*`) — 구현 완료
- **목록(`/bookstore`)**: `CODE No.`, `NAME`, `AREA 1`, `AREA 2`, `AREA 3`, `BOOK_CNT`(천 단위 콤마), `OWNER_NM`, `TEL`, `EDIT`.
- **등록(`/bookstorecreate`) / 수정(`/bookstore/:code`)**:
  - `code`: 수정 시 readOnly 표시
  - `name`, `owner_nm`: text, 필수
  - `area1`: select, 필수 (`서울`, `경기`, `경남`, `경북`, `강원`, `충북`, `충남`, `제주`)
  - `area2`: select, 필수 (`서초`, `관악`, `팔달`, `서귀포`)
  - `area3`: select, 필수 (`방배`, `청담`, `구기`, `봉천`, `기배`)
  - `book_cnt`: number, 필수 (`Number` 변환 후 전송)
  - `tel_num`: `type="tel"`, 필수, placeholder `02-1234-5678` (하이픈 및 앞자리 `0` 보존)
- **알려진 한계**: `area1`~`area3`는 정적 옵션 목록으로 상호 계층 필터링이 적용되어 있지 않음 *(백로그 반영)*.

### FR-04. 과일 관리 — Fruits (`Fruits*`) — 구현 완료
- **목록(`/fruits`)**: `No.`, `NAME`, `COUNTRY`, `REG_DATE`, `PRICE`(천 단위 콤마), `COLOR`, `EDIT`.
- **등록(`/fruitscreate`) / 수정(`/fruits/:num`)**: `name`(text), `country`(text), `price`(number, `Number` 변환), `color`(text) — 전 항목 필수. 수정 화면 진입 시 `GET /fruits/:num`으로 기존 데이터 로드, 버튼명 `SUBMIT`.

### FR-05. 라면 관리 — Noodle (`Noodle*`) — 구현 완료
- **목록(`/noodle`)**: `No.`, `NAME`, `COMPANY`, `KIND`, `PRICE`(천 단위 콤마), `E_DATE`, `REG_DATE`, `EDIT`.
- **등록(`/noodlecreate`) / 수정(`/noodle/:num`)**:
  - `name`, `company`: text, 필수
  - `kind`: select, 필수 (`M`, `C`)
  - `price`: number, 필수 (`Number` 변환)
  - `e_date`: `type="text"`, `inputMode="numeric"`, `pattern="\d{8}"`, `maxLength={8}`, placeholder `19990915`, 필수 *(기존 DB `YYYYMMDD` 호환 유지)*

### FR-06. 전역 건수 배지 동기화 (`AlterContext.js`) — 구현 완료
- 초기 마운트 시 `GET /goods`, `/fruits`, `/book_store`, `/noodle`을 `Promise.allSettled`로 병렬 호출해 개별 API 실패가 다른 배지에 영향을 주지 않도록 처리한다.
- 언마운트 후 상태 업데이트 방지(`active` 플래그) 및 `Array.isArray` 응답 방어를 적용한다.
- 각 도메인 목록 페이지 조회·삭제 직후 해당 `set*Count`를 호출해 배지 숫자를 갱신한다.

### FR-07. 회원가입 및 로그인 (`Login*`, `Join*`) — 구현 완료 (소셜·찾기는 준비 중)
- **기본형 (`/login`, `/register` ↔ `users`)**: 아이디, 비밀번호(가입 시 4자 이상 + 비밀번호 확인 일치 검증).
- **확장형 (`/login2`, `/register2` ↔ `users2`)**: 기본 항목 + `TEL`(`type="tel"`, 필수) + `E-MAIL`(`type="email"`, 필수). `RESET` 버튼(`type="button"`)으로 입력값 및 에러/성공 메시지 초기화. `confirmPassword`는 클라이언트 검증에만 사용하며 서버로 전송하지 않음.
- **소셜 로그인 UI (`/login2`)**: 네이버·카카오·구글 로그인 이미지 버튼 클릭 시 `"OO 로그인은 현재 준비 중입니다."` 안내 출력 *(실제 OAuth 연동은 백로그)*.
- **아이디/비밀번호 찾기 (`/id_search`, `/pw_search`)**: `PageNotice` 준비 중 안내 및 `/login` 복귀 링크 표시.
- **토큰 관리**: 로그인 성공 시 서버가 `expiresIn: '1h'` JWT 반환 → `saveAuth()`로 `localStorage`에 저장 → Axios 인터셉터가 모든 요청에 `Authorization: Bearer <token>` 자동 첨부.

### FR-08. 문의사항 접수 및 내역 조회 (`Question.js`, `QuestionList.js`) — 구현 완료
- **문의 접수 (`POST /api/question`, 공개)**:
  - `name`(성함, 필수), `phone`(연락처 `tel`, 필수), `email`(이메일 `email`, 선택), `agree`(개인정보 수집·이용 동의 체크박스, 필수), `content`(문의 내용 `textarea`, 필수).
  - 접수 성공 시 입력값·동의 체크박스 초기화 및 `refreshKey` 증가로 하단 목록 자동 갱신.
- **문의 내역 (`GET /api/question`, 인증 필수)**:
  - 시맨틱 구조 보장을 위해 `<QuestionList />`를 `<form>` 외부에 배치.
  - 비로그인/401 시 테이블 대신 `"개인정보 보호를 위해 문의 내역은 로그인 후 확인할 수 있습니다."` 및 `/login` 링크 표시.
  - **개인정보 마스킹**:
    - 이름: 1자 유지, 2자 `김*`, 3자 이상 `홍*동`
    - 연락처: 숫자 10자리 이상 `010-****-5678`, 그 외 `****`
    - 이메일: 앞 최대 2자 노출 `ab***@domain.com`, 빈 값/형식 오류 시 `-`
  - **페이지네이션**: 페이지당 **5건**, `PREV` / 페이지 번호(`aria-current="page"`) / `NEXT`, 경계 버튼 `disabled`, 등록 데이터 0건 시 안내 행(`colSpan=6`), 날짜 파싱 실패 시 `-`.

### FR-09. 공통 예외 · 404 처리 — 구현 완료
- 서버 에러 JSON은 `{ error: string }` 단일 규격으로 응답하며, 프론트엔드 `getErrorMessage()`로 일관 추출해 표시한다.
- CRUD 등록·수정·삭제 요청에서 `401` 응답 시 저장된 만료/위조 토큰을 자동 삭제하고 사용자 알림 후 `/login`으로 이동시킨다.
- 미등록 프론트엔드 경로(`*`)는 `404 - 페이지를 찾을 수 없습니다` 화면을, 미등록 백엔드 API 경로는 `404 { error: '요청한 API 경로를 찾을 수 없습니다.' }`를 반환한다.

---

## 5. REST API 명세서 (`backend/server.js`)

- **기본 URL**: `http://localhost:9070` (`PORT` 환경변수로 변경 가능)
- **CORS**: `CLIENT_ORIGIN` 환경변수 화이트리스트 (기본 `http://localhost:3000`, 쉼표로 다중 지정 가능, `credentials: true`)
- **공통 에러 응답**: `{ "error": "<한국어 메시지>" }`
- **인증 헤더**: 보호 API 호출 시 `Authorization: Bearer <JWT>`
- **유효성 규칙**: `isEmpty(v)` = `v === undefined || v === null || String(v).trim() === ''` *(숫자 `0`은 정상 값으로 허용)*

### 5.1 전체 엔드포인트 목록 (총 26개 · 보호 API 13개)

| Method | Path | 인증 | 요청 파라미터 / 본문 | 성공 응답 | 주요 오류 |
| :--- | :--- | :---: | :--- | :--- | :--- |
| `GET` | `/goods` | 공개 | — | `200` 배열 | `500` |
| `GET` | `/goods/:g_code` | 공개 | `g_code` | `200` 객체 | `404`, `500` |
| `POST` | `/goods` | **Bearer** | `{ g_code, g_name, g_cost }` | `201` `{ success, insertId }` | `400`, `401`, `500` |
| `PUT` | `/goods/:g_code` | **Bearer** | `{ g_name, g_cost }` | `200` `{ success: true }` | `400`, `401`, `404`, `500` |
| `DELETE` | `/goods/:g_code` | **Bearer** | `g_code` | `200` `{ success: true }` | `401`, `404`, `500` |
| `GET` | `/book_store` | 공개 | — | `200` 배열 | `500` |
| `GET` | `/book_store/:code` | 공개 | `code` | `200` 객체 | `404`, `500` |
| `POST` | `/book_store` | **Bearer** | `{ name, area1, area2, area3, book_cnt, owner_nm, tel_num }` | `201` `{ success, insertId }` | `400`, `401`, `500` |
| `PUT` | `/book_store/:code` | **Bearer** | `{ name, area1, area2, area3, book_cnt, owner_nm, tel_num }` | `200` `{ success: true }` | `400`, `401`, `404`, `500` |
| `DELETE` | `/book_store/:code` | **Bearer** | `code` | `200` `{ success: true }` | `401`, `404`, `500` |
| `GET` | `/fruits` | 공개 | — | `200` 배열 | `500` |
| `GET` | `/fruits/:num` | 공개 | `num` | `200` 객체 | `404`, `500` |
| `POST` | `/fruits` | **Bearer** | `{ name, country, price, color }` | `201` `{ success, insertId }` | `400`, `401`, `500` |
| `PUT` | `/fruits/:num` | **Bearer** | `{ name, country, price, color }` | `200` `{ success: true }` | `400`, `401`, `404`, `500` |
| `DELETE` | `/fruits/:num` | **Bearer** | `num` | `200` `{ success: true }` | `401`, `404`, `500` |
| `GET` | `/noodle` | 공개 | — | `200` 배열 | `500` |
| `GET` | `/noodle/:num` | 공개 | `num` | `200` 객체 | `404`, `500` |
| `POST` | `/noodle` | **Bearer** | `{ name, company, kind, price, e_date }` | `201` `{ success, insertId }` | `400`, `401`, `500` |
| `PUT` | `/noodle/:num` | **Bearer** | `{ name, company, kind, price, e_date }` | `200` `{ success: true }` | `400`, `401`, `404`, `500` |
| `DELETE` | `/noodle/:num` | **Bearer** | `num` | `200` `{ success: true }` | `401`, `404`, `500` |
| `POST` | `/register` | 공개 | `{ username, password }` (pw 4자+) | `201` `{ success: true }` | `400`, `409`, `500` |
| `POST` | `/register2` | 공개 | `{ username, password, tel, email }` | `201` `{ success: true }` | `400`, `409`, `500` |
| `POST` | `/login` | 공개 | `{ username, password }` | `200` `{ token }` | `400`, `401`, `500` |
| `POST` | `/login2` | 공개 | `{ username, password }` | `200` `{ token }` | `400`, `401`, `500` |
| `GET` | `/api/question` | **Bearer** | — | `200` 배열 (`id DESC`) | `401`, `500` |
| `POST` | `/api/question` | 공개 | `{ name, phone, email?, content }` | `201` `{ success, message, insertId }` | `400`, `500` |

---

## 6. 데이터 모델 명세 (SQL 기반 추정 스키마 — DB: `green`)

> [!NOTE]
> 저장소에 DDL(`.sql`) 파일이 포함되어 있지 않으므로 아래 스키마는 [server.js](file:///e:/react_class/front_back/backend/server.js)의 SQL 쿼리와 프론트엔드 컴포넌트의 필드 참조로부터 역산한 것입니다. 실제 MySQL 컬럼 타입·제약조건은 배포/테스트 전 확인이 필요합니다.

```mermaid
erDiagram
  GOODS {
    string g_code PK
    string g_name
    number g_cost
  }
  BOOK_STORE {
    int code PK
    string name
    string area1
    string area2
    string area3
    int book_cnt
    string owner_nm
    string tel_num "VARCHAR 권장"
  }
  FRUITS {
    int num PK
    string name
    string country
    datetime reg_date "DB 기본값 추정"
    number price
    string color
  }
  NOODLE {
    int num PK
    string name
    string company
    string kind "M 또는 C"
    number price
    string e_date "YYYYMMDD"
    datetime reg_date "DB 기본값 추정"
  }
  USERS {
    int id PK
    string username UK
    string password "bcrypt hash"
  }
  USERS2 {
    int id PK
    string username UK
    string password "bcrypt hash"
    string tel
    string email
  }
  QUESTION {
    int id PK
    string name
    string phone
    string email "선택 입력"
    text content
    datetime date "DB 기본값 추정"
  }
```

- **테이블 간 외래키(FK) 관계**: 현재 코드 기준 독립적인 7개 테이블 구조(참조 관계 없음).
- **필수 확인 포인트**: `users.username` / `users2.username` `UNIQUE` 인덱스(`ER_DUP_ENTRY` → `409` 처리 의존), `book_store.tel_num`의 `VARCHAR` 타입 여부, `noodle.e_date`의 `CHAR(8)`/`INT` 여부, `reg_date`·`date`의 `DEFAULT CURRENT_TIMESTAMP` 여부.

---

## 7. 비기능 요구사항 (NFR)

| 영역 | 요구사항 및 현재 구현 수준 |
| :--- | :--- |
| **보안** | • 비밀번호 `bcrypt` 해시(salt rounds 10) 저장 및 `compare` 검증<br>• 전 SQL 파라미터 바인딩(`?`) 및 사용자 테이블명 `Set` allowlist<br>• `JWT_SECRET` · DB 접속 정보 `.env` 분리(`.gitignore` 등록), 미설정 시 fail-fast 종료<br>• `requireAuth` 미들웨어(보호 API 13개), CORS 화이트리스트, 문의 내역 마스킹 |
| **성능·신뢰성** | • MySQL 커넥션 풀(`connectionLimit: 10`)로 연결 끊김 복구 및 재사용<br>• 초기 4종 배지 조회 `Promise.allSettled` 병렬 처리<br>• 프론트 프로덕션 번들 크기(gzip): JS `109.7 kB`, CSS `2.35 kB` |
| **UI / 접근성** | • 다크 네온 콘셉트(`black` 배경, `cyan`/`red` 포인트, `Noto Sans KR`) 유지<br>• `label`–`input` `htmlFor`/`id` 일치, `autoComplete` 속성, `aria-current="page"`, 버튼 `type` 명시 |
| **코드 품질** | • `CI=true npm run build` 기준 오류 0 · ESLint 경고 0<br>• API Base URL 단일 관리([client.js](file:///e:/react_class/front_back/frontend/src/api/client.js)), 에러 JSON 규격 `{ error }` 통일 |
| **운영·호환성** | • 개발 환경: Node.js + Express 5.3.0 (`localhost:9070`), React 19.3.1 / CRA (`localhost:3000`)<br>• `.env.example`로 환경별 포트·출처·API URL 설정 분리 |

---

## 8. 기술 스택 · 환경변수 · 프로젝트 구조

### 8.1 주요 의존성 (`package.json` 기준)
- **Backend**: `express@^5.3.0`, `mysql@^2.18.1`, `bcrypt@^6.0.0`, `jsonwebtoken@^9.0.3`, `cors@^2.8.6`, `dotenv@^18.0.10` / dev: `nodemon@^3.1.14`
- **Frontend**: `react@^19.3.1`, `react-dom@^19.3.1`, `react-router@^8.5.4`, `axios@^1.22.0`, `react-scripts@5.0.1`, `web-vitals@^2.1.4` *(서버 전용 `bcrypt`·`jsonwebtoken` 제거 완료)*

### 8.2 환경변수 명세

| 위치 | 키 | 기본값 / 예시 | 설명 |
| :--- | :--- | :--- | :--- |
| `backend/.env` | `PORT` | `9070` | Express 서버 리스닝 포트 |
| `backend/.env` | `CLIENT_ORIGIN` | `http://localhost:3000` | CORS 허용 출처(쉼표로 다중 지정) |
| `backend/.env` | `JWT_SECRET` | *(필수)* | JWT 서명 시크릿(미설정 시 서버 종료) |
| `backend/.env` | `DB_HOST` / `DB_USER` / `DB_PASSWORD` / `DB_NAME` | `localhost` / `root` / `""` / `green` | MySQL 커넥션 풀 접속 정보 |
| `frontend/.env` | `REACT_APP_API_URL` | `http://localhost:9070` | Axios `baseURL` |

### 8.3 주요 디렉터리 구조
```text
front_back/
├── backend/
│   ├── .env.example / .gitignore
│   ├── package.json
│   └── server.js                    # Express API · Pool · requireAuth · 검증 (445줄)
└── frontend/
    ├── .env.example
    ├── package.json
    ├── public/
    │   ├── index.html, manifest.json, favicon.ico, robots.txt
    │   └── images/                  # naver_login.png, kakao_login.png, google_login.png
    └── src/
        ├── index.js, App.js, App.css
        ├── api/client.js            # Axios 인스턴스 · Bearer · 401 정리 · getErrorMessage
        ├── utils/auth.js            # JWT exp 만료 검증 · localStorage 헬퍼
        ├── assets/images/main.png
        └── components/
            ├── AlterContext.js, Main.js
            ├── Goods.js, GoodsCreate.js, GoodsUpdate.js
            ├── Bookstore.js, BookstoreCreate.js, BookstoreUpdate.js
            ├── Fruits.js, FruitsCreate.js, FruitsUpdate.js
            ├── Noodle.js, NoodleCreate.js, NoodleUpdate.js
            ├── Login.js, Login2.js, Join.js, Join2.js
            └── Question.js, QuestionList.js
```

---

## 9. 오픈 이슈 · 리스크 · 정리 대상

1. **인증/회원 이원화 결정 필요**: `users`/`Login`/`Join`과 `users2`/`Login2`/`Join2`가 병존합니다. 단일 회원 모델로 통합할지 학습 비교용으로 유지할지 결정이 필요합니다.
2. **MySQL 스키마 문서 부재**: DDL(`schema.sql`) 및 시드 데이터 스크립트가 없어 신규 환경 재현성이 낮습니다.
3. **브랜드 메타데이터 미갱신**: [index.html](file:///e:/react_class/front_back/frontend/public/index.html)이 `lang="en"`, `<title>React App</title>`, 기본 CRA 설명/manifest로 남아 있습니다.
4. **불필요 잔재 파일**: `frontend/src/components/Login2.zip`(1,395 bytes) 및 빈 파일 `frontend/src/styles/css/common.scss`(0 bytes) 정리 검토.
5. **보안 심화 과제**: `localStorage` JWT는 XSS에 취약할 수 있어 운영 배포 시 `HttpOnly`·`Secure` 쿠키, Rate Limiting, 관리자 역할(RBAC) 검토가 필요합니다.
6. **지역 선택 데이터 정합성**: 서점 `area1`~`area3` 정적 옵션 간 모순 선택(`서울` + `서귀포`)이 가능합니다.

---

## 10. 릴리스 로드맵

| 단계 | 목표 | 주요 작업 |
| :--- | :--- | :--- |
| **v1.0 (현재 · 완료)** | 기능 복구 · 보안 기초 · 품질 정비 | Phase 1~3 리팩토링(24건 조치), 자동 검증 및 `CI=true` 빌드 경고 0 달성 |
| **v1.1 (단기)** | 실환경 재현성 및 마무리 | `schema.sql` 추가, MySQL 실연동 E2E 수동 검증, `index.html`(`lang="ko"`, 타이틀)·`Login2.zip` 정리, `common.scss` 제거 |
| **v1.2 (중기)** | 기능 완성도 향상 | `users`/`users2` 통합 검토, RBAC(관리자 전용 문의 원문 열람/답변), 아이디·비밀번호 찾기, 소셜 OAuth 실연동, `area1~3` 계층 연동, 검색/필터 |
| **v2.0 (장기)** | 운영 아키텍처 고도화 | `HttpOnly` 쿠키 인증, Rate Limiting, `routes/controllers/middleware` 분리, CRA → Vite 전환, Jest/Supertest·Playwright 자동 테스트 |

---

## 11. 검증 및 인수 기준 (Acceptance Criteria)

### 11.1 완료된 자동 검증 (v1.0)
- `node --check backend/server.js`: 구문 오류 0건, 느슨한 비교(`==`/`!=`) 0건
- 백엔드 임시 포트(`19070`) 스모크 테스트 **8/8 PASS**:
  - 무인증/위조 토큰 `GET /api/question`, `DELETE /goods/1`, `POST /goods` → `401`
  - 짧은 비밀번호/잘못된 이메일/빈 본문 `/register`, `/register2`, `/login`, `/api/question` → `400`
  - 미등록 경로 `GET /nonexistent` → `404`
- 정적 감사: `localhost:9070`은 `src/api/client.js` 1곳만 존재, `frontend/package.json`의 `bcrypt`/`jsonwebtoken` 제거 확인
- 프론트엔드 `CI=true npm run build`: **`Compiled successfully.` (오류 0 · 경고 0)**

### 11.2 MySQL 기동 후 수동 인수 체크리스트
- [ ] `backend/.env`의 실제 DB 접속 정보 확인 및 서버 기동 시 `MySQL 연결 풀 준비 완료` 로그 확인
- [ ] 비로그인 상태에서 4종 카탈로그 목록·배지 건수 정상 출력 및 등록·수정·삭제 차단(`401` → 로그인 이동) 확인
- [ ] 회원가입(`users`, `users2`) → 중복 아이디 `409` → 로그인(JWT 발급) → `Main` 환영 문구·로그아웃 확인
- [ ] 4종 CRUD 등록·수정·삭제 정상 동작 및 가격/권수 **`0` 입력 허용** 확인
- [ ] `book_store.tel_num` 하이픈·앞자리 `0` 저장, `fruits/:num` 단건 조회/수정, `noodle.e_date` 8자리 저장 확인
- [ ] 문의 접수(비로그인 가능) → 비로그인 시 내역 안내 문구 → 로그인 시 마스킹 출력 및 5건 페이지네이션 확인
- [ ] `/id_search`, `/pw_search`, `/unknown-path` 안내/404 화면 정상 렌더링 확인
