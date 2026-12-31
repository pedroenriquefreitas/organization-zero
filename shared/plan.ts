// A plan: what the team will do, written by whoever leads it. Nothing in it starts before the person says yes.
import { later } from "./language.ts";
import { costOf, moment, needs, outcome, partsOf, rootOf, usualCost, type Company, type Plan, type PlanLine, type Run } from "./model.ts";

/** What a plan is for when the person writes nothing. */
export const ANY_GOAL = later`What matters most now`;

/** What a line will probably cost each time. "guess" when nobody did this job before. */
export function lineCost(c: Company, line: PlanLine, plan?: Plan): { usd: number; guess: boolean } {
  // The report at the end is written by the better AI, so what this job cost with the other one says too little.
  if (plan && (c.ai !== c.leadAi || c.leadAi === "claude") && closes(plan, line)) return { usd: Math.max(0.8, usual(c, line).usd), guess: true };
  return usual(c, line);
}
function usual(c: Company, line: PlanLine): { usd: number; guess: boolean } {
  const job = c.jobs.find((j) => j.id === line.job);
  const known = job && usualCost(c, job);
  if (known !== undefined) return { usd: known, guess: false };
  const theirs = c.runs.filter((r) => r.employee === line.employee && r.status === "done" && costOf(r) > 0).slice(0, 5);
  return { usd: theirs.length ? theirs.reduce((s, r) => s + costOf(r), 0) / theirs.length : 0.3, guess: true };
}
/** What happens once, and what repeats, for each week. */
export const planCost = (c: Company, plan: Plan) => {
  const sum = (repeats: boolean) => linesOf(plan).filter((l) => l.repeats === repeats).reduce((s, l) => s + lineCost(c, l, plan).usd * (repeats ? l.days.length : 1), 0);
  return { once: sum(false), weekly: sum(true) };
};
/** About how many minutes until everything that happens once is done: the longest way through the plan, because the rest happens at the same time. */
export function planMinutes(c: Company, plan: Plan): number {
  const once = linesOf(plan).filter((l) => !l.repeats && !l.day);
  const took = (l: PlanLine) => {
    const past = c.runs.filter((r) => r.employee === l.employee && r.job === l.job && r.status === "done" && r.startedAt && r.finishedAt && !!r.closes === closes(plan, l) && !r.talk.length).slice(0, 3).map((r) => (+new Date(r.finishedAt!) - +new Date(r.startedAt!)) / 60_000);
    return past.length ? past.reduce((a, b) => a + b, 0) / past.length : closes(plan, l) ? 10 : 5;
  };
  const until = (l: PlanLine): number => took(l) + Math.max(0, ...before(plan, l).map(until));
  // One person does one thing at a time.
  const each = once.map((l) => once.filter((x) => x.employee === l.employee).reduce((sum, x) => sum + took(x), 0));
  return once.length ? Math.max(1, ...once.map(until), ...each) : 0;
}
export const linesOf = (plan: Plan) => plan.lines.filter((l) => !l.removed);
/** The lines this one builds on, that are still in the plan. */
export const before = (plan: Plan, line: PlanLine) => linesOf(plan).filter((l) => needs(line).includes(l.id) && !l.repeats);
/** This line, or one it builds on, builds on the other. So the other can't also wait for this one. */
export const leadsTo = (plan: Plan, line: PlanLine, other: string): boolean => line.id === other || before(plan, line).some((l) => leadsTo(plan, l, other));

/** The latest time this line was done, or is being done. */
export const runOf = (c: Company, plan: Plan, line: PlanLine): Run | undefined => c.runs.find((r) => r.trigger.plan === plan.id && r.trigger.line === line.id && !r.trigger.run);
export type LineState = { is: "routine" | "off" | "next" | "working" | "asks" | "done" | "failed" | "stopped" | "problem" | "ended" | "blocked" | "later"; /** The piece of work to open. */ run?: Run; /** The line this one waits for. */ after?: PlanLine };
export function lineState(c: Company, plan: Plan, line: PlanLine): LineState {
  if (line.repeats) return { is: c.jobs.find((j) => j.id === line.job)?.schedule?.on ? "routine" : "off" };
  const run = runOf(c, plan, line);
  if (run) {
    const end = outcome(c, run);
    if (end) return { is: end.status as "done", run: end };
    const parts = partsOf(c, run);
    const asks = parts.find((r) => r.status === "waiting");
    return asks ? { is: "asks", run: asks } : { is: parts.some((r) => r.status === "working") ? "working" : "next", run };
  }
  if (line.run) return { is: "done" }; // Its record is too old to be kept.
  if (line.problem) return { is: "problem" };
  if (plan.endedAt) return { is: "ended" };
  const open = before(plan, line).map((l) => ({ l, is: lineState(c, plan, l).is })).filter((x) => x.is !== "done");
  const lost = open.find((x) => ["failed", "stopped", "problem", "blocked"].includes(x.is));
  // One piece that failed doesn't cost the person everything else: with something in hand, the work goes on without it. After a stop, the person decides.
  if (lost && open.length < before(plan, line).length && !open.some((x) => ["stopped", "problem"].includes(x.is))) {
    const waits = open.find((x) => !["failed", "blocked"].includes(x.is));
    return { is: "later", ...(waits ? { after: waits.l } : {}) };
  }
  return lost ? { is: "blocked", after: lost.l } : { is: "later", ...(open.length ? { after: open[0].l } : {}) };
}
/** The line that joins the work of others into what the person reads: it builds on something, and nothing builds on it. */
export const closes = (plan: Plan, line: PlanLine) => !line.repeats && (before(plan, line).length > 0 || (!!plan.about?.closes && renews(plan, line))) && !linesOf(plan).some((l) => needs(l).includes(line.id));
/** The line that delivers the new version of the report the person gave feedback on: the last one that nothing builds on. */
export const renews = (plan: Plan, line: PlanLine) => !!plan.about && linesOf(plan).findLast((l) => !l.repeats && !linesOf(plan).some((x) => needs(x).includes(l.id)))?.id === line.id;
/** What the person wants from a plan, for whoever works on it. */
export function wish(plan: Plan): string {
  const a = plan.about;
  return a ? `They asked for this before:\n${a.asked}\n\nThey got “${a.title}”, read it, and now say${a.piece ? ` about part ${a.piece.n}, “${a.piece.title}”` : ""}:\n${plan.goal}\n\nSo they want a complete new version of it that does what they say now, and keeps what they didn't object to.` : plan.goal;
}
/** Nothing in this plan will start or go on by itself anymore. */
export const settled = (c: Company, plan: Plan) => !linesOf(plan).some((l) => ["next", "working", "asks", "later", "problem", "blocked"].includes(lineState(c, plan, l).is));

