# 공유오피스예약관리시스템

회의실(시간제·1일권)과 월 이용권(지정 좌석·2인 개인실)을 예약하고 계좌이체로 결제하는 웹 + Android 앱입니다.

| 폴더 | 내용 |
|---|---|
| `server/` | API (Hono, TypeScript). `routes`는 Spring의 Controller, `lib`는 Service 역할 |
| `web/` | 화면 (Vue 3). 고객·직원·최종관리자가 같은 소스를 쓰고 역할로 메뉴를 나눔 |
| `db/` | DDL, 샘플 데이터 |
| `test/` | API 테스트. 로컬 D1에 실제 DDL을 넣고 실행 |
| `android/` | Capacitor가 만든 Android 프로젝트 |

## PC에서 실행 (Node 22.14.0)

```
npm install
npm run db:local     # 로컬 DB를 새로 만들고 샘플 데이터 입력 (기존 로컬 데이터는 지워짐)
npm run build        # 처음 한 번 필요 (dist 폴더 생성)
npm run dev          # http://localhost:5173
```

로컬 샘플 계정은 `admin@example.com`, `staff@example.com`, `user1@example.com`이고 비밀번호는 `test1234!`입니다. 로컬 DB에만 적용됩니다.

- `npm test`: 테스트
- `npm run build`: 타입 검사 후 화면 빌드
- 5분 작업(자동취소, 알림, 환불 완료 30일 뒤 계좌번호·예금주 삭제, 90일 지난 입금 알림 원문 삭제, 공기계 끊김 확인)을 로컬에서 바로 실행: `npx wrangler dev --test-scheduled` 후 `/cdn-cgi/handler/scheduled` 호출

로그인 아이디는 `users.email`에 저장합니다. 고객 가입은 이메일만 받고, 이메일이 아닌 아이디는 관리자가 만든 계정에만 씁니다.

비밀번호는 4자 이상이면 됩니다(규칙은 `server/lib/validate.ts`의 `password`). 관리자가 리셋하면 비밀번호가 아이디와 같은 값이 됩니다.

**오픈할 때 되돌릴 것**: 첫 로그인 때 비밀번호를 강제로 바꾸게 하는 기능은 개발 중에만 꺼 두었습니다. 소스에서 `[오픈 전 주석]`을 검색해 모두 되돌리세요.

비밀번호는 아이디와 접속 IP별로 15분에 10번, 아이디 전체로 15분에 50번까지 시도할 수 있습니다. 잠기면 최대 15분을 기다리거나, 관리자가 리셋하거나 새 비밀번호를 넣으면 바로 풀립니다. 이미 로그인된 기기는 영향이 없습니다.

급하면 PC에서 아래 명령으로 모든 계정의 시도 횟수를 지웁니다. 계정 정보는 바뀌지 않습니다. 개발 DB는 `cosr-test-db --env test`로 바꿉니다.

```
npx wrangler@4.172.1 d1 execute cosr-prod-db --env production --remote --command "DELETE FROM login_attempts"
```

## 배포 전 준비

개발서버는 `cosr-test`, `--env test`이고 운영서버는 `cosr-prod`, `--env production`입니다.

**Workers 유료 플랜이 필요합니다.** 로그인할 때 비밀번호 계산이 무료 플랜 한도(요청당 CPU 10ms)를 넘어 실패할 수 있습니다. 한도에 맞추려고 계산 강도를 낮추지 마세요.

1. `wrangler.jsonc`의 `database_id`를 실제 값으로 교체하고 DDL 실행 (`db/README.md`)
2. 비밀값 등록 (`--env test` 또는 `--env production`)
   - `npx wrangler secret put ACCOUNT_KEY --env test`: 환불계좌 암호화 키. **바꾸거나 잃어버리면 저장된 환불계좌를 읽을 수 없음**
   - `npx wrangler secret put FCM_SERVICE_ACCOUNT --env test`: Firebase 서비스 계정 키 JSON. 없으면 푸시 없이 알림함에만 저장
3. `npm run admin:sql`로 첫 최종관리자 계정 만들기
4. 최종관리자로 로그인해 운영 설정에서 입금 계좌 저장 (저장 전에는 예약을 받지 않음)
5. `npm run build` 후 `npx wrangler deploy --env test`

## 공기계 입금 알림

은행 알림을 받는 폰(공기계)이 `/dpush`로 알림을 보내면 주문과 맞춰 확정합니다. 운영 설정의 "공기계 입금 알림"은 끔 → 수집만 → 맞추기만 → 자동 확정 순서로 켭니다.

- **은행 추가**: `server/lib/bankparse.ts`의 `BANK_PARSERS`에 은행 공식 앱(package 이름)을 먼저 `null`로 등록해 문구를 모으고, 확인한 뒤 읽기 함수를 추가. 맞추기만·자동 확정에서 읽지 못한 문구는 직원에게 알림(한 시간에 한 번). 등록하지 않은 앱의 알림은 저장하지 않음(`saved: false`)
- **자동 확정 조건**: 금액이 같고, 이름이 공백·기호를 뺀 뒤 완전히 같은 신청이 딱 1건이고, 다른 고객의 취소된 신청과 겹치지 않을 때. 입금이 신청보다 먼저 왔으면 회원 이름도 같아야 하고, 직원이 입금 연결 없이 확정한 같은 금액의 신청이 있으면 확정하지 않음. 나머지는 추천이나 미매칭으로 남아 직원이 처리 (`server/lib/deposits.ts`의 `decide`)

요청 형식(JSON, 16KB까지). 헤더는 `Authorization: Bearer <토큰>`, `X-Device-Id: <폰 고유값>`(8~200자)이고, 시각은 한국시간 `YYYY-MM-DD HH:MM:SS`입니다.

| 주소 | 항목 |
|---|---|
| `POST /dpush/ingest` | `dedup_key`(8~200자), `package_name`, `raw_text`(2,000자까지), `posted_at` |
| `POST /dpush/heartbeat` | 모두 선택: `battery`(0~100), `charging`·`listener`(true/false), `selftest_ok_at`, `queue_cnt`, `bank_noti_cnt`, `app_ver` |

앱은 200을 받은 알림만 대기열에서 지웁니다. 401은 토큰 폐기나 다른 폰이므로 대기열을 두고 전송을 멈추고, 429와 5xx는 잠시 뒤 다시 보냅니다. 다시 보낼 때는 같은 `dedup_key`를 씁니다.

## Android 앱

1. `web/.env.app`의 `VITE_API_BASE`에 서버 주소 입력
2. 푸시를 쓰려면 `google-services.json`을 `android/app/`에 넣고 `VITE_PUSH=Y`로 변경. 파일 없이 `Y`로 만들면 앱이 종료됨
3. `npm run build:app` 후 Android Studio로 `android` 폴더 열기 (내장 JBR 사용)

## 고칠 때 주의

- `npm audit`의 높음 5건은 개발 도구(`@capacitor/cli`) 하위 패키지이고 배포물에는 없음. `npm audit fix --force`는 Capacitor를 낮추므로 실행하지 않음
- 일시는 한국시간 문자열. 서버는 `server/lib/time.ts`, 화면은 `web/src/lib/format.ts`를 쓰고 `toISOString`은 쓰지 않음
- 상태 변경 batch는 문장 순서에 의미가 있음 (`server/lib/db.ts` 위쪽 설명)
- 금액, 할인, 환불 여부는 서버가 계산. 화면의 계산은 미리보기
