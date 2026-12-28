// Creating a company: ready-made teams, a team suggested by Claude, and writing the result as files.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { COLORS, SHAPES, slug, writeCard, type Draft, type Employee, type Files, type Job } from "../shared/model.ts";
import type { Brain } from "./agent.ts";
import { Folder } from "./folder.ts";
import { cleanJob, cleanSettings, Refused } from "./office.ts";

const text = { type: "string" };
const object = (properties: Record<string, object>) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });
const list = (items: object) => ({ type: "array", items });
const schema = object({
  employees: list(object({ name: text, role: text, instructions: text })),
  coordinator: { ...text, description: "Name of the employee who coordinates." },
  jobs: list(object({
    title: text, employee: { ...text, description: "Name of the employee who owns it." },
    autonomy: { type: "string", enum: ["auto", "review", "prepare", "human"] },
    needsFromPerson: { ...text, description: "What the person must type to start it, as a short request. Empty if nothing." },
    instructions: { ...text, description: "What to do, in two to four plain sentences, as a person would tell a colleague." },
  })),
  rules: list(object({ text, employees: { ...list(text), description: "Names of who follows it. Empty for everyone." } })),
});

/** Asks Claude for a first team. The person sees and edits it before anything is created. */
export async function suggestTeam(brain: Brain, a: { name: string; about: string; language: string }): Promise<Pick<Draft, "employees" | "jobs" | "rules" | "structure" | "coordinator">> {
  const { value } = await brain({
    model: "claude-sonnet-5-6", web: false, maxCostUsd: 0.25, schema,
    system: "You help someone who isn't technical set up a small company where every employee is an AI agent. Keep everything simple and practical.",
    prompt: [
      `Company: ${a.name}\nWhat it does and needs help with:\n${a.about}`,
      `Suggest three or four employees, one of them a coordinator. Give each a short human name, a role in one to three words, and two or three sentences of instructions written to them ("You are ...").`,
      `Give each one or two jobs. The employees can only search the web, read web pages and write text. They can't send messages, publish, pay or open files, so never suggest a job that needs that.`,
      `Autonomy: "auto" if a mistake is harmless, "review" for anything customers or the public will see, "prepare" when the person should do the final part, "human" when only a person can do it.`,
      `The coordinator needs one job that plans the day: decide what matters, give work to colleagues, and decide the next step when a colleague reports back.`,
      `Write three or four rules that prevent real mistakes in this company, each one short and easy to check.`,
      `Write everything in ${a.language}.`,
    ].join("\n\n"),
  });
  const ids = new Map<string, string>();
  const employees: Employee[] = value.employees.slice(0, 6).map((e: any, i: number) => {
    const id = slug(e.name, [...ids.values()]);
    ids.set(e.name, id);
    return { id, name: e.name, role: e.role, instructions: e.instructions, color: COLORS[i % 6], shape: SHAPES[i % 6] };
  });
  const jobs: Job[] = [];
  for (const j of value.jobs.slice(0, 12)) {
    const employee = ids.get(j.employee);
    if (employee) jobs.push({
      id: slug(j.title, ["forum", ...jobs.map((x) => x.id)]), title: j.title, employee, autonomy: j.autonomy, maxCostUsd: 0.75,
      instructions: j.instructions, ...(j.needsFromPerson ? { ask: j.needsFromPerson } : {}),
    });
  }
  const coordinator = ids.get(value.coordinator);
  return {
    employees, jobs, structure: coordinator ? "coordinator" : "direct", coordinator,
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
  const settings = cleanSettings({ model: "claude-sonnet-5-6", forumReplies: 2, ...d }, d.employees);
  const jobs = d.jobs.map((j) => ({ id: j.id, job: cleanJob(j, d.employees) }));
  if (jobs.some((j) => slug(j.id) !== j.id) || new Set(jobs.map((j) => j.id)).size !== jobs.length) throw new Refused("Two jobs can't have the same name.");

  let id = slug(d.name);
  for (let n = 2; existsSync(join(root, id)); n++) id = `${slug(d.name)}-${n}`;
  const folder = new Folder(join(root, id));
  const files: Files = { "about.md": `${String(d.about ?? "").trim()}\n` };
  for (const e of d.employees) files[`employees/${e.id}.md`] = writeCard({ ...e, instructions: e.instructions ?? "", role: e.role ?? "", color: slug(e.color), shape: slug(e.shape) });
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
