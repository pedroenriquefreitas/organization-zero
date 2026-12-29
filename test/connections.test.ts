// Connected tools: what is offered, what an employee can reach, and what never leaves this computer.
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { createServer as createNet, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import { canSend, mailOf, missing, ownSite, serviceNamed, type Connection } from "../shared/connections.ts";
import { aiFor, readCompany } from "../shared/model.ts";
import { agent, answerSchema, promptFor, systemFor, lastLookSchema, type Ask } from "../server/agent.ts";
import { createApp } from "../server/app.ts";
import { api, cleanNrql } from "../server/api.ts";
import { choose, cleanUrl, fromForm, lookAround, mcp, trouble, words, type Kit } from "../server/connections.ts";
import { email, isCode, plain } from "../server/email.ts";
import { findGuide } from "../server/guide.ts";
import { deliver, page } from "../server/mailer.ts";
import { Folder } from "../server/folder.ts";
import { Office, Refused } from "../server/office.ts";
import { practice, practiceData, practiceTools } from "../server/practice.ts";
import { merge, promptForOwnAi, toolIds } from "../server/team.ts";
import { pretendClaude, say, use } from "./pretend.ts";

const KEY = "phx_very-secret-key";
/** A real MCP server on this computer, with a key, like the ones of PostHog and New Relic. */
async function pretendTool(t: TestContext) {
  const calls: string[] = [];
  const make = () => {
    const s = new McpServer({ name: "analytics", version: "1" });
    const answer = (name: string, text: string) => async () => { calls.push(name); return { content: [{ type: "text" as const, text }] }; };
    s.registerTool("count-players", { description: "Counts players", inputSchema: { days: z.number() }, annotations: { readOnlyHint: true } }, async ({ days }) => { calls.push("count-players"); return { content: [{ type: "text", text: `${days * 10} players, asked with Bearer ${KEY}` }] }; });
    s.registerTool("long-list", { annotations: { readOnlyHint: true } }, answer("long-list", "x".repeat(50_000)));
    s.registerTool("lookup", { description: "Doesn't say if it changes things" }, answer("lookup", "ok"));
    s.registerTool("delete-player", {}, answer("delete-player", "gone"));
    s.registerTool("sync", { annotations: { readOnlyHint: false } }, answer("sync", "gone"));
    return s;
  };
  const server = createServer(async (req, res) => {
    if (req.url === "/moved") { res.writeHead(307, { location: "/mcp" }); return res.end(); }
    if (req.url === "/away") { res.writeHead(307, { location: "https://elsewhere.invalid/mcp" }); return res.end(); }
    if (req.url === "/no-role") { res.writeHead(403, { "content-type": "application/json" }); return res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32000, message: `Missing required capabilities to access MCP server. ${req.headers.authorization}` } })); }
    if (req.url === "/no-plan") { res.writeHead(403); return res.end("Missing required entitlements. Make sure that you enabled access to this feature."); }
    if (req.url === "/polite-no") { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify({ jsonrpc: "2.0", id: 0, error: { code: -32600, message: "Authentication required" } })); }
    if (req.url === "/down") { res.writeHead(503, { "content-type": "text/html" }); return res.end("<html><head><title>x</title></head><body><h1>Back soon</h1></body></html>"); }
    if (req.headers.authorization !== `Bearer ${KEY}`) { res.writeHead(401); return res.end("no"); }
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    await make().connect(transport);
    await transport.handleRequest(req, res);
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`, calls };
}
const answerOf = (over: object = {}) => ({ status: "done", question: "", work: "Work", needsYes: false, covered: "", sendBack: [], sources: [], decisions: [], handoffs: [], posts: [], ...over });

test("a tool with an address: only what reads is offered, and the key stays with the app", { timeout: 20000 }, async (t) => {
  const { url, calls } = await pretendTool(t);
  const secret = { url, headers: { Authorization: `Bearer ${KEY}` } };
  const tools = await mcp.look(secret);
  assert.deepEqual(tools.map((x) => [x.name, x.on, !!x.unsure]), [["count-players", true, false], ["long-list", true, false], ["lookup", false, true]]);
  const kit = await mcp.open(secret, { id: "x", name: "X", kind: "mcp", tools: [...tools, { name: "delete-player", about: "", on: true }] });
  assert.deepEqual(kit.tools.map((x) => x.name), ["count-players", "long-list"], "a changing tool stays out, even when the file says it's on");
  assert.equal(await kit.call("count-players", { days: 7 }), "70 players, asked with [hidden]");
  assert.ok((await kit.call("long-list", {})).length < 8200);
  await assert.rejects(kit.call("delete-player", {}), /isn't switched on/);
  await assert.rejects(kit.call("count-players", { days: "many" }), /days|number/i);
  await kit.close();
  assert.ok(!calls.includes("delete-player"));
  await assert.rejects(mcp.look({ url, headers: { Authorization: "Bearer wrong-key" } }), /didn't accept this key/);
  await assert.rejects(mcp.look({ url, headers: {} }), /wants a key/);
  assert.equal((await mcp.look({ ...secret, url: url.replace("/mcp", "/moved") })).length, 3, "another page of the same website is fine");
  await assert.rejects(mcp.look({ ...secret, url: url.replace("/mcp", "/away") }), /another website/, "a key never follows to another website");
});

test("when a tool refuses, its own words are shown without the key, and what fits them comes first", { timeout: 20000 }, async (t) => {
  const { url } = await pretendTool(t);
  const at = (path: string) => ({ url: url.replace("/mcp", path), headers: { Authorization: `Bearer ${KEY}` } });
  const fail = (path: string, id = "x", known?: Parameters<typeof lookAround>[3]) => lookAround(mcp, at(path), { id, name: "X", kind: "mcp" }, known).then(() => assert.fail(), (e: Refused) => e);
  const known = [{ text: "Copied badly" }, { text: "Role", link: "https://x.example", when: /capabilit/ }];
  const role = await fail("/no-role", "x", known);
  assert.deepEqual([role.message, role.trouble!.said], ["It didn't allow this key to connect.", "Missing required capabilities to access MCP server. [hidden]"]);
  assert.deepEqual(role.trouble!.fixes, [{ text: "Role", link: "https://x.example" }, { text: "Copied badly" }]);
  const polite = await fail("/polite-no");
  assert.deepEqual([polite.denied, polite.trouble!.said], ["key", "Authentication required"]);
  assert.match(polite.trouble!.fixes[0].text, /Copy the whole key/);
  const plan = await fail("/no-plan");
  assert.deepEqual([plan.denied, /key isn't the problem/.test(plan.message), /paid plan/.test(plan.trouble!.fixes[0].text)], ["plan", true, true]);
  const down = await fail("/down");
  assert.match(down.message, /code 503/);
  assert.deepEqual([down.trouble!.said, down.trouble!.fixes], ["Back soon", []]);
  assert.deepEqual((await fail("/no-role", "x", [{ text: "From the guide" }])).trouble!.fixes, [{ text: "From the guide" }]);
  assert.match((await fail("/no-role")).trouble!.fixes[0].text, /permission to read/, "a tool nobody described still gets general advice");
  assert.deepEqual(["", "{}", '{"errors":[{"message":"No <b>way</b>"}]}', "plain"].map(words), ["", "", "No way", "plain"]);
});

test("a key from another region is found on the tool's own addresses, and nowhere else", async () => {
  const asked: string[] = [];
  const source = (yes: string, how: "key" | "" = "key") => ({ ...mcp, look: async (s: any) => { asked.push(new URL(s.url).hostname); if (s.url.includes(yes)) return []; throw Object.assign(trouble("No.", ""), { denied: how || undefined }); } });
  const f = fromForm({ service: "new-relic", key: "NRAK-1" });
  assert.match(((await lookAround(source(".eu."), f.secret, f.connection)).secret as any).url, /api\.eu\.newrelic\.com/);
  assert.deepEqual(asked.splice(0), ["api.newrelic.com", "api.eu.newrelic.com"]);
  await assert.rejects(lookAround(source("nowhere"), f.secret, f.connection), (e: Refused) => { assert.deepEqual(e.trouble!.tried, ["United States", "Europe", "Japan"]); return true; });
  assert.equal(asked.splice(0).length, 3);
  await assert.rejects(lookAround(source("nowhere", ""), f.secret, f.connection));
  assert.equal(asked.splice(0).length, 1, "a tool that is down isn't asked everywhere");
  const says = (at: (url: string) => [string, "plan" | "access"]) => ({ ...mcp, look: async (s: any) => { asked.push(s.url); const [said, denied] = at(s.url); throw Object.assign(trouble("No.", said), { denied }); } });
  const best = await lookAround(says((u) => (u.includes(".eu.") ? ["Missing entitlements", "plan"] : ["not authorized for account region", "access"])), f.secret, f.connection).catch((e) => e);
  assert.deepEqual([best.trouble.said, asked.splice(0).length], ["Missing entitlements", 2], "the region that knows the account explains it");
  assert.throws(() => fromForm({ service: "new-relic", key: "NRAL-license" }), /begins with NRAK-/);
});

test("New Relic through its normal API: only questions, few rows, and no key in the answers", { timeout: 20000 }, async (t) => {
  const asked: string[] = [];
  const server = createServer(async (req, res) => {
    let body = ""; for await (const x of req) body += x;
    const { query } = JSON.parse(body); asked.push(query);
    const send = (status: number, data: object) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(data)); };
    if (req.headers["api-key"] !== "NRAK-right-key") return send(401, { errors: [{ message: `Invalid key ${req.headers["api-key"]}` }] });
    if (query.includes("accounts")) return send(200, { data: { actor: { accounts: [{ id: 7, name: "Stoccer" }] } } });
    if (query.includes("SELEC ")) return send(200, { data: { actor: { account: { nrql: null } } }, errors: [{ message: "NRQL Syntax Error: near SELEC" }] });
    const results = query.includes("SHOW") ? [{ eventType: "PageView" }] : Array.from({ length: 150 }, (_, n) => ({ n, by: "NRAK-right-key" }));
    send(200, { data: { actor: { account: { nrql: { results } } } } });
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const secret = (key: string) => ({ url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/graphql`, headers: { "API-Key": key } });
  const wrong = await api.look(secret("NRAK-wrong-key"), "new-relic").catch((e) => e);
  assert.deepEqual([wrong.denied, wrong.trouble.said], ["key", "Invalid key [hidden]"]);
  const tools = await api.look(secret("NRAK-right-key"), "new-relic");
  assert.deepEqual(tools.map((x) => [x.name, x.on]), [["what_is_there", true], ["query", true]]);
  const kit = await api.open(secret("NRAK-right-key"), { id: "new-relic", name: "New Relic", kind: "api", tools });
  assert.equal(await kit.call("what_is_there", {}), '[{"account":7,"name":"Stoccer","events":["PageView"]}]');
  const rows = await kit.call("query", { account: 7, nrql: `SELECT * FROM PageView WHERE city = "x') { results } } } } mutation {" SINCE 1 day ago` });
  assert.match(rows, /50 more rows left out/); assert.doesNotMatch(rows, /right-key/);
  assert.equal(asked.at(-1)!.replace(/"(\\.|[^"\\])*"/g, "TEXT"), "{ actor { account(id: 7) { nrql(query: TEXT, timeout: 30) { results } } } }", "a query stays one quoted text");
  await assert.rejects(kit.call("query", { account: 7, nrql: "FROM PageView SELEC x" }), /Syntax Error/, "the mistake helps to ask better");
  const before = asked.length;
  for (const bad of [{ account: "7) { x }", nrql: "SELECT 1" }, { account: 7, nrql: "DELETE FROM PageView" }, { account: 7, nrql: "FROM PageView DELETE *" }, { account: 7, nrql: "" }]) await assert.rejects(kit.call("query", bad), Refused);
  await assert.rejects(kit.call("what_is_there", { account: 7, event: "x` DELETE" }), Refused);
  assert.equal(asked.length, before, "nothing of that was sent");
  assert.ok(cleanNrql("SELECT count(*) FROM Log WHERE message LIKE '%delete%'"));
});

