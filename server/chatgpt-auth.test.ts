import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { createChatGptAuth, SIWC, type ChatGptAuth } from "./chatgpt-auth.ts";

const ISSUER = "https://auth.example.test";
const NOW = 1_800_000_000_000;
const ISSUED = "oaiapp_123";
const PLAN_SCOPE = "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct";

let keys: Awaited<ReturnType<typeof generateKeyPair>>;
let jwks: { keys: unknown[] };
beforeAll(async () => {
  keys = await generateKeyPair("RS256");
  jwks = { keys: [{ ...(await exportJWK(keys.publicKey)), kid: "k1", alg: "RS256", use: "sig" }] };
});

function idToken(claims: { nonce?: string; sub?: string; aud?: string; iss?: string; key?: CryptoKey } = {}) {
  const jwt = new SignJWT({ email: "ada@example.com", ...(claims.nonce ? { nonce: claims.nonce } : {}) })
    .setProtectedHeader({ alg: "RS256", kid: "k1" })
    .setIssuer(claims.iss ?? ISSUER)
    .setAudience(claims.aud ?? ISSUED)
    .setSubject(claims.sub ?? "user_1")
    .setIssuedAt(NOW / 1000)
    .setExpirationTime(NOW / 1000 + 3600);
  return jwt.sign(claims.key ?? keys.privateKey);
}

type Call = { url: string; form: Record<string, string> };

/** A fake auth.openai.com: JWKS, discovery, token and revocation endpoints. */
function fakeIssuer() {
  const calls: Call[] = [];
  let token: (form: Record<string, string>) => Promise<Response> = async () => json({}, 500);
  let revoke = () => new Response(null, { status: 200 });
  const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    const form = Object.fromEntries(new URLSearchParams(String(init?.body ?? "")));
    calls.push({ url: u, form });
    if (u === `${ISSUER}/.well-known/jwks.json`) return json(jwks);
    if (u === `${ISSUER}/.well-known/openid-configuration`) return json({ revocation_endpoint: `${ISSUER}/oauth/revoke` });
    if (u === `${ISSUER}/api/accounts/oauth/token`) return token(form);
    if (u === `${ISSUER}/oauth/revoke`) return revoke();
    return json({}, 404);
  }) as typeof fetch;
  return {
    calls,
    fetchFn,
    tokenCalls: () => calls.filter((c) => c.url.endsWith("/oauth/token")),
    onToken(fn: typeof token) {
      token = fn;
    },
    onRevoke(fn: typeof revoke) {
      revoke = fn;
    },
  };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

let auth: ChatGptAuth | undefined;
afterEach(() => auth?.close());

function setup() {
  const file = join(mkdtempSync(join(tmpdir(), "cgpt-")), "chatgpt-auth.json");
  const issuer = fakeIssuer();
  auth = createChatGptAuth({ file, appUrl: "http://app.test/", issuer: ISSUER, port: 0, fetch: issuer.fetchFn, now: () => NOW });
  return { auth, file, issuer };
}

const tokenResponse = async (nonce: string, scope = PLAN_SCOPE) =>
  json({ access_token: "at_1", refresh_token: "rt_1", id_token: await idToken({ nonce }), token_type: "Bearer", expires_in: 3600, scope });

/** Runs a first-time registration through the real callback listener. */
async function register(a: ChatGptAuth, issuer: ReturnType<typeof fakeIssuer>, scope = PLAN_SCOPE) {
  const authorize = new URL(await a.startLogin()).searchParams;
  issuer.onToken(() => tokenResponse(authorize.get("nonce")!, scope));
  const res = await fetch(`${authorize.get("redirect_uri")}?code=code_1&state=${authorize.get("state")}&client_id=${ISSUED}`, { redirect: "manual" });
  return { authorize, res };
}

