-- 공유오피스예약관리시스템 초기 테이블 (Cloudflare D1 / SQLite)
-- 기준: 설계마스터 DB설계 시트. 2026-12-22 초안
-- [보완] 표시는 시트에 없던 것을 DB 설계에서 추가·변경한 부분
--
-- 공통 규칙
--  * 일시는 한국시간 문자열 'YYYY-MM-DD HH:MM:SS', 날짜는 'YYYY-MM-DD'
--  * datetime('now','+9 hours') = Oracle의 SYSDATE(한국시간) 역할
--  * 금액은 원 단위 정수

-- 1. 지점
CREATE TABLE branches (
  branch_id  INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  address    TEXT,
  use_yn     TEXT NOT NULL DEFAULT 'Y' CHECK (use_yn IN ('Y','N'))
);

-- 2. 사용자 (고객·직원·최종관리자)
CREATE TABLE users (
  user_id        INTEGER PRIMARY KEY AUTOINCREMENT,
  email          TEXT NOT NULL UNIQUE CHECK (email = lower(email)),
  password_hash  TEXT NOT NULL,
  name           TEXT NOT NULL,
  phone          TEXT NOT NULL CHECK (phone <> '' AND phone NOT GLOB '*[^0-9]*'),
  role           TEXT NOT NULL DEFAULT 'CUSTOMER' CHECK (role IN ('ADMIN','STAFF','CUSTOMER')),
  status         TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','BLOCKED','LEFT')),
  must_change_pw TEXT NOT NULL DEFAULT 'N' CHECK (must_change_pw IN ('Y','N')),
  created_at     TEXT NOT NULL DEFAULT (datetime('now','+9 hours'))
);

-- 3. 로그인 세션
CREATE TABLE user_sessions (
  token_hash  TEXT NOT NULL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(user_id),
  expires_at  TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now','+9 hours'))
);
CREATE INDEX ix_user_sessions_user ON user_sessions(user_id);

-- 4. 좌석 등급 [보완]: 월 이용권 요금을 등급별로 다르게 받기 위한 구분 (예: 일반석, 창가석, 개인실)
CREATE TABLE seat_grades (
  grade_id  INTEGER PRIMARY KEY AUTOINCREMENT,
  name      TEXT NOT NULL UNIQUE,
  sort_no   INTEGER NOT NULL DEFAULT 0,
  use_yn    TEXT NOT NULL DEFAULT 'Y' CHECK (use_yn IN ('Y','N'))
);

-- 5. 공간 (ROOM 회의실 / SEAT 월 이용권 공간: 지정 좌석·개인실)
CREATE TABLE spaces (
  space_id      INTEGER PRIMARY KEY AUTOINCREMENT,
  branch_id     INTEGER NOT NULL REFERENCES branches(branch_id),
  space_type    TEXT NOT NULL CHECK (space_type IN ('ROOM','SEAT')),
  name          TEXT NOT NULL,
  capacity      INTEGER NOT NULL DEFAULT 1 CHECK (capacity > 0),
  hourly_price  INTEGER CHECK (hourly_price >= 0),
  day_price     INTEGER CHECK (day_price >= 0),            -- 1일권(당일 자정까지). ROOM만, 비우면 미판매
  grade_id      INTEGER REFERENCES seat_grades(grade_id), -- [보완] SEAT만
  image_path    TEXT,                                      -- R2 파일 경로
  description   TEXT,
  sort_no       INTEGER NOT NULL DEFAULT 0,
  use_yn        TEXT NOT NULL DEFAULT 'Y' CHECK (use_yn IN ('Y','N')),
  -- 회의실은 시간당 요금만, 좌석은 등급만 필수
  CHECK ((space_type = 'ROOM' AND hourly_price IS NOT NULL AND grade_id IS NULL)
      OR (space_type = 'SEAT' AND hourly_price IS NULL AND day_price IS NULL AND grade_id IS NOT NULL))
);
CREATE INDEX ix_spaces_branch_type ON spaces(branch_id, space_type);

