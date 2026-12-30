import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { aiFor, type Company } from "../shared/model.ts";
import { agent, answerSchema, finished, lastLookSchema } from "../server/agent.ts";
import { allowSecret, chatgptBy, finishSignIn, planToken, signedIn, signInState, signOut, startSignIn } from "../server/chatgpt.ts";
import { AgentError, type Ask } from "../server/desk.ts";
import { onPlan, ready } from "../server/office.ts";
import { fitSchema, gapsSchema, planSchema } from "../server/plan.ts";
import { answer, call, page, pretendOpenAi, search } from "./pretend-openai.ts";

const work = { status: "done", question: "", work: "Real plumbing", needsYes: false, covered: "", sendBack: [], sources: [], decisions: [], handoffs: [], posts: [] };
const ask = { ai: "chatgpt" as const, effort: "medium" as const, system: "You are Nina.", prompt: "Go", schema: answerSchema, maxCostUsd: 1 };
const names = (b: any) => (b.tools ?? []).map((x: any) => x.name ?? x.type).sort();
const failing = async (a: Partial<Ask>, words: RegExp, cost?: (usd: number) => boolean) => assert.rejects(agent({ ...ask, ...a }), (e) => { assert.ok(e instanceof AgentError); assert.match(e.message, words); if (cost) assert.ok(cost(e.costUsd), `cost ${e.costUsd}`); return true; });
async function signIn(t: Parameters<typeof pretendOpenAi>[0], next: Parameters<typeof pretendOpenAi>[1]) {
  const p = await pretendOpenAi(t, next);
  await finishSignIn(p.sayYes(startSignIn("4000", "http://localhost:4000/#x/settings")));
  return p;
}

test("with an OpenAI key, ChatGPT plans first, searches within its limit and delivers", async (t) => {
  const reasoning = { type: "reasoning", id: "rs_1", summary: [], encrypted_content: "secret-thoughts" };
  const { seen } = await pretendOpenAi(t, (_, n) => n === 1 ? [reasoning, call("plan", { plan: "One look", depth: "quick" })] : n === 2 ? [search("lamps"), page("https://lamps.example")] : n === 3 ? [call("progress", { step: "Writing" })] : [answer(work)]);
  await failing({}, /Connect ChatGPT/, (usd) => usd === 0);
  assert.equal(seen.length, 0);
  process.env.OPENAI_API_KEY = "sk-proj-pretend";
  const log: string[] = [];
  let partial = "", about = 0;
  const { value, costUsd, searches } = await agent({ ...ask, web: { most: 5 }, onActivity: (k, x) => log.push(`${k}: ${x}`), onPartial: (x) => { partial = x; }, onCost: (x) => { about = x; }, colleagues: () => ["Leo looks at chairs"] });
  assert.deepEqual(value, work);
  assert.deepEqual(JSON.parse(partial), work);
  assert.deepEqual(log, ["step: One look", "search: lamps", "read: https://lamps.example", "step: Writing"]);
  assert.deepEqual(seen.map(names), [["plan", "progress"], ["progress", "web_search"], ["progress"], ["progress"]], "the web opens after the plan, and closes when the search is used");
  assert.deepEqual(seen.map((b) => b.max_tool_calls), [undefined, 2, undefined, undefined]);
  assert.ok(seen.every((b) => b.model === "gpt-6.2-sol" && b.reasoning.effort === "medium" && b.store === false && b.key === "sk-proj-pretend" && b.instructions === "You are Nina."));
  assert.match(JSON.stringify(seen[1].input), /secret-thoughts.*up to 1 searches.*Leo looks at chairs/);
  // Four times 500 new, 400 known and 100 kept for later, 100 written, and one search.
  const real = 4 * (500 * 2 + 400 * 0.1 + 100 * 2.5 + 100 * 10) / 1e6 + 0.01;
  assert.ok(Math.abs(costUsd - real) < 1e-9 && Math.abs(about - real) < 1e-9, `${costUsd} ${about}`);
  assert.equal(searches, 1);
});

test("on ChatGPT, private and offline work never gets the web, and lookups keep their limit", async (t) => {
  const { seen } = await pretendOpenAi(t, (b, n) => {
    const own = names(b).find((x: string) => x.startsWith("posthog"));
    return n === 1 ? [call("plan", { plan: "Count", depth: "quick" })] : n === 2 ? [1, 2, 3].map((i) => call("query", { why: "People", collection: "users", pipeline: [] }, `q${i}`)) : n === 3 ? [call(own, { days: 7 })] : [answer(work)];
  });
  process.env.OPENAI_API_KEY = "sk-proj-pretend";
  let asked = 0;
  const kit = { id: "posthog", name: "PostHog", tools: [{ name: "a.very-long/name ".repeat(6), description: "Reads", inputSchema: { type: "object", properties: { days: { type: "number" } } } }], call: async (_: string, a: object) => JSON.stringify(a), close: async () => {} };
  await agent({ ...ask, data: { most: 5, ask: async () => { asked++; return "42"; } }, kits: { most: 5, list: [kit] } });
  assert.equal(asked, 2);
  assert.ok(seen.every((b) => !names(b).includes("web_search")));
  assert.ok(seen[1].tools.every((x: any) => /^[\w-]{1,64}$/.test(x.name)));
  assert.match(JSON.stringify(seen.at(-1).input), /You used all your questions[\s\S]*days/);
  seen.length = 0;
  await agent({ ...ask, offline: true }).catch(() => {});
  assert.deepEqual(names(seen[0]), ["progress"]);
});

