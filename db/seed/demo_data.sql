-- ★ 화면 확인용 데모 데이터: 개발 DB와 로컬 DB 전용. 운영 DB에서 실행 금지 ★
-- sample_data.sql을 먼저 실행한 DB에 실행. 이름·전화번호·금액·입금 문구는 모두 가짜
-- 다시 실행하면 데모 고객의 예약·환불 등을 지우고 실행한 날 기준으로 새로 만든다 ("오늘 예약"이 비면 다시 실행)
-- 데모 고객(demo01~demo36@example.com)과 [데모] 표시가 없는 데이터는 지우지 않는다

-- ── 1. 이전 데모 데이터 지우기 ──────────────────────────
DROP TABLE IF EXISTS demo_plan;
DROP TABLE IF EXISTS demo_raw;
DROP TABLE IF EXISTS demo_seq;
DELETE FROM bank_deposits WHERE dedup_key LIKE 'DEMO-%';
UPDATE bank_deposits SET match_status = 'UNMATCHED', order_id = NULL, suggest_order_id = NULL
 WHERE order_id IN (SELECT order_id FROM orders WHERE user_id IN (SELECT user_id FROM users WHERE email LIKE 'demo__@example.com'))
    OR suggest_order_id IN (SELECT order_id FROM orders WHERE user_id IN (SELECT user_id FROM users WHERE email LIKE 'demo__@example.com'));
DELETE FROM slot_locks WHERE booking_id IN (SELECT booking_id FROM bookings WHERE user_id IN (SELECT user_id FROM users WHERE email LIKE 'demo__@example.com'));
DELETE FROM pass_locks WHERE pass_id IN (SELECT pass_id FROM passes WHERE user_id IN (SELECT user_id FROM users WHERE email LIKE 'demo__@example.com'));
DELETE FROM refunds WHERE order_id IN (SELECT order_id FROM orders WHERE user_id IN (SELECT user_id FROM users WHERE email LIKE 'demo__@example.com'));
DELETE FROM bookings WHERE user_id IN (SELECT user_id FROM users WHERE email LIKE 'demo__@example.com');
DELETE FROM passes WHERE user_id IN (SELECT user_id FROM users WHERE email LIKE 'demo__@example.com');
DELETE FROM orders WHERE user_id IN (SELECT user_id FROM users WHERE email LIKE 'demo__@example.com');
DELETE FROM notifications WHERE title LIKE '[데모]%' OR user_id IN (SELECT user_id FROM users WHERE email LIKE 'demo__@example.com');
DELETE FROM audit_logs WHERE detail LIKE '[데모]%';
DELETE FROM notices WHERE title LIKE '[데모]%';
DELETE FROM popups WHERE title LIKE '[데모]%';
DELETE FROM space_closures WHERE reason LIKE '[데모]%';

-- ── 2. 고객 36명, 공간 17개 (이미 있으면 그대로 둠) ─────────
INSERT INTO users (email, password_hash, name, phone, role, status, created_at)
WITH RECURSIVE t(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM t WHERE i < 36)
SELECT printf('demo%02d@example.com', i), 'NO_LOGIN',
       substr('김이박최정강조윤장', (i - 1) % 9 + 1, 1) || substr('민준서연도윤지우하은시우수아예준지호', ((i - 1) % 9) * 2 + 1, 2) || CASE WHEN i > 9 THEN char(65 + (i - 1) / 9) ELSE '' END,
       printf('0100001%04d', i), 'CUSTOMER', CASE WHEN i IN (12, 24) THEN 'BLOCKED' WHEN i = 36 THEN 'LEFT' ELSE 'ACTIVE' END,
       datetime('now', '+9 hours', '-' || (70 - i) || ' days')
  FROM t WHERE 1
ON CONFLICT(email) DO NOTHING;

