import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { isResult, partsOf, plain, tidy, aiFor, below, bosses, canTalk, handOver, headline, inbox, leaders, levels, moveUnder, planOf, reports, rootOf, spentToday, toRead, turns, type Run } from "../shared/model.ts";
import { logOf } from "../shared/log.ts";
import { AgentError, lastLookSchema, type Ask, type Brain } from "../server/agent.ts";
import { corrected, Office } from "../server/office.ts";

const answer = (over: object = {}) => ({ status: "done", question: "", work: "Work", decisions: [], handoffs: [], posts: [], ...over });
type Script = (ask: Ask, n: number) => object | Promise<object>;

/** A copy of Stoccer whose employees follow a script instead of using the AI. */
function office(t: TestContext, script: Script = () => ({}), costUsd = 0.1, onLook: Script = () => ({})) {
  const dir = mkdtempSync(join(tmpdir(), "oz-"));
  cpSync("test/companies/stoccer", dir, { recursive: true });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const asks: Ask[] = [];
  // The coordinator's last look is counted apart, so it doesn't get mixed up with the work.
  const looks: Ask[] = [];
  const brain: Brain = async (ask) => { if (ask.schema === lastLookSchema) { looks.push(ask); return { value: { missing: "", work: "", note: "", ...await onLook(ask, looks.length) }, costUsd: 0 }; } asks.push(ask); return { value: answer(await script(ask, asks.length)), costUsd }; };
  const o = new Office(dir, brain);
  const run = (id: unknown) => o.company().runs.find((r) => r.id === id)!;
  return { o, dir, asks, looks, run, brain };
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
  assert.equal(asks[0].web, undefined, "naming a job never searches the web");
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
    return /Everyone you asked has finished/.test(prompt) ? {} : /Plan the day/.test(prompt) ? plan() : {};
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

const plan = (job = "daily-matches") => ({ handoffs: [{ job, request: "Go" }] });

test("work moves through the coordinator and comes back", async (t) => {
  const { o, asks } = office(t, ({ prompt }) => /Everyone you asked has finished/.test(prompt) ? plan("write-post") : /Plan the day/.test(prompt) ? plan() : {});
  o.do({ type: "run", job: "plan-the-day" });
  await o.quiet();
  const runs = o.company().runs.toReversed();
  assert.deepEqual(runs.map((r) => [r.employee, r.status]), [["ernesto", "done"], ["nina", "done"], ["ernesto", "done"], ["bia", "done"], ["ernesto", "waiting"]], "Bia's text goes to Ernesto, and the person is asked about his final version");
  assert.match(asks[2].prompt, /Nina finished "Find today's matches" [\s\S]*\nWork/);
});

test("one request gives one result, with a yes only for the final version", async (t) => {
  const seen: number[] = [];
  const { o, asks, run } = office(t, ({ prompt }) => {
    seen.push(toRead(o.company()).length + inbox(o.company()).length);
    if (/Your job: Write a post/.test(prompt)) return { work: "# Post\n\nDraft\n\nSources:\n- https://www.ge.globo.com/%D8%A7", needsYes: true };
    if (/Everyone you asked has finished/.test(prompt)) return /Draft/.test(prompt) ? { work: "# Post\n\nBetter" } : plan("write-post");
    return /Plan the day/.test(prompt) ? plan() : { work: "Porto play at 17:45" };
  });
  const id = o.do({ type: "run", job: "plan-the-day" });
  await o.quiet();
  assert.ok(seen.every((n) => n === 0), "nothing reaches the person on the way");
  let c = o.company();
  const [item, ...rest] = inbox(c);
  assert.deepEqual([item.run!.employee, item.run!.draft, rest.length, toRead(c).length], ["ernesto", "# Post\n\nBetter", 0, 0]);
  assert.deepEqual(item.run!.sources, [{ title: "", url: "https://www.ge.globo.com/%D8%A7" }], "Bia's sources come along, apart from the text");
  assert.match(asks.at(-1)!.prompt, /The person reads only this[\s\S]*The results you already had:[\s\S]*Porto play at 17:45[\s\S]*Draft\nSources: +https/);
  o.do({ type: "respond", run: item.id, answer: "approve" });
  c = o.company();
  assert.deepEqual(c.runs.filter((r) => isResult(c, r)).map((r) => r.id), [item.id]);
  assert.equal(rootOf(c, run(item.id)).id, id);
  assert.equal(partsOf(c, run(item.id)).length, 5);
});

test("when nobody can finish, the person still hears about it once", async (t) => {
  const { o } = office(t, ({ prompt }) => { if (/Plan the day/.test(prompt)) return { ...plan(), work: "I asked Nina" }; throw new AgentError("Broken", 0.1); });
  o.do({ type: "run", job: "plan-the-day" });
  await o.quiet();
  assert.deepEqual(toRead(o.company()).map((r) => r.employee), ["ernesto"]);
  o.do({ type: "run", job: "write-post" });
  await o.quiet();
  assert.deepEqual(toRead(o.company()).map((r) => [r.employee, r.status]), [["bia", "failed"], ["ernesto", "done"]]);
});

test("a list of links at the end becomes sources, and a link that belongs to the text stays", () => {
  const url = "https://www.flashscore.com/a/%D8%A7%D9%84/";
  assert.deepEqual(tidy(`# Post\n\nHi\n\n**Links que confirmam:**\n- ${url}\n- Tabela: https://b.com/x.\n2. [Sofa](https://c.com)`), { text: "# Post\n\nHi", sources: [{ url, title: "" }, { url: "https://b.com/x", title: "Tabela" }, { url: "https://c.com", title: "Sofa" }] });
  for (const text of ["Play now: https://a.com", "Hi\n\nhttps://a.com", "# News\n\nIntro of a text.\n\n- [One](https://a.com), which grew\n- [Two](https://b.com)"]) assert.deepEqual(tidy(text), { text, sources: [] });
  assert.deepEqual(tidy("Hi", [{ title: "x", url: "javascript:alert(1)" }, { title: "A", url: "https://a.com" }, { title: "B", url: "https://a.com" }]).sources, [{ title: "A", url: "https://a.com" }]);
  assert.equal(plain({ text: "## Hi\n\n**Look** [here](https://a.com)", sources: [{ title: "", url }] }), `Hi\n\nLook here (https://a.com)\n\nSources\n- flashscore.com: ${url}`);
});

test("whoever asked several colleagues gets all the results once, and barely searches again", async (t) => {
  const wrap = /Everyone you asked has finished/;
  const { o, run, asks } = office(t, ({ prompt }) => /Your job: Plan the day/.test(prompt) && !wrap.test(prompt)
    ? { handoffs: ["daily-matches", "write-post", "daily-summary"].map((job) => ({ job, request: "Go" })) } : { needsYes: false });
  const id = o.do({ type: "run", job: "plan-the-day" });
  await o.quiet();
  const wraps = asks.filter((a) => wrap.test(a.prompt));
  assert.equal(wraps.length, 1);
  assert.deepEqual(wraps[0].web, { most: 1 });
  const colleagues = o.company().runs.filter((r) => r.trigger.run === id && r.trigger.reportBack);
  for (const r of colleagues) assert.match(wraps[0].prompt, new RegExp(`finished "${r.title}"`));
  assert.ok(colleagues.length >= 2);
  assert.ok(o.company().runs.every((r) => rootOf(o.company(), r).id === id && run(r.id).status === "done"));
});

test("a report only waits for a yes when it matters, or when the person always wants to be asked", async (t) => {
  let needsYes: boolean | undefined = false;
  const { o, run } = office(t, () => ({ needsYes, work: "Hi\n\n## Micron **(MU)**\n\nText" }));
  const go = async () => { const id = o.do({ type: "run", job: "write-post" }) as string; await o.quiet(); return run(id); };
  const report = await go();
  assert.deepEqual([report.status, report.unread, headline(report)], ["done", true, "Micron (MU)"]);
  assert.equal(inbox(o.company()).length, 0);
  o.do({ type: "read", run: report.id });
  assert.equal(run(report.id).unread, undefined);
  needsYes = undefined;
  assert.equal((await go()).status, "waiting", "when the agent doesn't say, the app asks");
  needsYes = false;
  o.do({ type: "saveJob", job: { ...o.company().jobs.find((j) => j.id === "write-post"), autonomy: "always" } });
  assert.equal((await go()).status, "waiting");
});

test("the coordinator can send work back once, and the colleague builds on what it had", async (t) => {
  const { o, asks } = office(t, ({ prompt }) => {
    if (/Your job: Plan the day/.test(prompt)) {
      const work = prompt.match(/work id: ([^)]+)/)?.[1];
      return work ? { work: "Summary", sendBack: [{ work, missing: "The kickoff times" }, { work: "nope", missing: "x" }] } : plan();
    }
    return { work: /this is missing/.test(prompt) ? "Version 2" : "Version 1" };
  });
  o.do({ type: "run", job: "plan-the-day" });
  await o.quiet();
  const runs = o.company().runs.toReversed();
  assert.deepEqual(runs.map((r) => [r.employee, r.status, !!r.unread]), [["ernesto", "done", false], ["nina", "done", false], ["ernesto", "done", false], ["nina", "done", false], ["ernesto", "done", true]]);
  assert.match(asks[3].prompt, /Version 1[\s\S]*don't start over/);
  assert.match(asks[3].prompt, /this is missing: The kickoff times/);
  assert.equal(asks[3].web?.most, 2);
  assert.match(asks[4].prompt, /Don't send it back a second time[\s\S]*Summary[\s\S]*Version 2/);
});

/** Stoccer with Marta between Ernesto and two of the others. */
function withManager(t: TestContext, script: Script) {
  const x = office(t, script);
  x.o.do({ type: "saveEmployee", employee: { name: "Marta", role: "Marketing manager", color: "pink", shape: "heart", instructions: "", leads: true }, team: ["nina", "bia"] });
  return x;
}
const asking = (prompt: string) => prompt.match(/^Your job: (.*)$/m)![1];

test("a manager stands between the coordinator and their own people", (t) => {
  const { o } = withManager(t, () => ({}));
  let c = o.company();
  assert.deepEqual(bosses(c), { bia: "marta", ernesto: "you", marta: "ernesto", nina: "marta", teo: "ernesto" });
  assert.deepEqual([levels(c), leaders(c), canTalk(c, "ernesto", "nina"), canTalk(c, "marta", "nina"), canTalk(c, "nina", "bia")], [3, ["ernesto", "marta"], false, true, false]);
  assert.deepEqual(["marta", "nina", "teo"].map((e) => aiFor(c, e)), ["claude", "deepseek", "deepseek"]);
  assert.equal(c.jobs.filter((j) => j.employee === "marta")[0].title, "Lead the team", "colleagues can give work to the new manager");
  // Changing only a detail keeps the team.
  o.do({ type: "saveEmployee", employee: { ...c.employees.find((e) => e.id === "marta")!, role: "Head of marketing" } });
  assert.deepEqual(reports(o.company(), "marta"), ["bia", "nina"]);
  // Nina leads too, below Marta. A circle doesn't break the chart.
  o.do({ type: "saveEmployee", employee: { ...c.employees.find((e) => e.id === "nina")!, leads: true }, team: ["teo"] });
  c = o.company();
  assert.deepEqual([levels(c), below(c, "marta")], [4, ["bia", "nina", "teo"]]);
  c.employees.find((e) => e.id === "marta")!.manager = "nina";
  assert.deepEqual([bosses(c).marta, bosses(c).nina], ["ernesto", "ernesto"]);
  o.do({ type: "removeEmployee", id: "nina" });
  assert.equal(bosses(o.company()).teo, "marta", "their people move up");
  o.do({ type: "saveEmployee", employee: { ...o.company().employees.find((e) => e.id === "marta")!, leads: false } });
  assert.deepEqual([levels(o.company()), bosses(o.company()).bia], [2, "ernesto"]);
});

test("work goes down through a manager and comes back up one level at a time", async (t) => {
  const { o, asks } = withManager(t, ({ prompt }) => {
    const back = /Everyone you asked has finished/.test(prompt);
    if (asking(prompt) === "Plan the day") return back ? { work: "The day" } : { handoffs: [{ job: "lead-the-team", request: "Prepare the derby" }] };
    if (asking(prompt) === "Lead the team") return back ? { work: "Marketing result" } : { work: "Asked my team", handoffs: ["daily-matches", "write-post"].map((job) => ({ job, request: "Your part" })) };
    return { needsYes: false, work: `Part: ${asking(prompt)}` };
  });
  const id = o.do({ type: "run", job: "plan-the-day" });
  await o.quiet();
  const c = o.company();
  const order = c.runs.toReversed().map((r) => r.employee);
  assert.deepEqual([...order.slice(0, 2), ...order.slice(2, 4).sort(), ...order.slice(4)], ["ernesto", "marta", "bia", "nina", "marta", "ernesto"], "each leader checks once, after everyone below finished");
  assert.ok(c.runs.every((r) => r.status === "done" && rootOf(c, r).id === id));
  assert.match(asks[0].system, /lead-the-team: "Lead the team", done by Marta, who leads Bia and Nina/);
  assert.doesNotMatch(asks[0].system, /daily-matches/);
  assert.match(asks[1].system, /You report to Ernesto\. You lead Bia and Nina/);
  assert.doesNotMatch(asks[1].system, /plan-the-day/, "work isn't given to the boss");
  const [marta, ernesto] = asks.slice(-2).map((a) => a.prompt);
  assert.match(marta, /Ernesto reads only what you write[\s\S]*Prepare the derby[\s\S]*Part: /);
  assert.match(ernesto, /Marta finished "Lead the team"[\s\S]*Marketing result/);
  assert.doesNotMatch(ernesto, /Asked my team|Part: /);
  assert.equal(logOf(c).filter((l) => l.text === "Gave the result to Ernesto").length, 1);
});

test("both the manager and the coordinator can send work back once, and it ends", async (t) => {
  const { o } = withManager(t, ({ prompt }) => {
    const work = prompt.match(/work id: ([^)]+)/)?.[1];
    if (/this is missing/.test(prompt) && asking(prompt) !== "Lead the team") return { needsYes: false, work: "Better part" };
    if (work) return { work: `${asking(prompt)}: ${/Better part/.test(prompt) ? "better" : "first"}`, sendBack: [{ work, missing: "More" }] };
    if (asking(prompt) === "Plan the day") return { handoffs: [{ job: "lead-the-team", request: "Go" }] };
    if (asking(prompt) === "Lead the team") return { handoffs: [{ job: "daily-matches", request: "Go" }] };
    return { needsYes: false, work: "Part" };
  });
  o.do({ type: "run", job: "plan-the-day" });
  await o.quiet();
  const c = o.company();
  assert.ok(c.runs.every((r) => r.status === "done"));
  assert.equal(c.runs[0].employee, "ernesto", "it ends where it started");
  assert.equal(c.runs.filter((r) => r.employee === "ernesto").length, 3);
  assert.ok(c.runs.length <= 12, `${c.runs.length} runs`);
  assert.match(c.runs[0].request, /Lead the team: /);
});

test("when a manager's whole team fails, the coordinator still hears back", async (t) => {
  const { o, asks } = withManager(t, ({ prompt }) => {
    if (/Everyone you asked/.test(prompt)) return {};
    if (asking(prompt) === "Plan the day") return { handoffs: [{ job: "lead-the-team", request: "Go" }] };
    if (asking(prompt) === "Lead the team") return { work: "My plan", handoffs: [{ job: "daily-matches", request: "Go" }] };
    throw new AgentError("Broken", 0.1);
  });
  o.do({ type: "run", job: "plan-the-day" });
  await o.quiet();
  assert.deepEqual(o.company().runs.toReversed().map((r) => [r.employee, r.status]), [["ernesto", "done"], ["marta", "done"], ["nina", "failed"], ["ernesto", "done"]]);
  assert.match(asks.at(-1)!.prompt, /My plan/);
});

test("managers have no jobs, so theirs go to someone else", async (t) => {
  const { o, asks } = office(t, () => ({ needsYes: false }));
  const owner = (job: string) => o.company().jobs.find((j) => j.id === job)?.employee;
  // Téo is put under Nina. She becomes a manager, and he takes her jobs.
  const c = o.company();
  assert.deepEqual(handOver(c, moveUnder(c, "teo", "nina")).map((x) => [x.id, x.jobs.map((j) => j.id)]), [["nina", ["daily-matches"]]]);
  o.do({ type: "run", job: "daily-matches" });
  await o.quiet();
  o.do({ type: "move", id: "teo", boss: "nina", takes: { nina: "teo" } });
  assert.deepEqual([leaders(o.company()), bosses(o.company()).teo, owner("daily-matches"), planOf(o.company(), "nina")!.title], [["ernesto", "nina"], "nina", "teo", "Lead the team"]);
  assert.equal(o.company().runs[0].employee, "nina", "old work stays with who did it");
  assert.throws(() => o.do({ type: "saveJob", job: { title: "X", instructions: "Do X", employee: "nina", autonomy: "auto", maxCostUsd: 0.5 } }), /managers don't have jobs/);
  // Places that make no sense are refused.
  for (const [id, boss] of [["ernesto", "nina"], ["nina", "teo"], ["teo", "teo"], ["teo", "nina"], ["teo", "you"], ["teo", "nobody"]]) assert.throws(() => o.do({ type: "move", id, boss }));
  // The person asks a manager for something in their own words, and that is the work.
  o.do({ type: "run", job: planOf(o.company(), "nina")!.id, request: "Prepare the derby week" });
  await o.quiet();
  assert.equal(o.company().runs[0].title, "Prepare the derby week");
  o.do({ type: "run", job: "plan-the-day", request: "Prepare the derby week" });
  await o.quiet();
  assert.doesNotMatch(asks.at(-1)!.prompt, /matches aren't known/, "the usual planning doesn't get in the way");
  // Téo goes back to Ernesto, and Nina stops being a manager.
  o.do({ type: "move", id: "teo", boss: "ernesto" });
  o.do({ type: "saveEmployee", employee: { ...o.company().employees.find((e) => e.id === "nina")!, leads: false } });
  assert.deepEqual([leaders(o.company()), planOf(o.company(), "nina"), owner("daily-matches")], [["ernesto"], undefined, "teo"]);
  // A new coordinator gives away their jobs too. With nobody chosen, nothing gets lost.
  o.do({ type: "saveCompany", changes: { coordinator: "bia" }, takes: { bia: "nina" } });
  assert.deepEqual([owner("write-post"), owner("plan-the-day"), planOf(o.company(), "bia")!.title], ["nina", "ernesto", "Lead the team"]);
  o.do({ type: "move", id: "teo", boss: "nina" });
  assert.equal(owner("write-post"), "nina");
});

test("the employee decides how deep to go, and it is kept with the work", async (t) => {
  const { o, run, asks } = office(t, ({ onDepth }) => { onDepth?.("quick"); return {}; });
  const id = o.do({ type: "run", job: "daily-matches" });
  await o.quiet();
  assert.equal(run(id).went, "quick");
  assert.equal(asks[0].web?.most, Infinity);
  assert.match(asks[0].prompt, /"focused" gives up to 4 searches and 4 pages/);
});

test("the org chart is enforced, and endless chains stop", async (t) => {
  const { o } = office(t, ({ prompt }) => (/Your job: Find/.test(prompt) ? plan("write-post") : {}));
  o.do({ type: "run", job: "daily-matches" });
  await o.quiet();
  let c = o.company();
  assert.equal(c.runs.length, 1, "Nina may only talk to the coordinator");
  assert.match(c.runs[0].activity.at(-1)!.text, /org chart/);
  o.do({ type: "saveCompany", changes: { structure: "open" } });
  o.do({ type: "run", job: "daily-matches" });
  await o.quiet();
  assert.equal(o.company().runs.length, 6);

  const loop = office(t, ({ prompt }) => (/Plan the day/.test(prompt) ? plan() : {}), 0);
  loop.o.do({ type: "run", job: "plan-the-day" });
  await loop.o.quiet();
  c = loop.o.company();
  assert.equal(c.runs.length, 5);
  assert.match(c.runs[0].activity.at(-1)!.text, /too long/);
});

test("a forum message carries its rule, and making it a rule doesn't use the AI", async (t) => {
  const { o, asks } = office(t, () => ({ posts: [{ text: "One page was from last year", rule: "Check the date of each page", everyone: true }] }));
  o.do({ type: "run", job: "daily-matches" });
  await o.quiet();
  let c = o.company();
  const post = c.posts[0];
  assert.deepEqual([asks.length, c.runs.length, c.rules.length, inbox(c).filter((x) => x.rule).length], [1, 1, 5, 0]);
  assert.deepEqual([post.text, post.rule], ["One page was from last year", { text: "Check the date of each page", everyone: true }]);
  o.do({ type: "makeRule", post: post.id });
  o.do({ type: "makeRule", post: post.id });
  c = o.company();
  assert.deepEqual([asks.length, c.rules.length], [1, 6], "no AI, and only once");
  const rule = c.rules.at(-1)!;
  assert.deepEqual([rule.number, rule.text, rule.status, rule.by, rule.post, rule.appliesTo], [6, "Check the date of each page", "active", "nina", post.id, "everyone"]);

  const mine = o.do({ type: "post", text: "Never use an exclamation mark" }) as string;
  o.do({ type: "makeRule", post: mine });
  assert.equal(o.company().rules.at(-1)!.text, "Never use an exclamation mark", "a person's message is used word for word");
  await new Promise((r) => setTimeout(r, 2)); // Messages are ordered by the millisecond.
  const twin = o.do({ type: "post", text: "Check the date of each page!" });
  assert.throws(() => o.do({ type: "makeRule", post: twin }), /Rule 6 already says this/);

  o.do({ type: "saveRule", number: 6, text: rule.text, appliesTo: "everyone", status: "retired" });
  o.do({ type: "makeRule", post: post.id });
  assert.deepEqual([o.company().rules.length, o.company().rules[5].status], [7, "active"], "a deleted rule comes back with its number");
  o.do({ type: "run", job: "daily-matches" });
  await o.quiet();
  assert.match(asks[1].system, /Rule 6: Check the date of each page/);
  assert.match(asks[1].prompt, /Nina: One page was from last year\n- The person: Never use an exclamation mark/);
});

test("without asking, a message's rule is used right away, only for who wrote it if it says so", async (t) => {
  const { o } = office(t, () => ({ posts: [{ text: "I mixed up two clubs", rule: "Write the country next to the club", everyone: false }] }));
  o.do({ type: "saveCompany", changes: { approveRules: false } });
  o.do({ type: "run", job: "daily-matches" });
  await o.quiet();
  const rule = o.company().rules.at(-1)!;
  assert.deepEqual([rule.number, rule.status, rule.appliesTo], [6, "active", ["nina"]]);
});

test("old forum posts and their answers become messages", (t) => {
  const { o } = office(t);
  o.folder.write("forum/a.json", { id: "a", by: "nina", at: "2026-12-01T10:00:00.000Z", title: "Old pages", text: "Careful", replies: [{ by: "you", at: "2026-12-01T11:00:00.000Z", text: "Good point" }] });
  assert.deepEqual(o.company().posts.map((p) => [p.id, p.by, p.text]), [["a-1", "you", "Good point"], ["a", "nina", "Old pages: Careful"]]);
  o.do({ type: "makeRule", post: "a-1" });
  assert.equal(o.company().rules.at(-1)!.text, "Good point");
});

test("every employee gets the text about the company, as it is now", async (t) => {
  const { o, asks } = office(t);
  o.do({ type: "saveCompany", changes: { about: "We sell lamps made by hand." } });
  for (const job of ["daily-matches", "write-post"]) o.do({ type: "run", job, request: "Go" });
  await o.quiet();
  assert.equal(o.company().name, "Stoccer (example)", "the rest stays");
  assert.deepEqual(asks.map((a) => a.system.includes("About the company:\nWe sell lamps made by hand.")), [true, true]);
});

test("a company from the version before still opens, and forum answers in line are dropped", (t) => {
  const { o, dir, brain } = office(t);
  const id = o.do({ type: "run", job: "daily-matches" }) as string;
  o.folder.write("company.json", { ...JSON.parse(readFileSync(join(dir, "company.json"), "utf8")), model: "claude-sonnet-5-6", forumReplies: 2 });
  o.folder.write("runs/old.json", { ...o.company().runs.find((r) => r.id === id)!, id: "old", kind: "discuss", status: "next" });
  const again = new Office(dir, brain).company();
  assert.equal(again.name, "Stoccer (example)");
  assert.equal(again.runs.find((r) => r.id === "old")!.status, "stopped");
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

test("work a colleague waits for goes on with what is left of the day, and keeps money for the text at the end", async (t) => {
  const { o, asks, run } = office(t, (_, n) => (n === 1 ? plan() : {}));
  const job = o.company().jobs.find((j) => j.id === "daily-matches")!;
  o.do({ type: "saveJob", job: { ...job, maxCostUsd: 1.5 } });
  o.do({ type: "saveCompany", changes: { dailyLimitUsd: 1.2 } });
  const id = o.do({ type: "run", job: o.company().jobs.find((j) => j.title === "Plan the day")!.id });
  await o.quiet();
  const helper = o.company().runs.find((r) => r.job === "daily-matches")!;
  assert.equal(run(id).status, "done");
  assert.deepEqual([helper.status, helper.maxCostUsd], ["done", 0.7], "1.20, less the 0.10 spent and 0.40 for the end");
  assert.ok(helper.activity.some((a) => /at most US\$0\.70/.test(a.text)));
  assert.equal(asks.length, 3);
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

test("a change to the team never stops anyone's work without a yes, and then stops only what it touches", async (t) => {
  const hang = ({ signal }: Ask) => new Promise<object>((_, no) => signal!.addEventListener("abort", () => no(new Error("Stopped"))));
  let free = () => {};
  const bia = new Promise<void>((yes) => { free = yes; });
  const { o, run, asks } = office(t, async (ask) => {
    if (/Your name is Bia/.test(ask.system)) { await bia; return { work: "Post" }; }
    if (/Your name is Ernesto/.test(ask.system)) return /Everyone you asked has finished/.test(ask.prompt) ? { work: "All of it" } : { work: "Split", handoffs: [{ job: "daily-matches", request: "Find" }, { job: "write-post", request: "Write" }] };
    return hang(ask);
  });
  const until = async (ok: () => boolean) => { for (let i = 0; i < 400 && !ok(); i++) await new Promise((r) => setTimeout(r, 5)); assert.ok(ok()); };
  const top = o.do({ type: "run", job: "plan-the-day" });
  const teo = o.do({ type: "run", job: "answer-player", request: "Hi" });
  const of = (e: string) => o.company().runs.find((r) => r.employee === e)!;
  await until(() => of("nina")?.status === "working" && of("bia")?.status === "working");
  // Other words for how somebody works count from their next job on, and stop nothing.
  o.do({ type: "saveEmployee", employee: { ...o.company().employees.find((e) => e.id === "nina")!, role: "Scout" } });
  assert.equal(of("nina").status, "working");
  const refused = (go: () => unknown) => { try { go(); } catch (e) { return (e as { stops?: string[] }).stops?.sort(); } assert.fail("it didn't ask"); };
  assert.deepEqual(refused(() => o.do({ type: "saveCompany", changes: { structure: "direct" } })), [of("nina").id, of("bia").id, teo].sort());
  assert.equal(o.company().structure, "coordinator", "nothing changes before the yes");
  const stops = refused(() => o.do({ type: "removeEmployee", id: "nina" }));
  assert.deepEqual(stops, [of("nina").id]);
  assert.deepEqual(refused(() => o.do({ type: "removeEmployee", id: "nina", stop: ["something else"] })), stops, "a yes counts only for the work the person saw");
  o.do({ type: "removeEmployee", id: "nina", stop: stops });
  assert.deepEqual([of("nina").status, of("bia").status, run(teo).status, o.company().employees.some((e) => e.id === "nina")], ["stopped", "working", "working", false]);
  // The coordinator still puts together what the others bring.
  free();
  await until(() => o.company().runs.some((r) => r.trigger.wrapUp && r.draft === "All of it" && r.status !== "working"));
  assert.match(asks.at(-1)!.prompt, /Post/);
  assert.equal(o.company().runs.find((r) => r.trigger.wrapUp)!.trigger.run, top);
  o.do({ type: "stop", run: teo });
  await o.quiet();
});

test("when a manager leaves, nobody goes on working for them", async (t) => {
  const { o } = office(t, async (ask) => (/Your name is Bia/.test(ask.system) ? { work: "Split", handoffs: [{ job: "daily-matches", request: "Find" }] } : new Promise<object>((_, no) => ask.signal!.addEventListener("abort", () => no(new Error("Stopped"))))));
  o.do({ type: "move", id: "nina", boss: "bia", takes: { bia: "teo" } });
  o.do({ type: "run", job: planOf(o.company(), "bia")!.id, request: "Something" });
  const nina = () => o.company().runs.find((r) => r.employee === "nina");
  for (let i = 0; i < 400 && nina()?.status !== "working"; i++) await new Promise((r) => setTimeout(r, 5));
  assert.throws(() => o.do({ type: "removeEmployee", id: "bia" }), /is working/);
  o.do({ type: "removeEmployee", id: "bia", stop: [nina()!.id] });
  await o.quiet();
  assert.equal(nina()!.status, "stopped");
  assert.equal(bosses(o.company()).nina, "ernesto");
  assert.ok(!o.company().runs.some((r) => ["next", "working"].includes(r.status)));
});

test("a job that reads the database gets only what is open, and never the web", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "oz-"));
  cpSync("test/companies/stoccer", dir, { recursive: true });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let closed = 0, asked: Ask | undefined;
  const o = new Office(dir, async (ask) => {
    if (ask.schema === lastLookSchema) return { value: { missing: "", work: "", note: "" }, costUsd: 0 };
    asked = ask;
    ask.onActivity?.("data", "People each day", "users []");
    return { value: answer({ work: ask.data ? await ask.data.ask("users", []) : "Work" }), costUsd: 0.1 };
  }, async () => ({ ask: async (name) => `Rows of ${name}`, close: async () => { closed++; } }));
  const job = o.do({ type: "saveJob", job: { title: "Engagement", employee: "nina", instructions: "How many came back?", autonomy: "auto", data: true } });
  assert.throws(() => o.do({ type: "run", job }), /needs your database/);
  const f = (path: string, open: boolean) => ({ path, type: "string", open });
  o.folder.write("database.json", { name: "game", collections: [{ name: "users", count: 5, open: true, fields: [f("createdAt", true), f("email", false)] }, { name: "chats", count: 5, open: false, fields: [f("text", true)] }] });
  assert.deepEqual([o.company().ai, o.company().leadAi], ["deepseek", "claude"], "what a company starts with");
  const before = process.env.DEEPSEEK_API_KEY;
  t.after(() => { if (before === undefined) delete process.env.DEEPSEEK_API_KEY; else process.env.DEEPSEEK_API_KEY = before; });
  process.env.DEEPSEEK_API_KEY = "sk-made-up";
  o.do({ type: "run", job });
  await o.quiet();
  const run = o.company().runs[0];
  assert.deepEqual([asked!.ai, run.ai], ["claude", "claude"], "database work stays on Claude");
  assert.deepEqual([run.status, run.result, run.data, run.activity[0].detail, closed], ["done", "Rows of users", true, "users []", 1]);
  assert.equal(asked!.web, undefined);
  assert.match(asked!.prompt, /- users \(about 5 documents\): createdAt string\n/);
  assert.doesNotMatch(asked!.prompt, /email|chats/);
  o.do({ type: "run", job: "daily-matches" });
  await o.quiet();
  assert.equal(asked!.ai, "deepseek");
  assert.match(asked!.prompt, /as many pages as the job really needs/);
  assert.doesNotMatch(asked!.prompt, /up to \d+ searches/);
  const plan = async () => { const id = o.do({ type: "run", job: "plan-the-day" }); await o.quiet(); return o.company().runs.find((r) => r.id === id)!.ai; };
  assert.equal(await plan(), "claude", "the coordinator has its own choice");
  assert.match(asked!.prompt, /up to 2 searches/, "each search on Claude has a price");
  o.do({ type: "saveCompany", changes: { leadAi: "opus" } });
  assert.equal(await plan(), "opus");
  o.do({ type: "saveCompany", changes: { structure: "direct" } });
  assert.equal(await plan(), "deepseek", "nobody leads a team without a coordinator");
  delete process.env.DEEPSEEK_API_KEY;
  assert.equal(await plan(), "claude", "without a key, the team still works");
});

test("work the person asks for directly comes back through the coordinator, who can send it back once", async (t) => {
  let during: number[] = [];
  const { o, run, asks, looks } = office(t, (_, n) => ({ work: `Version ${n}` }), 0.1, () => { during.push(inbox(o.company()).length + toRead(o.company()).length); return { missing: "Compare it with last week", work: "ignored", note: "" }; });
  const id = o.do({ type: "run", job: "daily-matches" });
  await o.quiet();
  assert.deepEqual([asks.length, looks.length, looks[0].ai], [2, 1, "claude"]);
  assert.match(looks[0].system, /You are Ernesto/);
  assert.match(looks[0].prompt, /Version 1/);
  assert.match(asks[1].prompt, /Version 1[\s\S]*Compare it with last week/);
  assert.deepEqual(during, [0], "nothing is in the inbox before the check");
  assert.deepEqual([run(id).status, run(id).result, run(id).review!.asked, run(id).review!.answered, run(id).checking], ["done", "Version 2", "Compare it with last week", true, undefined]);
  assert.equal(toRead(o.company()).length, 1);
});

test("the coordinator can improve the text, and a failed check never loses the work", async (t) => {
  let mode = "edit";
  const { o, run, asks } = office(t, () => ({ work: "First" }), 0.1, () => { if (mode === "fail") throw new Error("no answer"); return { work: "Better", note: "Start with the table" }; });
  const a = o.do({ type: "run", job: "daily-matches" });
  await o.quiet();
  assert.deepEqual([run(a).result, run(a).review!.edited, run(a).review!.note, asks.length], ["Better", true, "Start with the table", 1]);
  mode = "fail";
  const b = o.do({ type: "run", job: "daily-matches" });
  await o.quiet();
  assert.deepEqual([run(b).status, run(b).result, run(b).checking], ["done", "First", undefined]);
});

test("no last look for routines, for the coordinator, or without a coordinator", async (t) => {
  const { o, looks } = office(t);
  o.do({ type: "run", job: "plan-the-day" });
  await o.quiet();
  assert.equal(looks.length, 0);
  const later = new Date(Math.floor(Date.now() / 60_000) * 60_000 + 3 * 3_600_000); // Never close to now, whenever the test runs.
  o.do({ type: "saveRoutine", job: "daily-matches", days: [0, 1, 2, 3, 4, 5, 6], time: later.toISOString().slice(11, 16) });
  o.tick(new Date(+later + 3 * 3_600_000 + 60_000)); // São Paulo is three hours behind.
  await o.quiet();
  assert.deepEqual([o.company().runs.filter((r) => r.job === "daily-matches").length, looks.length], [1, 0]);
  o.do({ type: "saveCompany", changes: { structure: "direct" } });
  o.do({ type: "run", job: "daily-matches" });
  await o.quiet();
  assert.equal(looks.length, 0);
});

test("routines: skip single times, delete without losing the job, bring back for 20 days", async (t) => {
  const { o } = office(t);
  const at = (day: number, time: string) => new Date(`2030-01-0${day}T${time}:00Z`);
  const every = [0, 1, 2, 3, 4, 5, 6], runs = () => o.company().runs.filter((r) => r.job === "daily-matches").length;
  for (const j of o.company().jobs) if (j.schedule?.on) o.do({ type: "removeRoutine", job: j.id });
  o.do({ type: "saveRoutine", job: "daily-matches", days: every, time: "09:00" }); // 12:00 UTC.
  o.do({ type: "skipRoutine", job: "daily-matches", slot: "2030-01-01 09:00", on: true });
  o.do({ type: "skipRoutine", job: "daily-matches", slot: "2030-01-03 09:00", on: true });
  assert.throws(() => o.do({ type: "skipRoutine", job: "daily-matches", slot: "2030-01-03 10:00", on: true }), /isn't part/);
  assert.deepEqual(turns(o.company(), at(1, "11:00"), 4).map((x) => [x.slot, x.state, x.at.toISOString().slice(11, 16)]), [["2030-01-01 09:00", "skipped", "12:00"], ["2030-01-02 09:00", "next", "12:00"], ["2030-01-03 09:00", "skipped", "12:00"], ["2030-01-04 09:00", "next", "12:00"]]);
  const count: number[] = [];
  for (const [day, time] of [[1, "12:01"], [2, "12:01"], [3, "12:01"], [4, "12:15"]] as const) { o.tick(at(day, time)); await o.quiet(); count.push(runs()); }
  assert.deepEqual(count, [0, 1, 1, 1], "skipped, started, skipped, too late");
  assert.equal(turns(o.company(), at(4, "12:15"), 1)[0].state, "missed");
  o.do({ type: "skipRoutine", job: "daily-matches", slot: "2030-01-03 09:00", on: false });
  assert.deepEqual(o.company().jobs.find((j) => j.id === "daily-matches")!.schedule!.skip, ["2030-01-01 09:00"]);

  o.do({ type: "removeRoutine", job: "daily-matches" });
  const job = () => o.company().jobs.find((j) => j.id === "daily-matches");
  assert.ok(job() && !job()!.schedule);
  const old = o.company().oldRoutines.find((x) => x.job === "daily-matches")!;
  assert.deepEqual([old.time, old.days], ["09:00", every]);
  o.do({ type: "restoreRoutine", job: old.job, at: old.at });
  assert.deepEqual([job()!.schedule!.time, job()!.schedule!.skip, o.company().oldRoutines.some((x) => x.job === old.job)], ["09:00", undefined, false]);
  o.folder.write("routines.json", [{ ...old, at: new Date(Date.now() - 21 * 86_400_000).toISOString() }]);
  o.do({ type: "removeRoutine", job: "daily-matches" });
  assert.equal(o.company().oldRoutines.length, 1, "after 20 days it's really gone");
});

test("stop everything: the AI ends at once, nothing else starts, and only the cost so far counts", async (t) => {
  const signals: AbortSignal[] = [];
  const { o, run, asks } = office(t, (ask, n) => {
    if (n === 1) return { handoffs: [{ job: "daily-matches", request: "A" }, { job: "write-article", request: "B" }, { job: "daily-matches", request: "C" }] };
    ask.onActivity?.("search", "football"); ask.onCost?.(0.03); signals.push(ask.signal!);
    return new Promise((_, no) => ask.signal!.addEventListener("abort", () => no(new Error("ended"))));
  });
  o.do({ type: "run", job: "plan-the-day" });
  for (let n = 0; n < 50 && signals.length < 2; n++) await new Promise((ok) => setTimeout(ok, 5));
  assert.deepEqual(o.company().runs.map((r) => r.status).sort(), ["done", "next", "working", "working"]);
  const was = spentToday(o.company(), new Date(), false);
  o.do({ type: "stop", run: "all" });
  assert.ok(signals.length === 2 && signals.every((s) => s.aborted));
  await o.quiet();
  o.tick();
  await o.quiet();
  assert.deepEqual(o.company().runs.map((r) => r.status).sort(), ["done", "stopped", "stopped", "stopped"], "the coordinator doesn't start again");
  assert.equal(asks.length, 3);
  assert.ok(Math.abs(spentToday(o.company(), new Date(), false) - was - 0.06) < 1e-9);
  const searched = o.company().runs.filter((r) => r.activity.some((a) => a.text === "football"));
  assert.equal(searched.length, 2, "what was found stays");
  assert.deepEqual([inbox(o.company()).length, run(searched[0].id).checking], [0, undefined]);
});

test("stopping during the coordinator's last look keeps the first version and starts nothing", async (t) => {
  let started = () => {};
  const ready = new Promise<void>((ok) => (started = ok));
  const { o, run, asks } = office(t, () => ({ work: "First" }), 0.1, () => { started(); return new Promise(() => {}); });
  const id = o.do({ type: "run", job: "daily-matches" });
  await ready;
  assert.equal(run(id).checking, "ernesto");
  o.do({ type: "stop", run: id });
  assert.deepEqual([run(id).status, run(id).draft, run(id).checking, asks.length], ["stopped", "First", undefined, 1]);
});

test("the internet can be switched off for one employee, and everyone else keeps it", async (t) => {
  const { o, asks, run } = office(t);
  const nina = () => o.company().employees.find((e) => e.id === "nina")!;
  assert.equal(nina().offline, undefined, "on by default");
  o.do({ type: "saveEmployee", employee: { ...nina(), offline: true } });
  assert.equal(nina().offline, true, "kept in the employee's file");
  const first = o.do({ type: "run", job: "daily-matches" }) as string;
  await o.quiet();
  assert.deepEqual([asks[0].web, asks[0].offline, run(first).offline], [undefined, true, true]);
  assert.match(asks[0].prompt, /You can't use the internet[\s\S]*Never invent a fact/);
  assert.doesNotMatch(asks[0].prompt, /"plan" tool|searches and/);
  o.do({ type: "run", job: "write-post" });
  await o.quiet();
  assert.ok(asks[1].web && !asks[1].offline);
  o.do({ type: "run", job: "plan-the-day" });
  await o.quiet();
  assert.match(asks.at(-1)!.system, /daily-matches: .*done by Nina, who can't use the internet/);
  // Switching it on again counts from the next piece of work.
  o.do({ type: "saveEmployee", employee: { ...nina(), offline: undefined } });
  o.do({ type: "run", job: "daily-matches" });
  await o.quiet();
  assert.ok(asks.at(-1)!.web);
  assert.equal(o.company().runs[0].offline, undefined);
  assert.equal(run(first).offline, true, "old work still says how it was done");
});

test("private work never gets the internet, whatever the employee's switch says", async (t) => {
  for (const offline of [undefined, true]) {
    const { o, dir, asks } = office(t);
    const c = o.company();
    o.do({ type: "saveEmployee", employee: { ...c.employees.find((e) => e.id === "nina")!, offline } });
    writeFileSync(join(dir, "database.json"), JSON.stringify({ name: "x", collections: [] }));
    const path = join(dir, "jobs/daily-matches.json");
    writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path, "utf8")), data: true }));
    o.do({ type: "run", job: "daily-matches" });
    await o.quiet();
    assert.deepEqual([asks[0].web, asks[0].offline, !!asks[0].data], [undefined, undefined, true]);
    assert.match(asks[0].prompt, /"plan" tool/);
  }
});

test("whoever does something every week reads what they delivered the last time", async (t) => {
  const { o, asks } = office(t, (_, n) => ({ work: `Table number ${n}` }));
  o.folder.write("jobs/weekly.json", { title: "Follow three clubs", employee: "nina", instructions: "Follow them", autonomy: "auto", maxCostUsd: 0.5, schedule: { on: false, days: [1], time: "09:00" } });
  o.do({ type: "run", job: "weekly" }); await o.quiet();
  o.do({ type: "run", job: "weekly" }); await o.quiet();
  assert.doesNotMatch(asks[0].prompt, /delivered the last time/);
  assert.match(asks[1].prompt, /What you delivered the last time, on [\d-]+:\nTable number 1/);
});

test("texts of a job can go to the blog by themselves, only as finished work and never with private data", async (t) => {
  const { dir, brain } = office(t, () => ({ work: "# Title\n\n*About*\n\nText" })), sent: string[] = [];
  let works = true;
  const o = new Office(dir, brain, undefined, undefined, async (run) => { if (!works) throw new Error("The blog didn't answer."); sent.push(run.id); });
  o.folder.write("connections.json", [{ id: "wordpress", name: "WordPress blog", kind: "blog", tools: [] }]);
  const job = o.company().jobs.find((j) => j.id === "write-post")!, status = (id: unknown) => o.company().runs.find((r) => r.id === id)!;
  const id = o.do({ type: "run", job: job.id });
  await o.quiet(); o.do({ type: "respond", run: id, answer: "approve" }); await o.quiet();
  assert.deepEqual(sent, [], "off unless the person switched it on");
  o.do({ type: "saveJob", job: { ...job, toBlog: true } });
  const two = o.do({ type: "run", job: job.id });
  await o.quiet();
  assert.deepEqual(sent, [], "it waits for the yes this job asks for");
  o.do({ type: "respond", run: two, answer: "approve" }); await o.quiet();
  assert.deepEqual(sent, [two]);
  works = false;
  const three = o.do({ type: "run", job: job.id });
  await o.quiet(); o.do({ type: "respond", run: three, answer: "approve" }); await o.quiet();
  assert.match(status(three).activity.at(-1)!.text, /didn't answer/);
  assert.equal(status(three).status, "done", "the work itself is still there");
  o.do({ type: "saveJob", job: { ...job, toBlog: true, data: true } });
  assert.equal(o.company().jobs.find((j) => j.id === job.id)!.toBlog, undefined);
});
test("a designer gets the company's photos, and the coordinator looks at the picture and sends it back once", async (t) => {
  const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const lines: string[] = [];
  const { o, run, asks, looks } = office(t, async (ask, n) => {
    const kit = ask.kits!.list.find((k) => k.own)!;
    const before = n > 1 ? { picture: lines[0].match(/visual:(\w+)/)![1], change: [{ from: "One", to: "Two" }] } : { name: "Ad", width: 200, height: 200, html: "<p>One</p>" };
    const said = await kit.call("draw", before) as { text: string };
    lines.push(said.text.match(/!\[.*\)/)![0]);
    return { work: n > 1 ? `New\n\n${lines[1]}` : "I forgot the line" };
  }, 0.1, (ask) => { assert.deepEqual(ask.kits?.list.map((k) => k.tools.map((x) => x.name)), [["see"]]); return { missing: "The letters touch" }; });
  const id = o.do({ type: "picture", name: "Logo", data: PNG, width: 1, height: 1 }) as string;
  assert.throws(() => o.do({ type: "picture", name: "x", data: "bm8=", width: 1, height: 1 }), /isn't a picture/);
  const bia = o.company().employees.find((e) => e.id === "bia")!;
  o.folder.write("employees/bia.md", `---\nname: Bia\nrole: ${bia.role}\nvisuals: on\n---\nDraws`);
  const job = o.company().jobs.find((j) => j.employee === "bia")!.id, r = o.do({ type: "run", job });
  await o.quiet();
  assert.match(asks[0].prompt, new RegExp(`photo:${id}, “Logo”, 1 × 1`));
  assert.match(looks[0].prompt, /strict art director/);
  assert.match(asks[1].prompt, /Picture \w{8}, “Ad”, 200 × 200:\n<p>One<\/p>/);
  assert.deepEqual(run(r).visuals?.map((v) => v.html), ["<p>One</p>", "<p>Two</p>"], "a forgotten line doesn't lose the picture, and the first version stays");
  assert.equal(run(r).draft, `New\n\n${lines[1]}`);
  o.do({ type: "pictureName", id, name: "Our logo" });
  assert.equal(o.company().pictures[0].name, "Our logo");
  o.do({ type: "pictureOut", id });
  assert.deepEqual([o.company().pictures.length, !!o.folder.photo(id)], [0, true], "a finished ad may still use it");
});
test("pictures made for a colleague are judged too, because nobody further on can change them", async (t) => {
  const { o, looks } = office(t, async (ask, n) => {
    if (n === 1) return { handoffs: [{ job: "write-post", request: "Make an ad" }] };
    const kit = ask.kits?.list.find((k) => k.tools.some((x) => x.name === "draw"));
    if (!kit) return { work: "Together" };
    const said = await kit.call("draw", { name: "Ad", width: 200, height: 200, html: "<p>One</p>" }) as { text: string };
    return { work: said.text.match(/!\[.*\)/)![0] };
  }, 0.1, async (ask) => { const kit = ask.kits?.list[0]; if (kit) await kit.call("see", { picture: ask.prompt.match(/visual:[0-9a-f]{8}\)(?!”)/g)!.at(-1)! }).catch(() => {}); return {}; });
  o.folder.write("employees/bia.md", "---\nname: Bia\nrole: Design\nvisuals: on\n---\nDraws");
  o.do({ type: "run", job: "plan-the-day" });
  await o.quiet();
  const made = o.company().runs.find((r) => r.employee === "bia")!;
  assert.ok(made.review, "the coordinator looked at Bia's picture");
  assert.match(looks[0].prompt, /made this as part of the team's work/);
});

test("single corrections go into a text only where their words stand exactly once", () => {
  assert.equal(corrected("Call 1. Pay $5 on Monday, and $5 later.", [{ old: "Call 1", new: "Call $&2" }, { old: "$5", new: "$9" }, { old: "Tuesday", new: "Friday" }, { old: " on Monday", new: "" }]), "Call $&2. Pay $5, and $5 later.");
  assert.equal(corrected("Same", undefined), "Same");
});
