// Proposing a team from the results somebody wants. The answer comes from the app's own AI, or from
// the person's own Claude or ChatGPT as pasted text. Both have the same format, and go through the same checks.
import { tr } from "../shared/language.ts";
import {
  below, COLORS, DAYS, handOver, leaders, planOf, reports, settle, SHAPES, slug, titleFrom,
  type Ai, type Autonomy, type Draft, type Employee, type Group, type Job,
} from "../shared/model.ts";
import { serviceNamed, serviceOf, toolName } from "../shared/connections.ts";
import type { Ask, Brain } from "./agent.ts";
import { ready, Refused } from "./office.ts";

/** The team as it is now. It's empty for a new company. */
export type Now = Group & Pick<Draft, "rules"> & { /** Employees may read a database. */ database?: boolean; /** The tools that are connected. */ connections?: { id: string; name: string }[] };
/** A proposed team, complete, with what stayed the same. Nothing is saved yet. */
export type Proposal = Omit<Now, "database" | "connections"> & { /** A summary of the company, for a new one. */ about: string; why: string; /** What the team of a new company does first. */ first: string };
type Wish = { name: string; about: string; language: string; /** What the person wants, in their own words. */ wants: string; /** The AI that leads the team. */ ai?: Ai };

const MOST = { people: 20, jobs: 60, rules: 40 };
const text = { type: "string" };
const object = (properties: Record<string, object>) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });
const list = (items: object, description?: string) => ({ type: "array", items, ...(description ? { description } : {}) });
const schema = object({
  about: { ...text, description: "For a new company: what every employee must know about it, in three to eight sentences. Leave out who works there and what the person said about the team. Empty for a company that already has this text." },
  why: { ...text, description: "One or two plain sentences to the person: how this team brings the results they asked for." },
  first: { ...text, description: "For a new company: the first goal for the team, written as the person would say it to them. When they asked for one thing, it is that thing, with every detail they gave: amounts, dates, places, who it is for and what they will do with it. When they want several things or something regular, it is the one that helps them most to have first. Add nothing they didn't say. Empty for a company that already has a team." },
  employees: list(object({
    name: text, role: { ...text, description: "One to three words." },
    instructions: { ...text, description: 'Two or three sentences written to them ("You are ..."). Empty for someone who already works there and doesn\'t change.' },
    manager: { type: "boolean", description: "true for someone who leads other employees." },
    visuals: { type: "boolean", description: "true only for someone whose work is finished pictures, such as ads or posts with an image." },
    reportsTo: { ...text, description: "Name of the manager above them. Empty if they report to the coordinator." },
  }), "Everyone who is new or changes. Leave out who stays the same."),
  coordinator: { ...text, description: "Name of the employee who coordinates everyone. Empty to leave it as it is." },
  jobs: list(object({
    title: { ...text, description: "Two to five words." }, employee: { ...text, description: "Name of the employee who has it. Never a manager or the coordinator." },
    autonomy: { type: "string", enum: ["auto", "review", "prepare", "human"] },
    needsFromPerson: { ...text, description: "What the person must type to start it, as a short request. Empty if nothing." },
    instructions: { ...text, description: "What to do, in two to four plain sentences, as a person would tell a colleague. Empty for a job that already exists and only gets another employee." },
    tools: list(text, "Names of the tools this job reads, such as an email inbox, analytics or a database. Only tools the person named, or that are already connected. Such a job can't use the web. Usually empty."),
    routineDays: list({ type: "string", enum: DAYS }, "The days it starts by itself. Only if the person asked for something regular. Otherwise empty."),
    routineTime: { ...text, description: 'The time it starts by itself, like "08:00". Empty without a routine.' },
  }), "Every job that is new or changes. Leave out what stays the same."),
  rules: list(object({ text, employees: list(text, "Names of who follows it. Empty for everyone.") }), "New rules only."),
  leaving: list(text, "Names of employees the person no longer needs. Only if the person asked for that. Usually empty."),
  endingJobs: list(text, "Titles of jobs the person no longer wants. Only if the person asked for that. Usually empty."),
});

const connectedNames = (c: Now) => [...(c.database ? ["the company's database"] : []), ...(c.connections ?? []).filter((x) => serviceOf(x.id)?.kind !== "blog").map((x) => toolName(c, x.id))].join(", ");
const nameOf = (c: Pick<Group, "employees">, id?: string) => c.employees.find((e) => e.id === id)?.name ?? "";
/** The team in the same words the answer uses. */
function asText(c: Now) {
  const lead = leaders(c);
  return JSON.stringify({
    coordinator: c.structure === "coordinator" || c.structure === "director" ? nameOf(c, c.coordinator) : "",
    employees: c.employees.map((e) => ({ name: e.name, role: e.role, manager: !!e.leads, reportsTo: nameOf(c, e.manager), ...(e.offline ? { internet: false } : {}), ...(e.draws ? { visuals: true } : {}), instructions: e.instructions })),
    jobs: c.jobs.filter((j) => !(lead.includes(j.employee) && planOf(c, j.employee)?.id === j.id)).map((j) => ({ title: j.title, employee: nameOf(c, j.employee), instructions: j.instructions, tools: [...(j.data ? ["Database"] : []), ...(j.uses ?? []).map((id) => toolName(c, id))] })),
    rules: c.rules.map((r) => r.text),
  });
}

