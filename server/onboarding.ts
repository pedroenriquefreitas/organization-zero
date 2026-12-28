// Creating a company: ready-made teams, a team suggested by Claude, and writing the result as files.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { COLORS, leaders, settle, SHAPES, slug, writeCard, type Draft, type Employee, type Files, type Group, type Job } from "../shared/model.ts";
import type { Ask, Brain } from "./agent.ts";
import { Folder } from "./folder.ts";
import { cleanJob, cleanSettings, Refused } from "./office.ts";

const text = { type: "string" };
const object = (properties: Record<string, object>) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });
const list = (items: object) => ({ type: "array", items });
const schema = object({
  employees: list(object({ name: text, role: text, instructions: text,
    manager: { type: "boolean", description: "true for someone who leads other employees. The coordinator doesn't count." },
    reportsTo: { ...text, description: "Name of the manager above them. Empty if they report to the coordinator." },
  })),
  coordinator: { ...text, description: "Name of the employee who coordinates." },
  jobs: list(object({
    title: text, employee: { ...text, description: "Name of the employee who owns it." },
    autonomy: { type: "string", enum: ["auto", "review", "prepare", "human"] },
    needsFromPerson: { ...text, description: "What the person must type to start it, as a short request. Empty if nothing." },
    instructions: { ...text, description: "What to do, in two to four plain sentences, as a person would tell a colleague." },
  })),
  rules: list(object({ text, employees: { ...list(text), description: "Names of who follows it. Empty for everyone." } })),
});

/** Everyone who leads can start. */
const withPlans = (g: Group) => settle(g, g);

/** Asks Claude for a first team. The person sees and edits it before anything is created. */
export async function suggestTeam(brain: Brain, a: { name: string; about: string; language: string; change?: string; team?: string }, live: Pick<Ask, "signal" | "onPartial"> = {}): Promise<Pick<Draft, "employees" | "jobs" | "rules" | "structure" | "coordinator">> {
  const { value } = await brain({
    effort: "low", maxCostUsd: 0.25, schema, ...live,
    system: "You help someone who isn't technical set up a small company where every employee is an AI agent. Keep everything simple and practical.",
    prompt: [
      `Company: ${a.name}\nWhat it does and needs help with:\n${a.about}`,
      ...(a.change ? [`You already suggested this team:\n${a.team}\n\nThe person wants this to be different: ${a.change}\nKeep everything else as it is.`] : []),
      `Suggest three or four employees, one of them a coordinator. Give each a short human name, a role in one to three words, and two or three sentences of instructions written to them ("You are ..."). Every employee also gets the text about the company, so don't repeat it. Suggest managers between the coordinator and the others only if the person asks for them.`,
      `Give everyone except the coordinator and the managers one or two small jobs. A job can use about four web searches, so it should cover one thing well. The employees can only search the web, read web pages and write text. They can't send messages, publish, pay or open files, so never suggest a job that needs that.`,
      `Autonomy: "auto" if a mistake is harmless, "review" if the result might be sent, published or acted on, "prepare" when the person should do the final part, "human" when only a person can do it.`,
      `The coordinator and the managers have no jobs. They plan, give work to their people and check it, and the app already takes care of that.`,
      `Write three or four rules that prevent real mistakes in this company, each one short and easy to check.`,
      `Write everything in ${a.language}.`,
    ].join("\n\n"),
  });
  const ids = new Map<string, string>();
  const employees: Employee[] = value.employees.slice(0, 10).map((e: any, i: number) => {
    const id = slug(e.name, [...ids.values()]);
    ids.set(e.name, id);
    return { id, name: e.name, role: e.role, instructions: e.instructions, color: COLORS[i % 6], shape: SHAPES[i % 6], ...(e.manager && e.name !== value.coordinator ? { leads: true } : {}) };
  });
  value.employees.slice(0, 10).forEach((e: any, i: number) => {
    const manager = employees.find((x) => x.leads && x.name === e.reportsTo && x !== employees[i]);
    if (manager) employees[i].manager = manager.id;
  });
  const coordinator = ids.get(value.coordinator);
  const team = { structure: coordinator ? "coordinator" as const : "direct" as const, coordinator, employees };
  const lead = leaders(team);
  const jobs: Job[] = [];
  for (const j of value.jobs.slice(0, 20)) {
    const employee = ids.get(j.employee);
    if (employee && !lead.includes(employee)) jobs.push({
      id: slug(j.title, ["forum", ...jobs.map((x) => x.id)]), title: j.title, employee, autonomy: j.autonomy, maxCostUsd: 0.5,
      instructions: j.instructions, ...(j.needsFromPerson ? { ask: j.needsFromPerson } : {}),
    });
  }
  return {
    ...withPlans({ ...team, jobs }),
    rules: value.rules.slice(0, 6).map((r: any) => {
      const who = r.employees.map((n: string) => ids.get(n)).filter(Boolean);
      return { text: r.text, appliesTo: who.length ? who : "everyone" };
    }),
  };
}

