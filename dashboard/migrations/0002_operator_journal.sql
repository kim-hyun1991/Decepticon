CREATE TABLE IF NOT EXISTS operator_journal (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 at INTEGER NOT NULL,
 kind TEXT NOT NULL,
 thread_id TEXT,
 summary TEXT NOT NULL,
 detail TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS by_journal_id ON operator_journal(id DESC);
