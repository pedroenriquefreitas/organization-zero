// Runs a company: who works on what, when to stop for the person, and what happens after each answer.
import {
  canTalk, clock, overLimit, readCompany, rulesFor, slug, writeCard,
  type Company, type Employee, type Job, type Post, type Rule, type Run, type Settings, type Trigger,
} from "../shared/model.ts";
import { AgentError, answerSchema, promptFor, systemFor, type Answer, type Brain } from "./agent.ts";
import { Folder } from "./folder.ts";

/** A problem the person can understand and fix. */
export class Refused extends Error {}

const MAX_CHAIN = 6; // Work passed from agent to agent stops here, so it can't go around forever.
const now = () => new Date().toISOString();
const need = <T>(value: T | undefined | null | false | "", message: string): T => {
  if (!value) throw new Refused(message);
  return value as T;
};
const str = (v: unknown, max = 20000) => (typeof v === "string" ? v.trim().slice(0, max) : "");
let counter = 0;
const stamp = () => `${now().replace(/[:.]/g, "-")}-${(counter++ % 1000).toString().padStart(3, "0")}`;

export class Office {
  readonly folder: Folder;
  private busy = new Map<string, AbortController>(); // Runs being worked on right now.
  private jobsDone: Promise<unknown>[] = [];

  constructor(dir: string, private brain: Brain) {
    this.folder = new Folder(dir);
    // After a restart nothing is really working, so say so instead of showing it forever.
    for (const run of this.company().runs.filter((r) => r.status === "working")) {
      run.status = "failed";
      run.error = "The app was closed while this was running.";
      run.finishedAt = now();
      run.costs.push({ at: now(), usd: run.maxCostUsd }); // The real cost is unknown, so count the most it could be.
      this.save(run);
    }
  }

  company(): Company { return readCompany(this.folder.read()); }
  private save(run: Run) { this.folder.write(`runs/${run.id}.json`, run); }
  private run(id: unknown): Run { return need(this.company().runs.find((r) => r.id === id), "This work doesn't exist anymore."); }

  /** Waits until nobody is working. Used by tests. */
  async quiet() { while (this.jobsDone.length) await Promise.all(this.jobsDone.splice(0)); }

  // ---- Starting work

  start(jobId: string, trigger: Trigger = { by: "you" }, request = "", depth = 0) {
    const c = this.company();
    const job = need(c.jobs.find((j) => j.id === jobId), "This job doesn't exist.");
    need(c.employees.some((e) => e.id === job.employee), "Nobody owns this job. Choose an employee for it.");
    if (job.ask && !request) throw new Refused(job.ask);
    const run = this.newRun({
      job: job.id, title: job.title, employee: job.employee, trigger, request, depth,
      autonomy: job.autonomy, steps: job.steps, maxCostUsd: job.maxCostUsd,
    });
    if (job.autonomy === "human") this.wait(run, "human", "");
    else this.save(run);
    this.tick();
    return run.id;
  }
  private newRun(over: Partial<Run> & Pick<Run, "job" | "title" | "employee" | "trigger">): Run {
    return {
      id: `${stamp()}-${over.job}`.slice(0, 90), kind: "job", status: "next", request: "", depth: 0, autonomy: "auto", steps: [], maxCostUsd: 0.5,
      createdAt: now(), step: 0, activity: [], material: [], draft: "", talk: [], decisions: [], rules: [], handoffs: [], costs: [], ...over,
    };
  }

  /** Gives each free employee their next job, and starts the routines that are due. */
  tick(date = new Date()) {
    let c = this.company();
    const { day, time, weekday } = clock(c.timezone, date);
    for (const job of c.jobs) {
      const s = job.schedule;
      const slot = `${day} ${s?.time}`;
      // A routine starts within ten minutes of its time. If the app was closed, it waits for the next day.
      if (!s?.on || job.ask || !s.days.includes(weekday) || time < s.time || minutes(time) - minutes(s.time) > 10) continue;
      if (c.runs.some((r) => r.job === job.id && r.trigger.slot === slot)) continue;
      this.start(job.id, { by: "schedule", slot });
      c = this.company();
    }
    for (const e of c.employees) {
      c = this.company();
      if (c.runs.some((r) => r.employee === e.id && r.status === "working")) continue;
      const next = c.runs.filter((r) => r.employee === e.id && r.status === "next").at(-1);
      if (!next || overLimit(c, next, date)) continue;
      next.status = "working";
      this.save(next);
      this.jobsDone.push(this.work(next).finally(() => { this.busy.delete(next.id); this.tick(); }));
    }
  }

