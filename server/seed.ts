// Fills a database with a demo class, so the teacher dashboard has something to show:
//
//   node --import tsx server/seed.ts            (uses DB_PATH, default data/sessions.db)
//
// Sign in at / as teacher@demo.test / demo-password. Students sign
// in with <first name>@demo.test and the same password. Run it once per database.

import { randomUUID } from "node:crypto";
import { checkAnswer } from "../shared/answer.ts";
import type { FieldState as SceneState } from "../shared/scenes/field.ts";
import { cubicSwirl as lesson } from "../shared/lessons/cubic-swirl.ts";
import { hashPassword } from "./auth.ts";
import { openDb } from "./db.ts";

const PASSWORD = "demo-password";
const db = openDb(process.env.DB_PATH ?? "data/sessions.db");

if (db.prepare("SELECT 1 FROM users WHERE email = ?").get("teacher@demo.test")) {
  console.log("The demo class is already here. Sign in at / as teacher@demo.test / demo-password.");
  process.exit(0);
}

const hash = await hashPassword(PASSWORD);
const now = Date.now();
const iso = (t: number) => new Date(t).toISOString();

function user(name: string, role: "teacher" | "student") {
  const id = randomUUID();
  const email = `${role === "teacher" ? "teacher" : name.split(" ")[0]!.toLowerCase()}@demo.test`;
  db.prepare("INSERT INTO users (id, email, name, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(
    id, email, name, role, hash, iso(now - 10 * 86_400_000),
  );
  return id;
}

const teacherId = user("Ms Rivera", "teacher");
const classId = randomUUID();
db.prepare("INSERT INTO classes (id, teacher_id, name, join_code, created_at) VALUES (?, ?, ?, ?, ?)").run(
  classId, teacherId, "Calculus III, period 2", "GREEN3", iso(now - 9 * 86_400_000),
);
db.prepare("INSERT INTO class_lessons (class_id, lesson_id, assigned_at) VALUES (?, ?, ?)").run(classId, lesson.id, iso(now - 9 * 86_400_000));

// ---------- play-throughs ----------

/** What a student does in a step: a guess before it, answers (typed or option ids), hints, questions to the tutor (and its reply), scene actions, pauses in seconds. */
type Act = { guess: string } | { answer: string } | { hint: true } | { ask: string; reply: string } | { probe: [number, number] } | { walk: true } | { wait: number };
type Plan = { step: string; acts: Act[] }[];

const state: SceneState = { radius: 1, probes: [], rings: 0, walk: { progress: 0, laps: 0 } };

/** Logs a session the way the lesson page would, starting `hoursAgo` hours ago. */
function play(studentId: string, hoursAgo: number, plan: Plan) {
  const sessionId = randomUUID();
  let t = now - hoursAgo * 3_600_000;
  db.prepare("INSERT INTO sessions (id, learner_id, user_id, lesson_id, started_at) VALUES (?, ?, ?, ?, ?)").run(
    sessionId, randomUUID(), studentId, lesson.id, iso(t),
  );
  const log = (kind: string, payload: Record<string, unknown>, after = 0) => {
    t += after * 1000;
    db.prepare("INSERT INTO events (session_id, at, kind, payload) VALUES (?, ?, ?, ?)").run(sessionId, iso(t), kind, JSON.stringify(payload));
  };

  for (const { step: stepId, acts } of plan) {
    const step = lesson.steps.find((s) => s.id === stepId)!;
    log("step_enter", { step: stepId }, 6);
    let hints = 0;
    let solved = false;
    const probes: SceneState["probes"] = [];
    for (const act of acts) {
      if ("wait" in act) t += act.wait * 1000;
      else if ("guess" in act) log("guess", { step: stepId, guess: act.guess }, 12);
      else if ("probe" in act) {
        const [x, y] = act.probe;
        probes.push({ x, y, curl: 3 * (x * x + y * y) });
        log("scene", { kind: "probe", x, y, curl: 3 * (x * x + y * y) }, 8);
        // A step done in the scene is solved the moment the scene says so.
        solved = step.answer.kind === "scene" && checkAnswer(step.answer, "", { ...state, probes }).ok;
      }
      else if ("hint" in act) log("hint", { step: stepId, n: ++hints }, 15);
      else if ("ask" in act) {
        log("ask", { step: stepId, text: act.ask }, 20);
        log("tutor", { step: stepId, reply: act.reply, actions: [], nudge: null, ok: true }, 4);
      }
      else if ("walk" in act) {
        log("scene", { kind: "walk_start" }, 10);
        log("scene", { kind: "walk_done", circulation: (3 * Math.PI) / 2 }, 6);
        solved = true;
      } else {
        const r = checkAnswer(step.answer, act.answer, state);
        if (r.unreadable) {
          // Not an answer of the right kind: the lesson page sends it to the tutor as a question.
          log("ask", { step: stepId, text: act.answer }, 25);
          continue;
        }
        log("answer", { step: stepId, input: act.answer, ok: r.ok, feedback: r.feedback ?? null }, 25);
        solved = r.ok;
      }
      if (solved) {
        log("step_solved", { step: stepId, hints });
        break;
      }
    }
  }
}