-- 6. 휴무·점검
CREATE TABLE space_closures (
  closure_id  INTEGER PRIMARY KEY AUTOINCREMENT,
  space_id    INTEGER NOT NULL REFERENCES spaces(space_id),
  start_at    TEXT NOT NULL,
  end_at      TEXT NOT NULL,
  reason      TEXT,
  CHECK (end_at > start_at)
);
CREATE INDEX ix_space_closures_space ON space_closures(space_id, start_at);

-- 7. 할인: 신청일이 기간 안이면 적용. 동시에 1건만 적용하는지는 서버에서 검사
CREATE TABLE promotions (
  promo_id       INTEGER PRIMARY KEY AUTOINCREMENT,
  name           TEXT NOT NULL,
  discount_rate  INTEGER NOT NULL CHECK (discount_rate BETWEEN 1 AND 100),
  start_date     TEXT NOT NULL CHECK (start_date GLOB '????-??-??'),
  end_date       TEXT CHECK (end_date GLOB '????-??-??'),  -- 비우면 종료일 미정
  use_yn         TEXT NOT NULL DEFAULT 'Y' CHECK (use_yn IN ('Y','N')),
  created_at     TEXT NOT NULL DEFAULT (datetime('now','+9 hours')),
  CHECK (end_date IS NULL OR end_date >= start_date)
);

-- 8. 주문·입금
--  PENDING 입금대기 → CLAIMED 입금확인요청("입금했어요", 자동취소 제외) → PAID 입금완료
--  EXPIRED 기한초과 / CANCELLED 취소 / REFUND_WAIT 환불대기 / REFUNDED 환불완료
CREATE TABLE orders (
  order_id        INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id         INTEGER NOT NULL REFERENCES users(user_id),
  order_type      TEXT NOT NULL CHECK (order_type IN ('BOOKING','PASS')),
  list_amount     INTEGER NOT NULL CHECK (list_amount >= 0),               -- 정가
  discount_amount INTEGER NOT NULL DEFAULT 0 CHECK (discount_amount >= 0), -- 할인액(원 미만 버림)
  promo_id        INTEGER REFERENCES promotions(promo_id),
  amount          INTEGER NOT NULL CHECK (amount >= 0),                    -- 입금할 금액
  pay_method      TEXT NOT NULL DEFAULT 'BANK',
  depositor_name  TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN
                  ('PENDING','CLAIMED','PAID','EXPIRED','CANCELLED','REFUND_WAIT','REFUNDED')),
  due_at          TEXT NOT NULL,
  claimed_at      TEXT,
  confirm_method  TEXT NOT NULL DEFAULT 'STAFF' CHECK (confirm_method IN ('STAFF','AUTO')), -- 직원 확인 / 공기계 자동 확정
  confirmed_by    INTEGER REFERENCES users(user_id),       -- AUTO면 빈 값
  confirmed_at    TEXT,
  created_at      TEXT NOT NULL DEFAULT (datetime('now','+9 hours')),
  CHECK (amount = list_amount - discount_amount),
  CHECK (status <> 'CLAIMED' OR claimed_at IS NOT NULL),
  CHECK (status <> 'PAID' OR (confirmed_at IS NOT NULL AND (confirmed_by IS NOT NULL OR confirm_method = 'AUTO')))
);
CREATE INDEX ix_orders_status_due ON orders(status, due_at);
CREATE INDEX ix_orders_user ON orders(user_id);

