// A company is a folder. This file is the only place that reads and writes it.
import { mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync, existsSync } from "node:fs";
import { basename, join } from "node:path";

export type Employee = { id: string; name: string; role: string; color: string; instructions: string };
export type Job = { id: string; title: string; employee: string; maxCostUsd: number; steps: string[] };
export type Activity = { at: string; kind: "search" | "read" | "note"; text: string };
export type Run = {
  id: string;
  job: string;
  jobTitle: string;
  employee: string;
  status: "working" | "done" | "failed";
  startedAt: string;
  finishedAt?: string;
  activity: Activity[];
  result?: string;
  error?: string;
  costUsd: number;
  maxCostUsd: number;
};
export type Company = {
  name: string;
  timezone: string;
  language: string;
  model: string;
  dailyLimitUsd: number;
  about: string;
  employees: Employee[];
  jobs: Job[];
};

const text = (path: string) => readFileSync(path, "utf8");
const list = (dir: string, ext: string) =>
  existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(ext)).sort() : [];

/** Reads the "key: value" lines between the --- marks, and the text after them. */
export function parseCard(source: string) {
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) throw new Error("This file needs a header between two --- lines.");
  const fields: Record<string, string> = {};
  for (const line of match[1].split(/\r?\n/)) {
    const colon = line.indexOf(":");
    if (colon > 0) fields[line.slice(0, colon).trim()] = line.slice(colon + 1).trim();
  }
  return { fields, body: match[2].trim() };
}

export function readCompany(dir: string): Company {
  const employees = list(join(dir, "employees"), ".md").map((file) => {
    const { fields, body } = parseCard(text(join(dir, "employees", file)));
    return {
      id: basename(file, ".md"),
      name: fields.name ?? basename(file, ".md"),
      role: fields.role ?? "",
      color: fields.color ?? "blue",
      instructions: body,
    };
  });
  const jobs = list(join(dir, "jobs"), ".json").map((file) => ({
    ...JSON.parse(text(join(dir, "jobs", file))),
    id: basename(file, ".json"),
  }));
  return {
    ...JSON.parse(text(join(dir, "company.json"))),
    about: text(join(dir, "about.md")),
    employees,
    jobs,
  };
}

export function readRuns(dir: string): Run[] {
  return list(join(dir, "runs"), ".json")
    .map((file) => JSON.parse(text(join(dir, "runs", file))) as Run)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

export function saveRun(dir: string, run: Run) {
  mkdirSync(join(dir, "runs"), { recursive: true });
  const path = join(dir, "runs", `${run.id}.json`);
  // Write to the side and swap, so a reader never sees half a file.
  writeFileSync(`${path}.tmp`, JSON.stringify(run, null, 2));
  renameSync(`${path}.tmp`, path);
}

export const dayIn = (timezone: string, date: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: timezone, dateStyle: "short" }).format(date);

/** Money used today. A job still working counts at its full limit, so two jobs can't overspend together. */
export function spentToday(company: Company, runs: Run[], now = new Date()) {
  const today = dayIn(company.timezone, now);
  return runs
    .filter((r) => dayIn(company.timezone, new Date(r.startedAt)) === today)
    .reduce((sum, r) => sum + (r.status === "working" ? r.maxCostUsd : r.costUsd), 0);
}
