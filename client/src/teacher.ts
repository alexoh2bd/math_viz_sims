// The teacher dashboard: your classes on the left, each opening onto its
// lessons; for the open lesson, each student's progress, where the class goes wrong, and any
// student's conversation replayed.
//
// The address says what's open: #<class>/<lesson>/<student>/<step>, each part
// optional; with a step, the student's replay opens at that step.

import { BookOpen, Check, ChevronRight, Circle, CircleCheck, CircleDashed, Copy, Lightbulb, LogOut, NotebookPen, Play, Plus, RotateCcw, X } from "lucide";
import type { CatalogLesson, ClassDetail, ClassSummary } from "../../server/classes.ts";
import { NEEDED_HELP_AT, neededHelp, type MistakeGroup, type Question, type Report, type ReplaySession, type StudentStep } from "../../shared/report.ts";
import { ago, api, ApiError, authPage, brand, button, duration, el, icon, me, showFailure, signOut, type User } from "./account.ts";
import { setTex } from "./tex.ts";

const root = document.getElementById("root")!;

let user: User;
let classes: ClassSummary[] = [];
let catalog: CatalogLesson[] = [];

// ---------- routing ----------

type Route = { classId?: string; lessonId?: string; studentId?: string; stepId?: string };

function readRoute(): Route {
  const [classId, lessonId, studentId, stepId] = location.hash.slice(1).split("/").map(decodeURIComponent);
  return { classId: classId || undefined, lessonId: lessonId || undefined, studentId: studentId || undefined, stepId: stepId || undefined };
}

