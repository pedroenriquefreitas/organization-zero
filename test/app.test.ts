import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { createApp } from "../server/app.ts";
import { parseCard, readRuns, saveRun, type Run } from "../server/company.ts";
import { closeInterruptedRuns, startJob, type Agent } from "../server/run.ts";

function company(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "oz-test-"));
  cpSync("companies/stoccer", dir, { recursive: true, filter: (p) => !p.endsWith("/runs") });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Stands in for the AI, so tests are free and always the same. */
const fake = (messages: unknown[], seen?: (options: any) => void, thenThrow?: Error) =>
  ((call: any) => {
    seen?.(call.options);
    return (async function* () {
      yield* messages;
      if (thenThrow) throw thenThrow;
    })();
  }) as unknown as Agent;
const search = { type: "assistant", message: { content: [{ type: "tool_use", name: "WebSearch", input: { query: "jogos de hoje" } }] } };
const success = { type: "result", subtype: "success", is_error: false, result: "# Jogos", total_cost_usd: 0.2 };
const overBudget = { type: "result", subtype: "error_max_budget_usd", is_error: true, errors: [], total_cost_usd: 0.8 };

const oldRun = (over: Partial<Run>): Run => ({
  id: "old", job: "other", jobTitle: "Other", employee: "scout", status: "done",
  startedAt: new Date().toISOString(), activity: [], costUsd: 0, maxCostUsd: 0.5, ...over,
});

test("a job runs, and its activity, result and cost are saved", async (t) => {
  const dir = company(t);
  let options: any;
  await startJob(dir, "daily-matches", fake([search, success], (o) => (options = o))).finished;
  const [run] = readRuns(dir);
  assert.equal(run.status, "done");
  assert.equal(run.result, "# Jogos");
  assert.equal(run.costUsd, 0.2);
  assert.deepEqual(run.activity.map((a) => [a.kind, a.text]), [["search", "jogos de hoje"]]);
  assert.deepEqual(options.tools, ["WebSearch", "WebFetch"]);
  assert.equal(options.maxBudgetUsd, 0.75);
});

test("a job that hits its cost limit fails with a clear reason, even if the SDK then throws", async (t) => {
  const dir = company(t);
  await startJob(dir, "daily-matches", fake([overBudget], undefined, new Error("exit code 1"))).finished;
  const [run] = readRuns(dir);
  assert.equal(run.status, "failed");
  assert.match(run.error!, /cost limit/);
  assert.equal(run.costUsd, 0.8);
});

test("a sign-in problem says how to fix it", async (t) => {
  const dir = company(t);
  await startJob(dir, "daily-matches", fake([{ ...success, is_error: true, result: "Invalid API key" }])).finished;
  assert.match(readRuns(dir)[0].error!, /\.env file/);
});

test("an agent that crashes or goes quiet is a failed job", async (t) => {
  const dir = company(t);
  await startJob(dir, "daily-matches", fake([], undefined, new Error("no key"))).finished;
  await startJob(dir, "daily-matches", fake([search])).finished;
  assert.deepEqual(readRuns(dir).map((r) => r.status), ["failed", "failed"]);
});

test("the daily limit stops new jobs, counting jobs still working", (t) => {
  const dir = company(t);
  saveRun(dir, oldRun({ costUsd: 1.5 }));
  saveRun(dir, oldRun({ id: "busy", status: "working", maxCostUsd: 1 }));
  assert.throws(() => startJob(dir, "daily-matches", fake([success])), /spending limit/);
});

test("the same job can't run twice at once", async (t) => {
  const dir = company(t);
  const first = startJob(dir, "daily-matches", fake([success]));
  assert.throws(() => startJob(dir, "daily-matches", fake([success])), /already running/);
  await first.finished;
});

test("a restart closes unfinished jobs and counts their limit as spent", (t) => {
  const dir = company(t);
  saveRun(dir, oldRun({ status: "working" }));
  closeInterruptedRuns(dir);
  const [run] = readRuns(dir);
  assert.equal(run.status, "failed");
  assert.equal(run.costUsd, 0.5);
});

test("only the app's own page can start a job", async (t) => {
  const dir = company(t);
  const app = createApp(dir, dir, fake([success])).listen(0, "127.0.0.1");
  t.after(() => app.close());
  await new Promise((ok) => app.once("listening", ok));
  const url = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
  const post = (origin?: string) =>
    fetch(`${url}/api/jobs/daily-matches/run`, { method: "POST", headers: origin ? { origin } : {} });
  assert.equal((await post()).status, 403);
  assert.equal((await post("https://evil.example")).status, 403);
  assert.equal(readRuns(dir).length, 0);
  assert.equal((await post(url)).status, 202);
  assert.equal((await fetch(`${url}/..%2f..%2fetc%2fpasswd`)).status, 404);
  const data = await (await fetch(`${url}/api/company`)).json();
  assert.equal(data.employees[0].name, "Nina");
  assert.equal(data.runs.length, 1);
});

test("employee cards accept Windows line endings and colons", () => {
  const card = parseCard("---\r\nname: Nina\r\nrole: Scout: world\r\n---\r\nHello");
  assert.deepEqual(card, { fields: { name: "Nina", role: "Scout: world" }, body: "Hello" });
});