export function createCompany(root: string, d: Draft) {
  if (!Array.isArray(d.employees) || !d.employees.length) throw new Refused("Add at least one employee.");
  const ids = new Set(d.employees.map((e) => e.id));
  if (ids.size !== d.employees.length || [...ids].some((i) => slug(i) !== i)) throw new Refused("Two employees can't have the same name.");
  if (d.employees.some((e) => !e.name?.trim())) throw new Refused("Every employee needs a name.");
  const settings = cleanSettings(d, d.employees);
  const jobs = withPlans({ ...d, ...settings }).jobs.map((j) => ({ id: j.id, job: cleanJob(j, d.employees) }));
  if (jobs.some((j) => slug(j.id) !== j.id) || new Set(jobs.map((j) => j.id)).size !== jobs.length) throw new Refused("Two jobs can't have the same name.");

  let id = slug(d.name);
  for (let n = 2; existsSync(join(root, id)); n++) id = `${slug(d.name)}-${n}`;
  const folder = new Folder(join(root, id));
  const files: Files = { "about.md": `${String(d.about ?? "").trim()}\n` };
  for (const e of d.employees) files[`employees/${e.id}.md`] = writeCard({ ...e, leads: !!e.leads, manager: e.manager && ids.has(e.manager) ? e.manager : undefined, instructions: e.instructions ?? "", role: e.role ?? "", color: slug(e.color), shape: slug(e.shape) });
  for (const { id: job, job: content } of jobs) files[`jobs/${job}.json`] = JSON.stringify(content, null, 2);
  d.rules.filter((r) => r.text?.trim()).forEach((r, i) => {
    const appliesTo = r.appliesTo === "everyone" ? "everyone" : r.appliesTo.filter((x) => ids.has(x));
    files[`rules/${String(i + 1).padStart(3, "0")}.json`] = JSON.stringify({
      number: i + 1, text: r.text.trim(), appliesTo: appliesTo.length ? appliesTo : "everyone", by: "you", status: "active", at: new Date().toISOString(), history: [],
    }, null, 2);
  });
  for (const [path, content] of Object.entries(files)) folder.write(path, content);
  folder.write("company.json", settings); // Last, because this file is what makes the folder a company.
  return id;
}

/** Reads the parts that are already complete in an answer that is still being written. */
export function teamSoFar(json: string) {
  const area = (key: string, until: string) => {
    const from = json.indexOf(`"${key}"`);
    if (from < 0) return [];
    const to = json.indexOf(`"${until}"`, from);
    const items: any[] = [];
    for (const m of json.slice(from, to < 0 ? undefined : to).matchAll(/\{(?:[^{}"]|"(?:[^"\\]|\\.)*")*\}/g)) {
      try { items.push(JSON.parse(m[0])); } catch { /* Not finished yet. */ }
    }
    return items;
  };
  return {
    employees: area("employees", "coordinator").filter((e) => e.name && e.role).map((e) => ({ name: e.name, role: e.role })),
    jobs: area("jobs", "rules").filter((j) => j.title).map((j) => ({ title: j.title, employee: j.employee })),
    rules: area("rules", "\0").filter((r) => r.text).map((r) => r.text),
  };
}
