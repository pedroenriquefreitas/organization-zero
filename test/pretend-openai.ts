// A pretend OpenAI, with its sign-in, to check the app's side without an account or money.
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { keepSignInAt } from "../server/chatgpt.ts";

export const call = (name: string, args: object, id = name) => ({ type: "function_call", id: `fc_${id}`, call_id: `call_${id}`, name, arguments: JSON.stringify(args) });
export const search = (query: string) => ({ type: "web_search_call", id: `ws_${query}`, status: "completed", action: { type: "search", query } });
export const page = (url: string) => ({ type: "web_search_call", id: `ws_${url}`, status: "completed", action: { type: "open_page", url } });
export const answer = (value: object | string) => ({ type: "message", id: "msg_1", role: "assistant", content: [{ type: "output_text", text: typeof value === "string" ? value : JSON.stringify(value) }] });
type Reply = object[] | { status: number; code: string; message?: string } | { failed: string } | "hang";

/** "next" says what comes back: the items of an answer, or an error. Gives back every request. */
export async function pretendOpenAi(t: TestContext, next: (body: any, n: number) => Reply) {
  const file = join(mkdtempSync(join(tmpdir(), "oz-openai-")), ".chatgpt.json");
  const seen: any[] = [], signIns: Record<string, string>[] = [];
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  /** What the sign-in answers. Tests change it to try a wrong one. */
  const auth = { claims: {} as object, scope: "openid chatgpt.tokens.use.direct", refuse: false, asked: {} as Record<string, string>, tokens: 0, delay: 0, models: ["gpt-6.2-sol", "gpt-6-luna"] };
  const server = createServer(async (req, res) => {
    let text = "";
    for await (const x of req) text += x;
    const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const send = (status: number, x: object) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(x)); };
    if (req.url === "/.well-known/openid-configuration") return send(200, { jwks_uri: `${at}/jwks`, revocation_endpoint: `${at}/revoke` });
    if (req.url === "/jwks") return send(200, { keys: [{ ...publicKey.export({ format: "jwk" }), kid: "k1" }] });
    if (req.url === "/revoke") { signIns.push(Object.fromEntries(new URLSearchParams(text))); return send(200, {}); }
    if (req.url === "/api/accounts/oauth/token") {
      const form = Object.fromEntries(new URLSearchParams(text));
      signIns.push(form);
      await new Promise((ok) => setTimeout(ok, auth.delay));
      if (auth.refuse || (form.grant_type === "authorization_code" && createHash("sha256").update(form.code_verifier).digest("base64url") !== auth.asked.code_challenge)) return send(400, { error: "invalid_grant" });
      const part = (x: object) => Buffer.from(JSON.stringify(x)).toString("base64url");
      const head = `${part({ alg: "RS256", kid: "k1" })}.${part({ iss: "https://auth.openai.com", aud: "client_mine", exp: Date.now() / 1000 + 600, nonce: auth.asked.nonce, ...auth.claims })}`;
      const n = ++auth.tokens;
      return send(200, { access_token: `access-${n}`, refresh_token: `refresh-${n}`, expires_in: 3600, scope: auth.scope, id_token: `${head}.${sign("sha256", Buffer.from(head), privateKey).toString("base64url")}` });
    }
    const key = String(req.headers.authorization).replace("Bearer ", "");
    if (req.url === "/models") return send(200, { data: auth.models.map((id) => ({ id, visibility: "list" })) });
    if (req.url !== "/responses") return send(404, {});
    const body = JSON.parse(text);
    seen.push({ ...body, key });
    const out = next(body, seen.length);
    if (out === "hang") { req.socket.on("close", () => { seen.push("closed"); }); res.writeHead(200, { "content-type": "text/event-stream" }); return void res.write(": wait\n\n"); }
    if ("status" in out) return send(out.status, { error: { code: out.code, message: out.message ?? "No." } });
    const response = { status: "failed" in out ? "failed" : "completed", ...("failed" in out ? { error: { code: "server_error", message: out.failed } } : {}), usage: { input_tokens: 1000, input_tokens_details: { cached_tokens: 400, cache_write_tokens: 100 }, output_tokens: 100 } };
    const items = "failed" in out ? [] : out;
    const events = [...items.flatMap((item: any) => [{ type: "response.output_item.added", item: { ...item, content: [] } },
      ...(item.type === "message" && item.content[0].text ? item.content[0].text.match(/[\s\S]{1,20}/g).map((delta: string) => ({ type: "response.output_text.delta", delta })) : []), { type: "response.output_item.done", item }]), { type: `response.${response.status}`, response }];
    const all = events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join("");
    res.writeHead(200, { "content-type": "text/event-stream" });
    // In two pieces, cut in the middle of a line.
    res.write(all.slice(0, all.length / 2));
    setTimeout(() => res.end(all.slice(all.length / 2)), 5);
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const before = { ...process.env };
  t.after(() => { process.env = before; keepSignInAt(""); server.closeAllConnections(); server.close(); });
  for (const k of ["ANTHROPIC_API_KEY", "DEEPSEEK_API_KEY", "OPENAI_API_KEY"]) delete process.env[k];
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  Object.assign(process.env, { OPENAI_BASE_URL: url, OPENAI_AUTH_URL: url });
  keepSignInAt(file);
  /** The person says yes on OpenAI's page. */
  const sayYes = (page: string) => { auth.asked = Object.fromEntries(new URL(page).searchParams); return new URLSearchParams({ state: auth.asked.state, code: "code-1", client_id: "client_mine" }); };
  return { seen, signIns, auth, file, sayYes };
}
