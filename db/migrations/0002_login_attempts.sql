-- 로그인 시도 횟수 제한 (보안 검사 S9). 0001_init.sql 다음에 실행

-- 23. 비밀번호 시도 횟수
-- 이메일은 저장하지 않고 해시만 저장. 없는 계정도 똑같이 세므로 users를 참조하지 않음
-- reset_at이 지난 행은 5분 작업이 삭제
CREATE TABLE login_attempts (
  key_hash   TEXT NOT NULL PRIMARY KEY,
  try_count  INTEGER NOT NULL CHECK (try_count > 0),
  reset_at   TEXT NOT NULL
);
CREATE INDEX ix_login_attempts_reset ON login_attempts(reset_at);