INSERT INTO spaces (branch_id, space_type, name, capacity, hourly_price, day_price, description, sort_no)
SELECT 1, 'ROOM', v.name, v.cap, 3000, 30000, v.memo, v.sort
  FROM (SELECT '[데모] 회의실 1' AS name, 4 AS cap, 'TV, 화이트보드' AS memo, 101 AS sort UNION ALL SELECT '[데모] 회의실 2', 6, '빔프로젝터', 102 UNION ALL SELECT '[데모] 회의실 3', 10, '대형 모니터, 화상회의', 103) v
 WHERE NOT EXISTS (SELECT 1 FROM spaces s WHERE s.name = v.name);

-- 좌석 1~8 일반석, 9~12 창가석, 13~14 개인실 (sample_data.sql의 등급 순서)
INSERT INTO spaces (branch_id, space_type, name, capacity, grade_id, sort_no)
WITH RECURSIVE t(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM t WHERE i < 14)
SELECT 1, 'SEAT', '[데모] ' || CASE WHEN i > 12 THEN '개인실 ' || (i - 12) ELSE printf('좌석 %02d', i) END, CASE WHEN i > 12 THEN 2 ELSE 1 END,
       (SELECT grade_id FROM (SELECT grade_id, row_number() OVER (ORDER BY grade_id) AS rn FROM seat_grades) WHERE rn = CASE WHEN i > 12 THEN 3 WHEN i > 8 THEN 2 ELSE 1 END), 110 + i
  FROM t WHERE NOT EXISTS (SELECT 1 FROM spaces s WHERE s.name = '[데모] ' || CASE WHEN i > 12 THEN '개인실 ' || (i - 12) ELSE printf('좌석 %02d', i) END);

