import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { inbox, spentToday, type Run } from "../shared/model.ts";
import { logOf } from "../shared/log.ts";
import { AgentError, type Ask, type Brain } from "../server/agent.ts";
import { Office } from "../server/office.ts";

const answer = (over: object = {}) => ({ status: "done", question: "", work: "Work", decisions: [], handoffs: [], posts: [], reply: "Reply", rules: [], ...over });
type Script = (ask: Ask, n: number) => object | Promise<object>;

/** A copy of Stoccer whose employees follow a script instead of using the AI. */
function office(t: TestContext, script: Script = () => ({}), costUsd = 0.1) {
  const dir = mkdtempSync(join(tmpdir(), "oz-"));
  cpSync("examples/stoccer", dir, { recursive: true });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const asks: Ask[] = [];
  const brain: Brain = async (ask) => { asks.push(ask); return { value: answer(await script(ask, asks.length)), costUsd }; };
  const o = new Office(dir, brain);
  const run = (id: unknown) => o.company().runs.find((r) => r.id === id)!;
  return { o, dir, asks, run, brain };
}

test("a job the agent does alone is finished, with its reasons and cost", async (t) => {
  const { o, run, asks } = office(t, () => ({ decisions: [{ what: "Dropped betting", why: "Rule", rules: [1, 99] }] }));
  const id = o.do({ type: "run", job: "daily-matches" });
  await o.quiet();
  const r = run(id);
  assert.equal(r.status, "done");
  assert.equal(r.result, "Work");
  assert.deepEqual(r.decisions[0].rules, [1], "a rule the employee never received can't be a reason");
  assert.deepEqual(r.rules.map((x) => x.number), [1, 2, 3]);
  assert.ok(Math.abs(spentToday(o.company()) - 0.1) < 1e-9);
  assert.equal(asks.length, 1);
  assert.match(asks[0].system, /Rule 1: Stoccer is never/);
  assert.doesNotMatch(asks[0].system, /Rule 4:/, "an employee only gets its own rules");
});

test("review: ask for a change, turn it into a rule, then approve an edited version", async (t) => {
  const { o, run, asks } = office(t, (_, n) => ({ work: `Version ${n}` }));
  const id = o.do({ type: "run", job: "write-post" });
  await o.quiet();
  assert.equal(run(id).waiting?.kind, "review");
  assert.equal(inbox(o.company()).length, 1);
  assert.throws(() => o.do({ type: "respond", run: id, answer: "change" }), /what should change/);
  o.do({ type: "respond", run: id, answer: "change", text: "No emojis", saveAsRule: true });
  await o.quiet();
  assert.equal(run(id).draft, "Version 2");
  assert.match(asks[1].prompt, /Version 1[\s\S]*No emojis/);
  assert.match(asks[1].system, /Rule 6: No emojis/);
  o.do({ type: "respond", run: id, answer: "approve", work: "My version" });
  await o.quiet();
  assert.equal(run(id).status, "done");
  assert.equal(run(id).result, "My version");
  assert.equal(run(id).resultBy, "you");
  assert.equal(asks.length, 2, "approving never uses the AI");
  assert.throws(() => o.do({ type: "respond", run: id, answer: "approve" }), /already answered/);
});

test("show me before you go on: stops halfway, takes a comment, and asks again at the end", async (t) => {
  const { o, run, asks } = office(t, (_, n) => ({ status: n === 1 ? "check" : "done", work: `Part ${n}` }));
  const id = o.do({ type: "run", job: "write-article" });
  await o.quiet();
  assert.equal(run(id).waiting?.kind, "check");
  o.do({ type: "respond", run: id, answer: "approve", work: "My outline", text: "Shorter title" });
  await o.quiet();
  assert.match(asks[1].prompt, /My outline[\s\S]*Shorter title[\s\S]*said yes/);
  assert.equal(run(id).waiting?.kind, "review");
  o.do({ type: "respond", run: id, answer: "approve" });
  await o.quiet();
  assert.deepEqual([run(id).status, run(id).result, run(id).resultBy], ["done", "Part 2", "employee"]);
  assert.equal(asks.length, 2);
});