  // ---- Doing the work

  private async work(run: Run) {
    const stop = new AbortController();
    this.busy.set(run.id, stop);
    try {
      while (run.redo || run.step < run.steps.length) {
        const step = run.steps[run.step];
        if (!run.redo && step.do) {
          await this.fixedStep(run, step.do, step.url);
          if (stop.signal.aborted) return;
          run.step++;
          this.save(run);
          continue;
        }
        const [from, to] = run.redo ? run.last! : [run.step, groupEnd(run)];
        const answer = await this.think(run, from, to, stop.signal);
        if (stop.signal.aborted) return;
        if (answer.status === "question" && answer.question) {
          run.talk.push({ by: "employee", at: now(), text: answer.question });
          return this.wait(run, "question", answer.question);
        }
        run.draft = answer.work;
        run.handoffs = answer.handoffs;
        run.last = [from, to];
        run.step = to;
        run.redo = false;
        this.speak(run, answer);
        if (run.kind === "discuss") break;
        const more = run.steps.slice(to).some((s) => !s.do);
        if (more && run.steps[to - 1].stop) return this.wait(run, "check", "");
        if (!more && run.autonomy === "review" && !run.approved) return this.wait(run, "review", "");
        if (!more && run.autonomy === "prepare") return this.wait(run, "prepare", "");
      }
      this.finish(run, run.resultBy ?? "employee");
    } catch (e) {
      if (stop.signal.aborted) return;
      run.status = "failed";
      run.finishedAt = now();
      run.error = e instanceof Error ? e.message : String(e);
      this.save(run);
    }
  }

  private async think(run: Run, from: number, to: number, signal: AbortSignal): Promise<Answer> {
    const c = this.company();
    need(c.employees.some((e) => e.id === run.employee), "This employee left the company.");
    // Keep the rules exactly as the employee saw them, so "why" stays true after a rule changes.
    const given = rulesFor(c, run.employee).map(({ number, text }) => ({ number, text }));
    run.rules = given;
    this.save(run);
    try {
      const { value, costUsd } = await this.brain({
        model: c.model, system: systemFor(c, run), prompt: promptFor(c, run, from, to), schema: answerSchema,
        web: run.kind === "job", maxCostUsd: run.maxCostUsd, signal,
        onActivity: (kind, text) => {
          if (signal.aborted) return;
          run.activity.push({ at: now(), kind, text });
          this.save(run);
        },
      });
      if (!signal.aborted) run.costs.push({ at: now(), usd: costUsd });
      const a = value as Answer;
      const seen = new Set(given.map((r) => r.number));
      const decisions = (a.decisions ?? []).slice(0, 8).map((d) => ({ ...d, rules: (d.rules ?? []).filter((n) => seen.has(n)) }));
      run.decisions = run.redo ? decisions : [...run.decisions, ...decisions];
      if (a.status !== "question" && !(run.kind === "discuss" ? a.reply : a.work)?.trim()) throw new Error("It finished without delivering anything.");
      return { ...a, handoffs: a.handoffs ?? [], posts: a.posts ?? [], rules: a.rules ?? [] };
    } catch (e) {
      if (e instanceof AgentError && !signal.aborted) run.costs.push({ at: now(), usd: e.costUsd });
      throw e;
    }
  }