function guide(c: Now, w: Wish) {
  const exists = c.employees.length > 0;
  return [
    `Company: ${w.name || "not named yet"}${w.about ? `\nAbout the company:\n${w.about}` : ""}`,
    ...(exists ? [`The team now:\n${asText(c)}\n\nKeep these people and jobs, and write only what is new or changes. Use exactly the same names and titles for what exists. If one of them starts to lead others, give their jobs to someone else.`] : []),
    ...(w.wants ? [`What the person wants, in their own words. They may have said it out loud, so expect repetition and small mistakes:\n${w.wants}`] : []),
    `The person describes results, not employees. Work out who is needed to bring those results, and propose it. ${exists ? "Add as few people as possible." : "Take as few people as possible: usually three to six, and more only when there is clearly more work."} If they name a role or a structure, follow it.`,
    `${exists ? "" : "One employee is the coordinator, who talks to the person. "}Add a manager under the coordinator only when three or more people do related work, or when the person asks for one. The coordinator and the managers have no jobs: they plan, give work to their people and check it, and the app already takes care of that. Every other employee has one to three small jobs.`,
    `Give each new person a short human name that nobody else has, and a different first letter if possible. Every employee also gets the text about the company, so don't repeat it.`,
    `A job covers one thing and can use about four web searches. The employees can search the web, read public web pages and write text. They can't send messages, publish, pay or open files, so never propose a job that needs that. When a result needs it, let the employee prepare it for the person.`,
    `Employees can also read the person's own tools, such as an email inbox, analytics, error monitoring or a database. ${connectedNames(c) ? `Connected now: ${connectedNames(c)}.` : "None is connected yet."} When the person names another tool, use it anyway and put its name in "tools": the job waits until the person connects it. They can only read there, never answer or change anything. A job with tools can't use the web. When a result needs both, make two jobs, for two different employees if they are different work.`,
    `Autonomy: "auto" if a mistake is harmless, "review" if the result might be sent, published or acted on, "prepare" when the person should do the final part, "human" when only a person can do it.`,
    exists ? `Add a rule only if a new kind of mistake is possible.` : `Write three or four rules that prevent real mistakes in this company, each one short and easy to check.`,
    `Write everything in ${w.language}, but keep the names of the fields in English.`,
  ].join("\n\n");
}

/** Asks the AI for a team. The person sees and edits it before anything is saved. */
export async function suggestTeam(brain: Brain, now: Now, wish: Wish, live: Pick<Ask, "signal" | "onPartial"> = {}): Promise<Proposal> {
  const { value } = await brain({
    ai: ready(wish.ai ?? "claude"), effort: "low", maxCostUsd: 0.25, schema, ...live,
    system: "You help someone who isn't technical set up a small company where every employee is an AI agent. Keep everything simple and practical.",
    prompt: guide(now, wish),
  });
  return merge(now, value);
}

/** A text for the person's own Claude or ChatGPT. They talk about the team there, and bring the answer back. */
export const promptForOwnAi = (now: Now, wish: Wish) => [
  `Help me design a team of AI agents for my company. I'm not technical, so use simple words. I'll use the team in an app called Organization Zero.`,
  guide(now, wish),
  `First, ${wish.wants ? "read what I want" : "ask me what results I want"}. Then ask me what you still need to know, at most five short questions, one at a time. After that, show me the team as a short list and let me change it.`,
  `When I say it's good, answer with one code block that has only JSON, and nothing after it. Use exactly these fields, and fill in all of them:\n\n${EXAMPLE}`,
  `What the fields mean:\n${meaning(schema)}`,
].join("\n\n");
const EXAMPLE = `{
  "about": "", "why": "", "first": "",
  "employees": [{ "name": "", "role": "", "instructions": "", "manager": false, "reportsTo": "" }],
  "coordinator": "",
  "jobs": [{ "title": "", "employee": "", "autonomy": "review", "needsFromPerson": "", "instructions": "", "tools": [], "routineDays": [], "routineTime": "" }],
  "rules": [{ "text": "", "employees": [] }],
  "leaving": [], "endingJobs": []
}`;
function meaning(s: any, at = ""): string {
  return Object.entries<any>(s.properties).flatMap(([key, p]) => {
    const inside = p.items?.properties ? [meaning(p.items, `${key}.`)] : [];
    const what = [p.description, p.items?.enum && `Use ${p.items.enum.join(", ")}.`].filter(Boolean).join(" ");
    return [...(what ? [`- ${at}${key}: ${what}`] : []), ...inside];
  }).join("\n");
}

