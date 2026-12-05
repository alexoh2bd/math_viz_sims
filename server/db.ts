import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

// Everything the app stores, in one SQLite file.
//
// - `sessions` + `events`: an append-only log of everything that happens in a
//   lesson. A session belongs to a signed-in user (`user_id`) when there is one;
//   `learner_id` is the browser's anonymous id and is always set.
// - `users` + `auth_sessions`: accounts and sign-ins (see auth.ts).
// - `classes`, `class_members`, `class_lessons`: who teaches whom what (see classes.ts).
//
// ":memory:" opens a throwaway database (used by tests).
export function openDb(path: string): DatabaseSync {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('teacher', 'student')),
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS auth_sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS classes (
      id TEXT PRIMARY KEY,
      teacher_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      join_code TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS class_members (
      class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      joined_at TEXT NOT NULL,
      PRIMARY KEY (class_id, student_id)
    );
    CREATE TABLE IF NOT EXISTS class_lessons (
      class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      lesson_id TEXT NOT NULL,
      assigned_at TEXT NOT NULL,
      PRIMARY KEY (class_id, lesson_id)
    );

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
  `);

  // Databases made before accounts existed have no sessions.user_id yet.
  const sessionColumns = db.prepare("PRAGMA table_info(sessions)").all() as { name: string }[];
  if (!sessionColumns.some((c) => c.name === "user_id")) {
    db.exec("ALTER TABLE sessions ADD COLUMN user_id TEXT REFERENCES users(id)");
  }
  db.exec(`
    CREATE INDEX IF NOT EXISTS sessions_by_user ON sessions (user_id, lesson_id);
    CREATE INDEX IF NOT EXISTS events_by_session ON events (session_id);
  `);
  return db;
}
