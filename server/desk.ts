// What an employee gets to work with, whichever AI does the thinking. The limits live here, so no agent has to remember them.
import { later, tr } from "../shared/language.ts";
import { DEPTHS, type Ai, type Depth } from "../shared/model.ts";
import type { Kit, Shown } from "./connections.ts";

export type Ask = {
  system: string; prompt: string; schema: object; maxCostUsd: number;
  effort: "low" | "medium" | "high"; /** Claude, unless something else is chosen. */ ai?: Ai;
  /** Opens the web, after the employee planned and chose how deep to go. "most" lowers what any depth allows. DeepSeek has no such limits. */
  web?: { most: number };
  /** Has nothing to open. The person can still follow the steps. */
  offline?: boolean;
  /** Opens the database instead of the web. */
  data?: { most: number; ask: (collection: string, pipeline: unknown) => Promise<string> };
  /** Opens connected tools instead of the web. */
  kits?: { most: number; list: Kit[] };
  /** The text holds something from a private tool, although nothing is opened now. */
  secret?: boolean;
  signal?: AbortSignal; /** Called for each search and page, and for each step the employee announces. */
  onActivity?: (kind: "step" | "search" | "read" | "data" | "tool", text: string, detail?: string) => void;
  onDepth?: (depth: Depth) => void;
  /** What colleagues are looking into at this moment, asked for once, right after the plan. */
  colleagues?: () => string[];
  /** Called with the answer so far, as unfinished JSON, while it is being written. */
  onPartial?: (json: string) => void;
  /** Called with about what it has cost so far, for work that is stopped before the exact price is known. */
  onCost?: (usd: number) => void;
};
/** Answers a question. Tests and practice mode swap in one that doesn't use the AI. */
export type Brain = (ask: Ask) => Promise<{ value: any; costUsd: number; searches?: number }>;

/** Something went wrong after money may have been spent. */
export class AgentError extends Error {
  constructor(message: string, readonly costUsd: number) { super(tr(message)); }
}

export const TOO_EXPENSIVE = later`It reached the job's cost limit before finishing. You can raise the limit in the job.`;
export const WORDS = {
  progress: "Tells the person which step you are starting.",
  plan: "Tells the person your plan, and opens what you need for as deep as you choose to go.",
  query: "Asks the database one question. Read only.",
  sentence: "One short sentence, in the language you write in.",
  why: "What you want to know, in one short sentence, in the language you write in.",
  pipeline: "MongoDB aggregation stages.",
};

export type Said = Shown & { isError?: boolean };
/** Pages that nobody should open, with what to do instead. Services that fetch a page for others are a way around a website's no. */
const AROUND = /(^|\.)(jina\.ai|12ft\.io|removepaywalls?\.com|archive\.(ph|today|is)|allorigins\.win|corsproxy\.io|translate\.goog|scrape\.do|thingproxy\.freeboard\.io|webcache\.googleusercontent\.com)$/i;
export function closedPage(url: unknown, kits: Kit[] = []): string | undefined {
  let host = "";
  try { host = new URL(String(url)).hostname; } catch { return undefined; }
  if (AROUND.test(host)) return "This service opens pages for others, also when a website said no. A website's no counts. Take another source, such as the company's own page or the news, and say in your work what you couldn't open.";
  if (/(^|\.)sec\.gov$/i.test(host)) return kits.some((k) => k.tools.some((t) => t.name === "read_report")) ? "The SEC doesn't open its papers this way. Use the read_report tool." : "The SEC only opens its papers to programs that name a contact, and the person hasn't added one. Don't try other addresses there. Use the numbers and signs you can look up, the company's own investor pages with its results and announcements, and the news. You can still link a paper that a tool gave you.";
}
type Uses = { searches: number; pages: number; questions: number; lookups: number };
/** "free" means that searches have no price of their own. */
export function openDesk({ web, data, kits: all, onActivity, onDepth, colleagues }: Ask, free = false, /** Most of the money for this job is used. What is left is for writing. */ short = () => false) {
  // What the app lends for the work itself, such as the drawing tool, isn't a place to look things up.
  const kits = all && all.list.some((k) => !k.own) ? { ...all, list: all.list.filter((k) => !k.own) } : undefined;
  const looks = web ?? data ?? kits;
  const used: Uses = { searches: 0, pages: 0, questions: 0, lookups: 0 };
  let allowed: Uses | undefined;
  /** Why this can't happen now, if it can't. */
  const refusal = (kind: keyof Uses) => !allowed ? `Call the "plan" tool first.`
    : short() ? `Most of the money for this job is used, so you can't look anything up anymore. Deliver your result now from what you have, and say what you couldn't confirm.`
    : used[kind] >= allowed[kind] ? `You used all your ${kind} for this job. Finish with what you have, and say what you couldn't confirm.` : undefined;
  const attempt = async (what: () => Promise<string | Shown>): Promise<Said> => { try { const x = await what(); return typeof x === "string" ? { text: x } : x; } catch (e) { return { text: e instanceof Error ? e.message : "It didn't work.", isError: true }; } };
  return {
    looks, used, refusal, get allowed() { return allowed; },
    step(step: string): Said { onActivity?.("step", step.trim().slice(0, 200)); return { text: "Go on." }; },
    plan(plan: string, depth: Depth): Said {
      let others = "";
      if (!allowed) {
        const now = colleagues?.() ?? [];
        if (now.length) others = ` Colleagues are working on this right now, so leave it to them if you can:\n${now.map((l) => `- ${l}`).join("\n")}`;
        const [searches, pages, questions] = (["searches", "pages", "questions"] as const).map((k) => (free ? Infinity : Math.min(DEPTHS[depth][k], looks!.most)));
        allowed = { searches, pages, questions, lookups: Math.min(DEPTHS[depth].lookups, looks!.most * 3) };
        onDepth?.(depth);
        onActivity?.("step", plan.trim().slice(0, 300));
      }
      return { text: (free ? `Go on.${kits ? ` You also have ${allowed.lookups} lookups in ${kits.list.map((k) => k.name).join(" and ")}.` : ""}` : !web ? `You have up to ${[...(data ? [`${allowed.questions} questions`] : []), ...(kits ? [`${allowed.lookups} lookups`] : [])].join(" and ")}.` : `You have up to ${allowed.searches} searches and ${allowed.pages} pages${kits ? `, and ${allowed.lookups} lookups in ${kits.list.map((k) => k.name).join(" and ")}` : ""}.`) + others };
    },
    async query(why: string, collection: string, pipeline: unknown): Promise<Said> {
      const no = refusal("questions");
      if (no) return { text: no, isError: true };
      used.questions++;
      onActivity?.("data", why.trim().slice(0, 200), `${collection} ${JSON.stringify(pipeline)}`.slice(0, 4000));
      return attempt(() => data!.ask(collection, pipeline));
    },
    /** The app makes the call itself, with the key the agent never sees. */
    async lookup(kit: Kit, name: string, input: Record<string, unknown>): Promise<Said> {
      if (kit.own) return attempt(() => kit.call(name, input));
      const no = refusal("lookups");
      if (no) return { text: no, isError: true };
      used.lookups++;
      onActivity?.("tool", `${kit.name}: ${name.replace(/[_-]+/g, " ")}`, JSON.stringify(input, null, 1).slice(0, 4000));
      return attempt(() => kit.call(name, input));
    },
  };
}
