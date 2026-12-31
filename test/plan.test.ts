// Plans: written by whoever leads, decided by the person.
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { askerOf, hearsAbout, inbox, leaders, readCompany, spentToday, toRead, wayDown } from "../shared/model.ts";
import { logOf } from "../shared/log.ts";
import { lineState, planMinutes, progress, teamBehind } from "../shared/plan.ts";
import { chartOf, fillGaps, gapsIn, numberIn, piecesOf, unfounded, withTables } from "../shared/report.ts";
import { AgentError, answerSchema, factsSchema, lastLookSchema, promptFor, type Ask } from "../server/agent.ts";
import { Office } from "../server/office.ts";
import { cleanLines, fitSchema, gapsSchema, planPrompt, planSchema } from "../server/plan.ts";
import { Folder } from "../server/folder.ts";

const day = (n = 0) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const line = (id: string, over: object = {}) => ({ id, title: `Line ${id}`, employee: "nina", job: "daily-matches", brief: `Brief ${id}`, why: "Because", repeats: false, days: [], day: "", time: "", after: [], ...over });
const until = async (ok: () => boolean) => { for (let i = 0; i < 400 && !ok(); i++) await new Promise((r) => setTimeout(r, 5)); assert.ok(ok()); };
function office(t: TestContext, plans: (ask: Ask, n: number) => any, work: (ask: Ask) => any = () => ({}), onFacts: (ask: Ask) => any = () => ({ facts: [], fixes: [], breaks: "" })) {
  const dir = mkdtempSync(join(tmpdir(), "oz-"));
  cpSync("test/companies/stoccer", dir, { recursive: true });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const rounds: Ask[] = [], jobs: Ask[] = [], looks: Ask[] = [];
  const o = new Office(dir, async (ask) => {
    if (ask.schema === planSchema) { rounds.push(ask); return { value: { reply: "Here it is", summary: "Good", lines: [], ...await plans(ask, rounds.length) }, costUsd: 0.03 }; }
    if (ask.schema === factsSchema) return { value: onFacts(ask), costUsd: 0 };
    if (ask.schema === lastLookSchema) { looks.push(ask); return { value: { missing: "", work: "", note: "" }, costUsd: 0 }; }
    if (ask.schema !== answerSchema) return { value: { title: "", needs: "" }, costUsd: 0 };
    jobs.push(ask);
    return { value: { status: "done", question: "", work: "Work", needsYes: false, decisions: [], handoffs: [], posts: [], sources: [], ...await work(ask) }, costUsd: 0.01 };
  });
  const plan = () => o.company().plans[0];
  const states = () => plan().lines.map((l) => lineState(o.company(), plan(), l).is);
  return { o, plan, states, rounds, jobs, looks };
}

test("nothing starts before the yes, and after it one-off work starts and what repeats becomes a routine", async (t) => {
  const { o, plan, states, rounds, jobs, looks } = office(t, () => ({ lines: [
    line("1"), line("2", { title: "Post", employee: "bia", job: "write-post", after: ["1"] }), line("3", { day: day(3), time: "09:00" }),
    line("4", { title: "Player questions", employee: "teo", job: "answer-player", repeats: true, days: ["Mon", "Thu"], time: "10:00" }),
  ] }), ({ prompt }) => (/Brief 1/.test(prompt) ? { work: "Porto play at 17:45", sources: [{ title: "", url: "https://a.com" }] } : { work: "# Post\n\nHi", needsYes: true }));
  o.do({ type: "plan", goal: "Help new players" });
  assert.throws(() => o.do({ type: "planApprove", plan: plan().id }), /being written/);
  await o.quiet();
  assert.deepEqual([jobs.length, o.company().runs.length, plan().status], [0, 0, "ready"]);
  assert.deepEqual(inbox(o.company()).map((i) => i.plan?.goal), ["Help new players"]);
  assert.match(rounds[0].prompt, /Help new players[\s\S]*Nina \(nina\)[\s\S]*- write-post: "Write a post about a match", done by Bia/);
  assert.equal(rounds[0].web, undefined);
  assert.ok(Math.abs(spentToday(o.company()) - 0.03) < 1e-9, "planning counts for the day");
  assert.throws(() => o.do({ type: "plan", goal: "Another" }), /already a plan/);

  const before = o.company().jobs.length;
  o.do({ type: "planApprove", plan: plan().id });
  await o.quiet();
  assert.deepEqual(states(), ["done", "asks", "later", "routine"]);
  assert.equal(jobs.length, 2);
  assert.match(jobs[1].prompt, /What Nina brought for this, “Line 1”:\nPorto play at 17:45\nSources: +https:\/\/a\.com[\s\S]*asked for:\n\nHelp new players[\s\S]*one part of it, and yours[\s\S]*Post\. Brief 2[\s\S]*set up[^\n]*Player questions/);
  assert.deepEqual([toRead(o.company()).length, inbox(o.company()).map((i) => i.run?.title), looks.length], [0, ["Post"], 0], "what another line builds on isn't a result of its own");
  const added = o.company().jobs.find((j) => j.title === "Player questions")!;
  assert.deepEqual([added.schedule!.days, added.schedule!.time, added.instructions, o.company().jobs.length], [[1, 4], "10:00", "Brief 4", before + 1], "a job that asks for something can't repeat, so the yes makes a new one");
  o.do({ type: "respond", run: inbox(o.company())[0].id, answer: "approve" });
  assert.deepEqual(progress(o.company(), plan()), { done: 2, all: 3, left: 1, routines: 1 });

  // The next day comes, and nothing starts twice.
  o.tick(new Date(Date.now() + 4 * 86_400_000));
  await o.quiet();
  assert.equal(o.company().runs.filter((r) => r.trigger.line === "3").length, 1);
  o.tick(new Date(Date.now() + 5 * 86_400_000));
  await o.quiet();
  assert.equal(o.company().runs.filter((r) => r.trigger.plan).length, 3);
});

