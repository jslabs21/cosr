# DB 스크립트 (Cloudflare D1)

| 파일 | 용도 | 개발 DB | 운영 DB |
|---|---|---|---|
| migrations/0001_init.sql | 테이블 22개, 인덱스, 기본 지점 1건, 운영 설정 기본값 | 실행 | 실행 |
| migrations/0002_login_attempts.sql | 비밀번호 시도 횟수 테이블 | 실행 | 실행 |
| migrations/0003_users_updated_at.sql | 회원 수정일자 컬럼 | 실행 | 실행 |
| migrations/0004_day_pass_inquiries.sql | 이용권 요금 단위(하루·월), 문의 테이블, 가입 동의 일시와 약관 버전 | 실행 | 실행 |
| migrations/0005_withdrawn_users.sql | 탈퇴 회원의 이름·이메일·휴대폰·입금자명을 5년 따로 보관하는 테이블 | 실행 | 실행 |
| migrations/0006_contact_tel.sql | 고객 문의 전화번호 설정(빈 값) | 실행 | 실행 |
| migrations/0007_naver_map_id.sql | 네이버 지도 Client ID 설정(빈 값) | 실행 | 실행 |
| seed/sample_data.sql | 샘플 데이터(모두 임의 값) | 1회 실행 | **실행 금지** |
| seed/demo_data.sql | 화면 확인용 데모 데이터(오늘 예약, 취소, 환불 등). sample_data.sql 다음에 실행. 다시 실행하면 데모 데이터만 새로 만듦 | 필요할 때마다 실행 | **실행 금지** |

DDL을 고칠 때 이미 실행한 파일은 수정하지 않고 다음 번호(`0008_*.sql`) 파일을 새로 만듭니다.

## 실행
`migrations apply`는 아직 실행하지 않은 파일만 순서대로 실행합니다. 운영 DB는 `cosr-prod-db --env production`으로 바꿉니다.
```
npx wrangler@4.172.1 d1 migrations apply cosr-test-db --env test --remote
npx wrangler@4.172.1 d1 execute cosr-test-db --env test --remote --file=db/seed/sample_data.sql
```
`--env`를 빼면 로컬용 설정을 읽어 원격 DB를 찾지 못합니다. PC 안의 로컬 DB는 `npm run db:local`로 만듭니다.

## 개발 시 꼭 지킬 쿼리
`batch()`는 여러 SQL을 한 트랜잭션으로 실행하고 하나라도 실패하면 전부 취소합니다. `:now`는 한국시간 문자열입니다.

**예약 신청** (3개를 batch 하나로. 시간이 겹치면 PK 오류가 나고 주문·예약도 저장되지 않음)
```sql
INSERT INTO orders (user_id, order_type, list_amount, discount_amount, promo_id, amount, depositor_name, due_at) VALUES (?, 'BOOKING', ?, ?, ?, ?, ?, ?);
INSERT INTO bookings (order_id, user_id, space_id, price_type, start_at, end_at) VALUES (last_insert_rowid(), ?, ?, ?, ?, ?);
INSERT INTO slot_locks (space_id, slot_start, booking_id)
  SELECT ?, value, last_insert_rowid() FROM json_each(?);  -- ["2027-01-05 10:00:00", ...]
```
1일권(DAY)은 시작 시각부터 23시 칸까지 모두 잠그고 end_at은 다음 날 00:00:00입니다. 그래서 시간제와 1일권도 서로 겹칠 수 없습니다.

월 이용권도 orders → passes → pass_locks(날짜 배열) 순서로 같습니다. 휴무(space_closures), 운영시간, 공간 종류(ROOM/SEAT), 사용 여부는 DB가 막지 않으므로 저장 전에 서버에서 검사합니다.

**적용할 할인 조회** (`:today`는 신청일. 할인액 = 정가 * 할인율 / 100, 원 미만 버림. 금액은 항상 서버가 계산)
```sql
SELECT promo_id, name, discount_rate FROM promotions
 WHERE use_yn='Y' AND start_date <= :today AND (end_date IS NULL OR end_date >= :today)
 ORDER BY promo_id DESC LIMIT 1;
```

