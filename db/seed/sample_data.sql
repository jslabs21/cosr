-- ★ 샘플 데이터: 개발 DB 전용. 운영 DB에서 실행 금지 ★
-- 요금 중 회의실 1시간 3,000원·1일권 30,000원과 일반석 1개월·1년은 사용자가 확정한 값
-- 그 밖의 공간명·창가석과 개인실 요금·할인과 팝업 기간·계좌·이름·전화번호는 모두 임의 값
-- 빈 DB(0001_init.sql 직후)에 한 번만 실행. 날짜는 실행한 날 기준으로 계산됨
-- password_hash는 자리표시 값이라 로그인 불가. 암호화 방식 확정 후 화면 스레드에서 교체

-- 지점 1은 0001_init.sql에서 이미 만들어짐
UPDATE branches SET name = '[샘플] 1호점', address = '[샘플] 서울시 샘플구 샘플로 1' WHERE branch_id = 1;

INSERT INTO users (user_id, email, password_hash, name, phone, role, status) VALUES
  (1, 'admin@example.com', 'SAMPLE_NO_LOGIN', '샘플관리자', '01000000001', 'ADMIN',    'ACTIVE'),
  (2, 'staff@example.com', 'SAMPLE_NO_LOGIN', '샘플직원',   '01000000002', 'STAFF',    'ACTIVE'),
  (3, 'user1@example.com', 'SAMPLE_NO_LOGIN', '샘플고객1',  '01000000003', 'CUSTOMER', 'ACTIVE'),
  (4, 'user2@example.com', 'SAMPLE_NO_LOGIN', '샘플고객2',  '01000000004', 'CUSTOMER', 'ACTIVE'),
  (5, 'user3@example.com', 'SAMPLE_NO_LOGIN', '샘플고객3',  '01000000005', 'CUSTOMER', 'BLOCKED');

INSERT INTO seat_grades (grade_id, name, sort_no) VALUES (1, '[샘플] 일반석', 1), (2, '[샘플] 창가석', 2), (3, '[샘플] 개인실(2인)', 3);

INSERT INTO spaces (space_id, branch_id, space_type, name, capacity, hourly_price, day_price, grade_id, description, sort_no) VALUES
  (1, 1, 'ROOM', '[샘플] 회의실 A', 4, 3000, 30000, NULL, '모니터, 화이트보드', 1),
  (2, 1, 'ROOM', '[샘플] 회의실 B', 8, 3000, 30000, NULL, '빔프로젝터',         2),
  (3, 1, 'SEAT', '[샘플] 좌석 01',  1, NULL, NULL,  2,    '창가',               11),
  (4, 1, 'SEAT', '[샘플] 좌석 02',  1, NULL, NULL,  1,    NULL,                 12),
  (5, 1, 'SEAT', '[샘플] 좌석 03',  1, NULL, NULL,  1,    NULL,                 13),
  (6, 1, 'SEAT', '[샘플] 개인실 1', 2, NULL, NULL,  3,    '2인 개인 사무실',    21);

INSERT INTO pass_products (product_id, grade_id, name, months, price) VALUES
  (1, 1, '[샘플] 일반석 1개월',      1,  600000),
  (2, 1, '[샘플] 일반석 1년',        12, 6000000),
  (3, 2, '[샘플] 창가석 1개월',      1,  700000),
  (4, 2, '[샘플] 창가석 1년',        12, 7000000),
  (5, 3, '[샘플] 개인실(2인) 1개월', 1,  1000000),
  (6, 3, '[샘플] 개인실(2인) 1년',   12, 10000000);

INSERT INTO promotions (promo_id, name, discount_rate, start_date, end_date) VALUES
  (1, '[샘플] 오픈기념 20% 할인', 20, date('now','+9 hours'), date('now','+9 hours','+30 days'));

INSERT INTO popups (title, content, link_url, start_at, end_at, sort_no) VALUES
  ('[샘플] 오픈기념 20% 할인', '[샘플] 모든 상품 20% 할인', NULL, date('now','+9 hours') || ' 00:00:00', date('now','+9 hours','+31 days') || ' 00:00:00', 1),
  ('[샘플] 광고 팝업',         '[샘플] 광고 내용',          NULL, date('now','+9 hours') || ' 00:00:00', NULL, 2);

