// What a company is made of. A company is a set of text files, and this file turns them into data.
// The server reads the files from disk. The screen gets the same files.

import { tr } from "./language.ts";
import { isPrivate, missing, type Connection, type Guide } from "./connections.ts";
import { linksIn, withTables } from "./report.ts";
import type { Visual } from "./visual.ts";

export type Files = Record<string, string>;

/** How much of a job belongs to the person. */
export type Autonomy = "auto" | "review" | "always" | "prepare" | "human";
/** The AI that does the work. The person chooses one for the employees, and one for who leads them. */
export type Ai = "claude" | "opus" | "chatgpt" | "deepseek";
export const AIS: Record<Ai, { name: string; model: string }> = {
  claude: { name: "Claude Sonnet", model: "claude-sonnet-5-6" },
  opus: { name: "Claude Opus", model: "claude-opus-5-6" },
  chatgpt: { name: "ChatGPT", model: "gpt-6.2-sol" },
  deepseek: { name: "DeepSeek", model: "deepseek-flash" },
};
/** How deep a piece of work goes. The employee chooses it when it plans, and the app then keeps it to that. */
export type Depth = "quick" | "focused" | "deep";
/** The limits on Claude, where each search has a fixed price and everything found is read again at every later step. Work on DeepSeek has none of them. */
export const DEPTHS: Record<Depth, { searches: number; pages: number; questions: number; /** Lookups in connected tools. */ lookups: number }> = {
  quick: { searches: 1, pages: 1, questions: 2, lookups: 6 },
  focused: { searches: 4, pages: 4, questions: 5, lookups: 12 },
  deep: { searches: 10, pages: 10, questions: 10, lookups: 25 },
};
export type Structure = "direct" | "open" | "coordinator" | "director";

/** What employees may read in the person's database. The address and its password are kept somewhere else. */
export type DataField = { path: string; type: string; open: boolean; personal?: boolean };
export type Collection = { name: string; count: number; open: boolean; fields: DataField[] };
export type Database = { name: string; collections: Collection[] };

export type Employee = { id: string; name: string; role: string; color: string; shape: string; instructions: string;
  /** A manager: gives work to the people below, and checks it. */
  leads?: boolean;
  /** Can't use the internet. Everyone else can. */
  offline?: boolean;
  /** Makes pictures for campaigns. They are drawn by the better AI. */
  draws?: boolean;
  /** The manager they report to. Without one, they report to the coordinator, or to the person. */
  manager?: string };
export type Schedule = { on: boolean; days: number[]; time: string;
  /** When the person set it like this. */ since?: string;
  /** The times it doesn't start, such as "2026-12-28 09:00". */ skip?: string[] };
/** A deleted routine. The job is still there. It can come back for some days. */
export type OldRoutine = { job: string; title: string; days: number[]; time: string; at: string };
export const KEEP_ROUTINES = 20;
export type Job = {
  id: string; title: string; employee: string; autonomy: Autonomy; maxCostUsd: number;
  /** What the person wrote, in their own words. The employee breaks it into steps while working. */
  instructions: string;
  /** What the person must provide before this job can start. */
  ask?: string;
  /** Reads the database. Such a job never opens the web, so nothing from the database can leave through it. */
  data?: boolean;
  /** The connections it reads, such as "posthog". One that isn't there yet keeps the job waiting. The same as with the database: no web. */
  uses?: string[];
  schedule?: Schedule;
  /** The finished text goes to the person's blog by itself, always as a draft that only they can see. */
  toBlog?: boolean;
};
export type Rule = {
  number: number; text: string; appliesTo: "everyone" | string[]; by: string;
  status: "active" | "proposed" | "declined" | "retired"; at: string; post?: string;
  history: { text: string; until: string }[];
};
/** A message in the forum. An employee writes the rule it could become together with it, so making the rule needs no AI. */
export type Post = { id: string; by: string; at: string; text: string; rule?: { text: string; everyone: boolean } };
export type Decision = { what: string; why: string; rules: number[] };
export type Handoff = { job: string; request: string };
/** A page the work relies on. Kept apart from the work, so the text can be used as it is. */
export type Source = { title: string; url: string };
/** Work that comes back to a colleague, with what is missing. */
export type SendBack = { work: string; missing: string };
export type Trigger = { by: "you" | "schedule" | "employee"; employee?: string; run?: string; slot?: string; /** The result goes back to who asked. Missing only in old work. */ reportBack?: boolean;
  /** Everyone who was asked has finished, and this run puts their results together. */
  wrapUp?: boolean;
  /** The line of the approved plan it belongs to. */
  plan?: string; line?: string;
  /** The earlier version this run improves, after the colleague who asked sent it back. */
  back?: string };
