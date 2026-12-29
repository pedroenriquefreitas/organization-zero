import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { parseCard, readCompany } from "../shared/model.ts";
import { agent, answerSchema, deepseekPrices } from "../server/agent.ts";
import { createApp } from "../server/app.ts";
import { practice, practiceData, practiceTools } from "../server/practice.ts";
import { keepSignInAt } from "../server/chatgpt.ts";
import { pretendOpenAi } from "./pretend-openai.ts";
import { pretendClaude, say, use } from "./pretend.ts";

async function open(t: TestContext, examples = "test/companies", dir = mkdtempSync(join(tmpdir(), "oz-app-")), brain: typeof agent = practice(0)) {
  const app = createApp({ companies: join(dir, "companies"), examples, screen: dir, envFile: join(dir, ".env"), brain, practice: true, addresses: join(dir, ".databases.json"), data: practiceData, secrets: join(dir, ".connections.json"), signIn: join(dir, ".chatgpt.json"), tools: { mcp: practiceTools, api: practiceTools, email: practiceTools, open: practiceTools, google: practiceTools, blog: practiceTools }, publish: async () => ({ url: "https://blog.example/p" }), mail: async () => {} });
  await new Promise<void>((ok) => app.listen(0, "127.0.0.1", ok));
  t.after(() => { app.closeAllConnections(); app.close(); rmSync(dir, { recursive: true, force: true }); });
  const url = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
  const post = (path: string, data: object, origin = url) => fetch(url + path, { method: "POST", headers: { origin }, body: JSON.stringify(data) });
  return { dir, url, post };
}

test("only the app's own page can change things", { timeout: 5000 }, async (t) => {
  const { url, post } = await open(t);
  assert.equal((await post("/api/companies/stoccer/do", { type: "run", job: "daily-matches" }, "https://evil.example")).status, 403);
  assert.equal((await fetch(`${url}/..%2f..%2fetc%2fpasswd`)).status, 404);
  assert.ok((await (await fetch(`${url}/api/companies/..%2f..`)).json()).error);
  assert.equal((await post("/api/companies/stoccer/do", { type: "run", job: "daily-matches" })).status, 200);
  const runs = async () => readCompany((await (await fetch(`${url}/api/companies/stoccer`)).json()).files).runs;
  while ((await runs()).some((r) => r.status !== "done")) await new Promise((ok) => setTimeout(ok, 10));
  assert.equal((await runs()).length, 1);
  assert.ok((await (await post("/api/companies/stoccer/do", { type: "run", job: "nope" })).json()).error);
});

test("onboarding: suggest a team, change it, create it", async (t) => {
  const { url, post } = await open(t);
  const lines = (await (await post("/api/suggest", { name: "Lume", wants: "We sell lamps online", language: "English" })).text()).trim().split("\n").map((l) => JSON.parse(l));
  assert.ok(lines.some((l) => l.soFar?.employees.length === 1), "people appear one by one");
  assert.equal(lines.at(-2).soFar.jobs.length, 2);
  const { team } = lines.at(-1);
  assert.equal(team.coordinator, "rosa");
  const draft = { ...team, name: "Lume Lâmpadas", about: "Lamps", language: "English", timezone: "America/Sao_Paulo", dailyLimitUsd: 2, approveRules: true };
  const { id } = await (await post("/api/companies", draft)).json();
  assert.equal(id, "lume-lampadas");
  const c = readCompany((await (await fetch(`${url}/api/companies/${id}`)).json()).files);
  assert.deepEqual([c.employees.length, c.jobs.length, c.rules[1].appliesTo], [3, 3, ["mia"]]);
  assert.equal((await (await post("/api/companies", draft)).json()).id, "lume-lampadas-2");
  assert.ok((await (await post("/api/companies", { ...draft, employees: [{ ...draft.employees[0], id: "../../x" }] })).json()).error);
});