UPDATE settings SET setting_value = '샘플은행'      WHERE setting_key = 'BANK_NAME';
UPDATE settings SET setting_value = '000-0000-0000' WHERE setting_key = 'BANK_ACCOUNT';
UPDATE settings SET setting_value = '샘플예금주'    WHERE setting_key = 'BANK_HOLDER';
UPDATE settings SET setting_value = '000-0000-0000' WHERE setting_key = 'CONTACT_TEL';

-- 주문: 상태별 1건씩 + 이용권 1건
INSERT INTO orders (order_id, user_id, order_type, list_amount, discount_amount, promo_id, amount, depositor_name, status, due_at, claimed_at, confirmed_by, confirmed_at) VALUES
  (1, 3, 'BOOKING', 6000, 1200, 1, 4800, '샘플고객1', 'PENDING',     datetime('now','+10 hours'), NULL, NULL, NULL),
  (2, 4, 'BOOKING', 3000, 600, 1, 2400, '샘플고객2', 'CLAIMED',     datetime('now','+10 hours'), datetime('now','+9 hours'), NULL, NULL),
  (3, 3, 'BOOKING', 9000, 1800, 1, 7200, '샘플고객1', 'PAID',        datetime('now','+10 hours'), datetime('now','+9 hours'), 2, datetime('now','+9 hours')),
  (4, 4, 'BOOKING', 3000, 600, 1, 2400, '샘플고객2', 'EXPIRED',     datetime('now','+8 hours'),  NULL, NULL, NULL),
  (5, 3, 'BOOKING', 3000, 600, 1, 2400, '샘플고객1', 'REFUND_WAIT', datetime('now','+8 hours'),  NULL, 2, datetime('now','+8 hours')),
  (6, 4, 'PASS',    700000, 140000, 1, 560000, '샘플고객2', 'PAID',        datetime('now','+10 hours'), datetime('now','+9 hours'), 2, datetime('now','+9 hours')),
  (7, 4, 'BOOKING', 30000, 6000, 1, 24000, '샘플고객2', 'PAID',        datetime('now','+10 hours'), datetime('now','+9 hours'), 2, datetime('now','+9 hours'));

INSERT INTO bookings (booking_id, order_id, user_id, space_id, price_type, start_at, end_at, status, cancelled_at, cancel_reason) VALUES
  (1, 1, 3, 1, 'HOUR', date('now','+9 hours','+2 days') || ' 10:00:00', date('now','+9 hours','+2 days') || ' 12:00:00', 'HOLD',      NULL, NULL),
  (2, 2, 4, 2, 'HOUR', date('now','+9 hours','+2 days') || ' 14:00:00', date('now','+9 hours','+2 days') || ' 15:00:00', 'HOLD',      NULL, NULL),
  (3, 3, 3, 2, 'HOUR', date('now','+9 hours','+3 days') || ' 09:00:00', date('now','+9 hours','+3 days') || ' 12:00:00', 'CONFIRMED', NULL, NULL),
  (4, 4, 4, 1, 'HOUR', date('now','+9 hours','+4 days') || ' 10:00:00', date('now','+9 hours','+4 days') || ' 11:00:00', 'CANCELLED', datetime('now','+9 hours'), 'EXPIRED'),
  (5, 5, 3, 1, 'HOUR', date('now','+9 hours','+5 days') || ' 10:00:00', date('now','+9 hours','+5 days') || ' 11:00:00', 'CANCELLED', datetime('now','+9 hours'), 'CUSTOMER'),
  (6, 7, 4, 1, 'DAY',  date('now','+9 hours','+3 days') || ' 09:00:00', date('now','+9 hours','+4 days') || ' 00:00:00', 'CONFIRMED', NULL, NULL);

-- 시간칸 잠금: 취소되지 않은 예약을 1시간씩 펼침 (Oracle의 CONNECT BY LEVEL 역할)
INSERT INTO slot_locks (space_id, slot_start, booking_id)
WITH RECURSIVE t(space_id, slot_start, end_at, booking_id) AS (
  SELECT space_id, start_at, end_at, booking_id FROM bookings WHERE status <> 'CANCELLED'
  UNION ALL
  SELECT space_id, datetime(slot_start,'+1 hour'), end_at, booking_id FROM t
   WHERE datetime(slot_start,'+1 hour') < end_at
)
SELECT space_id, slot_start, booking_id FROM t;

