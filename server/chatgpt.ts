// ChatGPT, in two ways: with the person's own OpenAI key, or by signing in with their ChatGPT plan.
// How signing in works: https://developers.openai.com/siwc/token-sharing-open-source
import { later, tr } from "../shared/language.ts";
import { createHash, createPublicKey, randomBytes, randomUUID, verify } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";

const RESOURCE = "https://api.openai.com/v1", ISSUER = "https://auth.openai.com", PLAN = "chatgpt.tokens.use.direct";
export const apiUrl = () => process.env.OPENAI_BASE_URL || RESOURCE;
const authUrl = () => process.env.OPENAI_AUTH_URL || ISSUER;

type Tokens = { access: string; refresh: string; until: number };
type Saved = {
  /** This copy of the app, and the name OpenAI gave it. Both stay after signing out. */ host?: string; client?: string;
  tokens?: Tokens; /** OpenAI doesn't accept the sign-in anymore. */ again?: boolean;
  /** The person allowed work that reads private tools on their plan. */ secret?: boolean;
};
/** The person has to do something before ChatGPT can work. */
export class SignInError extends Error {
  constructor(message: string) { super(tr(message)); }
}

let file = "";
/** Where the sign-in is kept: in a file only this person can read, next to the keys. */
export const keepSignInAt = (path: string) => { file = path; };
function read(): Saved { try { return file && existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {}; } catch { return {}; } }
function save(s: Saved) {
  // Written next to it first, so a crash can't leave half a file.
  writeFileSync(`${file}.new`, JSON.stringify(s, null, 2) + "\n", { mode: 0o600 });
  renameSync(`${file}.new`, file);
}

export const signedIn = () => !!read().tokens;
export const signInState = () => { const s = read(); return { plan: s.tokens ? "on" as const : s.again ? "again" as const : undefined, planSecret: !!s.secret }; };
/** The plan comes first. OpenAI doesn't say if what goes through a plan stays out of its training, so private work needs the person's yes. */
export const chatgptBy = (secret = false): "plan" | "key" | undefined => { const s = read(); return s.tokens && (!secret || s.secret) ? "plan" : process.env.OPENAI_API_KEY ? "key" : undefined; };
export const allowSecret = (yes: boolean) => save({ ...read(), secret: yes });

