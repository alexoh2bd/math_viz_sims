// "Sign in with ChatGPT": the OAuth flow the open-source Codex CLI uses, so the
// tutor can run on the learner's ChatGPT subscription instead of an API key.
//
// Every constant below is taken from github.com/openai/codex (codex-rs/login):
//   server.rs        issuer, port 1455 (fallback 1457), redirect URI, authorize params
//   oauth/pkce.rs    PKCE: 64 random bytes, base64url verifier, S256 challenge
//   oauth/client.rs  code exchange (form-encoded), refresh (JSON) bodies
//   auth/manager.rs  client id, refresh endpoint, refresh 5 minutes before expiry,
//                    permanent refresh failures (401, invalid_grant, refresh_token_*)
//   token_data.rs    account id, plan and email from the id_token claims
//   auth/default_client.rs  originator "codex_cli_rs"
// The redirect URI is registered with OpenAI for that client id, so the callback
// must land on 127.0.0.1:1455; a small listener runs there only during sign-in.

import { createHash, randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname } from "node:path";

export const CODEX_OAUTH = {
  issuer: "https://auth.openai.com",
  clientId: "app_EMoamEEZ73f0CkXaXp7hrann",
  scope: "openid profile email offline_access api.connectors.read api.connectors.invoke",
  port: 1455,
  fallbackPort: 1457,
  callbackPath: "/auth/callback",
  originator: "codex_cli_rs",
} as const;

const REFRESH_WINDOW_MS = 5 * 60_000;
const LOGIN_TIMEOUT_MS = 10 * 60_000;

export interface ChatGptStatus {
  signedIn: boolean;
  email?: string;
  plan?: string;
}

export interface ChatGptAccess {
  accessToken: string;
  accountId: string;
}

interface StoredAuth {
  idToken: string;
  accessToken: string;
  refreshToken: string;
  accountId: string;
  email?: string;
  plan?: string;
}

export interface ChatGptAuthOptions {
  /** Token file. Keep it under the git-ignored data/ folder. */
  file: string;
  /** Where the browser goes after the callback (the app). */
  appUrl: string;
  issuer?: string;
  /** Callback port; 0 picks a free one (tests). */
  port?: number;
  fetch?: typeof fetch;
  now?: () => number;
}

export class ChatGptAuthError extends Error {}

export type ChatGptAuth = ReturnType<typeof createChatGptAuth>;

