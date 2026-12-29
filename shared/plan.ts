// A plan: what the team will do, written by whoever leads it. Nothing in it starts before the person says yes.
import { costOf, moment, outcome, partsOf, usualCost, type Company, type Plan, type PlanLine, type Run } from "./model.ts";

/** What a plan is for when the person writes nothing. */
export const ANY_WEEK = "Plan my week";

/** What a line will probably cost each time. "guess" when nobody did this job before. */
export function lineCost(c: Company, line: PlanLine): { usd: number; guess: boolean } {
  const job = c.jobs.find((j) => j.id === line.job);
  const known = job && usualCost(c, job);
  if (known !== undefined) return { usd: known, guess: false };
  const theirs = c.runs.filter((r) => r.employee === line.employee && r.status === "done" && costOf(r) > 0).slice(0, 5);
  return { usd: theirs.length ? theirs.reduce((s, r) => s + costOf(r), 0) / theirs.length : 0.15, guess: true };
}
/** For the next seven days. */
export const planCost = (c: Company, plan: Plan) => linesOf(plan).reduce((s, l) => s + lineCost(c, l).usd * (l.repeats ? l.days.length : 1), 0);
export const linesOf = (plan: Plan) => plan.lines.filter((l) => !l.removed);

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
  const after = linesOf(plan).find((l) => l.id === line.after);
  const before = after && lineState(c, plan, after).is;
  return before && ["failed", "stopped", "problem", "blocked"].includes(before) ? { is: "blocked", after } : { is: "later", ...(before && before !== "done" ? { after } : {}) };
}
/** Everything that happens once can start: its time came, and the work it builds on is there. */
export const isDue = (c: Company, plan: Plan, line: PlanLine, now: Date) => {
  if (line.repeats) return false;
  const s = lineState(c, plan, line);
  return s.is === "later" && !s.after && moment(c.timezone, line.day, line.time) <= now;
};
/** How far a plan is. What repeats has no end, so it doesn't count. */
export function progress(c: Company, plan: Plan) {
  const once = linesOf(plan).filter((l) => !l.repeats).map((l) => lineState(c, plan, l).is);
  return { done: once.filter((s) => s === "done").length, all: once.length, left: once.filter((s) => s === "later" || s === "blocked").length, routines: linesOf(plan).length - once.length };
}
