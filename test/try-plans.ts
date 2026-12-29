// Writes plans with the real AI for goals that have nothing in common, to see if the planning works for all of them. Nobody starts to work.
// It costs money: at most US$0.20 for each goal, usually much less. Run it with: npx tsx test/try-plans.ts <folder for the results> [numbers of the goals, such as 3 6]
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { agent } from "../server/agent.ts";
import { Folder } from "../server/folder.ts";
import { cleanLines, planPrompt, planSchema } from "../server/plan.ts";
import { readCompany, type Plan } from "../shared/model.ts";

const GOALS: [string, string][] = [
  ["financial-research", "Which stocks and funds deserve a closer look now, for someone who invests for ten years?"],
  ["financial-research", "Why did Nike lose so much of its value, and is that over?"],
  ["financial-research", "Tell me when something important happens to Microsoft."],
  ["marketing-agency", "Get more people into the bakery on weekday mornings."],
  ["marketing-agency", "Write an Instagram post about our sourdough bread."],
  ["marketing-agency", "Should the bakery start selling online subscriptions?"],
];
const out = process.argv[2], only = process.argv.slice(3).map(Number);
if (!out) throw new Error("Say where the results go.");
if (existsSync(".env")) process.loadEnvFile(".env");
mkdirSync(out, { recursive: true });
let total = 0;
await Promise.all(GOALS.map(async ([company, goal], i) => {
  if (only.length && !only.includes(i + 1)) return;
  const c = readCompany(new Folder(`examples/${company}`).read());
  const plan: Plan = { id: "try", at: new Date().toISOString(), by: c.coordinator!, goal, summary: "", lines: [], status: "working", talk: [], costs: [] };
  const { system, prompt } = planPrompt(c, plan);
  const write = (text: string[]) => writeFileSync(join(out, `${i + 1}.md`), text.join("\n\n"));
  try {
    const { value, costUsd } = await agent({ ai: "claude", system, prompt, schema: planSchema, effort: "medium", maxCostUsd: 0.2 });
    total += costUsd;
    write([`# ${goal}`, `US$${costUsd.toFixed(3)}, ${company}`, `Aim: ${value.aim}`, ...value.good.map((g: string) => `- ${g}`), `Summary: ${value.summary}`, `Reply: ${value.reply}`,
      ...cleanLines(c, plan.by, value.lines).map((l) => `## ${l.id}. ${l.title}\n${l.employee}, job ${l.job ?? "new"}${l.repeats ? `, repeats ${l.days} ${l.time}` : ""}${l.after ? `, after ${l.after}` : ""}\nWhy: ${l.why}\n\n${l.brief}`)]);
  } catch (e) { write([`# ${goal}`, `Failed: ${e instanceof Error ? e.message : e}`]); }
}));
console.log(`Done. About US$${total.toFixed(2)}.`);
