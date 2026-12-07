// The teacher dashboard: your classes on the left; for the open class, each
// student's progress through a lesson, where the class goes wrong, and any
// student's conversation replayed.
//
// The address says what's open: #<class>/<lesson>/<student>, each part optional.

import { BookOpen, Check, Circle, CircleCheck, CircleDashed, Copy, Lightbulb, LogOut, Play, Plus, RotateCcw, X } from "lucide";
import type { CatalogLesson, ClassDetail, ClassSummary } from "../../server/classes.ts";
import type { Report, ReplaySession, StepSummary, StudentStep } from "../../shared/report.ts";
import { ago, api, ApiError, authPage, brand, button, duration, el, icon, me, showFailure, signOut, type User } from "./account.ts";
import { setTex } from "./tex.ts";

const root = document.getElementById("root")!;

let user: User;
let classes: ClassSummary[] = [];
let catalog: CatalogLesson[] = [];

// ---------- routing ----------

type Route = { classId?: string; lessonId?: string; studentId?: string };

function readRoute(): Route {
  const [classId, lessonId, studentId] = location.hash.slice(1).split("/").map(decodeURIComponent);
  return { classId: classId || undefined, lessonId: lessonId || undefined, studentId: studentId || undefined };
}

function go(r: Route) {
  const parts = [r.classId, r.lessonId, r.studentId].filter((p): p is string => !!p).map(encodeURIComponent);
  location.hash = parts.join("/");
}

window.addEventListener("hashchange", () => route().catch((err: unknown) => showFailure(root, err)));

// Coming back to the tab shows fresh progress: students may have played meanwhile.
window.addEventListener("focus", () => {
  if (!user || !shownPage) return;
  shownPage = "";
  drawerFor = "";
  route().catch((err: unknown) => showFailure(root, err));
});

async function route() {
  const r = readRoute();
  renderSidebar(r.classId);
  const cls = classes.find((c) => c.id === r.classId) ?? classes[0];
  if (!cls) return renderNoClasses();
  if (cls.id !== r.classId) return go({ classId: cls.id });
  // Opening or closing a student keeps the page as it is.
  if (shownPage === `${cls.id}/${r.lessonId ?? ""}`) await syncStudent(r);
  else await renderClass(cls.id, r);
}

/** The class and lesson the page shows, as "<class>/<lesson>". */
let shownPage = "";

// ---------- start ----------

async function start() {
  const u = await me();
  if (!u) {
    root.replaceChildren(
      authPage({
        role: "teacher",
        mode: "signin",
        signin: { title: "Sign in to teach", sub: "See where each student gets stuck." },
        signup: { title: "Create a teacher account", sub: "Make a class, share its code, and follow each student." },
        onDone: () => start().catch((err: unknown) => showFailure(root, err)),
      }),
    );
    return;
  }
  if (u.role !== "teacher") {
    location.replace("/");
    return;
  }
  user = u;
  [classes, catalog] = await Promise.all([api<ClassSummary[]>("GET", "/classes"), api<CatalogLesson[]>("GET", "/lessons")]);
  root.replaceChildren(el("div", "shell", el("nav", "sidebar"), el("main", "main", el("div", "page")), el("aside", "drawer")));
  await route();
}

const sidebar = () => root.querySelector<HTMLElement>(".sidebar")!;
const page = () => root.querySelector<HTMLElement>(".page")!;
const drawer = () => root.querySelector<HTMLElement>(".drawer")!;

// ---------- sidebar ----------

function renderSidebar(activeId: string | undefined) {
  const list = el("div", "nav-list");
  for (const c of classes) {
    const a = el("a", "nav-item", el("span", "nav-name", c.name), el("span", "nav-count", String(c.students)));
    a.href = `#${encodeURIComponent(c.id)}`;
    if (c.id === (activeId ?? classes[0]?.id)) a.setAttribute("aria-current", "page");
    list.append(a);
  }

  const add = button(icon(Plus), "icon-btn", () => {
    const form = newClassForm(() => form.remove());
    list.append(form);
    form.querySelector("input")!.focus();
  });
  add.setAttribute("aria-label", "New class");
  add.dataset.tip = "New class";

  const out = button(icon(LogOut), "icon-btn", async () => {
    await signOut();
    location.hash = "";
    location.reload();
  });
  out.setAttribute("aria-label", "Sign out");
  out.dataset.tip = "Sign out";

  sidebar().replaceChildren(
    brand(),
    el("div", "nav-head", el("span", "", "Classes"), add),
    list,
    el("div", "me", el("div", "me-text", el("b", "", user.name), el("span", "", user.email)), out),
  );
}