/** Finds the team in what the person pasted. */
export function readAnswer(pasted: string, now: Now): Proposal {
  const blocks = [...pasted.matchAll(/```[a-z]*\s*\n([\s\S]*?)```/gi)].map((m) => m[1]).reverse();
  for (const part of [...blocks, pasted.slice(pasted.indexOf("{"), pasted.lastIndexOf("}") + 1)]) {
    for (const t of [part, part.replace(/[“”]/g, '"')]) {
      let value: any;
      try { value = JSON.parse(t); } catch { continue; }
      if (Array.isArray(value?.employees) || Array.isArray(value?.jobs)) return merge(now, value);
    }
  }
  throw new Refused(/\{/.test(pasted) ? tr`The team in this text is cut off or damaged. Ask for the final code block again, and copy all of it.`
    : tr`There's no team in this text yet. Say in that chat that the team is good, and copy the code block it answers with.`);
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const items = (v: unknown, max: number, what: string): any[] => {
  if (!Array.isArray(v)) return [];
  if (v.length > max) throw new Refused(tr`This proposal has too many ${what}. The most is ${max}.`);
  return v.filter((x) => x);
};
const same = (a: string, b: unknown) => a.trim().toLowerCase() === str(b, 200).toLowerCase();

/** Finds the tools an answer names. One that isn't known keeps its own name, so the person can still connect it. */
export function toolIds(names: unknown[], now: Pick<Now, "connections">): string[] {
  const exact = (n: unknown) => now.connections?.find((x) => same(toolName(now, x.id), str(n, 200)))?.id;
  const ids = names.map((n) => exact(n) ?? str(n, 60).replace(/\s*\(.*\)$/, "").trim()).filter((n) => n && !/^(the )?(web|internet|google|google search|web search|browser|none|nenhuma?|ninguna?|aucune?|keine?|n\/a|forum|fórum|foro)$/i.test(n)).map((n) => {
    return now.connections?.find((x) => same(x.name, n))?.id ?? serviceNamed(n)?.id ?? slug(n);
  });
  // Public tools are there for everyone, and a blog can't be read.
  return [...new Set(ids)].filter((id) => !["open", "blog"].includes(serviceOf(id)?.kind ?? "")).slice(0, 6);
}

/** Puts an answer on top of the team as it is. Whatever the answer doesn't mention stays. Nothing in it is trusted: unknown fields are ignored, and the rest is checked. */
export function merge(now: Now, v: any): Proposal {
  const gone: unknown[] = items(v.leaving, MOST.people, tr`people`).map((n) => now.employees.find((e) => same(e.name, n))?.id).filter(Boolean);
  const left = now.employees.filter((e) => gone.includes(e.id));
  let employees: Employee[] = now.employees.filter((e) => !gone.includes(e.id));
  const find = (name: unknown) => employees.find((e) => same(e.name, name));
  const said = items(v.employees, MOST.people, tr`people`).filter((e) => str(e.name, 60));
  for (const e of said) {
    const old = find(e.name);
    if (old) {
      employees = employees.map((x) => (x === old ? { ...x, role: str(e.role, 80) || x.role, instructions: str(e.instructions, 4000) || x.instructions, leads: e.manager === true || undefined, ...(e.visuals === true ? { draws: true } : {}) } : x));
    } else {
      const n = employees.length;
      employees = [...employees, { id: slug(str(e.name, 60), [...now.employees, ...employees].map((x) => x.id)), name: str(e.name, 60), role: str(e.role, 80), instructions: str(e.instructions, 4000) || `You are ${str(e.name, 60)}.`,
        color: COLORS[n % 6], shape: SHAPES[n % 6], ...(e.manager === true ? { leads: true } : {}), ...(e.visuals === true ? { draws: true } : {}) }];
    }
  }
  if (!employees.length) throw new Refused(tr`There are no employees in this proposal.`);
  if (employees.length > MOST.people) throw new Refused(tr`A company can have ${MOST.people} people here.`);
  const boss = find(v.coordinator);
  const lost = [now.coordinator, now.director].some((id) => gone.includes(id));
  const shape: Pick<Group, "structure" | "coordinator" | "director"> = boss && !(now.structure === "director" && now.coordinator === boss.id && !lost) ? { structure: "coordinator", coordinator: boss.id, director: undefined }
    : lost && now.structure !== "open" ? { structure: "direct", coordinator: undefined, director: undefined }
      : { structure: now.structure, coordinator: now.coordinator, director: now.director };
  // The coordinator is one because of the structure, not because of a mark on the person.
  employees = employees.map((e) => {
    const x = said.find((x) => same(e.name, x.name));
    const above = x ? find(x.reportsTo) : undefined;
    const manager = !x ? (gone.includes(e.manager) ? left.find((l) => l.id === e.manager)?.manager : e.manager) : above && above.id !== e.id && above.id !== shape.coordinator ? above.id : undefined;
    const leads = e.leads && !(shape.structure !== "direct" && e.id === shape.coordinator);
    return manager === e.manager && !!leads === !!e.leads ? e : { ...e, manager, leads: leads || undefined };
  });
  // Someone with people below them is a manager, even when the answer forgot to say so.
  const above = new Set(employees.map((e) => e.manager));
  employees = employees.map((e) => (above.has(e.id) && !e.leads && e.id !== shape.coordinator ? { ...e, leads: true } : e));

  const lead = leaders({ ...shape, employees });
  const ending = items(v.endingJobs, MOST.jobs, tr`jobs`);
  let jobs = now.jobs.filter((j) => !gone.includes(j.employee) && !ending.some((t) => same(j.title, t)));
  for (const j of items(v.jobs, MOST.jobs, tr`jobs`)) {
    const employee = find(j.employee)?.id;
    if (!employee || lead.includes(employee)) continue;
    const instructions = str(j.instructions, 8000);
    const old = now.jobs.find((x) => same(x.title, j.title));
    if (old && !instructions) { jobs = [...jobs.filter((x) => x.id !== old.id), { ...old, employee }]; continue; }
    if (!instructions) continue;
    const ask = str(j.needsFromPerson, 300);
    const days = items(j.routineDays, 7, tr`days`).map((d) => DAYS.indexOf(d)).filter((d) => d >= 0);
    const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(j.routineTime) ? j.routineTime as string : "";
    const named = toolIds([...(Array.isArray(j.tools) ? j.tools : []), ...(j.readsDatabase === true ? ["database"] : [])], now);
    const uses = named.filter((id) => id !== "database");
    const { ask: _, schedule: before, ...rest } = old ?? {} as Partial<Job>;
    const schedule = !ask && days.length && time ? { on: true, days: [...new Set(days)].sort(), time } : ask ? undefined : before;
    const job: Job = {
      maxCostUsd: 0.5, ...rest, id: old?.id ?? slug(str(j.title, 120) || titleFrom(instructions), ["forum", ...now.jobs.map((x) => x.id), ...jobs.map((x) => x.id)]), title: str(j.title, 120) || titleFrom(instructions), employee, instructions,
      autonomy: (["auto", "review", "prepare", "human"] as unknown[]).includes(j.autonomy) ? j.autonomy as Autonomy : "review",
      ...(ask ? { ask } : {}), ...(schedule ? { schedule } : {}), ...(named.length ? { data: named.includes("database") || undefined, uses: uses.length ? uses : undefined } : {}),
    };
    jobs = old ? [...jobs.filter((x) => x.id !== old.id), job] : [...jobs, job];
  }
  if (jobs.length > MOST.jobs) throw new Refused(tr`A company can have ${MOST.jobs} jobs here.`);
  const rules = [...now.rules.map((r) => (r.appliesTo === "everyone" ? r : { ...r, appliesTo: r.appliesTo.filter((x) => !gone.includes(x)) })).filter((r) => r.appliesTo.length)];
  for (const r of items(v.rules, MOST.rules, tr`rules`)) {
    if (!str(r.text, 1000) || rules.some((x) => same(x.text, r.text))) continue;
    const who = items(r.employees, MOST.people, tr`people`).map((n) => find(n)?.id).filter((x) => x !== undefined);
    rules.push({ text: str(r.text, 1000), appliesTo: who.length ? who : "everyone" });
  }
  const after: Group = { ...shape, employees, jobs };
  // A new manager's jobs go to somebody below, when the answer didn't say who takes them.
  const takes = Object.fromEntries(handOver(now, after).map(({ id }) => [id, [...reports(after, id), ...below(after, id), ...employees.map((e) => e.id)].find((x) => !lead.includes(x)) ?? ""]));
  return { ...settle(now, after, takes), rules, about: str(v.about, 5000), why: str(v.why, 600), first: str(v.first, 4000) };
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
    jobs: area("jobs", "rules").filter((j) => j.title).map((j) => ({ title: j.title, employee: j.employee, tools: Array.isArray(j.tools) ? j.tools : [] })),
    rules: area("rules", "\0").filter((r) => r.text).map((r) => r.text),
  };
}