-- ── 3. 주문 계획표 (작업용. 마지막에 삭제) ──────────────────
-- d 시작일, c 신청일, x 취소일: 오늘 기준 며칠 뒤(음수는 며칠 전) / sp 공간 번호 / h 시작 시각 / len 시간
CREATE TABLE demo_plan (
  n INTEGER PRIMARY KEY, kind TEXT, sp INTEGER, d INTEGER, h INTEGER, len INTEGER, st TEXT, reason TEXT, c INTEGER, x INTEGER,
  order_id INTEGER, res_id INTEGER, user_id INTEGER, space_id INTEGER, product_id INTEGER, start_at TEXT, end_at TEXT,
  list_amount INTEGER, promo_id INTEGER, discount INTEGER DEFAULT 0, created_at TEXT, cancelled_at TEXT
);
-- D1은 UNION ALL을 5개까지만 허용해 나누어 넣고, 신청일 순서로 번호를 매긴다
CREATE TABLE demo_seq (i INTEGER PRIMARY KEY);
INSERT INTO demo_seq WITH RECURSIVE t(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM t WHERE i < 25) SELECT i FROM t;
CREATE TABLE demo_raw (kind TEXT, sp INTEGER, d INTEGER, h INTEGER, len INTEGER, st TEXT, reason TEXT, c INTEGER, x INTEGER);
-- 확정 예약: 10일 전부터 14일 뒤까지 매일 3건 (며칠 지나도 "오늘 예약"이 나오도록)
INSERT INTO demo_raw SELECT 'B', 1, d, 10, 2, 'PAID', NULL, min(d, 0) - 3, NULL FROM (SELECT i - 11 AS d FROM demo_seq);
INSERT INTO demo_raw SELECT 'B', 2, d, 13, 1, 'PAID', NULL, min(d, 0) - 2, NULL FROM (SELECT i - 11 AS d FROM demo_seq);
INSERT INTO demo_raw SELECT 'B', 3, d, 15, 3, 'PAID', NULL, min(d, 0) - 4, NULL FROM (SELECT i - 11 AS d FROM demo_seq);
-- 오늘 추가 예약 6건 (1건은 입금 확인 요청)
INSERT INTO demo_raw SELECT 'B', column1, 0, column2, column3, column4, NULL, -1, NULL FROM (VALUES (1, 14, 2, 'PAID'), (1, 19, 2, 'PAID'), (2, 9, 2, 'PAID'), (2, 16, 2, 'PAID'), (3, 9, 3, 'PAID'), (3, 20, 1, 'CLAIMED'));
-- 입금 대기 4건, 입금 확인 요청 4건
INSERT INTO demo_raw SELECT 'B', 1, 8 + i, 20, 1, 'PENDING', NULL, 0, NULL FROM demo_seq WHERE i <= 4;
INSERT INTO demo_raw SELECT 'B', 2, 2 + i, 20, 2, 'CLAIMED', NULL, 0, NULL FROM demo_seq WHERE i <= 4;
-- 환불 완료 20건, 환불 대기 6건, 관리자 취소 환불 2건
INSERT INTO demo_raw SELECT 'B', i % 3 + 1, 5 - i, 11 + i % 8, i % 3 + 1, 'REFUNDED', 'CUSTOMER', -i - 3, -i - 1 FROM demo_seq WHERE i <= 20;
INSERT INTO demo_raw SELECT 'B', i % 3 + 1, 3 + i, 12 + i, 2, 'REFUND_WAIT', 'CUSTOMER', -4, -1 FROM demo_seq WHERE i <= 6;
INSERT INTO demo_raw SELECT 'B', i, 1, 18, 2, 'REFUND_WAIT', 'ADMIN', -5, -1 FROM demo_seq WHERE i <= 2;
-- 기한초과 자동취소 6건, 입금 전 고객 취소 5건
INSERT INTO demo_raw SELECT 'B', i % 3 + 1, 6 - i, 17, 1, 'EXPIRED', 'EXPIRED', -i - 1, NULL FROM demo_seq WHERE i <= 6;
INSERT INTO demo_raw SELECT 'B', i % 3 + 1, 7 - i, 19, 2, 'CANCELLED', 'CUSTOMER', -i - 2, -i - 1 FROM demo_seq WHERE i <= 5;
-- 월 이용권: 이용 중 11건(곧 만료 포함), 만료 6건, 시작 전 1건, 입금 대기·확인 요청 2건, 취소 5건
INSERT INTO demo_raw SELECT 'P', i, CASE WHEN i <= 4 THEN -28 + i ELSE -2 * i + 2 END, NULL, NULL, 'PAID', NULL, CASE WHEN i <= 4 THEN -30 + i ELSE -2 * i END, NULL FROM demo_seq WHERE i <= 11;
INSERT INTO demo_raw SELECT 'P', i, -64 + i, NULL, NULL, 'PAID', NULL, -66 + i, NULL FROM demo_seq WHERE i <= 6;
INSERT INTO demo_raw SELECT 'P', column1, column2, NULL, NULL, column3, column4, column5, column6 FROM (VALUES
  (14, 5, 'PAID', NULL, -2, NULL), (12, 9, 'PENDING', NULL, 0, NULL), (13, 3, 'CLAIMED', NULL, 0, NULL),
  (12, 4, 'REFUND_WAIT', 'ADMIN', -6, -1), (13, -10, 'REFUNDED', 'ADMIN', -14, -11), (14, -20, 'REFUNDED', 'ADMIN', -25, -21), (12, 2, 'EXPIRED', 'EXPIRED', -3, NULL), (13, 1, 'EXPIRED', 'EXPIRED', -5, NULL));
INSERT INTO demo_plan (kind, sp, d, h, len, st, reason, c, x) SELECT * FROM demo_raw ORDER BY c, kind, sp, d;

UPDATE demo_plan SET
  order_id = (SELECT COALESCE(max(order_id), 0) FROM orders) + n,
  user_id  = (SELECT user_id FROM users WHERE email = printf('demo%02d@example.com', CASE WHEN n % 9 = 0 THEN 1 ELSE n * 7 % 35 + 1 END)), -- demo01은 신청이 많은 고객
  space_id = (SELECT space_id FROM spaces WHERE name = '[데모] ' || CASE WHEN kind = 'B' THEN '회의실 ' || sp WHEN sp > 12 THEN '개인실 ' || (sp - 12) ELSE printf('좌석 %02d', sp) END ORDER BY space_id LIMIT 1),
  start_at = date('now', '+9 hours', d || ' days') || CASE WHEN kind = 'B' THEN printf(' %02d:00:00', h) ELSE '' END,
  created_at = datetime('now', '+9 hours', c || ' days', '-' || (400 - n) || ' minutes');
