// What the teacher and student pages share: talking to the API, building DOM,
// and the sign-in / sign-up form.

import { createElement, type IconNode } from "lucide";
import type { Role, User } from "../../server/auth.ts";

export type { Role, User };

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/** Calls the API; throws ApiError with the server's message when the response isn't ok. */
export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new ApiError(res.status, data.error ?? "Something went wrong. Try again.");
  return data as T;
}

export const me = () => api<{ user: User | null }>("GET", "/auth/me").then((r) => r.user);
export const signOut = () => api("POST", "/auth/signout");

export const icon = (node: IconNode) => createElement(node, { "aria-hidden": "true" });

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", ...children: (Node | string)[]) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...children);
  return e;
}

export function button(label: string | Node, cls: string, onClick: () => void) {
  const b = el("button", cls, label);
  b.type = "button";
  b.addEventListener("click", onClick);
  return b;
}

/** The app's mark: the tutor's coral orb and the product name. */
export function brand(sub?: string) {
  return el("div", "brand", el("span", "orb"), el("b", "", "Math Viz Sims"), ...(sub ? [el("span", "brand-sub", sub)] : []));
}

/** Replaces the page with an error and a way to retry; for failures the page can't recover from. */
export function showFailure(root: HTMLElement, err: unknown) {
  console.error(err);
  const message = err instanceof ApiError ? err.message : "Couldn't reach the server.";
  root.replaceChildren(
    el("main", "auth", el("div", "auth-col", brand(), el("div", "auth-head", el("b", "", message), el("p", "muted", "Check your connection and try again.")),
      button("Reload", "btn btn-primary", () => location.reload()))),
  );
}

/** "2m 05s", "45s", "1h 10m". */
export function duration(seconds: number): string {
  const s = Math.round(seconds);
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
  return `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}m`;
}

/** "just now", "5m ago", "3h ago", "2d ago", or a date. */
export function ago(iso: string): string {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

// ---------- sign in / sign up ----------

type AuthCopy = { title: string; sub?: string };

/**
 * A full-page sign-in form that can switch to creating an account of `role`.
 * Resolves `onDone` with the signed-in user.
 */
export function authPage(opts: {
  role: Role;
  mode: "signin" | "signup";
  signin: AuthCopy;
  signup: AuthCopy;
  onDone: (user: User) => void;
  /** Shown under the form. */
  footer?: Node;
}): HTMLElement {
  let mode = opts.mode;
  const root = el("main", "auth");

  function field(label: string, input: HTMLInputElement) {
    return el("label", "field", el("span", "", label), input);
  }
  function input(name: string, type: string, autocomplete: string) {
    const i = el("input");
    Object.assign(i, { name, type, autocomplete, required: true, spellcheck: false });
    return i;
  }

  function render() {
    const copy = mode === "signin" ? opts.signin : opts.signup;
    const name = input("name", "text", "name");
    const email = input("email", "email", "email");
    const password = input("password", "password", mode === "signin" ? "current-password" : "new-password");
    if (mode === "signup") password.minLength = 8;
    const error = el("p", "form-error");
    error.setAttribute("role", "alert");
    const submit = el("button", "btn btn-primary wide", mode === "signin" ? "Sign in" : "Create account");
    submit.type = "submit";

    const form = el(
      "form", "auth-form",
      ...(mode === "signup" ? [field("Name", name)] : []),
      field("Email", email),
      field(mode === "signup" ? "Password (8+ characters)" : "Password", password),
      error,
      submit,
    );
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      submit.disabled = true;
      error.textContent = "";
      try {
        const { user } =
          mode === "signin"
            ? await api<{ user: User }>("POST", "/auth/signin", { email: email.value, password: password.value })
            : await api<{ user: User }>("POST", "/auth/signup", { name: name.value, email: email.value, password: password.value, role: opts.role });
        opts.onDone(user);
      } catch (err) {
        error.textContent = err instanceof Error ? err.message : String(err);
        submit.disabled = false;
      }
    });

    const other = mode === "signin" ? "Create an account" : "Sign in";
    const toggle = button(other, "link", () => {
      mode = mode === "signin" ? "signup" : "signin";
      render();
    });

    root.replaceChildren(
      el(
        "div", "auth-col",
        brand(),
        el("div", "auth-head", el("b", "", copy.title), ...(copy.sub ? [el("p", "muted", copy.sub)] : [])),
        form,
        el("p", "muted switch", mode === "signin" ? "New here? " : "Have an account? ", toggle),
        ...(opts.footer ? [opts.footer] : []),
      ),
    );
    requestAnimationFrame(() => (mode === "signup" ? name : email).focus()); // once the page is in the document
  }

  render();
  return root;
}