const a = (answer: string): Act => ({ answer });
const guess = (option: string): Act => ({ guess: option });
const hint: Act = { hint: true };
const ask = (question: string, reply: string): Act => ({ ask: question, reply });
const wait = (s: number): Act => ({ wait: s });
const probe = (x: number, y: number): Act => ({ probe: [x, y] });
const walk: Act = { walk: true };

const clean: Plan = [
  { step: "spin", acts: [guess("edge"), probe(0.1, 0), probe(0.8, 0.2)] },
  { step: "curl", acts: [guess("bowl"), wait(40), a("3x^2 + 3y^2")] },
  { step: "volume", acts: [guess("4to6"), wait(60), a("3pi/2")] },
  { step: "walk", acts: [walk] },
  { step: "double", acts: [wait(20), a("16")] },
];

const students: [string, number, Plan][] = [
  ["Ana Lopez", 26, clean],
  [
    "Ben Carter", 3,
    [
      { step: "spin", acts: [guess("edge"), probe(0.75, 0.1), probe(0.1, 0)] },
      { step: "curl", acts: [guess("cone"), wait(30), a("3x^2 - 3y^2"), ask("why isn't it minus? the formula has a minus", "It does. What do you get for $\\partial P/\\partial y$ on its own?"), wait(20), a("3x^2-3y^2"), hint, a("x^3 + y^3"), hint, wait(60), a("3x^2+3y^2")] },
      { step: "volume", acts: [guess("2to4"), wait(90), a("2pi"), ask("is dA just dr?", "Not quite: picture a thin ring. Its area is its length times its width."), wait(40)] },
    ],
  ],
  [
    "Chloé Martin", 28,
    [
      { step: "spin", acts: [guess("centre"), probe(0, 0.1), probe(0.9, 0)] },
      { step: "curl", acts: [guess("bowl"), wait(50), a("3x²+3y²")] },
      { step: "volume", acts: [guess("4to6"), wait(70), a("2pi"), ask("where does the extra r come from", "Look at one ring: how long is it at radius $r$?"), wait(30), a("3pi"), hint, hint, hint, wait(40), a("1.5pi")] },
      { step: "walk", acts: [walk] },
      { step: "double", acts: [a("4"), wait(30), a("8"), hint, a("16")] },
    ],
  ],
  [
    "Dev Patel", 5,
    [
      { step: "spin", acts: [guess("none"), hint, probe(0.2, 0.2), probe(0.9, -0.1)] },
      { step: "curl", acts: [guess("dome"), wait(45), a("3x^2"), hint, wait(30), a("3x^2 + 3y^2")] },
      { step: "volume", acts: [guess("over6"), ask("what is the bowl exactly?", "Its height over each point is the curl there, $3r^2$."), wait(200)] },
    ],
  ],
  [
    "Emma Wilson", 30,
    [
      { step: "spin", acts: [guess("same"), probe(0.5, 0.5), probe(0.1, 0.1), probe(0.9, 0.2)] },
      { step: "curl", acts: [guess("bowl"), wait(35), a("3(x^2+y^2)")] },
      { step: "volume", acts: [guess("under2"), wait(80), hint, a("3pi/2")] },
      { step: "walk", acts: [walk] },
      { step: "double", acts: [a("4"), wait(25), a("16")] },
    ],
  ],
  ["Farah Haddad", 1, [{ step: "spin", acts: [guess("centre"), wait(50)] }]],
  ["George Kim", 0, []],
  [
    "Hana Sato", 50,
    [
      { step: "spin", acts: [guess("edge"), probe(0.9, 0.1), probe(0.05, 0)] },
      { step: "curl", acts: [guess("flat"), a("3r^2"), wait(30), a("-3x^2-3y^2"), a("x + y"), hint, hint, wait(50), a("3y^2 + 3x^2")] },
      { step: "volume", acts: [guess("4to6"), wait(60), a("pi"), hint, wait(45), a("3π/2")] },
      { step: "walk", acts: [walk] },
    ],
  ],
];

for (const [name, hoursAgo, plan] of students) {
  const id = user(name, "student");
  db.prepare("INSERT INTO class_members (class_id, student_id, joined_at) VALUES (?, ?, ?)").run(classId, id, iso(now - 8 * 86_400_000));
  if (plan.length) play(id, hoursAgo, plan);
}

// Hana came back the next day and started over: the dashboard keeps her first-solve numbers.
const hana = (db.prepare("SELECT id FROM users WHERE email = 'hana@demo.test'").get() as { id: string }).id;
play(hana, 24, [{ step: "spin", acts: [guess("same"), probe(0.1, 0), probe(0.85, 0)] }, { step: "curl", acts: [guess("bowl"), a("3x^2+3y^2")] }]);

console.log("Seeded Calculus III, period 2 (join code GREEN3).");
console.log("Teacher: teacher@demo.test / demo-password. Students: ana@demo.test, ben@demo.test, ... / demo-password.");