-- 9. 시간제 예약
CREATE TABLE bookings (
  booking_id     INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id       INTEGER NOT NULL UNIQUE REFERENCES orders(order_id),
  user_id        INTEGER NOT NULL REFERENCES users(user_id),
  space_id       INTEGER NOT NULL REFERENCES spaces(space_id),
  price_type     TEXT NOT NULL CHECK (price_type IN ('HOUR','DAY')), -- 시간제 / 1일권
  start_at       TEXT NOT NULL CHECK (start_at GLOB '????-??-?? ??:00:00'),
  end_at         TEXT NOT NULL CHECK (end_at GLOB '????-??-?? ??:00:00'),
  status         TEXT NOT NULL DEFAULT 'HOLD' CHECK (status IN ('HOLD','CONFIRMED','CANCELLED')),
  cancelled_at   TEXT,
  cancel_reason  TEXT CHECK (cancel_reason IN ('CUSTOMER','EXPIRED','ADMIN')), -- [보완] 고객취소/기한초과/관리자취소
  reminded_at    TEXT,
  created_at     TEXT NOT NULL DEFAULT (datetime('now','+9 hours')),
  CHECK (end_at > start_at),
  -- 1일권은 시작 시각부터 다음 날 00:00:00까지
  CHECK (price_type <> 'DAY' OR end_at = date(start_at,'+1 day') || ' 00:00:00')
);
CREATE INDEX ix_bookings_space ON bookings(space_id, start_at);
CREATE INDEX ix_bookings_user ON bookings(user_id, start_at);
CREATE INDEX ix_bookings_status_start ON bookings(status, start_at); -- [보완] 시작 전 알림, 오늘 예약 조회

-- 10. 시간칸 잠금: 같은 공간·같은 시간은 PK가 두 번째 저장을 거부
--  WITHOUT ROWID [보완]: PK 자체로 저장해 용량을 줄이고, 저장해도 last_insert_rowid()가 바뀌지 않음
CREATE TABLE slot_locks (
  space_id    INTEGER NOT NULL REFERENCES spaces(space_id),
  slot_start  TEXT NOT NULL CHECK (slot_start GLOB '????-??-?? ??:00:00'),
  booking_id  INTEGER NOT NULL REFERENCES bookings(booking_id),
  PRIMARY KEY (space_id, slot_start)
) WITHOUT ROWID;
CREATE INDEX ix_slot_locks_booking ON slot_locks(booking_id); -- [보완] 취소 때 삭제용

-- 11. 월 이용권 상품: 등급 + 개월수별 요금
CREATE TABLE pass_products (
  product_id  INTEGER PRIMARY KEY AUTOINCREMENT,
  grade_id    INTEGER NOT NULL REFERENCES seat_grades(grade_id), -- [보완]
  name        TEXT NOT NULL,
  months      INTEGER NOT NULL CHECK (months > 0),
  price       INTEGER NOT NULL CHECK (price >= 0),
  use_yn      TEXT NOT NULL DEFAULT 'Y' CHECK (use_yn IN ('Y','N'))
);

-- [보완] 같은 등급·개월수에 판매 중인 요금은 1개만 허용
CREATE UNIQUE INDEX ux_pass_products_grade ON pass_products(grade_id, months) WHERE use_yn = 'Y';

-- 12. 월 이용권 (지정 좌석)
CREATE TABLE passes (
  pass_id        INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id       INTEGER NOT NULL UNIQUE REFERENCES orders(order_id),
  user_id        INTEGER NOT NULL REFERENCES users(user_id),
  product_id     INTEGER NOT NULL REFERENCES pass_products(product_id),
  space_id       INTEGER NOT NULL REFERENCES spaces(space_id),
  start_date     TEXT NOT NULL CHECK (start_date GLOB '????-??-??'),
  end_date       TEXT NOT NULL CHECK (end_date GLOB '????-??-??'),
  status         TEXT NOT NULL DEFAULT 'HOLD' CHECK (status IN ('HOLD','ACTIVE','CANCELLED')),
  cancelled_at   TEXT,                                                        -- [보완] bookings와 동일하게
  cancel_reason  TEXT CHECK (cancel_reason IN ('CUSTOMER','EXPIRED','ADMIN')), -- [보완]
  reminded_at    TEXT,
  created_at     TEXT NOT NULL DEFAULT (datetime('now','+9 hours')),
  CHECK (end_date >= start_date)
);
CREATE INDEX ix_passes_user ON passes(user_id);
CREATE INDEX ix_passes_end ON passes(end_date);