**표시할 팝업 조회** (link_url은 저장할 때 `https://` 또는 `/`로 시작하는 주소만 허용)
```sql
SELECT * FROM popups WHERE use_yn='Y' AND start_at <= :now AND (end_at IS NULL OR end_at > :now) ORDER BY sort_no;
```

**월 이용권 요금 조회** (화면이 보낸 금액은 쓰지 않음. 결과가 없으면 좌석과 상품의 등급이 다르므로 신청 거부)
```sql
SELECT p.price, p.months, p.unit FROM pass_products p JOIN spaces s ON s.grade_id = p.grade_id
 WHERE s.space_id = ? AND p.product_id = ? AND s.space_type = 'SEAT' AND s.use_yn = 'Y' AND p.use_yn = 'Y';
```

**입금했어요** (변경 건수가 0이면 이미 만료·처리된 주문)
```sql
UPDATE orders SET status='CLAIMED', claimed_at=:now
 WHERE order_id=? AND user_id=? AND status='PENDING' AND due_at > :now;
```

**기한초과 자동취소** (batch 하나로, 이 순서대로. CLAIMED는 대상이 아님. BANK_PUSH_HOLD_CANCEL=Y이고 공기계가 끊긴 동안은 서버가 실행하지 않음)
```sql
DELETE FROM slot_locks WHERE booking_id IN (SELECT b.booking_id FROM bookings b JOIN orders o ON o.order_id=b.order_id WHERE o.status='PENDING' AND o.due_at<=:now);
DELETE FROM pass_locks WHERE pass_id IN (SELECT p.pass_id FROM passes p JOIN orders o ON o.order_id=p.order_id WHERE o.status='PENDING' AND o.due_at<=:now);
UPDATE bookings SET status='CANCELLED', cancelled_at=:now, cancel_reason='EXPIRED' WHERE order_id IN (SELECT order_id FROM orders WHERE status='PENDING' AND due_at<=:now);
UPDATE passes SET status='CANCELLED', cancelled_at=:now, cancel_reason='EXPIRED' WHERE order_id IN (SELECT order_id FROM orders WHERE status='PENDING' AND due_at<=:now);
UPDATE orders SET status='EXPIRED' WHERE status='PENDING' AND due_at<=:now;
```

**공기계 입금 자동 확정** (BANK_PUSH_MODE가 LIVE일 때만. batch 하나로)
```sql
UPDATE orders SET status='PAID', confirm_method='AUTO', confirmed_at=:now WHERE order_id=? AND status IN ('PENDING','CLAIMED');
UPDATE bookings SET status='CONFIRMED' WHERE order_id=? AND status='HOLD' AND EXISTS (SELECT 1 FROM orders o WHERE o.order_id=bookings.order_id AND o.status='PAID');
UPDATE passes SET status='ACTIVE' WHERE order_id=? AND status='HOLD' AND EXISTS (SELECT 1 FROM orders o WHERE o.order_id=passes.order_id AND o.status='PAID');
UPDATE bank_deposits SET match_status='AUTO', order_id=:order WHERE deposit_id=? AND match_status='NEW' AND EXISTS (SELECT 1 FROM orders o WHERE o.order_id=:order AND o.status='PAID');
```
주문 하나에 입금 하나만 연결됩니다(UNIQUE). 두 번째 입금을 연결하면 batch 전체가 취소됩니다. SHADOW는 주문을 바꾸지 않으므로 AUTO가 아니라 SUGGEST로 저장합니다. 알림 저장은 `ON CONFLICT(dedup_key) DO NOTHING`으로 중복을 무시합니다.

**월 이용권 종료일**: 1월 31일 시작처럼 다음 달에 같은 날이 없으면 JS와 SQLite 모두 3월로 넘어갑니다. 말일로 맞추는 처리가 필요합니다.
