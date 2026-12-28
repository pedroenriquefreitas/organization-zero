// Runs a company: who works on what, when to stop for the person, and what happens after each answer.
import {
  canTalk, clock, overLimit, readCompany, rulesFor, slug, titleFrom, writeCard,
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
      autonomy: job.autonomy, instructions: job.instructions, maxCostUsd: job.maxCostUsd,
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
      next.startedAt ??= now();
      this.save(next);
      this.jobsDone.push(this.work(next).finally(() => { this.busy.delete(next.id); this.tick(); })
        // For example when the company's folder was deleted by hand. The other companies keep going.
        .catch((e) => console.error(`${next.title}: ${e instanceof Error ? e.message : e}`)));
    }
  }

  // ---- Doing the work

  private async work(run: Run) {
    const stop = new AbortController();
    this.busy.set(run.id, stop);
    try {
      const answer = await this.think(run, stop.signal);
      if (stop.signal.aborted) return;
      if (answer.status === "question" && answer.question) {
        run.talk.push({ by: "employee", at: now(), text: answer.question });
        return this.wait(run, "question", answer.question);
      }
      run.draft = answer.work;
      run.handoffs = answer.handoffs;
      run.redo = run.checked = false;
      run.resultBy = undefined;
      this.speak(run, answer);
      if (run.kind === "job") {
        if (answer.status === "check") return this.wait(run, "check", "");
        if (run.autonomy === "review" || run.autonomy === "prepare") return this.wait(run, run.autonomy, "");
      }
      this.finish(run, "employee");
    } catch (e) {
      if (stop.signal.aborted) return;
      run.status = "failed";
      run.finishedAt = now();
      run.error = e instanceof Error ? e.message : String(e);
      this.save(run);
    }
  }

  private async think(run: Run, signal: AbortSignal): Promise<Answer> {
    const c = this.company();
    need(c.employees.some((e) => e.id === run.employee), "This employee left the company.");
    // Keep the rules exactly as the employee saw them, so "why" stays true after a rule changes.
    const given = rulesFor(c, run.employee).map(({ number, text }) => ({ number, text }));
    run.rules = given;
    this.save(run);
    try {
      const { value, costUsd } = await this.brain({
        model: c.model, system: systemFor(c, run), prompt: promptFor(c, run), schema: answerSchema,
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
    if (text) run.talk.push({ by: "you", at: now(), text });
    const byHand = str(a.work, 100000);
    let finished = false;
    if (a.answer === "change" && (kind === "check" || kind === "review")) {
      need(text, "Say what should change.");
      run.redo = true;
    } else if (kind === "question") need(text, "Write your answer first.");
    else if (kind === "prepare" || kind === "human") {
      run.draft = need(byHand, "Add your work first.");
      run.resultBy = "you";
      finished = true;
    } else if (a.answer === "approve") {
      if (byHand && byHand !== run.draft.trim()) {
        run.draft = byHand;
        run.resultBy = "you";
      }
      if (kind === "check") run.checked = true;
      else finished = true;
    } else throw new Refused("Choose an answer first.");
    if (text && a.saveAsRule) this.addRule({ text, appliesTo: [run.employee], by: "you", status: "active" });
    run.waiting = undefined;
    if (finished) return this.finish(run, run.resultBy ?? "employee");
    run.status = "next";
    this.save(run);
    this.tick();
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

  /** Gives a new job a good name, and notices if it needs something from the person each time. Costs a fraction of a cent. */
  private async nameJob(id: string, job: Omit<Job, "id">) {
    const text = { type: "string" };
    try {
      const { value } = await this.brain({
        model: "claude-haiku-5-5", web: false, maxCostUsd: 0.02,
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
      kind: "discuss", job: "forum", title: "Answer in the forum", employee, trigger: { by: "employee" }, instructions: "Read the post and answer it.",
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
        if (!str(a.job.title)) this.jobsDone.push(this.nameJob(id, job));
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
const money = (v: unknown, message: string) => {
  const n = Number(v);
  if (!(n > 0 && n <= 100)) throw new Refused(message);
  return Math.round(n * 100) / 100;
};

export function cleanJob(j: any, employees: { id: string }[]): Omit<Job, "id"> {
  const instructions = need(str(j?.instructions), "Write what the employee should do.");
  need(employees.some((e) => e.id === j.employee), "Choose who does this job.");
  const s = j.schedule;
  if (s?.on) {
    need(/^([01]\d|2[0-3]):[0-5]\d$/.test(s.time) && Array.isArray(s.days) && s.days.length, "Choose the days and the time for the routine.");
    if (str(j.ask)) throw new Refused("A job that needs something from you can't run on a schedule.");
  }
  return {
    title: str(j.title, 120) || titleFrom(instructions), employee: j.employee, instructions,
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