UPDATE demo_plan SET
  res_id = CASE WHEN kind = 'B' THEN (SELECT COALESCE(max(booking_id), 0) FROM bookings) ELSE (SELECT COALESCE(max(pass_id), 0) FROM passes) END + n,
  product_id = CASE WHEN kind = 'P' THEN (SELECT product_id FROM pass_products p WHERE p.unit = 'MONTH' AND p.months = 1 AND p.use_yn = 'Y' AND p.grade_id = (SELECT grade_id FROM spaces s WHERE s.space_id = demo_plan.space_id)) END,
  -- 다음 달에 같은 날이 없으면 말일까지
  end_at = CASE WHEN kind = 'B' THEN datetime(start_at, len || ' hours')
    WHEN strftime('%d', start_at, '+1 month') <> strftime('%d', start_at) THEN date(start_at, '+1 month', 'start of month', '-1 day') ELSE date(start_at, '+1 month', '-1 day') END,
  promo_id = (SELECT promo_id FROM promotions WHERE use_yn = 'Y' AND start_date <= substr(created_at, 1, 10) AND (end_date IS NULL OR end_date >= substr(created_at, 1, 10)) ORDER BY promo_id DESC LIMIT 1),
  cancelled_at = CASE WHEN reason = 'EXPIRED' THEN datetime(created_at, '+1 hour') ELSE datetime('now', '+9 hours', x || ' days', '-' || (100 + n % 60) || ' minutes') END;
UPDATE demo_plan SET list_amount = CASE WHEN kind = 'B' THEN (SELECT hourly_price FROM spaces s WHERE s.space_id = demo_plan.space_id) * len ELSE (SELECT price FROM pass_products p WHERE p.product_id = demo_plan.product_id) END;
UPDATE demo_plan SET discount = list_amount * (SELECT discount_rate FROM promotions m WHERE m.promo_id = demo_plan.promo_id) / 100 WHERE promo_id IS NOT NULL;

-- ── 4. 주문·예약·이용권·환불 ───────────────────────────────
-- 입금 대기는 자동취소로 바로 사라지지 않도록 기한을 7일 뒤로 둔다
INSERT INTO orders (order_id, user_id, order_type, list_amount, discount_amount, promo_id, amount, depositor_name, status, due_at, claimed_at, confirmed_by, confirmed_at, created_at)
SELECT n.order_id, n.user_id, CASE kind WHEN 'B' THEN 'BOOKING' ELSE 'PASS' END, list_amount, discount, promo_id, list_amount - discount, u.name, st,
       CASE WHEN st = 'PENDING' THEN datetime('now', '+9 hours', '+7 days') ELSE datetime(n.created_at, '+1 hour') END,
       CASE WHEN st IN ('CLAIMED', 'PAID', 'REFUNDED', 'REFUND_WAIT') THEN datetime(n.created_at, '+10 minutes') END,
       CASE WHEN st IN ('PAID', 'REFUNDED', 'REFUND_WAIT') THEN (SELECT user_id FROM users WHERE role IN ('STAFF', 'ADMIN') ORDER BY email = 'staff@example.com' DESC, user_id LIMIT 1) END,
       CASE WHEN st IN ('PAID', 'REFUNDED', 'REFUND_WAIT') THEN datetime(n.created_at, '+25 minutes') END, n.created_at
  FROM demo_plan n JOIN users u ON u.user_id = n.user_id ORDER BY n.n;