export type Waiting = { kind: "question" | "check" | "review" | "prepare" | "human"; text: string; at: string };
export type Run = {
  id: string; /** Answers in the forum ("discuss") were removed, and only exist in old companies. */
  kind: "job" | "discuss"; job: string; title: string; employee: string;
  status: "next" | "working" | "waiting" | "done" | "failed" | "stopped";
  trigger: Trigger; request: string; depth: number; autonomy: Autonomy; instructions: string; maxCostUsd: number;
  createdAt: string; startedAt?: string; finishedAt?: string;
  /** redo: the person asked for a change. checked: the person said yes halfway, so the employee goes on. */
  redo?: boolean; checked?: boolean;
  /** The person wants only this piece of the result changed. All others stay as they are. */
  piece?: number;
  /** The pieces of the result that the person has used. */
  used?: number[];
  /** The coordinator who is looking at it right now, before the person gets it. */
  checking?: string;
  /** What the coordinator said about work the person asked an employee for directly. */
  review?: { by: string; at: string; /** What it asked the employee for. */ asked?: string; /** The employee delivered a new version. */ answered?: boolean; /** The coordinator improved the text. */ edited?: boolean; /** A word for the person. */ note?: string };
  /** The facts that matter most in the end of a plan, looked up once more at their source. */
  facts?: { claim: string; url?: string; is: "right" | "corrected" | "open"; note?: string }[];
  /** Finished without needing a yes, and the person has not opened it yet. */
  unread?: boolean;
  /** How deep the employee chose to go. */
  went?: Depth;
  /** The employee couldn't use the internet when this work was done. */
  offline?: boolean;
  /** The last part of a plan, which joins what the others found into what the person reads. */
  closes?: boolean;
  ai?: Ai;
  data?: boolean; uses?: string[];
  activity: { at: string; kind: "step" | "search" | "read" | "data" | "tool" | "app"; text: string; /** The exact question sent to the database or a tool. */ detail?: string; /** Someone else than the employee, such as the coordinator who checks the work. */ who?: string }[];
  draft: string; talk: { by: "you" | "employee"; at: string; text: string }[];
  waiting?: Waiting; result?: string; resultBy?: "you" | "employee"; error?: string;
  /** The person should say yes before it is used. The last version of a request asks, not every part of it. */
  wantsYes?: boolean;
  /** One line for colleagues: what this work found and what it ruled out. */
  covered?: string; /** Such lines from others, as the employee read them before starting. */ knew?: string[];
  sources?: Source[]; /** The pictures in the work, which has a line for each. */ visuals?: Visual[];
  /** The person put it on their blog. */ published?: { at: string; url: string; live: boolean };
  decisions: Decision[]; rules: { number: number; text: string }[]; handoffs: Handoff[]; sendBack?: SendBack[];
  costs: { at: string; usd: number; searches?: number }[];
  /** Done on the person's ChatGPT plan, so it cost no money. */ onPlan?: boolean;
};
/** One thing somebody will do: once on a day, or again and again as a routine. */
export type PlanLine = {
  id: string; title: string; employee: string; /** Their job for this. Without one, the yes creates it. */ job?: string;
  brief: string; /** The person wrote or changed the brief. */ edited?: boolean; why: string; repeats: boolean; /** For what repeats. */ days: number[]; /** Only when the person wants a certain day: 2026-01-31. Otherwise it starts as soon as it can. */ day: string; time: string;
  /** The lines whose results this one builds on. It starts when they are done. Plans from before v0.26 have a single id here: read it with "needs". */ after?: string[] | string;
  /** The piece of work, once it started. */ run?: string;
  /** Why it couldn't start. */ problem?: string; removed?: boolean;
  /** Before the last line starts, the leader compares what came in with what a good result needs. */
  gaps?: { at: string; /** Still looking. */ open?: boolean; /** What they said about it. */ text?: string; /** For whoever writes the end. */ note?: string; /** The lines this added. */ added?: string[] };
};
export const needs = (line?: Pick<PlanLine, "after">): string[] => [line?.after ?? []].flat();
export type Plan = {
  id: string; at: string; by: string; goal: string; summary: string; lines: PlanLine[];
  /** The report this plan improves. Then the goal is what the person said about it. */
  about?: { run: string; title: string; /** What they had asked for in the first place. */ asked: string; /** They mean only this numbered part. */ piece?: { n: number; title: string }; /** It was the end of a plan. */ closes?: true };
  /** What the whole team works toward, sharper than the goal, and what the result must have to be worth it. Plans from before v0.30 have neither. */
  aim?: string; good?: string[];
  /** What only the person knows, asked before anyone starts. Without an answer, the team goes on with what it assumes. */
  questions?: { ask: string; /** The likeliest answer. */ assume: string; /** Other answers to pick from. Missing in plans from before version 0.49. */ others?: string[]; answer?: string }[]; /** What else they said right before their yes. */ extra?: string; /** The person said yes, and whoever leads is telling everyone what their answers change. */ yes?: true;
  /** ready: it waits for the person's yes. */
  status: "working" | "ready" | "approved" | "dropped";
  talk: { by: "you" | "employee"; at: string; text: string }[]; costs: { at: string; usd: number }[]; /** Written on the person's ChatGPT plan. */ onPlan?: boolean;
  error?: string; approvedAt?: string; /** A newer plan took its place. */ endedAt?: string;
};
export type Settings = {
  /** For everyone who doesn't lead. Work that reads private tools never goes to DeepSeek, whatever is chosen here. */
  ai: Ai;
  /** For who leads others. The same as "ai" when one AI does everything. */
  leadAi: Ai;
  name: string; timezone: string; language: string; dailyLimitUsd: number;
  structure: Structure; coordinator?: string; director?: string;
  /** true: a rule an employee proposes waits for the person. */
  approveRules: boolean;
};
/** The person, and how a report reaches them: from one of the connected inboxes, or in their own email app. */
export type Me = { email: string; /** The id of an inbox, or "app". */ from: string };
/** A photo or a logo the person gave their employees. The file lies in photos/. */
export type Picture = { id: string; name: string; width: number; height: number };
export type Company = Settings & { me?: Me; pictures: Picture[]; /** Routines the person deleted, newest first. */ oldRoutines: OldRoutine[]; about: string; database?: Database; connections: Connection[]; /** Saved instructions for connecting other tools. */ guides: Guide[]; employees: Employee[]; jobs: Job[]; rules: Rule[]; posts: Post[]; runs: Run[]; /** Newest first. */ plans: Plan[] };

