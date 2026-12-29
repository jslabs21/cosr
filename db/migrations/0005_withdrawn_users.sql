-- 탈퇴 회원 개인정보 분리 보관. 0004_day_pass_inquiries.sql 다음에 실행. 테이블만 추가하며 기존 데이터는 바뀌지 않는다

-- 탈퇴할 때 users의 이메일, 이름, 휴대폰과 orders의 입금자명을 여기로 옮기고 원래 자리는 알아볼 수 없는 값으로 바꾼다.
-- 주문이나 작업 이력이 없는 회원은 옮기지 않고 바로 지운다. delete_at이 지나면 서버의 5분 작업이 행을 지운다
CREATE TABLE withdrawn_users (
  user_id     INTEGER PRIMARY KEY REFERENCES users(user_id),
  email       TEXT NOT NULL,               -- 로그인 아이디. 같은 이메일로 다시 가입했다가 또 탈퇴할 수 있어 중복 허용
  name        TEXT NOT NULL,
  phone       TEXT NOT NULL,
  depositors  TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(depositors)), -- 주문별 입금자명. {"주문번호":"입금자명"}
  left_at     TEXT NOT NULL,               -- 탈퇴 일시
  delete_at   TEXT NOT NULL,               -- 삭제 예정 일시(탈퇴 5년 뒤)
  CHECK (delete_at > left_at)
);
CREATE INDEX ix_withdrawn_users_delete ON withdrawn_users(delete_at);
