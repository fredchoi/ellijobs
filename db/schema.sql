-- 대기자 명단. 보관: 신청일부터 1년(다시 신청하면 갱신). 삭제: 매일 정기 작업 + 신청이 들어올 때.
CREATE TABLE IF NOT EXISTS waitlist (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('client','expert')),
  email TEXT NOT NULL,
  field TEXT NOT NULL,
  memo TEXT,
  consent_version TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (kind, email)
);
-- 도배 방지용 하루 횟수. IP 원문은 저장하지 않으며 2일 뒤 삭제.
CREATE TABLE IF NOT EXISTS waitlist_rate (
  day TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (day, ip_hash)
);
