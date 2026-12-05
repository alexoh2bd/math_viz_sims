import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { CODEX_OAUTH, createChatGptAuth, type ChatGptAuth } from "./chatgpt-auth.ts";

const ISSUER = "https://auth.example.test";
const NOW = 1_800_000_000_000;

function jwt(claims: Record<string, unknown>): string {
  const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${enc({ alg: "none" })}.${enc(claims)}.sig`;
}

const idToken = (account = "acct_1") =>
  jwt({
    email: "ada@example.com",
    "https://api.openai.com/auth": { chatgpt_account_id: account, chatgpt_plan_type: "plus" },
  });
const accessToken = (expSeconds: number, tag = "a") => jwt({ exp: expSeconds, tag });

type Call = { url: string; init: RequestInit };

/** A fake auth.openai.com token endpoint that records requests. */
function fakeIssuer(respond: (call: Call) => Response) {
  const calls: Call[] = [];
  const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => {
    const call = { url: String(url), init: init ?? {} };
    calls.push(call);
    return respond(call);
  }) as typeof fetch;
  return { calls, fetchFn };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

let auth: ChatGptAuth | undefined;
afterEach(() => auth?.close());

function setup(respond: (call: Call) => Response, opts: { now?: () => number } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "cgpt-"));
  const file = join(dir, "chatgpt-auth.json");
  const issuer = fakeIssuer(respond);
  auth = createChatGptAuth({ file, appUrl: "http://app.test/", issuer: ISSUER, port: 0, fetch: issuer.fetchFn, now: opts.now ?? (() => NOW) });
  return { auth, file, ...issuer };
}

function seed(file: string, access: string) {
  writeFileSync(file, JSON.stringify({ idToken: idToken(), accessToken: access, refreshToken: "rt_old", accountId: "acct_1" }));
}

describe("sign-in", () => {
  it("builds the Codex authorize URL with a PKCE S256 challenge and a fresh state", async () => {
    const { auth } = setup(() => json({}));
    const url = new URL(await auth.startLogin());
    const q = url.searchParams;
    expect(url.origin + url.pathname).toBe(`${ISSUER}/oauth/authorize`);
    expect(q.get("response_type")).toBe("code");
    expect(q.get("client_id")).toBe(CODEX_OAUTH.clientId);
    expect(q.get("scope")).toBe(CODEX_OAUTH.scope);
    expect(q.get("code_challenge_method")).toBe("S256");
    expect(q.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(q.get("redirect_uri")).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/);
    expect(q.get("originator")).toBe("codex_cli_rs");
    expect(q.get("codex_cli_simplified_flow")).toBe("true");
    expect(q.get("id_token_add_organizations")).toBe("true");
    const second = new URL(await auth.startLogin()).searchParams;
    expect(second.get("state")).not.toBe(q.get("state"));
    expect(second.get("code_challenge")).not.toBe(q.get("code_challenge"));
  });

  it("exchanges the code on the callback listener, stores tokens and redirects to the app", async () => {
    const { auth, calls, file } = setup(() =>
      json({ id_token: idToken(), access_token: accessToken(NOW / 1000 + 3600), refresh_token: "rt_1" }),
    );
    const authorize = new URL(await auth.startLogin()).searchParams;
    const redirectUri = authorize.get("redirect_uri")!;

    const res = await fetch(`${redirectUri}?code=code_1&state=${authorize.get("state")}`, { redirect: "manual" });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("http://app.test/");

    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(`${ISSUER}/oauth/token`);
    const form = new URLSearchParams(String(calls[0]!.init.body));
    expect(Object.fromEntries(form)).toMatchObject({
      grant_type: "authorization_code",
      client_id: CODEX_OAUTH.clientId,
      code: "code_1",
      redirect_uri: redirectUri,
    });
    const challenge = createHash("sha256").update(form.get("code_verifier")!).digest("base64url");
    expect(challenge).toBe(authorize.get("code_challenge"));

    expect(auth.status()).toEqual({ signedIn: true, email: "ada@example.com", plan: "plus" });
    expect(await auth.getAccess()).toEqual({ accessToken: accessToken(NOW / 1000 + 3600), accountId: "acct_1" });
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it("rejects a callback with the wrong state and does not call the token endpoint", async () => {
    const { auth, calls } = setup(() => json({}));
    const authorize = new URL(await auth.startLogin()).searchParams;
    const res = await fetch(`${authorize.get("redirect_uri")}?code=c&state=forged`, { redirect: "manual" });
    expect(res.status).toBe(400);
    expect(calls).toHaveLength(0);
    expect(auth.status()).toEqual({ signedIn: false });
  });

  it("accepts a state only once", async () => {
    const { auth } = setup(() =>
      json({ id_token: idToken(), access_token: accessToken(NOW / 1000 + 3600), refresh_token: "rt_1" }),
    );
    const state = new URL(await auth.startLogin()).searchParams.get("state")!;
    await auth.handleCallback(new URLSearchParams({ code: "c", state }));
    await expect(auth.handleCallback(new URLSearchParams({ code: "c", state }))).rejects.toThrow(/state/);
  });

  it("surfaces an OAuth error from the callback", async () => {
    const { auth } = setup(() => json({}));
    const state = new URL(await auth.startLogin()).searchParams.get("state")!;
    await expect(
      auth.handleCallback(new URLSearchParams({ state, error: "access_denied", error_description: "no entitlement" })),
    ).rejects.toThrow("no entitlement");
  });
});

describe("tokens", () => {
  it("returns the stored token without a refresh while it is fresh", async () => {
    const { auth, calls, file } = setup(() => json({}));
    seed(file, accessToken(NOW / 1000 + 3600));
    await auth.getAccess();
    expect(calls).toHaveLength(0);
  });

  it("refreshes a token that expires within five minutes, once for concurrent callers", async () => {
    const fresh = accessToken(NOW / 1000 + 3600, "new");
    const { auth, calls, file } = setup(() => json({ access_token: fresh, refresh_token: "rt_new" }));
    seed(file, accessToken(NOW / 1000 + 60));

    const [a, b] = await Promise.all([auth.getAccess(), auth.getAccess()]);
    expect(a).toEqual({ accessToken: fresh, accountId: "acct_1" });
    expect(b).toEqual(a);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(`${ISSUER}/oauth/token`);
    expect(JSON.parse(String(calls[0]!.init.body))).toMatchObject({
      client_id: CODEX_OAUTH.clientId,
      grant_type: "refresh_token",
      refresh_token: "rt_old",
    });
    expect(JSON.parse(readFileSync(file, "utf8"))).toMatchObject({ accessToken: fresh, refreshToken: "rt_new" });
  });

  it("signs out when the refresh token is rejected", async () => {
    const { auth, file } = setup(() => json({ error: { code: "refresh_token_expired" } }, 401));
    seed(file, accessToken(NOW / 1000 - 10));
    await expect(auth.getAccess()).rejects.toThrow(/sign in again/);
    expect(auth.status()).toEqual({ signedIn: false });
  });

  it("keeps the session on a transient refresh failure", async () => {
    const { auth, file } = setup(() => json({}, 503));
    seed(file, accessToken(NOW / 1000 - 10));
    await expect(auth.getAccess()).rejects.toThrow(/503/);
    expect(auth.status().signedIn).toBe(true);
  });

  it("logout removes the stored tokens", async () => {
    const { auth, file } = setup(() => json({}));
    seed(file, accessToken(NOW / 1000 + 3600));
    auth.logout();
    expect(existsSync(file)).toBe(false);
    await expect(auth.getAccess()).rejects.toThrow(/not signed in/);
  });
});
