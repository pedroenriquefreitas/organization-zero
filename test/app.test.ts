import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { parseCard, readCompany } from "../shared/model.ts";
import { answerSchema, claude } from "../server/agent.ts";
import { createApp } from "../server/app.ts";
import { practice } from "../server/practice.ts";

async function open(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "oz-app-"));
  const app = createApp({ companies: join(dir, "companies"), examples: "examples", screen: dir, envFile: join(dir, ".env"), brain: practice(0), practice: true });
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
  assert.equal((await fetch(`${url}/api/companies/..%2f..`)).status, 409);
  assert.equal((await post("/api/companies/stoccer/do", { type: "run", job: "daily-matches" })).status, 200);
  const runs = async () => readCompany((await (await fetch(`${url}/api/companies/stoccer`)).json()).files).runs;
  while ((await runs()).some((r) => r.status !== "done")) await new Promise((ok) => setTimeout(ok, 10));
  assert.equal((await runs()).length, 1);
  assert.equal((await post("/api/companies/stoccer/do", { type: "run", job: "nope" })).status, 409);
});

test("onboarding: suggest a team, change it, create it", async (t) => {
  const { url, post } = await open(t);
  const lines = (await (await post("/api/suggest", { name: "Lume", about: "We sell lamps online", language: "English" })).text()).trim().split("\n").map((l) => JSON.parse(l));
  assert.ok(lines.some((l) => l.soFar?.employees.length === 1), "people appear one by one");
  assert.equal(lines.at(-2).soFar.jobs.length, 3);
  const { team } = lines.at(-1);
  assert.equal(team.coordinator, "rosa");
  const draft = { ...team, name: "Lume Lâmpadas", about: "Lamps", language: "English", timezone: "America/Sao_Paulo", dailyLimitUsd: 2, approveRules: true };
  const { id } = await (await post("/api/companies", draft)).json();
  assert.equal(id, "lume-lampadas");
  const c = readCompany((await (await fetch(`${url}/api/companies/${id}`)).json()).files);
  assert.deepEqual([c.employees.length, c.jobs.length, c.rules[1].appliesTo], [3, 3, ["mia"]]);
  assert.equal((await (await post("/api/companies", draft)).json()).id, "lume-lampadas-2");
  assert.equal((await post("/api/companies", { ...draft, employees: [{ ...draft.employees[0], id: "../../x" }] })).status, 409);
});

test("the key is saved on this computer and never sent back", async (t) => {
  const { dir, url, post } = await open(t);
  const before = process.env.ANTHROPIC_API_KEY;
  t.after(() => { if (before === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = before; });
  assert.equal((await post("/api/key", { key: "hello" })).status, 409);
  assert.equal((await post("/api/key", { key: " sk-ant-test-0123456789 " })).status, 200);
  assert.equal(readFileSync(join(dir, ".env"), "utf8"), "ANTHROPIC_API_KEY=sk-ant-test-0123456789\n");
  assert.doesNotMatch(await (await fetch(`${url}/api/companies`)).text(), /sk-ant/);
});

test("files edited by hand: Windows line endings work, and a broken file is named", () => {
  assert.deepEqual(parseCard("---\r\nname: Nina\r\nrole: Scout: world\r\n---\r\nHello"), { fields: { name: "Nina", role: "Scout: world" }, body: "Hello" });
  assert.throws(() => readCompany({ "company.json": "{}", "rules/001.json": "{oops" }), /rules\/001\.json/);
});

/** Runs the real Agent SDK against a pretend Claude, to check the connection without spending money. */
test("the Agent SDK gives back a structured answer, with only web tools and a way to say what it is doing", { timeout: 60000 }, async (t) => {
  const seen: any[] = [];
  const work = { status: "done", question: "", work: "Real plumbing", needsYes: false, sendBack: [], decisions: [], handoffs: [], posts: [], rules: [] };
  const api = createServer(async (req, res) => {
    let text = "";
    for await (const x of req) text += x;
    const body = text ? JSON.parse(text) : {};
    if (!req.url?.startsWith("/v1/messages") || req.url.includes("count_tokens")) { res.writeHead(404); return res.end("{}"); }
    seen.push(body);
    const tool = body.tools?.find((x: any) => x.name === "StructuredOutput");
    const progress = body.tools?.find((x: any) => x.name === "mcp__desk__plan");
    const said = JSON.stringify(body.messages);
    const block = progress && said.includes("toolu_0") && !said.includes("toolu_s2")
      ? { start: { type: "tool_use", id: said.includes("toolu_s1") ? "toolu_s2" : "toolu_s1", name: "WebSearch", input: {} }, delta: { type: "input_json_delta", partial_json: '{"query":"lamps"}' }, stop: "tool_use" }
      : progress && !said.includes("tool_result")
      ? { start: { type: "tool_use", id: "toolu_0", name: progress.name, input: {} }, delta: { type: "input_json_delta", partial_json: '{"plan":"Looking at two sites","depth":"quick"}' }, stop: "tool_use" }
      : tool && !said.includes("toolu_1")
      ? { start: { type: "tool_use", id: "toolu_1", name: tool.name, input: {} }, delta: { type: "input_json_delta", partial_json: JSON.stringify(work) }, stop: "tool_use" }
      : { start: { type: "text", text: "" }, delta: { type: "text_delta", text: "ok" }, stop: "end_turn" };
    const events = [
      { type: "message_start", message: { id: "msg_1", type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 1 } } },
      { type: "content_block_start", index: 0, content_block: block.start },
      { type: "content_block_delta", index: 0, delta: block.delta },
      { type: "content_block_stop", index: 0 },
      { type: "message_delta", delta: { stop_reason: block.stop, stop_sequence: null }, usage: { output_tokens: 100 } },
      { type: "message_stop" },
    ];
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""));
  });
  await new Promise<void>((ok) => api.listen(0, "127.0.0.1", ok));
  const before = { ...process.env };
  t.after(() => { process.env = before; api.closeAllConnections(); api.close(); });
  for (const k of Object.keys(process.env)) if (/^(CLAUDE|ANTHROPIC)/.test(k)) delete process.env[k];
  Object.assign(process.env, { ANTHROPIC_BASE_URL: `http://127.0.0.1:${(api.address() as AddressInfo).port}`, ANTHROPIC_API_KEY: "sk-ant-pretend", NO_PROXY: "127.0.0.1", CLAUDE_CONFIG_DIR: mkdtempSync(join(tmpdir(), "oz-config-")) });
  const steps: string[] = [];
  let partial = "";
  const { value, costUsd } = await claude({ onActivity: (kind, text) => steps.push(`${kind}: ${text}`), onPartial: (json) => { partial = json; }, effort: "low", system: "You are Nina.", prompt: "Go", schema: answerSchema, web: { most: 5 }, maxCostUsd: 1 });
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