INSERT INTO bookings (booking_id, order_id, user_id, space_id, price_type, start_at, end_at, status, cancelled_at, cancel_reason, created_at)
SELECT res_id, order_id, user_id, space_id, 'HOUR', start_at, end_at, CASE WHEN reason IS NOT NULL THEN 'CANCELLED' WHEN st = 'PAID' THEN 'CONFIRMED' ELSE 'HOLD' END, cancelled_at, reason, created_at
  FROM demo_plan WHERE kind = 'B' ORDER BY n;

INSERT INTO passes (pass_id, order_id, user_id, product_id, space_id, start_date, end_date, status, cancelled_at, cancel_reason, created_at)
SELECT res_id, order_id, user_id, product_id, space_id, start_at, end_at, CASE WHEN reason IS NOT NULL THEN 'CANCELLED' WHEN st = 'PAID' THEN 'ACTIVE' ELSE 'HOLD' END, cancelled_at, reason, created_at
  FROM demo_plan WHERE kind = 'P' ORDER BY n;

INSERT INTO slot_locks (space_id, slot_start, booking_id)
WITH RECURSIVE t(space_id, slot_start, end_at, id) AS (
  SELECT space_id, start_at, end_at, res_id FROM demo_plan WHERE kind = 'B' AND reason IS NULL
  UNION ALL SELECT space_id, datetime(slot_start, '+1 hour'), end_at, id FROM t WHERE datetime(slot_start, '+1 hour') < end_at)
SELECT space_id, slot_start, id FROM t;

INSERT INTO pass_locks (space_id, use_date, pass_id)
WITH RECURSIVE t(space_id, use_date, end_at, id) AS (
  SELECT space_id, start_at, end_at, res_id FROM demo_plan WHERE kind = 'P' AND reason IS NULL
  UNION ALL SELECT space_id, date(use_date, '+1 day'), end_at, id FROM t WHERE use_date < end_at)
SELECT space_id, use_date, id FROM t;

-- 계좌번호는 서버의 암호화 키가 있어야 저장할 수 있어 비워 둔다. 환불 대기 건은 화면에서 계좌를 입력해 볼 수 있다
INSERT INTO refunds (order_id, amount, bank_name, holder_name, status, processed_by, processed_at, created_at)
SELECT o.order_id, o.amount, CASE WHEN n.st = 'REFUNDED' THEN '샘플은행' END, CASE WHEN n.st = 'REFUNDED' THEN o.depositor_name END,
       CASE WHEN n.st = 'REFUNDED' THEN 'DONE' ELSE 'WAIT' END, CASE WHEN n.st = 'REFUNDED' THEN o.confirmed_by END,
       CASE WHEN n.st = 'REFUNDED' THEN datetime(n.cancelled_at, '+90 minutes') END, n.cancelled_at
  FROM demo_plan n JOIN orders o ON o.order_id = n.order_id WHERE n.st IN ('REFUNDED', 'REFUND_WAIT') ORDER BY n.cancelled_at;

-- ── 5. 입금내역 27건 (공기계는 폐기 상태의 가짜 기기) ─────────
INSERT INTO bank_devices (name, token_hash, token_tail, status, created_by, revoked_at)
SELECT '[데모] 예전 공기계', 'DEMO_FAKE_TOKEN_HASH', '9999', 'REVOKED', (SELECT min(user_id) FROM users WHERE role = 'ADMIN'), datetime('now', '+9 hours')
 WHERE NOT EXISTS (SELECT 1 FROM bank_devices WHERE token_hash = 'DEMO_FAKE_TOKEN_HASH');

