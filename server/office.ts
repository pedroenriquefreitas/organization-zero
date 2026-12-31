// Runs a company: who works on what, when to stop for the person, and what happens after each answer.
import { listed, tr } from "../shared/language.ts";
import { randomBytes } from "node:crypto";
import { isPrivate, missing, openTools, toolName, toolsOf, type Connection, type Trouble } from "../shared/connections.ts";
import type { Kit } from "./connections.ts";
import type { Desk } from "./database.ts";
import {
  aiFor, AIS, isResult, askedFor, below, canMove, coordinatorOf, canTalk, clock, forColleague, headline, hearsAbout, leaders, leadJob, KEEP_ROUTINES, LATE, levels, moveUnder, needs, outcome, overLimit, PLAN_COST, planOf, readCompany, ruleFrom, rulesFor, settle, slug, spentToday, stopsWith, tidy, titleFrom, workOf, writeCard,
  type Ai, type Company, type Database, type Employee, type Group, type Job, type OldRoutine, type Plan, type PlanLine, type Post, type Rule, type Run, type Settings, type Trigger,
} from "../shared/model.ts";
import { chatgptBy, signedIn } from "./chatgpt.ts";
import { AgentError, answerSchema, atEnd, factsPrompt, factsSchema, lastLook, lastLookSchema, promptFor, systemFor, webFor, type Answer, type Brain, type FactCheck, type LastLook } from "./agent.ts";
import { Folder } from "./folder.ts";
import { beforeIt, coveredFor, coveredNow } from "./covered.ts";
import { canFit, cleanLines, fitPrompt, fitSchema, gapsPrompt, gapsSchema, mayPass, mayRead, MORE, planPrompt, planSchema, reportFor } from "./plan.ts";
import { fillGaps, honest, linksIn, piecesOf, swapPiece } from "../shared/report.ts";
import { takeVisuals, visualLine } from "../shared/visual.ts";
import { studio, typeOf, viewer, type Studio } from "./studio.ts";
import { ANY_GOAL, before, closes, isDue, leadsTo, linesOf, lineState, purpose, renews, settled, wish, workBehind } from "../shared/plan.ts";

/** A problem the person can understand and fix. */
export class Refused extends Error {
  constructor(message: string) { super(tr(message)); }
  /** When a tool didn't connect: what it said, and what to check. */
  trouble?: Trouble;
  /** The tool answered, but didn't let the app in: because of the key, what the key is allowed to do, or what the account includes. */
  denied?: "key" | "access" | "plan";
  /** The work that would stop. The person has to say yes to that first. */
  stops?: string[];
}

/** Work passed from agent to agent stops here, so it can't go around forever. Each level of managers needs two steps more: down and back up. */
const maxChain = (c: Company) => 4 + 2 * Math.max(0, levels(c) - (c.structure === "open" ? 1 : 2));
/** How much of the results somebody gets to build on, in characters. Reading costs little, and what is cut here is lost for the report. */
const GIVEN = 80_000;
/** What the text that joins everyone's work may cost, if the day still has the money. */
const FINAL_COST = 2;
/** What it usually costs. */
const FINAL_USUAL = 1;
/** The check of that text reads everything again, and can write it anew. */
const CHECK_COST = 0.6;
/** What a usual last text and its check really cost, in US$. Kept back when money gets short. */
const LAST_TEXT = 0.4;
/** The pages behind a result that its text doesn't link. */
const sourcesOf = (run: Run) => { const { sources } = workOf(run); return sources.length ? `\nSources: ${sources.map((s) => `${s.title} ${s.url}`).join(" | ")}` : ""; };
const now = () => new Date().toISOString();
/** Whether somebody could find things out by themselves in this work. */
const looksUp = (run: Run) => run.activity.some((a) => !a.who && ["search", "read", "data", "tool"].includes(a.kind));
/** Puts single corrections into a text. One whose words don't stand there exactly once is left out. */
export const corrected = (text: string, fixes?: { old: string; new: string }[]) => (Array.isArray(fixes) ? fixes : []).reduce((t, f) => (typeof f?.old === "string" && f.old.trim() && typeof f.new === "string" && t.split(f.old).length === 2 ? t.split(f.old).join(f.new) : t), text);
/** Everything somebody was given for this work. */
const givenTo = (run: Run) => [run.title, run.instructions, run.request, ...(run.knew ?? []), ...run.talk.map((t) => t.text), run.review?.asked ?? ""].join("\n");
/** What the person got before, which the writer has read too. */
const gotBefore = (c: Company, run: Run) => { const plan = c.plans.find((p) => p.id === run.trigger.plan), report = plan?.about && reportFor(c, plan); return report && mayRead(c, report.secret, run) ? report.text : beforeIt(c, run); };
const need = <T>(value: T | undefined | null | false | "", message: string): T => {
  if (!value) throw new Refused(message);
  return value as T;
};
const str = (v: unknown, max = 20000) => (typeof v === "string" ? v.trim().slice(0, max) : "");
let counter = 0;
const stamp = () => `${now().replace(/[:.]/g, "-")}-${(counter++ % 1000).toString().padStart(3, "0")}`;

/** What the person picked or wrote below the questions of a plan, in the same order. An empty text takes an answer back. */
const answered = ({ extra, ...plan }: Plan, answers: unknown, more?: unknown): Plan => ({ ...(str(more, 4000) || extra ? { extra: str(more, 4000) || extra } : {}), ...(Array.isArray(answers) && plan.questions ? { ...plan, questions: plan.questions.map((q, i) => ({ ...q, answer: typeof answers[i] === "string" ? str(answers[i], 1000) || undefined : q.answer })) } : plan) });

export class Office {
  readonly folder: Folder;
  private busy = new Map<string, AbortController>(); // Runs being worked on right now.
  private spent = new Map<string, number>(); // About what the AI has cost in the step it is in now.
  private jobsDone: Promise<unknown>[] = [];
  private closed = false; // The company was deleted.
  private held = false; // Several pieces of work are being handed out, and nobody starts before the last one.

  constructor(dir: string, private brain: Brain, private openData?: (d: Database) => Promise<Desk>, private openTool?: (c: Connection) => Promise<Kit>, /** Puts a finished text on the blog as a draft. */ private toBlog?: (run: Run) => Promise<unknown>) {
    this.folder = new Folder(dir);
    // After a restart nothing is really working, so say so instead of showing it forever.
    for (const run of this.company().runs.filter((r) => r.status === "working")) {
      run.status = "failed";
      run.error = tr`The app was closed while this was running.`;
      run.finishedAt = now();
      run.costs.push({ at: now(), usd: run.onPlan ? 0 : run.maxCostUsd }); // The real cost is unknown, so count the most it could be.
      this.save(run);
    }
    for (const p of this.company().plans.filter((p) => p.status === "working")) this.savePlan({ ...p, yes: undefined, status: "ready", error: p.yes ? tr`The app was closed before the work could start. Say yes again.` : tr`The app was closed before the plan was ready.`, costs: [...p.costs, { at: now(), usd: p.onPlan ? 0 : PLAN_COST }] });
    // A look at the results that never ended doesn't hold up the last part.
    for (const p of this.company().plans.filter((p) => p.lines.some((l) => l.gaps?.open))) this.savePlan({ ...p, lines: p.lines.map((l) => (l.gaps?.open ? { ...l, gaps: { at: l.gaps.at } } : l)), costs: [...p.costs, { at: now(), usd: p.onPlan ? 0 : PLAN_COST }] });
    // Employees used to answer each other in the forum. Answers still in line from then are dropped.
    for (const run of this.company().runs.filter((r) => r.kind === "discuss" && r.status === "next")) this.save({ ...run, status: "stopped", finishedAt: now() });
  }

  company(): Company { return readCompany(this.folder.read()); }
  /** The person put this work on their blog. */
  published(id: string, { url, live }: { url: string; live: boolean }) { const run = need(this.company().runs.find((r) => r.id === id), tr`This work doesn't exist anymore.`); this.save({ ...run, published: { at: now(), url, live } }); }
  private save(run: Run) { this.folder.write(`runs/${run.id}.json`, run); }
  private run(id: unknown): Run { return need(this.company().runs.find((r) => r.id === id), tr`This work doesn't exist anymore.`); }

  /** Waits until nobody is working. Used by tests. */
  async quiet() { while (this.jobsDone.length) await Promise.all(this.jobsDone.splice(0)); }

  // ---- Starting work

  start(jobId: string, trigger: Trigger = { by: "you" }, request = "", depth = 0, more: Partial<Run> = {}) {
    const c = this.company();
    const job = need(c.jobs.find((j) => j.id === jobId), tr`This job doesn't exist.`);
    need(c.employees.some((e) => e.id === job.employee), tr`Nobody owns this job. Choose an employee for it.`);
    const waits = missing(c, job);
    need(!waits.length, tr`This job needs ${named(c, waits)}. Connect it first, under Connections.`);
    if (job.ask && !request) throw new Refused(job.ask);
    // A person can ask a leader for anything, in their own words. Then that is the work, and not the usual planning.
    const own = trigger.by === "you" && request && !job.ask && leaders(c).includes(job.employee) && planOf(c, job.employee)?.id === job.id;
    const earlier = trigger.wrapUp && c.runs.find((r) => r.id === trigger.run);
    const { title, instructions } = earlier || (own ? { title: titleFrom(request), instructions: leadJob({ id: job.employee }).instructions } : job);
    // The text at the end stands on everything the others were paid for. It must not stop halfway because of a limit made for a normal job.
    // It also starts with a little less than its job allows, when that is what the day has left. Otherwise it would wait until tomorrow.
    const room = Math.floor((c.dailyLimitUsd - spentToday(c)) * 100) / 100;
    const maxCostUsd = more.closes && room >= 0.3 ? Math.min(Math.max(job.maxCostUsd, FINAL_COST), Math.max(room - CHECK_COST / 2, 0.3)) : job.maxCostUsd;
    const run = this.newRun({
      job: job.id, title, employee: job.employee, trigger, request, depth,
      autonomy: job.autonomy, instructions, maxCostUsd, data: job.data, uses: job.uses, ...more,
    });
    if (job.autonomy === "human") this.wait(run, "human", "");
    else this.save(run);
    this.tick();
    return run.id;
  }
  private newRun(over: Partial<Run> & Pick<Run, "job" | "title" | "employee" | "trigger">): Run {
    return {
      id: `${stamp()}-${over.job}`.slice(0, 90), kind: "job", status: "next", request: "", depth: 0, autonomy: "auto", instructions: "", maxCostUsd: 0.5,
      createdAt: now(), activity: [], draft: "", talk: [], decisions: [], rules: [], handoffs: [], costs: [], ...over,
    };
  }

