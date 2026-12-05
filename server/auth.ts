import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { Context } from "hono";
import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";

// Accounts: email + password, hashed with scrypt. Signing in creates a random
// token kept in an httpOnly cookie; the database stores only its SHA-256, so a
// leaked database can't be used to sign in.

export type Role = "teacher" | "student";
export type User = { id: string; name: string; email: string; role: Role };

const COOKIE = "sid";
const SESSION_DAYS = 30;
const MIN_PASSWORD = 8;

// ---------- passwords ----------

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 32 };

function derive(password: string, salt: Buffer, opts: { N: number; r: number; p: number; keylen: number }): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(password, salt, opts.keylen, { N: opts.N, r: opts.r, p: opts.p }, (err, key) => (err ? reject(err) : resolve(key))),
  );
}

/** "scrypt$N$r$p$salt$hash", so the cost can be raised later without breaking old hashes. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, SCRYPT);
  return ["scrypt", SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString("base64"), key.toString("base64")].join("$");
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, N, r, p, salt, hash] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64");
  const key = await derive(password, Buffer.from(salt, "base64"), { N: Number(N), r: Number(r), p: Number(p), keylen: expected.length });
  return timingSafeEqual(key, expected);
}

// Checked against when the email is unknown, so a wrong email takes as long as a wrong password.
const DUMMY_HASH = await hashPassword(randomUUID());

// ---------- sign-in sessions ----------

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

function startAuthSession(db: DatabaseSync, c: Context, userId: string) {
  const token = randomBytes(32).toString("base64url");
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_DAYS * 86_400_000);
  db.prepare("INSERT INTO auth_sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)").run(
    sha256(token), userId, now.toISOString(), expires.toISOString(),
  );
  setCookie(c, COOKIE, token, {
    httpOnly: true,
    sameSite: "Lax",
    secure: new URL(c.req.url).protocol === "https:",
    path: "/",
    expires,
  });
}

/** The signed-in user, or null. */
export function currentUser(db: DatabaseSync, c: Context): User | null {
  const token = getCookie(c, COOKIE);
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT u.id, u.name, u.email, u.role FROM auth_sessions a JOIN users u ON u.id = a.user_id
       WHERE a.token_hash = ? AND a.expires_at > ?`,
    )
    .get(sha256(token), new Date().toISOString()) as User | undefined;
  return row ? { id: row.id, name: row.name, email: row.email, role: row.role } : null;
}

// ---------- routes ----------

const normaliseEmail = (s: string) => s.trim().toLowerCase();

async function body(c: Context): Promise<Record<string, unknown>> {
  const b: unknown = await c.req.json().catch(() => null);
  return b && typeof b === "object" ? (b as Record<string, unknown>) : {};
}

export function authRoutes(db: DatabaseSync) {
  const app = new Hono();

  app.post("/auth/signup", async (c) => {
    const b = await body(c);
    const name = typeof b.name === "string" ? b.name.trim() : "";
    const email = typeof b.email === "string" ? normaliseEmail(b.email) : "";
    const password = typeof b.password === "string" ? b.password : "";
    const role = b.role;
    if (!name || name.length > 80) return c.json({ error: "Enter your name." }, 400);
    if (!/^[^\s@]+@[^\s@]+$/.test(email)) return c.json({ error: "Enter a valid email." }, 400);
    if (password.length < MIN_PASSWORD) return c.json({ error: `Use at least ${MIN_PASSWORD} characters for the password.` }, 400);
    if (role !== "teacher" && role !== "student") return c.json({ error: "role must be teacher or student" }, 400);
    if (db.prepare("SELECT 1 FROM users WHERE email = ?").get(email)) {
      return c.json({ error: "An account with this email already exists. Sign in instead." }, 409);
    }

    const user: User = { id: randomUUID(), name, email, role };
    db.prepare("INSERT INTO users (id, email, name, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(
      user.id, email, name, role, await hashPassword(password), new Date().toISOString(),
    );
    startAuthSession(db, c, user.id);
    return c.json({ user }, 201);
  });

  app.post("/auth/signin", async (c) => {
    const b = await body(c);
    const email = typeof b.email === "string" ? normaliseEmail(b.email) : "";
    const password = typeof b.password === "string" ? b.password : "";
    const row = db.prepare("SELECT id, name, email, role, password_hash FROM users WHERE email = ?").get(email) as
      | (User & { password_hash: string })
      | undefined;
    const ok = await verifyPassword(password, row?.password_hash ?? DUMMY_HASH);
    if (!row || !ok) return c.json({ error: "That email and password don't match." }, 401);
    startAuthSession(db, c, row.id);
    const user: User = { id: row.id, name: row.name, email: row.email, role: row.role };
    return c.json({ user });
  });

  app.post("/auth/signout", (c) => {
    const token = getCookie(c, COOKIE);
    if (token) db.prepare("DELETE FROM auth_sessions WHERE token_hash = ?").run(sha256(token));
    deleteCookie(c, COOKIE, { path: "/" });
    return c.json({ ok: true });
  });

  app.get("/auth/me", (c) => c.json({ user: currentUser(db, c) }));

  return app;
}
