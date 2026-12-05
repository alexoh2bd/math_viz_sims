// Sign in with ChatGPT, with ChatGPT plan usage, for open-source and locally
// hosted apps: https://developers.openai.com/siwc/token-sharing-open-source
//
// The flow, per those docs:
//   - First sign-in registers this app with client_id=dynamic_agent_client; the
//     callback returns an issued client_id (oaiapp_...) that later sign-ins reuse.
//   - Every request carries this machine's stable ext_agent_host_id (urn:uuid:...).
//   - Public client: PKCE + state + OIDC nonce, no client secret.
//   - The redirect URI is a loopback callback on 127.0.0.1 at /auth/callback; only
//     the port may vary, so a small listener runs there during sign-in.
//   - The ID token is verified against OpenAI's JWKS (issuer, audience = issued
//     client id, expiry, nonce). Plan usage needs the chatgpt.tokens.use.direct scope.
//   - Access tokens last an hour; refresh tokens rotate (30 days each).
//   - Sign-out revokes the refresh token at the discovery document's revocation endpoint.

import { createHash, randomBytes, randomUUID } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname } from "node:path";
import { createLocalJWKSet, jwtVerify, type JSONWebKeySet, type JWTPayload } from "jose";

export const SIWC = {
  issuer: "https://auth.openai.com",
  registrationClientId: "dynamic_agent_client",
  scope: "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct",
  planScope: "chatgpt.tokens.use.direct",
  resource: "https://api.openai.com/v1",
  port: 1455,
  callbackPath: "/auth/callback",
  usageUrl: "https://chatgpt.com/settings/usage",
} as const;

const REFRESH_WINDOW_MS = 5 * 60_000;
const LOGIN_TIMEOUT_MS = 10 * 60_000;
// Refresh errors after which the refresh token is unusable (docs: "Refresh errors").
const DEAD_REFRESH_CODES = new Set([
  "invalid_grant",
  "invalid_refresh_token",
  "token_expired",
  "refresh_token_expired",
  "refresh_token_invalidated",
  "refresh_token_reused",
]);

export interface ChatGptStatus {
  signedIn: boolean;
  email?: string;
  /** The user granted ChatGPT plan usage (chatgpt.tokens.use.direct). */
  planUsage: boolean;
}

/** Everything kept on disk. hostId and the registration outlive sign-out. */
interface Stored {
  hostId: string;
  clientId?: string;
  subject?: string;
  email?: string;
  idToken?: string;
  tokens?: { accessToken: string; refreshToken: string; expiresAt: number; scopes: string[] };
}

export interface ChatGptAuthOptions {
  /** Credential file. Keep it under the git-ignored data/ folder. */
  file: string;
  /** Where the browser goes after the callback (the app). */
  appUrl: string;
  /** Shown to the user when they authorize the app. */
  agentName?: string;
  issuer?: string;
  /** Callback port; falls back to any free port when taken. 0 picks a free one. */
  port?: number;
  fetch?: typeof fetch;
  now?: () => number;
}

export class ChatGptAuthError extends Error {}

export type ChatGptAuth = ReturnType<typeof createChatGptAuth>;

