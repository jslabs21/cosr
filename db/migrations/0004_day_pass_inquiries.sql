-- 하루 이용권, 문의 접수, 가입 동의 기록. 0003_users_updated_at.sql 다음에 실행. 기존 데이터는 바뀌지 않는다

-- 1. 이용권 요금의 단위. DAY는 하루(months는 1로 저장), 기존 요금은 모두 MONTH
ALTER TABLE pass_products ADD COLUMN unit TEXT NOT NULL DEFAULT 'MONTH' CHECK (unit IN ('DAY','MONTH'));
-- 같은 등급에 하루 요금과 1개월 요금을 함께 팔 수 있도록 단위를 넣어 다시 만든다
DROP INDEX ux_pass_products_grade;
CREATE UNIQUE INDEX ux_pass_products_grade ON pass_products(grade_id, unit, months) WHERE use_yn = 'Y';

-- 2. 문의 (예약상담·가맹문의·기타문의). 로그인 없이 접수하고, 접수일부터 1년이 지나면 서버가 지운다
CREATE TABLE inquiries (
  inquiry_id  INTEGER PRIMARY KEY AUTOINCREMENT,
  kind        TEXT NOT NULL CHECK (kind IN ('BOOKING','FRANCHISE','ETC')),
  name        TEXT NOT NULL,
  phone       TEXT NOT NULL CHECK (phone <> '' AND phone NOT GLOB '*[^0-9]*'),
  email       TEXT,                        -- 예약상담은 비울 수 있음
  hope_date   TEXT CHECK (hope_date GLOB '????-??-??'), -- 예약상담의 희망일
  region      TEXT,                        -- 희망 지역
  title       TEXT,
  content     TEXT,
  agreed_at   TEXT NOT NULL,               -- 개인정보 수집·이용에 동의한 일시
  status      TEXT NOT NULL DEFAULT 'NEW' CHECK (status IN ('NEW','DONE')),
  memo        TEXT,                        -- 직원 메모
  handled_by  INTEGER REFERENCES users(user_id),
  handled_at  TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now','+9 hours')),
  CHECK (CASE WHEN kind = 'BOOKING' THEN hope_date ELSE email END IS NOT NULL)
);
CREATE INDEX ix_inquiries_status ON inquiries(status, inquiry_id);
CREATE INDEX ix_inquiries_created ON inquiries(created_at); -- 1년 지난 문의 삭제용

-- 3. 회원가입 때 이용약관과 개인정보처리방침에 동의한 기록. 관리자가 만든 계정과 기존 회원은 NULL
ALTER TABLE users ADD COLUMN terms_agreed_at TEXT;
ALTER TABLE users ADD COLUMN terms_version TEXT;