test("the key is saved on this computer and never sent back", async (t) => {
  const { dir, url, post } = await open(t);
  const before = process.env.ANTHROPIC_API_KEY;
  t.after(() => { if (before === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = before; });
  assert.ok((await (await post("/api/key", { key: "hello" })).json()).error);
  assert.equal((await post("/api/key", { key: " sk-ant-test-0123456789 " })).status, 200);
  assert.equal(readFileSync(join(dir, ".env"), "utf8"), "ANTHROPIC_API_KEY=sk-ant-test-0123456789\n");
  t.after(() => { delete process.env.DEEPSEEK_API_KEY; });
  assert.ok((await (await post("/api/key", { ai: "deepseek", key: "sk-ant-test-0123456789" })).json()).error, "a key can't land at the wrong company");
  assert.equal((await post("/api/key", { ai: "deepseek", key: "sk-deep-0123456789" })).status, 200);
  assert.equal(readFileSync(join(dir, ".env"), "utf8"), "ANTHROPIC_API_KEY=sk-ant-test-0123456789\nDEEPSEEK_API_KEY=sk-deep-0123456789\n");
  t.after(() => { delete process.env.OPENAI_API_KEY; });
  for (const key of ["sk-ant-test-0123456789", `sk-${"0a".repeat(16)}`]) assert.ok((await (await post("/api/key", { ai: "chatgpt", key })).json()).error);
  assert.ok((await (await post("/api/key", { ai: "deepseek", key: "sk-proj-0123456789012345" })).json()).error);
  assert.deepEqual(await (await post("/api/key", { ai: "chatgpt", key: "sk-proj-0123456789012345" })).json(), {});
  assert.match(readFileSync(join(dir, ".env"), "utf8"), /\nOPENAI_API_KEY=sk-proj-0123456789012345\n$/);
  assert.doesNotMatch(await (await fetch(`${url}/api/companies`)).text(), /sk-(ant|deep|proj)/);
});

test("signing in with ChatGPT leads back to the same page, and the tokens never reach the screen", async (t) => {
  const { dir, url, post } = await open(t);
  const { sayYes, file } = await pretendOpenAi(t, () => []);
  keepSignInAt(join(dir, ".chatgpt.json"));
  assert.notEqual(file, join(dir, ".chatgpt.json"));
  assert.match(await (await fetch(`${url}/auth/callback?state=x&code=y`)).text(), /too old/);
  const { url: page } = await (await post("/api/chatgpt", { type: "start", back: "#stoccer/settings" })).json();
  const res = await fetch(`${url}/auth/callback?${sayYes(page)}`, { redirect: "manual" });
  assert.deepEqual([res.status, res.headers.get("location")], [302, `${url}/#stoccer/settings`]);
  const home = await (await fetch(`${url}/api/companies`)).text();
  assert.equal(JSON.parse(home).plan, "on");
  assert.doesNotMatch(home, /access-|refresh-/);
  await post("/api/chatgpt", { type: "secret", on: true });
  assert.equal((await (await fetch(`${url}/api/companies`)).json()).planSecret, true);
  assert.deepEqual(await (await post("/api/chatgpt", { type: "out" })).json(), { told: true });
  assert.equal((await (await fetch(`${url}/api/companies`)).json()).plan, undefined);
  const again = await (await post("/api/chatgpt", { type: "start", back: "//evil.example" })).json();
  assert.equal((await fetch(`${url}/auth/callback?${sayYes(again.url)}`, { redirect: "manual" })).headers.get("location"), `${url}/`);
});

test("files edited by hand: Windows line endings work, and a broken file is named", () => {
  assert.deepEqual(parseCard("---\r\nname: Nina\r\nrole: Scout: world\r\n---\r\nHello"), { fields: { name: "Nina", role: "Scout: world" }, body: "Hello" });
  assert.throws(() => readCompany({ "company.json": "{}", "rules/001.json": "{oops" }), /rules\/001\.json/);
});

/** Runs the real Agent SDK against a pretend Claude, to check the connection without spending money. */
test("the Agent SDK gives back a structured answer, with only web tools and a way to say what it is doing", { timeout: 60000 }, async (t) => {
  const work = { status: "done", question: "", work: "Real plumbing", needsYes: false, covered: "", sendBack: [], sources: [], decisions: [], handoffs: [], posts: [] };
  const seen = await pretendClaude(t, (tools, said) => !tools.includes("StructuredOutput") ? say("ok")
    : !said.includes("toolu_0") ? use("toolu_0", "mcp__desk__plan", { plan: "Looking at two sites", depth: "quick" })
      : !said.includes("toolu_s1") ? use("toolu_s1", "WebSearch", { query: "lamps" })
        : !said.includes("toolu_s2") ? use("toolu_s2", "WebSearch", { query: "lamps" })
          : !said.includes("toolu_1") ? use("toolu_1", "StructuredOutput", work) : say("ok"));
  const steps: string[] = [];
  let partial = "";
  const { value, costUsd } = await agent({ onActivity: (kind, text) => steps.push(`${kind}: ${text}`), onPartial: (json) => { partial = json; }, effort: "low", system: "You are Nina.", prompt: "Go", schema: answerSchema, web: { most: 5 }, maxCostUsd: 1 });
  assert.deepEqual(value, work);
  assert.deepEqual(steps, ["step: Looking at two sites", "search: lamps"]);
  assert.deepEqual(JSON.parse(partial), work);
  assert.ok(costUsd > 0 && costUsd < 0.1, `cost was ${costUsd}`);
  assert.match(JSON.stringify(seen.at(-1).messages), /You used all your searches/, "the app itself stops the second search");
  const main = seen.find((b) => b.tools?.length);
  // The placeholder does nothing. The SDK adds it by itself.
  assert.deepEqual(main.tools.map((x: any) => x.name).filter((n: string) => n !== "DeferredToolPlaceholder").sort(), ["StructuredOutput", "WebFetch", "WebSearch", "mcp__desk__plan", "mcp__desk__progress"]);
  assert.match(JSON.stringify(main.system), /You are Nina/);
});

test("stopping the agent ends its requests at once, and the estimate is close to the real price", { timeout: 60000 }, async (t) => {
  const seen = await pretendClaude(t, (tools, said) => !tools.includes("StructuredOutput") ? say("ok")
    : !said.includes("toolu_0") ? use("toolu_0", "mcp__desk__plan", { plan: "Go", depth: "quick" })
      : !said.includes("toolu_1") ? use("toolu_1", "StructuredOutput", { status: "done", question: "", work: "Real plumbing", needsYes: false, covered: "", sendBack: [], sources: [], decisions: [], handoffs: [], posts: [] }) : say("ok"));
  const ask = { effort: "low" as const, system: "You are Nina.", prompt: "Go", schema: answerSchema, web: { most: 5 }, maxCostUsd: 1 };
  let about = 0;
  const { costUsd } = await agent({ ...ask, onCost: (usd) => { about = usd; } });
  assert.ok(about >= costUsd * 0.9 && about < costUsd * 1.5, `about ${about}, really ${costUsd}`);
  const stop = new AbortController();
  const before = seen.length, from = Date.now();
  await assert.rejects(agent({ ...ask, signal: stop.signal, onActivity: () => stop.abort() }));
  const then = seen.length;
  assert.ok(then > before && Date.now() - from < 20000);
  await new Promise((ok) => setTimeout(ok, 1500));
  assert.equal(seen.length, then, "no request after stopping");
});

test("connecting a database: the address stays on this computer, and choices are kept", async (t) => {
  const { dir, url, post } = await open(t);
  const path = "/api/companies/stoccer/database";
  const files = async () => (await (await fetch(`${url}/api/companies/stoccer`)).json()).files;
  assert.ok((await (await post(path, { type: "look" })).json()).error);
  const { map } = await (await post(path, { type: "look", address: "mongodb://ana:pw123@host/x" })).json();
  map.collections[1].open = false;
  assert.equal((await post(path, { type: "save", database: map })).status, 200);
  assert.equal(readCompany(await files()).database?.collections.filter((c) => c.open).length, 1);
  assert.doesNotMatch(JSON.stringify(await files()), /pw123/);
  assert.match(readFileSync(join(dir, ".databases.json"), "utf8"), /pw123/);
  const again = await (await post(path, { type: "look" })).json();
  assert.deepEqual(again.map.collections.map((c: any) => c.open), [true, false, false]);
  await post(path, { type: "disconnect" });
  assert.equal(readCompany(await files()).database, undefined);
  assert.doesNotMatch(readFileSync(join(dir, ".databases.json"), "utf8"), /pw123/);
});

test("the Agent SDK asks the database only after a plan, within its limit, and without the web", { timeout: 60000 }, async (t) => {
  const work = { status: "done", question: "", work: "42 came back", needsYes: false, covered: "", sendBack: [], sources: [], decisions: [], handoffs: [], posts: [] };
  const query = (n: number) => use(`toolu_q${n}`, "mcp__desk__query", { why: "People each day", collection: "users", pipeline: [{ $count: "n" }] });
  const seen = await pretendClaude(t, (tools, said) => {
    if (!tools.includes("StructuredOutput")) return say("ok");
    if (!said.includes("toolu_q0")) return query(0);
    if (!said.includes("toolu_p")) return use("toolu_p", "mcp__desk__plan", { plan: "Count people", depth: "quick" });
    for (const n of [1, 2, 3]) if (!said.includes(`toolu_q${n}`)) return query(n);
    return said.includes("toolu_1") ? say("ok") : use("toolu_1", "StructuredOutput", work);
  });
  const log: string[] = [];
  let asked = 0;
  const { value } = await agent({ system: "You are Nina.", prompt: "Go", schema: answerSchema, effort: "low", maxCostUsd: 1,
    onActivity: (kind, text, detail) => log.push(`${kind}: ${text} ${detail ?? ""}`), data: { most: 5, ask: async () => { asked++; return '{"n":42}'; } } });
  assert.deepEqual(value, work);
  assert.equal(asked, 2);
  assert.deepEqual(log, ["step: Count people ", ...Array(2).fill('data: People each day users [{"$count":"n"}]')]);
  const said = JSON.stringify(seen.at(-1).messages);
  assert.match(said, /Call the .+plan.+ tool first[\s\S]*\\"n\\":42[\s\S]*You used all your questions/);
  assert.ok(!seen.some((b) => b.tools?.some((x: any) => /^Web/.test(x.name))));
});

test("DeepSeek does the same work at its own address, with its own key and prices", { timeout: 60000 }, async (t) => {
  const work = { status: "done", question: "", work: "Cheaper", needsYes: false, covered: "", sendBack: [], sources: [], decisions: [], handoffs: [], posts: [] };
  const seen = await pretendClaude(t, (tools, said) => !tools.includes("StructuredOutput") ? say("ok")
    : !said.includes("toolu_0") ? use("toolu_0", "mcp__desk__plan", { plan: "One look", depth: "quick" })
      : !said.includes("toolu_s3") ? use(`toolu_s${[1, 2, 3].find((n) => !said.includes(`toolu_s${n}`))}`, "WebSearch", { query: "lamps" })
        : !said.includes("toolu_1") ? use("toolu_1", "StructuredOutput", work) : say("ok"));
  let searches = 0;
  const ask = { ai: "deepseek" as const, effort: "low" as const, system: "You are Nina.", prompt: "Go", schema: answerSchema, web: { most: 5 }, maxCostUsd: 1, onActivity: (kind: string) => { if (kind === "search") searches++; } };
  await assert.rejects(agent(ask), /Add your DeepSeek key/);
  assert.equal(seen.length, 0);
  process.env.DEEPSEEK_API_KEY = "sk-deep-pretend";
  process.env.DEEPSEEK_BASE_URL = process.env.ANTHROPIC_BASE_URL;
  process.env.ANTHROPIC_BASE_URL = "http://127.0.0.1:9"; // Nobody answers here.
  const { value, costUsd } = await agent(ask);
  assert.deepEqual(value, work);
  assert.equal(searches, 3, "a quick look has no limit here");
  assert.ok(seen.length >= 4 && seen.every((b) => b.model === "deepseek-flash"), "every request uses DeepSeek");
  assert.ok(seen.every((b) => b.key.includes("sk-deep-pretend") && !b.key.includes("sk-ant")), "the Anthropic key is never sent");
  assert.ok(seen.every((b) => ["auto", undefined].includes(b.tool_choice?.type)), "DeepSeek refuses a forced tool");
  const p = deepseekPrices();
  assert.ok(Math.abs(costUsd - seen.length * (1000 * p.input + 100 * p.output) / 1e6) < 1e-6, `cost was ${costUsd}`);
  assert.deepEqual([deepseekPrices(new Date("2026-12-28T07:00:00Z")).input, deepseekPrices(new Date("2026-12-27T07:00:00Z")).input, deepseekPrices(new Date("2026-12-28T10:00:00Z")).input], [0.3, 0.15, 0.15]);
});

test("an employee without the internet gets no way to open it, only the steps the person follows", { timeout: 60000 }, async (t) => {
  const seen = await pretendClaude(t, (tools, said) => !tools.includes("StructuredOutput") ? say("ok")
    : !said.includes("toolu_0") ? use("toolu_0", "WebSearch", { query: "a way out" })
      : !said.includes("toolu_1") ? use("toolu_1", "mcp__desk__progress", { step: "Writing from what I know" })
        : !said.includes("toolu_2") ? use("toolu_2", "StructuredOutput", { status: "done", question: "", work: "From memory", needsYes: false, covered: "", sendBack: [], sources: [], decisions: [], handoffs: [], posts: [] }) : say("ok"));
  const steps: string[] = [];
  const { value, searches } = await agent({ effort: "low", system: "You are Bia.", prompt: "Go", schema: answerSchema, offline: true, maxCostUsd: 1, onActivity: (kind, text) => steps.push(`${kind}: ${text}`) });
  assert.deepEqual([value.work, steps, searches ?? 0], ["From memory", ["step: Writing from what I know"], 0]);
  const main = seen.find((b) => b.tools?.length);
  assert.deepEqual(main.tools.map((x: any) => x.name).filter((n: string) => n !== "DeferredToolPlaceholder").sort(), ["StructuredOutput", "mcp__desk__progress"]);
});

test("an update adds new examples, and never touches a company that is already there", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "oz-app-")), at = join(dir, "companies");
  // The person's own company, and one of theirs with the same folder name as an example.
  cpSync("test/companies/stoccer", join(at, "stoccer"), { recursive: true });
  mkdirSync(join(at, "marketing-agency"));
  writeFileSync(join(at, "marketing-agency/company.json"), JSON.stringify({ name: "My own agency", employees: [] }));
  const all = (folder: string) => Object.fromEntries((readdirSync(folder, { recursive: true }) as string[]).filter((f) => statSync(join(folder, f)).isFile()).sort().map((f) => [f, readFileSync(join(folder, f), "utf8")]));
  const mine = () => [all(join(at, "stoccer")), all(join(at, "marketing-agency"))], before = mine();
  await open(t, "examples", dir);
  assert.deepEqual(mine(), before);
  assert.ok(existsSync(join(at, "financial-research/company.json")), "the missing example is added");
  // A deleted example stays deleted at the next start.
  rmSync(join(at, "financial-research"), { recursive: true });
  await open(t, "examples", dir);
  assert.deepEqual([existsSync(join(at, "financial-research")), mine()], [false, before]);
});

