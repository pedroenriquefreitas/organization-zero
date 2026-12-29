// Lets a whole example team work on one question with the real AI, and asks one AI alone the same, to see if the team is worth its price.
// It costs money: the team stops at the limit you give, and the single AI at US$1.50. Your own companies aren't touched.
// Run it with: npx tsx test/try-team.ts <example> <folder for the results> <limit in US$> "<question>" [team|alone|again]
// "again" lets the team write only its last text again, from the findings already in that folder.
import { query } from "@anthropic-ai/claude-agent-sdk";
import { cpSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readCompany } from "../shared/model.ts";
import { lineState } from "../shared/plan.ts";
import { pageOf } from "../shared/visual.ts";
import { agent } from "../server/agent.ts";
import { Folder } from "../server/folder.ts";
import { Office } from "../server/office.ts";
import { sec } from "../server/sec.ts";
import { photosFor, see } from "../server/studio.ts";

const [example, out, limit, goal, who = "both"] = process.argv.slice(2);
if (!example || !out || !(Number(limit) > 0) || !goal) throw new Error("Give the example, a folder for the results, a limit in US$ and the question.");
if (existsSync(".env")) process.loadEnvFile(".env");
mkdirSync(out, { recursive: true });
const save = (name: string, text: string) => writeFileSync(join(out, name), text);
const minutes = (from: number) => ((Date.now() - from) / 60_000).toFixed(1);

async function team() {
  const from = Date.now(), dir = join(out, "company"), again = who === "again";
  if (!again) cpSync(`examples/${example}`, dir, { recursive: true });
  const folder = new Folder(dir), spent = (c = readCompany(folder.read())) => [...c.plans.flatMap((x) => x.costs), ...c.runs.flatMap((r) => r.costs)].reduce((s, x) => s + x.usd, 0), had = spent();
  folder.write("company.json", { ...JSON.parse(folder.read()["company.json"]), dailyLimitUsd: had + Number(limit) });
  if (example === "financial-research") folder.write("connections.json", [{ id: "sec", name: "Official company numbers", kind: "open", tools: await sec.look({ url: "https://data.sec.gov", headers: {} }, {} as never) }]);
  const o = new Office(dir, agent, undefined, (x) => sec.open({ url: "https://data.sec.gov", headers: {} }, x));
  const plan = () => o.company().plans[0];
  if (again) { const p = plan(); o.do({ type: "planStart", plan: p.id, line: p.lines.at(-1)!.id }); }
  else o.do({ type: "plan", goal });
  await o.quiet();
  if (!again && (plan().status !== "ready" || !plan().lines.length)) { save("team.md", `No plan: ${plan().error ?? plan().talk.at(-1)?.text}`); return; }
  if (!again) o.do({ type: "planApprove", plan: plan().id });
  await o.quiet();
  const c = readCompany(folder.read()), p = c.plans[0];
  save("plan.md", [`# ${p.goal}`, `Aim: ${p.aim}`, ...(p.good ?? []).map((g) => `- ${g}`), p.summary, ...p.lines.map((l) => `## ${l.id}. ${l.title}\n${l.employee}, after ${l.after ?? "nobody"}, ${lineState(c, p, l).is}\n\n${l.brief}`)].join("\n\n"));
  save("runs.md", c.runs.slice().sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map((r) => [`# ${r.employee}: ${r.title}`, `${r.id}\n${r.kind}, ${r.status}${r.error ? `, ${r.error}` : ""}, US$${r.costs.reduce((s, x) => s + x.usd, 0).toFixed(3)}, ${r.createdAt} to ${r.finishedAt}`, r.activity.map((a) => `- ${JSON.stringify(a).slice(0, 300)}`).join("\n"), r.result ?? ""].join("\n\n")).join("\n\n---\n\n"));
  const waits = c.runs.filter((r) => r.status === "next");
  if (waits.length) console.log(`NOT FINISHED, still waits for money: ${waits.map((r) => `${r.employee}, ${r.title}`).join("; ")}`);
  const last = p.lines.filter((l) => !p.lines.some((x) => [x.after ?? []].flat().includes(l.id))).map((l) => lineState(c, p, l).run);
  save(again ? "again.md" : "team.md", last.map((r) => r?.result ?? (r?.draft || "Nothing.")).join("\n\n---\n\n"));
  // Older versions of a picture stay in the company's folder. Only what the result shows is saved here.
  for (const v of c.runs.flatMap((r) => r.visuals ?? []).filter((v) => last.some((r) => (r?.result ?? r?.draft ?? "").includes(`(visual:${v.id})`)))) {
    const page = pageOf(v, photosFor(folder, v)), png = await see(page, v.width, v.height);
    save(`visual-${v.id}.html`, page);
    if (png) writeFileSync(join(out, `visual-${v.id}.png`), png);
  }
  console.log(`Team: US$${(spent() - had).toFixed(2)}, ${minutes(from)} minutes, ${c.runs.length} pieces of work, ${c.runs.filter((r) => r.status !== "done").length} not finished.`);
}
async function alone() {
  const from = Date.now();
  for await (const m of query({ prompt: `${goal}\n\nWrite a very good report. Search the web for what you need. Today is ${new Date().toDateString()}.`, options: { model: "claude-opus-5-6", tools: ["WebSearch", "WebFetch"], allowedTools: ["WebSearch", "WebFetch"], permissionMode: "dontAsk", settingSources: [], persistSession: false, cwd: mkdtempSync(join(tmpdir(), "oz-alone-")), maxBudgetUsd: 1.5, effort: "high" } }))
    if (m.type === "result") { save("alone.md", "result" in m ? m.result : `Failed: ${m.subtype}`); console.log(`Alone: US$${m.total_cost_usd.toFixed(2)}, ${minutes(from)} minutes.`); }
}
await Promise.all([who !== "alone" && team(), (who === "both" || who === "alone") && alone()]);
process.exit(0);