export const COLORS = ["green", "coral", "blue", "violet", "yellow", "pink"];
export const SHAPES = ["box", "bubble", "round", "star", "hex", "heart"];
export const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Reads the "key: value" lines between the --- marks, and the text after them. */
export function parseCard(source: string) {
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) throw new Error(tr`it needs a header between two --- lines`);
  const fields: Record<string, string> = {};
  for (const line of match[1].split(/\r?\n/)) {
    const colon = line.indexOf(":");
    if (colon > 0) fields[line.slice(0, colon).trim()] = line.slice(colon + 1).trim();
  }
  return { fields, body: match[2].trim() };
}
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
export const writeCard = (e: Omit<Employee, "id">) =>
  `---\nname: ${oneLine(e.name)}\nrole: ${oneLine(e.role)}\ncolor: ${e.color}\nshape: ${e.shape}${e.leads ? "\nlevel: manager" : ""}${e.offline ? "\ninternet: off" : ""}${e.draws ? "\nvisuals: on" : ""}${e.manager ? `\nreports to: ${oneLine(e.manager)}` : ""}\n---\n${e.instructions.trim()}\n`;

/** Version 0.2 kept a job as a list of steps. This reads those files as plain instructions. */
function fromSteps(x: any) {
  if (typeof x.instructions === "string" || !Array.isArray(x.steps)) return x;
  const { steps, ...rest } = x;
  const lines = steps.filter((s: any) => s.do !== "save").map((s: any) => (s.do === "fetch" ? `Open ${s.url}. ${s.title}` : s.title) + (s.stop ? " Then show it to me before you go on." : ""));
  return { ...rest, instructions: lines.join("\n") };
}
/** Until version 0.5 a forum post had a title and answers. Each of them is read as a message. */
function toMessages({ title, replies, ...post }: any): Post[] {
  return [{ ...post, text: title ? `${title}: ${post.text}` : post.text }, ...(replies ?? []).map((r: any, i: number) => ({ ...r, id: `${post.id}-${i + 1}` }))];
}
/** How many of the latest forum messages every employee reads before working. */
export const FORUM_READ = 20;
/** The rule a message becomes. A message without a prepared one is used word for word. */
export const ruleFrom = (p: Post) => p.rule ?? { text: p.text, everyone: true };
/** A name for a job nobody named: the start of its instructions. */
export function titleFrom(instructions: string) {
  const first = instructions.trim().split(/\n|(?<=[.!?])\s/)[0].replace(/[.:;,!?\s]+$/, "");
  if (first.length <= 48) return first;
  return `${first.slice(0, 48).replace(/\s+\S*$/, "")}…`;
}

