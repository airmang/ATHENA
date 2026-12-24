-- 받은 날짜, 종류, 글, 적어 준 연락처만 둔다. 누가 보냈는지(접속 주소)와 받은 시각은 적지 않는다.
CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL, reply TEXT NOT NULL DEFAULT '');
CREATE INDEX IF NOT EXISTS notes_day ON notes (day);