  /** Hands out several pieces of work before anyone starts, so each employee sees what the others got. */
  private together(give: () => void) {
    const before = this.held;
    this.held = true;
    try { give(); } finally { this.held = before; }
  }
  /** The routines and the parts of a plan whose time came. */
  private begin(date: Date) {
    let c = this.company();
    const { day, time, weekday } = clock(c.timezone, date);
    for (const job of c.jobs) {
      const s = job.schedule;
      const slot = `${day} ${s?.time}`;
      // A routine starts within ten minutes of its time. If the app was closed, it waits for the next day.
      if (!s?.on || job.ask || missing(c, job).length || !s.days.includes(weekday) || time < s.time || minutes(time) - minutes(s.time) > LATE || s.skip?.includes(slot)) continue;
      if (c.runs.some((r) => r.job === job.id && r.trigger.slot === slot)) continue;
      this.start(job.id, { by: "schedule", slot });
      c = this.company();
    }
    for (const plan of c.plans.filter((p) => p.status === "approved" && !p.endedAt)) for (const line of linesOf(plan)) {
      if (isDue(c, plan, line, date)) { if (!this.checkGaps(plan.id, line.id)) this.startLine(plan.id, line.id); c = this.company(); }
    }
  }
  /** Gives each free employee their next job, and starts the routines that are due. */
  tick(date = new Date()) {
    if (this.held || this.closed) return;
    this.together(() => this.begin(date));
    let c = this.company();
    for (const e of c.employees) {
      c = this.company();
      if (c.runs.some((r) => r.employee === e.id && r.status === "working")) continue;
      const next = c.runs.filter((r) => r.employee === e.id && r.status === "next").at(-1);
      if (!next) continue;
      if (overLimit(c, next, date)) {
        // Work that others already wait for doesn't stand still because its limit is a little higher than what the day has left.
        // Then it gets what is left, without the money for the text at the end.
        const part = next.trigger.reportBack || next.trigger.wrapUp || next.trigger.plan;
        const room = Math.floor((c.dailyLimitUsd - spentToday(c, date) - (next.closes ? 0 : LAST_TEXT)) * 100 + 1e-6) / 100;
        if (!part || room < 0.2 || c.runs.some((r) => r.status === "working")) continue;
        next.activity.push({ at: now(), kind: "app", text: tr`Works with at most US$${room.toFixed(2)}, because today’s money doesn’t allow more` });
        next.maxCostUsd = room;
      }
      next.status = "working";
      next.startedAt ??= now();
      this.save(next);
      this.jobsDone.push(this.work(next).finally(() => { this.busy.delete(next.id); this.spent.delete(next.id); this.tick(); })
        // For example when the company's folder was deleted by hand. The other companies keep going.
        .catch((e) => console.error(`${next.title}: ${e instanceof Error ? e.message : e}`)));
    }
  }

  // ---- Planning. Until the person says yes, a plan is only a text.

  private savePlan(plan: Plan) { this.folder.write(`plans/${plan.id}.json`, plan); }
  private plan(id: unknown, status: Plan["status"] = "ready"): Plan {
    const plan = need(this.company().plans.find((p) => p.id === id), tr`This plan doesn't exist anymore.`);
    need(plan.status === status, plan.status === "working" ? tr`The plan is being written. Wait a moment.` : status === "ready" ? tr`This plan was already decided.` : tr`This plan isn't running.`);
    return plan;
  }
  /** One round of planning: the first version, or the next one after the person said something. */
  private async writePlan(plan: Plan) {
    const c = this.company();
    const stop = new AbortController();
    this.busy.set(plan.id, stop);
    const { system, prompt, ai, secret } = planPrompt(c, plan);
    const uses = { ai: ready(ai, secret), secret };
    plan = { ...plan, onPlan: onPlan(uses.ai, secret) };
    this.savePlan({ ...plan, status: "working", error: undefined });
    try {
      const { value, costUsd } = await this.brain({ ...uses, effort: "medium", maxCostUsd: PLAN_COST, schema: planSchema, system, prompt, signal: stop.signal, onCost: (usd) => { if (!stop.signal.aborted) this.spent.set(plan.id, usd); } });
      if (stop.signal.aborted) return;
      const lines = cleanLines(this.company(), plan.by, value.lines);
      // The new version of a private result can only come from somebody who may read the old one, and whoever wrote that surely may.
      const report = reportFor(c, plan), end = report && lines.find((l) => renews({ ...plan, lines }, l));
      if (report && end && !mayRead(c, report.secret, end) && below(c, plan.by).includes(report.run.employee) && mayRead(c, true, report.run)) Object.assign(end, { employee: report.run.employee, job: report.run.job });
      const reply = str(value.reply, 2000);
      // An answer without lines is a question, so what was there stays.
      const good = (Array.isArray(value.good) ? value.good : []).map((g: unknown) => str(g, 300)).filter(Boolean).slice(0, 6);
      this.savePlan({ ...plan, status: "ready", error: undefined, aim: str(value.aim, 600) || plan.aim, good: good.length ? good : plan.good, questions: [...(plan.questions ?? []).filter((q) => q.answer), ...(Array.isArray(value.questions) ? value.questions : []).map((q: any) => ({ ask: str(q?.ask, 300), assume: str(q?.assume, 300), others: [...new Set((Array.isArray(q?.others) ? q.others : []).map((x: unknown) => str(x, 300)))].filter((x) => x && x !== str(q?.assume, 300)).slice(0, 2) as string[] })).filter((q: { ask: string }) => q.ask).slice(0, 3)], summary: str(value.summary, 400) || plan.summary, lines: lines.length ? [...lines, ...plan.lines.filter((l) => l.removed && !lines.some((x) => x.id === l.id))] : plan.lines,
        talk: [...plan.talk, ...(reply ? [{ by: "employee" as const, at: now(), text: reply }] : [])], costs: [...plan.costs, { at: now(), usd: costUsd }] });
    } catch (e) {
      if (stop.signal.aborted) return;
      this.savePlan({ ...plan, status: "ready", error: e instanceof Error ? e.message : String(e), costs: [...plan.costs, ...(e instanceof AgentError ? [{ at: now(), usd: e.costUsd }] : [])] });
    } finally { this.busy.delete(plan.id); this.spent.delete(plan.id); }
  }
  private planning(plan: Plan) {
    const c = this.company();
    need(spentToday(c) + PLAN_COST <= c.dailyLimitUsd + 1e-9, tr`Today's money is used up. You can raise the daily limit in Settings.`);
    this.jobsDone.push(this.writePlan(plan));
  }
  private stopPlan(plan: Plan) {
    this.busy.get(plan.id)?.abort();
    this.savePlan({ ...plan, yes: undefined, status: plan.lines.length ? "ready" : "dropped", costs: [...plan.costs, { at: now(), usd: this.spent.get(plan.id) ?? PLAN_COST }] });
  }
  private canStart(plan: Plan) {
    const c = this.company(), chosen = linesOf(plan);
    need(chosen.length, tr`There is nothing in this plan yet.`);
    need(chosen.every((l) => c.employees.some((e) => e.id === l.employee)), tr`Someone in this plan left the team. Change that line first.`);
    const report = reportFor(c, plan), end = chosen.find((l) => renews(plan, l));
    need(!report || !end || mayRead(c, report.secret, end), tr`This result stands on a connected tool, so only a manager, or somebody who reads one too, can write the new version. Choose one of them for “${end?.title}”.`);
    return c;
  }
  /** Between the yes and the start: what the person just answered goes into the briefs. If that doesn't work out, everyone still gets the answers next to their brief. */
  private async fitPlan(plan: Plan) {
    const c = this.company(), stop = new AbortController();
    this.busy.set(plan.id, stop);
    const { system, prompt, ai, secret } = fitPrompt(c, plan), uses = { ai: ready(ai, secret), secret };
    this.savePlan({ ...plan, status: "working", yes: true, error: undefined });
    let usd = 0, briefs = new Map<string, string>();
    try {
      const { value, costUsd } = await this.brain({ ...uses, effort: "medium", maxCostUsd: PLAN_COST, schema: fitSchema, system, prompt, signal: stop.signal, onCost: (x) => { if (!stop.signal.aborted) this.spent.set(plan.id, x); } });
      usd = costUsd;
      briefs = new Map((Array.isArray(value.briefs) ? value.briefs : []).map((b: any) => [str(b?.id, 12), str(b?.brief, 8000)]));
    } catch (e) { usd = e instanceof AgentError ? e.costUsd : 0; }
    this.busy.delete(plan.id); this.spent.delete(plan.id);
    if (stop.signal.aborted) return;
    this.approvePlan({ ...plan, costs: [...plan.costs, { at: now(), usd }], lines: plan.lines.map((l) => (canFit(l) && briefs.get(l.id) ? { ...l, brief: briefs.get(l.id)! } : l)) });
  }
  /** After the yes: what repeats becomes a routine, and what happens once starts right away, or when the work it builds on is done. */
  private approvePlan(plan: Plan) {
    let c = this.canStart(plan);
    const chosen = linesOf(plan);
    for (const line of chosen) {
      c = this.company();
      let job = c.jobs.find((j) => j.id === line.job && j.employee === line.employee);
      // The same routine from an earlier plan is changed, so it never runs twice.
      const same = !job && line.repeats && c.jobs.find((j) => j.employee === line.employee && j.title === line.title && j.schedule?.on);
      if (same) { job = { ...same, instructions: line.brief }; line.job = same.id; }
      if (!job) {
        const id = slug(line.title, ["forum", ...c.jobs.map((j) => j.id)]);
        this.folder.write(`jobs/${id}.json`, cleanJob({ title: line.title, instructions: line.brief, employee: line.employee, autonomy: "review" }, c.employees));
        line.job = id;
        job = this.company().jobs.find((j) => j.id === id)!;
      }
      if (line.repeats) {
        const { id, ...rest } = job;
        this.folder.write(`jobs/${id}.json`, dated(cleanJob({ ...rest, schedule: { on: true, days: line.days, time: line.time } }, c.employees), rest));
      }
    }
    // The old version doesn't wait for a yes anymore, because a new one takes its place.
    const old = plan.about && c.runs.find((r) => r.id === plan.about!.run);
    if (old?.status === "waiting") this.end(old);
    // Feedback on one report is no reason to stop what the team does for something else.
    c = this.company();
    for (const p of c.plans.filter((p) => p.status === "approved" && !p.endedAt && (!plan.about || settled(c, p)))) this.savePlan({ ...p, endedAt: now() });
    this.savePlan({ ...plan, status: "approved", approvedAt: now(), error: undefined });
    this.tick();
  }
  /** What a line builds on, as text. */
  private foundFor(c: Company, plan: Plan, line: PlanLine) {
    const got = before(plan, line).map((l) => ({ l, ...lineState(c, plan, l) })).filter((x) => x.is === "done" && x.run?.result);
    const found = got.map(({ l, run }) => `\n\nWhat ${c.employees.find((e) => e.id === l.employee)?.name ?? "a colleague"} brought for this, “${l.title}”:\n${run!.result!.slice(0, Math.max(6000, Math.floor(GIVEN / got.length)))}${sourcesOf(run!)}`).join("");
    const lost = before(plan, line).filter((l) => !got.some((x) => x.l.id === l.id));
    const missed = got.length && lost.length ? `\n\nThis part of the plan didn't work out, so you don't have it:\n${lost.map((l) => `- ${l.title}: ${l.brief.slice(0, 600)}`).join("\n")}\nDo what the result can't go without yourself, as simply as you can.` : "";
    return { got, found: found + missed };
  }
  /** Before the last line of a plan starts, the leader looks once at what came in. They can add a little work, inside what the person was told. Not for feedback on a report, which only changes a part. False when there is nothing to look at. */
  private checkGaps(planId: string, lineId: string): boolean {
    const c = this.company(), plan = this.plan(planId, "approved"), line = linesOf(plan).find((l) => l.id === lineId)!;
    const { got, found } = this.foundFor(c, plan, line);
    // What was read in a private tool never becomes a question for someone who searches the web, so there the plan stays as it is.
    if (plan.about || !plan.good?.length || line.gaps || line.problem || got.length < 2 || !closes(plan, line) || got.some((x) => isPrivate(x.run!)) || spentToday(c) + PLAN_COST > c.dailyLimitUsd) return false;
    const key = `${planId}/${lineId}`, stop = new AbortController(), at = now();
    this.busy.set(key, stop);
    this.savePlan({ ...plan, lines: plan.lines.map((l) => (l.id === lineId ? { ...l, gaps: { at, open: true } } : l)) });
    const end = (gaps: NonNullable<PlanLine["gaps"]>, usd: number, more: PlanLine[] = [], problem?: string) => {
      const p = need(this.company().plans.find((x) => x.id === planId), tr`This plan doesn't exist anymore.`);
      // The person may have started, removed or ended it meanwhile. Then nothing gets added.
      const now_ = p.lines.find((l) => l.id === lineId), still = p.status === "approved" && !p.endedAt && now_ && !now_.removed && !now_.run;
      const add = still ? more : [];
      this.savePlan({ ...p, costs: [...p.costs, { at: now(), usd }], lines: p.lines.flatMap((l) => (l.id === lineId ? [...add, { ...l, ...(problem ? { problem } : {}), gaps: { ...gaps, ...(add.length ? { added: add.map((x) => x.id) } : {}) }, after: [...needs(l), ...add.map((x) => x.id)] }] : [l])) });
    };
    const look = async () => {
      try {
        const uses = ready(aiFor(c, plan.by));
        const { value, costUsd } = await this.brain({ ai: uses, effort: "medium", maxCostUsd: PLAN_COST, schema: gapsSchema, ...gapsPrompt(c, plan, line, found), signal: stop.signal, onCost: (usd) => this.spent.set(key, usd) });
        if (stop.signal.aborted) return;
        const own = (l: any) => c.jobs.find((j) => j.id === l?.job && j.employee === l.employee && !toolsOf(j).length) ?? c.jobs.find((j) => j.employee === l?.employee && !toolsOf(j).length && !missing(c, j).length);
        const first = Math.max(0, ...plan.lines.map((l) => Number(l.id) || 0)) + 1;
        const asked = (Array.isArray(value.lines) ? value.lines : []).slice(0, MORE).map((l: any, i: number) => ({ title: l?.title, employee: l?.employee, job: own(l)?.id, brief: l?.brief, why: l?.why, id: `${first + i}`, repeats: false }));
        const more = cleanLines(c, plan.by, asked).filter((l) => l.job && mayPass(c, l, line)).slice(0, this.roomForMore(costUsd));
        end({ at, text: str(value.say, 300), note: str(value.note, 2000) }, costUsd, more);
      } catch (e) {
        // The last part can do without this look, so it starts anyway. Not after a stop: then the person starts it.
        if (stop.signal.aborted) return;
        end({ at }, e instanceof AgentError ? e.costUsd : 0);
      }
    };
    stop.signal.addEventListener("abort", () => { if (!this.closed) end({ at }, this.spent.get(key) ?? PLAN_COST, [], tr`You stopped this.`); }, { once: true });
    this.jobsDone.push(look().finally(() => { this.busy.delete(key); this.spent.delete(key); this.tick(); }).catch((e) => console.error(e instanceof Error ? e.message : e)));
    return true;
  }
  /** How many pieces of research still fit into today's money, once the last part and its check have theirs. */
  private roomForMore(spent: number) {
    const c = this.company();
    return Math.max(0, Math.floor((c.dailyLimitUsd - spentToday(c) - spent - FINAL_USUAL) / 0.3));
  }
  private startLine(planId: string, lineId: string) {
    const c = this.company();
    const plan = this.plan(planId, "approved");
    const line = need(linesOf(plan).find((l) => l.id === lineId && !l.repeats), tr`This line isn't in the plan anymore.`);
    const { got, found } = this.foundFor(c, plan, line);
    const report = reportFor(c, plan), may = !!report && mayRead(c, report.secret, line), anew = may && renews(plan, line);
    const end = closes(plan, line) && (got.length > 0 || anew), alone = end && !isPrivate(c.jobs.find((j) => j.id === line.job) ?? {});
    const about = [!alone && may && `What the person wants, for the whole:\n${wish(plan)}`, may && !anew && `The report they mean:\n\n<report>\n${report!.text}\n</report>\n\nDo only your part of it, and do it better than it is there. If they doubt something, look it up again, even if the team already looked there.`, !alone && purpose(plan), line.gaps?.note && `${c.employees.find((e) => e.id === plan.by)?.name ?? "The coordinator"} read all the results first, and thinks:\n${line.gaps.note}\nCheck this against the results. They count more.`].filter(Boolean).map((x) => `\n\n${x}`).join("");
    const save = (x: Partial<PlanLine>) => { const p = this.plan(planId, "approved"); this.savePlan({ ...p, lines: p.lines.map((l) => (l.id === lineId ? { ...l, problem: undefined, ...x } : l)) }); };
    try {
      need(line.job, tr`This line has no job.`);
      // Marked before it starts, so it can never start twice.
      save({ run: "starting" });
      save({ run: this.start(line.job!, { by: "you", plan: planId, line: lineId }, alone ? `${found}${about}`.trim() : `${line.brief}${about}${found}`, 0, { title: line.title, ...(end ? { closes: true } : {}),
        // The new version starts from the old one. If the person meant one part of it, the others don't move.
        ...(anew ? { draft: report!.run.result ?? report!.run.draft, visuals: report!.run.visuals, ...(plan.about!.piece ? { piece: plan.about!.piece.n, used: report!.run.used } : {}) } : {}) }) });
    } catch (e) { save({ run: undefined, problem: e instanceof Error ? e.message : String(e) }); }
  }