export function readCompany(files: Files): Company {
  const read = <T>(path: string, how: (text: string) => T): T => {
    try { return how(files[path]); } catch (e) {
      throw new Error(tr`The file ${path} can't be read: ${e instanceof Error ? e.message : String(e)}`);
    }
  };
  const all = <T>(folder: string, ext: string, how: (text: string, id: string) => T) =>
    Object.keys(files).filter((p) => p.startsWith(`${folder}/`) && p.endsWith(ext)).sort()
      .map((p) => read(p, (text) => how(text, p.slice(folder.length + 1, -ext.length))));
  if (!files["company.json"]) throw new Error(tr`This folder has no company.json.`);
  return {
    ai: "deepseek", leadAi: "claude", structure: "direct", approveRules: true, language: "English", timezone: "UTC",
    dailyLimitUsd: 3,
    ...read("company.json", (t) => JSON.parse(t) as { name: string }),
    about: files["about.md"] ?? "",
    oldRoutines: files["routines.json"] ? read("routines.json", (t) => JSON.parse(t) as OldRoutine[]) : [],
    pictures: files["pictures.json"] ? read("pictures.json", (t) => JSON.parse(t) as Picture[]) : [],
    ...(files["you.json"] ? { me: read("you.json", (t) => JSON.parse(t) as Me) } : {}),
    ...(files["database.json"] ? { database: read("database.json", (t) => JSON.parse(t) as Database) } : {}),
    connections: files["connections.json"] ? read("connections.json", (t) => JSON.parse(t) as Connection[]) : [],
    guides: files["guides.json"] ? read("guides.json", (t) => JSON.parse(t) as Guide[]) : [],
    employees: all("employees", ".md", (t, id) => {
      const { fields: f, body } = parseCard(t);
      return { id, name: f.name || id, role: f.role ?? "", color: f.color || "blue", shape: f.shape || "box", instructions: body, ...(f.level === "manager" ? { leads: true } : {}), ...(/^(off|no|false)$/i.test(f.internet ?? "") ? { offline: true } : {}), ...(/^(on|yes|true)$/i.test(f.visuals ?? "") ? { draws: true } : {}), ...(f["reports to"] ? { manager: f["reports to"] } : {}) };
    }),
    jobs: all("jobs", ".json", (t, id) => ({ autonomy: "review" as const, maxCostUsd: 0.75, ...fromSteps(JSON.parse(t)), id } as Job)),
    rules: all("rules", ".json", (t) => JSON.parse(t) as Rule).sort((a, b) => a.number - b.number),
    posts: all("forum", ".json", (t, id) => toMessages({ ...JSON.parse(t), id })).flat().sort((a, b) => b.at.localeCompare(a.at)),
    plans: all("plans", ".json", (t) => JSON.parse(t) as Plan).sort((a, b) => b.at.localeCompare(a.at)),
    runs: all("runs", ".json", (t) => fromSteps(JSON.parse(t)) as Run).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  };
}

export const rulesFor = (c: Company, employee: string) =>
  c.rules.filter((r) => r.status === "active" && (r.appliesTo === "everyone" || r.appliesTo.includes(employee)));

export type Chart = Pick<Company, "structure" | "coordinator" | "director"> & { employees: { id: string; leads?: boolean; manager?: string }[] };
/** The coordinator, and the director above, when the team really has them. */
function top(c: Chart) {
  const ids = c.employees.map((e) => e.id);
  const { coordinator: lead, director } = c;
  if (c.structure === "coordinator" && lead && ids.includes(lead)) return { lead };
  if (c.structure === "director" && lead && director && lead !== director && ids.includes(lead) && ids.includes(director)) return { lead, director };
  return {};
}
/** Who coordinates the team, if there is a coordinator. */
export const coordinatorOf = (c: Chart) => top(c).lead;
/** Who is working on it right now. */
export const atWork = (r: Run) => r.checking ?? r.employee;
/** Who each employee reports to: "you", or the id of whoever leads them. A manager who isn't there or no longer leads doesn't count. */
export function bosses(c: Chart): Record<string, string> {
  const { lead, director } = top(c);
  const usual = lead ?? "you";
  const chosen = (id: string) => {
    if (id === lead || id === director) return;
    const { manager } = c.employees.find((e) => e.id === id)!;
    return manager === lead || c.employees.some((e) => e.id === manager && e.leads) ? manager : undefined;
  };
  return Object.fromEntries(c.employees.map(({ id }) => {
    if (id === director) return [id, "you"];
    if (id === lead) return [id, director ?? "you"];
    // Two people can't lead each other, not even through somebody else.
    const seen: string[] = [];
    for (let up = chosen(id); up && !seen.includes(up); up = chosen(up)) seen.push(up);
    return [id, seen.length && !seen.includes(id) ? seen[0] : usual];
  }));
}
/** The people right below someone. */
export const reports = (c: Chart, id: string) => { const all = bosses(c); return c.employees.map((e) => e.id).filter((e) => all[e] === id); };
/** Everyone below someone, on any level. */
export const below = (c: Chart, id: string): string[] => reports(c, id).flatMap((x) => [x, ...below(c, x)]);
/** How many levels the chart has under the person. */
export const levels = (c: Chart, from = "you"): number => Math.max(0, ...reports(c, from).map((x) => 1 + levels(c, x)));

