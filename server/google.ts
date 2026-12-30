// Google Analytics and Google Search Console, read with the key of a "service account": an extra user the person invites, who can only look.
// The comparisons are done here, so an agent gets what changed instead of two long lists to compare by itself.
import { tr } from "../shared/language.ts";
import { createSign } from "node:crypto";
import type { Lookup } from "../shared/connections.ts";
import { cut, explain, trouble, type Secret, type ToolSource } from "./connections.ts";
import { Refused } from "./office.ts";

type Ask = (url: string, body?: object) => Promise<any>;
type Period = { start: string; end: string };
type Source = { ask: Ask; /** Such as https://analyticsdata.googleapis.com/v1beta/properties/123, or nothing. */ analytics?: string; site: (wanted?: unknown) => Promise<string> };

const SCOPES = "https://www.googleapis.com/auth/analytics.readonly https://www.googleapis.com/auth/webmasters.readonly";
const SEARCH = "https://www.googleapis.com/webmasters/v3/sites";
const LETTERS = 12_000;

/** What the app needs from the file Google gives. The rest isn't kept. */
export function keyFrom(file: string): { email: string; key: string } {
  let d: any;
  try { d = JSON.parse(file); } catch { throw new Refused(tr`This isn't the file from Google. It ends in .json, and Google downloads it when you create the key.`); }
  if (d?.type !== "service_account" || !/^[\w.+-]+@[\w-]+(\.[\w-]+)*\.gserviceaccount\.com$/.test(d.client_email ?? "") || !/PRIVATE KEY/.test(d.private_key ?? "")) throw new Refused(tr`This is another file from Google. The right one belongs to a service account, and has a private key in it.`);
  return { email: d.client_email, key: d.private_key };
}

