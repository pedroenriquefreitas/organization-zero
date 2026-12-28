// What a company is made of. A company is a set of text files, and this file turns them into data.
// The server reads the files from disk. The screen gets the same files, live or from a recorded day.

export type Files = Record<string, string>;

/** How much of a job belongs to the person. */
export type Autonomy = "auto" | "review" | "prepare" | "human";
/** Who may give work to whom. */
export type Structure = "direct" | "open" | "coordinator" | "director";

export type Employee = { id: string; name: string; role: string; color: string; shape: string; instructions: string };
export type Schedule = { on: boolean; days: number[]; time: string };
export type Job = {
  id: string; title: string; employee: string; autonomy: Autonomy; maxCostUsd: number;
  /** What the person wrote, in their own words. The employee breaks it into steps while working. */
  instructions: string;
  /** What the person must provide before this job can start. */
  ask?: string;
  schedule?: Schedule;
};
export type Rule = {
  number: number; text: string; appliesTo: "everyone" | string[]; by: string;
  status: "active" | "proposed" | "declined" | "retired"; at: string; post?: string;
  history: { text: string; until: string }[];
};
export type Reply = { by: string; at: string; text: string };
export type Post = Reply & { id: string; title: string; replies: Reply[] };
export type Decision = { what: string; why: string; rules: number[] };
export type Handoff = { job: string; request: string; reportBack: boolean };
export type Trigger = { by: "you" | "schedule" | "employee"; employee?: string; run?: string; slot?: string; reportBack?: boolean };
export type Waiting = { kind: "question" | "check" | "review" | "prepare" | "human"; text: string; at: string };
export type Run = {
  id: string; kind: "job" | "discuss"; job: string; title: string; employee: string;
  status: "next" | "working" | "waiting" | "done" | "failed" | "stopped";
  trigger: Trigger; request: string; depth: number; autonomy: Autonomy; instructions: string; maxCostUsd: number;
  createdAt: string; startedAt?: string; finishedAt?: string;
  /** redo: the person asked for a change. checked: the person said yes halfway, so the employee goes on. */
  redo?: boolean; checked?: boolean;
  activity: { at: string; kind: "step" | "search" | "read" | "app"; text: string }[];
  draft: string; talk: { by: "you" | "employee"; at: string; text: string }[];
  waiting?: Waiting; result?: string; resultBy?: "you" | "employee"; error?: string;
  decisions: Decision[]; rules: { number: number; text: string }[]; handoffs: Handoff[];
  costs: { at: string; usd: number }[];
  post?: string; nextUp?: string[];
};
export type Settings = {
  name: string; timezone: string; language: string; model: string; dailyLimitUsd: number;
  structure: Structure; coordinator?: string; director?: string;
  /** true: a rule an employee proposes waits for the person. */
  approveRules: boolean;
  /** How many colleagues answer a new forum post. */
  forumReplies: number;
};
export type Company = Settings & { about: string; employees: Employee[]; jobs: Job[]; rules: Rule[]; posts: Post[]; runs: Run[] };

export const COLORS = ["green", "coral", "blue", "violet", "yellow", "pink"];
export const SHAPES = ["box", "bubble", "round", "star", "hex", "heart"];
export const MODELS = [
  ["claude-haiku-5-5", "Haiku 5.5, cheapest"],
  ["claude-sonnet-5-6", "Sonnet 5.6, balanced"],
  ["claude-opus-5-6", "Opus 5.6, smartest"],
];
export const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Reads the "key: value" lines between the --- marks, and the text after them. */
export function parseCard(source: string) {
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) throw new Error("it needs a header between two --- lines");
  const fields: Record<string, string> = {};
  for (const line of match[1].split(/\r?\n/)) {
    const colon = line.indexOf(":");
    if (colon > 0) fields[line.slice(0, colon).trim()] = line.slice(colon + 1).trim();
  }
  return { fields, body: match[2].trim() };
}
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
export const writeCard = (e: Omit<Employee, "id">) =>
  `---\nname: ${oneLine(e.name)}\nrole: ${oneLine(e.role)}\ncolor: ${e.color}\nshape: ${e.shape}\n---\n${e.instructions.trim()}\n`;

/** Version 0.2 kept a job as a list of steps. This reads those files as plain instructions. */
function fromSteps(x: any) {
  if (typeof x.instructions === "string" || !Array.isArray(x.steps)) return x;
  const { steps, ...rest } = x;
  const lines = steps.filter((s: any) => s.do !== "save").map((s: any) => (s.do === "fetch" ? `Open ${s.url}. ${s.title}` : s.title) + (s.stop ? " Then show it to me before you go on." : ""));
  return { ...rest, instructions: lines.join("\n") };
}
/** A name for a job nobody named: the start of its instructions. */
export function titleFrom(instructions: string) {
  const first = instructions.trim().split(/\n|(?<=[.!?])\s/)[0].replace(/[.:;,!?\s]+$/, "");
  if (first.length <= 48) return first;
  return `${first.slice(0, 48).replace(/\s+\S*$/, "")}…`;
}