test("the person changes lines, talks about the plan, and a new plan takes the place of the old one", async (t) => {
  const { o, plan, states, rounds } = office(t, ({ prompt }, n) => (n === 1 ? { lines: [line("1"), line("2", { day: day(2) })] } : n === 2 ? { reply: "Which players?" } : n === 3 ? { lines: [line("1"), line("5", { day: day(1) })] } : { lines: [line("1", { title: "New", day: day(1) })] }));
  o.do({ type: "plan", goal: "Week" });
  await o.quiet();
  const id = plan().id;
  o.do({ type: "planLine", plan: id, line: { ...plan().lines[0], title: "Mine", employee: "bia", day: day(1) } });
  assert.deepEqual([plan().lines[0].title, plan().lines[0].employee, plan().lines[0].job], ["Mine", "bia", undefined]);
  o.do({ type: "planRemove", plan: id, line: "2" });
  o.do({ type: "planTalk", plan: id, text: "More about players" });
  await o.quiet();
  assert.match(rounds[1].prompt, /"title":"Mine"[\s\S]*took these out[^\n]*Line 2[\s\S]*Person: More about players/);
  assert.deepEqual([plan().lines.length, plan().talk.at(-1)!.text], [2, "Which players?"], "a question leaves the lines as they were");
  o.do({ type: "planTalk", plan: id, text: "New ones" });
  await o.quiet();
  assert.deepEqual(plan().lines.map((l) => [l.id, !!l.removed]), [["1", false], ["5", false], ["2", true]]);
  o.do({ type: "planApprove", plan: id });
  await o.quiet();
  assert.deepEqual(states(), ["done", "later", "later"]);

  o.do({ type: "plan", goal: "Next week" });
  await o.quiet();
  assert.match(rounds.at(-1)!.prompt, /The plan before this one:\n- Line 1, Nina, done\n- Line 5, Nina, later/);
  o.do({ type: "planApprove", plan: plan().id });
  const old = o.company().plans.find((p) => p.id === id)!;
  assert.ok(old.endedAt);
  assert.equal(lineState(o.company(), old, old.lines[1]).is, "ended");
});

test("when something a line needs doesn't work out, it waits for the person", async (t) => {
  const { o, plan, states } = office(t, () => ({ lines: [line("1"), line("2", { employee: "bia", job: "write-post", after: ["1"] })] }), ({ prompt }) => { if (/Brief 1/.test(prompt)) throw new AgentError("Broken", 0.01); return {}; });
  o.do({ type: "plan", goal: "Week" });
  await o.quiet();
  o.do({ type: "planApprove", plan: plan().id });
  await o.quiet();
  assert.deepEqual(states(), ["failed", "blocked"]);
  o.do({ type: "planStart", plan: plan().id, line: "2" });
  assert.throws(() => o.do({ type: "planStart", plan: plan().id, line: "2" }), /already running/);
  await o.quiet();
  assert.deepEqual(states(), ["failed", "done"]);
});

test("one piece that fails doesn't cost the person the rest", async (t) => {
  const { o, plan, states, jobs } = office(t, () => ({ lines: [line("1"), line("2", { employee: "teo", job: "" }), line("3", { employee: "bia", job: "write-post", after: ["1", "2"] })] }), ({ prompt }) => { if (/Brief 1/.test(prompt) && !/<notes>/.test(prompt)) throw new AgentError("Broken", 0.01); return { work: "Found two" }; });
  o.do({ type: "plan", goal: "Week" });
  await o.quiet();
  o.do({ type: "planApprove", plan: plan().id });
  await o.quiet();
  assert.deepEqual(states(), ["failed", "done", "done"]);
  assert.match(jobs.at(-1)!.prompt, /Found two[\s\S]*didn't work out, so you don't have it:\n- Line 1: Brief 1/);
});

test("work flows from one line to the next, without dates, and one line can wait for several", async (t) => {
  let free = () => {};
  const slow = new Promise<void>((yes) => { free = yes; });
  const { o, plan, states, rounds, jobs } = office(t, () => ({ lines: [
    line("1"), line("2", { employee: "teo", job: "" }), line("3", { employee: "bia", job: "write-post", after: ["1", "2"] }), line("4", { employee: "nina", after: ["3"] }),
  ] }), async ({ prompt }) => { if (/^Brief 2/m.test(prompt) || /Brief 2(?![\s\S]*Brief 3)/.test(prompt)) await slow; return { work: /Brief 2/.test(prompt) ? "Found two" : "Found one" }; });
  o.do({ type: "plan", goal: "Flow" });
  await until(() => plan().status === "ready");
  assert.match(rounds[0].prompt, /no calendar to fill/);
  assert.throws(() => o.do({ type: "planLine", plan: plan().id, line: { ...plan().lines[0], employee: "nobody" } }), /by whom/);
  // Two lines can't wait for each other, so that wish is left out.
  o.do({ type: "planLine", plan: plan().id, line: { ...plan().lines[0], after: ["4"] } });
  assert.equal(plan().lines[0].after, undefined);
  o.do({ type: "planApprove", plan: plan().id });
  await until(() => states()[0] === "done");
  assert.deepEqual(states(), ["done", "working", "later", "later"]);
  assert.equal(lineState(o.company(), plan(), plan().lines[2]).after?.id, "2");
  free();
  await o.quiet();
  assert.deepEqual(states(), ["done", "done", "done", "done"]);
  const third = jobs.find((j) => /Brief 3/.test(j.prompt))!.prompt;
  assert.match(third, /“Line 1”:\nFound one[\s\S]*“Line 2”:\nFound two/);
});

test("a plan from before v0.26 still works, with its single line to wait for", async (t) => {
  const { o, plan, states } = office(t, () => ({ lines: [line("1"), line("2", { after: ["1"] })] }));
  o.do({ type: "plan", goal: "Old" });
  await o.quiet();
  const p = plan();
  o.folder.write(`plans/${p.id}.json`, { ...p, lines: [{ ...p.lines[0], day: day(), time: "00:00" }, { ...p.lines[1], after: "1", day: day(), time: "00:00" }] });
  o.do({ type: "planApprove", plan: p.id });
  assert.equal(states()[1], "later");
  await o.quiet();
  assert.deepEqual(states(), ["done", "done"]);
});

