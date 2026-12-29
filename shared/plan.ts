// A plan: what the team will do, written by whoever leads it. Nothing in it starts before the person says yes.
import { costOf, moment, needs, outcome, partsOf, usualCost, type Company, type Plan, type PlanLine, type Run } from "./model.ts";

/** What a plan is for when the person writes nothing. */
export const ANY_GOAL = "What matters most now";

/** What a line will probably cost each time. "guess" when nobody did this job before. */
export function lineCost(c: Company, line: PlanLine): { usd: number; guess: boolean } {
  const job = c.jobs.find((j) => j.id === line.job);
  const known = job && usualCost(c, job);
  if (known !== undefined) return { usd: known, guess: false };
  const theirs = c.runs.filter((r) => r.employee === line.employee && r.status === "done" && costOf(r) > 0).slice(0, 5);
  return { usd: theirs.length ? theirs.reduce((s, r) => s + costOf(r), 0) / theirs.length : 0.15, guess: true };
}
/** What happens once, and what repeats, for each week. */
export const planCost = (c: Company, plan: Plan) => {
  const sum = (repeats: boolean) => linesOf(plan).filter((l) => l.repeats === repeats).reduce((s, l) => s + lineCost(c, l).usd * (repeats ? l.days.length : 1), 0);
  return { once: sum(false), weekly: sum(true) };
};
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
  return lost ? { is: "blocked", after: lost.l } : { is: "later", ...(open.length ? { after: open[0].l } : {}) };
}
/** What happens once starts as soon as the work it builds on is there. Only a line with a certain day also waits for that. */
export const isDue = (c: Company, plan: Plan, line: PlanLine, now: Date) => {
  if (line.repeats) return false;
  const s = lineState(c, plan, line);
  return s.is === "later" && !s.after && (!line.day || moment(c.timezone, line.day, line.time) <= now);
};
/** How far a plan is. What repeats has no end, so it doesn't count. */
export function progress(c: Company, plan: Plan) {
  const once = linesOf(plan).filter((l) => !l.repeats).map((l) => lineState(c, plan, l).is);
  return { done: once.filter((s) => s === "done").length, all: once.length, left: once.filter((s) => s === "later" || s === "blocked").length, routines: linesOf(plan).length - once.length };
}