export function createChatGptAuth(opts: ChatGptAuthOptions) {
  const issuer = (opts.issuer ?? SIWC.issuer).replace(/\/$/, "");
  const tokenUrl = `${issuer}/api/accounts/oauth/token`;
  const doFetch = opts.fetch ?? fetch;
  const now = opts.now ?? Date.now;

  type Pending = { state: string; nonce: string; verifier: string; redirectUri: string; clientId: string };
  let pending: Pending | null = null;
  let listener: Server | null = null;
  let listenerTimer: NodeJS.Timeout | undefined;
  let refreshing: Promise<NonNullable<Stored["tokens"]>> | null = null;
  let jwks: ReturnType<typeof createLocalJWKSet> | null = null;

  // ---- storage ----

  function load(): Stored {
    try {
      return JSON.parse(readFileSync(opts.file, "utf8")) as Stored;
    } catch {
      const fresh: Stored = { hostId: `urn:uuid:${randomUUID()}` };
      save(fresh);
      return fresh;
    }
  }

  function save(s: Stored) {
    mkdirSync(dirname(opts.file), { recursive: true });
    const tmp = `${opts.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(s, null, 2), { mode: 0o600 });
    chmodSync(tmp, 0o600);
    renameSync(tmp, opts.file);
  }

  // ---- tokens ----

  async function postForm(url: string, form: Record<string, string>) {
    const res = await doFetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams(form).toString(),
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { res, json };
  }

  async function verifyIdToken(idToken: string, clientId: string, nonce?: string): Promise<JWTPayload> {
    const verify = async () =>
      (
        await jwtVerify(idToken, (jwks ??= createLocalJWKSet(await fetchJwks())), {
          issuer,
          audience: clientId,
          clockTolerance: 60,
          currentDate: new Date(now()),
        })
      ).payload;
    let payload: JWTPayload;
    try {
      payload = await verify();
    } catch (err) {
      // OpenAI may have rotated its keys since we cached them.
      if ((err as { code?: string }).code !== "ERR_JWKS_NO_MATCHING_KEY") throw err;
      jwks = null;
      payload = await verify();
    }
    if (nonce !== undefined && payload.nonce !== nonce) throw new ChatGptAuthError("ID token nonce mismatch");
    if (!payload.sub) throw new ChatGptAuthError("ID token has no subject");
    return payload;
  }

  async function fetchJwks(): Promise<JSONWebKeySet> {
    const res = await doFetch(`${issuer}/.well-known/jwks.json`);
    if (!res.ok) throw new ChatGptAuthError(`could not load OpenAI signing keys (HTTP ${res.status})`);
    return (await res.json()) as JSONWebKeySet;
  }

  function tokensFrom(json: Record<string, unknown>, previous?: Stored["tokens"]): NonNullable<Stored["tokens"]> {
    const accessToken = str(json.access_token);
    const refreshToken = str(json.refresh_token) ?? previous?.refreshToken;
    if (!accessToken || !refreshToken) throw new ChatGptAuthError("token response is missing tokens");
    const expiresIn = typeof json.expires_in === "number" ? json.expires_in : 3600;
    const scope = str(json.scope);
    return {
      accessToken,
      refreshToken,
      expiresAt: now() + expiresIn * 1000,
      scopes: scope ? scope.split(" ") : (previous?.scopes ?? []),
    };
  }

  async function refresh(): Promise<NonNullable<Stored["tokens"]>> {
    const s = load();
    if (!s.tokens || !s.clientId) throw new ChatGptAuthError("not signed in to ChatGPT");
    const { res, json } = await postForm(tokenUrl, {
      grant_type: "refresh_token",
      client_id: s.clientId,
      refresh_token: s.tokens.refreshToken,
      resource: SIWC.resource,
    });
    if (!res.ok) {
      const code = str(json.error) ?? "";
      if (DEAD_REFRESH_CODES.has(code)) {
        save({ ...s, tokens: undefined });
        throw new ChatGptAuthError("ChatGPT session ended; sign in again");
      }
      throw new ChatGptAuthError(`token refresh failed (HTTP ${res.status}${code ? `, ${code}` : ""})`);
    }
    const tokens = tokensFrom(json, s.tokens);
    let idToken = s.idToken;
    const newIdToken = str(json.id_token);
    if (newIdToken) {
      const claims = await verifyIdToken(newIdToken, s.clientId);
      if (claims.sub !== s.subject) throw new ChatGptAuthError("refreshed ID token is for a different account");
      idToken = newIdToken;
    }
    save({ ...s, idToken, tokens });
    return tokens;
  }

  // ---- sign-in ----

  function closeListener() {
    clearTimeout(listenerTimer);
    listener?.close();
    listener = null;
  }

  async function ensureListener(): Promise<number> {
    if (listener) return (listener.address() as AddressInfo).port;
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      if (url.pathname !== SIWC.callbackPath) {
        res.writeHead(404).end();
        return;
      }
      handleCallback(url.searchParams).then(
        () => {
          res.writeHead(302, { Location: opts.appUrl }).end();
          closeListener();
        },
        (err: unknown) => {
          res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
          res.end(`Sign-in failed: ${err instanceof Error ? err.message : String(err)}\n\nBack to the app: ${opts.appUrl}`);
        },
      );
    });
    const port = opts.port ?? SIWC.port;
    // Only the port of the loopback redirect may vary, so take any free one if 1455 is busy.
    const bound = await listen(server, port).catch((err: NodeJS.ErrnoException) => {
      if (err.code !== "EADDRINUSE" || port === 0) throw err;
      return listen(server, 0);
    });
    listener = server;
    listenerTimer = setTimeout(() => {
      pending = null;
      closeListener();
    }, LOGIN_TIMEOUT_MS);
    listenerTimer.unref();
    return bound;
  }

  /** Validates the OAuth callback, exchanges the code, verifies the ID token and stores everything. */
  async function handleCallback(params: URLSearchParams): Promise<void> {
    const login = pending;
    if (!login || params.get("state") !== login.state) throw new ChatGptAuthError("state mismatch");
    pending = null; // a state is good for one callback only
    const error = params.get("error");
    if (error === "access_denied") throw new ChatGptAuthError("sign-in was cancelled or declined");
    if (error) throw new ChatGptAuthError(params.get("error_description") ?? error);
    const code = params.get("code");
    if (!code) throw new ChatGptAuthError("missing authorization code");

    const registering = login.clientId === SIWC.registrationClientId;
    const returnedClientId = params.get("client_id");
    let clientId = login.clientId;
    if (registering) {
      if (!returnedClientId || returnedClientId === SIWC.registrationClientId) {
        throw new ChatGptAuthError("registration did not return a client id");
      }
      clientId = returnedClientId;
    } else if (returnedClientId && returnedClientId !== login.clientId) {
      throw new ChatGptAuthError("callback returned a different client id");
    }

    const { res, json } = await postForm(tokenUrl, {
      grant_type: "authorization_code",
      client_id: clientId,
      code,
      code_verifier: login.verifier,
      redirect_uri: login.redirectUri,
      resource: SIWC.resource,
    });
    if (!res.ok) throw new ChatGptAuthError(`token exchange failed (HTTP ${res.status}${str(json.error) ? `, ${str(json.error)}` : ""})`);
    const idToken = str(json.id_token);
    if (!idToken) throw new ChatGptAuthError("token response has no ID token");
    const claims = await verifyIdToken(idToken, clientId, login.nonce);
    const tokens = tokensFrom({ scope: params.get("scope") ?? undefined, ...json });

    const s = load();
    if (!registering && s.subject && claims.sub !== s.subject) {
      throw new ChatGptAuthError("signed in to a different ChatGPT account than this app is registered to");
    }
    save({ ...s, clientId, subject: claims.sub, email: str(claims.email) ?? s.email, idToken, tokens });
  }

  return {
    /**
     * Starts the callback listener and returns the OpenAI authorize URL to send the browser to.
     * Pass consent to ask again for ChatGPT plan usage after the user declined it.
     */
    async startLogin(options: { consent?: boolean } = {}): Promise<string> {
      const s = load();
      const port = await ensureListener();
      const verifier = base64url(randomBytes(64));
      const clientId = s.clientId ?? SIWC.registrationClientId;
      pending = {
        state: base64url(randomBytes(32)),
        nonce: base64url(randomBytes(32)),
        verifier,
        redirectUri: `http://127.0.0.1:${port}${SIWC.callbackPath}`,
        clientId,
      };
      const q = new URLSearchParams({ client_id: clientId });
      if (!s.clientId) q.set("agent_name_hint", opts.agentName ?? "Math Viz Sims");
      q.set("ext_agent_host_id", s.hostId);
      if (s.clientId && s.idToken) q.set("id_token_hint", s.idToken);
      if (s.clientId && s.email) q.set("login_hint", s.email);
      q.set("response_type", "code");
      q.set("redirect_uri", pending.redirectUri);
      q.set("scope", SIWC.scope);
      q.set("resource", SIWC.resource);
      q.set("state", pending.state);
      q.set("nonce", pending.nonce);
      q.set("code_challenge_method", "S256");
      q.set("code_challenge", base64url(createHash("sha256").update(verifier).digest()));
      if (options.consent) q.set("prompt", "consent");
      return `${issuer}/api/accounts/authorize?${q.toString()}`;
    },

    handleCallback,

    /** A valid access token with ChatGPT plan usage, refreshed first if it expires within five minutes. */
    async getAccessToken(): Promise<string> {
      const tokens = load().tokens;
      if (!tokens) throw new ChatGptAuthError("not signed in to ChatGPT");
      if (!tokens.scopes.includes(SIWC.planScope)) throw new ChatGptAuthError("ChatGPT plan usage is not enabled");
      if (tokens.expiresAt > now() + REFRESH_WINDOW_MS) return tokens.accessToken;
      // Refresh tokens rotate, so never run two refreshes at once.
      refreshing ??= refresh().finally(() => (refreshing = null));
      return (await refreshing).accessToken;
    },

    status(): ChatGptStatus {
      const s = load();
      return s.tokens
        ? { signedIn: true, email: s.email, planUsage: s.tokens.scopes.includes(SIWC.planScope) }
        : { signedIn: false, planUsage: false };
    },

    /**
     * Revokes the refresh token and clears tokens locally. The registration and host id are
     * kept for the next sign-in. Returns whether OpenAI confirmed the revocation.
     */
    async logout(): Promise<{ revoked: boolean }> {
      pending = null;
      closeListener();
      const s = load();
      let revoked = !s.tokens;
      if (s.tokens && s.clientId) {
        try {
          const discovery = (await (await doFetch(`${issuer}/.well-known/openid-configuration`)).json()) as {
            revocation_endpoint?: string;
          };
          if (discovery.revocation_endpoint) {
            const { res } = await postForm(discovery.revocation_endpoint, {
              token: s.tokens.refreshToken,
              token_type_hint: "refresh_token",
              client_id: s.clientId,
            });
            revoked = res.ok;
          }
        } catch {
          revoked = false;
        }
      }
      save({ ...s, idToken: undefined, tokens: undefined });
      return { revoked };
    },

    /** Stops the callback listener, if running. */
    close: closeListener,
  };
}

function listen(server: Server, port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      server.off("error", reject);
      resolve((server.address() as AddressInfo).port);
    });
  });
}

function base64url(buf: Buffer): string {
  return buf.toString("base64url");
}

function str(v: unknown): string | undefined {
  return typeof v === "string" && v !== "" ? v : undefined;
}