INSERT INTO bank_deposits (device_id, dedup_key, package_name, raw_text, posted_at, direction, amount, depositor_name, trx_at, match_status, order_id, suggest_order_id, note, handled_by, handled_at, created_at)
SELECT (SELECT device_id FROM bank_devices WHERE token_hash = 'DEMO_FAKE_TOKEN_HASH'), 'DEMO-' || k, 'com.example.bank',
       '[데모] ' || CASE dir WHEN 'IN' THEN '입금 ' || amt || '원 ' || who WHEN 'OUT' THEN '출금 ' || amt || '원 ' || who ELSE '아직 읽지 못한 알림' END, at, dir, amt, who, at, ms, oid, sid, note, by_id, CASE WHEN by_id IS NOT NULL THEN datetime(at, '+10 minutes') END, at
  FROM (
    SELECT 'L' || o.order_id AS k, 'IN' AS dir, o.amount AS amt, o.depositor_name AS who, o.claimed_at AS at, 'MANUAL' AS ms, o.order_id AS oid, NULL AS sid, NULL AS note, o.confirmed_by AS by_id
      FROM (SELECT * FROM orders WHERE status = 'PAID' AND order_id IN (SELECT order_id FROM demo_plan) ORDER BY order_id DESC LIMIT 14) o
    UNION ALL
    SELECT 'S' || o.order_id, 'IN', o.amount, '샘플회사', datetime(o.created_at, '+5 minutes'), 'SUGGEST', NULL, o.order_id, '금액 일치, 입금자명 다름', NULL
      FROM (SELECT * FROM orders WHERE status = 'CLAIMED' AND order_id IN (SELECT order_id FROM demo_plan) ORDER BY order_id DESC LIMIT 3) o
    UNION ALL
    SELECT 'U' || column1, column2, column3, column4, datetime('now', '+9 hours', '-' || column1 || ' hours'), column5, NULL, NULL, column6,
           CASE WHEN column5 = 'IGNORED' THEN (SELECT min(user_id) FROM users WHERE role = 'ADMIN') END
      FROM (VALUES (2, 'IN', 5500, '박샘플', 'UNMATCHED', '맞는 주문 없음'), (5, 'IN', 11000, '최샘플', 'UNMATCHED', '맞는 주문 없음'), (9, 'IN', 2300, '정샘플', 'UNMATCHED', '맞는 주문 없음'),
                   (20, 'IN', 50000, '이자', 'IGNORED', '예약과 상관없는 입금'), (26, 'OUT', 33000, '전기요금', 'IGNORED', '출금'), (30, 'OUT', 12000, '환불송금', 'IGNORED', '출금'), (40, 'IN', 1000, '테스트', 'IGNORED', '시험 입금'),
                   (3, 'UNKNOWN', NULL, NULL, 'NEW', NULL), (7, 'UNKNOWN', NULL, NULL, 'NEW', NULL), (12, 'UNKNOWN', NULL, NULL, 'NEW', NULL))
  ) ORDER BY at;

-- ── 6. 공지 22건, 팝업·할인·휴무, 알림, 작업 이력 ──────────────
INSERT INTO notices (title, content, pin_yn, use_yn, created_by, created_at)
WITH RECURSIVE t(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM t WHERE i < 22)
SELECT '[데모] ' || CASE i % 5 WHEN 0 THEN '회의실 이용 안내' WHEN 1 THEN '정기 청소 안내' WHEN 2 THEN '와이파이 점검 안내' WHEN 3 THEN '주차 이용 안내' ELSE '프린터 사용 안내' END || ' ' || i,
       '화면 확인용 공지입니다. 실제 안내가 아닙니다.', 'N', CASE WHEN i % 10 = 0 THEN 'N' ELSE 'Y' END, (SELECT min(user_id) FROM users WHERE role = 'ADMIN'), datetime('now', '+9 hours', '-' || ((23 - i) * 2) || ' days')
  FROM t;

-- 고객 첫 화면에 더 뜨지 않도록 지난 팝업과 지난 할인만 넣는다
INSERT INTO popups (title, content, start_at, end_at, sort_no, use_yn) VALUES
  ('[데모] 지난 이벤트 팝업', '기간이 끝난 팝업', date('now', '+9 hours', '-40 days') || ' 00:00:00', date('now', '+9 hours', '-10 days') || ' 00:00:00', 11, 'Y'),
  ('[데모] 사용 안 함 팝업',  '사용하지 않는 팝업', date('now', '+9 hours', '-20 days') || ' 00:00:00', NULL, 12, 'N');
