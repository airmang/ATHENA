-- 날짜·판·이름별 합계만 둔다. 누가 보냈는지, 언제 받았는지는 적지 않는다.
CREATE TABLE IF NOT EXISTS totals (day TEXT NOT NULL, version TEXT NOT NULL, name TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, version, name));
