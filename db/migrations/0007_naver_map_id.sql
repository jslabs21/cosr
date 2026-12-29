-- 네이버 지도 Client ID 설정 추가. 0006_contact_tel.sql 다음에 실행. 행 1개만 추가하며 값은 관리 화면(운영 설정)에서 입력한다
-- 브라우저로 그대로 나가는 공개 값이다. Client Secret은 저장하지 않는다
INSERT INTO settings (setting_key, setting_value, description) VALUES ('NAVER_MAP_ID', '', '네이버 지도 Client ID(공개 값). 비우면 오시는 길에 지도를 표시하지 않음');
