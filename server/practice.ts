// Practice mode: made-up answers instead of the AI. It's free, needs no key, and lets you try every screen.
import { tr } from "../shared/language.ts";
import { titleFrom } from "../shared/model.ts";
import { trouble, type ToolSource } from "./connections.ts";
import type { DataSource } from "./database.ts";
import type { Brain } from "./agent.ts";
import { EMAIL_LOOKUPS } from "./email.ts";
import { SEC_LOOKUPS } from "./sec.ts";
import { GOOGLE_LOOKUPS } from "./google.ts";

const pause = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((ok) => { const t = setTimeout(ok, ms); signal?.addEventListener("abort", () => { clearTimeout(t); ok(); }); });

export const practice = (speed = 1): Brain => async ({ prompt, system, web, data, kits, signal, onActivity, onDepth, onPartial, onCost }) => {
  onCost?.(0);
  const wait = (ms: number) => pause(ms * speed, signal);
  if (system.startsWith("You name jobs")) {
    await wait(800);
    return { costUsd: 0, value: { title: titleFrom(prompt.split("\n\n")[1]), needs: "" } };
  }
  if (prompt.startsWith("The person said yes to your plan")) { await wait(3000); return { costUsd: 0, value: { briefs: [] } }; }
  if (prompt.startsWith("You planned this work")) {
    await wait(3500);
    const [, who, job] = [...prompt.matchAll(/^- .*? \(([\w-]+)\)(?:, can't use the internet)?, job ([\w-]+):/gm)].at(-1) ?? [];
    return { costUsd: 0, value: { tests: [], note: "Practice note: both results point to the first week.", say: "Practice: nobody asked the customers who stayed, so I added that.",
      lines: who ? [{ title: "Ask the customers who stayed", employee: who, job, brief: "Practice brief: find out what the customers who stayed did in their first week.", why: "Practice reason: without them, nobody knows if the first week really makes the difference." }] : [] } };
  }
  if (system.startsWith("You plan the work")) {
    await wait(3500);
    const talk = prompt.includes("What you two said:"), now = prompt.match(/Your plan so far[^\n]*\n(.*)/)?.[1];
    if (talk && now) {
      const old = JSON.parse(now) as object[];
      return { costUsd: 0, value: { reply: "Practice answer: I took the last part out and left the rest.", summary: "Practice plan, a bit shorter now: the first part starts right away, and the rest follows when it’s done.", lines: old.length > 1 ? old.slice(0, -1) : old } };
    }
    const people = [...prompt.matchAll(/^(\S+) \(([\w-]+)\), (.*)$/gm)], jobs = [...prompt.matchAll(/^- ([\w-]+): "(.*?)", done by (\S+?)[.,\s]/gm)];
    const nameIn = (id: string) => people.find((p) => p[2] === id)?.[1] ?? id;
    const first = jobs.slice(0, 3).map((j, i, all) => ({ id: `${i + 1}`, title: j[2], employee: j[3], job: j[1], brief: `Practice brief: do “${j[2]}” with new customers in mind, in under 200 words. The reader has never heard of us.`, why: "Practice reason: new customers leave most often in their first week.", repeats: false, days: [], day: "", time: "", after: i > 0 && i === all.length - 1 ? all.slice(0, i).map((_, n) => `${n + 1}`) : [] }));
    // Feedback on a report: one part again, and then the new version.
    if (prompt.includes("The report they read:") && jobs[0]) {
      const [redo, end] = [jobs[0], jobs[1] ?? jobs[0]];
      return { costUsd: 0, value: { aim: "The part the person doubted holds up, and the rest stays as it was.", questions: [], good: ["It answers what the person said about the old version."], reply: "", summary: `Practice plan: ${nameIn(redo[3])} does the part you mentioned again, and ${nameIn(end[3])} puts it into the report. The rest stays as it is.`,
        lines: [{ id: "1", title: "Do the weak part again", employee: redo[3], job: redo[1], brief: "Practice brief: look at the part the person doubted once more, with newer sources.", why: "Practice reason: that is what you weren’t happy with.", repeats: false, days: [], day: "", time: "", after: [] },
          { id: "2", title: "Deliver the new version", employee: end[3], job: end[1], brief: "Practice brief: put the new part into the report and keep the rest.", why: "Practice reason: you get one complete report.", repeats: false, days: [], day: "", time: "", after: ["1"] }] } };
    }
    const [, , last] = people.at(-1) ?? [];
    return { costUsd: 0, value: { aim: "Decide what to change in the first week, so that more new customers stay.", questions: [{ ask: "What did you already try to keep new customers? (Practice question)", assume: "Nothing special so far", others: ["A welcome email", "A call in the first week"] }, { ask: "Who writes to new customers today? (Practice question)", assume: "I do, by email", others: ["Someone on my team", "Nobody"] }], good: ["It says which moment in the first week loses the most customers.", "It compares those who left with those who stayed.", "It names one change to start with, and how to notice if it works."], reply: "Practice answer: I left out what already runs as a routine. I’m not sure if new customers matter more to you than old ones, so tell me.", summary: `Practice plan: ${[...new Set(first.slice(0, Math.max(1, first.length - 1)).map((l) => nameIn(l.employee)))].join(" and ")} ${new Set(first.slice(0, Math.max(1, first.length - 1)).map((l) => l.employee)).size > 1 ? "start" : "starts"} right away.${first.length > 1 ? ` ${nameIn(first.at(-1)!.employee)} makes the result from it.` : ""} In the end you know why some new customers leave, and what to tell them in their first week.`,
      lines: [...first, ...(last ? [{ id: "4", title: "Sum up what new customers ask", employee: last, job: "", brief: "Practice brief: list the five most common questions of the week, and what would answer each of them.", why: "Practice reason: it shows where people get stuck.", repeats: true, days: ["Mon", "Thu"], day: "", time: "09:00", after: [] }] : [])] } };
  }
  if (system.startsWith("You check facts")) {
    for (const [kind, text] of [["search", "practice prices"], ["read", "https://example.com/prices"], ["read", "https://example.org/terms"]]) { onActivity?.(kind as "read", text); await wait(1000); }
    return { costUsd: 0, value: { facts: [{ claim: "Practice fact: new customers get 30 days to cancel.", url: "https://example.org/terms", is: "right", note: "" }, { claim: "Practice fact: the smallest plan costs US$12 a month, without tax.", url: "https://example.com/prices", is: "corrected", note: "US$10 a month" }, { claim: "Practice fact: the offer still runs in March.", url: "", is: "open", note: "Ask them by email. One line is enough." }], fixes: [], breaks: "" } };
  }
  if (prompt.includes("you take the last look")) {
    await wait(1600);
    const first = !/new version, after what was asked/.test(prompt);
    return { costUsd: 0, value: { missing: first ? "Practice question: which of the two numbers matters more, and why?" : "", work: "", note: "Practice note: read the table first." } };
  }
  if (system.startsWith("You explain to someone")) {
    const name = JSON.parse(prompt.match(/misspelled: (".*")/)![1]) as string;
    for (const [kind, text] of [["step", "Looking for the official page (practice)"], ["search", `${name} official MCP server`], ["read", "https://example.com/docs/mcp"], ["search", `${name} create API key`]]) { onActivity?.(kind as "step", text); await wait(1100); }
    return { costUsd: 0, value: { name, summary: `Practice example, no AI looked this up. In a real search, this says what employees can read in ${name}.`, url: "https://mcp.example.com/mcp", source: "https://example.com/docs/mcp",
      keys: [{ label: "API key", header: "Authorization", prefix: "Bearer" }], steps: [{ text: `Open the settings of ${name} and choose API keys.`, link: "https://example.com/settings" }, { text: "Create a key that can only read.", link: "" }, { text: "Copy it and paste it here.", link: "" }],
      problems: [{ text: `Practice: an administrator of ${name} may have to allow keys first.`, link: "https://example.com/admin" }, { text: "Practice: the key may have expired. Create a new one.", link: "" }] } };
  }
  if (!system.includes("Your name is")) {
    await wait(1500);
    // Someone who already has a team gets a manager and two people. Everything else stays.
    const value: { employees: object[]; jobs: object[]; [k: string]: unknown } = prompt.includes("The team now:") ? {
      about: "", why: "Clara turns your goal into weekly work for Ivo and Zoe, and brings you one result. (Practice example)",
      employees: [
        { name: "Clara", role: "Marketing manager", instructions: "You are Clara. You turn goals into clear work for your people. (Practice example)", manager: true, reportsTo: "" },
        { name: "Ivo", role: "Social media", instructions: "You are Ivo. You write short posts people want to share. (Practice example)", manager: false, reportsTo: "Clara" },
        { name: "Zoe", role: "SEO", instructions: "You are Zoe. You find what people search for. (Practice example)", manager: false, reportsTo: "Clara" },
      ],
      coordinator: "",
      jobs: [
        { title: "Write three posts", employee: "Ivo", autonomy: "review", needsFromPerson: "", instructions: "Pick the best idea of the week. Write three short posts about it.", routineDays: ["Mon"], routineTime: "09:00" },
        { title: "Find search ideas", employee: "Zoe", autonomy: "auto", needsFromPerson: "", instructions: "Find five things people search for about our subject. Say why each one is worth an article.", routineDays: [], routineTime: "" },
      ],
      rules: [{ text: "Never copy a sentence from a competitor.", employees: ["Ivo", "Zoe"] }], leaving: [], endingJobs: [],
    } : {
      about: "", first: "Find out why some new customers leave, and write what to tell them in their first week. (Practice example)", why: "Rosa turns what you want into work for Leo and Mia, and brings you the result. (Practice example)",
      employees: [
        { name: "Rosa", role: "Coordinator", instructions: "You are Rosa. You plan the work and keep it moving. (Practice example)" },
        { name: "Leo", role: "Researcher", instructions: "You are Leo. You find facts and always say where they came from. (Practice example)" },
        { name: "Mia", role: "Writer", instructions: "You are Mia. You write short, friendly texts. (Practice example)" },
      ],
      coordinator: "Rosa",
      jobs: [
        { title: "Research a topic", employee: "Leo", autonomy: "auto", needsFromPerson: "What should Leo research?", instructions: "Search for good sources. Write a one-page summary." },
        { title: "Write a post", employee: "Mia", autonomy: "review", needsFromPerson: "", instructions: "Pick an idea. Write the post." },
      ],
      rules: [{ text: "Say where every number came from.", employees: [] }, { text: "Never promise a delivery date.", employees: ["Mia"] }],
    };
    // When the person names a tool, somebody reads it.
    const tools = [[/gmail|e-?mail|inbox/i, "Email"], [/post ?h[ao][wg]k?/i, "PostHog"], [/new ?relic/i, "New Relic"]].filter(([word]) => (word as RegExp).test(prompt.split("in their own words").at(-1)!.split("\n\n")[0])).map(([, name]) => name as string);
    if (tools.includes("Email")) {
      value.employees.push({ name: "Sol", role: "Customer support", instructions: "You are Sol. You notice who needs help. (Practice example)", manager: false, reportsTo: "" });
      value.jobs.push({ title: "Check the inbox", employee: "Sol", autonomy: "auto", needsFromPerson: "", instructions: "Read the new emails. Say who needs an answer, what about and how urgent it is.", tools: ["Gmail"], routineDays: ["Mon", "Tue", "Wed", "Thu", "Fri"], routineTime: "08:00" });
    }
    if (tools.some((x) => x !== "Email")) {
      value.employees.push({ name: "Uma", role: "Engagement", instructions: "You are Uma. You read the numbers and say what they mean. (Practice example)", manager: false, reportsTo: "" });
      value.jobs.push({ title: "See how people use it", employee: "Uma", autonomy: "auto", needsFromPerson: "", instructions: "Compare the last seven days with the seven before. Say what changed and why it could be.", tools: tools.filter((x) => x !== "Email"), routineDays: [], routineTime: "" });
    }
    const json = JSON.stringify(value);
    for (let n = 0; n < json.length + 60; n += 60) { onPartial?.(json.slice(0, n)); await wait(220); }
    return { costUsd: 0, value };
  }
  const title = prompt.match(/^Your job: (.*)$/m)?.[1] ?? prompt.match(/^They got “(.*?)(?:, practice result)?”, read it/m)?.[1] ?? titleFrom(prompt.match(/What the person asked for:\n\n(.*)/)?.[1] ?? "");
  const rules = [...system.matchAll(/^Rule (\d+): (.*)$/gm)].map((m) => ({ number: Number(m[1]), text: m[2] }));
  const empty = { status: "done", question: "", work: "", decisions: [], handoffs: [] as unknown[], posts: [] as unknown[] };
  await wait(800);
  if (web || data || kits) onDepth?.("focused");
  for (const [kind, text, detail] of [
    ["step", "Plan (practice): find two facts and leave the rest out"],
    ...(web ? [["search", `${title.toLowerCase()} examples`], ["step", "Practice step: comparing two pages"], ["read", "https://example.com/practice"], ["read", "https://example.org/practice"]] : []),
    ...(data ? [["data", "How many people came each day (practice)", 'matches [{"$group":{"_id":"$day","people":{"$sum":1}}}]']] : []),
    ...(kits?.list ?? []).filter((k) => !k.own).map((k) => ["tool", `${k.name}: ${k.tools[0].name.replace(/[_-]/g, " ")}`, '{ "period": "last 7 days" }']),
    ["step", "Practice step: writing the result"],
  ] as [string, string, string?][]) { onActivity?.(kind as "step", text, detail); await wait(1500); }
  const jobs = [...system.matchAll(/^- ([\w-]+): "(.*)", done by (.*)$/gm)];
  const back = prompt.includes("Everyone you asked has finished");
  const plans = /plan|lead the team/i.test(title) || title === tr`Lead the team`;
  const missing = back && !prompt.includes("What you wrote before") ? prompt.match(/work id: ([^)]+)/)?.[1] : undefined;
  const next = plans && !prompt.includes("Don't give new work now") ? jobs[back ? 1 : 0] : undefined;
  const changed = /Deliver a new version|Your colleague needs more|coordinates the team, looked at/.test(prompt);
  return { costUsd: 0, value: { ...empty, sendBack: missing ? [{ work: missing, missing: "Practice check: say where the second number came from." }] : [], needsYes: /write|answer/i.test(title),
    covered: web ? `Practice line: two pages about “${title.toLowerCase()}” found. Nothing on last year.` : "",
    sources: web ? [{ title: "Practice page", url: "https://example.com/practice" }, { title: "", url: "https://example.org/practice?day=today" }] : [],
    work: `# ${title}, practice result\n\n**This is practice work. No AI wrote it.**\n\n${changed ? "This is the new version, after what was asked.\n\n" : ""}In a real run, you'd read the employee's finished work here. If something is unclear, call [your phone number] before [last day to answer]. Again, that's [your phone number].\n\n| Item | Note |\n| --- | --- |\n| First | An example line |\n| Second | Another example line |${web ? "\n\nPractice numbers grew in every month [Practice page](https://example.com/practice).\n\n```chart\nbars: Practice visits by month\n| | Leo | Mia |\n| October | 120 | 90 |\n| November | 180 | 140 |\n| December | 260 | 150 |\n```\n\n```chart\nline: Practice share of visits\n| | Search | Friends |\n| Aug | 41% | 22% |\n| Sep | 44% | 25% |\n| Oct | 43% | 31% |\n| Nov | 48% | 33% |\n| Dec | 52% | 38% |\n```" : ""}` + (prompt.includes("You make what the person gets.") ? PIECES(changed) : "") + (prompt.includes("You make visuals that people can use as they are") ? SAMPLE : ""),
    decisions: [
      ...(rules[0] ? [{ what: "It left one idea out", why: `The first rule says: ${rules[0].text}`, rules: [rules[0].number] }] : []),
      { what: "It kept the text short", why: "It seemed easier to read this way.", rules: [] },
    ],
    handoffs: next && !missing && (!back || !prompt.includes("Mia finished")) ? (back ? [next] : jobs.slice(0, 3)).map((j) => ({ job: j[1], request: `Practice request from "${title}".` })) : [],
    posts: /write/i.test(title) && !changed ? [{ text: "Practice message: one page I found was from last year, so I had to look again.", rule: "Practice rule: check the date of a page before using it.", everyone: true }] : [],
  } };
};

/** A result in pieces, to try the screens with. */
const PIECES = (changed: boolean) => `

## 1. The message to new customers

Hello, and welcome. ${changed ? "This part is new. " : ""}Reply to this message with the one thing you want to get done this week, and we'll set it up with you. (Practice example)

## 2. The call after one week

1. Ask what they used the product for so far.
2. Show the one feature that fits.
3. Write down in a word what is still in the way.

## 3. What to look at after a month

| Sign | What to do |
| --- | --- |
| Fewer than 6 of 10 replied | Shorten the message |
| More than 8 of 10 replied | Go on as it is |`;

/** A picture to try the screens with. */
const SAMPLE = `

\`\`\`visual 1080x1350 The last loaf
<style>p{margin:0;position:absolute;left:80px;font-family:"Arial Black",Impact,sans-serif;color:#2b1608;line-height:.95}</style>
<div style="position:absolute;inset:0;background:#f4b740"></div>
<svg width="1080" height="1350" style="position:absolute;inset:0"><ellipse cx="700" cy="1130" rx="640" ry="400" fill="#7a3b12"/><ellipse cx="700" cy="1090" rx="620" ry="370" fill="#b5651d"/><path d="M330 900l170 330M560 800l170 420M800 780l160 420" stroke="#f3d9a8" stroke-width="44" stroke-linecap="round"/></svg>
<p style="top:90px;font-size:168px">GONE<br>BY NINE</p><p style="top:450px;font:400 46px Georgia,serif">Practice picture. No AI made it.</p>
\`\`\``;

/** A made-up database, to try the screens. Any address works. */
export const practiceData: DataSource = {
  look: async () => ({ map: { name: "practice", collections: [
    { name: "users", count: 1200, open: true, fields: [{ path: "_id", type: "id", open: true }, { path: "email", type: "string", open: false, personal: true }, { path: "name", type: "string", open: false, personal: true }, { path: "createdAt", type: "date", open: true }, { path: "lastSeenAt", type: "date", open: true }, { path: "streak.level", type: "number", open: true }] },
    { name: "trades", count: 48000, open: true, fields: [{ path: "_id", type: "id", open: true }, { path: "userId", type: "id", open: true }, { path: "club", type: "string", open: true }, { path: "units", type: "number", open: true }, { path: "createdAt", type: "date", open: true }] },
    { name: "sessions", count: 5300, open: false, fields: [{ path: "token", type: "string", open: false, personal: true }, { path: "expires", type: "date", open: true }] },
  ] } }),
  open: async () => ({ ask: async () => "Practice.", close: async () => {} }),
};

/** A made-up tool or inbox, to try the screens. Any key works. */
export const practiceTools: ToolSource = {
  look: async (secret, service) => {
    // To see what a refusal looks like, write "wrong" in the key.
    if ("url" in secret && Object.values(secret.headers).some((v) => /wrong/.test(v))) throw Object.assign(trouble("It didn't allow this key to connect.", "Practice: Missing required capabilities to access MCP server.", [{ text: "Copy the whole key again." }]), { denied: "access" });
    return service === "wordpress" ? [] : service === "sec" ? SEC_LOOKUPS : service === "google" ? GOOGLE_LOOKUPS : !("url" in secret) ? EMAIL_LOOKUPS : [
    { name: "read-data-schema", about: "Practice: see which events and properties exist", on: true }, { name: "execute-sql", about: "Practice: ask a question about the events", on: true },
    { name: "query-retention", about: "Practice: how many people come back", on: true }, { name: "query-funnel", about: "Practice: where people stop", on: false, heavy: true }, { name: "session-notes", about: "Practice: notes about visits", on: false, unsure: true },
    ];
  },
  open: async (_, c) => ({ open: c.kind === "open", id: c.id, name: c.name, tools: c.tools.filter((t) => t.on).map((t) => ({ name: t.name, description: t.about, inputSchema: { type: "object" } })), call: async () => "Practice.", close: async () => {} }),
};