test("problems on ChatGPT are explained, and the cost limit and stopping hold", { timeout: 20000 }, async (t) => {
  let reply: any;
  const { seen } = await pretendOpenAi(t, (b, n) => (typeof reply === "function" ? reply(b, n) : reply));
  process.env.OPENAI_API_KEY = "sk-proj-pretend";
  reply = { status: 401, code: "invalid_api_key" }; await failing({}, /Check your OpenAI key/, (x) => x === 0);
  reply = { status: 429, code: "insufficient_quota" }; await failing({}, /no credit left/);
  reply = { status: 404, code: "model_not_found" }; await failing({}, /can't use the model gpt-6.2-sol/);
  assert.equal(seen.length, 3, "these don't get better by trying again");
  reply = { failed: "Broken" }; await failing({}, /Broken/, (x) => x > 0);
  reply = [{ type: "message", content: [{ type: "refusal", refusal: "I can't help with that." }] }]; await failing({}, /didn't want to do this/);
  reply = [answer("{half")]; await failing({}, /couldn't read/);
  seen.length = 0;
  reply = [call("progress", { step: "Again" })]; await failing({ offline: true, maxCostUsd: 0.005 }, /cost limit/, (x) => x >= 0.005 && x < 0.008);
  assert.equal(seen.length, 3);
  seen.length = 0;
  reply = () => (seen.length < 2 ? { status: 503, code: "busy" } : [answer(work)]);
  assert.deepEqual((await agent(ask)).value, work, "a busy moment passes");
  seen.length = 0;
  reply = "hang";
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 100);
  await failing({ signal: stop.signal }, /Stopped/);
  await new Promise((ok) => setTimeout(ok, 50));
  assert.deepEqual([seen.length, seen[1]], [2, "closed"], "the request ends at once, and no other follows");
});

test("every form of answer fits OpenAI's strict rules", () => {
  const check = (s: any, at: string) => {
    if (s.type === "object") { assert.equal(s.additionalProperties, false, at); assert.deepEqual([...s.required].sort(), Object.keys(s.properties).sort(), at); for (const [k, v] of Object.entries(s.properties)) check(v, `${at}.${k}`); }
    if (s.type === "array") check(s.items, `${at}[]`);
  };
  check(answerSchema, "answer"); check(lastLookSchema, "look"); check(planSchema, "plan"); check(gapsSchema, "gaps"); check(fitSchema, "fit");
});

test("signing in with a ChatGPT plan: safe, refreshed one at a time, and ended on request", async (t) => {
  const { seen, signIns, auth, file, sayYes } = await pretendOpenAi(t, () => [answer(work)]);
  const url = startSignIn("4000", "http://localhost:4000/#x/settings");
  const q = new URL(url).searchParams;
  assert.deepEqual([q.get("client_id"), q.get("redirect_uri"), q.get("code_challenge_method"), q.get("resource"), q.get("agent_name_hint")], ["dynamic_agent_client", "http://127.0.0.1:4000/auth/callback", "S256", "https://api.openai.com/v1", "Organization Zero"]);
  await assert.rejects(finishSignIn(new URLSearchParams({ state: "someone-else", code: "x" })), /too old/);
  assert.equal(await finishSignIn(sayYes(url)), "http://localhost:4000/#x/settings");
  await assert.rejects(finishSignIn(new URLSearchParams({ state: auth.asked.state, code: "x" })), /too old/, "works once");
  assert.ok(signedIn());
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal(existsSync(`${file}.new`), false);

  process.env.OPENAI_API_KEY = "sk-proj-paid";
  const costs: number[] = [];
  const done = await agent({ ...ask, onCost: (x) => costs.push(x) });
  assert.deepEqual([done.costUsd, new Set(costs)], [0, new Set([0])], "a plan costs no money");
  assert.equal(seen[0].key, "access-1", "the plan comes before the key");
  assert.ok(!("max_output_tokens" in seen[0]) && !("max_tool_calls" in seen[0]) && seen[0].store === false);

  const s = JSON.parse(readFileSync(file, "utf8"));
  writeFileSync(file, JSON.stringify({ ...s, tokens: { ...s.tokens, until: 0 } }));
  auth.delay = 30;
  assert.deepEqual(await Promise.all([planToken(), planToken(), planToken()]), ["access-2", "access-2", "access-2"]);
  assert.deepEqual(signIns.map((x) => x.grant_type), ["authorization_code", "refresh_token"]);
  assert.equal(new URL(startSignIn("4001", "")).searchParams.get("client_id"), "client_mine", "OpenAI knows this copy of the app now");

  assert.equal(await signOut(), true);
  assert.equal(signIns.at(-1)!.token, "refresh-2");
  assert.doesNotMatch(readFileSync(file, "utf8"), /access|refresh/);
  assert.equal(chatgptBy(), "key");
});

test("a sign-in that isn't from OpenAI, or without a plan, is refused", async (t) => {
  const { auth, sayYes } = await pretendOpenAi(t, () => []);
  for (const claims of [{ nonce: "other" }, { aud: "other" }, { iss: "https://evil.example" }, { exp: 1 }]) {
    auth.claims = claims;
    await assert.rejects(finishSignIn(sayYes(startSignIn("4000", ""))), /couldn't confirm/, JSON.stringify(claims));
  }
  auth.claims = {}; auth.scope = "openid";
  await assert.rejects(finishSignIn(sayYes(startSignIn("4000", ""))), /Plus and Pro/);
  assert.equal(signedIn(), false);
});

test("on a plan: its limits are explained, an ended sign-in says so, and private work waits for a yes", async (t) => {
  let reply: any = { status: 429, code: "subscription_sharing_usage_limit_exceeded" };
  const { seen, auth } = await signIn(t, () => reply);
  process.env.OPENAI_API_KEY = "sk-proj-paid";
  await failing({}, /reached its limit/, (x) => x === 0);
  assert.deepEqual(seen.map((b) => b.key), ["access-1"], "never moves to the paid key by itself");
  reply = [answer(work)];
  await agent({ ...ask, secret: true });
  assert.equal(seen.at(-1).key, "sk-proj-paid", "private work uses the key");
  delete process.env.OPENAI_API_KEY;
  await failing({ secret: true }, /private things/);
  allowSecret(true);
  await agent({ ...ask, secret: true });
  assert.equal(seen.at(-1).key, "access-1");
  auth.models = ["gpt-6.5-sol", "gpt-6-luna"];
  await agent(ask);
  assert.equal(seen.at(-1).model, "gpt-6.5-sol", "takes what the plan offers");
  auth.refuse = true;
  reply = { status: 401, code: "subscription_sharing_invalid_user" };
  await failing({}, /Sign in again/);
  assert.deepEqual(signInState(), { plan: "again", planSecret: true });
});

test("the work goes to an AI that is connected, and private work never to DeepSeek", async (t) => {
  const { sayYes } = await pretendOpenAi(t, () => []);
  const c = (ai: string, leadAi: string) => ({ ai, leadAi, structure: "direct", employees: [{ id: "nina" }] }) as unknown as Company;
  assert.deepEqual([aiFor(c("deepseek", "chatgpt"), "nina", { data: true }), aiFor(c("deepseek", "opus"), "nina", { data: true }), aiFor(c("deepseek", "claude"), "nina")], ["chatgpt", "claude", "deepseek"]);
  assert.deepEqual([ready("claude"), ready("chatgpt"), ready("deepseek")], ["claude", "chatgpt", "claude"], "nothing is connected");
  process.env.OPENAI_API_KEY = "sk-proj-x";
  assert.deepEqual([ready("claude"), ready("opus"), ready("deepseek"), ready("claude", true)], Array(4).fill("chatgpt"), "one key is enough");
  assert.equal(onPlan("chatgpt"), undefined);
  process.env.ANTHROPIC_API_KEY = "sk-ant-x"; delete process.env.OPENAI_API_KEY;
  assert.deepEqual([ready("chatgpt"), ready("deepseek")], ["claude", "claude"]);
  await finishSignIn(sayYes(startSignIn("4000", "")));
  assert.deepEqual([ready("chatgpt"), onPlan("chatgpt"), ready("chatgpt", true), onPlan("claude")], ["chatgpt", true, "claude", undefined]);
  delete process.env.ANTHROPIC_API_KEY;
  assert.deepEqual([ready("claude", true), ready("deepseek", true)], ["chatgpt", "chatgpt"], "so the message says what to allow");
});

test("an answer that was complete when the money ran out still counts", () => {
  const schema = { required: ["work", "status"] };
  assert.deepEqual(finished('{"work":"# Done","status":"done"}', schema), { work: "# Done", status: "done" });
  for (const x of ['{"work":"# Do', '{"plan":"Look it up"}', "", "null"]) assert.equal(finished(x, schema), undefined);
});