/** The lines of the org chart, from the top. "you" is the person. */
export function links(c: Chart): [string, string][] {
  const lines = (from: string): [string, string][] => { const under = reports(c, from); return [...under.map((i): [string, string] => [from, i]), ...under.flatMap(lines)]; };
  if (c.structure !== "open") return lines("you");
  const free = reports(c, "you");
  return [...lines("you"), ...free.flatMap((a, n) => free.slice(n + 1).map((b): [string, string] => [a, b]))];
}
export const canTalk = (c: Chart, a: string, b: string) =>
  links(c).some(([x, y]) => (x === a && y === b) || (x === b && y === a));
/** Everyone who leads others: the coordinator, the director and the managers. */
export const leaders = (c: Chart) => { const { lead, director } = top(c); return c.employees.filter((e) => e.leads || e.id === lead || e.id === director).map((e) => e.id); };

// ---- Managers have no jobs. Planning, giving out work and checking it is what they are there for.

/** The part of a company that changes when people move in the chart. */
export type Group = Pick<Company, "structure" | "coordinator" | "director" | "employees" | "jobs">;
/** What lets a leader start: by a routine, when the person asks, or when a colleague gives them work. It's kept like a job, but isn't shown as one. */
export const leadJob = (e: { id: string }): Omit<Job, "id"> => ({
  title: tr`Lead the team`, employee: e.id, autonomy: "auto", maxCostUsd: 0.5,
  instructions: tr`If you were asked for something, decide who on your team does which part. If nobody asked for anything, decide what matters most for your team today, using what is already done. Give each person a clear piece of work and ask them to report back. Then check what they bring, and deliver one complete result.`,
});
/** These names are what the app itself gives, also in a language that was chosen before. */
const standing = (j: Job) => /^(plan the day|lead the team|planejar o dia|liderar a equipe|planificar el día|liderar el equipo|planifier la journée|diriger l’équipe|den tag planen|das team leiten)$/i.test(j.title) || [tr`Plan the day`, tr`Lead the team`].includes(j.title);
/** How a leader plans. Older companies, and other languages, have their own name for it. */
export const planOf = (c: Pick<Company, "jobs">, id: string) => {
  const mine = c.jobs.filter((j) => j.employee === id);
  return mine.find(standing) ?? mine.find((j) => /plan/i.test(j.title)) ?? mine[0];
};
const newLeaders = (before: Group, after: Group) => { const was = leaders(before); return leaders(after).filter((id) => !was.includes(id)); };
/** The people who start to lead and still have jobs, with those jobs. */
export const handOver = (before: Group, after: Group) =>
  newLeaders(before, after).map((id) => ({ id, jobs: after.jobs.filter((j) => j.employee === id && !standing(j)) })).filter((x) => x.jobs.length);
/** Puts the jobs in order after people moved. "takes" says who gets the jobs of each new leader. Without it they stay where they are, so nothing gets lost. */
export function settle(before: Group, after: Group, takes: Record<string, string> = {}): Group {
  const now = leaders(after);
  const was = leaders(before).filter((id) => !now.includes(id));
  // Who stops leading doesn't need the way to start leading, unless the person changed it.
  let jobs = after.jobs.filter((j) => !(was.includes(j.employee) && j.instructions === leadJob({ id: j.employee }).instructions && !j.schedule?.on));
  for (const { id } of handOver(before, after)) {
    if (after.employees.some((e) => e.id === takes[id]) && !now.includes(takes[id])) jobs = jobs.map((j) => (j.employee === id && !standing(j) ? { ...j, employee: takes[id] } : j));
  }
  for (const id of now) {
    const mine = jobs.filter((j) => j.employee === id);
    if (newLeaders(before, after).includes(id) ? !mine.some(standing) : !mine.length) jobs = [...jobs, { ...leadJob({ id }), id: slug("Lead the team", ["forum", ...jobs.map((j) => j.id)]) }];
  }
  return { ...after, jobs };
}
/** If someone can be put under someone else. The coordinator and the director have their place because of the structure. */
export function canMove(c: Chart, id: string, boss: string) {
  const { lead, director } = top(c);
  return id !== boss && id !== lead && id !== director && boss !== director && !(boss === "you" && lead) && bosses(c)[id] !== boss && !below(c, id).includes(boss);
}
/** Puts someone under someone else, who becomes a manager if they weren't one. */
export function moveUnder<T extends Group>(c: T, id: string, boss: string): T {
  const lead = leaders(c);
  return { ...c, employees: c.employees.map((e) => (e.id === id ? { ...e, manager: boss === "you" || boss === top(c).lead ? undefined : boss } : e.id === boss && !lead.includes(boss) ? { ...e, leads: true } : e)) };
}

