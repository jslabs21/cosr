-- 고객 문의 전화번호 설정 추가. 0005_withdrawn_users.sql 다음에 실행. 행 1개만 추가하며 값은 관리 화면(운영 설정)에서 입력한다
INSERT INTO settings (setting_key, setting_value, description) VALUES ('CONTACT_TEL', '', '고객 문의 전화번호. 비우면 고객 화면에 표시하지 않음');