test("a job is plain text, and gets a name by itself", async (t) => {
  const { o, asks } = office(t, () => ({ title: "Watch rivals", needs: "" }));
  const job = { employee: "nina", instructions: "See what our rivals posted yesterday. Tell me if it matters.", autonomy: "auto" };
  const id = o.do({ type: "saveJob", job }) as string;
  const read = () => o.company().jobs.find((j) => j.id === id)!;
  assert.equal(read().title, "See what our rivals posted yesterday", "it has a name right away");
  await o.quiet();
  assert.equal(read().title, "Watch rivals");
  assert.equal(read().instructions, job.instructions);
  assert.match(asks[0].model, /haiku/);
  o.do({ type: "saveJob", job: { ...read(), instructions: "Something else" } });
  await o.quiet();
  assert.equal(read().title, "Watch rivals", "a job that has a name keeps it");
  assert.equal(asks.length, 1);
  assert.throws(() => o.do({ type: "saveJob", job: { ...job, instructions: " " } }), /what the employee should do/);

  const offline = office(t, () => { throw new Error("No key"); });
  offline.o.do({ type: "saveJob", job });
  await offline.o.quiet();
  assert.ok(offline.o.company().jobs.some((j) => j.title === "See what our rivals posted yesterday"));
});

test("jobs saved as steps by the version before still work", async (t) => {
  const { o, asks } = office(t);
  o.folder.write("jobs/old.json", { title: "Old", employee: "nina", autonomy: "auto", maxCostUsd: 0.5, steps: [{ title: "Look.", stop: true }, { title: "Read it", do: "fetch", url: "https://a.b" }, { title: "Save", do: "save" }] });
  o.do({ type: "run", job: "old" });
  await o.quiet();
  assert.match(asks[0].prompt, /Look\. Then show it to me before you go on\.\nOpen https:\/\/a\.b\. Read it\n/);
});

test("the terminal tells the day in order", async (t) => {
  const { o } = office(t, ({ prompt, onActivity }) => {
    onActivity?.("step", "Looking at today");
    onActivity?.("read", "https://www.ge.globo.com/x");
    return /Decide what comes next/.test(prompt) ? {} : /Plan the day/.test(prompt) ? plan(true) : {};
  });
  o.do({ type: "run", job: "plan-the-day" });
  await o.quiet();
  const lines = logOf(o.company()).map((l) => `[${l.who}] ${l.text}`);
  assert.deepEqual(lines.slice(0, 4), ["[you] Asked Ernesto: Plan the day", "[ernesto] Starting: Plan the day", "[ernesto] Looking at today", "[ernesto] Reading ge.globo.com"]);
  for (const x of ["[ernesto] Asked Nina: Find today's matches", "[nina] Done: Find today's matches", "[nina] Gave the result to Ernesto"]) assert.ok(lines.includes(x), x);
});

