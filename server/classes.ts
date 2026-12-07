import { randomInt, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { Context } from "hono";
import { Hono } from "hono";
import type { Lesson } from "../shared/lesson.ts";
import { lessons } from "../shared/lessons/index.ts";
import { buildReplay, buildReport, type LoggedEvent, type ReportStudent } from "../shared/report.ts";
import { currentUser, type User } from "./auth.ts";

// Classes. A teacher creates a class and shares its join code; students join
// with it. The teacher assigns lessons to the class and reads each student's
// progress from the lesson log. A teacher only ever sees their own classes.

// No 0/O, 1/I/L: codes are read aloud and copied off a board.
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 6;

export type ClassSummary = { id: string; name: string; code: string; students: number; lessons: string[] };
export type ClassDetail = ClassSummary & { roster: { id: string; name: string; email: string; joinedAt: string }[] };
export type CatalogLesson = { id: string; title: string; topic: string; section: string; hook: string; steps: { id: string; title: string }[] };
export type Assignment = {
  classId: string;
  className: string;
  teacher: string;
  lessons: { id: string; title: string; steps: number; solved: number }[];
};

/** Own properties only, so ids like "constructor" are not lessons. */
const findLesson = (id: string | undefined): Lesson | undefined => (id && Object.hasOwn(lessons, id) ? lessons[id] : undefined);

export const normaliseCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");

function newCode(db: DatabaseSync): string {
  for (;;) {
    const code = Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
    if (!db.prepare("SELECT 1 FROM classes WHERE join_code = ?").get(code)) return code;
  }
}

const catalogEntry = (l: Lesson): CatalogLesson => ({
  id: l.id,
  title: l.title,
  topic: l.topic,
  section: l.section,
  hook: l.hook,
  steps: l.steps.map((s) => ({ id: s.id, title: s.title })),
});

async function body(c: Context): Promise<Record<string, unknown>> {
  const b: unknown = await c.req.json().catch(() => null);
  return b && typeof b === "object" ? (b as Record<string, unknown>) : {};
}

export function classRoutes(db: DatabaseSync) {
  const app = new Hono();

  // ---------- reading ----------

  function summary(classId: string): ClassSummary | null {
    const row = db.prepare("SELECT id, name, join_code AS code FROM classes WHERE id = ?").get(classId) as
      | { id: string; name: string; code: string }
      | undefined;
    if (!row) return null;
    const { n } = db.prepare("SELECT COUNT(*) AS n FROM class_members WHERE class_id = ?").get(classId) as { n: number };
    const assigned = db.prepare("SELECT lesson_id FROM class_lessons WHERE class_id = ? ORDER BY assigned_at").all(classId) as { lesson_id: string }[];
    return { ...row, students: n, lessons: assigned.map((r) => r.lesson_id).filter((id) => findLesson(id)) };
  }

  function roster(classId: string): ReportStudent[] {
    return db
      .prepare(
        `SELECT u.id, u.name, u.email FROM class_members m JOIN users u ON u.id = m.student_id
         WHERE m.class_id = ? ORDER BY u.name COLLATE NOCASE, u.email`,
      )
      .all(classId) as ReportStudent[];
  }

  /** Every event of these students' sessions of this lesson. */
  function lessonEvents(studentIds: string[], lessonId: string): LoggedEvent[] {
    if (!studentIds.length) return [];
    const rows = db
      .prepare(
        `SELECT e.id AS seq, e.session_id AS sessionId, s.user_id AS userId, e.at, e.kind, e.payload
         FROM events e JOIN sessions s ON s.id = e.session_id
         WHERE s.lesson_id = ? AND s.user_id IN (SELECT value FROM json_each(?))
         ORDER BY e.id`,
      )
      .all(lessonId, JSON.stringify(studentIds)) as (Omit<LoggedEvent, "payload"> & { payload: string })[];
    return rows.map((r) => ({ ...r, payload: JSON.parse(r.payload) as unknown }));
  }

  // ---------- who may do what ----------

  function signedIn(c: Context, role: User["role"]): User | Response {
    const user = currentUser(db, c);
    if (!user) return c.json({ error: "Sign in first." }, 401);
    if (user.role !== role) return c.json({ error: `Only ${role}s can do that.` }, 403);
    return user;
  }

  /** The teacher and their class, or an error response. Someone else's class is "not found". */
  function ownClass(c: Context): { user: User; cls: ClassSummary } | Response {
    const user = signedIn(c, "teacher");
    if (user instanceof Response) return user;
    const classId = c.req.param("classId") ?? "";
    const owned = db.prepare("SELECT 1 FROM classes WHERE id = ? AND teacher_id = ?").get(classId, user.id);
    const cls = owned ? summary(classId) : null;
    if (!cls) return c.json({ error: "No such class." }, 404);
    return { user, cls };
  }

  // ---------- catalog ----------

  app.get("/lessons", (c) => c.json(Object.values(lessons).map(catalogEntry)));

  // ---------- teachers ----------

  app.get("/classes", (c) => {
    const user = signedIn(c, "teacher");
    if (user instanceof Response) return user;
    const ids = db.prepare("SELECT id FROM classes WHERE teacher_id = ? ORDER BY created_at").all(user.id) as { id: string }[];
    return c.json(ids.map((r) => summary(r.id)!));
  });

  app.post("/classes", async (c) => {
    const user = signedIn(c, "teacher");
    if (user instanceof Response) return user;
    const b = await body(c);
    const name = typeof b.name === "string" ? b.name.trim() : "";
    if (!name || name.length > 80) return c.json({ error: "Give the class a name." }, 400);
    const id = randomUUID();
    db.prepare("INSERT INTO classes (id, teacher_id, name, join_code, created_at) VALUES (?, ?, ?, ?, ?)").run(
      id, user.id, name, newCode(db), new Date().toISOString(),
    );
    return c.json(summary(id), 201);
  });

  app.get("/classes/:classId", (c) => {
    const own = ownClass(c);
    if (own instanceof Response) return own;
    const members = db
      .prepare(
        `SELECT u.id, u.name, u.email, m.joined_at AS joinedAt FROM class_members m JOIN users u ON u.id = m.student_id
         WHERE m.class_id = ? ORDER BY u.name COLLATE NOCASE, u.email`,
      )
      .all(own.cls.id) as ClassDetail["roster"];
    return c.json({ ...own.cls, roster: members } satisfies ClassDetail);
  });

  app.put("/classes/:classId/lessons/:lessonId", (c) => {
    const own = ownClass(c);
    if (own instanceof Response) return own;
    const lesson = findLesson(c.req.param("lessonId"));
    if (!lesson) return c.json({ error: "No such lesson." }, 404);
    db.prepare("INSERT OR IGNORE INTO class_lessons (class_id, lesson_id, assigned_at) VALUES (?, ?, ?)").run(
      own.cls.id, lesson.id, new Date().toISOString(),
    );
    return c.json(summary(own.cls.id));
  });

  app.delete("/classes/:classId/lessons/:lessonId", (c) => {
    const own = ownClass(c);
    if (own instanceof Response) return own;
    db.prepare("DELETE FROM class_lessons WHERE class_id = ? AND lesson_id = ?").run(own.cls.id, c.req.param("lessonId"));
    return c.json(summary(own.cls.id));
  });

  app.get("/classes/:classId/lessons/:lessonId/report", (c) => {
    const own = ownClass(c);
    if (own instanceof Response) return own;
    const lesson = findLesson(c.req.param("lessonId"));
    if (!lesson) return c.json({ error: "No such lesson." }, 404);
    const students = roster(own.cls.id);
    return c.json(buildReport(lesson, students, lessonEvents(students.map((s) => s.id), lesson.id)));
  });

  app.get("/classes/:classId/lessons/:lessonId/students/:studentId/replay", (c) => {
    const own = ownClass(c);
    if (own instanceof Response) return own;
    const lesson = findLesson(c.req.param("lessonId"));
    const student = roster(own.cls.id).find((s) => s.id === c.req.param("studentId"));
    if (!lesson || !student) return c.json({ error: "No such student or lesson." }, 404);
    return c.json({ student, sessions: buildReplay(lesson, lessonEvents([student.id], lesson.id)) });
  });

  // ---------- students ----------

  /** Which class a join link is for, so the page can say so before signing in. */
  app.get("/join/:code", (c) => {
    const cls = db
      .prepare("SELECT c.name AS className, t.name AS teacher FROM classes c JOIN users t ON t.id = c.teacher_id WHERE c.join_code = ?")
      .get(normaliseCode(c.req.param("code"))) as { className: string; teacher: string } | undefined;
    return cls ? c.json(cls) : c.json({ error: "No class has that code." }, 404);
  });

  app.post("/join", async (c) => {
    const user = signedIn(c, "student");
    if (user instanceof Response) return user;
    const b = await body(c);
    const code = typeof b.code === "string" ? normaliseCode(b.code) : "";
    const cls = db.prepare("SELECT id, name FROM classes WHERE join_code = ?").get(code) as { id: string; name: string } | undefined;
    if (!cls) return c.json({ error: "No class has that code. Check it with your teacher." }, 404);
    db.prepare("INSERT OR IGNORE INTO class_members (class_id, student_id, joined_at) VALUES (?, ?, ?)").run(
      cls.id, user.id, new Date().toISOString(),
    );
    return c.json({ classId: cls.id, className: cls.name });
  });

  // The steps the signed-in student has solved in a lesson, so the lesson picks up where they left off.
  // Signed out, or a teacher previewing: nothing yet.
  app.get("/progress/:lessonId", (c) => {
    const lesson = findLesson(c.req.param("lessonId"));
    if (!lesson) return c.json({ error: "No such lesson." }, 404);
    const user = currentUser(db, c);
    if (user?.role !== "student") return c.json({ solved: [] });
    const me: ReportStudent = { id: user.id, name: user.name, email: user.email };
    const row = buildReport(lesson, [me], lessonEvents([me.id], lesson.id)).students[0]!;
    return c.json({ solved: lesson.steps.filter((_, i) => row.steps[i]!.status === "solved").map((s) => s.id) });
  });

  app.get("/assignments", (c) => {
    const user = signedIn(c, "student");
    if (user instanceof Response) return user;
    const joined = db
      .prepare(
        `SELECT c.id, c.name, t.name AS teacher FROM class_members m
         JOIN classes c ON c.id = m.class_id JOIN users t ON t.id = c.teacher_id
         WHERE m.student_id = ? ORDER BY m.joined_at`,
      )
      .all(user.id) as { id: string; name: string; teacher: string }[];
    const me: ReportStudent = { id: user.id, name: user.name, email: user.email };
    const out: Assignment[] = joined.map((cls) => ({
      classId: cls.id,
      className: cls.name,
      teacher: cls.teacher,
      lessons: summary(cls.id)!.lessons.map((id) => {
        const lesson = findLesson(id)!;
        const row = buildReport(lesson, [me], lessonEvents([me.id], lesson.id)).students[0]!;
        return { id, title: lesson.title, steps: lesson.steps.length, solved: row.steps.filter((s) => s.status === "solved").length };
      }),
    }));
    return c.json(out);
  });

  return app;
}