/** Which AI an employee should use for this work. The report that joins everyone's work is worth the better one. The server looks for another one when it isn't connected. What comes out of the database or a connected tool never goes to DeepSeek. */
export function aiFor(c: Company, employee: string, work: Pick<Run, "data" | "uses" | "closes"> = {}): Ai {
  const ai = work.closes || leaders(c).includes(employee) || c.employees.find((e) => e.id === employee)?.draws ? c.leadAi : c.ai;
  // What the person reads in the end is worth the strongest one.
  if (work.closes && ai === "claude") return "opus";
  return isPrivate(work) && ai === "deepseek" ? (c.leadAi === "chatgpt" ? "chatgpt" : "claude") : ai;
}

export function clock(timezone: string, date: Date) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: timezone, hourCycle: "h23", weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).formatToParts(date).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, weekday: DAYS.indexOf(p.weekday) };
}

/** The moment when it's this day and time in a time zone. */
export function moment(timezone: string, day: string, time: string) {
  const wanted = Date.parse(`${day}T${time}:00Z`);
  const shown = (at: number) => { const c = clock(timezone, new Date(at)); return Date.parse(`${c.day}T${c.time}:00Z`); };
  // The second round is for days when the clock changes.
  let at = wanted - (shown(wanted) - wanted);
  at += wanted - shown(at);
  return new Date(at);
}
/** How long after its time a routine can still start, in minutes. */
export const LATE = 10;
export type Turn = { job: Job; slot: string; at: Date; day: string; state: "next" | "skipped" | "waits" | "missed" | "ran"; run?: Run };
/** Every time a routine starts, from the beginning of today to the same day next week, in order. */
export function turns(c: Company, now: Date, days = 7): Turn[] {
  const all: Turn[] = [];
  const today = Date.parse(`${clock(c.timezone, now).day}T12:00:00Z`);
  for (let n = 0; n < days; n++) {
    const noon = new Date(today + n * 86_400_000), day = noon.toISOString().slice(0, 10);
    for (const job of c.jobs) {
      const s = job.schedule;
      if (!s?.on || job.ask || !s.days.includes(noon.getUTCDay())) continue;
      const slot = `${day} ${s.time}`, at = moment(c.timezone, day, s.time);
      const run = c.runs.find((r) => r.job === job.id && r.trigger.slot === slot);
      const over = +now > +at + (LATE + 1) * 60_000;
      // It can't have missed a time from before it existed.
      if (over && !run && !s.skip?.includes(slot) && !(s.since && s.since < at.toISOString())) continue;
      all.push({ job, slot, at, day, run, state: run ? "ran" : s.skip?.includes(slot) ? "skipped" : over ? "missed" : missing(c, job).length ? "waits" : "next" });
    }
  }
  return all.sort((a, b) => +a.at - +b.at);
}

/** The most one round of planning can cost, in US$. */
export const PLAN_COST = 0.2;
export const costOf = (run: Run) => run.costs.reduce((sum, c) => sum + c.usd, 0);
/** With `reserve`, work in progress counts as its full limit, so the day can never be overspent. */
export function spentToday(c: Company, now = new Date(), reserve = true) {
  const today = clock(c.timezone, now).day;
  const spent = (costs: { at: string; usd: number }[]) => costs.reduce((s, x) => s + (clock(c.timezone, new Date(x.at)).day === today ? x.usd : 0), 0);
  return c.runs.reduce((sum, r) => sum + (reserve && r.status === "working" ? r.maxCostUsd : 0) + spent(r.costs), 0)
    + c.plans.reduce((sum, p) => sum + (reserve && p.status === "working" ? PLAN_COST : 0) + spent(p.costs), 0);
}
export const overLimit = (c: Company, run: Pick<Run, "maxCostUsd">, now = new Date()) =>
  spentToday(c, now) + run.maxCostUsd > c.dailyLimitUsd + 1e-9;

/** Everything that needs the person, oldest first. */
export function inbox(c: Company) {
  return [
    // While the person decides about a plan for a new version, the old one doesn't ask for a yes too.
    ...c.runs.filter((r) => r.status === "waiting" && !(r.waiting?.kind === "review" && c.plans.some((p) => p.about?.run === r.id && (p.status === "working" || p.status === "ready")))).map((run) => ({ at: run.waiting!.at, id: run.id, run, rule: undefined, plan: undefined })),
    ...c.plans.filter((p) => p.status === "ready").map((plan) => ({ at: plan.talk.at(-1)?.at ?? plan.at, id: `plan-${plan.id}`, plan, run: undefined, rule: undefined })),
    ...c.rules.filter((r) => r.status === "proposed").map((rule) => ({ at: rule.at, id: `rule-${rule.number}`, rule, run: undefined, plan: undefined })),
  ].sort((a, b) => a.at.localeCompare(b.at));
}