test("work from a plan comes from whoever wrote it, down the org chart, and not from the person", async (t) => {
  const { o, plan, jobs } = office(t, () => ({ lines: [line("1")] }));
  o.do({ type: "move", id: "nina", boss: "bia", takes: { bia: "teo" } });
  o.do({ type: "plan", goal: "Week" });
  await o.quiet();
  o.do({ type: "planApprove", plan: plan().id });
  await o.quiet();
  const c = o.company(), run = c.runs.find((r) => r.trigger.line === "1")!;
  assert.equal(askerOf(c, run), "ernesto");
  assert.deepEqual(wayDown(c, askerOf(c, run), run.employee), [["ernesto", "bia"], ["bia", "nina"]]);
  assert.deepEqual(wayDown(c, "teo", "nina"), [["teo", "nina"]]);
  assert.match(jobs[0].prompt, /Ernesto asked you, as part of a plan the person said yes to:\nBrief 1/);
  const log = logOf(c);
  assert.ok(log.some((l) => l.who === "ernesto" && l.text === "Asked Nina, on Bia's team: Line 1"));
  assert.ok(!log.some((l) => l.who === "you" && /Asked Nina/.test(l.text)));
});

test("stopping, dropping and running out of money", async (t) => {
  const { o, plan } = office(t, async ({ signal }) => { await new Promise((_, no) => signal!.addEventListener("abort", () => no(new Error("Stopped")))); });
  o.do({ type: "plan", goal: "Week" });
  o.do({ type: "stop", run: "all" });
  await o.quiet();
  assert.equal(plan().status, "dropped");
  o.do({ type: "saveCompany", changes: { dailyLimitUsd: 0.1 } });
  assert.throws(() => o.do({ type: "plan", goal: "Week" }), /money is used up/);
  assert.equal(o.company().plans.length, 1);
});

test("nothing in an answer is trusted", (t) => {
  const { o } = office(t, () => ({}));
  o.do({ type: "saveJob", job: { ...o.company().jobs.find((j) => j.id === "daily-matches"), data: true } });
  o.folder.write("database.json", { collections: [] });
  const c = o.company();
  const lines = cleanLines(c, "ernesto", [
    line("1", { employee: "nobody" }), line("2", { employee: "ernesto" }), line("3", { day: "1999-01-01", time: "99:99", job: "write-post" }), line("3", { after: ["3"] }),
    line("4", { employee: "Bia", job: "write-post", after: ["3"] }), line("5", { repeats: true, days: ["Mon", "x"], after: ["3"] }), line("6", { after: ["9"] }), "x", null,
  ]);
  assert.deepEqual(lines.map((l) => [l.id, l.employee, l.job, l.day, l.time, l.after]), [["3", "nina", undefined, "", "", undefined], ["4", "nina", "daily-matches", "", "", ["3"]], ["5", "bia", "write-post", "", "", ["3"]], ["6", "nina", "daily-matches", "", "09:00", undefined], ["7", "nina", "daily-matches", "", "", undefined]]);
  // What comes out of a private tool doesn't go straight to somebody with the web.
  assert.equal(cleanLines(c, "ernesto", [line("1"), line("2", { employee: "bia", job: "write-post", after: ["1"] })])[1].after, undefined);
  o.folder.write("plans/p.json", { id: "p", at: new Date().toISOString(), by: "ernesto", goal: "Week", summary: "", status: "ready", talk: [], costs: [], lines: cleanLines(c, "ernesto", [line("1"), line("2", { employee: "bia", job: "write-post" })]) });
  assert.throws(() => o.do({ type: "planLine", plan: "p", line: { ...o.company().plans[0].lines[1], after: ["1"] } }), /reads a connected tool/);
});

test("a plan needs no words: whoever leads decides what matters most", async (t) => {
  const { o, plan, rounds } = office(t, () => ({ lines: [line("1")] }));
  o.do({ type: "plan", goal: "  " });
  await o.quiet();
  assert.deepEqual([plan().goal, plan().status, o.company().runs.length], ["What matters most now", "ready", 0]);
  assert.match(rounds[0].prompt, /They left the choice to you/);
  o.do({ type: "planDrop", plan: plan().id });
  o.do({ type: "plan", goal: "Focus on new players" });
  await o.quiet();
  assert.doesNotMatch(rounds[1].prompt, /They left the choice to you/);
});

test("the end of a plan gets the finished work of a manager's team, all of it, and shows everyone behind it", async (t) => {
  const long = `Every fact counts. ${"x".repeat(9000)} The last fact.`;
  const { o, plan, states, jobs, looks } = office(t, () => ({ lines: [line("1", { employee: "ernesto2", job: "" }), line("2", { title: "Report", employee: "bia", job: "write-post", after: ["1"] })] }), ({ prompt, onActivity }) =>
    /You make what the person gets/.test(prompt) ? { work: "# It holds\n\nUp 18% [Q3](https://a.com/q3) and [other](https://made.up).\n\n```chart\nbars: Growth\n| | Q2 | Q3 |\n| A | 12% | 18% |\n| B | 5% | 7% |\n```\n\n```chart\nbars: Invented\n| | Q2 |\n| A | 77% |\n| B | 5% |\n```" }
      : /Everyone you asked has finished/.test(prompt) ? { work: `${long} 12% 18% 5% 7% [Q3](https://a.com/q3)` }
        : /Lead the team/.test(prompt) || /Brief 1/.test(prompt) && !/Your colleague/.test(prompt) && prompt.includes("as part of a plan") ? { work: "Nina is working on it.", handoffs: [{ job: "daily-matches", request: "Find it" }] } : (onActivity?.("read", "https://a.com/q3"), { work: "# Nina's facts\n\nFound in [Q3](https://a.com/q3)" }));
  o.folder.write("employees/ernesto2.md", "---\nname: Marta\nrole: Manager\ncolor: blue\nshape: box\nlevel: manager\n---\nYou lead.");
  o.do({ type: "move", id: "nina", boss: "ernesto2" });
  o.do({ type: "plan", goal: "Report" });
  await o.quiet();
  o.do({ type: "planApprove", plan: plan().id });
  await o.quiet();
  assert.deepEqual(states(), ["done", "done"]);
  const last = jobs.filter((j) => /You make what the person gets/.test(j.prompt));
  assert.equal(last.length, 1);
  assert.ok(last[0].prompt.includes(long) && !last[0].prompt.includes("Nina is working on it."), "it waits for the finished work, and nothing is cut");
  assert.match(last[0].prompt, /What the person asked for:\n\nReport\n/);
  assert.doesNotMatch(`${last[0].prompt}${last[0].system}`, /Brief 2|You may give work to|forum:/, "the person's own words, and not what the plan made of them");
  assert.deepEqual([last[0].ai, last[0].web, last[0].offline], ["opus", { most: 10 }, undefined], "the strongest AI writes the end, and can check what everything stands on");
  assert.deepEqual([last[0].effort, looks.length], ["high", 0]);
  const [report] = toRead(o.company());
  assert.ok(report.maxCostUsd > o.company().jobs.find((j) => j.id === report.job)!.maxCostUsd && report.maxCostUsd <= 2, "the last text gets more room than its job");
  assert.ok(report.closes && /bars: Growth/.test(report.result!) && !/Invented|made\.up/.test(report.result!), "what nobody found is taken out");
  assert.deepEqual(report.sources!.map((s) => s.url), ["https://a.com/q3"]);
  assert.deepEqual(teamBehind(o.company(), report).map((h) => [h.id, h.also ?? ""]), [["ernesto2", ""], ["nina", ""], ["bia", ""], ["ernesto", "planned"]]);
  const n = jobs.length;
  o.do({ type: "planStart", plan: plan().id, line: "2" });
  await o.quiet();
  assert.deepEqual([jobs.length, /You make what the person gets/.test(jobs.at(-1)!.prompt)], [n + 1, true], "written again from the same findings");
  assert.throws(() => o.do({ type: "planStart", plan: plan().id, line: "1" }), /already running/);
  // What the day has left decides.
  const spent = spentToday(o.company()), again = async (left: number) => { o.folder.write("company.json", { ...JSON.parse(o.folder.read()["company.json"]), dailyLimitUsd: spentToday(o.company()) + left }); const l = looks.length, j = jobs.length; o.do({ type: "planStart", plan: plan().id, line: "2" }); await o.quiet(); return [jobs.length - j, looks.length - l]; };
  assert.ok(spent > 0);
  assert.deepEqual(await again(0.75), [1, 0]);
  assert.deepEqual(await again(0.305), [1, 0]);
  assert.deepEqual(await again(0.1), [0, 0]);
});