-- 13. 좌석 날짜 잠금: 같은 좌석·같은 날짜는 PK가 두 번째 저장을 거부
CREATE TABLE pass_locks (
  space_id  INTEGER NOT NULL REFERENCES spaces(space_id),
  use_date  TEXT NOT NULL CHECK (use_date GLOB '????-??-??'),
  pass_id   INTEGER NOT NULL REFERENCES passes(pass_id),
  PRIMARY KEY (space_id, use_date)
) WITHOUT ROWID;
CREATE INDEX ix_pass_locks_pass ON pass_locks(pass_id); -- [보완] 취소 때 삭제용

-- 14. 환불
--  [보완] bank_name, holder_name을 필수에서 선택으로 변경:
--  직원이 취소하면 고객의 환불계좌를 아직 모르는 상태로 환불대기가 생기기 때문
CREATE TABLE refunds (
  refund_id     INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id      INTEGER NOT NULL UNIQUE REFERENCES orders(order_id),
  amount        INTEGER NOT NULL CHECK (amount > 0),
  bank_name     TEXT,
  account_enc   TEXT,
  holder_name   TEXT,
  status        TEXT NOT NULL DEFAULT 'WAIT' CHECK (status IN ('WAIT','DONE')),
  processed_by  INTEGER REFERENCES users(user_id),
  processed_at  TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now','+9 hours')),
  CHECK (status <> 'DONE' OR (processed_by IS NOT NULL AND processed_at IS NOT NULL))
);
CREATE INDEX ix_refunds_status ON refunds(status);