export type Helper = { id: string; /** Their last version. */ run?: Run; searches: number; pages: number; /** What a leader did around the work of others. */ also?: "planned" | "checked" | "both" };
/** All the work that is in a result, also from the parts of the plan it builds on and from the version before it, in the order it started. And what leaders did around it. */
export function workBehind(c: Company, run: Run) {
  const runs = new Map<string, Run>(), leads = new Map<string, Set<string>>();
  const did = (id: string, what: string) => leads.set(id, (leads.get(id) ?? new Set()).add(what));
  const visit = (r: Run) => {
    if (runs.has(r.id)) return;
    for (const p of partsOf(c, r)) if (p.status === "done" || p.id === run.id) { runs.set(p.id, p); if (p.review) did(p.review.by, "checked"); }
    runs.set(r.id, r);
    const { plan: id, line: at } = rootOf(c, r).trigger;
    const plan = c.plans.find((p) => p.id === id), line = plan?.lines.find((l) => l.id === at);
    if (!plan || !line) return;
    did(plan.by, "planned");
    const old = plan.about && c.runs.find((x) => x.id === plan.about!.run);
    if (old) visit(old);
    for (const l of before(plan, line)) { const s = lineState(c, plan, l); if (s.is === "done" && s.run) visit(s.run); }
  };
  visit(run);
  return { all: [...runs.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt)), leads };
}
/** Everyone whose work is in a result. */
export function teamBehind(c: Company, run: Run): Helper[] {
  const { all, leads } = workBehind(c, run);
  const people = [...new Set([...all.map((r) => r.employee), ...leads.keys()])];
  return people.map((id) => {
    const mine = all.filter((r) => r.employee === id), looked = mine.flatMap((r) => r.activity), also = leads.get(id);
    return { id, run: mine.at(-1), searches: looked.filter((a) => a.kind === "search").length, pages: new Set(looked.filter((a) => a.kind === "read").map((a) => a.text)).size,
      ...(also ? { also: also.size > 1 ? "both" as const : [...also][0] as "planned" } : {}) };
  });
}
/** What happens once starts as soon as the work it builds on is there. Only a line with a certain day also waits for that. */
export const isDue = (c: Company, plan: Plan, line: PlanLine, now: Date) => {
  if (line.repeats || line.gaps?.open) return false;
  const s = lineState(c, plan, line);
  return s.is === "later" && !s.after && (!line.day || moment(c.timezone, line.day, line.time) <= now);
};
/** What each person on the team is told about the whole, so they can judge what matters in their part. */
export const purpose = (plan: Plan) => [aims(plan), answersOf(plan)].filter(Boolean).join("\n\n");
/** What the person answered before the start, and what is only assumed. */
export function answersOf(plan: Plan) {
  const all = plan.questions ?? [], said = all.filter((q) => q.answer), open = all.filter((q) => !q.answer);
  return [said.length && `The person was asked, and answered:\n${said.map((q) => `- ${q.ask} ${q.answer}`).join("\n")}`, open.length && `They left these open, so this is assumed, and nobody knows if it's true:\n${open.map((q) => `- ${q.ask} ${q.assume}`).join("\n")}`, plan.extra && `They also want you to know:\n${plan.extra}`].filter(Boolean).join("\n");
}
const aims = (plan: Plan) => (plan.aim ? `What all of this is for: ${plan.aim}${plan.good?.length ? `\nThe result at the end is only good if:\n${plan.good.map((g) => `- ${g}`).join("\n")}` : ""}` : "");
/** How far a plan is. What repeats has no end, so it doesn't count. */
export function progress(c: Company, plan: Plan) {
  const once = linesOf(plan).filter((l) => !l.repeats).map((l) => lineState(c, plan, l).is);
  return { done: once.filter((s) => s === "done").length, all: once.length, left: once.filter((s) => s === "later" || s === "blocked").length, routines: linesOf(plan).length - once.length };
}
