// One short line per colleague before anyone starts, so nobody pays for the same search twice.
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import type { Run } from "../shared/model.ts";
import { lastLookSchema, promptFor, type Ask } from "../server/agent.ts";
import { coveredFor } from "../server/covered.ts";
import { Office } from "../server/office.ts";

function office(t: TestContext, work: (ask: Ask) => object = () => ({})) {
  const dir = mkdtempSync(join(tmpdir(), "oz-"));
  cpSync("test/companies/stoccer", dir, { recursive: true });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const asks: Ask[] = [];
  const o = new Office(dir, async (ask) => {
    if (ask.schema === lastLookSchema) return { value: { missing: "", work: "", note: "" }, costUsd: 0 };
    asks.push(ask);
    return { value: { status: "done", question: "", work: "Work", needsYes: false, decisions: [], handoffs: [], posts: [], sources: [], ...await work(ask) }, costUsd: 0.01 };
  });
  return { o, asks };
}
const at = (hoursAgo: number) => new Date(Date.now() - hoursAgo * 3_600_000).toISOString();
const run = (id: string, over: Partial<Run> = {}): Run => ({ id, kind: "job", job: "daily-matches", title: `Title ${id}`, employee: "nina", trigger: { by: "you" }, status: "done", request: `Secret request ${id}`, depth: 0, autonomy: "auto", instructions: "", maxCostUsd: 1,
  createdAt: at(3), startedAt: at(3), finishedAt: at(2), activity: [], draft: "", talk: [], decisions: [], rules: [], handoffs: [], costs: [], covered: `Found ${id}`, ...over });

test("the next employee reads what the last one found and ruled out, without another AI call", async (t) => {
  const { o, asks } = office(t, ({ prompt }) => (/The latest matches|matches/i.test(prompt) ? { covered: "Porto play at 17:45. No lineups published yet.", sources: [{ title: "Porto", url: "https://a.com/porto" }] } : {}));
  o.do({ type: "run", job: "daily-matches" });
  await o.quiet();
  assert.doesNotMatch(asks[0].prompt, /already looks into/, "nothing to say on the first day");
  o.do({ type: "run", job: "write-post" });
  await o.quiet();
  assert.equal(asks.length, 2);
  assert.match(asks[1].prompt, /already looks into[\s\S]*- Nina, .*Porto play at 17:45\. No lineups published yet\. Pages: https:\/\/a\.com\/porto[\s\S]*not proof/);
  assert.equal(o.company().runs[0].knew?.length, 1, "it is kept, so the person can see it later");
});

test("two who start together know about each other, before and after planning", async (t) => {
  const now: string[][] = [];
  const { o, asks } = office(t, async (ask) => {
    if (/Plan the day/.test(ask.prompt) && !/Everyone you asked/.test(ask.prompt)) return { handoffs: [{ job: "daily-matches", request: "A" }, { job: "write-post", request: "B" }] };
    if (/Everyone you asked/.test(ask.prompt)) return {};
    ask.onActivity?.("step", `Looking for ${ask.prompt.includes("- Nina,") ? "a story" : "matches"}.`);
    await new Promise((r) => setTimeout(r, 20));
    now.push(ask.colleagues?.() ?? []);
    await new Promise((r) => setTimeout(r, 20)); // Both are still working when the other one asks.
    return {};
  });
  o.do({ type: "run", job: "plan-the-day" });
  await o.quiet();
  const [a, b] = asks.slice(1, 3).map((x) => x.prompt);
  assert.match(a + b, /- Nina, (starts soon|working on it now)/);
  assert.match(a + b, /- Bia, (starts soon|working on it now)/);
  assert.equal(now.length, 2);
  assert.ok(now.every((l) => l.length === 1 && /working on it now.*Looking for/.test(l[0])), JSON.stringify(now));
});

test("what comes from a private tool stays with those who read the same tool", (t) => {
  const c = office(t).o.company();
  const web = run("web"), posthog = run("posthog", { employee: "teo", uses: ["posthog"] }), db = run("db", { employee: "teo", data: true });
  const built = run("built", { trigger: { by: "you", plan: "p", line: "2" }, uses: ["posthog"] });
  c.plans = [{ id: "p", status: "approved", lines: [{ id: "1", run: "db" }, { id: "2", after: "1", run: "built" }] }] as never;
  c.runs = [web, posthog, db, built, run("boss", { employee: "ernesto" })];
  const seen = (over: Partial<Run>) => coveredFor(c, run("me", { employee: "bia", status: "working", ...over })).join("\n");
  const shown = (text: string) => ["web", "posthog", "db", "built", "boss"].filter((id) => text.includes(`Found ${id}`));
  assert.deepEqual(shown(seen({})), ["web"]);
  assert.deepEqual(shown(seen({ uses: ["posthog"] })), ["web", "posthog"], "work built on the database needs the database too");
  assert.deepEqual(shown(seen({ uses: ["posthog"], data: true })), ["web", "posthog", "db", "built"]);
  assert.deepEqual(shown(seen({ employee: "ernesto" })), ["web"]);
  assert.doesNotMatch(seen({ data: true, uses: ["posthog"] }), /Secret request/);
});

test("short, recent, and useful even when somebody didn't finish", (t) => {
  const c = office(t).o.company();
  const me = run("me", { employee: "bia", status: "working" });
  c.runs = [run("old", { createdAt: at(80), finishedAt: at(75) }), run("cut", { covered: "word ".repeat(200) }),
    run("stopped", { status: "stopped", covered: undefined, activity: [{ at: at(2), kind: "step", text: "Find lineups." }, { at: at(2), kind: "search", text: "porto lineup" }, { at: at(2), kind: "search", text: "porto lineup" }] })];
  const lines = coveredFor(c, me);
  assert.equal(lines.length, 2);
  assert.ok(lines.every((l) => l.length < 450 && !l.includes("\n")));
  assert.match(lines[1], /didn't finish, "Title stopped": Find lineups\. Looked up: porto lineup$/);
  c.runs = Array.from({ length: 40 }, (_, i) => run(`r${i}`));
  assert.equal(coveredFor(c, me).length, 12);
  assert.ok(promptFor(c, { ...me, knew: coveredFor(c, me) }).length < 12_000);
});