-- 15. 푸시 토큰
CREATE TABLE device_tokens (
  token       TEXT NOT NULL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(user_id),
  platform    TEXT NOT NULL DEFAULT 'ANDROID' CHECK (platform IN ('ANDROID','IOS')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now','+9 hours'))
);
CREATE INDEX ix_device_tokens_user ON device_tokens(user_id);

-- 16. 알림 이력
--  noti_type [보완] 영문 코드: DEPOSIT_CLAIMED 입금확인요청 / CONFIRMED 확정 / EXPIRED 자동취소
--  / CANCELLED 취소 / START_SOON 시작전 / PASS_ENDING 만료예정 / REFUNDED 환불완료
--  종류가 늘 수 있어 CHECK는 두지 않음 (SQLite는 CHECK를 바꾸려면 테이블을 다시 만들어야 함)
CREATE TABLE notifications (
  noti_id      INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      INTEGER NOT NULL REFERENCES users(user_id),
  noti_type    TEXT NOT NULL,
  title        TEXT NOT NULL,
  body         TEXT NOT NULL,
  push_status  TEXT NOT NULL DEFAULT 'NONE' CHECK (push_status IN ('NONE','SENT','FAIL')),
  read_at      TEXT,
  created_at   TEXT NOT NULL DEFAULT (datetime('now','+9 hours'))
);
CREATE INDEX ix_notifications_user ON notifications(user_id, created_at);

-- 17. 공지사항
CREATE TABLE notices (
  notice_id   INTEGER PRIMARY KEY AUTOINCREMENT,
  title       TEXT NOT NULL,
  content     TEXT NOT NULL,
  pin_yn      TEXT NOT NULL DEFAULT 'N' CHECK (pin_yn IN ('Y','N')),
  use_yn      TEXT NOT NULL DEFAULT 'Y' CHECK (use_yn IN ('Y','N')),
  created_by  INTEGER NOT NULL REFERENCES users(user_id),
  created_at  TEXT NOT NULL DEFAULT (datetime('now','+9 hours'))
);

-- 18. 팝업 (광고·이벤트)
CREATE TABLE popups (
  popup_id    INTEGER PRIMARY KEY AUTOINCREMENT,
  title       TEXT NOT NULL,
  content     TEXT,
  image_path  TEXT,                 -- R2 파일 경로
  link_url    TEXT,
  start_at    TEXT NOT NULL,
  end_at      TEXT,                 -- 비우면 계속 표시
  sort_no     INTEGER NOT NULL DEFAULT 0,
  use_yn      TEXT NOT NULL DEFAULT 'Y' CHECK (use_yn IN ('Y','N')),
  created_at  TEXT NOT NULL DEFAULT (datetime('now','+9 hours')),
  CHECK (end_at IS NULL OR end_at > start_at)
);
CREATE INDEX ix_popups_use ON popups(use_yn, start_at);

-- 19. 운영 설정
CREATE TABLE settings (
  setting_key    TEXT NOT NULL PRIMARY KEY,
  setting_value  TEXT NOT NULL,
  description    TEXT,
  updated_by     INTEGER REFERENCES users(user_id),
  updated_at     TEXT NOT NULL DEFAULT (datetime('now','+9 hours'))
);

-- 20. 공기계 (은행 알림을 서버로 보내는 폰)
CREATE TABLE bank_devices (
  device_id       INTEGER PRIMARY KEY AUTOINCREMENT,
  name            TEXT NOT NULL,
  token_hash      TEXT NOT NULL UNIQUE,                -- 토큰 원문은 저장하지 않음(sha256)
  token_tail      TEXT NOT NULL,                       -- 끝 4자리(화면 구분용)
  device_fp       TEXT,                                -- 처음 연결한 폰의 고유값. 이후 다른 값이면 거절
  status          TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','REVOKED')),
  last_beat_at    TEXT,
  last_event_at   TEXT,
  battery         INTEGER CHECK (battery BETWEEN 0 AND 100),
  charging_yn     TEXT CHECK (charging_yn IN ('Y','N')),
  listener_yn     TEXT CHECK (listener_yn IN ('Y','N')), -- 알림 받기가 실제로 연결돼 있는지
  selftest_ok_at  TEXT,
  queue_cnt       INTEGER,
  bank_noti_cnt   INTEGER,                             -- 알림창에 남은 은행 알림 수
  app_ver         TEXT,
  alerted_at      TEXT,                                -- 끊김 알림을 보낸 시각(중복 발송 방지)
  battery_alerted_at TEXT,                             -- 배터리 부족 알림을 보낸 시각
  resumed_at      TEXT,                                -- 끊겼다가 다시 연결된 시각(직후 자동취소를 미루는 계산용)
  created_by      INTEGER NOT NULL REFERENCES users(user_id),
  created_at      TEXT NOT NULL DEFAULT (datetime('now','+9 hours')),
  revoked_by      INTEGER REFERENCES users(user_id),
  revoked_at      TEXT,
  CHECK (status <> 'REVOKED' OR revoked_at IS NOT NULL)
);

-- 21. 입금 알림
--  match_status: NEW 처리 전 / AUTO 자동 확정 / MANUAL 직원 연결 / SUGGEST 추천(금액만 일치) / UNMATCHED 미매칭 / IGNORED 무시
CREATE TABLE bank_deposits (
  deposit_id      INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id       INTEGER NOT NULL REFERENCES bank_devices(device_id),
  dedup_key       TEXT NOT NULL UNIQUE,                -- 앱이 보낸 중복 방지 키(해시값. 원문을 그대로 넣지 않음)
  package_name    TEXT NOT NULL,
  raw_text        TEXT,                                -- 알림 원문. 잔액·이름 포함이라 관리자·직원만 조회. 90일 뒤 비움(제안)
  posted_at       TEXT NOT NULL,                       -- 폰에서 알림이 뜬 시각
  direction       TEXT NOT NULL DEFAULT 'UNKNOWN' CHECK (direction IN ('IN','OUT','UNKNOWN')),
  amount          INTEGER CHECK (amount > 0),
  depositor_name  TEXT,
  trx_at          TEXT,
  match_status    TEXT NOT NULL DEFAULT 'NEW' CHECK (match_status IN ('NEW','AUTO','MANUAL','SUGGEST','UNMATCHED','IGNORED')),
  order_id        INTEGER REFERENCES orders(order_id), -- 연결된 주문
  suggest_order_id INTEGER REFERENCES orders(order_id), -- 금액만 맞는 후보(자동 확정 안 함)
  note            TEXT,
  handled_by      INTEGER REFERENCES users(user_id),
  handled_at      TEXT,
  created_at      TEXT NOT NULL DEFAULT (datetime('now','+9 hours')),
  -- 연결된 주문은 AUTO/MANUAL일 때만 있음 (다른 상태가 주문을 차지하면 아래 UNIQUE 때문에 정상 입금을 연결할 수 없음)
  CHECK ((match_status IN ('AUTO','MANUAL')) = (order_id IS NOT NULL)),
  CHECK (match_status <> 'SUGGEST' OR suggest_order_id IS NOT NULL),
  -- 자동 확정·추천은 금액을 읽은 입금 알림만
  CHECK (match_status NOT IN ('AUTO','SUGGEST') OR (direction = 'IN' AND amount IS NOT NULL)),
  CHECK (match_status <> 'MANUAL' OR (handled_by IS NOT NULL AND handled_at IS NOT NULL))
);
CREATE UNIQUE INDEX ux_bank_deposits_order ON bank_deposits(order_id) WHERE order_id IS NOT NULL; -- 주문 하나에 입금 하나
CREATE INDEX ix_bank_deposits_match ON bank_deposits(match_status, created_at);
CREATE INDEX ix_bank_deposits_raw ON bank_deposits(created_at) WHERE raw_text IS NOT NULL; -- 90일 지난 원문 삭제용

-- 22. 작업 이력
CREATE TABLE audit_logs (
  log_id        INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       INTEGER REFERENCES users(user_id),
  action        TEXT NOT NULL,
  target_table  TEXT NOT NULL,
  target_id     TEXT NOT NULL,
  detail        TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now','+9 hours'))
);
CREATE INDEX ix_audit_logs_created ON audit_logs(created_at);

-- 기본 지점 1건 (공간 등록에 필요. 1차는 지점 관리 화면이 없음)
INSERT INTO branches (branch_id, name) VALUES (1, '1호점');

-- 운영 설정 기본값 (계좌는 운영 설정 화면에서 입력)
INSERT INTO settings (setting_key, setting_value, description) VALUES
  ('DEPOSIT_DUE_HOURS',  '1',     '입금기한(신청 후 시간)'),
  ('REFUND_LIMIT_HOURS', '24',    '전액 환불 기준(이용 시작 전 시간)'),
  ('OPEN_TIME',          '00:00', '운영 시작(제안값)'),
  ('CLOSE_TIME',         '24:00', '운영 종료(제안값)'),
  ('PASS_REMIND_DAYS',   '7',     '이용권 만료 전 알림(일, 제안값)'),
  ('START_REMIND_MIN',   '60',    '이용 시작 전 알림(분, 제안값)'),
  ('BANK_NAME',          '',      '입금 은행'),
  ('BANK_ACCOUNT',       '',      '입금 계좌번호'),
  ('BANK_HOLDER',        '',      '예금주'),
  ('BANK_PUSH_MODE',     'OFF',   '공기계 입금 알림: OFF 끔 / CAPTURE 수집만 / SHADOW 맞추기만 / LIVE 자동 확정'),
  ('BANK_PUSH_ALERT_MIN','30',    '공기계 끊김 판단(분, 제안값)'),
  ('BANK_PUSH_HOLD_CANCEL','Y',   '공기계가 끊긴 동안 입금기한 자동취소 멈춤(Y/N, 제안값)');
