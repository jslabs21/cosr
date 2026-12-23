-- 회원 수정일자. 0002_login_attempts.sql 다음에 실행
-- NULL은 수정한 적 없음. 회원 정보를 바꾸는 쿼리마다 서버가 한국시간으로 넣는다
-- 로그인 아이디는 users.email 컬럼을 그대로 사용 (이메일 또는 영문·숫자 아이디, 소문자, 중복 불가)
ALTER TABLE users ADD COLUMN updated_at TEXT;
