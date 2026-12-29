// A team proposed from what the person wants: by the app's AI, or pasted from their own Claude or ChatGPT.
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { bosses, leaders, planOf, type Company } from "../shared/model.ts";
import { Folder } from "../server/folder.ts";
import { Office } from "../server/office.ts";
import { merge, promptForOwnAi, readAnswer, suggestTeam, type Now, type Proposal } from "../server/team.ts";
import { toApply } from "../web/src/apply.ts";

const empty: Now = { structure: "direct", employees: [], jobs: [], rules: [] };
const person = (name: string, over: object = {}) => ({ name, role: "Role", instructions: `You are ${name}.`, manager: false, reportsTo: "", ...over });
const job = (title: string, employee: string, over: object = {}) => ({ title, employee, autonomy: "auto", needsFromPerson: "", instructions: `Do: ${title}`, tools: [], routineDays: [], routineTime: "", ...over });
const nowOf = (c: Company): Now => ({ structure: c.structure, coordinator: c.coordinator, employees: c.employees, jobs: c.jobs, rules: c.rules.map(({ text, appliesTo }) => ({ text, appliesTo })) });
function stoccer(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "oz-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync("test/companies/stoccer", dir, { recursive: true });
  const o = new Office(dir, async () => ({ value: { status: "done", work: "Work", decisions: [], handoffs: [], posts: [], needsYes: false }, costUsd: 0 }));
  return { o, dir };
}

test("a whole team from the results somebody wants", async () => {
  let asked = "";
  const team = await suggestTeam(async ({ prompt }) => { asked = prompt; return { costUsd: 0, value: {
    about: "Lume sells lamps.", why: "They bring readers.", first: "Get 100 readers from Google by May", coordinator: "Ana",
    employees: [person("Ana", { manager: true }), person("Bo", { reportsTo: "ana" }), person("Cy", { manager: true, reportsTo: "Ana" }), person("Di", { reportsTo: "Cy" }), person("Ed", { reportsTo: "Cy" })],
    jobs: [job("Write an article", "Di", { routineDays: ["Mon", "Mon", "Fri"], routineTime: "08:00" }), job("Answer", "Bo", { needsFromPerson: "The message", routineDays: ["Mon"], routineTime: "08:00" }), job("Numbers", "Ed", { tools: ["database"] }), job("Boss work", "Cy"), job("Ghost", "Nobody")],
    rules: [{ text: "Be kind", employees: ["Bo", "Ghost"] }, { text: "Be true", employees: [] }], leaving: [], endingJobs: [] } }; },
  empty, { name: "Lume", about: "", language: "English", wants: "I want people to find us on Google" });
  assert.match(asked, /in their own words[\s\S]*find us on Google/);
  assert.equal(team.first, "Get 100 readers from Google by May", "the team starts with what was asked");
  assert.deepEqual([team.structure, team.coordinator, leaders(team), bosses(team)], ["coordinator", "ana", ["ana", "cy"], { ana: "you", bo: "ana", cy: "ana", di: "cy", ed: "cy" }]);
  const by = (title: string) => team.jobs.find((j) => j.title === title)!;
  assert.deepEqual(by("Write an article").schedule, { on: true, days: [1, 5], time: "08:00" });
  assert.deepEqual([by("Answer").ask, by("Answer").schedule], ["The message", undefined], "a routine can't ask for something first");
  assert.equal(by("Numbers").data, true, "it waits until there is a database");
  assert.deepEqual([by("Boss work"), by("Ghost")], [undefined, undefined]);
  assert.ok(planOf(team, "ana") && planOf(team, "cy"), "who leads can start");
  assert.deepEqual(team.rules.map((r) => r.appliesTo), [["bo"], "everyone"]);
});

