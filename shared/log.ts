// What happened in the company, as short lines in order. The terminal shows them.
import { askedFor, askerOf, wayDown, outcome, type Company, type Run } from "./model.ts";

export type Line = { at: string; who: string; text: string; open: string; tone?: "step" | "good" | "bad" | "you" };

const site = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; } };
export function activityText(a: Run["activity"][number]) {
  if (a.kind === "search") return `Searching the web for “${a.text}”`;
  if (a.kind === "read") return `Reading ${site(a.text)}`;
  if (a.kind === "data") return `Asking the database: ${a.text}`;
  if (a.kind === "tool") return `Looking up ${a.text}`;
  return a.text;
}
const brief = (s: string) => { const one = s.replace(/\s+/g, " ").trim(); return one.length > 140 ? `${one.slice(0, 139)}…` : one; };

export function logOf(c: Company, max = 200): Line[] {
  const name = (id?: string) => c.employees.find((e) => e.id === id)?.name ?? "a colleague";
  const lines: Line[] = [];
  for (const r of c.runs) {
    const add = (at: string | undefined, text: string, tone?: Line["tone"], who = r.employee) => at && lines.push({ at, who, text: brief(text), tone, open: `work/${r.id}` });
    if (r.kind === "job") {
      if (r.trigger.plan && !r.trigger.run) {
        const by = askerOf(c, r), boss = by === "you" ? undefined : wayDown(c, by, r.employee).at(-1)![0];
        add(r.createdAt, `Asked ${name(r.employee)}${boss && boss !== by ? `, on ${name(boss)}'s team` : ""}: ${r.title}`, undefined, by);
      }
      else if (r.trigger.by === "you") add(r.createdAt, `Asked ${name(r.employee)}: ${r.title}`, "you", "you");
      if (r.trigger.wrapUp) add(r.createdAt, "Checking everyone's results");
      else if (r.trigger.back) add(r.createdAt, `Sent it back to ${name(r.employee)}: ${r.request.split("this is missing: ").at(-1)}`, undefined, r.trigger.employee);
      else if (r.trigger.by === "employee") add(r.createdAt, r.trigger.reportBack === undefined ? `Gave the result to ${name(r.employee)}` : `Asked ${name(r.employee)}: ${r.title}`, undefined, r.trigger.employee);
    }
    add(r.startedAt, r.kind === "discuss" ? "Reading the forum" : `Starting: ${r.title}`);
    for (const a of r.activity) add(a.at, activityText(a), a.kind === "step" ? "step" : undefined, a.who);
    if (r.waiting) add(r.waiting.at, { question: `Has a question for you: ${r.waiting.text}`, check: "Wants you to look before going on", review: "Finished and needs your yes", prepare: "Prepared everything. Your turn", human: `Only you can do this: ${r.title}` }[r.waiting.kind], "you");
    if (r.status === "done") {
      add(r.finishedAt, r.kind === "discuss" ? "Answered in the forum" : `Done: ${r.title}`, "good");
      const mine = askedFor(c, r);
      if (mine.trigger.reportBack && outcome(c, mine)?.id === r.id) add(r.finishedAt, `Gave the result to ${name(c.runs.find((x) => x.id === mine.trigger.run)?.employee)}`);
    }
    if (r.status === "failed") add(r.finishedAt, `Couldn't finish: ${r.error}`, "bad");
    if (r.status === "stopped") add(r.finishedAt, `Stopped by you: ${r.title}`, "bad");
  }
  for (const p of c.plans) {
    const say = (at: string, who: string, text: string, tone?: Line["tone"]) => lines.push({ at, who, text: brief(text), tone, open: "board" });
    say(p.at, "you", `Asked ${name(p.by)} for a plan: ${p.goal}`, "you");
    for (const t of p.talk) say(t.at, t.by === "you" ? "you" : p.by, t.by === "you" ? `About the plan: ${t.text}` : p.status === "ready" && t === p.talk.at(-1) && p.lines.length ? "The plan needs your yes" : `About the plan: ${t.text}`, "you");
    for (const l of p.lines) if (l.gaps) { say(l.gaps.at, p.by, "Looks at what came in before the last part starts"); if (l.gaps.asks) say(l.gaps.at, p.by, `Asks you: ${l.gaps.asks.map((q) => q.ask).join(" ")}`, "you"); if (l.gaps.text) say(l.gaps.at, p.by, l.gaps.text, l.gaps.added ? "you" : "good"); }
    if (p.approvedAt) say(p.approvedAt, "you", "Said yes to the plan", "good");
  }
  for (const p of c.posts) lines.push({ at: p.at, who: p.by, text: brief(`Told everyone: ${p.text}`), open: `forum/${p.id}` });
  for (const r of c.rules) if (r.by !== "you") lines.push({ at: r.at, who: r.by, text: brief(`${r.status === "proposed" ? "Suggests" : r.status === "active" && r.post ? "Has a message that became" : "Suggested"} rule ${r.number}: ${r.text}`), tone: r.status === "proposed" ? "you" : undefined, open: r.status === "proposed" ? `inbox/rule-${r.number}` : `rules/${r.number}` });
  // Things that happened in the same instant keep the order they were added in.
  return lines.sort((a, b) => a.at.localeCompare(b.at)).slice(-max);
}