/** Finished work the person hasn't opened yet, newest first. */
export const toRead = (c: Company) => c.runs.filter((r) => r.unread && isResult(c, r));

/** Who asked was a colleague, or another line of the plan builds on it. So the result goes there, and not to the person. */
export const forColleague = (c: Company, run: Run) => {
  const t = askedFor(c, run).trigger;
  return (t.by === "employee" && !!t.reportBack) || (!!t.line && !!c.plans.find((p) => p.id === t.plan)?.lines.some((l) => needs(l).includes(t.line!) && !l.removed));
};
/** Who hears what the person thinks of a result: whoever leads everyone, because the person can't know who has to do what. Undefined when nobody does, or when the work isn't a result yet. Then it goes to whoever did it. */
export function hearsAbout(c: Company, run: Run): string | undefined {
  const lead = coordinatorOf(c);
  const there = (run.status === "done" && isResult(c, run) && !run.published) || (run.status === "waiting" && run.waiting?.kind === "review" && !forColleague(c, run));
  return there && lead && below(c, lead).length ? lead : undefined;
}
const ended = (r: Run) => !["next", "working", "waiting"].includes(r.status);
/** One request gives one result: the last version. Plans, parts and earlier versions are on the board, and under "See how it was done". */
export function isResult(c: Company, run: Run): boolean {
  if (run.kind !== "job" || !(run.status === "done" || run.status === "failed") || forColleague(c, run)) return false;
  const led = c.runs.filter((r) => r.trigger.run === run.id && r.kind === "job");
  // When nobody below could deliver, what is there is all there is.
  return !led.length || (!led.some((r) => r.trigger.wrapUp || !ended(r)) && led.some((r) => outcome(c, r)?.status === "failed"));
}
/** Everyone's work for the same request, oldest first. */
export const partsOf = (c: Company, run: Run) => { const root = rootOf(c, run).id; return c.runs.filter((r) => r.kind === "job" && rootOf(c, r).id === root).toReversed(); };

