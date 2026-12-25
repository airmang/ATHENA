-- 교사가 올린 서식. kind는 문서의 종류다. 지금은 한글 문서(hwpx)만 받고, 다른 종류를 더해도 지금 앱에는 한글 서식만 보인다. shown이 1인 것만 앱에 보인다. 누가 보냈는지(접속 주소)와 받은 시각은 적지 않는다.
CREATE TABLE IF NOT EXISTS papers (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL DEFAULT 'hwpx', day TEXT NOT NULL, name TEXT NOT NULL, about TEXT NOT NULL, by TEXT NOT NULL DEFAULT '', look TEXT NOT NULL, shown INTEGER NOT NULL DEFAULT 0);
-- 규칙에 어긋났다는 신고. 고른 까닭만 둔다.
CREATE TABLE IF NOT EXISTS flags (id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT NOT NULL, paper INTEGER NOT NULL, why TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS papers_shown ON papers (shown, id);
CREATE INDEX IF NOT EXISTS papers_day ON papers (day);