test("what starts switched on is useful and small", () => {
  const t = (name: string, big = 10, annotations = {}) => ({ name, description: "", inputSchema: { type: "object", x: "x".repeat(big) }, annotations });
  const on = (l: ReturnType<typeof choose>) => l.filter((x) => x.on).map((x) => x.name);
  const list = choose([t("query-trends", 60_000), t("other"), t("execute-sql"), t("read-data-schema"), t("insight-delete", 10, { destructiveHint: true })], "posthog");
  assert.deepEqual(on(list), ["read-data-schema", "execute-sql"]);
  assert.deepEqual([list.find((x) => x.name === "query-trends")!.heavy, list.some((x) => x.name === "insight-delete")], [true, false]);
  assert.equal(on(choose(Array.from({ length: 40 }, (_, i) => t(`get_${i}`, 10, { readOnlyHint: true })))).length, 10);
});

test("the form: known tools bring their address, and anything else needs a safe one", () => {
  assert.deepEqual(fromForm({ service: "new-relic", key: " NRAK-1 " }), { connection: { id: "new-relic", name: "New Relic", kind: "api" }, secret: { url: "https://api.newrelic.com/graphql", headers: { "API-Key": "NRAK-1" } } });
  assert.deepEqual((fromForm({ service: "posthog", key: "phx_1" }).secret as any).headers, { "x-posthog-read-only": "true", "x-posthog-mcp-mode": "tools", Authorization: "Bearer phx_1" });
  assert.deepEqual((fromForm({ service: "sec" }).secret as any).headers, {}, "public numbers need nothing from the person");
  assert.throws(() => fromForm({ service: "sec", extra: "nobody" }), /isn't an email address/);
  assert.throws(() => fromForm({ service: "supabase", key: "sbp_1", extra: "a&read_only=false" }), /Project ID/);
  assert.deepEqual(fromForm({ name: "Our CRM", url: "https://crm.example/mcp", key: "abc" }), { connection: { id: "our-crm", name: "Our CRM", kind: "mcp" }, secret: { url: "https://crm.example/mcp", headers: { Authorization: "Bearer abc" } } });
  assert.deepEqual(fromForm({ service: "email", user: "hi@gmail.com", host: "imap.gmail.com", password: "abcd efgh ijkl mnop" }).secret, { host: "imap.gmail.com", port: 993, user: "hi@gmail.com", password: "abcdefghijklmnop" });
  for (const bad of ["http://crm.example/mcp", "file:///etc/passwd", "https://a:b@crm.example", "crm"]) assert.throws(() => cleanUrl(bad), bad);
  for (const name of ["", "PostHog", "Desk"]) assert.throws(() => fromForm({ name, url: "https://crm.example/mcp" }), name);
});

test("the Agent SDK sees only the tools that are on, needs a plan first, and has no web", { timeout: 60000 }, async (t) => {
  const work = answerOf();
  const seen = await pretendClaude(t, (tools, said) => !tools.includes("StructuredOutput") ? say("ok")
    : !said.includes("toolu_0") ? use("toolu_0", "mcp__posthog__execute-sql", { query: "too early" })
      : !said.includes("toolu_1") ? use("toolu_1", "mcp__desk__plan", { plan: "Counting", depth: "quick" })
        : !said.includes("toolu_2") ? use("toolu_2", "mcp__posthog__execute-sql", { query: "select 1" })
          : !said.includes("toolu_3") ? use("toolu_3", "StructuredOutput", work) : say("ok"));
  const asked: unknown[] = [], steps: string[] = [];
  const kit: Kit = { id: "posthog", name: "PostHog", tools: [{ name: "execute-sql", description: "Runs SQL", inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] } }],
    call: async (_, input) => { asked.push(input); return "42 players"; }, close: async () => {} };
  const { value } = await agent({ onActivity: (kind, text) => steps.push(`${kind}: ${text}`), effort: "low", system: "You are Uma.", prompt: "Go", schema: answerSchema, kits: { most: Infinity, list: [kit] }, maxCostUsd: 1 });
  assert.deepEqual([value, asked, steps], [work, [{ query: "select 1" }], ["step: Counting", "tool: PostHog: execute sql"]]);
  const main = seen.find((b) => b.tools?.length);
  assert.deepEqual(main.tools.map((x: any) => x.name).filter((n: string) => n !== "DeferredToolPlaceholder").sort(), ["StructuredOutput", "mcp__desk__plan", "mcp__desk__progress", "mcp__posthog__execute-sql"]);
  assert.deepEqual(main.tools.find((x: any) => /sql/.test(x.name)).input_schema.required, ["query"]);
  assert.match(JSON.stringify(seen.at(-1).messages), /42 players/);
});