const URL_IN = /https?:\/\/[^\s<>()\]]+/;
export const siteOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; } };
/** The text without the list of links some work ends with, and the links on their own. A single link in the text stays where it is. */
export function tidy(text: string, sources: Source[] = []): { text: string; sources: Source[] } {
  const lines = text.trimEnd().split("\n");
  let i = lines.length;
  while (i > 0 && (!lines[i - 1].trim() || /^\s*([-*+]|\d+[.)])?\s*(\[[^\]]*\]\(|\W*https?:)/.test(lines[i - 1]) || (/^\s*([-*+]|\d+[.)])\s/.test(lines[i - 1]) && URL_IN.test(lines[i - 1])))) i--;
  const label = lines[i - 1]?.trim() ?? "";
  const found = lines.slice(i).filter((l) => URL_IN.test(l));
  let all = sources;
  // Only a list under its own small title, such as "Sources:", is a list of sources.
  if (found.length && i > 1 && label.length < 80 && /^(#{1,6}\s|\*\*.*\*\*:?$|_.*_:?$)|:$/.test(label)) {
    text = lines.slice(0, i - 1).join("\n").trimEnd().replace(/\n+(-{3,}|\*{3,})$/, "");
    all = [...sources, ...found.flatMap((l) => {
      const link = l.match(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/);
      const url = link?.[2] ?? l.match(URL_IN)![0].replace(/[.,;:]+$/, "");
      const title = link?.[1] ?? l.replace(URL_IN, "").replace(/^\s*([-*+]|\d+[.)])/, "").replace(/[*_`<>()[\]]/g, "").trim().replace(/[:–—-]+$/, "").trim();
      return [{ url, title: /https?:/.test(title) ? "" : title }];
    })];
  }
  const seen = new Set<string>();
  return { text, sources: all.filter((s) => /^https?:\/\//.test(s.url) && !seen.has(s.url) && seen.add(s.url)).slice(0, 40) };
}
/** What there is to read of a piece of work, and the pages it used without linking them where they matter. Work from older versions of the app gets the same treatment. */
export const workOf = (run: Run) => {
  const { text, sources } = tidy(run.result ?? run.draft, run.sources), linked = linksIn(text).map((s) => s.url);
  return { text, sources: sources.filter((s) => !linked.includes(s.url)) };
};
/** The same for places that show no formatting, such as an email program: links with their address behind them, and the sources at the end. */
export const plain = ({ text, sources }: ReturnType<typeof tidy>) => [
  withTables(text).replace(/!\[([^\]]+)\]\(visual:[^)]*\)/g, `[${tr`Picture: $1. Open it in the app.`}]`).replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, "$1 ($2)").replace(/^#{1,6}\s+/gm, "").replace(/\*\*([^*\n]+)\*\*/g, "$1"),
  ...(sources.length ? [`${tr`Sources`}\n${sources.map((s) => `- ${s.title || siteOf(s.url)}: ${s.url}`).join("\n")}`] : []),
].join("\n\n");

/** What a piece of work is about: its first heading, or the job's name. */
export function headline(run: Run) {
  const heading = (run.result ?? run.draft).match(/^#{1,3}\s+(.+)$/m)?.[1].replace(/[*_`]|\[([^\]]*)\]\([^)]*\)/g, "$1").trim();
  return heading || run.title;
}
/** The work that started it all, when work led to other work. */
export function rootOf(c: Company, run: Run): Run {
  let top = run;
  for (let n = 0; n < 20; n++) {
    const above = top.trigger.run && c.runs.find((r) => r.id === top.trigger.run);
    if (!above) break;
    top = above;
  }
  return top;
}
/** Who gave this work: for a part of a plan, whoever wrote the plan. The person only said yes to it. */
export const askerOf = (c: Pick<Company, "plans">, run: Run): string => (run.trigger.plan && c.plans.find((p) => p.id === run.trigger.plan)?.by) || run.trigger.employee || "you";
/** The way down the org chart from one person to somebody below them, line by line. */
export function wayDown(c: Chart, from: string, to: string): [string, string][] {
  const up = bosses(c), way: [string, string][] = [];
  for (let id = to; id !== from; id = up[id]) {
    if (!up[id] || up[id] === "you" && from !== "you" || way.length > 20) return [[from, to]];
    way.unshift([up[id], id]);
  }
  return way;
}
/** What can't go on when the team changes like this: the work of everyone who moves, leaves, or starts or stops leading, and what others do for them. */
export function stopsWith(c: Company, after: Group): { people: string[]; runs: Run[]; plans: Plan[] } {
  const was = bosses(c), is = bosses(after), led = leaders(c), leads = leaders(after);
  const ids = c.employees.map((e) => e.id);
  const left = ids.filter((id) => !after.employees.some((e) => e.id === id));
  // Results for them would have nowhere to go.
  const lost = ids.filter((id) => left.includes(id) || (led.includes(id) && !leads.includes(id)));
  const people = ids.filter((id) => lost.includes(id) || was[id] !== is[id] || led.includes(id) !== leads.includes(id));
  const askers = (r: Run) => { const all: string[] = []; for (let up: Run | undefined = r, n = 0; up && n < 20; n++) { if (up !== r) all.push(up.employee); up = up.trigger.run ? c.runs.find((x) => x.id === up!.trigger.run) : undefined; } return all; };
  // What is ready and only waits for the person stays, unless there is nobody left to go on with it.
  const runs = !people.length ? [] : c.runs.filter((r) => (r.status === "waiting" ? left.includes(r.employee) || askers(r).some((id) => lost.includes(id))
    : ["next", "working"].includes(r.status) && [r.employee, atWork(r), ...askers(r)].some((id) => people.includes(id))));
  return { people, runs, plans: c.plans.filter((p) => p.status === "working" && people.includes(p.by)) };
}
/** The work someone was asked for, also when this run is about checking what their team brought. */
export function askedFor(c: Company, run: Run): Run {
  const up = run.trigger.wrapUp && c.runs.find((r) => r.id === run.trigger.run);
  return up ? askedFor(c, up) : run;
}
/** What came out of a piece of work, after everyone below brought their part. Undefined while somebody is still working on it. */
export function outcome(c: Company, run: Run): Run | undefined {
  if (["next", "working", "waiting"].includes(run.status)) return;
  const checked = c.runs.find((r) => r.trigger.wrapUp && r.trigger.run === run.id);
  if (checked) return outcome(c, checked);
  return c.runs.every((r) => !(r.trigger.reportBack && r.trigger.run === run.id) || outcome(c, r)) ? run : undefined;
}
/** What this job usually costs, with all the work it led to, from its last three finished runs. */
export function usualCost(c: Company, job: Job) {
  const past = c.runs.filter((r) => r.job === job.id && r.status === "done" && !r.onPlan && !r.trigger.run && r.went).slice(0, 3);
  return past.length ? past.reduce((s, r) => s + costOfAll(c, r), 0) / past.length : undefined;
}
/** The cost of a piece of work and everything it led to. */
export const costOfAll = (c: Company, run: Run) => c.runs.filter((r) => rootOf(c, r).id === run.id).reduce((s, r) => s + costOf(r), 0);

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
