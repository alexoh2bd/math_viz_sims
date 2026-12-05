import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

// One append-only log of everything that happens in a lesson. Every row carries
// the learner id, so a teacher view can be built on it later without migrations.
export function openDb(path: string): DatabaseSync {
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      learner_id TEXT NOT NULL,
      lesson_id TEXT NOT NULL,
      started_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL REFERENCES sessions(id),
      at TEXT NOT NULL,
      kind TEXT NOT NULL,
      payload TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS lesson_drafts (
      id TEXT PRIMARY KEY,
      learner_id TEXT NOT NULL,
      topic TEXT NOT NULL,
      brief TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessions_by_learner ON sessions (learner_id, started_at);
    CREATE INDEX IF NOT EXISTS drafts_by_learner ON lesson_drafts (learner_id, created_at);
  `);
  return db;
}