  /** Steps the app does by itself, the same way every time. */
  private async fixedStep(run: Run, what: "fetch" | "save", url?: string) {
    if (what === "fetch") {
      const target = new URL(need(url, "This step needs a web address."));
      if (!/^https?:$/.test(target.protocol)) throw new Refused("This step needs an address that starts with https.");
      const res = await fetch(target, { signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error(`The page ${target.host} answered with error ${res.status}.`);
      const page = (await res.text()).replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 20000);
      run.material.push(`From ${target.href}:\n${page}`);
      run.activity.push({ at: now(), kind: "app", text: `The app opened ${target.host}` });
    } else {
      const file = `files/${run.id}.md`;
      this.folder.write(file, run.draft);
      run.activity.push({ at: now(), kind: "app", text: `The app saved ${file}` });
    }
  }

  private wait(run: Run, kind: NonNullable<Run["waiting"]>["kind"], text: string) {
    run.status = "waiting";
    run.waiting = { kind, text, at: now() };
    this.save(run);
  }

  private finish(run: Run, by: "you" | "employee") {
    run.status = "done";
    run.result = run.draft;
    run.resultBy = by;
    run.finishedAt = now();
    run.waiting = undefined;
    const c = this.company();
    const passOn = (job: Job | undefined, trigger: Trigger, request: string) => {
      const name = c.employees.find((e) => e.id === job?.employee)?.name;
      const problem = !job || !name ? "that job doesn't exist"
        : job.employee === run.employee ? "it was for the same employee"
          : !canTalk(c, run.employee, job.employee) ? `the org chart doesn't connect them`
            : run.depth >= MAX_CHAIN ? "this chain of work got too long" : "";
      if (problem) run.activity.push({ at: now(), kind: "app", text: `The app stopped a handoff${name ? ` to ${name}` : ""}, because ${problem}` });
      return problem ? undefined : () => this.start(job!.id, trigger, request, run.depth + 1);
    };
    const starts = run.kind === "job" ? run.handoffs.slice(0, 5).map((h) =>
      passOn(c.jobs.find((j) => j.id === h.job), { by: "employee", employee: run.employee, run: run.id, reportBack: h.reportBack }, str(h.request) || run.title)) : [];
    if (run.trigger.by === "employee" && run.trigger.reportBack) {
      const asked = c.runs.find((r) => r.id === run.trigger.run);
      const me = c.employees.find((e) => e.id === run.employee)?.name;
      starts.push(passOn(c.jobs.find((j) => j.id === asked?.job), { by: "employee", employee: run.employee, run: run.id },
        `${me} finished "${run.title}", which you asked for. Decide what comes next. Don't ask for the same work again.\n\nThe result:\n${run.result}`));
    }
    this.save(run);
    for (const begin of starts) begin?.();
    if (run.kind === "discuss" && run.nextUp?.length) this.discuss(run.post!, run.nextUp);
  }

  // ---- The person's answers

  private respond(a: any) {
    const run = this.run(a.run);
    const kind = need(run.status === "waiting" && run.waiting, "This was already answered.").kind;
    const text = str(a.text);
    if (a.answer === "stop") return this.stop(run.id);
    const say = () => text && run.talk.push({ by: "you", at: now(), text });
    if (a.answer === "change" && (kind === "check" || kind === "review")) {
      need(text, "Say what should change.");
      run.redo = true;
    } else if (kind === "question") need(text, "Write your answer first.");
    else if (kind === "prepare" || kind === "human") {
      run.draft = need(str(a.work, 100000), "Add your work first.");
      run.resultBy = "you";
      run.step = run.steps.findLastIndex((s) => !s.do) + 1;
    } else if (a.answer === "approve") {
      if (str(a.work, 100000) && a.work.trim() !== run.draft.trim()) {
        run.draft = str(a.work, 100000);
        run.resultBy = "you";
      }
      if (kind === "review") run.approved = true;
    } else throw new Refused("Choose an answer first.");
    say();
    if (text && a.saveAsRule) this.addRule({ text, appliesTo: [run.employee], by: "you", status: "active" });
    run.waiting = undefined;
    run.status = "next";
    const thinking = run.redo || run.steps.slice(run.step).some((s) => !s.do);
    if (thinking) { this.save(run); return this.tick(); }
    // Only fixed steps are left. They cost nothing, so there is no need to wait in line.
    this.save(run);
    run.status = "working";
    this.jobsDone.push(this.work(run).finally(() => { this.busy.delete(run.id); this.tick(); }));
  }
  private stop(id: string) {
    const run = this.run(id);
    if (!["next", "working", "waiting"].includes(run.status)) return;
    if (run.status === "working") {
      this.busy.get(id)?.abort();
      run.costs.push({ at: now(), usd: run.maxCostUsd }); // Stopped halfway, so count the most it could have cost.
    }
    run.status = "stopped";
    run.waiting = undefined;
    run.finishedAt = now();
    this.save(run);
    this.tick();
  }

  // ---- Rules and forum

  private addRule(r: Pick<Rule, "text" | "appliesTo" | "by" | "status"> & { post?: string }) {
    const rules = this.company().rules;
    const same = (t: string) => t.toLowerCase().replace(/\W+/g, " ").trim();
    if (rules.some((x) => x.status !== "retired" && [x.text, ...x.history.map((h) => h.text)].some((old) => same(old) === same(r.text)))) return;
    const number = Math.max(0, ...rules.map((x) => x.number)) + 1;
    this.folder.write(`rules/${String(number).padStart(3, "0")}.json`, { number, at: now(), history: [], ...r });
  }
  private saveRule(a: any) {
    const c = this.company();
    const text = need(str(a.text, 1000), "Write the rule first.");
    const ids = Array.isArray(a.appliesTo) ? a.appliesTo.filter((i: string) => c.employees.some((e) => e.id === i)) : [];
    if (a.appliesTo !== "everyone") need(ids.length, "Choose who follows this rule.");
    const appliesTo = a.appliesTo === "everyone" ? "everyone" as const : ids;
    if (!a.number) return this.addRule({ text, appliesTo, by: "you", status: "active" });
    const rule = need(c.rules.find((r) => r.number === a.number), "This rule doesn't exist.");
    if (rule.text !== text) rule.history.push({ text: rule.text, until: now() });
    this.folder.write(`rules/${String(rule.number).padStart(3, "0")}.json`, { ...rule, text, appliesTo, status: a.status ?? rule.status });
  }

  private speak(run: Run, answer: Answer) {
    let post = run.post;
    if (run.kind === "discuss") {
      const p = this.company().posts.find((x) => x.id === run.post);
      if (p) this.folder.write(`forum/${p.id}.json`, { ...p, replies: [...p.replies, { by: run.employee, at: now(), text: str(answer.reply) }] });
      run.draft = str(answer.reply);
    } else {
      const p = answer.posts[0];
      if (p && str(p.title) && str(p.text)) post = this.post(run.employee, p.title, p.text);
    }
    if (run.kind === "discuss" && run.nextUp?.length) return;
    for (const r of answer.rules.slice(0, 2)) {
      if (!str(r.text)) continue;
      this.addRule({ text: str(r.text, 1000), appliesTo: r.everyone ? "everyone" : [run.employee], by: run.employee, status: this.company().approveRules ? "proposed" : "active", post });
    }
  }
  private post(by: string, title: string, text: string) {
    const id = stamp();
    const post: Post = { id, by, at: now(), title: str(title, 200), text: str(text), replies: [] };
    this.folder.write(`forum/${id}.json`, post);
    const c = this.company();
    this.discuss(id, c.employees.map((e) => e.id).filter((e) => e !== by).slice(0, c.forumReplies));
    return id;
  }
  /** Colleagues answer one after the other, so each one reads what the others said. */
  private discuss(post: string, who: string[]) {
    const [employee, ...nextUp] = who;
    if (!employee) return;
    this.save(this.newRun({
      kind: "discuss", job: "forum", title: "Answer in the forum", employee, trigger: { by: "employee" }, steps: [{ title: "Read the post and answer" }],
      maxCostUsd: 0.15, post, nextUp,
    }));
    this.tick();
  }

  // ---- Everything the screen can ask for

  do(a: any): unknown {
    const c = this.company();
    switch (a?.type) {
      case "run": return this.start(str(a.job), { by: "you" }, str(a.request));
      case "again": { const r = this.run(a.run); return this.start(r.job, { by: "you" }, r.request); }
      case "respond": return this.respond(a);
      case "stop": return this.stop(str(a.run));
      case "saveRule": return this.saveRule(a);
      case "post": return this.post("you", need(str(a.title), "Give the post a title."), need(str(a.text), "Write the post first."));
      case "reply": {
        const p = need(c.posts.find((x) => x.id === a.post), "This post doesn't exist.");
        this.folder.write(`forum/${p.id}.json`, { ...p, replies: [...p.replies, { by: "you", at: now(), text: need(str(a.text), "Write your answer first.") }] });
        if (a.askTeam) this.discuss(p.id, c.employees.map((e) => e.id).slice(0, c.forumReplies));
        return;
      }
      case "saveEmployee": {
        const e = a.employee as Employee;
        need(str(e?.name), "Give the employee a name.");
        const id = c.employees.some((x) => x.id === e.id) ? e.id : slug(e.name, c.employees.map((x) => x.id));
        this.folder.write(`employees/${id}.md`, writeCard({ name: str(e.name, 60), role: str(e.role, 80), color: slug(str(e.color)), shape: slug(str(e.shape)), instructions: str(e.instructions) }));
        return id;
      }
      case "removeEmployee": {
        const e = need(c.employees.find((x) => x.id === a.id), "This employee doesn't exist.");
        need(c.employees.length > 1, "A company needs at least one employee.");
        if (c.coordinator === e.id && ["coordinator", "director"].includes(c.structure) || c.director === e.id && c.structure === "director") {
          throw new Refused(`${e.name} leads the team. Change the structure first.`);
        }
        c.runs.filter((r) => r.employee === e.id).forEach((r) => this.stop(r.id));
        c.jobs.filter((j) => j.employee === e.id).forEach((j) => this.folder.remove(`jobs/${j.id}.json`));
        return this.folder.remove(`employees/${e.id}.md`);
      }
      case "saveJob": {
        const job = cleanJob(a.job, c.employees);
        const id = c.jobs.some((j) => j.id === a.job.id) ? a.job.id : slug(job.title, ["forum", ...c.jobs.map((j) => j.id)]);
        this.folder.write(`jobs/${id}.json`, job);
        return id;
      }
      case "removeJob": return this.folder.remove(`jobs/${need(c.jobs.find((j) => j.id === a.id), "This job doesn't exist.").id}.json`);
      case "saveCompany": {
        const { about, ...changes } = a.changes ?? {};
        if (about !== undefined) this.folder.write("about.md", str(about) + "\n");
        this.folder.write("company.json", cleanSettings({ ...c, ...changes }, c.employees));
        return this.tick();
      }
      case "record": return this.folder.record(!!a.on);
      default: throw new Refused("The app doesn't know this action.");
    }
  }
}

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
/** Steps the agent can do in one go: up to a fixed step, or a step where the person wants to look. */
function groupEnd(run: Run) {
  let end = run.step + 1;
  while (end < run.steps.length && !run.steps[end].do && !run.steps[end - 1].stop) end++;
  return end;
}
const money = (v: unknown, message: string) => {
  const n = Number(v);
  if (!(n > 0 && n <= 100)) throw new Refused(message);
  return Math.round(n * 100) / 100;
};

export function cleanJob(j: any, employees: { id: string }[]): Omit<Job, "id"> {
  const steps = (Array.isArray(j?.steps) ? j.steps : []).slice(0, 12).filter((s: any) => str(s?.title)).map((s: any) => {
    if (s.do === "fetch" && !/^https?:\/\/\S+$/.test(str(s.url))) throw new Refused("The step that opens a page needs an address that starts with https.");
    return { title: str(s.title, 500), ...(s.do === "fetch" ? { do: "fetch", url: str(s.url, 1000) } : s.do === "save" ? { do: "save" } : s.stop ? { stop: true } : {}) };
  });
  need(str(j?.title), "Give the job a name.");
  need(steps.some((s: any) => !s.do), "Add at least one step for the employee.");
  need(employees.some((e) => e.id === j.employee), "Choose who does this job.");
  const s = j.schedule;
  if (s?.on) {
    need(/^([01]\d|2[0-3]):[0-5]\d$/.test(s.time) && Array.isArray(s.days) && s.days.length, "Choose the days and the time for the routine.");
    if (str(j.ask)) throw new Refused("A job that needs something from you can't run on a schedule.");
  }
  return {
    title: str(j.title, 120), employee: j.employee, steps,
    autonomy: ["auto", "review", "prepare", "human"].includes(j.autonomy) ? j.autonomy : "review",
    maxCostUsd: money(j.maxCostUsd ?? 0.75, "The cost limit must be between US$0.01 and US$100."),
    ...(str(j.ask) ? { ask: str(j.ask, 300) } : {}),
    ...(s?.time ? { schedule: { on: !!s.on, time: str(s.time, 5), days: (s.days ?? []).filter((d: unknown) => Number.isInteger(d) && (d as number) >= 0 && (d as number) < 7) } } : {}),
  };
}

export function cleanSettings(c: any, employees: { id: string }[]): Settings {
  const has = (id: unknown) => employees.some((e) => e.id === id);
  const structure = ["direct", "open", "coordinator", "director"].includes(c.structure) ? c.structure : "direct";
  if (structure === "coordinator" || structure === "director") need(has(c.coordinator), "Choose who coordinates the team.");
  if (structure === "director") need(has(c.director) && c.director !== c.coordinator, "Choose a director who isn't the coordinator.");
  try { new Intl.DateTimeFormat("en", { timeZone: c.timezone }); } catch { throw new Refused("This time zone doesn't exist."); }
  return {
    name: need(str(c.name, 80), "Give the company a name."), timezone: c.timezone, language: str(c.language, 60) || "English",
    model: need(/^claude-[\w-]+$/.test(c.model) && c.model, "Choose a model."),
    dailyLimitUsd: money(c.dailyLimitUsd, "The daily limit must be between US$0.01 and US$100."),
    structure, ...(has(c.coordinator) ? { coordinator: c.coordinator } : {}), ...(has(c.director) ? { director: c.director } : {}),
    approveRules: c.approveRules !== false, forumReplies: Math.min(5, Math.max(0, Math.round(Number(c.forumReplies ?? 2)) || 0)),
  };
}