function newClassForm(onCancel: () => void) {
  const input = el("input");
  Object.assign(input, { placeholder: "Class name", required: true, maxLength: 80, autocomplete: "off" });
  input.setAttribute("aria-label", "Class name");
  const form = el("form", "nav-new", input);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = input.value.trim();
    if (!name) return;
    const cls = await api<ClassSummary>("POST", "/classes", { name });
    classes.push(cls);
    go({ classId: cls.id });
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") onCancel();
  });
  input.addEventListener("blur", () => {
    if (!input.value.trim()) onCancel();
  });
  return form;
}

function renderNoClasses() {
  const form = newClassForm(() => {});
  form.className = "inline-form";
  const submit = el("button", "btn btn-primary", "Create class");
  submit.type = "submit";
  form.append(submit);
  shownPage = "";
  page().replaceChildren(
    el("div", "empty", el("b", "", "Create your first class"), el("p", "muted", "You'll get a code to share with your students."), form),
  );
  form.querySelector("input")!.focus();
  closeDrawer();
}

// ---------- a class ----------

const joinLink = (code: string) => `${location.origin}/?join=${code}`;

async function renderClass(classId: string, r: Route) {
  let detail: ClassDetail;
  try {
    detail = await api<ClassDetail>("GET", `/classes/${classId}`);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return go({});
    throw err;
  }
  const assigned = catalog.filter((l) => detail.lessons.includes(l.id));
  const lesson = assigned.find((l) => l.id === r.lessonId) ?? assigned[0];
  if (lesson && lesson.id !== r.lessonId) return go({ classId, lessonId: lesson.id });

  const head = el(
    "header", "class-head",
    el("div", "class-title", el("b", "", detail.name), el("span", "muted", `${detail.students} ${detail.students === 1 ? "student" : "students"}`)),
    joinCode(detail.code),
  );
  const unassigned = catalog.filter((l) => !detail.lessons.includes(l.id));
  const tabs = el(
    "div", "tabs",
    ...assigned.map((l) => {
      const a = el("a", "tab", l.title);
      a.href = `#${encodeURIComponent(classId)}/${encodeURIComponent(l.id)}`;
      if (l.id === lesson?.id) a.setAttribute("aria-current", "page");
      return a;
    }),
    ...unassigned.map((l) =>
      button(el("span", "", icon(Plus), `Assign ${l.title}`), "tab add", async () => {
        await api("PUT", `/classes/${classId}/lessons/${l.id}`);
        go({ classId, lessonId: l.id });
      }),
    ),
    ...(lesson ? [openLesson(lesson.id)] : []),
  );

  const body: HTMLElement[] = [];
  if (!lesson) {
    body.push(el("div", "empty", el("b", "", "Assign a lesson"), el("p", "muted", "Students in this class see the lessons you assign.")));
  } else if (!detail.students) {
    body.push(
      el(
        "div", "empty",
        el("b", "", "No students yet"),
        el("p", "muted", "Share the join code or link. Students appear here as they join."),
        el("div", "big-code", detail.code),
      ),
    );
  } else {
    const report = await api<Report>("GET", `/classes/${classId}/lessons/${lesson.id}/report`);
    body.push(progressTable(report, classId), struggles(report));
  }

  page().replaceChildren(head, tabs, ...body);
  shownPage = `${classId}/${lesson?.id ?? ""}`;
  await syncStudent(r);
}

/** The lesson as students see it, to try it yourself. */
function openLesson(lessonId: string) {
  const a = el("a", "tab open", icon(Play), "Open lesson");
  a.href = `/lesson.html?id=${encodeURIComponent(lessonId)}`;
  return a;
}

/** Opens the replay drawer for the student in the address, and marks their row. */
async function syncStudent(r: Route) {
  for (const row of page().querySelectorAll<HTMLElement>("tr[data-student]")) {
    row.setAttribute("aria-selected", String(row.dataset.student === r.studentId));
  }
  if (r.classId && r.lessonId && r.studentId) await openDrawer(r.classId, r.lessonId, r.studentId);
  else closeDrawer();
}

