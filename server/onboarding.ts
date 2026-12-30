// Creating a company: checks what the person put together, and writes it as files.
import { tr } from "../shared/language.ts";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { settle, slug, writeCard, type Draft, type Files, type Group } from "../shared/model.ts";
import { Folder } from "./folder.ts";
import { cleanJob, cleanSettings, Refused } from "./office.ts";

/** Everyone who leads can start. */
const withPlans = (g: Group) => settle(g, g);

export function createCompany(root: string, d: Draft) {
  if (!Array.isArray(d.employees) || !d.employees.length) throw new Refused(tr`Add at least one employee.`);
  const ids = new Set(d.employees.map((e) => e.id));
  if (ids.size !== d.employees.length || [...ids].some((i) => slug(i) !== i)) throw new Refused(tr`Two employees can't have the same name.`);
  if (d.employees.some((e) => !e.name?.trim())) throw new Refused(tr`Every employee needs a name.`);
  const settings = cleanSettings(d, d.employees);
  const jobs = withPlans({ ...d, ...settings }).jobs.map((j) => ({ id: j.id, job: cleanJob(j, d.employees) }));
  if (jobs.some((j) => slug(j.id) !== j.id) || new Set(jobs.map((j) => j.id)).size !== jobs.length) throw new Refused(tr`Two jobs can't have the same name.`);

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