INSERT INTO passes (pass_id, order_id, user_id, product_id, space_id, start_date, end_date, status) VALUES
  (1, 6, 4, 3, 3, date('now','+9 hours'), date('now','+9 hours','+29 days'), 'ACTIVE');

INSERT INTO pass_locks (space_id, use_date, pass_id)
WITH RECURSIVE t(space_id, use_date, end_date, pass_id) AS (
  SELECT space_id, start_date, end_date, pass_id FROM passes WHERE status <> 'CANCELLED'
  UNION ALL
  SELECT space_id, date(use_date,'+1 day'), end_date, pass_id FROM t WHERE use_date < end_date
)
SELECT space_id, use_date, pass_id FROM t;

-- 공기계 입금 알림: 자동 확정, 추천, 미매칭 1건씩 (토큰과 알림 문구는 가짜)
INSERT INTO orders (order_id, user_id, order_type, list_amount, discount_amount, promo_id, amount, depositor_name, status, due_at, confirm_method, confirmed_at) VALUES
  (8, 3, 'BOOKING', 12000, 2400, 1, 9600, '샘플고객1', 'PAID', datetime('now','+10 hours'), 'AUTO', datetime('now','+9 hours'));
INSERT INTO bookings (booking_id, order_id, user_id, space_id, price_type, start_at, end_at, status) VALUES
  (7, 8, 3, 2, 'HOUR', date('now','+9 hours','+4 days') || ' 13:00:00', date('now','+9 hours','+4 days') || ' 17:00:00', 'CONFIRMED');
INSERT INTO slot_locks (space_id, slot_start, booking_id)
  SELECT 2, date('now','+9 hours','+4 days') || value, 7 FROM json_each('[" 13:00:00"," 14:00:00"," 15:00:00"," 16:00:00"]');

INSERT INTO bank_devices (device_id, name, token_hash, token_tail, created_by) VALUES
  (1, '[샘플] 공기계', 'SAMPLE_FAKE_TOKEN_HASH', '0000', 1);

INSERT INTO bank_deposits (device_id, dedup_key, package_name, raw_text, posted_at, direction, amount, depositor_name, trx_at, match_status, order_id, suggest_order_id, note) VALUES
  (1, 'SAMPLE-1', 'com.example.bank', '[샘플] 입금 9,600원 샘플고객1', datetime('now','+9 hours'), 'IN', 9600, '샘플고객1', datetime('now','+9 hours'), 'AUTO',      8,    NULL, NULL),
  (1, 'SAMPLE-2', 'com.example.bank', '[샘플] 입금 4,800원 홍샘플',   datetime('now','+9 hours'), 'IN', 4800, '홍샘플',    datetime('now','+9 hours'), 'SUGGEST',   NULL, 1,    '금액 일치, 입금자명 다름'),
  (1, 'SAMPLE-3', 'com.example.bank', '[샘플] 입금 7,777원 김샘플',   datetime('now','+9 hours'), 'IN', 7777, '김샘플',    datetime('now','+9 hours'), 'UNMATCHED', NULL, NULL, '맞는 주문 없음');

INSERT INTO refunds (order_id, amount, bank_name, account_enc, holder_name, status) VALUES
  (5, 2400, '샘플은행', NULL, '샘플고객1', 'WAIT');

INSERT INTO space_closures (space_id, start_at, end_at, reason) VALUES
  (2, date('now','+9 hours','+7 days') || ' 00:00:00', date('now','+9 hours','+8 days') || ' 00:00:00', '[샘플] 정기 점검');

INSERT INTO notices (title, content, pin_yn, created_by) VALUES
  ('[샘플] 이용 안내', '[샘플] 출입 방법 안내 내용', 'Y', 1);

INSERT INTO notifications (user_id, noti_type, title, body) VALUES
  (2, 'DEPOSIT_CLAIMED', '[샘플] 입금 확인 요청', '샘플고객2 님이 2,400원 입금을 알렸습니다.'),
  (3, 'CONFIRMED',       '[샘플] 예약 확정',      '회의실 B 예약이 확정되었습니다.');

INSERT INTO audit_logs (user_id, action, target_table, target_id, detail) VALUES
  (2, '입금확인', 'orders', '3', '[샘플] PENDING → PAID');
