CREATE TABLE case_updates (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 workspace TEXT NOT NULL,
 incident TEXT NOT NULL,
 status TEXT NOT NULL,
 owner TEXT NOT NULL,
 note TEXT NOT NULL,
 saved INTEGER NOT NULL
);
CREATE INDEX by_workspace ON case_updates(workspace,id DESC);
