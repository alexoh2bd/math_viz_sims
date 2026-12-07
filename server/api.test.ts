import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import type { Report, ReplaySession } from "../shared/report.ts";
import { apiRoutes } from "./api.ts";
import type { User } from "./auth.ts";
import type { Assignment, ClassDetail, ClassSummary } from "./classes.ts";
import { openDb } from "./db.ts";

let db: DatabaseSync;
let app: ReturnType<typeof apiRoutes>;

beforeEach(() => {
  db = openDb(":memory:");
  app = apiRoutes(db);
});

/** A browser: keeps the sign-in cookie between requests. */
function browser() {
  let cookie = "";
  async function call(method: string, path: string, body?: unknown) {
    const res = await app.request(path, {
      method,
      headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...(cookie ? { cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0]!.endsWith("=") ? "" : set.split(";")[0]!;
    return { status: res.status, body: (await res.json()) as any };
  }
  return {
    get: (path: string) => call("GET", path),
    post: (path: string, body: unknown = {}) => call("POST", path, body),
    put: (path: string) => call("PUT", path),
    del: (path: string) => call("DELETE", path),
  };
}

async function signUp(role: User["role"], name: string) {
  const b = browser();
  const r = await b.post("/auth/signup", { name, email: `${name.toLowerCase()}@school.test`, password: "correct horse", role });
  expect(r.status).toBe(201);
  return Object.assign(b, { user: r.body.user as User });
}

/** What the lesson page logs, as the session route in index.ts stores it. */
function play(userId: string, events: [kind: string, payload: Record<string, unknown>][]) {
  const sessionId = randomUUID();
  db.prepare("INSERT INTO sessions (id, learner_id, user_id, lesson_id, started_at) VALUES (?, ?, ?, ?, ?)").run(
    sessionId, "device", userId, "cubic-swirl", new Date().toISOString(),
  );
  for (const [kind, payload] of events) {
    db.prepare("INSERT INTO events (session_id, at, kind, payload) VALUES (?, ?, ?, ?)").run(
      sessionId, new Date().toISOString(), kind, JSON.stringify(payload),
    );
  }
}

describe("accounts", () => {
  it("signs up, remembers who you are, and signs out", async () => {
    const b = await signUp("teacher", "Rivera");
    expect(b.user).toMatchObject({ name: "Rivera", email: "rivera@school.test", role: "teacher" });
    expect((await b.get("/auth/me")).body.user).toEqual(b.user);
    await b.post("/auth/signout");
    expect((await b.get("/auth/me")).body.user).toBeNull();
  });

  it("signs in with the right password only, ignoring email case", async () => {
    await signUp("student", "Ana");
    const b = browser();
    expect((await b.post("/auth/signin", { email: "ana@school.test", password: "wrong password" })).status).toBe(401);
    expect((await b.post("/auth/signin", { email: "nobody@school.test", password: "correct horse" })).status).toBe(401);
    expect((await b.get("/auth/me")).body.user).toBeNull();
    const ok = await b.post("/auth/signin", { email: " ANA@school.test ", password: "correct horse" });
    expect(ok.status).toBe(200);
    expect((await b.get("/auth/me")).body.user.name).toBe("Ana");
  });

  it("refuses a second account with the same email, and weak input", async () => {
    await signUp("student", "Ana");
    const b = browser();
    const base = { name: "Ana", email: "ana@school.test", password: "correct horse", role: "student" };
    expect((await b.post("/auth/signup", base)).status).toBe(409);
    expect((await b.post("/auth/signup", { ...base, email: "new@school.test", password: "short" })).status).toBe(400);
    expect((await b.post("/auth/signup", { ...base, email: "not-an-email" })).status).toBe(400);
    expect((await b.post("/auth/signup", { ...base, email: "x@school.test", role: "admin" })).status).toBe(400);
  });

  it("never stores the password itself", async () => {
    await signUp("student", "Ana");
    const { password_hash } = db.prepare("SELECT password_hash FROM users").get() as { password_hash: string };
    expect(password_hash).not.toContain("correct horse");
    expect(password_hash.startsWith("scrypt$")).toBe(true);
  });
});

describe("classes", () => {
  it("lets a teacher create a class that students join with its code", async () => {
    const teacher = await signUp("teacher", "Rivera");
    const created = await teacher.post("/classes", { name: "Calculus III" });
    expect(created.status).toBe(201);
    const cls = created.body as ClassSummary;
    expect(cls.code).toMatch(/^[A-Z2-9]{6}$/);

    const ana = await signUp("student", "Ana");
    const joined = await ana.post("/join", { code: ` ${cls.code.toLowerCase()} ` });
    expect(joined.body).toEqual({ classId: cls.id, className: "Calculus III" });
    await ana.post("/join", { code: cls.code }); // joining twice is harmless

    const detail = (await teacher.get(`/classes/${cls.id}`)).body as ClassDetail;
    expect(detail.students).toBe(1);
    expect(detail.roster.map((s) => s.name)).toEqual(["Ana"]);
    expect(((await teacher.get("/classes")).body as ClassSummary[]).map((c) => c.name)).toEqual(["Calculus III"]);
  });

  it("rejects an unknown join code", async () => {
    const ana = await signUp("student", "Ana");
    expect((await ana.post("/join", { code: "NOPE42" })).status).toBe(404);
    expect((await browser().get("/join/NOPE42")).status).toBe(404);
  });

  it("says which class a join link is for, before signing in", async () => {
    const teacher = await signUp("teacher", "Rivera");
    const cls = (await teacher.post("/classes", { name: "Calculus III" })).body as ClassSummary;
    expect((await browser().get(`/join/${cls.code.toLowerCase()}`)).body).toEqual({ className: "Calculus III", teacher: "Rivera" });
  });

  it("shows students the lessons assigned to their classes, with their progress", async () => {
    const teacher = await signUp("teacher", "Rivera");
    const cls = (await teacher.post("/classes", { name: "Calculus III" })).body as ClassSummary;
    const ana = await signUp("student", "Ana");
    await ana.post("/join", { code: cls.code });
    expect(((await ana.get("/assignments")).body as Assignment[])[0]!.lessons).toEqual([]);

    expect((await teacher.put(`/classes/${cls.id}/lessons/cubic-swirl`)).body.lessons).toEqual(["cubic-swirl"]);
    play(ana.user.id, [["step_enter", { step: "spin" }], ["step_solved", { step: "spin" }]]);
    const [assignment] = (await ana.get("/assignments")).body as Assignment[];
    expect(assignment).toEqual({
      classId: cls.id,
      className: "Calculus III",
      teacher: "Rivera",
      lessons: [{ id: "cubic-swirl", title: "Circulation of a cubic swirl", steps: 5, solved: 1 }],
    });

    await teacher.del(`/classes/${cls.id}/lessons/cubic-swirl`);
    expect(((await ana.get("/assignments")).body as Assignment[])[0]!.lessons).toEqual([]);
  });

  it("tells the lesson which steps a student has solved, so it can pick up where they left off", async () => {
    const ana = await signUp("student", "Ana");
    expect((await ana.get("/progress/cubic-swirl")).body).toEqual({ solved: [] });
    play(ana.user.id, [["step_enter", { step: "spin" }], ["step_solved", { step: "spin" }], ["step_enter", { step: "curl" }], ["step_solved", { step: "curl" }]]);
    expect((await ana.get("/progress/cubic-swirl")).body).toEqual({ solved: ["spin", "curl"] });

    // Signed out, or a teacher looking at the lesson: a fresh start.
    expect((await browser().get("/progress/cubic-swirl")).body).toEqual({ solved: [] });
    expect((await (await signUp("teacher", "Rivera")).get("/progress/cubic-swirl")).body).toEqual({ solved: [] });
    expect((await ana.get("/progress/nope")).status).toBe(404);
  });

  it("reports progress and replays each student's conversation", async () => {
    const teacher = await signUp("teacher", "Rivera");
    const cls = (await teacher.post("/classes", { name: "Calculus III" })).body as ClassSummary;
    const ana = await signUp("student", "Ana");
    const ben = await signUp("student", "Ben");
    await ana.post("/join", { code: cls.code });
    await ben.post("/join", { code: cls.code });
    const outsider = await signUp("student", "Zed");
    play(ana.user.id, [
      ["step_enter", { step: "spin" }],
      ["guess", { step: "spin", guess: "centre" }],
      ["ask", { step: "spin", text: "why the edge?" }],
      ["step_solved", { step: "spin" }],
    ]);
    play(outsider.user.id, [["step_enter", { step: "spin" }]]);

    const report = (await teacher.get(`/classes/${cls.id}/lessons/cubic-swirl/report`)).body as Report;
    expect(report.students.map((s) => [s.name, s.steps[0]!.status, s.steps[0]!.attempts])).toEqual([
      ["Ana", "solved", 0],
      ["Ben", "not_started", 0],
    ]);
    expect(report.steps[0]).toMatchObject({ reached: 1, solved: 1, wrong: 0 });

    const replay = await teacher.get(`/classes/${cls.id}/lessons/cubic-swirl/students/${ana.user.id}/replay`);
    const sessions = replay.body.sessions as ReplaySession[];
    expect(sessions).toHaveLength(1);
    expect(sessions[0]!.items.filter((i) => i.kind === "learner").map((i) => i.text)).toEqual(["Near the centre", "why the edge?"]);

    // Someone outside the class can't be replayed through it.
    expect((await teacher.get(`/classes/${cls.id}/lessons/cubic-swirl/students/${outsider.user.id}/replay`)).status).toBe(404);
  });

  it("keeps each teacher's classes to themselves", async () => {
    const rivera = await signUp("teacher", "Rivera");
    const cls = (await rivera.post("/classes", { name: "Calculus III" })).body as ClassSummary;
    const okafor = await signUp("teacher", "Okafor");
    await okafor.post("/classes", { name: "Physics" });

    expect(((await okafor.get("/classes")).body as ClassSummary[]).map((c) => c.name)).toEqual(["Physics"]);
    expect((await okafor.get(`/classes/${cls.id}`)).status).toBe(404);
    expect((await okafor.get(`/classes/${cls.id}/lessons/cubic-swirl/report`)).status).toBe(404);
    expect((await okafor.put(`/classes/${cls.id}/lessons/cubic-swirl`)).status).toBe(404);
  });

  it("checks the role and the sign-in", async () => {
    const ana = await signUp("student", "Ana");
    expect((await ana.get("/classes")).status).toBe(403);
    expect((await ana.post("/classes", { name: "Mine" })).status).toBe(403);
    const teacher = await signUp("teacher", "Rivera");
    expect((await teacher.post("/join", { code: "ABCDEF" })).status).toBe(403);
    expect((await browser().get("/classes")).status).toBe(401);
    expect((await browser().get("/assignments")).status).toBe(401);
  });

  it("lists the lessons a teacher can assign", async () => {
    const lessons = (await browser().get("/lessons")).body as { id: string; steps: unknown[] }[];
    expect(lessons.map((l) => [l.id, l.steps.length])).toEqual([
      ["island-hike", 6], ["water-bowl", 5], ["ice-cream", 5], ["saddle-hill", 5], ["cubic-swirl", 5], ["area-walk", 6], ["best-circle", 5],
      ["whirlpool-core", 6], ["river-shear", 5], ["rising-air", 6], ["tent-canvas", 5], ["net-flux", 5], ["stokes-hoop", 5], ["warm-ball", 5],
    ]);
  });
});