function joinCode(code: string) {
  const copy = button(icon(Copy), "icon-btn", async () => {
    await navigator.clipboard.writeText(joinLink(code));
    copy.replaceChildren(icon(Check));
    copy.dataset.tip = "Copied";
    setTimeout(() => {
      copy.replaceChildren(icon(Copy));
      copy.dataset.tip = "Copy join link";
    }, 1600);
  });
  copy.setAttribute("aria-label", "Copy join link");
  copy.dataset.tip = "Copy join link";
  return el("div", "join", el("span", "muted", "Join code"), el("code", "code", code), copy);
}

// ---------- progress ----------

/** A student who needed help on a step: three or more wrong answers and hints together. */
const neededHelp = (s: StudentStep) => s.wrong + s.hints >= 3;

const STATUS: Record<StudentStep["status"], [string, typeof Circle]> = {
  solved: ["Solved", CircleCheck],
  in_progress: ["In progress", CircleDashed],
  not_started: ["Not started", Circle],
};

function cell(s: StudentStep) {
  const [label, ic] = STATUS[s.status];
  const td = el("td", `cell ${s.status}${neededHelp(s) ? " help" : ""}`, el("span", "status", icon(ic)));
  if (s.wrong) td.append(el("span", "n", icon(RotateCcw), String(s.wrong)));
  if (s.hints) td.append(el("span", "n", icon(Lightbulb), String(s.hints)));
  if (s.status !== "not_started") {
    const parts = [label, `${s.attempts} ${s.attempts === 1 ? "answer" : "answers"}`, `${s.hints} ${s.hints === 1 ? "hint" : "hints"}`, duration(s.seconds)];
    td.dataset.tip = parts.join(" · ");
  }
  return td;
}

function progressTable(report: Report, classId: string) {
  const steps = report.lesson.steps;
  const headRow = el(
    "tr", "",
    el("th", "student", "Student"),
    ...steps.map((s, i) => {
      return el("th", "step-col", el("span", "step-n", String(i + 1)), el("span", "step-t", s.title));
    }),
    el("th", "num", "Solved"),
    el("th", "num", "Active"),
  );
  const rows = report.students.map((st) => {
    const solved = st.steps.filter((s) => s.status === "solved").length;
    const tr = el(
      "tr", "row",
      el("td", "student", el("span", "", st.name)),
      ...st.steps.map(cell),
      el("td", "num mono", `${solved}/${steps.length}`),
      el("td", "num muted", st.lastActive ? ago(st.lastActive) : "–"),
    );
    tr.tabIndex = 0;
    tr.setAttribute("aria-label", `Open ${st.name}'s conversation`);
    const open = () => go({ classId, lessonId: report.lesson.id, studentId: st.id });
    tr.addEventListener("click", open);
    tr.addEventListener("keydown", (e) => {
      if (e.key === "Enter") open();
    });
    tr.dataset.student = st.id;
    return tr;
  });

  const legend = el(
    "div", "legend",
    el("span", "", icon(CircleCheck), "Solved"),
    el("span", "", icon(CircleDashed), "In progress"),
    el("span", "", icon(RotateCcw), "Wrong answers"),
    el("span", "", icon(Lightbulb), "Hints"),
    el("span", "help-key", el("i"), "Needed help: 3+ wrong answers and hints"),
  );

  return el(
    "section", "section",
    el("div", "section-head", el("b", "", "Progress"), el("span", "muted", "Select a student to replay their conversation")),
    el("div", "table-wrap", el("table", "grid", el("thead", "", headRow), el("tbody", "", ...rows))),
    legend,
  );
}

// ---------- where they struggle ----------

function struggles(report: Report) {
  const total = report.students.length;
  return el(
    "section", "section",
    el("div", "section-head", el("b", "", "Where they struggle"), el("span", "muted", "Wrong answers, grouped by the feedback they got")),
    el("div", "steps", ...report.steps.map((s, i) => stepBlock(s, i, total))),
  );
}