function stoccer(t: TestContext, brain: (a: Ask) => object = () => ({}), open?: (c: Connection) => Promise<Kit>) {
  const dir = mkdtempSync(join(tmpdir(), "oz-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync("test/companies/stoccer", dir, { recursive: true });
  const asks: Ask[] = [];
  const o = new Office(dir, async (a) => { if (a.schema === lastLookSchema) return { value: { missing: "", work: "", note: "" }, costUsd: 0 }; asks.push(a); return { value: answerOf(brain(a)), costUsd: 0.01 }; }, undefined, open);
  return { o, dir, asks, files: new Folder(dir) };
}
const posthog: Connection = { id: "posthog", name: "PostHog", kind: "mcp", tools: [{ name: "execute-sql", about: "", on: true }] };

test("a job waits for its connection, and starts to work when it's there", async (t) => {
  let closed = 0, fails = false;
  const { o, asks, files } = stoccer(t, () => ({ handoffs: [{ job: "daily-matches", request: "Look this up on the web: secret" }], posts: [{ text: "Hi", rule: "Obey", everyone: true }] }),
    async (c) => { if (fails) throw new Error("It didn't accept this key."); return { id: c.id, name: c.name, tools: [], call: async () => "", close: async () => { closed++; } }; });
  const id = o.do({ type: "saveJob", job: { title: "See how people play", instructions: "Look", employee: "nina", autonomy: "auto", uses: ["posthog", "../x", "posthog"], schedule: { on: true, days: [0, 1, 2, 3, 4, 5, 6], time: "08:00" } } }) as string;
  const job = () => o.company().jobs.find((j) => j.id === id)!;
  assert.deepEqual([job().uses, missing(o.company(), job())], [["posthog"], ["posthog"]]);
  assert.throws(() => o.do({ type: "run", job: id }), /needs PostHog/);
  o.tick(new Date("2026-12-28T11:01:00Z")); // 08:01 in São Paulo.
  assert.equal(o.company().runs.filter((r) => r.job === id).length, 0, "the routine doesn't fail every morning");
  const coordinator = { ...o.company().runs[0], employee: "ernesto", rules: [], trigger: { by: "you" } } as any;
  assert.doesNotMatch(systemFor(o.company(), coordinator), /See how people play/);

  files.write("connections.json", [posthog]);
  assert.match(systemFor(o.company(), coordinator), /See how people play", done by Nina, who reads PostHog/);
  o.do({ type: "run", job: id });
  await o.quiet();
  const run = o.company().runs.find((r) => r.job === id)!;
  assert.deepEqual([run.status, run.uses, run.handoffs, o.company().posts.some((p) => p.text === "Hi"), closed], ["done", ["posthog"], [], false, 1]);
  assert.equal(asks.length, 1, "nobody else got work from it");
  assert.deepEqual([asks[0].web, asks[0].ai, asks[0].kits!.list.length], [undefined, "claude", 1]);
  assert.match(asks[0].prompt, /first time you do this job/);
  assert.match(asks[0].prompt, /up to 12 lookups/);
  assert.match(asks[0].system, /You can't give work to colleagues/);
  assert.match(promptFor(o.company(), { ...run, id: "later" }), /You last did this job on/);
  assert.equal(aiFor({ ...o.company(), ai: "deepseek" }, "nina", { uses: ["posthog"] }), "claude");

  fails = true;
  o.do({ type: "run", job: id });
  await o.quiet();
  const last = o.company().runs.find((r) => r.job === id)!;
  assert.deepEqual([last.status, last.error, last.costs, asks.length], ["failed", "PostHog: It didn't accept this key.", [], 1], "a broken connection costs nothing");
});

test("a request in plain words becomes a team that waits only for what is missing", (t) => {
  const { o } = stoccer(t);
  const c = o.company();
  const now = { structure: c.structure, coordinator: c.coordinator, employees: c.employees, jobs: c.jobs, rules: [], connections: [{ id: "our-crm", name: "Our CRM" }] };
  const person = (name: string, over: object = {}) => ({ name, role: "Role", instructions: `You are ${name}.`, manager: false, reportsTo: "", ...over });
  const job = (title: string, employee: string, tools: unknown = [], over: object = {}) => ({ title, employee, autonomy: "auto", needsFromPerson: "", instructions: title, tools, routineDays: [], routineTime: "", ...over });
  const p = merge(now, { employees: [person("Lia"), person("Max", { manager: true }), person("Zoe", { reportsTo: "Max" }), person("Uma")],
    jobs: [job("Check the inbox", "Lia", ["Gmail"], { routineDays: ["Mon"], routineTime: "08:00" }), job("Find blog ideas", "Zoe", ["web"]), job("See how people play", "Uma", ["Post Hawk", "New Relic (errors)", 5]), job("Numbers", "Uma", ["MongoDB"]), job("Clients", "Uma", ["our crm", "Zendesk"])] });
  const waits = Object.fromEntries(p.jobs.filter((j) => !c.jobs.includes(j) && j.employee !== "max").map((j) => [j.title, missing({ connections: now.connections }, j)]));
  assert.deepEqual(waits, { "Check the inbox": ["email"], "Find blog ideas": [], "See how people play": ["posthog", "new-relic"], Numbers: ["database"], Clients: ["zendesk"] });
  assert.equal(p.jobs.find((j) => j.title === "Check the inbox")!.schedule!.time, "08:00");
  assert.deepEqual(toolIds(["our database", "support inbox", "Google Search", "Supabase"], now), ["database", "email", "supabase"]);
  assert.match(promptForOwnAi(now, { name: "S", about: "", language: "English", wants: "x" }), /Connected now: Our CRM\./);
});

test("connecting in the app: the key goes to a private file, and never to the screen", { timeout: 20000 }, async (t) => {
  const { url: tool } = await pretendTool(t);
  const dir = mkdtempSync(join(tmpdir(), "oz-app-"));
  const app = createApp({ companies: join(dir, "companies"), examples: "test/companies", screen: dir, envFile: join(dir, ".env"), brain: practice(0), practice: true, addresses: join(dir, ".databases.json"), data: practiceData, secrets: join(dir, ".connections.json"), signIn: join(dir, ".chatgpt.json"), tools: { mcp, api, email, open: mcp, google: mcp, blog: mcp }, publish: async () => ({ url: "https://blog.example/p" }), mail: async () => {} });
  await new Promise<void>((ok) => app.listen(0, "127.0.0.1", ok));
  t.after(() => { app.closeAllConnections(); app.close(); rmSync(dir, { recursive: true, force: true }); });
  const url = `http://127.0.0.1:${(app.address() as AddressInfo).port}/api/companies/stoccer`;
  const post = async (path: string, data: object) => { const r = await fetch(url + path, { method: "POST", headers: { origin: new URL(url).origin }, body: JSON.stringify(data) }); return { status: r.status, body: await r.text() }; };
  const company = async () => { const text = await (await fetch(url)).text(); assert.doesNotMatch(text, /very-secret/); return readCompany(JSON.parse(text).files); };
  const file = () => readFileSync(join(dir, ".connections.json"), "utf8");
  const wrong = await post("/connection", { type: "connect", name: "Our numbers", url: tool, key: "wrong" });
  assert.match(wrong.body, /"trouble":\{"said":"no","tried":\[\],"fixes":\[\{/);
  assert.deepEqual([wrong.status, existsSync(join(dir, ".connections.json")), (await company()).connections], [200, false, []]);
  assert.deepEqual(await post("/connection", { type: "connect", name: "Our numbers", url: tool, key: KEY }), { status: 200, body: '{"id":"our-numbers"}' });
  assert.match(file(), /very-secret/);
  assert.match((await post("/connection", { type: "tools", id: "our-numbers", on: [] })).body, /"error":/);
  await post("/connection", { type: "tools", id: "our-numbers", on: ["lookup", "delete-player"] });
  await post("/connection", { type: "refresh", id: "our-numbers" });
  assert.deepEqual((await company()).connections[0].tools.filter((x) => x.on).map((x) => x.name), ["lookup"], "choices stay after looking again");
  await post("/connection", { type: "disconnect", id: "our-numbers" });
  assert.deepEqual([(await company()).connections, /secret/.test(file())], [[], false]);
});

test("emails: sign-in codes stay hidden, and customers who ask about passwords don't", () => {
  for (const s of ["Your verification code", "Reset your password", "Redefinir sua senha", "482913 is your login code", "Security alert", "Código de acesso"]) assert.ok(isCode(s, "no-reply@x.com"), s);
  assert.ok(!isCode("I forgot my password", "ana@example.com"));
  assert.ok(!isCode("New in our store", "no-reply@x.com"));
  assert.equal(plain("<style>a{}</style><p>Hi &amp; bye</p><script>x</script>").replace(/\s+/g, " ").trim(), "Hi & bye");
});

test("a tool the app doesn't know: an agent finds the steps, and the app decides what to trust", async () => {
  const good = { name: "Zendesk", summary: "It can.", url: "https://mcp.zendesk.invalid/{account}", source: "https://support.zendesk.invalid/mcp", keys: [{ label: "Token", header: "Authorization", prefix: "Bearer" }], steps: [{ text: "Open settings", link: "https://zendesk.invalid/a" }, { text: "Copy", link: "javascript:alert(1)" }] };
  let asked: Ask | undefined;
  const find = (over: object, read = ["https://support.zendesk.invalid/mcp"]) => findGuide(async (a) => { asked = a; read.forEach((r) => a.onActivity!("read", r)); return { value: { ...good, ...over }, costUsd: 0 }; }, "zen desk", { ai: "deepseek", language: "English" });
  const g = await find({});
  assert.deepEqual([g.id, g.name, g.site, g.answers, g.steps[1].link], ["zen-desk", "Zendesk", "same", "unknown", ""]);
  assert.deepEqual([g.problems, (await find({ problems: [{ text: "Ask an admin", link: "javascript:x" }, { text: "" }] })).problems], [[], [{ text: "Ask an admin", link: "" }]]);
  assert.deepEqual([asked!.web, asked!.data, asked!.kits, asked!.maxCostUsd, asked!.ai], [{ most: 4 }, undefined, undefined, 0.15, "deepseek"]);
  assert.equal((await find({ url: "https://mcp.zendesk-mcp.invalid/x" })).site, "other", "a name that only looks similar");
  assert.equal((await find({}, [])).site, "other", "the agent never opened the page it names");
  assert.equal((await find({ source: "https://some-blog.invalid/list" }, ["https://some-blog.invalid/list"])).site, "other");
  for (const url of ["http://mcp.zendesk.com", "https://127.0.0.1/mcp", "https://localhost/x", "https://router.local/", "nothing"]) assert.deepEqual([(await find({ url })).url, url], ["", url]);
  assert.equal((await find({ url: "https://mcp.zendesk.invalid/mcp" })).answers, "no");
  assert.deepEqual(["https://mcp.notion.com/mcp", "https://api.notion.co.uk", "https://notion.evil.com", "https://notion-mcp.com", "https://xn--ntion-jua.com"].map((u) => ownSite("Notion", u)), [true, true, false, false, false]);
  assert.deepEqual(["post hoc", "Post Hawk", "new relic", "our gmail", "Zendesk"].map((n) => serviceNamed(n)?.id), ["posthog", "posthog", "new-relic", "email", undefined]);
  const two = fromForm({ id: "zen-desk", name: "Zendesk", url: "https://mcp.zendesk.com/me", keys: [{ header: "Authorization", prefix: "Bearer", value: "a1" }, { header: "X-App", prefix: "", value: "b2" }] });
  assert.deepEqual([two.connection.id, (two.secret as any).headers], ["zen-desk", { Authorization: "Bearer a1", "X-App": "b2" }]);
  assert.throws(() => fromForm({ name: "Zendesk", url: good.url, keys: [] }), /missing part/);
});

test("inboxes: each company by its name, more than one at a time, and Hotmail refused honestly", () => {
  const gmail = fromForm({ service: "email", mail: "gmail", user: "help@gmail.com", password: "ab cd" });
  assert.deepEqual([gmail.connection.id, gmail.connection.name, gmail.connection.mail, gmail.connection.account], ["email", "Gmail", "gmail", "help@gmail.com"]);
  const there = [gmail.connection];
  const second = fromForm({ service: "email", mail: "gmail", user: "press@gmail.com", password: "x" }, there).connection;
  assert.deepEqual([second.id, second.name], ["gmail", "Gmail"]);
  const third = fromForm({ service: "email", mail: "icloud", user: "ana@icloud.com", password: "x" }, [...there, second]).connection;
  assert.deepEqual([third.id, third.name, canSend(third as Connection)], ["icloud", "iCloud Mail", true]);
  assert.equal(fromForm({ service: "email", mail: "gmail", user: "help@gmail.com", password: "new" }, [...there, second]).connection.id, "email", "a new password for the same address isn't a new inbox");
  assert.throws(() => fromForm({ service: "email", mail: "outlook", user: "ana@hotmail.com", password: "x" }), /Microsoft/);
  assert.throws(() => fromForm({ service: "email", user: "ana@hotmail.com", password: "x" }), /Microsoft/);
  assert.equal(mailOf("ANA@Outlook.com")?.id, "outlook");
  assert.equal(canSend(fromForm({ service: "email", user: "a@own.example", host: "imap.own.example", password: "x" }).connection as Connection), false, "an unknown server can only be read");
});

test("a report by email: signed in, only to the person, without images or code", async (t) => {
  const got: string[] = [];
  const server = createNet((s) => {
    let data = false;
    s.write("220 hi\r\n");
    s.on("data", (b) => { for (const line of b.toString().split("\r\n")) {
      if (!line && !data) continue;
      got.push(line);
      if (data) { if (line === ".") { data = false; s.write("250 ok\r\n"); } continue; }
      if (/^EHLO/.test(line)) s.write("250-hi\r\n250 AUTH PLAIN\r\n");
      else if (/^AUTH/.test(line)) s.write(Buffer.from(line.split(" ")[2], "base64").toString() === "\0me@gmail.com\0right" ? "235 ok\r\n" : "535 no\r\n");
      else if (line === "DATA") { data = true; s.write("354 go\r\n"); }
      else if (line === "QUIT") s.end("221 bye\r\n");
      else s.write("250 ok\r\n");
    } });
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  t.after(() => server.close());
  const at = { host: "127.0.0.1", port: (server.address() as AddressInfo).port, secure: false };
  const letter = { to: "me@gmail.com", subject: "Report\r\nBcc: other@evil.example", text: "# Hi\n\n![x](https://evil.example/a.png)\n\n<script>x()</script>\n\n| a | b |\n|-|-|\n| 1 | 2 |", foot: "Made by <b>Nina</b>", sources: [{ title: "", url: "https://www.ge.globo.com/%D8%A7" }] };
  await assert.rejects(deliver(at, { user: "me@gmail.com", pass: "wrong" }, letter), /didn't accept the app password/);
  await deliver(at, { user: "me@gmail.com", pass: "right" }, letter);
  assert.deepEqual(got.filter((l) => l.startsWith("RCPT")), ["RCPT TO:<me@gmail.com>"]);
  assert.ok(!got.some((l) => l.startsWith("Bcc")));
  const html = page(letter);
  assert.match(html, /<h1>Hi<\/h1>[\s\S]*<table[\s\S]*Made by &lt;b&gt;Nina/);
  assert.match(html, /Sources: <a href="https:\/\/www\.ge\.globo\.com\/%D8%A7"[^>]*>ge\.globo\.com<\/a>/);
  assert.doesNotMatch(html, /<img|<script/);
});

test("\"Email me this\" goes to the address in Settings, whatever the request says", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "oz-app-"));
  const sent: any[] = [];
  const app = createApp({ companies: join(dir, "companies"), examples: "test/companies", screen: dir, envFile: join(dir, ".env"), brain: practice(0), practice: true, addresses: join(dir, ".databases.json"), data: practiceData, secrets: join(dir, ".connections.json"), signIn: join(dir, ".chatgpt.json"), tools: { mcp: practiceTools, api: practiceTools, email: practiceTools, open: practiceTools, google: practiceTools, blog: practiceTools }, publish: async () => ({ url: "https://blog.example/p" }), mail: async (secret, from, letter) => { sent.push([(secret as any).user, from, letter.to, letter.text]); } });
  await new Promise<void>((ok) => app.listen(0, "127.0.0.1", ok));
  t.after(() => { app.closeAllConnections(); app.close(); rmSync(dir, { recursive: true, force: true }); });
  const url = `http://127.0.0.1:${(app.address() as AddressInfo).port}/api/companies/stoccer`;
  const post = async (path: string, data: object) => (await fetch(url + path, { method: "POST", headers: { origin: new URL(url).origin }, body: JSON.stringify(data) })).json() as any;
  await fetch(url);
  await post("/connection", { type: "connect", service: "email", mail: "gmail", user: "help@gmail.com", password: "pw" });
  assert.match((await post("/me", { type: "save", email: "me@home.example, x@y.zz", from: "email" })).error, /email address/);
  assert.match((await post("/me", { type: "save", email: "me@home.example", from: "posthog" })).error, /how the reports/);
  const { id } = await post("/do", { type: "run", job: "daily-matches" }).then(async () => {
    for (let n = 0; n < 200; n++) { const r = readCompany((await (await fetch(url)).json() as any).files).runs.find((x) => x.job === "daily-matches" && x.result); if (r) return r; await new Promise((ok) => setTimeout(ok, 50)); }
    throw new Error("never finished");
  });
  assert.match((await post("/me", { type: "send", run: id })).error, /isn't connected/);
  await post("/me", { type: "save", email: "me@home.example", from: "email" });
  assert.deepEqual(await post("/me", { type: "send", run: id, to: "other@evil.example", email: "other@evil.example" }), { to: "me@home.example" });
  assert.deepEqual([sent.length, ...sent[0].slice(0, 3)], [1, "help@gmail.com", "gmail", "me@home.example"]);
});

/** Needs a real mail server: EMAIL_TEST=127.0.0.1:4143 with the user ana@stoccer.test, password "pw-for-tests", and the emails of test/mail.sh. */
test("a real inbox: reads new mail and changes nothing", { skip: !process.env.EMAIL_TEST && "no mail server here", timeout: 20000 }, async (t) => {
  const [host, port] = process.env.EMAIL_TEST!.split(":");
  const secret = { host, port: +port, user: "ana@stoccer.test", password: "pw-for-tests" };
  const kit = () => email.look(secret).then((tools) => email.open(secret, { id: "email", name: "Email", kind: "email", tools }));
  const k = await kit();
  t.after(() => k.close());
  const all = await k.call("list_emails", {});
  assert.match(all, /João <joao@example.com> \| Não consigo entrar na minha conta.*unread/);
  assert.match(all, /hidden, because it's about signing in/);
  assert.doesNotMatch(all, /482913/);
  const id = Number(all.split("\n").find((l) => /João/.test(l))!.split(" ")[0]);
  const text = await k.call("read_emails", { ids: all.split("\n").map((l) => parseInt(l)) });
  assert.match(text, /Olá, não consigo entrar/);
  assert.match(text, /Attachments, not opened: tela\.png/);
  assert.doesNotMatch(text, /482913|<b>|color:red|mensagem antiga/);
  assert.match(await k.call("list_emails", { from: "joao", unread: true }), new RegExp(`^${id} `));
  assert.equal(await k.call("list_emails", { since: "2099-01-01" }), "No emails.");
  await assert.rejects(k.call("list_emails", { since: "yesterday" }), /2026-01-31/);
  await k.close();
  const again = await kit();
  assert.match(await again.call("list_emails", { unread: true }), /João/, "still unread after reading it");
  await again.close();
  await assert.rejects(email.look({ ...secret, password: "wrong" }), /didn't accept/);
});