test("a question goes to the inbox and the answer goes back to the agent", async (t) => {
  const { o, run, asks } = office(t, (_, n) => (n === 1 ? { status: "question", question: "Which one?", work: "" } : {}));
  assert.throws(() => o.do({ type: "run", job: "answer-player" }), /Paste the player's question/);
  const id = o.do({ type: "run", job: "answer-player", request: "Why did I lose points?" });
  await o.quiet();
  assert.equal(run(id).waiting?.text, "Which one?");
  o.do({ type: "respond", run: id, text: "The blue one" });
  await o.quiet();
  assert.match(asks[1].prompt, /Which one\?[\s\S]*The blue one/);
  assert.equal(run(id).waiting?.kind, "review");
});

test("the levels where the person does the work", async (t) => {
  const { o, run, asks } = office(t, () => ({ work: "Research" }));
  const c = o.company();
  const job = (autonomy: string) => ({ ...c.jobs.find((j) => j.id === "write-post"), autonomy });
  o.do({ type: "saveJob", job: job("prepare") });
  const a = o.do({ type: "run", job: "write-post" });
  await o.quiet();
  assert.equal(run(a).waiting?.kind, "prepare");
  assert.throws(() => o.do({ type: "respond", run: a, answer: "done" }), /Add your work/);
  o.do({ type: "respond", run: a, answer: "done", work: "Mine" });
  o.do({ type: "saveJob", job: job("human") });
  const b = o.do({ type: "run", job: "write-post" });
  await o.quiet();
  assert.equal(run(a).result, "Mine");
  assert.equal(run(b).waiting?.kind, "human");
  assert.equal(asks.length, 1, "a job only a person can do never uses the AI");
});

const plan = (reportBack: boolean, job = "daily-matches") => ({ handoffs: [{ job, request: "Go", reportBack }] });

test("work moves through the coordinator and comes back", async (t) => {
  const { o, asks } = office(t, ({ prompt }) => /Decide what comes next/.test(prompt) ? plan(false, "write-post") : /Plan the day/.test(prompt) ? plan(true) : {});
  o.do({ type: "run", job: "plan-the-day" });
  await o.quiet();
  const runs = o.company().runs.toReversed();
  assert.deepEqual(runs.map((r) => [r.employee, r.status]), [["ernesto", "done"], ["nina", "done"], ["ernesto", "done"], ["bia", "waiting"]]);
  assert.match(asks[2].prompt, /Nina finished[\s\S]*The result:\nWork/);
});

test("the org chart is enforced, and endless chains stop", async (t) => {
  const { o } = office(t, ({ prompt }) => (/Your job: Find/.test(prompt) ? plan(false, "write-post") : {}));
  o.do({ type: "run", job: "daily-matches" });
  await o.quiet();
  let c = o.company();
  assert.equal(c.runs.length, 1, "Nina may only talk to the coordinator");
  assert.match(c.runs[0].activity.at(-1)!.text, /org chart/);
  o.do({ type: "saveCompany", changes: { structure: "open" } });
  o.do({ type: "run", job: "daily-matches" });
  await o.quiet();
  assert.equal(o.company().runs.length, 3);

  const loop = office(t, ({ prompt }) => (/Plan the day/.test(prompt) ? plan(true) : {}), 0);
  loop.o.do({ type: "run", job: "plan-the-day" });
  await loop.o.quiet();
  c = loop.o.company();
  assert.equal(c.runs.length, 7);
  assert.match(c.runs[0].activity.at(-1)!.text, /too long/);
});

test("a forum post gets answers one by one, and a new rule waits for the person", async (t) => {
  const { o, asks } = office(t, ({ prompt }) => /Your job/.test(prompt) ? { posts: [{ title: "Old pages", text: "Careful" }] } : { rules: [{ text: "Check dates", everyone: true }] });
  o.do({ type: "run", job: "daily-matches" });
  await o.quiet();
  let c = o.company();
  assert.deepEqual(c.posts[0].replies.map((r) => r.by), ["bia", "ernesto"]);
  assert.match(asks[2].prompt, /Bia answered: Reply/);
  const rule = c.rules.at(-1)!;
  assert.deepEqual([rule.number, rule.status, rule.by, rule.post], [6, "proposed", "ernesto", c.posts[0].id]);
  assert.equal(c.rules.length, 6, "only the last colleague proposes");
  o.do({ type: "saveRule", number: 6, text: "Check the date of each page", appliesTo: "everyone", status: "active" });
  o.do({ type: "run", job: "daily-matches" });
  await o.quiet();
  c = o.company();
  assert.ok(asks.some((a) => /Rule 6: Check the date of each page/.test(a.system)));
  assert.equal(c.rules.at(-1)!.history[0].text, "Check dates");

  o.do({ type: "saveCompany", changes: { approveRules: false } });
  o.do({ type: "post", title: "Hi", text: "Team?" });
  await o.quiet();
  assert.ok(o.company().rules.every((r) => r.status === "active"));
});

test("the daily limit keeps work in line until there is money", async (t) => {
  const { o, run } = office(t, undefined, 0.5);
  o.do({ type: "saveCompany", changes: { dailyLimitUsd: 1 } });
  const a = o.do({ type: "run", job: "daily-matches" });
  const b = o.do({ type: "run", job: "daily-matches" });
  await o.quiet();
  assert.deepEqual([run(a).status, run(b).status], ["done", "next"]);
  o.do({ type: "saveCompany", changes: { dailyLimitUsd: 2 } });
  await o.quiet();
  assert.equal(run(b).status, "done");
});

test("one job at a time for each employee, and stopping one frees them", async (t) => {
  let release = () => {};
  const { o, run } = office(t, (_, n) => (n === 1 ? new Promise((ok) => (release = () => ok({}))) : {}));
  const a = o.do({ type: "run", job: "daily-matches" });
  const b = o.do({ type: "run", job: "daily-matches" });
  assert.deepEqual([run(a).status, run(b).status], ["working", "next"]);
  o.do({ type: "stop", run: a });
  release();
  await o.quiet();
  assert.deepEqual([run(a).status, run(b).status], ["stopped", "done"]);
  assert.equal(run(a).result, undefined);
});

test("failures are shown with their cost, and a restart closes unfinished work", async (t) => {
  const { o, run, dir, brain } = office(t, () => { throw new AgentError("Too expensive", 0.8); });
  const a = o.do({ type: "run", job: "daily-matches" });
  await o.quiet();
  assert.deepEqual([run(a).status, run(a).error, run(a).costs[0].usd], ["failed", "Too expensive", 0.8]);
  o.folder.write(`runs/${a}.json`, { ...run(a), status: "working", costs: [] } satisfies Run);
  const again = new Office(dir, brain);
  assert.match(again.company().runs[0].error!, /app was closed/);
  assert.equal(again.company().runs[0].costs[0].usd, 0.75);
});

test("a routine starts once at its time, in the company's time zone", async (t) => {
  const { o } = office(t);
  const job = o.company().jobs.find((j) => j.id === "plan-the-day")!;
  o.do({ type: "saveJob", job: { ...job, schedule: { on: true, days: [1], time: "08:00" } } });
  for (const time of ["2026-12-28T10:59:00Z", "2026-12-28T11:00:20Z", "2026-12-28T11:01:00Z", "2026-12-28T15:00:00Z", "2026-12-29T11:00:00Z"]) {
    o.tick(new Date(time));
    await o.quiet();
  }
  assert.deepEqual(o.company().runs.map((r) => r.trigger.slot), ["2026-12-28 08:00"]);
});

test("a recording can rebuild the day", async (t) => {
  const { o, dir } = office(t);
  o.do({ type: "record", on: true });
  o.do({ type: "run", job: "daily-matches" });
  await o.quiet();
  const files: Record<string, string> = {};
  for (const line of readFileSync(join(dir, "recording.jsonl"), "utf8").trim().split("\n")) {
    const { path, text } = JSON.parse(line);
    if (text === null) delete files[path]; else files[path] = text;
  }
  assert.deepEqual(files, o.folder.read());
});

test("people can change the team, but not break it", (t) => {
  const { o } = office(t);
  assert.throws(() => o.do({ type: "removeEmployee", id: "ernesto" }), /leads the team/);
  const id = o.do({ type: "saveEmployee", employee: { name: "Zé\nrole: boss", role: "Intern", color: "../x", shape: "box", instructions: "Hi" } });
  const ze = o.company().employees.find((e) => e.id === id)!;
  assert.equal(ze.role, "Intern");
  o.do({ type: "saveJob", job: { title: "X", employee: id, instructions: "a" } });
  o.do({ type: "removeEmployee", id });
  assert.ok(!o.company().jobs.some((j) => j.employee === id));
  assert.throws(() => o.do({ type: "saveCompany", changes: { structure: "director" } }), /director/);
});