test("a proposal for a company that exists touches only what it changes", async (t) => {
  const { o, dir } = stoccer(t);
  const c = o.company(), base = nowOf(c);
  const files = () => new Folder(dir).read();
  const before = files();
  const none = toApply(base, merge(base, { employees: [] }));
  assert.deepEqual([none.employees, none.jobs, none.leaving, none.endingJobs, none.rules], [[], [], [], [], []]);
  const again = merge(base, { employees: [], jobs: [{ ...job("Write a post about a match", "Bia", { autonomy: "review", instructions: base.jobs.find((j) => j.id === "write-post")!.instructions }) }] });
  assert.deepEqual(toApply(base, again).jobs.map((j) => j.maxCostUsd), toApply(base, again).jobs.map(() => base.jobs.find((j) => j.id === "write-post")!.maxCostUsd), "the cost limit the person chose stays");
  // Nina starts to lead a new colleague, who takes her job. Bia stays. Téo leaves.
  const p = merge(base, { employees: [person("Nina", { role: "", instructions: "", manager: true }), person("Otto", { reportsTo: "Nina" })], coordinator: "",
    jobs: [job("Find today's matches", "Otto", { instructions: "" }), job("Watch the numbers", "Otto")], rules: [{ text: "New rule", employees: [] }, { text: c.rules[0].text, employees: [] }], leaving: ["Téo", "Stranger"], endingJobs: [] });
  assert.deepEqual(files(), before, "nothing is saved before the yes");
  o.do({ type: "applyTeam", ...toApply(base, p) });
  const after = o.company();
  assert.deepEqual(bosses(after), { bia: "ernesto", ernesto: "you", nina: "ernesto", otto: "nina" });
  assert.deepEqual([after.employees.find((e) => e.id === "nina")!.instructions, after.jobs.find((j) => j.id === "daily-matches")!.employee], [c.employees.find((e) => e.id === "nina")!.instructions, "otto"]);
  assert.deepEqual([after.rules.length, after.rules.at(-1)!.text], [c.rules.length + 1, "New rule"]);
  assert.ok(!after.jobs.some((j) => j.employee === "teo"));
  const now = files();
  for (const f of ["employees/bia.md", "employees/ernesto.md", "jobs/write-post.json", "jobs/plan-the-day.json", "about.md"]) assert.equal(now[f], before[f], `${f} is untouched`);
  // Things that make no sense are refused before anything is written.
  for (const bad of [{ leaving: after.employees.map((e) => e.id) }, { employees: [{ id: "../x", name: "X" }] }, { jobs: [{ id: "x", employee: "nobody", instructions: "X" }] }, { shape: { structure: "coordinator", coordinator: "nobody" } }]) {
    assert.throws(() => o.do({ type: "applyTeam", shape: { structure: "coordinator", coordinator: "ernesto" }, ...bad }));
  }
  assert.deepEqual(files(), now);
});

test("a new manager's jobs never get lost, and the coordinator leaving is handled", (t) => {
  const base = nowOf(stoccer(t).o.company());
  const p = merge(base, { employees: [person("Otto", { reportsTo: "Nina" })] });
  assert.deepEqual([leaders(p), p.jobs.find((j) => j.id === "daily-matches")!.employee], [["ernesto", "nina"], "otto"], "Nina has someone below her, so she's a manager");
  const q = merge(base, { leaving: ["Ernesto"], employees: [] });
  assert.deepEqual([q.structure, bosses(q).nina], ["direct", "you"]);
});

test("the free way: a text to copy, and a strict look at what comes back", (t) => {
  const base = nowOf(stoccer(t).o.company());
  const wish = { name: "Stoccer", about: "A game", language: "English", wants: "More players" };
  const prompt = promptForOwnAi(base, wish);
  for (const x of ["More players", "Nina", "Find today's matches", '"employees"', "one code block"]) assert.ok(prompt.includes(x), x);
  assert.doesNotMatch(prompt, /mongodb|sk-/);
  const answer = JSON.stringify({ why: "Because", employees: [person("Otto", { id: "../../etc", color: "<b>", extra: 1 })], jobs: [job("Look", "Otto", { autonomy: "everything", maxCostUsd: 99 })] }, null, 2);
  const read = (text: string): Proposal => readAnswer(text, base);
  for (const text of [`Great!\n\n\`\`\`json\n${answer}\n\`\`\`\nEnjoy`, answer, `Sure: ${answer} Done.`, answer.replace(/"/g, (_, i) => (i % 2 ? "“" : "”"))]) {
    const p = read(text);
    const otto = p.employees.at(-1)!;
    assert.deepEqual([otto.id, otto.name, "extra" in otto, p.employees.length], ["otto", "Otto", false, base.employees.length + 1]);
    assert.deepEqual([p.jobs.at(-1)!.autonomy, p.jobs.at(-1)!.maxCostUsd], ["review", 0.5]);
  }
  assert.throws(() => read("I think you need a writer."), /no team in this text yet/);
  assert.throws(() => read(answer.slice(0, 200)), /cut off/);
  assert.throws(() => read(JSON.stringify({ employees: Array.from({ length: 21 }, (_, i) => person(`P${i}`)) })), /too many people/);
  assert.throws(() => readAnswer('{"employees": []}', empty), /no employees/);
  assert.doesNotThrow(() => read(JSON.stringify({ employees: [null, 3, { name: 5 }, person("Uma", { reportsTo: { a: 1 } })], jobs: "x", rules: [{ text: 1 }], leaving: [{}] })));
});