INSERT INTO promotions (name, discount_rate, start_date, end_date, use_yn)
SELECT v.name, v.rate, date('now', '+9 hours', v.s || ' days'), date('now', '+9 hours', v.e || ' days'), 'N'
  FROM (SELECT '[데모] 지난 할인 10%' AS name, 10 AS rate, -90 AS s, -61 AS e UNION ALL SELECT '[데모] 지난 할인 5%', 5, -60, -31) v
 WHERE NOT EXISTS (SELECT 1 FROM promotions p WHERE p.name = v.name);
INSERT INTO space_closures (space_id, start_at, end_at, reason)
SELECT s.space_id, date('now', '+9 hours', v.d || ' days') || ' 00:00:00', date('now', '+9 hours', (v.d + 1) || ' days') || ' 00:00:00', '[데모] ' || v.memo
  FROM (SELECT 1 AS r, 16 AS d, '에어컨 점검' AS memo UNION ALL SELECT 2, 17, '바닥 청소' UNION ALL SELECT 3, 18, '모니터 교체' UNION ALL SELECT 1, -15, '전기 점검') v JOIN spaces s ON s.name = '[데모] 회의실 ' || v.r;

-- 직원·관리자 알림함: 사람마다 22건 (최근 5건만 안 읽음)
INSERT INTO notifications (user_id, noti_type, title, body, read_at, created_at)
SELECT u.user_id, 'DEPOSIT_CLAIMED', '[데모] 입금 확인 요청', o.depositor_name || ' 님이 ' || o.amount || '원 입금을 알렸습니다.', CASE WHEN o.rn > 5 THEN datetime(o.claimed_at, '+20 minutes') END, o.claimed_at
  FROM (SELECT *, row_number() OVER (ORDER BY claimed_at DESC) AS rn FROM orders WHERE claimed_at IS NOT NULL AND order_id IN (SELECT order_id FROM demo_plan)) o
  JOIN users u ON u.role IN ('STAFF', 'ADMIN') AND u.status = 'ACTIVE' WHERE o.rn <= 22 ORDER BY o.claimed_at;
-- 고객 알림함
INSERT INTO notifications (user_id, noti_type, title, body, created_at)
SELECT o.user_id, CASE o.status WHEN 'PAID' THEN 'CONFIRMED' WHEN 'REFUNDED' THEN 'REFUNDED' ELSE 'EXPIRED' END,
       CASE o.status WHEN 'PAID' THEN '예약이 확정되었습니다' WHEN 'REFUNDED' THEN '환불이 완료되었습니다' ELSE '입금기한이 지나 취소되었습니다' END, o.amount || '원 신청 건입니다.',
       COALESCE(r.processed_at, o.confirmed_at, o.due_at)
  FROM orders o LEFT JOIN refunds r ON r.order_id = o.order_id WHERE o.status IN ('PAID', 'REFUNDED', 'EXPIRED') AND o.order_id IN (SELECT order_id FROM demo_plan) ORDER BY 5;

INSERT INTO audit_logs (user_id, action, target_table, target_id, detail, created_at)
SELECT who, act, tbl, id, '[데모] ' || memo, at FROM (
  SELECT confirmed_by AS who, '입금확인' AS act, 'orders' AS tbl, order_id AS id, amount || '원' AS memo, confirmed_at AS at FROM orders WHERE confirmed_at IS NOT NULL AND order_id IN (SELECT order_id FROM demo_plan)
  UNION ALL SELECT processed_by, '환불완료', 'refunds', refund_id, '주문 ' || order_id || ', ' || amount || '원', processed_at FROM refunds WHERE status = 'DONE' AND order_id IN (SELECT order_id FROM demo_plan)
) ORDER BY at;

DROP TABLE demo_plan;
DROP TABLE demo_raw;
DROP TABLE demo_seq;