describe("first sign-in (dynamic registration)", () => {
  it("builds the authorize URL with PKCE, state, nonce, host id and plan scopes", async () => {
    const { auth, file } = setup();
    const url = new URL(await auth.startLogin());
    const q = url.searchParams;
    expect(url.origin + url.pathname).toBe(`${ISSUER}/api/accounts/authorize`);
    expect(q.get("client_id")).toBe("dynamic_agent_client");
    expect(q.get("agent_name_hint")).toBe("Math Viz Sims");
    expect(q.get("ext_agent_host_id")).toMatch(/^urn:uuid:[0-9a-f-]{36}$/);
    expect(q.get("ext_agent_host_id")).toBe(JSON.parse(readFileSync(file, "utf8")).hostId);
    expect(q.get("response_type")).toBe("code");
    expect(q.get("scope")).toBe(PLAN_SCOPE);
    expect(q.get("resource")).toBe("https://api.openai.com/v1");
    expect(q.get("redirect_uri")).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/);
    expect(q.get("code_challenge_method")).toBe("S256");
    expect(q.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(q.get("state")).toBeTruthy();
    expect(q.get("nonce")).toBeTruthy();
    expect(q.has("id_token_hint")).toBe(false);

    const again = new URL(await auth.startLogin()).searchParams;
    expect(again.get("state")).not.toBe(q.get("state"));
    expect(again.get("nonce")).not.toBe(q.get("nonce"));
    expect(again.get("ext_agent_host_id")).toBe(q.get("ext_agent_host_id"));
  });

  it("exchanges the code with the issued client id, verifies the ID token and stores credentials", async () => {
    const { auth, file, issuer } = setup();
    const { authorize, res } = await register(auth, issuer);

    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("http://app.test/");
    const [exchange] = issuer.tokenCalls();
    expect(exchange!.form).toMatchObject({
      grant_type: "authorization_code",
      client_id: ISSUED,
      code: "code_1",
      redirect_uri: authorize.get("redirect_uri"),
      resource: "https://api.openai.com/v1",
    });
    expect(createHash("sha256").update(exchange!.form.code_verifier!).digest("base64url")).toBe(authorize.get("code_challenge"));

    expect(auth.status()).toEqual({ signedIn: true, email: "ada@example.com", planUsage: true });
    expect(await auth.getAccessToken()).toBe("at_1");
    expect(JSON.parse(readFileSync(file, "utf8"))).toMatchObject({ clientId: ISSUED, subject: "user_1" });
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it("rejects a callback with the wrong state without calling the token endpoint", async () => {
    const { auth, issuer } = setup();
    const authorize = new URL(await auth.startLogin()).searchParams;
    const res = await fetch(`${authorize.get("redirect_uri")}?code=c&state=forged&client_id=${ISSUED}`, { redirect: "manual" });
    expect(res.status).toBe(400);
    expect(issuer.tokenCalls()).toHaveLength(0);
    expect(auth.status().signedIn).toBe(false);
  });

  it("accepts a state only once", async () => {
    const { auth, issuer } = setup();
    const { authorize } = await register(auth, issuer);
    await expect(
      auth.handleCallback(new URLSearchParams({ code: "c", state: authorize.get("state")!, client_id: ISSUED })),
    ).rejects.toThrow(/state/);
  });

  it("treats a registration callback without an issued client id as incomplete", async () => {
    const { auth, issuer } = setup();
    const state = new URL(await auth.startLogin()).searchParams.get("state")!;
    await expect(auth.handleCallback(new URLSearchParams({ code: "c", state }))).rejects.toThrow(/client id/);
    expect(issuer.tokenCalls()).toHaveLength(0);
  });

  it("stops on a declined consent", async () => {
    const { auth } = setup();
    const state = new URL(await auth.startLogin()).searchParams.get("state")!;
    await expect(auth.handleCallback(new URLSearchParams({ state, error: "access_denied" }))).rejects.toThrow(/declined/);
  });

  it("rejects an ID token with the wrong nonce, audience or signature", async () => {
    const other = await generateKeyPair("RS256");
    for (const bad of [{ nonce: "wrong" }, { aud: "oaiapp_other" }, { key: other.privateKey }]) {
      const { auth, issuer } = setup();
      const authorize = new URL(await auth.startLogin()).searchParams;
      issuer.onToken(async () =>
        json({ access_token: "at", refresh_token: "rt", expires_in: 3600, scope: PLAN_SCOPE, id_token: await idToken({ nonce: authorize.get("nonce")!, ...bad }) }),
      );
      await expect(
        auth.handleCallback(new URLSearchParams({ code: "c", state: authorize.get("state")!, client_id: ISSUED })),
      ).rejects.toThrow();
      expect(auth.status().signedIn).toBe(false);
      auth.close();
    }
  });

  it("signs in without plan usage when the plan scope is not granted", async () => {
    const { auth, issuer } = setup();
    await register(auth, issuer, "openid profile email offline_access");
    expect(auth.status()).toEqual({ signedIn: true, email: "ada@example.com", planUsage: false });
    await expect(auth.getAccessToken()).rejects.toThrow(/plan usage is not enabled/);
  });
});

describe("returning sign-in", () => {
  it("reuses the issued client id and host id, with login hints and without the registration hint", async () => {
    const { auth, issuer } = setup();
    const first = (await register(auth, issuer)).authorize;
    const q = new URL(await auth.startLogin({ consent: true })).searchParams;
    expect(q.get("client_id")).toBe(ISSUED);
    expect(q.get("ext_agent_host_id")).toBe(first.get("ext_agent_host_id"));
    expect(q.has("agent_name_hint")).toBe(false);
    expect(q.get("id_token_hint")).toBeTruthy();
    expect(q.get("login_hint")).toBe("ada@example.com");
    expect(q.get("prompt")).toBe("consent");
  });

  it("rejects a callback that names a different client id", async () => {
    const { auth, issuer } = setup();
    await register(auth, issuer);
    const state = new URL(await auth.startLogin()).searchParams.get("state")!;
    await expect(auth.handleCallback(new URLSearchParams({ code: "c", state, client_id: "oaiapp_other" }))).rejects.toThrow(/different client id/);
  });
});

describe("tokens", () => {
  function seed(file: string, expiresAt: number, scopes = PLAN_SCOPE.split(" ")) {
    writeFileSync(
      file,
      JSON.stringify({ hostId: "urn:uuid:x", clientId: ISSUED, subject: "user_1", email: "ada@example.com", tokens: { accessToken: "at_old", refreshToken: "rt_old", expiresAt, scopes } }),
    );
  }

  it("returns a fresh token without refreshing", async () => {
    const { auth, file, issuer } = setup();
    seed(file, NOW + 3_600_000);
    expect(await auth.getAccessToken()).toBe("at_old");
    expect(issuer.tokenCalls()).toHaveLength(0);
  });

  it("refreshes a token near expiry once for concurrent callers and stores the rotated refresh token", async () => {
    const { auth, file, issuer } = setup();
    seed(file, NOW + 60_000);
    issuer.onToken(async () => json({ access_token: "at_new", refresh_token: "rt_new", expires_in: 3600, scope: PLAN_SCOPE }));

    expect(await Promise.all([auth.getAccessToken(), auth.getAccessToken()])).toEqual(["at_new", "at_new"]);
    expect(issuer.tokenCalls()).toHaveLength(1);
    expect(issuer.tokenCalls()[0]!.form).toEqual({
      grant_type: "refresh_token",
      client_id: ISSUED,
      refresh_token: "rt_old",
      resource: "https://api.openai.com/v1",
    });
    expect(JSON.parse(readFileSync(file, "utf8")).tokens).toEqual({
      accessToken: "at_new",
      refreshToken: "rt_new",
      expiresAt: NOW + 3_600_000,
      scopes: PLAN_SCOPE.split(" "),
    });
  });

  it("ends the session when the refresh token is unusable, keeping the registration", async () => {
    const { auth, file, issuer } = setup();
    seed(file, NOW - 1000);
    issuer.onToken(async () => json({ error: "refresh_token_reused" }, 400));
    await expect(auth.getAccessToken()).rejects.toThrow(/sign in again/);
    expect(auth.status().signedIn).toBe(false);
    expect(new URL(await auth.startLogin()).searchParams.get("client_id")).toBe(ISSUED);
  });

  it("keeps the session on a transient refresh failure", async () => {
    const { auth, file, issuer } = setup();
    seed(file, NOW - 1000);
    issuer.onToken(async () => json({}, 503));
    await expect(auth.getAccessToken()).rejects.toThrow(/503/);
    expect(auth.status().signedIn).toBe(true);
  });

  it("logout revokes the refresh token and keeps the registration for next time", async () => {
    const { auth, file, issuer } = setup();
    seed(file, NOW + 3_600_000);
    expect(await auth.logout()).toEqual({ revoked: true });
    const revoke = issuer.calls.find((c) => c.url.endsWith("/oauth/revoke"))!;
    expect(revoke.form).toEqual({ token: "rt_old", token_type_hint: "refresh_token", client_id: ISSUED });
    expect(auth.status()).toEqual({ signedIn: false, planUsage: false });
    await expect(auth.getAccessToken()).rejects.toThrow(/not signed in/);
    const next = new URL(await auth.startLogin()).searchParams;
    expect(next.get("client_id")).toBe(ISSUED);
    expect(next.has("id_token_hint")).toBe(false);
  });

  it("logout still clears local tokens when revocation fails, and says so", async () => {
    const { auth, file, issuer } = setup();
    seed(file, NOW + 3_600_000);
    issuer.onRevoke(() => new Response("down", { status: 503 }));
    expect(await auth.logout()).toEqual({ revoked: false });
    expect(auth.status().signedIn).toBe(false);
  });
});

it("exports the documented constants", () => {
  expect(SIWC.scope.split(" ")).toContain(SIWC.planScope);
});