  // ---- Doing the work

  private async work(run: Run) {
    const stop = new AbortController();
    this.busy.set(run.id, stop);
    const was = run.draft;
    try {
      // The pictures stay here, and the text goes on with one line for each. So nobody pays for reading or copying a drawing.
      const kept = (a: Answer): Answer => { const { text, visuals } = takeVisuals(str(a.work, 400_000), () => randomBytes(4).toString("hex")); if (visuals.length) run.visuals = [...(run.visuals ?? []), ...visuals].slice(-24); return visuals.length ? { ...a, work: text } : a; };
      let answer = kept(await this.think(run, stop.signal));
      if (stop.signal.aborted) return;
      if (!run.facts && answer.status === "done") answer = kept(await this.checkFacts(run, answer, stop.signal));
      if (stop.signal.aborted) return;
      if (this.needsLook(run, answer)) answer = kept(await this.look(run, answer, stop.signal));
      if (stop.signal.aborted) return;
      if (answer.status === "question" && answer.question) {
        run.talk.push({ by: "employee", at: now(), text: answer.question });
        return this.wait(run, "question", answer.question);
      }
      const { text, sources } = tidy(answer.work, (answer.sources ?? []).map((s) => ({ title: str(s?.title, 120), url: str(s?.url, 2000) })));
      // Who looked nothing up can only know what they were given. So what isn't there doesn't pass.
      const checked = looksUp(run) ? { text, out: [] } : honest(text, givenTo(run) + gotBefore(this.company(), run));
      for (const out of checked.out) run.activity.push({ at: now(), kind: "app", text: out });
      // Whoever asked for a change of one piece has read the others, so those don't move.
      const swapped = run.piece ? swapPiece(was, checked.text, run.piece) : undefined;
      if (run.piece) run.activity.push({ at: now(), kind: "app", text: swapped ? tr`Only part ${run.piece} is new. The others stay as they were` : tr`Part ${run.piece} couldn’t be changed alone, so this is a new version of everything` });
      run.used = swapped ? run.used?.filter((n) => n !== run.piece) : undefined;
      run.piece = undefined;
      run.draft = swapped ?? checked.text;
      run.covered = str(answer.covered, 400) || undefined;
      const all = [...linksIn(run.draft), ...sources];
      run.sources = all.length ? all.filter((s, i) => all.findIndex((x) => x.url === s.url) === i).slice(0, 40) : this.partsBelow(run).flatMap((r) => r.sources ?? []).slice(0, 40);
      // Someone who read private things can't ask others to do something with them, not even when an email says so. The result goes up, and that's all.
      run.handoffs = isPrivate(run) ? [] : answer.handoffs;
      run.sendBack = run.trigger.wrapUp ? answer.sendBack ?? [] : undefined;
      run.redo = run.checked = false;
      run.resultBy = undefined;
      if (!run.uses?.length) this.speak(run, answer);
      if (answer.status === "check") return this.wait(run, "check", "");
      if (run.autonomy === "prepare") return this.wait(run, "prepare", "");
      // "review" lets the employee say if this one matters enough to ask. When it doesn't say, the app asks.
      run.wantsYes = run.autonomy === "always" || (run.autonomy === "review" && answer.needsYes !== false) || this.partsBelow(run).some((r) => r.wantsYes) || undefined;
      // Work for a colleague goes to them first. They check it, and the person is asked once, about the final version.
      const c = this.company();
      const last = !forColleague(c, run) && !this.nextUp(c, run).some((x) => x.begin);
      if (last && run.wantsYes) return this.wait(run, "review", "");
      run.unread = last || undefined;
      this.finish(run, "employee");
    } catch (e) {
      if (stop.signal.aborted) return;
      run.status = "failed";
      run.finishedAt = now();
      run.error = e instanceof Error ? e.message : String(e);
      run.unread = !forColleague(this.company(), run) || undefined; // Otherwise the person would wait for something that never comes.
      this.save(run);
      this.wrapUp(run);
    }
  }
  /** What the colleagues delivered to the run that puts it together. */
  private partsBelow(run: Run) {
    if (!run.trigger.wrapUp) return [];
    const c = this.company();
    return c.runs.filter((r) => r.trigger.run === run.trigger.run && r.trigger.reportBack).flatMap((r) => outcome(c, r) ?? []);
  }