const packed = (v: object | Buffer) => (Buffer.isBuffer(v) ? v : Buffer.from(JSON.stringify(v))).toString("base64url");
function asking(secret: Secret): Ask {
  if (!("url" in secret)) throw new Refused("The key is missing.");
  const { email, key } = secret.headers;
  // Explains what went wrong without ever repeating the key.
  const safe = { url: secret.url, headers: { key } };
  let token: { text: string; until: number } | undefined;
  const send = async (url: string, options: RequestInit) => {
    try {
      const res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(45_000), ...options });
      const text = await res.text();
      if (!res.ok) throw Object.assign(new Error(`Error POSTing to endpoint: ${text}`), { code: res.status });
      return JSON.parse(text);
    } catch (e: any) {
      // A question it didn't understand is for the agent to correct. Anything else is a problem with the connection.
      if (e?.code === 400 && !url.includes("oauth2")) throw new Refused(explain(e, safe).trouble?.said || "Google didn't understand this question.");
      throw explain(e, safe);
    }
  };
  return async (url, body) => {
    if (!token || token.until < Date.now()) {
      const at = Math.floor(Date.now() / 1000), head = `${packed({ alg: "RS256", typ: "JWT" })}.${packed({ iss: email, scope: SCOPES, aud: "https://oauth2.googleapis.com/token", iat: at, exp: at + 3600 })}`;
      let signed: string;
      try { signed = `${head}.${packed(createSign("RSA-SHA256").update(head).sign(key))}`; } catch { throw trouble(tr`The key in this file is damaged.`, "", [{ text: tr`Create a new key for the service account, and choose the new file.`, link: "https://console.cloud.google.com/iam-admin/serviceaccounts" }]); }
      const got = await send("https://oauth2.googleapis.com/token", { method: "POST", body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: signed }) });
      token = { text: got.access_token, until: Date.now() + 50 * 60_000 };
    }
    return send(url, { method: body ? "POST" : "GET", headers: { authorization: `Bearer ${token.text}`, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
  };
}
const sites = async (ask: Ask): Promise<string[]> => ((await ask(SEARCH)).siteEntry ?? []).filter((x: any) => x.permissionLevel !== "siteUnverifiedUser").map((x: any) => x.siteUrl);
function source(secret: Secret): Source {
  const ask = asking(secret);
  let known: Promise<string[]> | undefined;
  return {
    ask, analytics: "url" in secret && secret.url ? secret.url : undefined,
    async site(wanted) {
      const all = await (known ??= sites(ask));
      if (!all.length) throw new Refused("Google Search Console isn't open for this connection. Go on without it, and say so.");
      if (!wanted) { if (all.length > 1) throw new Refused(`There are several websites. Give one as "site": ${all.join(", ")}.`); return all[0]; }
      const found = all.find((x) => x === wanted) ?? all.find((x) => x.includes(String(wanted).replace(/^https?:\/\/|\/$/g, "")));
      if (!found) throw new Refused(`This website isn't there. These are: ${all.join(", ")}.`);
      return found;
    },
  };
}

// ---- Time. Always whole days, and the time before is just as long.

const DAY = 86_400_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
export function periods(days: unknown, until: number): { now: Period; before: Period } {
  const n = Math.min(Math.max(Math.round(Number(days) || 28), 1), 365), back = (k: number) => iso(until - k * DAY);
  return { now: { start: back(n - 1), end: back(0) }, before: { start: back(2 * n - 1), end: back(n) } };
}

// ---- Sums and tables

const nr = (n: number, d = 0) => (Number.isFinite(n) ? n.toLocaleString("en-US", { maximumFractionDigits: d }) : "–");
const change = (now: number, before: number) => (before > 0 ? `${now >= before ? "+" : ""}${nr((now / before - 1) * 100)}%` : now > 0 ? "new" : "–");
const table = (heads: string[], rows: string[][]) => [`| ${heads.join(" | ")} |`, `| ${heads.map(() => "---").join(" | ")} |`, ...rows.map((r) => `| ${r.map((x) => x.replaceAll("|", "/").replace(/\s+/g, " ")).join(" | ")} |`)].join("\n");
type Row = { keys: string[]; clicks: number; impressions: number; ctr: number; position: number };

/** Which searches are worth work: nearly on the first page, seen but not clicked, and losing or winning visitors. */
export function chances(now: Row[], before: Row[]): string {
  const old = new Map(before.map((r) => [r.keys.join("\n"), r])), name = (r: Row) => [r.keys[0], (r.keys[1] ?? "").replace(/^https?:\/\/[^/]+/, "") || "/"];
  const heads = ["Search", "Page", "Clicks", "Clicks before", "Seen", "Clicked", "Position", "Position before"];
  const line = (r: Row) => { const o = old.get(r.keys.join("\n")); return [...name(r), nr(r.clicks), nr(o?.clicks ?? 0), nr(r.impressions), `${nr(r.ctr * 100, 1)}%`, nr(r.position, 1), o ? nr(o.position, 1) : "–"]; };
  const seen = Math.max(20, [...now].sort((a, b) => b.impressions - a.impressions)[Math.floor(now.length / 4)]?.impressions ?? 0);
  const moved = (r: Row) => r.clicks - (old.get(r.keys.join("\n"))?.clicks ?? 0);
  const here = new Set(now.map((r) => r.keys.join("\n"))), gone = before.filter((r) => !here.has(r.keys.join("\n")) && r.clicks > 1).map((r) => ({ ...r, clicks: 0, impressions: 0, ctr: 0, position: NaN }));
  const part = (title: string, rows: Row[]) => (rows.length ? `${title}\n${table(heads, rows.slice(0, 12).map(line))}` : "");
  return [
    part("Close to the top: often seen, on position 4 to 20. A better page can win these.", now.filter((r) => r.position >= 4 && r.position <= 20 && r.impressions >= seen).sort((a, b) => b.impressions - a.impressions)),
    part("Seen near the top, but few people click. The title or the description may not answer what they want. Google may also answer by itself.", now.filter((r) => r.position < 4 && r.impressions >= seen && r.ctr < 0.05).sort((a, b) => b.impressions - a.impressions)),
    part("Lost the most clicks", [...now, ...gone].filter((r) => moved(r) < 0).sort((a, b) => moved(a) - moved(b))),
    part("Won the most clicks", now.filter((r) => moved(r) > 0).sort((a, b) => moved(b) - moved(a))),
  ].filter(Boolean).join("\n\n") || "There isn't enough data for this. Take more days.";
}

// ---- What employees get

const text = { type: "string" }, number = { type: "number" }, days = { ...number, description: "How many days, up to 365. 28 if left out. They are compared with the same number of days before." };
const form = (properties: Record<string, object>, required: string[] = []) => ({ type: "object", properties, required, additionalProperties: false });
const MEASURES = ["sessions", "totalUsers", "newUsers", "engagementRate", "averageSessionDuration", "keyEvents", "totalRevenue"];
const shown = (measure: string, v: number) => (measure === "engagementRate" || /Rate$/.test(measure) ? `${nr(v * 100, 1)}%` : measure === "averageSessionDuration" ? `${nr(v)} s` : nr(v, /Revenue|Value|Cost/.test(measure) ? 2 : 0));

/** One question to Analytics, for now and the time before, joined by name. */
async function compare(s: Source, dimension: string | undefined, metrics: string[], p: ReturnType<typeof periods>, limit: number, contains?: { in: string; text: string }) {
  if (!s.analytics) throw new Refused("Google Analytics isn't connected here, only Google Search. Go on without it, and say so.");
  const got = await s.ask(`${s.analytics}:runReport`, { dateRanges: [{ startDate: p.now.start, endDate: p.now.end, name: "now" }, { startDate: p.before.start, endDate: p.before.end, name: "before" }], ...(dimension ? { dimensions: [{ name: dimension }] } : {}), metrics: metrics.map((name) => ({ name })), limit: 10_000,
    ...(contains ? { dimensionFilter: { filter: { fieldName: contains.in, stringFilter: { matchType: "CONTAINS", value: contains.text } } } } : {}) });
  const rows = new Map<string, { now: number[]; before: number[] }>(), none = () => metrics.map(() => 0);
  for (const r of got.rows ?? []) {
    // Google adds the name of the time as the last column.
    const keys = (r.dimensionValues ?? []).map((x: any) => x.value), when = keys.pop() === "before" ? "before" : "now", key = keys.join(" ") || "All";
    if (!rows.has(key)) rows.set(key, { now: none(), before: none() });
    rows.get(key)![when] = (r.metricValues ?? []).map((x: any) => Number(x.value) || 0);
  }
  return [...rows].sort((a, b) => b[1].now[0] - a[1].now[0] || b[1].before[0] - a[1].before[0]).slice(0, limit);
}
const comparison = (first: string, metrics: string[], rows: Awaited<ReturnType<typeof compare>>) => table([first, ...metrics.flatMap((m) => [m, "change"])], rows.map(([k, v]) => [k, ...metrics.flatMap((m, i) => [shown(m, v.now[i]), change(v.now[i], v.before[i])])]));
const when = (p: ReturnType<typeof periods>) => `${p.now.start} to ${p.now.end}, compared with ${p.before.start} to ${p.before.end}.`;
const word = (v: unknown, what: string) => { if (typeof v !== "string" || !/^[\w:]+$/.test(v)) throw new Refused(`Give the name of ${what}.`); return v; };

const TOOLS: { name: string; about: string; description: string; inputSchema: Record<string, unknown>; needs: "analytics" | "search"; run: (s: Source, input: any) => Promise<string> }[] = [
  { name: "website_overview", needs: "analytics", about: "What changed on the website: visitors, where they come from, which pages and what they did", description: "Google Analytics, the whole picture: totals, channels, campaigns and first pages, each compared with the time before. Always start here.",
    inputSchema: form({ days }),
    async run(s, input) {
      const p = periods(input.days, Date.now() - DAY), some = ["sessions", "engagementRate", "keyEvents", "totalRevenue"];
      const [all, channels, sources, pages, events] = await Promise.all([compare(s, undefined, MEASURES, p, 1), compare(s, "sessionDefaultChannelGroup", some, p, 12), compare(s, "sessionSourceMedium", some, p, 12), compare(s, "landingPage", some, p, 15), compare(s, "eventName", ["keyEvents", "eventCount"], p, 12)]);
      if (!all.length) return `Google Analytics has no visits in ${when(p)} Try more days.`;
      const key = events.filter(([, v]) => v.now[0] || v.before[0]);
      return [when(p), table(["Measure", "Now", "Before", "Change"], MEASURES.map((m, i) => [m, shown(m, all[0][1].now[i]), shown(m, all[0][1].before[i]), change(all[0][1].now[i], all[0][1].before[i])])), `Channels\n${comparison("Channel", some, channels)}`, `Sources\n${comparison("Source", some, sources)}`, `First page of a visit\n${comparison("Page", some, pages)}`,
        key.length ? `Key events\n${comparison("Event", ["keyEvents", "eventCount"], key)}` : "No key events are set up, so Analytics can't tell if visits lead to anything. That's worth saying.", "The newest day or two can still grow. Small numbers jump by chance, so don't explain a change of a few visits."].join("\n\n");
    } },
  { name: "website_numbers", needs: "analytics", about: "Any other question to Google Analytics", description: `One question to Google Analytics, compared with the time before. dimension is one of its names, such as landingPage, pagePath, sessionSourceMedium, sessionCampaignName, country, city, deviceCategory, date, dayOfWeek, hour, eventName, itemName or newVsReturning. metrics are up to five of its names, such as ${MEASURES.join(", ")}, screenPageViews, bounceRate, eventCount, transactions or itemRevenue.`,
    inputSchema: form({ dimension: text, metrics: { type: "array", items: text }, days, filter_dimension: text, filter_contains: text, limit: { ...number, description: "Up to 60." } }, ["dimension", "metrics"]),
    async run(s, input) {
      const p = periods(input.days, Date.now() - DAY), metrics = [input.metrics ?? []].flat().slice(0, 5).map((m: unknown) => word(m, "a metric")), dimension = word(input.dimension, "one dimension");
      if (!metrics.length) throw new Refused("Give at least one metric.");
      const rows = await compare(s, dimension, metrics, p, Math.min(Number(input.limit) || 25, 60), input.filter_contains ? { in: word(input.filter_dimension ?? dimension, "a dimension to filter by"), text: String(input.filter_contains) } : undefined);
      return rows.length ? `${when(p)}\n\n${comparison(dimension, metrics, dimension === "date" ? rows.sort((a, b) => a[0].localeCompare(b[0])) : rows)}` : `No results for ${when(p)}`;
    } },
  { name: "search_chances", needs: "search", about: "Which Google searches are worth work, and which lost or won visitors", description: "Google Search Console: finds the searches where a page is close to the top, is seen but not clicked, or lost or won visitors compared with the time before. Start here for anything about being found on Google.",
    inputSchema: form({ days: { ...days, description: `${days.description} Take 90 for a small website.` }, site: text }),
    async run(s, input) {
      const site = await s.site(input.site), p = periods(input.days, Date.now() - 3 * DAY);
      const rows = async (x: Period): Promise<Row[]> => (await s.ask(`${SEARCH}/${encodeURIComponent(site)}/searchAnalytics/query`, { startDate: x.start, endDate: x.end, dimensions: ["query", "page"], rowLimit: 5000 })).rows ?? [];
      const [now, before] = await Promise.all([rows(p.now), rows(p.before)]);
      return `${site}, ${when(p)} Google hides very rare searches, so these don't add up to all clicks.\n\n${chances(now, before)}`;
    } },
  { name: "search_numbers", needs: "search", about: "Any other question to Google Search Console", description: "Google Search Console: clicks, how often it was seen, share of clicks and average position by query, page, country, device or date.",
    inputSchema: form({ by: { ...text, enum: ["query", "page", "country", "device", "date"] }, days, site: text, query_contains: text, page_contains: text, limit: { ...number, description: "Up to 60." } }, ["by"]),
    async run(s, input) {
      const site = await s.site(input.site), p = periods(input.days, Date.now() - 3 * DAY), by = word(input.by, "query, page, country, device or date");
      const filters = [["query", input.query_contains], ["page", input.page_contains]].filter(([, v]) => v).map(([dimension, v]) => ({ dimension, operator: "contains", expression: String(v) }));
      const rows: Row[] = (await s.ask(`${SEARCH}/${encodeURIComponent(site)}/searchAnalytics/query`, { startDate: p.now.start, endDate: p.now.end, dimensions: [by], rowLimit: by === "date" ? 365 : Math.min(Number(input.limit) || 25, 60), ...(filters.length ? { dimensionFilterGroups: [{ filters }] } : {}) })).rows ?? [];
      return rows.length ? `${site}, ${p.now.start} to ${p.now.end}.\n\n${table([by, "Clicks", "Seen", "Clicked", "Position"], rows.map((r) => [r.keys[0], nr(r.clicks), nr(r.impressions), `${nr(r.ctr * 100, 1)}%`, nr(r.position, 1)]))}` : "No results.";
    } },
];

export const google: ToolSource = {
  async look(secret) {
    const s = source(secret), listed = ({ name, about }: { name: string; about: string }): Lookup => ({ name, about, on: true });
    // One of the two is enough. If a property was given, it has to work, so nobody thinks it's connected when it isn't.
    if (s.analytics) await compare(s, undefined, ["sessions"], periods(1, Date.now() - DAY), 1);
    const found = await sites(s.ask).catch((e) => { if (!s.analytics) throw e; return []; });
    if (!s.analytics && !found.length) throw trouble(tr`The key works, but it can't open any website yet.`, "", [{ text: tr`In Search Console, open Settings, then Users and permissions, and add the email address of the service account.`, link: "https://search.google.com/search-console/users" }, { text: tr`For Google Analytics, write the number of the property above.` }]);
    return TOOLS.filter((t) => (t.needs === "analytics" ? s.analytics : found.length)).map(listed);
  },
  async open(secret, connection) {
    const s = source(secret), tools = TOOLS.filter((t) => connection.tools.some((x) => x.on && x.name === t.name));
    if (!tools.length) throw new Refused("Nothing is switched on. Choose what employees can look up, under Connections.");
    return {
      id: connection.id, name: connection.name, tools: tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
      async call(name, input) {
        const t = tools.find((t) => t.name === name);
        if (!t) throw new Refused("This isn't switched on.");
        return cut(await t.run(s, input), LETTERS);
      },
      close: async () => {},
    };
  },
};
export const GOOGLE_LOOKUPS = TOOLS.map(({ name, about }): Lookup => ({ name, about, on: true }));