export function readCompany(files: Files): Company {
  const read = <T>(path: string, how: (text: string) => T): T => {
    try { return how(files[path]); } catch (e) {
      throw new Error(`The file ${path} can't be read: ${e instanceof Error ? e.message : e}`);
    }
  };
  const all = <T>(folder: string, ext: string, how: (text: string, id: string) => T) =>
    Object.keys(files).filter((p) => p.startsWith(`${folder}/`) && p.endsWith(ext)).sort()
      .map((p) => read(p, (text) => how(text, p.slice(folder.length + 1, -ext.length))));
  if (!files["company.json"]) throw new Error("This folder has no company.json.");
  return {
    structure: "direct", approveRules: true, forumReplies: 2, language: "English", timezone: "UTC",
    model: "claude-sonnet-5-6", dailyLimitUsd: 3,
    ...read("company.json", (t) => JSON.parse(t) as { name: string }),
    about: files["about.md"] ?? "",
    employees: all("employees", ".md", (t, id) => {
      const { fields: f, body } = parseCard(t);
      return { id, name: f.name || id, role: f.role ?? "", color: f.color || "blue", shape: f.shape || "box", instructions: body };
    }),
    jobs: all("jobs", ".json", (t, id) => ({ autonomy: "review" as const, maxCostUsd: 0.75, ...fromSteps(JSON.parse(t)), id } as Job)),
    rules: all("rules", ".json", (t) => JSON.parse(t) as Rule).sort((a, b) => a.number - b.number),
    posts: all("forum", ".json", (t, id) => ({ ...JSON.parse(t), id } as Post)).sort((a, b) => b.at.localeCompare(a.at)),
    runs: all("runs", ".json", (t) => fromSteps(JSON.parse(t)) as Run).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  };
}

export const rulesFor = (c: Company, employee: string) =>
  c.rules.filter((r) => r.status === "active" && (r.appliesTo === "everyone" || r.appliesTo.includes(employee)));

/** The lines of the org chart. "you" is the person. */
export function links(c: Pick<Company, "structure" | "coordinator" | "director"> & { employees: { id: string }[] }): [string, string][] {
  const ids = c.employees.map((e) => e.id);
  const { coordinator: lead, director } = c;
  if (c.structure === "coordinator" && lead && ids.includes(lead)) {
    return [["you", lead], ...ids.filter((i) => i !== lead).map((i): [string, string] => [lead, i])];
  }
  if (c.structure === "director" && lead && director && lead !== director && ids.includes(lead) && ids.includes(director)) {
    return [["you", director], [director, lead], ...ids.filter((i) => i !== lead && i !== director).map((i): [string, string] => [lead, i])];
  }
  const mine = ids.map((i): [string, string] => ["you", i]);
  if (c.structure !== "open") return mine;
  return [...mine, ...ids.flatMap((a, n) => ids.slice(n + 1).map((b): [string, string] => [a, b]))];
}
export const canTalk = (c: Company, a: string, b: string) =>
  links(c).some(([x, y]) => (x === a && y === b) || (x === b && y === a));

export function clock(timezone: string, date: Date) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: timezone, hourCycle: "h23", weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).formatToParts(date).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, weekday: DAYS.indexOf(p.weekday) };
}

export const costOf = (run: Run) => run.costs.reduce((sum, c) => sum + c.usd, 0);
/** With `reserve`, work in progress counts as its full limit, so the day can never be overspent. */
export function spentToday(c: Company, now = new Date(), reserve = true) {
  const today = clock(c.timezone, now).day;
  return c.runs.reduce((sum, r) =>
    sum + (reserve && r.status === "working" ? r.maxCostUsd : 0) +
    r.costs.reduce((s, x) => s + (clock(c.timezone, new Date(x.at)).day === today ? x.usd : 0), 0), 0);
}
export const overLimit = (c: Company, run: Pick<Run, "maxCostUsd">, now = new Date()) =>
  spentToday(c, now) + run.maxCostUsd > c.dailyLimitUsd + 1e-9;

/** Everything that needs the person, oldest first. */
export function inbox(c: Company) {
  return [
    ...c.runs.filter((r) => r.status === "waiting").map((run) => ({ at: run.waiting!.at, id: run.id, run, rule: undefined })),
    ...c.rules.filter((r) => r.status === "proposed").map((rule) => ({ at: rule.at, id: `rule-${rule.number}`, rule, run: undefined })),
  ].sort((a, b) => a.at.localeCompare(b.at));
}

export function slug(name: string, taken: string[] = []) {
  const base = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "item";
  // "you" already means the person.
  let id = base === "you" ? "you-2" : base;
  for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`;
  return id;
}

/** What a new company starts from: written by a template, by the AI, or by hand. */
export type Draft = {
  name: string; about: string; language: string; timezone: string; dailyLimitUsd: number; approveRules: boolean;
  structure: Structure; coordinator?: string; director?: string;
  employees: Employee[]; jobs: Job[]; rules: { text: string; appliesTo: "everyone" | string[] }[];
};