  /** Work the person asked an employee for directly passes by the coordinator once. Managers check their own people, and routines go straight to the inbox. */
  private needsLook(run: Run, answer: Answer) {
    const c = this.company();
    const lead = coordinatorOf(c);
    const more = !isPrivate(run) && this.nextUp(c, { ...run, handoffs: answer.handoffs }).some((x) => x.begin); // Then the last look comes when those results are in.
    if (!lead || answer.status !== "done" || run.review || more || run.employee === lead) return false;
    // The end of a plan is written by the strongest AI, with the web open. In our measurements a second reader made it longer, and not better.
    if (atEnd(c, run) && !/\]\(visual:/.test(answer.work)) return false;
    // Managers check their own people. But the text at the end of a plan is what the person gets, so somebody else reads it first, whoever wrote it.
    if (leaders(c).includes(run.employee) && !(run.closes && askedFor(c, run).trigger.plan)) return false;
    // Nobody further on can change a picture, so pictures are judged as soon as they are made, wherever they go next.
    if (run.visuals?.some((v) => answer.work.includes(`(visual:${v.id})`)) && c.employees.find((e) => e.id === run.employee)?.draws) return true;
    return !forColleague(c, run) && askedFor(c, run).trigger.by === "you";
  }
  /** The end of a plan is what the person acts on. So the few facts it stands on are looked up once more, by somebody else. */
  private async checkFacts(run: Run, answer: Answer, signal: AbortSignal): Promise<Answer> {
    this.save(run);
    const c = this.company(), plan = atEnd(c, run);
    const left = c.dailyLimitUsd - spentToday(c) + (run.status === "working" ? run.maxCostUsd : 0);
    if (!plan || run.offline || left < CHECK_COST / 2) return answer;
    const who = plan.by, say = (text: string, kind: "step" | "search" | "read" = "step") => { if (!signal.aborted) { run.activity.push({ at: now(), kind, text, who }); this.save(run); } };
    run.draft = answer.work;
    run.checking = who;
    say(tr`Checking the most important facts at their source`);
    let paid = false;
    try {
      const { value, costUsd } = await this.brain({ ai: ready(aiFor(c, who)), effort: "medium", maxCostUsd: Math.min(CHECK_COST, left), web: { most: 10 }, schema: factsSchema, ...factsPrompt(c, plan, run, answer.work), signal,
        onActivity: (kind, text) => { if (kind === "search" || kind === "read") say(text, kind); }, onCost: (usd) => { if (!signal.aborted) this.spent.set(run.id, usd); } });
      if (signal.aborted) return answer;
      this.spent.delete(run.id);
      run.costs.push({ at: now(), usd: costUsd });
      paid = true;
      const { facts, fixes, breaks } = value as FactCheck;
      const reworded = (Array.isArray(facts) ? facts : []).filter((f) => f?.is === "reworded").length;
      run.facts = (Array.isArray(facts) ? facts : []).filter((f) => f?.is !== "reworded").map((f) => ({ claim: str(f?.claim, 400), url: /^https?:\/\//.test(str(f?.url)) ? str(f.url, 2000) : undefined, is: (["right", "corrected"].includes(f?.is) && /^https?:\/\//.test(str(f?.url)) ? f.is : "open") as "open", note: str(f?.note, 400) || undefined })).filter((f) => f.claim).slice(0, 12);
      const work = corrected(answer.work, fixes);
      run.checking = undefined;
      const wrong = run.facts.filter((f) => f.is === "corrected").length;
      say(tr`Checked ${run.facts.length + reworded} facts${wrong ? tr`, corrected ${wrong}` : ""}${reworded ? tr`, and reworded ${reworded} that nobody could confirm` : ""}`);
      if (!str(breaks) || spentToday(this.company()) > c.dailyLimitUsd) return { ...answer, work };
      run.draft = work;
      run.review = { by: who, at: now(), asked: str(breaks, 2000) };
      run.redo = true;
      say(tr`Asks ${c.employees.find((e) => e.id === run.employee)?.name}: ${str(breaks, 400)}`);
      const next = await this.think(run, signal);
      run.review.answered = next.status !== "question";
      return next;
    } catch (e) {
      if (signal.aborted) return answer;
      if (e instanceof AgentError && !paid) run.costs.push({ at: now(), usd: e.costUsd });
      run.activity.push({ at: now(), kind: "app", text: paid ? tr`The new version didn’t work out, so this is the first one` : tr`The facts couldn’t be checked a second time` });
      return answer;
    } finally { run.checking = undefined; }
  }
  private async look(run: Run, answer: Answer, signal: AbortSignal): Promise<Answer> {
    this.save(run); // With what the work just cost, so the money for the day is right.
    const c = this.company();
    const lead = coordinatorOf(c)!;
    const name = (id: string) => c.employees.find((e) => e.id === id)?.name ?? id;
    const say = (text: string) => { run.activity.push({ at: now(), kind: "step", text, who: lead }); this.save(run); };
    run.draft = answer.work;
    run.redo = run.checked = false;
    // The check stays inside the money for the day. With too little left it would stop halfway, and cost something for nothing.
    // While this work goes on, its whole limit counts as spent. What it really cost is counted already.
    const left = c.dailyLimitUsd - spentToday(c) + (run.status === "working" ? run.maxCostUsd : 0);
    if (run.closes && left < CHECK_COST / 2) { run.activity.push({ at: now(), kind: "app", text: tr`No last check, because today’s money is almost used up` }); this.save(run); return answer; }
    run.checking = lead;
    say(tr`Taking a last look at the work of ${name(run.employee)}`);
    try {
      // What was read in a private tool never goes to DeepSeek here either.
      const pictures = /\]\(visual:/.test(answer.work);
      const { value, costUsd } = await this.brain({ ...(pictures ? { offline: true, kits: { most: 2, list: [viewer(this.folder, [...(run.visuals ?? []), ...c.runs.flatMap((r) => r.visuals ?? [])], (what) => say(tr`Looking at ${what}`), signal)] } } : {}), ai: ready(aiFor(c, lead, { data: run.data, uses: run.uses }), isPrivate(run)), secret: isPrivate(run), effort: run.closes ? "medium" : "low", maxCostUsd: run.closes ? Math.min(CHECK_COST, left) : pictures ? 0.3 : 0.15, schema: lastLookSchema, signal, onCost: (usd) => { if (!signal.aborted) this.spent.set(run.id, usd); }, ...lastLook(c, run, lead, answer.work, looksUp(run) ? undefined : givenTo(run) + gotBefore(c, run)) });
      if (signal.aborted) return answer;
      this.spent.delete(run.id);
      run.costs.push({ at: now(), usd: costUsd });
      const { missing, note, ...changed } = value as LastLook;
      const work = str(changed.work, 100000) || corrected(answer.work, changed.fixes);
      run.checking = undefined;
      run.review = { by: lead, at: now(), ...(str(note) ? { note: str(note, 600) } : {}) };
      this.save(run);
      if (str(missing) && spentToday(this.company()) <= c.dailyLimitUsd) {
        run.review = { by: lead, at: now(), asked: str(missing, 2000) };
        run.redo = true;
        say(tr`Asks ${name(run.employee)}: ${str(missing, 400)}`);
        const next = await this.think(run, signal);
        run.review.answered = next.status !== "question";
        return { ...next, handoffs: next.handoffs.length ? next.handoffs : answer.handoffs, posts: next.posts.length ? next.posts : answer.posts, needsYes: answer.needsYes !== false || next.needsYes };
      }
      if (work !== answer.work) run.review.edited = true;
      say(run.review.edited ? tr`Improved the text. It’s ready` : tr`It’s good. It’s ready`);
      return { ...answer, work };
    } catch (e) {
      if (signal.aborted) return answer;
      // The work itself is there, so a check that failed doesn't take it away.
      if (e instanceof AgentError && run.checking) run.costs.push({ at: now(), usd: e.costUsd });
      run.activity.push({ at: now(), kind: "app", text: run.checking ? tr`${name(lead)} couldn't check this one` : tr`The new version didn't work out, so this is the first one` });
      return answer;
    } finally { run.checking = undefined; }
  }

  private async think(run: Run, signal: AbortSignal): Promise<Answer> {
    const c = this.company();
    need(c.employees.some((e) => e.id === run.employee), tr`This employee left the company.`);
    // Keep the rules exactly as the employee saw them, so "why" stays true after a rule changes.
    const given = rulesFor(c, run.employee).map(({ number, text }) => ({ number, text }));
    run.rules = given;
    // Read each time it works, so switching the internet off counts from the next piece of work on.
    run.offline = c.employees.find((e) => e.id === run.employee)!.offline || undefined;
    run.knew = coveredFor(c, run);
    run.ai = ready(aiFor(c, run.employee, run), isPrivate(run));
    run.onPlan = onPlan(run.ai, isPrivate(run));
    this.save(run);
    // The connection opens with the first question, and closes when the work ends.
    let desk: Promise<Desk> | undefined;
    const waits = missing(c, run);
    need(!waits.length, tr`This job needs ${named(c, waits)}. Connect it first, under Connections.`);
    const kits: Kit[] = [];
    let art: Studio | undefined;
    const ask: Desk["ask"] = async (collection, pipeline) => {
      desk ??= this.openData ? this.openData(c.database!) : Promise.reject(new Refused(tr`No database is connected.`));
      return (await desk).ask(collection, pipeline);
    };
    try {
      // The tools open before the AI starts, so a tool that doesn't answer costs nothing.
      for (const id of run.uses ?? []) {
        const x = c.connections.find((x) => x.id === id)!;
        try { kits.push(await need(this.openTool, tr`Tools can't be opened here.`)(x)); } catch (e) { throw new Error(`${x.name}: ${e instanceof Error ? e.message : e}${e instanceof Refused && e.trouble ? tr`${e.trouble.said ? tr` Its answer: “${e.trouble.said}”.` : ""} Open Connections, choose ${x.name} and try the connection to see how to fix it.` : ""}`); }
      }
      // Public tools are there for everyone who can use the internet. One that doesn't answer holds nobody up.
      if (!isPrivate(run) && !run.offline && this.openTool) for (const x of openTools(c)) await this.openTool(x).then((k) => kits.push(k), () => {});
      if (c.employees.find((e) => e.id === run.employee)!.draws) kits.push(art = studio({ folder: this.folder, old: run.visuals ?? [], maxUsd: run.maxCostUsd / 2, signal, say: (text) => { if (!signal.aborted) { run.activity.push({ at: now(), kind: "step", text }); this.save(run); } } }));
      else if (/\]\(visual:/.test(`${run.request}${run.draft}`)) kits.push(viewer(this.folder, c.runs.flatMap((r) => r.visuals ?? []), (what) => { if (!signal.aborted) { run.activity.push({ at: now(), kind: "step", text: tr`Looking at ${what}` }); this.save(run); } }, signal));
      if (signal.aborted) throw new Error(tr`Stopped.`);
      const { value, costUsd, searches } = await this.brain({
        ai: run.ai, effort: atEnd(c, run) ? "high" : "medium", system: systemFor(c, run), prompt: promptFor(c, run), schema: answerSchema,
        ...(run.data ? { data: { ...webFor(c, run), ask } } : {}), ...(kits.length ? { kits: { ...webFor(c, run), list: kits } } : {}), ...(isPrivate(run) ? {} : run.offline ? { offline: true } : { web: webFor(c, run) }), maxCostUsd: run.maxCostUsd, signal,
        onCost: (usd) => { if (!signal.aborted) this.spent.set(run.id, usd); },
        colleagues: () => coveredNow(this.company(), run),
        onDepth: (depth) => { run.went = depth; },
        onActivity: (kind, text, detail) => {
          if (signal.aborted) return;
          run.activity.push({ at: now(), kind, text, ...(detail ? { detail } : {}) });
          this.save(run);
        },
      });
      if (!signal.aborted) { this.spent.delete(run.id); run.costs.push({ at: now(), usd: costUsd, searches }); }
      const a = value as Answer;
      const seen = new Set(given.map((r) => r.number));
      const decisions = (a.decisions ?? []).slice(0, 8).map((d) => ({ ...d, rules: (d.rules ?? []).filter((n) => seen.has(n)) }));
      run.decisions = run.redo ? decisions : [...run.decisions, ...decisions];
      if (a.status !== "question" && !a.work?.trim()) throw new Error(tr`It finished without delivering anything.`);
      // Only what is in the work is kept. If its lines were forgotten, the pictures stand below.
      const drawn = art?.drawn() ?? [], used = drawn.filter((v) => a.work.includes(`(visual:${v.id})`));
      const keep = used.length || a.status === "question" || /^```visual/m.test(a.work) ? used : drawn;
      if (keep.length) run.visuals = [...(run.visuals ?? []), ...keep].slice(-24);
      return { ...a, work: used.length ? a.work : [a.work, ...keep.map(visualLine)].join("\n\n"), handoffs: a.handoffs ?? [], posts: a.posts ?? [] };
    } catch (e) {
      if (e instanceof AgentError && !signal.aborted) run.costs.push({ at: now(), usd: e.costUsd });
      throw e;
    } finally {
      if (art?.spent()) run.costs.push({ at: now(), usd: art.spent() });
      desk?.then((d) => d.close()).catch(() => {});
      for (const k of kits) k.close().catch(() => {});
    }
  }

  private wait(run: Run, kind: NonNullable<Run["waiting"]>["kind"], text: string) {
    run.status = "waiting";
    run.waiting = { kind, text, at: now() };
    this.save(run);
  }

  /** For a job whose texts go to the blog by themselves. Material for a colleague never does, and neither does anything from a private tool. */
  private blogDraft(run: Run) {
    const c = this.company();
    if (!this.toBlog || run.published || isPrivate(run) || forColleague(c, run) || !c.jobs.find((j) => j.id === run.job)?.toBlog || !c.connections.some((x) => x.kind === "blog")) return;
    this.jobsDone.push(this.toBlog(run).catch((e) => {
      const now_ = this.run(run.id);
      now_.activity.push({ at: now(), kind: "app", text: tr`Couldn’t put the draft on your blog: ${e instanceof Error ? e.message : e}` });
      this.save(now_);
    }));
  }
  private finish(run: Run, by: "you" | "employee") {
    run.status = "done";
    run.result = run.draft;
    run.resultBy = by;
    run.finishedAt = now();
    run.waiting = undefined;
    const next = this.nextUp(this.company(), run);
    for (const { stopped } of next) if (stopped) run.activity.push({ at: now(), kind: "app", text: stopped });
    this.save(run);
    this.blogDraft(run);
    // Putting the results together starts before anything else can. Otherwise the next part of a plan would begin with a leader's first note instead of the finished work.
    this.together(() => { for (const { begin } of next) begin?.(); this.wrapUp(run); });
    this.tick();
  }
  /** The work this run gives to others, or sends back. Everything comes back to it, so a request always ends in one result. */
  private nextUp(c: Company, run: Run): { begin?: () => void; stopped?: string }[] {
    const passOn = (job: Job | undefined, request: string, back?: string, more?: Partial<Run>) => {
      const name = c.employees.find((e) => e.id === job?.employee)?.name;
      const problem = !job || !name ? tr`that job doesn't exist`
        : job.employee === run.employee ? tr`it was for the same employee`
          : !canTalk(c, run.employee, job.employee) ? tr`the org chart doesn't connect them`
            : run.depth + 2 > maxChain(c) ? tr`this chain of work got too long` // There must be room to put the results together.
              : missing(c, job).length ? tr`the job needs ${named(c, missing(c, job))} first` : "";
      return problem ? { stopped: tr`The app stopped a handoff${name ? tr` to ${name}` : ""}, because ${problem}` }
        : { begin: () => { this.start(job!.id, { by: "employee", employee: run.employee, run: run.id, reportBack: true, ...(back ? { back } : {}) }, request, run.depth + 1, more); } };
    };
    // A colleague's work can go back once, so checking can't become an endless loop.
    const backs = (run.trigger.wrapUp ? run.sendBack ?? [] : []).slice(0, 5).flatMap(({ work, missing }, i, all) => {
      const old = c.runs.find((r) => r.id === work && r.status === "done" && r.trigger.run === run.trigger.run && r.trigger.reportBack && !r.trigger.back);
      const last = old && outcome(c, old);
      if (!old || !last || !str(missing) || all.findIndex((x) => x.work === work) !== i || c.runs.some((r) => r.trigger.back === old.id)) return [];
      return [passOn(c.jobs.find((j) => j.id === old.job), `${old.request}\n\nI checked your work, and this is missing: ${str(missing)}`, old.id, { draft: last.result, redo: true })];
    });
    return [...run.handoffs.slice(0, 5).map((h) => passOn(c.jobs.find((j) => j.id === h.job), str(h.request) || run.title)), ...backs.filter((b) => b.begin)];
  }

  /** When everyone who was asked has finished, whoever asked gets all the results at once. Then it goes on to whoever asked them. */
  private wrapUp(last: Run): void {
    const c = this.company();
    const mine = askedFor(c, last);
    const asked = mine.trigger.reportBack && c.runs.find((r) => r.id === mine.trigger.run);
    if (!asked || c.runs.some((r) => r.trigger.wrapUp && r.trigger.run === asked.id)) return;
    const helpers = c.runs.filter((r) => r.trigger.reportBack && r.trigger.run === asked.id).reverse().map((r) => ({ r, end: outcome(c, r) }));
    if (helpers.some((h) => !h.end)) return;
    // Nothing to put together: what this employee already delivered stands.
    if (!helpers.some((h) => h.end!.status === "done") || asked.depth + 2 > maxChain(c) || !c.jobs.some((j) => j.id === asked.job)) {
      if (helpers.some((h) => h.end!.status === "failed") && !forColleague(c, asked)) this.save({ ...asked, unread: true });
      return this.wrapUp(asked);
    }
    const name = (id?: string) => c.employees.find((e) => e.id === id)?.name ?? "A colleague";
    const share = Math.max(6000, Math.floor(GIVEN / helpers.length));
    const show = (list: typeof helpers) => list.map(({ r, end }) => (end!.status === "done"
      ? `${name(r.employee)} finished "${r.title}" (work id: ${r.id}).\nYou had asked: ${r.request.slice(0, 2000)}\n${end!.result!.length > share ? `${end!.result!.slice(0, share)}\n[cut here]` : end!.result}${sourcesOf(end!)}`
      : `${name(r.employee)} couldn't finish "${r.title}".`)).join("\n\n---\n\n");
    const redone = helpers.flatMap((h) => h.r.trigger.back ?? []);
    // What was fine the first time is still part of the result.
    const earlier = asked.trigger.wrapUp ? c.runs.filter((r) => r.trigger.reportBack && r.trigger.run === asked.trigger.run && !redone.includes(r.id)).reverse().map((r) => ({ r, end: outcome(c, r) })).filter((h) => h.end?.status === "done") : [];
    const first = askedFor(c, asked);
    const boss = forColleague(c, first) ? name(first.trigger.employee) : undefined;
    const more = asked.depth + 4 <= maxChain(c);
    this.start(asked.job, { by: "employee", employee: mine.employee, run: asked.id, wrapUp: true }, [
      redone.length ? `The work you sent back is here again. Don't send it back a second time: finish now, and say it if something is still missing.`
        : `Everyone you asked has finished. First check each result against what you asked for, and ask yourself if it's a good choice, not only a correct one.${more ? ` If one can't be used without something essential, send it back with "sendBack" and say exactly what is missing. That costs money and works only once for each result, so don't do it for small improvements.` : ""}`,
      ...(more && !redone.length ? [`If your job still needs a next step from a colleague, give it now. It comes back to you, and then you deliver.`] : [`Don't give new work now. This is the end of it.`]),
      `When nothing is left to do, deliver the finished result. ${boss ? `${boss} reads only what you write, not your team's results` : `The person reads only this, not your team's results`}, so "work" must be the thing that was asked for, complete and ready to use: the text itself, the list itself, the report itself. Read it first the way its reader would. If it's dull, unclear or too long, rewrite it, without adding facts that aren't in the results. Leave out what you decided, who did what and what happens next, even if your job says to end with that: your reasons go in "decisions".`,
      ...(first.request ? [`What you were asked for:\n${first.request}`] : []),
      ...(asked.trigger.wrapUp ? [`What you wrote before:\n${asked.result}`] : []),
      ...(earlier.length ? [`The results you already had:\n\n${show(earlier)}`] : []),
      `The results:\n\n${show(helpers)}`,
    ].join("\n\n"), asked.depth + 2, boss ? {} : { closes: true });
  }

  /** Changes the team. If someone it touches is working, the person first says yes to stopping exactly that work. */
  private change(c: Company, after: Group, agreed: unknown, save: () => void) {
    const { people, runs, plans } = stopsWith(c, after);
    const stops = [...runs, ...plans].map((x) => x.id);
    if (stops.some((id) => !Array.isArray(agreed) || !agreed.includes(id))) throw Object.assign(new Refused(tr`Someone in this change is working. Say first if their work should stop.`), { stops });
    this.together(() => {
      for (const p of plans) this.stopPlan(p);
      for (const r of runs) this.end(r);
      save();
      // Whoever asked for it, and isn't part of the change, goes on with what is there.
      for (const r of runs) {
        const asked = c.runs.find((x) => x.id === askedFor(c, r).trigger.run);
        if (asked && !people.includes(asked.employee)) this.wrapUp(r);
      }
    });
    this.tick();
  }

  /** Saves who changed place in the team, and gives the jobs of new managers to somebody else. */
  private arrange(before: Company, after: Group, takes?: Record<string, string>) {
    const { employees, jobs } = settle(before, after, takes ?? {});
    for (const e of employees) if (!before.employees.includes(e)) this.folder.write(`employees/${e.id}.md`, writeCard(e));
    for (const j of before.jobs) if (!jobs.some((x) => x.id === j.id)) this.folder.remove(`jobs/${j.id}.json`);
    for (const j of jobs) if (!before.jobs.includes(j)) { const { id, ...job } = j; this.folder.write(`jobs/${id}.json`, job); }
  }

  /** Saves a proposal the person said yes to. It brings only what changed, and names who leaves, so nothing else is touched. */
  private applyTeam(a: any) {
    const c = this.company();
    const some = (v: unknown): any[] => (Array.isArray(v) ? v : []);
    const put = <T extends { id: string }>(old: T[], changed: T[], gone: unknown[]) =>
      [...old.filter((x) => !gone.includes(x.id)).map((x) => changed.find((y) => y.id === x.id) ?? x), ...changed.filter((x) => !old.some((y) => y.id === x.id))];
    const all = put(c.employees, some(a.employees), some(a.leaving));
    const ids = all.map((e) => e.id);
    const changed = some(a.employees).map((e): Employee => {
      need(typeof e?.id === "string" && slug(e.id) === e.id, tr`This employee's file name isn't valid.`);
      return { id: e.id, name: need(str(e.name, 60), tr`Every employee needs a name.`), role: str(e.role, 80), color: slug(str(e.color)), shape: slug(str(e.shape)), instructions: str(e.instructions), ...(e.leads ? { leads: true } : {}), ...(e.offline ? { offline: true } : {}), ...(e.draws ? { draws: true } : {}), ...(ids.includes(e.manager) && e.manager !== e.id ? { manager: e.manager } : {}) };
    });
    const employees = put(c.employees, changed, some(a.leaving));
    need(employees.length, tr`A company needs at least one employee.`);
    const settings = cleanSettings({ ...c, coordinator: undefined, director: undefined, ...a.shape }, employees);
    const ready = some(a.jobs).map((j): Job => {
      need(typeof j?.id === "string" && slug(j.id) === j.id && j.id !== "forum", tr`This job's file name isn't valid.`);
      return { ...dated(cleanJob(j, employees), c.jobs.find((x) => x.id === j.id)), id: j.id };
    });
    const jobs = put(c.jobs, ready, some(a.endingJobs)).filter((j) => employees.some((e) => e.id === j.employee));
    const rules = some(a.rules).map((r) => ({ text: str(r?.text, 1000), appliesTo: r?.appliesTo === "everyone" ? "everyone" as const : some(r?.appliesTo).filter((i) => employees.some((e) => e.id === i)) })).filter((r) => r.text && r.appliesTo.length);
    // Everything was checked. From here on it's saved.
    this.change(c, { ...settings, employees, jobs }, a.stop, () => {
      this.folder.write("company.json", settings);
      this.arrange(c, { ...settings, employees, jobs });
      for (const e of c.employees) if (!employees.some((x) => x.id === e.id)) this.folder.remove(`employees/${e.id}.md`);
      for (const r of rules) this.addRule({ ...r, by: "you", status: "active" });
    });
  }

  // ---- The person's answers

  /** What should change, and in which piece of the result. */
  private onePiece(run: Run, a: any) {
    const text = need(str(a.text), tr`Say what should change.`), piece = piecesOf(run.draft)?.pieces.find((p) => p.n === a.piece);
    run.piece = piece?.n;
    return piece ? `Change only part ${piece.n}, “${piece.title}”: ${text}\nDeliver the whole text with the same numbered parts. All other parts stay word for word. If one of them doesn't agree with the change anymore, say so in part ${piece.n} in one sentence.` : text;
  }
  private respond(a: any) {
    const run = this.run(a.run);
    // A finished result can still be changed, as long as it's the person who has it.
    if (run.status === "done" && a.answer === "change") {
      need(isResult(this.company(), run) && !run.published, tr`This work is already used somewhere, so it can't be changed anymore. Ask for a new one instead.`);
      run.draft = run.result ?? run.draft; // With what the person filled in.
      run.talk.push({ by: "you", at: now(), text: this.onePiece(run, a) });
      if (a.saveAsRule) this.addRule({ text: str(a.text), appliesTo: [run.employee], by: "you", status: "active" });
      run.redo = true; run.unread = undefined; run.finishedAt = undefined; run.status = "next";
      this.save(run);
      return this.tick();
    }
    const kind = need(run.status === "waiting" && run.waiting, tr`This was already answered.`).kind;
    const text = str(a.text);
    if (a.answer === "stop") return this.stop(run.id);
    if (text) run.talk.push({ by: "you", at: now(), text: a.answer === "change" ? this.onePiece(run, a) : text });
    const byHand = str(a.work, 100000);
    let finished = false;
    if (a.answer === "change" && (kind === "check" || kind === "review")) {
      need(text, tr`Say what should change.`);
      run.redo = true;
    } else if (kind === "question") need(text, tr`Write your answer first.`);
    else if (kind === "prepare" || kind === "human") {
      run.draft = need(byHand, tr`Add your work first.`);
      run.resultBy = "you";
      finished = true;
    } else if (a.answer === "approve") {
      if (byHand && byHand !== run.draft.trim()) {
        run.draft = byHand;
        run.resultBy = "you";
      }
      if (kind === "check") run.checked = true;
      else finished = true;
    } else throw new Refused(tr`Choose an answer first.`);
    if (text && a.saveAsRule) this.addRule({ text, appliesTo: [run.employee], by: "you", status: "active" });
    run.waiting = undefined;
    if (finished) return this.finish(run, run.resultBy ?? "employee");
    run.status = "next";
    this.save(run);
    this.tick();
  }
  /** Ends the AI's work right away. What it had found stays. */
  private end(run: Run) {
    if (run.status === "working") {
      this.busy.get(run.id)?.abort();
      // The exact price never arrives anymore. Without an estimate, count the most it could have cost.
      run.costs.push({ at: now(), usd: this.spent.get(run.id) ?? run.maxCostUsd });
    }
    run.status = "stopped";
    run.waiting = run.checking = undefined;
    run.finishedAt = now();
    this.save(run);
  }
  private stop(id: string) {
    const run = this.run(id);
    if (!["next", "working", "waiting"].includes(run.status)) return;
    this.end(run);
    this.together(() => this.wrapUp(run));
    this.tick();
  }
  /** Everything that runs or stands in line. Nobody starts anything because of it, not even to put the results so far together. What waits for the person stays. */
  private stopAll() {
    const c = this.company();
    for (const p of c.plans.filter((p) => p.status === "working")) this.stopPlan(p);
    for (const p of c.plans) for (const l of p.lines) if (l.gaps?.open) this.busy.get(`${p.id}/${l.id}`)?.abort();
    for (const status of ["next", "working"]) for (const run of c.runs.filter((r) => r.status === status)) this.end(run);
  }

  /** Ends what runs, and deletes the company. The person types its name first, so it can't happen by accident. */
  destroy(typed: unknown) {
    const c = this.company();
    need(str(typed) === c.name.trim(), tr`Type “${c.name}” exactly as it's written here.`);
    this.closed = true;
    this.stopAll();
    for (const stop of this.busy.values()) stop.abort();
    this.folder.destroy();
  }

  /** Gives a new job a good name, and notices if it needs something from the person each time. Costs less than a cent. */
  private async nameJob(id: string, job: Omit<Job, "id">) {
    const text = { type: "string" };
    try {
      const { value } = await this.brain({
        ai: ready(this.company().ai), effort: "low", maxCostUsd: 0.02,
        system: "You name jobs in a small company. You only name them, and never do them.",
        prompt: `Someone wrote this job for an employee:\n\n${job.instructions}\n\nWrite both answers in the language the job is written in.`,
        schema: { type: "object", additionalProperties: false, required: ["title", "needs"], properties: {
          title: { ...text, description: "Two to six words, starting with a verb." },
          needs: { ...text, description: "Only if the job can't start without something new from the person each time, such as a customer's message: a short request for it. Otherwise empty." },
        } },
      });
      const current = this.company().jobs.find((j) => j.id === id);
      if (current?.title !== job.title || !str(value.title)) return; // Removed or renamed in the meantime.
      this.folder.write(`jobs/${id}.json`, cleanJob({ ...current, title: value.title, ask: current.ask || (current.schedule?.on ? "" : value.needs) }, this.company().employees));
    } catch { /* The job keeps the start of its text as its name. */ }
  }

  private oldRoutines(list: OldRoutine[]) {
    this.folder.write("routines.json", list.filter((x) => Date.now() - Date.parse(x.at) < KEEP_ROUTINES * 86_400_000).slice(0, 100));
  }

  // ---- Rules and forum

  /** Gives back the rule that already says this, if there is one. */
  private addRule(r: Pick<Rule, "text" | "appliesTo" | "by" | "status"> & { post?: string }) {
    const rules = this.company().rules;
    const same = (t: string) => t.toLowerCase().replace(/\W+/g, " ").trim();
    const known = rules.find((x) => x.status !== "retired" && [x.text, ...x.history.map((h) => h.text)].some((old) => same(old) === same(r.text)));
    if (known) return known;
    const number = Math.max(0, ...rules.map((x) => x.number)) + 1;
    this.folder.write(`rules/${String(number).padStart(3, "0")}.json`, { number, at: now(), history: [], ...r });
  }
  private saveRule(a: any) {
    const c = this.company();
    const text = need(str(a.text, 1000), tr`Write the rule first.`);
    const ids = Array.isArray(a.appliesTo) ? a.appliesTo.filter((i: string) => c.employees.some((e) => e.id === i)) : [];
    if (a.appliesTo !== "everyone") need(ids.length, tr`Choose who follows this rule.`);
    const appliesTo = a.appliesTo === "everyone" ? "everyone" as const : ids;
    if (!a.number) return this.addRule({ text, appliesTo, by: "you", status: "active" });
    const rule = need(c.rules.find((r) => r.number === a.number), tr`This rule doesn't exist.`);
    if (rule.text !== text) rule.history.push({ text: rule.text, until: now() });
    this.folder.write(`rules/${String(rule.number).padStart(3, "0")}.json`, { ...rule, text, appliesTo, status: a.status ?? rule.status });
  }

  private speak(run: Run, answer: Answer) {
    const p = answer.posts[0];
    if (!str(p?.text)) return;
    const post = this.post(run.employee, p.text, str(p.rule) ? { text: str(p.rule, 1000), everyone: p.everyone !== false } : undefined);
    if (post.rule && !this.company().approveRules) this.makeRule(post);
  }
  private post(by: string, text: string, rule?: Post["rule"]) {
    const post: Post = { id: stamp(), by, at: now(), text: str(text), rule };
    this.folder.write(`forum/${post.id}.json`, post);
    return post;
  }
  /** Copies the rule that is stored with a message into the rulebook. No AI is involved. */
  private makeRule(p: Post) {
    const c = this.company();
    const { text, everyone } = ruleFrom(p);
    const known = c.rules.filter((r) => r.post === p.id);
    if (known.some((r) => r.status === "active")) return;
    const same = known[0] ?? this.addRule({ text: str(text, 1000), appliesTo: everyone || !c.employees.some((e) => e.id === p.by) ? "everyone" : [p.by], by: p.by, status: "active", post: p.id });
    if (same?.status === "active") return same;
    if (same) this.folder.write(`rules/${String(same.number).padStart(3, "0")}.json`, { ...same, status: "active" });
  }

  // ---- Everything the screen can ask for

  do(a: any): unknown {
    const c = this.company();
    switch (a?.type) {
      case "picture": {
        // The screen makes it smaller first, so what arrives is an ordinary photo.
        const data = Buffer.from(str(a.data, 2_000_000), "base64"), size = (n: unknown) => Math.min(Math.max(Math.round(Number(n)) || 1, 1), 4000);
        if (!typeOf(data)) throw new Refused(tr`This isn't a picture the app can use.`);
        const all = this.company().pictures;
        if (all.length >= 24) throw new Refused(tr`That are 24 pictures already. Take one out first.`);
        const id = randomBytes(4).toString("hex");
        this.folder.keepPhoto(id, data);
        this.folder.write("pictures.json", [...all, { id, name: str(a.name, 80) || "Picture", width: size(a.width), height: size(a.height) }]);
        return id;
      }
      case "pictureName": case "pictureOut": {
        const all = this.company().pictures;
        // The file stays, because a finished ad may use it.
        this.folder.write("pictures.json", a.type === "pictureOut" ? all.filter((x) => x.id !== a.id) : all.map((x) => (x.id === a.id ? { ...x, name: str(a.name, 80) || x.name } : x)));
        return;
      }
      case "run": return this.start(str(a.job), { by: "you" }, str(a.request));
      case "again": {
        const r = this.run(a.run), { plan, line } = r.trigger;
        return this.start(r.job, { by: "you", ...(plan ? { plan, line } : {}) }, r.request, 0, plan ? { title: r.title } : {});
      }
      case "plan": {
        const by = need(leaders(c).find((id) => id === a.by) ?? coordinatorOf(c), tr`Someone has to lead the team to make a plan. Choose a coordinator on the Team page.`);
        need(below(c, by).length, tr`There is nobody on this team yet.`);
        need(!c.plans.some((p) => p.status === "working" || p.status === "ready"), tr`There is already a plan waiting for you. Decide about that one first.`);
        const plan: Plan = { id: stamp(), at: now(), by, goal: str(a.goal, 4000) || ANY_GOAL, summary: "", lines: [], status: "working", talk: [], costs: [] };
        this.planning(plan);
        return plan.id;
      }
      // What the person thinks of a result goes to whoever leads everyone, who makes a plan from it. Like any plan, it waits for their yes.
      case "feedback": {
        const r = this.run(a.run), text = need(str(a.text, 4000), tr`Say what should change.`);
        const by = need(hearsAbout(c, r), tr`This work is already used somewhere, so it can't be changed anymore. Ask for a new one instead.`);
        need(!c.plans.some((p) => p.status === "working" || p.status === "ready"), tr`There is already a plan waiting for you. Decide about that one first.`);
        const first = askedFor(c, r), made = c.plans.find((p) => p.id === first.trigger.plan), piece = piecesOf(r.result ?? r.draft)?.pieces.find((p) => p.n === a.piece);
        const plan: Plan = { id: stamp(), at: now(), by, goal: text, summary: "", lines: [], status: "working", talk: [], costs: [],
          about: { run: r.id, title: workBehind(c, r).all.some(isPrivate) ? r.title : headline(r), asked: (made ? made.about?.asked ?? made.goal : first.request || first.title).slice(0, 4000), ...(piece ? { piece: { n: piece.n, title: piece.title } } : {}), ...(r.closes || first.closes ? { closes: true } : {}) } };
        this.planning(plan);
        if (r.unread) this.save({ ...r, unread: undefined });
        if (a.saveAsRule) this.addRule({ text, appliesTo: "everyone", by: "you", status: "active" });
        return plan.id;
      }
      case "planTalk": { const p = this.plan(a.plan); return this.planning({ ...answered(p, a.answers, a.extra), talk: [...p.talk, { by: "you", at: now(), text: need(str(a.text, 4000), tr`Write what should change.`) }] }); }
      case "planAgain": return this.planning(this.plan(a.plan));
      case "planStop": return this.stopPlan(this.plan(a.plan, "working"));
      case "planDrop": return this.savePlan({ ...this.plan(a.plan), status: "dropped" });
      case "planApprove": {
        const p = this.plan(a.plan), next = answered(p, a.answers, a.extra);
        this.canStart(next);
        const said = (x: Plan) => JSON.stringify([x.extra, (x.questions ?? []).map((q) => (q.answer === q.assume ? undefined : q.answer))]);
        // The briefs were written before these answers, so they get one more look, unless the person only confirmed what they already stand on. Without the money for it, the work starts as it is.
        if (said(p) === said(next) || !linesOf(next).some(canFit) || spentToday(c) + PLAN_COST > c.dailyLimitUsd) return this.approvePlan(next);
        this.jobsDone.push(this.fitPlan(next).catch((e) => console.error(e instanceof Error ? e.message : e)));
        return;
      }
      case "planLine": {
        const p = this.plan(a.plan);
        const old = need(p.lines.find((l) => l.id === a.line?.id), tr`This line isn't in the plan anymore.`);
        // A job belongs to one person, so a line that goes to somebody else needs another one. A routine does its job the way it's written, so other words need another one too.
        const same = !a.line.employee || a.line.employee === old.employee, reworded = !!a.line.repeats && str(a.line.brief) !== old.brief;
        const [line] = cleanLines(c, p.by, [{ ...old, ...a.line, after: [], job: same && !reworded ? old.job : undefined }]);
        need(line, a.line.repeats && leaders(c).includes(a.line.employee) ? tr`A manager's work can't repeat by itself. Choose an employee, or let it happen once.` : tr`Say what should be done, and by whom.`);
        const wants = Array.isArray(a.line.after) ? a.line.after : needs(old);
        const first = line.repeats ? [] : linesOf(p).filter((l) => wants.includes(l.id) && !l.repeats && !leadsTo(p, l, old.id));
        const kept = first.find((l) => !mayPass(c, l, line));
        if (kept) throw new Refused(tr`“${kept.title}” reads a connected tool, so its result can only go to a manager, or to somebody who reads one too.`);
        return this.savePlan({ ...p, lines: p.lines.map((l) => (l === old ? { ...line, id: old.id, ...(old.edited || line.brief !== old.brief ? { edited: true } : {}), ...(first.length ? { after: first.map((x) => x.id) } : {}) } : line.repeats && needs(l).includes(old.id) ? { ...l, after: needs(l).filter((x) => x !== old.id) } : l)) });
      }
      // While the plan runs, only what hasn't started can still go.
      case "planRemove": {
        const p = need(c.plans.find((x) => x.id === a.plan && (x.status === "ready" || x.status === "approved")), tr`This plan doesn't exist anymore.`);
        const line = need(p.lines.find((l) => l.id === a.line), tr`This line isn't in the plan anymore.`);
        need(p.status === "ready" || (!line.run && !line.repeats) || a.back, tr`This already started. Stop it on the board, or change the routine on the Routines page.`);
        this.savePlan({ ...p, lines: p.lines.map((l) => (l === line ? { ...l, removed: a.back ? undefined : true } : l)) });
        return this.tick();
      }
      // What already runs goes on, and so do the routines.
      case "planEnd": { this.savePlan({ ...this.plan(a.plan, "approved"), endedAt: now() }); for (const [key, stop] of this.busy) if (key.startsWith(`${a.plan}/`)) stop.abort(); return; }
      case "planStart": { const s = this.plan(a.plan, "approved"); const l = need(s.lines.find((x) => x.id === a.line), tr`This line isn't in the plan anymore.`); const is = lineState(c, s, l).is;
        // The text at the end can be written again from the same findings, which is much cheaper than the whole plan.
        need(["later", "blocked", "problem", "failed", "stopped"].includes(is) || (is === "done" && closes(s, l)), tr`This is already running.`); return this.startLine(s.id, l.id); }
      case "respond": return this.respond(a);
      case "stop": return a.run === "all" ? this.stopAll() : this.stop(str(a.run));
      case "read": {
        for (const r of c.runs.filter((x) => x.unread && (a.run === "all" || x.id === a.run))) this.save({ ...r, unread: undefined });
        return;
      }
      case "fill": {
        const r = need(c.runs.find((x) => x.id === a.run && x.status === "done" && x.result), tr`This result isn't there anymore.`);
        const values = Object.fromEntries(Object.entries(a.values && typeof a.values === "object" ? a.values : {}).map(([gap, v]) => [gap, str(v, 500).replace(/\s+/g, " ")]));
        const result = fillGaps(r.result!, values);
        need(result !== r.result, tr`Fill in at least one of them.`);
        return this.save({ ...r, result });
      }
      case "used": {
        const r = need(c.runs.find((x) => x.id === a.run && x.status === "done" && x.result), tr`This result isn't there anymore.`);
        need(piecesOf(r.result!)?.pieces.some((p) => p.n === a.piece), tr`This part isn't there anymore.`);
        const others = (r.used ?? []).filter((n) => n !== a.piece);
        return this.save({ ...r, used: a.on ? [...others, a.piece] : others });
      }
      case "saveRule": return this.saveRule(a);
      case "post": return this.post("you", need(str(a.text), tr`Write the message first.`)).id;
      case "makeRule": {
        const same = this.makeRule(need(c.posts.find((x) => x.id === a.post), tr`This message doesn't exist.`));
        if (same) throw new Refused(tr`Rule ${same.number} already says this.`);
        return;
      }
      case "saveEmployee": {
        const e = a.employee as Employee;
        need(str(e?.name), tr`Give the employee a name.`);
        const id = c.employees.some((x) => x.id === e.id) ? e.id : slug(e.name, c.employees.map((x) => x.id));
        const manager = e.manager && c.employees.some((x) => x.id === e.manager && x.id !== id) ? e.manager : undefined;
        const saved: Employee = { id, name: str(e.name, 60), role: str(e.role, 80), color: slug(str(e.color)), shape: slug(str(e.shape)), instructions: str(e.instructions), ...(e.leads ? { leads: true } : {}), ...(e.offline ? { offline: true } : {}), ...(e.draws ? { draws: true } : {}), manager };
        // The people chosen for a manager's team report to them from now on. The ones taken out go back to the usual place.
        const team: string[] = !e.leads ? [] : Array.isArray(a.team) ? a.team : c.employees.filter((x) => x.manager === id).map((x) => x.id);
        const others = c.employees.map((x) => (x.id === id || (x.manager === id) === team.includes(x.id) ? x : { ...x, manager: team.includes(x.id) ? id : undefined }));
        const after = { ...c, employees: others.some((x) => x.id === id) ? others.map((x) => (x.id === id ? saved : x)) : [...others, saved] };
        this.change(c, after, a.stop, () => this.arrange(c, after, a.takes));
        return id;
      }
      case "move": {
        need(c.employees.some((x) => x.id === a.id) && (a.boss === "you" || c.employees.some((x) => x.id === a.boss)), tr`This employee doesn't exist.`);
        need(canMove(c, a.id, a.boss), tr`They can't report to this person.`);
        const after = moveUnder(c, a.id, a.boss);
        return this.change(c, after, a.stop, () => this.arrange(c, after, a.takes));
      }
      case "applyTeam": return this.applyTeam(a);
      case "removeEmployee": {
        const e = need(c.employees.find((x) => x.id === a.id), tr`This employee doesn't exist.`);
        need(c.employees.length > 1, tr`A company needs at least one employee.`);
        if (c.coordinator === e.id && ["coordinator", "director"].includes(c.structure) || c.director === e.id && c.structure === "director") {
          throw new Refused(tr`${e.name} leads the team. Change the structure first.`);
        }
        // Their people move up to whoever they reported to.
        const employees = c.employees.filter((x) => x !== e).map((x) => (x.manager === e.id ? { ...x, manager: e.manager } : x));
        return this.change(c, { ...c, employees }, a.stop, () => {
          for (const x of employees) if (!c.employees.includes(x)) this.folder.write(`employees/${x.id}.md`, writeCard(x));
          c.jobs.filter((j) => j.employee === e.id).forEach((j) => this.folder.remove(`jobs/${j.id}.json`));
          this.folder.remove(`employees/${e.id}.md`);
        });
      }
      case "saveJob": {
        const job = dated(cleanJob(a.job, c.employees), c.jobs.find((j) => j.id === a.job.id));
        if (leaders(c).includes(job.employee) && c.jobs.find((j) => j.id === a.job.id)?.employee !== job.employee) {
          throw new Refused(tr`${c.employees.find((e) => e.id === job.employee)!.name} is a manager, and managers don't have jobs. Give it to an employee.`);
        }
        const id = c.jobs.some((j) => j.id === a.job.id) ? a.job.id : slug(job.title, ["forum", ...c.jobs.map((j) => j.id)]);
        this.folder.write(`jobs/${id}.json`, job);
        if (!str(a.job.title)) this.jobsDone.push(this.nameJob(id, job));
        return id;
      }
      case "saveRoutine": {
        const { id, ...job } = need(c.jobs.find((j) => j.id === a.job), tr`This job doesn't exist.`);
        if (job.ask) throw new Refused(tr`This job needs something from you each time, so it can't start by itself.`);
        this.folder.write(`jobs/${id}.json`, dated(cleanJob({ ...job, schedule: { on: true, days: a.days, time: a.time } }, c.employees), job));
        return this.tick();
      }
      // Only the routine goes. The job stays, and the routine can come back for some days.
      case "removeRoutine": {
        const { id, schedule, ...job } = need(c.jobs.find((j) => j.id === a.job && j.schedule?.on), tr`This routine doesn't exist anymore.`);
        this.oldRoutines([{ job: id, title: job.title, days: schedule!.days, time: schedule!.time, at: now() }, ...c.oldRoutines]);
        return this.folder.write(`jobs/${id}.json`, job);
      }
      case "restoreRoutine": {
        const old = need(c.oldRoutines.find((x) => x.job === a.job && x.at === a.at), tr`This routine isn't in the bin anymore.`);
        const job = need(c.jobs.find((j) => j.id === old.job), tr`The job of this routine was deleted, so it can't start anymore.`);
        need(!job.schedule?.on, tr`“${job.title}” already has another routine. Delete that one first.`);
        this.do({ type: "saveRoutine", job: old.job, days: old.days, time: old.time });
        return this.oldRoutines(c.oldRoutines.filter((x) => x !== old));
      }
      case "skipRoutine": {
        const { id, ...job } = need(c.jobs.find((j) => j.id === a.job && j.schedule?.on), tr`This routine doesn't exist anymore.`);
        const { skip = [], ...schedule } = job.schedule!;
        need(/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(a.slot) && a.slot.endsWith(schedule.time), tr`This time isn't part of the routine anymore.`);
        const day = clock(c.timezone, new Date()).day, now = [...skip.filter((x) => x !== a.slot && x >= day), ...(a.on ? [a.slot] : [])]; // What is over can go.
        return this.folder.write(`jobs/${id}.json`, { ...job, schedule: { ...schedule, ...(now.length ? { skip: now } : {}) } });
      }
      case "removeJob": return this.folder.remove(`jobs/${need(c.jobs.find((j) => j.id === a.id), tr`This job doesn't exist.`).id}.json`);
      case "saveCompany": {
        const { about, ...changes } = a.changes ?? {};
        const settings = cleanSettings({ ...c, ...changes }, c.employees);
        const after = { ...c, structure: settings.structure, coordinator: settings.coordinator, director: settings.director };
        return this.change(c, after, a.stop, () => {
          if (about !== undefined) this.folder.write("about.md", str(about) + "\n");
          this.folder.write("company.json", settings);
          this.arrange(c, after, a.takes);
        });
      }
      default: throw new Refused(tr`The app doesn't know this action.`);
    }
  }
}

const named = (c: Company, ids: string[]) => listed(ids.map((id) => (id === "database" ? tr`your database` : toolName(c, id))));
/** The AI that does the work: the chosen one, or another that is connected. What is private never moves to DeepSeek, and neither does anything else by itself. */
export function ready(ai: Ai, secret = false): Ai {
  const has = (x: Ai) => (x === "chatgpt" ? !!chatgptBy(secret) : !!process.env[x === "deepseek" ? "DEEPSEEK_API_KEY" : "ANTHROPIC_API_KEY"]);
  if (has(ai)) return ai;
  // With nothing connected, the message about the missing key should name the right one.
  return (["claude", "chatgpt"] as const).find(has) ?? (ai === "chatgpt" || signedIn() ? "chatgpt" : ai === "deepseek" ? "claude" : ai);
}
/** The work counts toward the person's ChatGPT plan and costs no money. */
export const onPlan = (ai: Ai, secret = false) => (ai === "chatgpt" && chatgptBy(secret) === "plan") || undefined;
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const money = (v: unknown, message: string) => {
  const n = Number(v);
  if (!(n > 0 && n <= 100)) throw new Refused(message);
  return Math.round(n * 100) / 100;
};

/** Remembers since when a routine is the way it is. A changed one starts fresh, so nothing stays skipped by accident. */
function dated<T extends Omit<Job, "id">>(job: T, old?: Pick<Job, "schedule">): T {
  const s = job.schedule, was = old?.schedule;
  if (!s?.on) return job;
  const same = was?.on && was.time === s.time && [...was.days].sort().join() === [...s.days].sort().join();
  return { ...job, schedule: { on: true, days: s.days, time: s.time, ...(same ? { ...(was.since ? { since: was.since } : {}), ...(was.skip ? { skip: was.skip } : {}) } : { since: now() }) } };
}

export function cleanJob(j: any, employees: { id: string }[]): Omit<Job, "id"> {
  const instructions = need(str(j?.instructions), tr`Write what the employee should do.`);
  need(employees.some((e) => e.id === j.employee), tr`Choose who does this job.`);
  const uses = [...new Set((Array.isArray(j.uses) ? j.uses : []).filter((u: unknown) => typeof u === "string" && slug(u) === u))].slice(0, 5) as string[];
  const s = j.schedule;
  if (s?.on) {
    need(/^([01]\d|2[0-3]):[0-5]\d$/.test(s.time) && Array.isArray(s.days) && s.days.length, tr`Choose the days and the time for the routine.`);
    if (str(j.ask)) throw new Refused(tr`A job that needs something from you can't run on a schedule.`);
  }
  return {
    title: str(j.title, 120) || titleFrom(instructions), employee: j.employee, instructions,
    autonomy: ["auto", "review", "always", "prepare", "human"].includes(j.autonomy) ? j.autonomy : "review",
    maxCostUsd: money(j.maxCostUsd ?? 0.5, tr`The cost limit must be between US$0.01 and US$100.`),
    ...(j.toBlog && !j.data && !uses.length ? { toBlog: true } : {}), ...(j.data ? { data: true } : {}), ...(uses.length ? { uses } : {}),
    ...(str(j.ask) ? { ask: str(j.ask, 300) } : {}),
    ...(s?.time ? { schedule: { on: !!s.on, time: str(s.time, 5), days: (s.days ?? []).filter((d: unknown) => Number.isInteger(d) && (d as number) >= 0 && (d as number) < 7), ...(str(s.since) ? { since: str(s.since, 40) } : {}), ...(Array.isArray(s.skip) && s.skip.length ? { skip: s.skip.slice(0, 20).map((x: unknown) => str(x, 20)) } : {}) } } : {}),
  };
}

export function cleanSettings(c: any, employees: { id: string }[]): Settings {
  const has = (id: unknown) => employees.some((e) => e.id === id);
  const structure = ["direct", "open", "coordinator", "director"].includes(c.structure) ? c.structure : "direct";
  if (structure === "coordinator" || structure === "director") need(has(c.coordinator), tr`Choose who coordinates the team.`);
  if (structure === "director") need(has(c.director) && c.director !== c.coordinator, tr`Choose a director who isn't the coordinator.`);
  try { new Intl.DateTimeFormat("en", { timeZone: c.timezone }); } catch { throw new Refused(tr`This time zone doesn't exist.`); }
  return {
    name: need(str(c.name, 80), tr`Give the company a name.`), timezone: c.timezone, language: str(c.language, 60) || "English",
    dailyLimitUsd: money(c.dailyLimitUsd, tr`The daily limit must be between US$0.01 and US$100.`),
    structure, ...(has(c.coordinator) ? { coordinator: c.coordinator } : {}), ...(has(c.director) ? { director: c.director } : {}),
    approveRules: c.approveRules !== false, ai: c.ai in AIS ? c.ai : "deepseek", leadAi: c.leadAi in AIS ? c.leadAi : "claude",
  };
}
