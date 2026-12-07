// Home, at /: the lesson catalog, open to anyone. Signed in, a student also
// sees their classes' lessons; teachers go on to their dashboard.
//
// A join link is /?join=CODE: after signing in, you're in the class.

import { ArrowRight, LogOut } from "lucide";
import type { Assignment, CatalogLesson } from "../../server/classes.ts";
import { api, authPage, brand, button, el, icon, me, showFailure, signOut, type User } from "./account.ts";

const root = document.getElementById("root")!;
const params = new URLSearchParams(location.search);

const lessonUrl = (id: string) => `/lesson.html?id=${encodeURIComponent(id)}`;

async function start() {
  const user = await me();
  const code = params.get("join");
  if (!user && !code) {
    await renderCatalog();
    return;
  }
  if (!user) {
    const cls = code ? await api<{ className: string; teacher: string }>("GET", `/join/${encodeURIComponent(code)}`).catch(() => null) : null;
    const joining = cls ? `Join ${cls.className}` : null;
    root.replaceChildren(
      authPage({
        role: "student",
        mode: code ? "signup" : "signin",
        signin: { title: joining ?? "Sign in to your lessons", sub: cls ? `With ${cls.teacher}. Sign in to join.` : undefined },
        signup: { title: joining ?? "Create your account", sub: cls ? `With ${cls.teacher}.` : "Then join your class with the code your teacher gave you." },
        onDone: () => start().catch((err: unknown) => showFailure(root, err)),
        footer: code ? undefined : tryLink(),
      }),
    );
    return;
  }
  if (user.role !== "student") {
    location.replace("/teacher.html");
    return;
  }

  let notice: string | null = null;
  if (code) {
    try {
      notice = `You joined ${(await api<{ className: string }>("POST", "/join", { code })).className}.`;
    } catch (err) {
      notice = err instanceof Error ? err.message : String(err);
    }
    history.replaceState(null, "", location.pathname); // don't join again on reload
  }
  await renderHome(user, notice);
}

/** Back from the sign-in form to the lessons, which need no account. */
function tryLink() {
  const a = el("a", "link", "Browse the lessons without an account");
  a.href = "/";
  return el("p", "muted try", a);
}

/** Stewart's chapter titles (Early Transcendentals), for grouping by section. */
const CHAPTERS: Record<string, string> = {
  "12": "Vectors and the Geometry of Space",
  "13": "Vector Functions",
  "14": "Partial Derivatives",
  "15": "Multiple Integrals",
  "16": "Vector Calculus",
};

const bySection = (a: CatalogLesson, b: CatalogLesson) => a.section.localeCompare(b.section, undefined, { numeric: true });

/** Every lesson, grouped by chapter, in textbook order. */
async function catalog(): Promise<HTMLElement[]> {
  const all = (await api<CatalogLesson[]>("GET", "/lessons")).sort(bySection);
  const chapters = [...new Set(all.map((l) => l.section.split(".")[0]!))];
  return chapters.map((ch) =>
    el(
      "section", "class",
      el("div", "class-label", el("b", "", `Chapter ${ch}`), el("span", "muted", CHAPTERS[ch] ?? "")),
      ...all
        .filter((l) => l.section.split(".")[0] === ch)
        .map((l) => {
          const link = el(
            "a", "lesson entry",
            el("span", "sec", l.section),
            el("span", "entry-text", el("span", "lesson-title", l.title), el("span", "hook muted", l.hook)),
            icon(ArrowRight),
          );
          link.href = lessonUrl(l.id);
          return link;
        }),
    ),
  );
}

async function renderCatalog() {
  const signIn = el("button", "btn btn-ghost", "Sign in");
  signIn.type = "button";
  signIn.addEventListener("click", () =>
    root.replaceChildren(
      authPage({
        role: "student",
        mode: "signin",
        signin: { title: "Sign in to your lessons" },
        signup: { title: "Create your account", sub: "Then join your class with the code your teacher gave you." },
        onDone: () => start().catch((err: unknown) => showFailure(root, err)),
        footer: tryLink(),
      }),
    ),
  );
  root.replaceChildren(
    el("header", "topbar", brand(), signIn),
    el(
      "main", "home",
      el("div", "intro", el("h1", "", "See multivariable calculus in 3D"), el("p", "muted", "Short lessons that follow Stewart's Calculus. Each one starts from a real situation you can turn, slice and measure. No account needed.")),
      ...(await catalog()),
    ),
  );
}

async function renderHome(user: User, notice: string | null) {
  const assignments = await api<Assignment[]>("GET", "/assignments");

  const out = button(icon(LogOut), "icon-btn tip-below", async () => {
    await signOut();
    location.reload();
  });
  out.setAttribute("aria-label", "Sign out");
  out.dataset.tip = "Sign out";

  const classes = assignments.map((a) =>
    el(
      "section", "class",
      el("div", "class-label", el("b", "", a.className), el("span", "muted", a.teacher)),
      ...(a.lessons.length
        ? a.lessons.map((l) => {
            const link = el(
              "a", "lesson",
              el("span", "lesson-title", l.title),
              el("span", "segs", ...Array.from({ length: l.steps }, (_, i) => el("span", i < l.solved ? "seg done" : "seg"))),
              el("span", "count", `${l.solved}/${l.steps}`),
              icon(ArrowRight),
            );
            link.href = lessonUrl(l.id);
            return link;
          })
        : [el("p", "faint none-yet", "Nothing assigned yet.")]),
    ),
  );

  root.replaceChildren(
    el("header", "topbar", brand(), el("div", "me", el("span", "muted", user.name), out)),
    el(
      "main", "home",
      ...(notice ? [el("p", "notice", notice)] : []),
      ...(classes.length ? classes : [el("div", "empty", el("b", "", "Join your class"), el("p", "muted", "Enter the code your teacher gave you."))]),
      el("h2", "all-lessons muted", "All lessons"),
      ...(await catalog()),
      joinForm(user),
    ),
  );
}

function joinForm(user: User) {
  const input = el("input");
  Object.assign(input, { placeholder: "Class code", required: true, autocomplete: "off", spellcheck: false, maxLength: 12 });
  input.setAttribute("aria-label", "Class code");
  const submit = el("button", "btn btn-primary", "Join");
  submit.type = "submit";
  const error = el("p", "form-error");
  const form = el("form", "join-form", el("span", "muted", "Join a class"), el("div", "inline-form", input, submit), error);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    error.textContent = "";
    try {
      const { className } = await api<{ className: string }>("POST", "/join", { code: input.value });
      await renderHome(user, `You joined ${className}.`);
    } catch (err) {
      error.textContent = err instanceof Error ? err.message : String(err);
    }
  });
  return form;
}

start().catch((err: unknown) => showFailure(root, err));
