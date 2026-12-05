// Home, at /: sign in (or sign up from a join link), then a student's lessons
// from their classes; teachers go on to their dashboard.
//
// A join link is /?join=CODE: after signing in, you're in the class.

import { ArrowRight, LogOut } from "lucide";
import type { Assignment } from "../../server/classes.ts";
import { api, authPage, brand, button, el, icon, me, showFailure, signOut, type User } from "./account.ts";

const root = document.getElementById("root")!;
const params = new URLSearchParams(location.search);

const lessonUrl = (id: string) => `/lesson.html?id=${encodeURIComponent(id)}`;

async function start() {
  const user = await me();
  const code = params.get("join");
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

/** For a demo without an account: the lesson, played anonymously. */
function tryLink() {
  const a = el("a", "link", "Try a lesson without an account");
  a.href = "/lesson.html";
  return el("p", "muted try", a);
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