test("charts: read, refused when the numbers don't compare, and a table everywhere else", () => {
  const chart = (rows: string, first = "bars: Growth") => `${first}\n${rows}\n`;
  assert.deepEqual(chartOf(chart("| | Q2 | Q3 |\n|---|---|---|\n| A | −1.5% | 1,200% |\n| B | – | 7% |"))?.rows.map((r) => r.cells.map((c) => c.value)), [[-1.5, 1200], [undefined, 7]]);
  assert.equal(chartOf(chart("| | Q2 |\n| A | $3tn |\n| B | $800bn |")), undefined, "two units");
  assert.equal(withTables("Hi\n\n```chart\nline: Sales\n| | A |\n| Q1 | 1 |\n| Q2 | 2 |\n```\n\nBye"), "Hi\n\n**Sales**\n\n|   | A |\n| --- | --- |\n| Q1 | 1 |\n| Q2 | 2 |\n\n\nBye");
  assert.deepEqual([numberIn("1.234,5"), numberIn("US$1,234"), numberIn("2,5%")], [1234.5, 1234, 2.5]);
  assert.deepEqual(unfounded("In 2026, 3 of 40.4% and 157.39 and 41%", "40.42% and 41.2%"), ["157.39"]);
});

const GOOD = { aim: "Choose one match to watch", good: ["It compares three matches on the same measure"] };
function withGaps(t: TestContext, gaps: (ask: Ask) => any, extra: object = {}) {
  const asked: Ask[] = [];
  const x = office(t, () => ({ ...GOOD, lines: [line("1"), line("2", { employee: "teo" }), line("3", { title: "Post", employee: "bia", job: "write-post", after: ["1", "2"] })], ...extra }));
  const brain = (x.o as any).brain;
  (x.o as any).brain = async (ask: Ask) => (ask.schema === gapsSchema ? (asked.push(ask), { value: { tests: [], note: "", lines: [], say: "", ...await gaps(ask) }, costUsd: 0.04 }) : brain(ask));
  return { ...x, asked };
}

test("before the end, the leader looks at what came in, and what is missing gets done first", async (t) => {
  const { o, plan, states, jobs, asked } = withGaps(t, () => ({ note: "Both point to Porto", say: "Nobody looked at the tickets", lines: [
    { title: "Check the tickets", employee: "nina", job: "nothing-like-it", brief: "Are there tickets?", why: "It decides" }, { title: "Bad", employee: "nobody", job: "", brief: "x", why: "" }, { title: "Third", employee: "nina", job: "", brief: "x", why: "" }] }));
  o.do({ type: "plan", goal: "Help new players" });
  await o.quiet();
  assert.deepEqual([plan().aim, plan().good], [GOOD.aim, GOOD.good]);
  o.do({ type: "planApprove", plan: plan().id });
  await until(() => jobs.length === 4);
  await o.quiet();
  assert.equal(asked.length, 1, "it looks once");
  assert.match(asked[0].prompt, /Help new players[\s\S]*compares three matches[\s\S]*Brief 3[\s\S]*What Nina brought for this[\s\S]*What Téo brought for this/);
  for (const j of jobs.slice(0, 3)) assert.match(j.prompt, /What all of this is for: Choose one match to watch\nThe result at the end is only good if:\n- It compares three/);
  assert.deepEqual(plan().lines.map((l) => [l.id, l.title]), [["1", "Line 1"], ["2", "Line 2"], ["4", "Check the tickets"], ["3", "Post"]]);
  assert.match(jobs[2].prompt, /Are there tickets\?/);
  assert.match(jobs[3].prompt, /What Nina brought for this, “Check the tickets”[\s\S]*Both point to Porto[\s\S]*asked for:\n\nHelp new players/);
  assert.deepEqual(plan().lines[3].gaps!.added, ["4"]);
  assert.equal(states().at(-1), "done");
  assert.ok(plan().costs.some((x) => x.usd === 0.04), "the look counts for the day");
});

