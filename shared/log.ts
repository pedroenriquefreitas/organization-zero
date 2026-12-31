// What happened in the company, as short lines in order. The terminal shows them.
import { tr } from "./language.ts";
import { askedFor, askerOf, wayDown, outcome, type Company, type Run } from "./model.ts";

export type Line = { at: string; who: string; text: string; open: string; tone?: "step" | "good" | "bad" | "you" };

const site = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; } };
export function activityText(a: Run["activity"][number]) {
  if (a.kind === "search") return tr`Searching the web for “${a.text}”`;
  if (a.kind === "read") return tr`Reading ${site(a.text)}`;
  if (a.kind === "data") return tr`Asking the database: ${a.text}`;
  if (a.kind === "tool") return tr`Looking up ${a.text}`;
  return a.text;
}
const brief = (s: string) => { const one = s.replace(/\s+/g, " ").trim(); return one.length > 140 ? `${one.slice(0, 139)}…` : one; };

export function logOf(c: Company, max = 200): Line[] {
  const name = (id?: string) => c.employees.find((e) => e.id === id)?.name ?? tr`a colleague`;
  const lines: Line[] = [];
  for (const r of c.runs) {
    const add = (at: string | undefined, text: string, tone?: Line["tone"], who = r.employee) => at && lines.push({ at, who, text: brief(text), tone, open: `work/${r.id}` });
    if (r.kind === "job") {
      if (r.trigger.plan && !r.trigger.run) {
        const by = askerOf(c, r), boss = by === "you" ? undefined : wayDown(c, by, r.employee).at(-1)![0];
        add(r.createdAt, tr`Asked ${name(r.employee)}${boss && boss !== by ? tr`, on ${name(boss)}'s team` : ""}: ${r.title}`, undefined, by);
      }
      else if (r.trigger.by === "you") add(r.createdAt, tr`Asked ${name(r.employee)}: ${r.title}`, "you", "you");
      if (r.trigger.wrapUp) add(r.createdAt, tr`Checking everyone's results`);
      else if (r.trigger.back) add(r.createdAt, tr`Sent it back to ${name(r.employee)}: ${r.request.split("this is missing: ").at(-1)}`, undefined, r.trigger.employee);
      else if (r.trigger.by === "employee") add(r.createdAt, r.trigger.reportBack === undefined ? tr`Gave the result to ${name(r.employee)}` : tr`Asked ${name(r.employee)}: ${r.title}`, undefined, r.trigger.employee);
    }
    add(r.startedAt, r.kind === "discuss" ? tr`Reading the forum` : tr`Starting: ${r.title}`);
    for (const a of r.activity) add(a.at, activityText(a), a.kind === "step" ? "step" : undefined, a.who);
    if (r.waiting) add(r.waiting.at, { question: tr`Has a question for you: ${r.waiting.text}`, check: tr`Wants you to look before going on`, review: tr`Finished and needs your yes`, prepare: tr`Prepared everything. Your turn`, human: tr`Only you can do this: ${r.title}` }[r.waiting.kind], "you");
    if (r.status === "done") {
      add(r.finishedAt, r.kind === "discuss" ? tr`Answered in the forum` : tr`Done: ${r.title}`, "good");
      const mine = askedFor(c, r);
      if (mine.trigger.reportBack && outcome(c, mine)?.id === r.id) add(r.finishedAt, tr`Gave the result to ${name(c.runs.find((x) => x.id === mine.trigger.run)?.employee)}`);
    }
    if (r.status === "failed") add(r.finishedAt, tr`Couldn't finish: ${r.error}`, "bad");
    if (r.status === "stopped") add(r.finishedAt, tr`Stopped by you: ${r.title}`, "bad");
  }
  for (const p of c.plans) {
    const say = (at: string, who: string, text: string, tone?: Line["tone"]) => lines.push({ at, who, text: brief(text), tone, open: "board" });
    say(p.at, "you", p.about ? tr`Told ${name(p.by)} about “${p.about.title}”: ${p.goal}` : tr`Asked ${name(p.by)} for a plan: ${tr(p.goal)}`, "you");
    for (const t of p.talk) say(t.at, t.by === "you" ? "you" : p.by, t.by === "you" ? tr`About the plan: ${t.text}` : p.status === "ready" && t === p.talk.at(-1) && p.lines.length ? tr`The plan needs your yes` : tr`About the plan: ${t.text}`, "you");
    for (const l of p.lines) if (l.gaps) { say(l.gaps.at, p.by, tr`Looks at what came in before the last part starts`); if (l.gaps.text) say(l.gaps.at, p.by, l.gaps.text, l.gaps.added ? "you" : "good"); }
    if (p.approvedAt) say(p.approvedAt, "you", tr`Said yes to the plan`, "good");
  }
  for (const p of c.posts) lines.push({ at: p.at, who: p.by, text: brief(tr`Told everyone: ${p.text}`), open: `forum/${p.id}` });
  for (const r of c.rules) if (r.by !== "you") lines.push({ at: r.at, who: r.by, text: brief(tr`${r.status === "proposed" ? tr`Suggests` : r.status === "active" && r.post ? tr`Has a message that became` : tr`Suggested`} rule ${r.number}: ${r.text}`), tone: r.status === "proposed" ? "you" : undefined, open: r.status === "proposed" ? `inbox/rule-${r.number}` : `rules/${r.number}` });
  // Things that happened in the same instant keep the order they were added in.
  return lines.sort((a, b) => a.at.localeCompare(b.at)).slice(-max);
}