export function createChatGptAuth(opts: ChatGptAuthOptions) {
  const issuer = (opts.issuer ?? CODEX_OAUTH.issuer).replace(/\/$/, "");
  const doFetch = opts.fetch ?? fetch;
  const now = opts.now ?? Date.now;

  let pending: { state: string; verifier: string; redirectUri: string } | null = null;
  let listener: Server | null = null;
  let listenerTimer: NodeJS.Timeout | undefined;
  let refreshing: Promise<StoredAuth> | null = null;

  function load(): StoredAuth | null {
    try {
      return JSON.parse(readFileSync(opts.file, "utf8")) as StoredAuth;
    } catch {
      return null;
    }
  }

  function save(auth: StoredAuth) {
    mkdirSync(dirname(opts.file), { recursive: true });
    const tmp = `${opts.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(auth, null, 2), { mode: 0o600 });
    chmodSync(tmp, 0o600);
    renameSync(tmp, opts.file);
  }

  function fromTokens(t: { id_token: string; access_token: string; refresh_token: string }): StoredAuth {
    const claims = jwtClaims(t.id_token);
    const authClaims = (claims["https://api.openai.com/auth"] ?? {}) as Record<string, unknown>;
    const profile = (claims["https://api.openai.com/profile"] ?? {}) as Record<string, unknown>;
    const accountId = str(authClaims.chatgpt_account_id);
    if (!accountId) throw new ChatGptAuthError("id_token has no ChatGPT account id");
    return {
      idToken: t.id_token,
      accessToken: t.access_token,
      refreshToken: t.refresh_token,
      accountId,
      email: str(claims.email) ?? str(profile.email),
      plan: str(authClaims.chatgpt_plan_type),
    };
  }

  async function postToken(body: string, contentType: string) {
    const res = await doFetch(`${issuer}/oauth/token`, {
      method: "POST",
      headers: { "Content-Type": contentType, Accept: "application/json" },
      body,
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { res, json };
  }

  async function exchangeCode(code: string, verifier: string, redirectUri: string) {
    const form = new URLSearchParams({
      grant_type: "authorization_code",
      client_id: CODEX_OAUTH.clientId,
      code,
      redirect_uri: redirectUri,
      code_verifier: verifier,
    });
    const { res, json } = await postToken(form.toString(), "application/x-www-form-urlencoded");
    const [id_token, access_token, refresh_token] = [str(json.id_token), str(json.access_token), str(json.refresh_token)];
    if (!res.ok || !id_token || !access_token || !refresh_token) {
      throw new ChatGptAuthError(`token exchange failed (HTTP ${res.status})`);
    }
    save(fromTokens({ id_token, access_token, refresh_token }));
  }

  async function refresh(current: StoredAuth): Promise<StoredAuth> {
    const { res, json } = await postToken(
      JSON.stringify({
        client_id: CODEX_OAUTH.clientId,
        grant_type: "refresh_token",
        refresh_token: current.refreshToken,
        refresh_reason: "proactive_expiry",
      }),
      "application/json",
    );
    if (!res.ok) {
      const code = (str(json.error) ?? str((json.error as Record<string, unknown> | undefined)?.code) ?? "").toLowerCase();
      // Codex treats these as "sign in again"; anything else may be transient.
      if (res.status === 401 || code === "invalid_grant" || code.startsWith("refresh_token_")) {
        rmSync(opts.file, { force: true });
        throw new ChatGptAuthError("ChatGPT session expired; sign in again");
      }
      throw new ChatGptAuthError(`token refresh failed (HTTP ${res.status})`);
    }
    const next = fromTokens({
      id_token: str(json.id_token) ?? current.idToken,
      access_token: str(json.access_token) ?? current.accessToken,
      refresh_token: str(json.refresh_token) ?? current.refreshToken,
    });
    save(next);
    return next;
  }

  function refreshOnce(current: StoredAuth) {
    refreshing ??= refresh(current).finally(() => (refreshing = null));
    return refreshing;
  }

  function closeListener() {
    clearTimeout(listenerTimer);
    listener?.close();
    listener = null;
  }

  async function ensureListener(): Promise<number> {
    if (listener) return (listener.address() as AddressInfo).port;
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      if (url.pathname !== CODEX_OAUTH.callbackPath) {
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
    const port = opts.port ?? CODEX_OAUTH.port;
    const bound = await listen(server, port).catch(async (err: NodeJS.ErrnoException) => {
      // Codex falls back to its second registered port when 1455 is taken.
      if (err.code !== "EADDRINUSE" || port !== CODEX_OAUTH.port) throw err;
      return listen(server, CODEX_OAUTH.fallbackPort);
    });
    listener = server;
    listenerTimer = setTimeout(() => {
      pending = null;
      closeListener();
    }, LOGIN_TIMEOUT_MS);
    listenerTimer.unref();
    return bound;
  }

  /** Validates the OAuth callback, exchanges the code and stores the tokens. */
  async function handleCallback(params: URLSearchParams): Promise<void> {
    const login = pending;
    if (!login || params.get("state") !== login.state) throw new ChatGptAuthError("state mismatch");
    pending = null; // a state is good for one callback only
    const error = params.get("error");
    if (error) throw new ChatGptAuthError(params.get("error_description") ?? error);
    const code = params.get("code");
    if (!code) throw new ChatGptAuthError("missing authorization code");
    await exchangeCode(code, login.verifier, login.redirectUri);
  }

  return {
    /** Starts the callback listener and returns the OpenAI authorize URL to send the browser to. */
    async startLogin(): Promise<string> {
      const port = await ensureListener();
      const verifier = base64url(randomBytes(64));
      const state = base64url(randomBytes(32));
      const redirectUri = `http://127.0.0.1:${port}${CODEX_OAUTH.callbackPath}`;
      pending = { state, verifier, redirectUri };
      const url = new URL(`${issuer}/oauth/authorize`);
      url.search = new URLSearchParams({
        response_type: "code",
        client_id: CODEX_OAUTH.clientId,
        redirect_uri: redirectUri,
        code_challenge: base64url(createHash("sha256").update(verifier).digest()),
        code_challenge_method: "S256",
        state,
        scope: CODEX_OAUTH.scope,
        id_token_add_organizations: "true",
        codex_cli_simplified_flow: "true",
        originator: CODEX_OAUTH.originator,
      }).toString();
      return url.toString();
    },

    handleCallback,

    /** A valid access token, refreshed first if it expires within five minutes. */
    async getAccess(options: { forceRefresh?: boolean } = {}): Promise<ChatGptAccess> {
      let auth = load();
      if (!auth) throw new ChatGptAuthError("not signed in to ChatGPT");
      const exp = jwtExp(auth.accessToken);
      if (options.forceRefresh || (exp !== undefined && exp * 1000 <= now() + REFRESH_WINDOW_MS)) {
        auth = await refreshOnce(auth);
      }
      return { accessToken: auth.accessToken, accountId: auth.accountId };
    },

    status(): ChatGptStatus {
      const auth = load();
      return auth ? { signedIn: true, email: auth.email, plan: auth.plan } : { signedIn: false };
    },

    logout() {
      pending = null;
      closeListener();
      rmSync(opts.file, { force: true });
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

function jwtClaims(jwt: string): Record<string, unknown> {
  const payload = jwt.split(".")[1];
  if (!payload) throw new ChatGptAuthError("malformed token");
  return JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Record<string, unknown>;
}

function jwtExp(jwt: string): number | undefined {
  try {
    const exp = jwtClaims(jwt).exp;
    return typeof exp === "number" ? exp : undefined;
  } catch {
    return undefined;
  }
}