test("deleting a company takes its name, and leaves nothing of it behind", { timeout: 15000 }, async (t) => {
  // Work that runs until it's stopped, and even then says one last thing.
  let started = 0, stopped = 0;
  const slow: typeof agent = ({ signal, onActivity }) => new Promise((_, no) => { started++; signal!.addEventListener("abort", () => { stopped++; setTimeout(() => { onActivity?.("step", "One last word"); no(new Error("Stopped.")); }, 30); }); });
  const { dir, url, post } = await open(t, undefined, undefined, slow);
  const at = "/api/companies/stoccer";
  const { id: other } = await (await post("/api/companies", { name: "Lume", about: "Lamps", language: "English", timezone: "UTC", dailyLimitUsd: 2, approveRules: true, structure: "direct", employees: [{ id: "mia", name: "Mia", role: "Writer", color: "blue", shape: "box", instructions: "Hi" }], jobs: [], rules: [] })).json();
  for (const id of ["stoccer", other]) {
    const { map } = await (await post(`/api/companies/${id}/database`, { type: "look", address: `mongodb://ana:pw-${id}@host/x` })).json();
    await post(`/api/companies/${id}/database`, { type: "save", database: map });
  }
  writeFileSync(join(dir, ".connections.json"), JSON.stringify({ stoccer: { x: { url: "https://a.com", headers: { a: "tool-key-1" } } }, [other]: { x: { url: "https://a.com", headers: { a: "tool-key-2" } } } }));
  await post(`${at}/do`, { type: "run", job: "daily-matches" });
  await post(`${at}/do`, { type: "plan" });
  while (started < 2) await new Promise((ok) => setTimeout(ok, 5));

  for (const name of [undefined, "", "stoccer", "Stoccer"]) assert.match((await (await post(`${at}/delete`, { name })).json()).error, /exactly as it's written/);
  assert.ok(existsSync(join(dir, "companies/stoccer/company.json")));
  assert.equal((await fetch(`${url}${at}/delete`, { method: "POST", headers: { origin: "https://evil.example" }, body: JSON.stringify({ name: "Stoccer (example)" }) })).status, 403);
  assert.equal(stopped, 0);

  assert.deepEqual(await (await post(`${at}/delete`, { name: "Stoccer (example)" })).json(), {});
  assert.equal(stopped, 2, "paid work stops at once");
  await new Promise((ok) => setTimeout(ok, 120));
  assert.ok(!existsSync(join(dir, "companies/stoccer")), "work that was ending doesn't bring it back");
  const kept = readFileSync(join(dir, ".databases.json"), "utf8") + readFileSync(join(dir, ".connections.json"), "utf8");
  assert.doesNotMatch(kept, /stoccer|tool-key-1/);
  assert.match(kept, /pw-lume[\s\S]*tool-key-2/, "other companies keep everything");
  assert.deepEqual((await (await fetch(`${url}/api/companies`)).json()).companies.map((c: any) => c.id), [other]);
  assert.ok((await (await post(`${at}/do`, { type: "run", job: "daily-matches" })).json()).error);
  assert.ok((await (await post(`${at}/delete`, { name: "Stoccer (example)" })).json()).error);
  // Starting the app again doesn't put a deleted example back.
  await open(t, undefined, dir);
  assert.ok(!existsSync(join(dir, "companies/stoccer")));
});