test("the end still comes when that look fails, finds nothing, isn't needed, or gets stopped", async (t) => {
  const failed = withGaps(t, () => { throw new Error("No"); });
  failed.o.do({ type: "plan", goal: "A" }); await failed.o.quiet(); failed.o.do({ type: "planApprove", plan: failed.plan().id });
  await until(() => failed.jobs.length === 3); await failed.o.quiet();
  assert.deepEqual([failed.asked.length, failed.plan().lines.length, failed.states()], [1, 3, ["done", "done", "done"]]);

  const old = withGaps(t, () => ({}), { good: [] });
  old.o.do({ type: "plan", goal: "A" }); await old.o.quiet(); old.o.do({ type: "planApprove", plan: old.plan().id });
  await until(() => old.jobs.length === 3); await old.o.quiet();
  assert.deepEqual([old.asked.length, old.states().at(-1)], [0, "done"]);

  const stopped = withGaps(t, ({ signal }) => new Promise((_, no) => signal!.addEventListener("abort", () => no(new Error("stopped")))));
  stopped.o.do({ type: "plan", goal: "A" }); await stopped.o.quiet(); stopped.o.do({ type: "planApprove", plan: stopped.plan().id });
  await until(() => stopped.asked.length === 1);
  assert.equal(stopped.plan().lines[2].gaps!.open, true);
  stopped.o.do({ type: "stop", run: "all" });
  await stopped.o.quiet();
  assert.deepEqual([stopped.jobs.length, stopped.states()], [2, ["done", "done", "problem"]], "nothing starts after a stop");
  stopped.o.do({ type: "planStart", plan: stopped.plan().id, line: "3" });
  await stopped.o.quiet();
  assert.deepEqual(stopped.states(), ["done", "done", "done"]);
});
test("whoever writes the end knows what the person was told before, and the plan knows what money is left", () => {
  const c = readCompany(new Folder("examples/financial-research").read());
  const run = (over: object) => ({ id: "b", kind: "job", job: "write-report", title: "Rank the names", employee: "grace", status: "working", trigger: { by: "you" }, request: "", instructions: "x", autonomy: "auto", maxCostUsd: 1, createdAt: new Date().toISOString(), activity: [], talk: [], decisions: [], rules: [], handoffs: [], costs: [], depth: 0, closes: true, ...over }) as any;
  c.runs = [run({ id: "a", status: "done", result: "# Halozyme first", costs: [{ at: new Date().toISOString(), usd: 2 }] }), run({ id: "z", status: "done", employee: "tom", result: "# Not Grace's" })];
  assert.match(promptFor(c, run({})), /Reports the person got before:\n“Rank the names”, [\d-]+:\n# Halozyme first\n\nIf one of them/);
  assert.doesNotMatch(promptFor(c, run({ closes: undefined })), /got before/);
  const long = `# Old report ${"x".repeat(9000)} an open inquiry`;
  c.runs = [run({ id: "q", status: "done", title: "Something else entirely", result: `# Other ${"y".repeat(9000)} hidden end` }), run({ id: "a", status: "done", result: long })];
  assert.match(promptFor(c, run({})), /an open inquiry/, "the report about the same question comes whole");
  assert.doesNotMatch(promptFor(c, run({})), /hidden end/);
  c.runs = [run({ id: "a", status: "done", result: "# Halozyme first", costs: [{ at: new Date().toISOString(), usd: 2 }] })];
  c.dailyLimitUsd = 4.3;
  assert.match(planPrompt(c, { id: "p", by: c.coordinator!, goal: "g", lines: [], talk: [], costs: [], status: "working", createdAt: "" } as any).prompt, /US\$2\.30 is left now.*about 4 lines before the last one/);
});

test("the end of a plan isn't written twice, but the end that a manager's team made, and pictures, are looked at", () => {
  const dir = mkdtempSync(join(tmpdir(), "oz-"));
  cpSync("examples/marketing-agency", dir, { recursive: true });
  const o = new Office(dir, (async () => ({ value: {}, costUsd: 0 })) as any), c = o.company();
  const manager = leaders(c).find((id) => id !== c.coordinator)!;
  o.folder.write("plans/p.json", { id: "p", by: c.coordinator, at: "2026-12-29T10:00:00Z", goal: "g", summary: "", lines: [], status: "approved", talk: [], costs: [] });
  const looked = (employee: string, over: object, work = "Work") => (o as any).needsLook({ id: "r", employee, trigger: { by: "you", plan: "p", line: "1" }, handoffs: [], ...over }, { status: "done", work, handoffs: [] });
  assert.equal(looked(manager, { closes: true }), false);
  assert.equal(looked(manager, { closes: true }, "![A](visual:1a2b)"), true);
  assert.equal(looked(manager, { closes: true, trigger: { by: "you", plan: "p", line: "1", wrapUp: true } }), true);
  assert.equal(looked(manager, {}), false);
  assert.equal(looked(manager, { closes: true, trigger: { by: "you" } }), false);
  assert.equal(looked(c.coordinator!, { closes: true }), false);
  rmSync(dir, { recursive: true, force: true });
});

test("a finished result can still be changed, and a plan says how long it takes", async (t) => {
  let n = 0;
  const { o, plan, states, jobs } = office(t, () => ({ lines: [line("1"), line("2", { employee: "teo", job: "" }), line("3", { employee: "bia", job: "write-post", after: ["1", "2"] })] }), () => ({ work: `Version ${++n}`, needsYes: false }));
  o.do({ type: "plan", goal: "Week" });
  await o.quiet();
  assert.equal(planMinutes(o.company(), plan()), 15, "two at the same time, and then the end");
  o.do({ type: "planApprove", plan: plan().id });
  await o.quiet();
  for (const r of o.company().runs.filter((x) => x.status === "waiting")) o.do({ type: "respond", run: r.id, answer: "approve" });
  await o.quiet();
  assert.deepEqual(states(), ["done", "done", "done"]);
  const [end] = o.company().runs.filter((r) => r.closes), part = o.company().runs.find((r) => r.trigger.line === "1")!;
  assert.throws(() => o.do({ type: "respond", run: part.id, answer: "change", text: "More" }), /already used/);
  assert.throws(() => o.do({ type: "respond", run: end.id, answer: "change", text: " " }), /what should change/);
  o.do({ type: "respond", run: end.id, answer: "change", text: "Half as long" });
  await o.quiet();
  assert.match(jobs.at(-1)!.prompt, new RegExp(`${end.result}[\\s\\S]*Person: Half as long[\\s\\S]*does what the person last asked`));
  const after = o.company().runs.find((r) => r.id === end.id)!;
  assert.notEqual(after.draft, end.result);
  assert.equal(o.company().runs.filter((r) => r.closes).length, 1, "the same piece of work, with a new version");
});

test("the plan asks what only the person knows, and everybody hears the answers", async (t) => {
  const q = (ask: string) => ({ ask, assume: `Usual ${ask}` });
  const { o, plan, rounds, jobs } = office(t, (_, n) => ({ lines: [line("1"), line("2", { employee: "bia", job: "write-post", after: ["1"] })], questions: n === 1 ? [q("Where?"), q("Since when?"), q("Who?"), q("Too many")] : [q("How many?")] }), () => ({ work: "Work", needsYes: false }));
  o.do({ type: "plan", goal: "Trip" });
  await o.quiet();
  assert.equal(plan().questions!.length, 3);
  o.do({ type: "planTalk", plan: plan().id, text: "Shorter", answers: ["Porto", "", 7] });
  await o.quiet();
  assert.match(rounds[1].prompt, /asked, and answered:\n- Where\? Porto\n[\s\S]*Since when\? Usual[\s\S]*Don't ask any of this again/);
  assert.deepEqual(plan().questions!.map((x) => [x.ask, x.answer]), [["Where?", "Porto"], ["How many?", undefined]]);
  o.do({ type: "planApprove", plan: plan().id, answers: [null, " Twelve "], extra: "One of us uses a wheelchair" });
  await o.quiet();
  assert.equal(jobs.length, 2);
  for (const j of jobs) assert.match(j.prompt, /- Where\? Porto\n- How many\? Twelve\n[\s\S]*want you to know:\nOne of us uses a wheelchair/);
});

test("the facts the end stands on are looked up once more, corrected, and shown with their page", async (t) => {
  const checks: Ask[] = [];
  const fact = (claim: string, is: string, url = "https://a.com/terms") => ({ claim, is, url, note: "" });
  const { o, plan, jobs } = office(t, () => ({ lines: [line("1"), line("2", { employee: "bia", job: "write-post", after: ["1"] })] }), ({ prompt }) => ({ work: /You make what/.test(prompt) ? /has to change/.test(prompt) ? "# Plan B" : "# Plan\n\nIt is never allowed. It costs 10." : "Work", needsYes: false }),
    (ask) => { checks.push(ask); return { facts: [fact("With a permit it is allowed", "corrected"), fact("It costs 10", "right", "made up"), fact("Open daily", "open", ""), fact("Run by the city", "reworded", "")], fixes: [{ old: "never allowed", new: "allowed with a permit" }, { old: "not there", new: "x" }], breaks: checks.length === 2 ? "It closed, so the place has to change" : "" }; });
  o.do({ type: "plan", goal: "Trip" }); await o.quiet();
  o.do({ type: "planApprove", plan: plan().id }); await o.quiet();
  const end = o.company().runs.find((r) => r.closes)!;
  assert.equal(end.result, "# Plan\n\nIt is allowed with a permit. It costs 10.");
  assert.deepEqual(end.facts!.map((f) => [f.is, f.url]), [["corrected", "https://a.com/terms"], ["open", undefined], ["open", undefined]], "without a page, nothing counts as checked, and what the text no longer needs isn't shown");
  assert.ok(end.activity.some((a) => a.text === "Checked 4 facts, corrected 1, and reworded 1 that nobody could confirm"));
  assert.deepEqual([checks.length, checks[0].web, checks[0].ai], [1, { most: 10 }, "claude"]);
  assert.match(checks[0].prompt, /asked for this:\n\nTrip[\s\S]*It is never allowed/);
  // When a wrong fact overturns the result, whoever wrote it makes a new one, once.
  const n = jobs.length;
  o.do({ type: "planStart", plan: plan().id, line: "2" }); await o.quiet();
  assert.deepEqual([jobs.length - n, checks.length, o.company().runs.find((r) => r.closes)!.result], [2, 2, "# Plan B"]);
});

test("a big result comes in pieces, and each can be changed and ticked off alone", async (t) => {
  const text = (one: string, two: string) => `# Trip\n\nUnder 100 euros.\n\n## 1. The **message**\n\n${one}\n\n### Smaller\n\n\`\`\`\n## 2. not this\n\`\`\`\n\n## 2. The list\n\n1. ${two}\n\n## Good to know\n\n## 3. too late`;
  const p = piecesOf(text("Hi", "Pack"))!;
  assert.deepEqual([p.intro, p.pieces.map((x) => `${x.n} ${x.title}`), p.rest], ["# Trip\n\nUnder 100 euros.", ["1 The message", "2 The list"], "## Good to know\n\n## 3. too late"]);
  assert.equal(piecesOf("## 1. Only one\n\nText"), undefined);
  assert.equal(piecesOf("## 2. Second\n\nA\n\n## 3. Third\n\nB"), undefined);
  const ruled = piecesOf("## 1. One\n\nA\n\n---\n\n## 2. Two\n\nB\n\n---\n\nNotes for you.")!;
  assert.deepEqual([ruled.pieces.map((x) => x.text), ruled.rest], [["A", "B"], "Notes for you."]);
  let n = 0;
  const { o, plan, jobs } = office(t, () => ({ lines: [line("1")] }), () => ({ work: n === 2 ? "I can't do that" : text(n ? "Hello [name]" : "Hi [name]", n++ ? "Changed too" : "Pack"), needsYes: false }));
  o.do({ type: "plan", goal: "Trip" }); await o.quiet();
  o.do({ type: "planApprove", plan: plan().id }); await o.quiet();
  const run = () => o.company().runs.find((r) => r.trigger.plan === plan().id)!;
  o.do({ type: "fill", run: run().id, values: { name: "Ana" } });
  for (const piece of [1, 2]) o.do({ type: "used", run: run().id, piece, on: true });
  assert.throws(() => o.do({ type: "used", run: run().id, piece: 3, on: true }), /isn't there/);
  o.do({ type: "respond", run: run().id, answer: "change", piece: 1, text: "Warmer" }); await o.quiet();
  assert.match(jobs.at(-1)!.prompt, /Hi Ana[\s\S]*Change only part 1, “The message”: Warmer/);
  assert.deepEqual(piecesOf(run().result!)!.pieces.map((x) => x.text.split("\n")[0]), ["Hello [name]", "1. Pack"], "the other part stays, whatever the new text says");
  assert.deepEqual([run().used, run().piece], [[2], undefined]);
  o.do({ type: "respond", run: run().id, answer: "change", piece: 1, text: "Again" }); await o.quiet();
  assert.deepEqual([run().result, run().used], ["I can't do that", undefined], "without that part, the new text counts, and the log says so");
  assert.ok(run().activity.some((a) => /couldn’t be changed alone/.test(a.text)));
});

test("gaps that only the person can fill are found, and filled in everywhere at once", async (t) => {
  const text = "# Letter\n\nCall [your phone] or [the date]. Again [your phone]. See [the rules](https://a.com), ![Picture](visual:1), [1], [x] and [ ].\n\n- [x] done\n\n```chart\nbars: [not this]\n```\n\nUse `[nor this]`.";
  assert.deepEqual(gapsIn(text), ["your phone", "the date"]);
  assert.equal(fillGaps("[my day] and [toString]", { "my day": "$& 1" }), "$& 1 and [toString]");
  const { o, plan } = office(t, () => ({ lines: [line("1")] }), () => ({ work: text, needsYes: false }));
  o.do({ type: "plan", goal: "Letter" }); await o.quiet();
  o.do({ type: "planApprove", plan: plan().id }); await o.quiet();
  const run = () => o.company().runs.find((r) => r.trigger.plan === plan().id)!;
  o.do({ type: "fill", run: run().id, values: { "your phone": " 555\n12 ", "the date": "", other: "x" } });
  assert.match(run().result!, /Call 555 12 or \[the date\]\. Again 555 12\./);
  assert.throws(() => o.do({ type: "fill", run: run().id, values: {} }), /at least one/);
});

test("what the person answers right before the yes goes into the briefs, and nothing else changes", async (t) => {
  const { o, plan, jobs } = office(t, () => ({ questions: [{ ask: "Budget?", assume: "None" }], lines: [line("1"), line("2"), line("3", { employee: "bia", job: "write-post", after: ["1", "2"] })] }));
  const brain = (o as any).brain, fits: Ask[] = [];
  let fail = false;
  (o as any).brain = async (ask: Ask) => {
    if (ask.schema !== fitSchema) return brain(ask);
    fits.push(ask);
    if (fail) throw new AgentError("No", 0.01);
    return { value: { briefs: [{ id: "1", brief: "Stay below 100" }, { id: "2", brief: "Not mine" }, { id: "9", brief: "x" }] }, costUsd: 0.04 };
  };
  o.do({ type: "plan", goal: "Trip" }); await o.quiet();
  o.do({ type: "planLine", plan: plan().id, line: { ...plan().lines[1], brief: "My own words" } });
  o.do({ type: "planApprove", plan: plan().id, answers: ["100"] });
  assert.deepEqual([plan().status, plan().yes, jobs.length], ["working", true, 0]);
  await o.quiet();
  assert.match(fits[0].prompt, /Budget\? 100[\s\S]*"id":"1"/);
  assert.doesNotMatch(fits[0].prompt, /My own words/);
  assert.deepEqual([plan().status, plan().yes, plan().lines.map((l) => l.brief)], ["approved", undefined, ["Stay below 100", "My own words", "Brief 3"]]);
  assert.match(jobs[0].prompt, /Stay below 100/);
  assert.ok(plan().costs.some((x) => x.usd === 0.04));
  // Without an answer there is nothing to fit, and if it fails, the work starts anyway.
  o.do({ type: "plan", goal: "Two" }); await o.quiet();
  o.do({ type: "planApprove", plan: plan().id, answers: [""] }); await o.quiet();
  assert.deepEqual([fits.length, plan().status], [1, "approved"]);
  fail = true;
  o.do({ type: "plan", goal: "Three" }); await o.quiet();
  o.do({ type: "planApprove", plan: plan().id, extra: "Quiet place" }); await o.quiet();
  assert.deepEqual([fits.length, plan().status, plan().lines[0].brief], [2, "approved", "Brief 1"]);
});

test("the same routine in a later plan changes the one that runs, and never adds a second", async (t) => {
  let time = "10:00";
  const { o, plan } = office(t, () => ({ lines: [line("1", { title: "Player questions", employee: "teo", job: "", brief: `At ${time}`, repeats: true, days: ["Mon"], time })] }));
  for (time of ["10:00", "11:00"]) {
    o.do({ type: "plan", goal: "Questions" });
    await o.quiet();
    o.do({ type: "planApprove", plan: plan().id });
    await o.quiet();
  }
  const routines = o.company().jobs.filter((j) => j.title === "Player questions");
  assert.deepEqual(routines.map((j) => [j.schedule!.time, j.instructions]), [["11:00", "At 11:00"]]);
});

test("a question brings answers to pick, and confirming what was assumed costs nothing more", async (t) => {
  const { o, plan } = office(t, (_, n) => ({ lines: [line("1")], questions: n === 2 ? [] : [{ ask: "Budget?", assume: "Small", others: ["Small", " Large ", "", "None", "Any"] }, { ask: "Where?", assume: "Porto" }] }));
  o.do({ type: "plan", goal: "Trip" }); await o.quiet();
  assert.deepEqual(plan().questions!.map((q) => q.others), [["Large", "None"], []]);
  o.do({ type: "planTalk", plan: plan().id, text: "Why?", answers: ["Large", ""] }); await o.quiet();
  assert.equal(plan().questions![0].answer, "Large");
  const n = plan().costs.length;
  o.do({ type: "planApprove", plan: plan().id, answers: [""] }); await o.quiet();
  assert.equal(plan().questions![0].answer, undefined, "an answer can be taken back");
  assert.equal(plan().costs.length, n + 1);
  o.do({ type: "plan", goal: "Trip 2" }); await o.quiet();
  const m = plan().costs.length;
  o.do({ type: "planApprove", plan: plan().id, answers: ["Small", ""] }); await o.quiet();
  assert.equal(plan().questions![0].answer, "Small");
  assert.equal(plan().costs.length, m);
});

test("feedback on a result goes to the coordinator, who plans who does what, and the new version starts from the old one", async (t) => {
  const { o, plan, states, rounds, jobs } = office(t, ({ prompt }) => (/too old/.test(prompt) ? { lines: [line("1", { brief: "Look again" }), line("2", { title: "New version", employee: "bia", job: "write-post", after: ["1"] })] }
    : /Later/.test(prompt) ? { lines: [line("1", { day: day(2) })] } : { lines: [line("1"), line("2", { employee: "bia", job: "write-post", after: ["1"] })] }),
    ({ prompt }) => ({ needsYes: /Old prices/.test(prompt), work: /The work so far/.test(prompt) ? "# Report\n\nNew [a](https://a.com)" : /Look again/.test(prompt) ? "Better prices" : /Brief 1/.test(prompt) ? "Old prices" : "# Report\n\nOld [a](https://a.com)", sources: [] }));
  const go = async (goal: string) => { o.do({ type: "plan", goal }); await o.quiet(); o.do({ type: "planApprove", plan: plan().id }); await o.quiet(); return plan().id; };
  const get = (id: string) => o.company().runs.find((r) => r.id === id)!;
  await go("Compare prices");
  const old = inbox(o.company())[0].run!, part = o.company().runs.find((r) => r.trigger.line === "1")!;
  assert.equal(old.waiting!.kind, "review");
  o.folder.write(`runs/${old.id}.json`, { ...old, draft: "# Report\n\nOld [a](https://a.com)" });
  const later = await go("Later");
  assert.throws(() => o.do({ type: "feedback", run: part.id, text: "More" }), /already used/);
  assert.throws(() => o.do({ type: "feedback", run: old.id, text: " " }), /what should change/);

  o.do({ type: "feedback", run: old.id, text: "The prices are too old", saveAsRule: true });
  assert.throws(() => o.do({ type: "feedback", run: old.id, text: "Again" }), /already a plan/);
  await o.quiet();
  assert.deepEqual([plan().by, plan().status, plan().about], ["ernesto", "ready", { run: old.id, title: "Report", asked: "Compare prices", closes: true }]);
  assert.equal(o.company().rules.find((r) => r.text === "The prices are too old")!.appliesTo, "everyone");
  assert.deepEqual(inbox(o.company()).map((i) => !!i.plan), [true], "the old version doesn't ask for a yes meanwhile");
  assert.match(rounds.at(-1)!.prompt, /asked for this before:\nCompare prices[\s\S]*now say:\nThe prices are too old[\s\S]*<report>\n# Report\n\nOld[\s\S]*Nina \(nina\), "[^"]*": Old prices/);
  assert.doesNotMatch(rounds.at(-1)!.prompt, /plan before this one|Reports the person got before/);

  const before = jobs.length;
  o.do({ type: "planApprove", plan: plan().id });
  await o.quiet();
  assert.equal(jobs.length, before + 2);
  assert.match(jobs[before].prompt, /Look again[\s\S]*now say:\nThe prices are too old[\s\S]*<report>\n# Report\n\nOld/);
  assert.match(jobs[before + 1].prompt, /Better prices[\s\S]*The work so far:\n# Report\n\nOld[\s\S]*Deliver the complete new version/);
  const anew = o.company().runs.find((r) => r.trigger.plan === plan().id && r.trigger.line === "2")!;
  assert.deepEqual([anew.draft, anew.closes, get(old.id).status, states()], ["# Report\n\nNew [a](https://a.com)", true, "stopped", ["done", anew.status === "waiting" ? "asks" : "done"]]);
  assert.ok(!o.company().plans.find((x) => x.id === later)!.endedAt, "feedback doesn't end what else is planned");
  assert.ok(teamBehind(o.company(), anew).some((h) => h.id === "nina"));
});

test("feedback on one part leaves the others as they are, private results stay with those who may read them, and without a coordinator the writer hears it", async (t) => {
  const pieces = (a: string, b: string) => `# Pack\n\n## 1. Message\n\n${a}\n\n## 2. List\n\n${b}`;
  const { o, plan, jobs } = office(t, ({ prompt }) => ({ lines: /Warmer/.test(prompt) ? [line("1", { title: "New pack", employee: "bia", job: "write-post" })] : [line("1", { employee: "bia", job: "write-post" })] }),
    ({ prompt }) => ({ needsYes: false, work: /The work so far/.test(prompt) ? pieces("Warm", "Changed by mistake") : pieces("Cold", "Kept") }));
  o.do({ type: "plan", goal: "Pack" }); await o.quiet(); o.do({ type: "planApprove", plan: plan().id }); await o.quiet();
  const [old] = toRead(o.company());
  o.do({ type: "feedback", run: old.id, piece: 1, text: "Warmer" }); await o.quiet();
  assert.deepEqual(plan().about!.piece, { n: 1, title: "Message" });
  o.do({ type: "planApprove", plan: plan().id }); await o.quiet();
  const [anew] = toRead(o.company());
  assert.notEqual(anew.id, old.id);
  assert.match(anew.result!, /Warm\n[\s\S]*Kept/);
  assert.doesNotMatch(anew.result!, /by mistake/);

  // The old report was read in a private tool. Someone with the web never gets its text, and can't write the new one.
  o.folder.write(`runs/${anew.id}.json`, { ...anew, uses: ["crm"], result: "# Secret numbers" });
  o.do({ type: "feedback", run: anew.id, text: "Warmer again" }); await o.quiet();
  assert.equal(plan().about!.title, "New pack", "the title says nothing that was read there");
  assert.throws(() => o.do({ type: "planApprove", plan: plan().id }), /only a manager, or somebody who reads one too/);
  o.folder.write(`plans/${plan().id}.json`, { ...plan(), lines: [line("1"), line("2", { title: "New pack", employee: "teo", job: "secret", after: ["1"] })] });
  o.folder.write("jobs/secret.json", { ...o.company().jobs[0], id: undefined, employee: "teo", uses: ["crm"] });
  const n = jobs.length;
  o.do({ type: "planApprove", plan: plan().id }); await o.quiet();
  assert.equal(jobs.length, n + 1);
  assert.doesNotMatch(jobs[n].prompt, /Secret numbers|Warmer again/);

  assert.equal(hearsAbout(o.company(), o.company().runs.find((r) => r.id === old.id)!), "ernesto");
  assert.equal(hearsAbout({ ...o.company(), structure: "alone", coordinator: undefined } as any, o.company().runs.find((r) => r.id === old.id)!), undefined);
});