function go(r: Route) {
  const parts = [r.classId, r.lessonId, r.studentId, r.studentId && r.stepId].filter((p): p is string => !!p).map(encodeURIComponent);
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
  const cls = classes.find((c) => c.id === r.classId) ?? classes[0];
  renderSidebar(cls?.id, r.lessonId);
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

/** Classes whose lessons are showing in the sidebar. Opening a class unfolds it; the teacher can fold it again. */
const expanded = new Set<string>();
let unfoldedFor: string | undefined;

function renderSidebar(activeClass: string | undefined, activeLesson: string | undefined) {
  if (activeClass && activeClass !== unfoldedFor) expanded.add(activeClass);
  unfoldedFor = activeClass;
  const list = el("ul", "nav-list");
  for (const c of classes) list.append(classNode(c, c.id === activeClass, activeLesson));

  const add = button(icon(Plus), "icon-btn", () => {
    const form = newClassForm(() => item.remove());
    const item = el("li", "", form);
    list.append(item);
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

/** A class in the sidebar: its name, and under it the lessons it has, then the rest to assign. */
function classNode(c: ClassSummary, active: boolean, activeLesson: string | undefined) {
  const group = el("ul", "nav-lessons");
  group.id = `lessons-${c.id}`;
  for (const id of c.lessons) {
    const l = catalog.find((x) => x.id === id);
    if (!l) continue;
    const a = el("a", "nav-item nav-lesson", el("span", "nav-name", l.title));
    a.href = `#${encodeURIComponent(c.id)}/${encodeURIComponent(l.id)}`;
    a.title = l.title;
    if (active && l.id === activeLesson) a.setAttribute("aria-current", "page");
    group.append(el("li", "", a));
  }
  const unassigned = catalog.filter((l) => !c.lessons.includes(l.id));
  if (unassigned.length) group.append(el("li", "", assignMenu(c, unassigned)));

  const open = expanded.has(c.id);
  const toggle = button(icon(ChevronRight), "nav-toggle", () => {
    const now = !node.hasAttribute("data-open");
    node.toggleAttribute("data-open", now);
    toggle.setAttribute("aria-expanded", String(now));
    if (now) expanded.add(c.id);
    else expanded.delete(c.id);
  });
  toggle.setAttribute("aria-expanded", String(open));
  toggle.setAttribute("aria-controls", group.id);
  toggle.setAttribute("aria-label", `${c.name}: lessons`);

  const name = el("a", "nav-item nav-class", el("span", "nav-name", c.name), el("span", "nav-count", String(c.students)));
  name.href = `#${encodeURIComponent(c.id)}`;
  if (active) name.dataset.active = "";
  const node = el("li", "nav-node", el("div", "nav-row", toggle, name), el("div", "nav-fold", el("div", "", group)));
  if (open) node.dataset.open = "";
  return node;
}

/** Lessons not yet given to the class, behind one quiet row. */
function assignMenu(c: ClassSummary, lessons: CatalogLesson[]) {
  const menu = el("details", "nav-assign");
  menu.open = c.lessons.length === 0;
  menu.append(
    el("summary", "nav-item", icon(Plus), el("span", "nav-name", "Assign a lesson")),
    el(
      "ul", "",
      ...lessons.map((l) => {
        const b = button(el("span", "nav-name", l.title), "nav-item", async () => {
          await api("PUT", `/classes/${c.id}/lessons/${l.id}`);
          c.lessons = [...c.lessons, l.id];
          go({ classId: c.id, lessonId: l.id });
        });
        b.title = `Assign ${l.title}`;
        return el("li", "", b);
      }),
    ),
  );
  return menu;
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
    el(
      "div", "class-title",
      el("span", "muted", `${detail.name} · ${plural(detail.students, "student")}`),
      el("b", "", lesson?.title ?? detail.name),
    ),
    el("div", "class-actions", ...(lesson ? [openLesson(lesson.id)] : []), joinCode(detail.code)),
  );

  const body: HTMLElement[] = [];
  if (!lesson) {
    body.push(el("div", "empty", el("b", "", "Assign a lesson"), el("p", "muted", "Pick one under the class on the left. Students see the lessons you assign.")));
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
    body.push(progressTable(report, classId), struggles(report, classId));
  }

  page().replaceChildren(head, ...body);
  shownPage = `${classId}/${lesson?.id ?? ""}`;
  await syncStudent(r);
}

/** The lesson as students see it, to try it yourself. */
function openLesson(lessonId: string) {
  const a = el("a", "open-lesson", icon(Play), "Open lesson");
  a.href = `/lesson.html?id=${encodeURIComponent(lessonId)}`;
  return a;
}

/** Opens the replay drawer for the student in the address, and marks their row. */
async function syncStudent(r: Route) {
  for (const row of page().querySelectorAll<HTMLElement>("tr[data-student]")) {
    row.setAttribute("aria-selected", String(row.dataset.student === r.studentId));
  }
  if (r.classId && r.lessonId && r.studentId) await openDrawer(r.classId, r.lessonId, r.studentId, r.stepId);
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

const STATUS: Record<StudentStep["status"], [string, typeof Circle]> = {
  solved: ["Solved", CircleCheck],
  in_progress: ["In progress", CircleDashed],
  not_started: ["Not started", Circle],
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function cell(s: StudentStep, open: () => void) {
  const [label, ic] = STATUS[s.status];
  const td = el("td", `cell ${s.status}${neededHelp(s) ? " help" : ""}`, el("span", "status", icon(ic)));
  if (s.wrong) td.append(el("span", "n", icon(RotateCcw), String(s.wrong)));
  if (s.hints) td.append(el("span", "n", icon(Lightbulb), String(s.hints)));
  if (s.status !== "not_started") {
    td.dataset.tip = [label, plural(s.attempts, "answer"), plural(s.hints, "hint"), duration(s.seconds)].join(" · ");
    td.addEventListener("click", (e) => {
      e.stopPropagation(); // the row opens the replay at the top; a cell opens it at this step
      open();
    });
  }
  return td;
}

/** The step the class had most trouble with: the most students who needed help, then the most still stuck. */
function hardestStep(report: Report): number {
  let best = -1;
  report.steps.forEach((s, i) => {
    const b = report.steps[best];
    if (!s.neededHelp) return;
    if (!b || s.neededHelp > b.neededHelp || (s.neededHelp === b.neededHelp && s.reached - s.solved > b.reached - b.solved)) best = i;
  });
  return best;
}

function progressTable(report: Report, classId: string) {
  const steps = report.lesson.steps;
  const lessonId = report.lesson.id;
  const hardest = hardestStep(report);
  const headRow = el(
    "tr", "",
    el("th", "student", "Student"),
    ...steps.map((s, i) => el("th", "step-col", el("span", "step-n", String(i + 1)), el("span", "step-t", s.title))),
    el("th", "num", "Solved"),
    el("th", "num", "Active"),
  );
  const rows = report.students.map((st) => {
    const solved = st.steps.filter((s) => s.status === "solved").length;
    const tr = el(
      "tr", "row",
      el("td", "student", el("span", "", st.name)),
      ...st.steps.map((s, i) => cell(s, () => go({ classId, lessonId, studentId: st.id, stepId: steps[i]!.id }))),
      el("td", "num mono", `${solved}/${steps.length}`),
      el("td", "num muted", st.lastActive ? ago(st.lastActive) : "–"),
    );
    tr.tabIndex = 0;
    tr.setAttribute("aria-label", `Open ${st.name}'s conversation`);
    const open = () => go({ classId, lessonId, studentId: st.id });
    tr.addEventListener("click", open);
    tr.addEventListener("keydown", (e) => {
      if (e.key === "Enter") open();
    });
    tr.dataset.student = st.id;
    return tr;
  });

  // The class as a whole, under each step: how many solved it, and how long it usually took.
  const total = report.students.length;
  const footRow = el(
    "tr", "",
    el("td", "student muted", "Class"),
    ...report.steps.map((s, i) => {
      const td = el(
        "td", i === hardest ? "foot hardest" : "foot",
        el("span", "mono", `${s.solved}/${total}`),
        ...(s.medianSeconds === null ? [] : [el("span", "faint mono", duration(s.medianSeconds))]),
      );
      td.dataset.tip = [
        `${s.solved} of ${total} solved`,
        s.medianSeconds === null ? null : `median ${duration(s.medianSeconds)}`,
        `${s.neededHelp} needed help`,
        s.studentsExplained ? `${s.studentsExplained} read the explanation` : null,
      ].filter(Boolean).join(" · ");
      return td;
    }),
    el("td"),
    el("td"),
  );

  const legend = el(
    "div", "legend",
    el("span", "", icon(CircleCheck), "Solved"),
    el("span", "", icon(CircleDashed), "In progress"),
    el("span", "", icon(RotateCcw), "Wrong answers"),
    el("span", "", icon(Lightbulb), "Hints"),
    el("span", "help-key", el("i"), `Needed help: ${NEEDED_HELP_AT}+ wrong answers and hints`),
  );

  return el(
    "section", "section",
    el("div", "section-head", el("b", "", "Progress"), el("span", "muted", "Select a student or a step to replay their conversation")),
    el("div", "table-wrap", el("table", "grid", el("thead", "", headRow), el("tbody", "", ...rows), el("tfoot", "", footRow))),
    legend,
  );
}

// ---------- where they struggle ----------

const MISTAKES_SHOWN = 5;
const QUESTIONS_SHOWN = 4;

/** What the teacher opened in this section; kept when the page refreshes. */
const opened = new Set<string>();

type ClassMistake = MistakeGroup & { stepIndex: number; stepId: string; picked: boolean };
type ClassQuestion = Question & { stepIndex: number; stepId: string };

function struggles(report: Report, classId: string) {
  const scope = `${classId}/${report.lesson.id}`;
  const replayAt = (studentId: string, stepId: string) => go({ classId, lessonId: report.lesson.id, studentId, stepId });

  const mistakes: ClassMistake[] = report.steps
    .flatMap((s, i) => s.mistakes.map((m) => ({ ...m, stepIndex: i, stepId: s.id, picked: s.answer !== "typed" })))
    .sort((a, b) => b.students.length - a.students.length || b.answers - a.answers || a.stepIndex - b.stepIndex);
  const questions: ClassQuestion[] = report.steps
    .flatMap((s, i) => s.questions.map((q) => ({ ...q, stepIndex: i, stepId: s.id })))
    .sort((a, b) => b.at.localeCompare(a.at));

  const parts: HTMLElement[] = [headline(report)];
  if (mistakes.length) {
    parts.push(
      el("div", "sub-head", el("span", "", "Common mistakes"), el("span", "faint", "Select one for what they wrote and who")),
      showMore(`${scope}:mistakes`, mistakes, MISTAKES_SHOWN, (m) => mistakeRow(m, `${scope}:${m.stepId}:${m.mistake ?? ""}`, report.students.length, replayAt)),
    );
  }
  if (questions.length) {
    parts.push(
      el("div", "sub-head", el("span", "", "Asked the tutor"), el("span", "faint", "Latest first")),
      showMore(`${scope}:questions`, questions, QUESTIONS_SHOWN, (q) => questionRow(q, replayAt)),
    );
  }
  return el("section", "section", el("div", "section-head", el("b", "", "Where they struggle")), ...parts);
}

/** One plain sentence: where the class had the most trouble. */
function headline(report: Report) {
  const line = el("p", "headline");
  const i = hardestStep(report);
  const s = report.steps[i];
  if (!report.steps.some((x) => x.reached)) line.append(el("span", "muted", "No one has started this lesson yet."));
  else if (!s) line.append("No one has needed much help so far.");
  else {
    line.append(
      `Most trouble on step ${i + 1}, `,
      el("b", "", s.title),
      `: ${s.neededHelp} of the ${plural(s.reached, "student")} who reached it needed help.`,
    );
  }
  return line;
}

/** The first `shown` items, and a button for the rest. */
function showMore<T>(key: string, items: T[], shown: number, render: (item: T) => HTMLElement) {
  const list = el("div", "list", ...items.slice(0, opened.has(key) ? items.length : shown).map(render));
  if (items.length > shown && !opened.has(key)) {
    const more = button(`Show all ${items.length}`, "more", () => {
      opened.add(key);
      more.remove();
      list.append(...items.slice(shown).map(render));
    });
    list.append(more);
  }
  return list;
}

const firstNames = (students: { name: string }[]) => students.map((s) => s.name.split(" ")[0]).join(", ");

function mistakeRow(m: ClassMistake, key: string, total: number, replayAt: (studentId: string, stepId: string) => void) {
  const name = el("span", m.mistake ? "m-name" : "m-name other");
  setTex(name, m.mistake ?? "Other wrong answers");
  const bar = el("span", "bar", el("i"));
  (bar.firstChild as HTMLElement).style.width = `${(m.students.length / Math.max(total, 1)) * 100}%`;

  const head = button(
    el("span", "m-line", bar, el("span", "m-n", String(m.students.length)), name, el("span", "m-step", `Step ${m.stepIndex + 1}`), el("span", "m-who", firstNames(m.students)), icon(ChevronRight)),
    "m-head",
    () => {
      const open = head.getAttribute("aria-expanded") !== "true";
      head.setAttribute("aria-expanded", String(open));
      if (open) opened.add(key);
      else opened.delete(key);
    },
  );
  head.setAttribute("aria-expanded", String(opened.has(key)));

  const feedback = el("dd");
  if (m.feedback) setTex(feedback, m.feedback);
  const detail = el(
    "dl", "m-detail",
    el("dt", "", m.picked ? "Picked" : "Wrote"),
    el("dd", "inputs", ...m.inputs.map((inp) => el("span", "input", tex(el("span"), inp.text), ...(inp.count > 1 ? [el("em", "", `×${inp.count}`)] : [])))),
    ...(m.feedback ? [el("dt", "", "Lesson replied"), feedback] : []),
    el("dt", "", "Students"),
    el("dd", "who", ...m.students.map((s) => button(s.name, "link", () => replayAt(s.id, m.stepId)))),
  );
  return el("div", "mistake", head, detail);
}

function questionRow(q: ClassQuestion, replayAt: (studentId: string, stepId: string) => void) {
  return button(
    el("span", "q-line", tex(el("span", "q-text"), `“${q.text}”`), el("span", "q-who", `${q.name} · step ${q.stepIndex + 1}`), el("span", "q-when", ago(q.at))),
    "q-row",
    () => replayAt(q.studentId, q.stepId),
  );
}

// ---------- replay ----------

let drawerFor = "";

function closeDrawer() {
  drawerFor = "";
  delete drawer().dataset.open;
}

async function openDrawer(classId: string, lessonId: string, studentId: string, stepId?: string) {
  const key = `${classId}/${lessonId}/${studentId}`;
  if (drawerFor === key) return showStep(lessonId, stepId);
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
  showStep(lessonId, stepId);
}

/** Scrolls the replay to where the student first reached a step. */
function showStep(lessonId: string, stepId: string | undefined) {
  const index = catalog.find((l) => l.id === lessonId)?.steps.findIndex((s) => s.id === stepId) ?? -1;
  const divider = index < 0 ? null : drawer().querySelector<HTMLElement>(`.divider[data-step="${index}"]`);
  const thread = divider?.closest<HTMLElement>(".replay");
  if (!divider || !thread) return;
  const top = thread.scrollTop + divider.getBoundingClientRect().top - thread.getBoundingClientRect().top - 16;
  thread.scrollTo({ top, behavior: thread.scrollTop ? "smooth" : "instant" });
  delete divider.dataset.flash;
  void divider.offsetWidth; // restart the animation
  divider.dataset.flash = "";
}

const TONE: Record<"hint" | "wrong" | "right" | "explain", [string, typeof Check]> = {
  hint: ["Hint", Lightbulb],
  explain: ["Explanation", BookOpen],
  wrong: ["Not quite", RotateCcw],
  right: ["Correct", Check],
};

/** `node` with `text` set in it, its $...$ maths rendered. */
function tex<T extends HTMLElement>(node: T, text: string): T {
  setTex(node, text);
  return node;
}

const clock = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });

/** The conversation as the student saw it, styled like the lesson's chat. */
function replaySession(s: ReplaySession, n: number): HTMLElement[] {
  const out: HTMLElement[] = [el("div", "session-mark", el("b", "", `Session ${n + 1}`), `${day(s.startedAt)}, ${clock(s.startedAt)}`)];
  for (const item of s.items) {
    if (item.kind === "step") {
      const divider = el("div", "divider", `Step ${item.index + 1}`, " · ", el("b", "", item.title), el("span", "time", clock(item.at)));
      divider.dataset.step = String(item.index);
      out.push(divider);
    } else if (item.kind === "learner") {
      out.push(tex(el("div", "msg learner"), item.text));
    } else if (item.kind === "board") {
      const text = tex(el("span", "text"), item.text);
      out.push(el("div", `msg board-line ${item.by}`, icon(NotebookPen), el("span", "who", item.by === "tutor" ? "Tutor's note" : "On the board"), text));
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
      out.push(el("div", `msg tutor${item.tone ? ` ${item.tone}` : ""}`, body));
    }
  }
  return out;
}

document.addEventListener("keydown", (e) => {
  const r = readRoute();
  if (e.key === "Escape" && r.studentId) go({ classId: r.classId, lessonId: r.lessonId });
});

start().catch((err: unknown) => showFailure(root, err));