function stepBlock(s: StepSummary, i: number, total: number) {
  const stats = [
    `${s.solved}/${total} solved`,
    s.medianSeconds === null ? null : `median ${duration(s.medianSeconds)}`,
    s.hints ? `${s.hints} ${s.hints === 1 ? "hint" : "hints"} from ${s.studentsUsingHints} ${s.studentsUsingHints === 1 ? "student" : "students"}` : null,
    s.studentsExplained ? `${s.studentsExplained} read the explanation` : null,
  ].filter(Boolean);

  const groups = s.wrongAnswers.length
    ? s.wrongAnswers.map((g) => {
        const feedback = el("p", g.feedback ? "fb" : "fb none");
        setTex(feedback, g.feedback ?? "No matching misconception");
        const bar = el("span", "bar", el("i"));
        (bar.firstChild as HTMLElement).style.width = `${(g.students / Math.max(total, 1)) * 100}%`;
        return el(
          "div", "group",
          bar,
          el("span", "group-n", `${g.students} ${g.students === 1 ? "student" : "students"}`),
          el(
            "div", "group-body",
            feedback,
            el("div", s.answer === "typed" ? "inputs mono" : "inputs", ...g.inputs.map((inp) => el("span", "input", inp.text, ...(inp.count > 1 ? [el("em", "", `×${inp.count}`)] : [])))),
          ),
        );
      })
    : [el("p", "faint none-yet", !s.reached ? "No one has reached this step yet." : s.answer === "scene" ? "Answered in the scene." : "No wrong answers.")];

  return el(
    "div", "step",
    el("div", "step-head", el("span", "step-n", String(i + 1)), el("b", "", s.title), el("span", "stats", stats.join("  ·  "))),
    ...groups,
  );
}

// ---------- replay ----------

let drawerFor = "";

function closeDrawer() {
  drawerFor = "";
  delete drawer().dataset.open;
}

async function openDrawer(classId: string, lessonId: string, studentId: string) {
  const key = `${classId}/${lessonId}/${studentId}`;
  if (drawerFor === key) return;
  drawerFor = key;
  const { student, sessions } = await api<{ student: { name: string; email: string }; sessions: ReplaySession[] }>(
    "GET", `/classes/${classId}/lessons/${lessonId}/students/${studentId}/replay`,
  );
  if (drawerFor !== key) return;

  const close = button(icon(X), "icon-btn", () => go({ classId, lessonId }));
  close.setAttribute("aria-label", "Close");
  const thread = el("div", "replay");
  if (!sessions.length) thread.append(el("p", "faint none-yet", "Hasn't opened this lesson yet."));
  sessions.forEach((s, n) => thread.append(...replaySession(s, n)));

  drawer().replaceChildren(
    el("header", "drawer-head", el("div", "class-title", el("b", "", student.name), el("span", "muted", student.email)), close),
    thread,
  );
  drawer().dataset.open = "";
}

const TONE: Record<"hint" | "wrong" | "right" | "explain", [string, typeof Check]> = {
  hint: ["Hint", Lightbulb],
  explain: ["Explanation", BookOpen],
  wrong: ["Not quite", RotateCcw],
  right: ["Correct", Check],
};

const clock = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });

/** The conversation as the student saw it, styled like the lesson's chat. */
function replaySession(s: ReplaySession, n: number): HTMLElement[] {
  const out: HTMLElement[] = [el("div", "session-mark", el("b", "", `Session ${n + 1}`), `${day(s.startedAt)}, ${clock(s.startedAt)}`)];
  let lastTutor = false;
  for (const item of s.items) {
    if (item.kind === "step") {
      out.push(el("div", "divider", `Step ${item.index + 1}`, " · ", el("b", "", item.title), el("span", "time", clock(item.at))));
      lastTutor = false;
    } else if (item.kind === "learner") {
      out.push(el("div", `msg learner${item.mono ? " mono" : ""}`, item.text));
      lastTutor = false;
    } else {
      const body = el("div", "body");
      if (item.tone) {
        const [label, ic] = TONE[item.tone];
        body.append(el("span", "tag", icon(ic), label));
      }
      for (const t of item.text) {
        const p = el("p");
        setTex(p, t);
        body.append(p);
      }
      out.push(el("div", `msg tutor${item.tone ? ` ${item.tone}` : ""}`, el("span", lastTutor ? "avatar hidden" : "avatar"), body));
      lastTutor = true;
    }
  }
  return out;
}

document.addEventListener("keydown", (e) => {
  const r = readRoute();
  if (e.key === "Escape" && r.studentId) go({ classId: r.classId, lessonId: r.lessonId });
});

start().catch((err: unknown) => showFailure(root, err));