const post = async (url: string, form: Record<string, string>) => {
  let res: Response;
  try { res = await fetch(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(form), signal: AbortSignal.timeout(20000) }); } catch { throw new Error(tr`OpenAI isn't answering. Check your internet and try again.`); }
  return { ok: res.ok, status: res.status, body: await res.json().catch(() => ({})) as any };
};
const config = async () => (await fetch(`${authUrl()}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(20000) })).json() as Promise<any>;
const random = () => randomBytes(32).toString("base64url");

let pending: { state: string; nonce: string; verifier: string; redirect: string; client?: string; back: string } | undefined;
/** The page at OpenAI where the person says yes. "back" is where the app goes afterwards. */
export function startSignIn(port: string, back: string) {
  const s = read();
  const host = s.host ?? `urn:uuid:${randomUUID()}`;
  if (!s.host) save({ ...s, host });
  pending = { state: random(), nonce: random(), verifier: random(), redirect: `http://127.0.0.1:${port}/auth/callback`, client: s.client, back };
  return `${authUrl()}/api/accounts/authorize?${new URLSearchParams({
    client_id: s.client ?? "dynamic_agent_client", ...(s.client ? {} : { agent_name_hint: "Organization Zero" }), ext_agent_host_id: host,
    response_type: "code", redirect_uri: pending.redirect, scope: `openid profile email offline_access resource.invoke ${PLAN}`, resource: RESOURCE,
    state: pending.state, nonce: pending.nonce, code_challenge_method: "S256", code_challenge: createHash("sha256").update(pending.verifier).digest("base64url"),
  })}`;
}

/** The person came back from OpenAI. Returns where to go in the app. */
export async function finishSignIn(q: URLSearchParams) {
  const p = pending;
  if (!p || q.get("state") !== p.state) throw new SignInError(tr`This sign-in is too old. Start again from the app.`);
  pending = undefined;
  if (q.get("error")) return p.back; // They said no.
  const client = q.get("client_id") ?? p.client, code = q.get("code");
  if (!client || !code) throw new SignInError(tr`OpenAI sent an incomplete answer. Try again.`);
  const { ok, body } = await post(`${authUrl()}/api/accounts/oauth/token`, { grant_type: "authorization_code", client_id: client, code, code_verifier: p.verifier, redirect_uri: p.redirect, resource: RESOURCE });
  if (!ok || !body.access_token || !body.refresh_token) throw new SignInError(tr`OpenAI didn't accept the sign-in. Try again.`);
  await checkIdentity(body.id_token, client, p.nonce);
  if (!String(body.scope ?? q.get("scope") ?? "").split(" ").includes(PLAN)) throw new SignInError(tr`Your ChatGPT account doesn't let apps use its plan. This works with ChatGPT Plus and Pro. You can use an OpenAI key instead.`);
  save({ ...read(), client, again: undefined, tokens: tokensOf(body) });
  return p.back;
}
const tokensOf = (b: any, old?: Tokens): Tokens => ({ access: b.access_token, refresh: b.refresh_token ?? old!.refresh, until: Date.now() + (Number(b.expires_in) || 3600) * 1000 });

/** Makes sure that the answer is from OpenAI, for this app and for this sign-in. */
async function checkIdentity(token: unknown, client: string, nonce: string) {
  const no = () => new SignInError(tr`The app couldn't confirm that this sign-in came from OpenAI. Try again.`);
  const [head, body, signature] = String(token ?? "").split(".");
  if (!signature) throw no();
  const part = (x: string) => JSON.parse(Buffer.from(x, "base64url").toString());
  let good = false;
  try {
    const { alg, kid } = part(head), claims = part(body);
    const { keys } = await (await fetch((await config()).jwks_uri, { signal: AbortSignal.timeout(20000) })).json() as { keys: any[] };
    const key = keys.find((k) => k.kid === kid);
    if (key && (alg === "RS256" || alg === "ES256")) good = verify("sha256", Buffer.from(`${head}.${body}`), { key: createPublicKey({ key, format: "jwk" }), ...(alg === "ES256" ? { dsaEncoding: "ieee-p1363" as const } : {}) }, Buffer.from(signature, "base64url"))
      && claims.iss === ISSUER && [claims.aud].flat().includes(client) && claims.exp * 1000 > Date.now() - 60_000 && claims.nonce === nonce;
  } catch { /* Not a real one. */ }
  if (!good) throw no();
}

const AGAIN = later`Your ChatGPT sign-in ended. Sign in again in Settings.`;
let refreshing: Promise<string> | undefined;
/** A token that still works. Each refresh token works only once, so there is one refresh at a time. */
export async function planToken(refused?: string): Promise<string> {
  const s = read();
  if (!s.tokens) throw new SignInError(AGAIN);
  if (s.tokens.access !== refused && s.tokens.until > Date.now() + 120_000) return s.tokens.access;
  return refreshing ??= (async () => {
    const { ok, status, body } = await post(`${authUrl()}/api/accounts/oauth/token`, { grant_type: "refresh_token", client_id: s.client!, refresh_token: s.tokens!.refresh, resource: RESOURCE });
    const now = read();
    if (now.tokens?.refresh !== s.tokens!.refresh) throw new SignInError(AGAIN); // Signed out in the meantime.
    if (ok && body.access_token) { const tokens = tokensOf(body, s.tokens); save({ ...now, tokens }); return tokens.access; }
    if (status >= 500 || status === 429) throw new Error(tr`OpenAI isn't answering. Try again in a few minutes.`);
    save({ ...now, tokens: undefined, again: true });
    throw new SignInError(AGAIN);
  })().finally(() => { refreshing = undefined; });
}

/** Forgets the sign-in here, and asks OpenAI to end it too. Returns false if OpenAI couldn't be told. */
export async function signOut() {
  const s = read();
  save({ host: s.host, client: s.client });
  if (!s.tokens) return true;
  try { return (await post((await config()).revocation_endpoint, { token: s.tokens.refresh, token_type_hint: "refresh_token", client_id: s.client! })).ok; } catch { return false; }
}
