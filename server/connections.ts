// Lets employees read the person's other tools. The app is the one that connects: it knows the key, keeps the list of
// what may be used, and passes on only that. Employees never see a key, and never reach a tool by themselves.
import { later, tr } from "../shared/language.ts";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { mailAt, MAILS, mailOf, serviceOf, toolName, type Connection, type Fix, type Lookup, type Trouble } from "../shared/connections.ts";
import { slug } from "../shared/model.ts";
import { keyFrom } from "./google.ts";
import { Refused } from "./office.ts";

/** What the app keeps in a private file on this computer. */
export type Secret = { url: string; headers: Record<string, string> } | { host: string; port: number; user: string; password: string };
/** A connected tool, ready for one job. */
/** An answer with pictures to look at. */
export type Shown = { text: string; images?: { data: string; type: string }[] };
export type Kit = {
  id: string; name: string;
  tools: { name: string; description: string; inputSchema: Record<string, unknown> }[];
  call: (tool: string, input: Record<string, unknown>) => Promise<string | Shown>;
  close: () => Promise<void>;
  /** Public, so nothing in it has to be kept from anyone. */ open?: boolean;
  /** Part of the app, with its own limits. */ own?: boolean;
};
/** A connected tool only answers in words. */
export type TextKit = Omit<Kit, "call"> & { call: (tool: string, input: Record<string, unknown>) => Promise<string> };
export type ToolSource = {
  /** Connects once, and lists what the tool can look up. */
  look: (secret: Secret, service?: string) => Promise<Lookup[]>;
  open: (secret: Secret, connection: Connection) => Promise<TextKit>;
};

const WAIT = 15_000; // To connect.
const SLOW = 60_000; // For one answer.
const LETTERS = 8000; // A longer answer is cut. The employee pays for reading it again at every later step.
const ABOUT = 1200;
/** Everything that starts switched on together stays below this many letters, about 10,000 tokens. */
const ROOM = 40_000;
const HEAVY = 12_000;

export const cut = (s: string, most = LETTERS) => (s.length > most ? `${s.slice(0, most)}\n[Cut here. Ask for something narrower to see the rest.]` : s);

type Offered = { name: string; description?: string; inputSchema: Record<string, unknown>; annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean } };
const CHANGES = /(^|[_\-./])(create|add|insert|update|edit|set|write|delete|remove|destroy|drop|send|post|publish|archive|restore|merge|move|rename|upload|cancel|refund|pay|transfer|invite|enable|disable|apply|deploy|reset|switch|assign|resolve|trigger|approve|reply)([_\-./]|$)/i;
/** true: it only reads. undefined: the tool doesn't say. false: it can change something, so it's never offered. */
function reads(t: Offered, safe?: boolean): boolean | undefined {
  const { readOnlyHint, destructiveHint } = t.annotations ?? {};
  if (readOnlyHint === false || (readOnlyHint === undefined && destructiveHint)) return false;
  if (readOnlyHint || safe) return true;
  return CHANGES.test(t.name.replace(/([a-z])([A-Z])/g, "$1_$2")) ? false : undefined;
}
/** Claude accepts only a plain object as the form of a tool. The tool itself still checks everything. */
function form(schema: Record<string, unknown>) {
  const { $schema, anyOf, oneOf, allOf, not, ...rest } = schema ?? {};
  return { ...rest, type: "object", properties: rest.properties ?? {} } as Record<string, unknown>;
}
const size = (t: Offered) => Math.min(t.description?.length ?? 0, ABOUT) + JSON.stringify(form(t.inputSchema)).length;

/** Chooses what starts switched on: the most useful first, as long as it doesn't make every job expensive. */
export function choose(offered: Offered[], service?: string): Lookup[] {
  const s = serviceOf(service ?? "");
  const rank = (name: string) => { const n = s?.first?.indexOf(name) ?? -1; return n < 0 ? 999 : n; };
  const list = offered.map((t) => ({ t, ok: reads(t, s?.readOnly) })).filter((x) => x.ok !== false).sort((a, b) => rank(a.t.name) - rank(b.t.name));
  const known = list.some((x) => rank(x.t.name) < 999);
  let room = ROOM, count = 0;
  return list.slice(0, 300).map(({ t, ok }) => {
    const heavy = size(t) > HEAVY;
    const on = !!ok && size(t) <= room && count < 10 && (known ? rank(t.name) < 999 : !heavy);
    if (on) { room -= size(t); count++; }
    return { name: t.name, about: (t.description ?? "").replace(/\s+/g, " ").trim().slice(0, 200), on, ...(ok ? {} : { unsure: true }), ...(heavy ? { heavy } : {}) };
  });
}

// ---- Tools with an MCP address

export function cleanUrl(text: string) {
  let url: URL;
  try { url = new URL(text.trim()); } catch { throw new Refused(tr`This doesn't look like an address. It starts with https://.`); }
  // A key must not travel in the open. On this computer it doesn't travel.
  if (url.protocol !== "https:" && !(url.protocol === "http:" && /^(localhost|127\.0\.0\.1)$/.test(url.hostname))) throw new Refused(tr`The address must start with https://.`);
  if (url.username || url.password) throw new Refused(tr`Leave the user name and password out of the address, and put the key in its own field.`);
  return url;
}

/** Nothing the tool says may contain the key. */
export function hide(text: string, secret: Secret) {
  const words = "url" in secret ? Object.values(secret.headers).flatMap((v) => [v, v.replace(/^\w+ /, ""), JSON.stringify(v).slice(1, -1)]) : [secret.password];
  return words.filter((w) => w.length > 5).reduce((s, w) => s.replaceAll(w, "[hidden]"), text);
}

/** The readable part of an answer, which can be plain text, a web page or JSON. */
export function words(answer: string): string {
  const inside = (v: any, deep = 0): string => {
    if (typeof v === "string") return v;
    if (!v || typeof v !== "object" || deep > 4) return "";
    for (const k of ["message", "error_description", "detail", "error", "errors", "title", "reason"]) { const t = inside(v[k], deep + 1); if (t) return t; }
    return Array.isArray(v) ? inside(v[0], deep + 1) : "";
  };
  let text = answer;
  try { text = inside(JSON.parse(answer)); } catch {}
  text = text.replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  return text.length > 300 ? `${text.slice(0, 300)}…` : text;
}

/** A refusal with the tool's own words and what to check. The app adds what it knows about this tool in helped(). */
export function trouble(message: string, said: string, fixes: Fix[] = []): Refused {
  return Object.assign(new Refused(message), { trouble: { said, tried: [], fixes } satisfies Trouble });
}

/** Puts what usually goes wrong with this tool first, and at the very top what fits the tool's own words. */
export function helped(e: unknown, known: Fix[] = [], tried: string[] = []): unknown {
  if (!(e instanceof Refused) || !e.trouble) return e;
  const { said, fixes } = e.trouble;
  const fits = (f: Fix) => !!said && !!f.when?.test(said);
  const all = known.length ? known : fixes;
  e.trouble = { said, tried, fixes: [...all.filter(fits), ...all.filter((f) => !fits(f))].map(({ text, link }) => ({ text, ...(link ? { link } : {}) })) };
  return e;
}

const PLAN = /entitlement|\bplan\b|subscription|upgrade|not included/i;
const KEY_FIXES: Fix[] = [
  { text: later`Copy the whole key again, without spaces. Some tools show it only once, so you may need a new one.` },
  { text: later`The key needs permission to read. Look at what it’s allowed to do where you created it.`, when: /permission|scope|capabilit|forbidden/i },
  { text: later`In some tools an administrator first has to allow keys, or AI agents, for the whole company.` },
  { text: later`Some tools offer this only in a paid plan. Look at what yours includes.`, when: PLAN },
];

/** Words of a tool that doesn't let the app in, for tools that say it without the usual code. */
const REFUSED = /unauthori[sz]ed|forbidden|authenticat|permission|capabilit|entitlement|(invalid|missing|expired|incorrect|wrong)\W+(api\W?)?(key|token|credential)|access denied/i;

export function explain(e: any, secret: Extract<Secret, { url: string }>): Refused {
  if (e instanceof Refused) return e;
  const code = typeof e?.code === "number" ? e.code : 0, raw = String(e?.message ?? "");
  const answered = /Error POSTing to endpoint: /.test(raw);
  // Only what the tool itself wrote. Its key is taken out before the text is cut, so no half of it stays.
  const said = answered || (code < 0 && code !== -32000 && code !== -32001) ? words(hide(raw.replace(/^[\s\S]*?(Error POSTing to endpoint: |MCP error -?\d+: )/, ""), secret)) : "";
  const hasKey = Object.values(secret.headers).some(Boolean);
  if (/Redirect .*not followed/.test(raw)) return trouble(tr`This address sends the app on to another website. The app doesn't follow, so your key stays safe. Use the new address if you trust it.`, said);
  if (code === 401 || code === 403 || (REFUSED.test(said) && code < 500)) {
    if (!hasKey) return trouble(tr`It wants a key, or a sign-in in the browser. The app can only use a key for now. Look for “API key” or “token” in the settings of the tool.`, said);
    if (PLAN.test(said)) return Object.assign(trouble(tr`The key isn't the problem. The tool says that your account doesn't include this.`, said, [KEY_FIXES[3], KEY_FIXES[2]]), { denied: "plan" as const });
    const access = code === 403 || (code !== 401 && /permission|capabilit/i.test(said));
    return Object.assign(trouble(access ? tr`It didn't allow this key to connect.` : tr`It didn't accept this key.`, said, KEY_FIXES), { denied: access ? "access" as const : "key" as const });
  }
  const text = `${e?.name} ${raw} ${e?.cause?.code ?? ""}`;
  if (code === 429) return trouble(tr`It says that there were too many requests. Try again later.`, said);
  if (code >= 500) return trouble(tr`The tool itself has a problem right now (code ${code}). Try again later.`, said);
  if (!answered && /ENOTFOUND|EAI_AGAIN|ECONNREFUSED|fetch failed/i.test(text)) return new Refused(tr`Nothing answered at this address. Check it, and your internet connection.`);
  if (!answered && /timed? ?out|abort/i.test(text)) return new Refused(tr`It took too long to answer. Try again in a moment.`);
  return trouble(tr`This address answered${code >= 400 ? tr` with code ${code}` : ""}, but not in the way the app needs. If you typed the address, check that it's the tool's MCP address.`, said);
}

async function connect(secret: Extract<Secret, { url: string }>) {
  const url = cleanUrl(secret.url);
  const client = new Client({ name: "organization-zero", version: "1.0.0" });
  try {
    // The key can only go to the website the person gave. "same-origin" never follows to another one.
    await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: secret.headers }, redirectPolicy: "same-origin" }), { timeout: WAIT });
    const offered: Offered[] = [];
    let cursor: string | undefined;
    do {
      const page = await client.listTools({ cursor }, { timeout: WAIT });
      offered.push(...(page.tools as Offered[]));
      cursor = page.nextCursor;
    } while (cursor && offered.length < 1000);
    return { client, offered };
  } catch (e) {
    await client.close().catch(() => {});
    throw explain(e, secret);
  }
}

/** For the employee, who sees only the message. */
const spoken = (e: Refused) => (e.trouble?.said ? new Refused(tr`${e.message} It said: ${e.trouble.said}`) : e);

/** How much a refusal explains. "Not in this region" says the least. */
const weight = (e: unknown) => (!(e instanceof Refused) || !e.denied ? 0 : e.denied === "plan" ? 4 : /region/i.test(e.trouble?.said ?? "") ? 1 : e.denied === "key" ? 2 : 3);

/** The same tool can be in several places, such as Europe. When one doesn't know the key, the others of the same tool are asked too. */
export async function lookAround(source: ToolSource, secret: Secret, connection: Omit<Connection, "tools">, known?: Fix[]): Promise<{ secret: Secret; tools: Lookup[] }> {
  const s = serviceOf(connection.id), first = "url" in secret ? s?.places?.find(([, url]) => url === secret.url) : undefined;
  const places = first ? [first, ...s!.places!.filter((p) => p !== first)] : [];
  const tried: string[] = [];
  let worst: unknown;
  for (const place of places.length ? places : [undefined]) {
    const now = place ? { ...secret, url: place[1] } as Secret : secret;
    try { return { secret: now, tools: await source.look(now, connection.id) }; } catch (e) {
      if (place) tried.push(place[0]);
      // A place that knows the key and says what is missing explains more than one that doesn't know it.
      if (!worst || weight(e) > weight(worst)) worst = e;
      // Here the account is known, or the tool is down. Asking in other places wouldn't help.
      if (weight(e) > 3 || (tried.length < 2 && !weight(e))) break;
    }
  }
  throw helped(worst, s?.fixes ?? known, tried.length > 1 ? tried : []);
}

export const mcp: ToolSource = {
  async look(secret, service) {
    if (!("url" in secret)) throw new Refused(tr`The address is missing.`);
    const { client, offered } = await connect(secret);
    await client.close().catch(() => {});
    const list = choose(offered, service);
    if (!list.length) throw trouble(offered.length ? tr`This tool can only change things. The app needs something that reads.` : tr`The key works, but this tool didn't offer anything to read.`, "", KEY_FIXES.slice(1));
    return list;
  },
  async open(secret, connection) {
    if (!("url" in secret)) throw new Refused(tr`The address is missing.`);
    const { client, offered } = await connect(secret);
    // Both are checked again each time, because a tool can change what it offers.
    const on = new Set(connection.tools.filter((t) => t.on).map((t) => t.name));
    const tools = offered.filter((t) => on.has(t.name) && reads(t, serviceOf(connection.id)?.readOnly) !== false);
    if (!tools.length) {
      await client.close().catch(() => {});
      throw new Refused("Nothing is switched on. Choose what employees can look up, under Connections.");
    }
    return {
      id: connection.id, name: connection.name,
      tools: tools.map((t) => ({ name: t.name, description: (t.description ?? "").slice(0, ABOUT), inputSchema: form(t.inputSchema) })),
      async call(name, input) {
        if (!tools.some((t) => t.name === name)) throw new Refused("This isn't switched on.");
        let r: any;
        try { r = await client.callTool({ name, arguments: input }, undefined, { timeout: SLOW }); } catch (e: any) {
          // The tool's own words help the employee to correct the question.
          throw typeof e?.code === "number" && e.code < 0 && e.code !== -32001 ? new Refused(cut(hide(e.message, secret), 600)) : spoken(explain(e, secret));
        }
        const parts = (Array.isArray(r.content) ? r.content : []).map((x: any) => (x.type === "text" ? x.text : x.type === "resource" && x.resource?.text ? x.resource.text : `[${x.type}, left out]`));
        const text = hide(parts.join("\n").trim() || (r.structuredContent ? JSON.stringify(r.structuredContent) : "No results."), secret);
        if (r.isError) throw new Refused(cut(text, 1500));
        return cut(text);
      },
      close: () => client.close(),
    };
  },
};

// ---- What the person typed

/** Turns the form into a connection and its secret. Known tools bring their own address. */
export function fromForm(d: any, there: Pick<Connection, "id" | "kind" | "account">[] = []): { connection: Omit<Connection, "tools">; secret: Secret } {
  const str = (v: unknown, max = 2000) => String(v ?? "").trim().slice(0, max);
  const s = serviceOf(str(d.service));
  if (s?.kind === "email") {
    const user = str(d.user, 200), password = str(d.password, 200);
    if (!/^\S+@\S+\.\S+$/.test(user)) throw new Refused(tr`Write the email address of the inbox.`);
    if (!password) throw new Refused(tr`Paste the app password.`);
    const mail = MAILS.find((m) => m.id === d.mail) ?? mailOf(user);
    if (mail?.cannot) throw new Refused(mail.cannot);
    const [host, port] = (str(d.host, 200) || mail?.imap || "").split(":");
    if (!/^[\w-]+(\.[\w-]+)*$/.test(host)) throw new Refused(tr`Write the address of the mail server, such as imap.example.com.`);
    // Google shows its app passwords in groups of four, and the spaces aren't part of them.
    // The first inbox is what "email" means in a job. Each one after that gets a name of its own, and the same address stays the same connection.
    const at = mail && mail.imap === host ? mail : mailAt(host);
    const same = there.find((x) => x.kind === "email" && (x.id === d.id || x.account?.toLowerCase() === user.toLowerCase()));
    const id = same?.id ?? (there.some((x) => x.id === "email") ? slug(at?.id ?? user.split("@")[1], there.map((x) => x.id)) : "email");
    return { connection: { id, name: at?.name ?? tr`Email at ${user.split("@")[1]}`, kind: "email", account: user, ...(at ? { mail: at.id } : {}) }, secret: { host, port: Number(port) || 993, user, password: /^([a-z]{4} ){3}[a-z]{4}$/.test(password) ? password.replaceAll(" ", "") : password } };
  }
  if (s?.kind === "open") {
    const email = str(d.extra, 200);
    if (email && !/^[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+$/.test(email)) throw new Refused(tr`This isn't an email address. Correct it, or leave it empty.`);
    return { connection: { id: s.id, name: s.name, kind: s.kind }, secret: { url: s.places![0][1], headers: email ? { "user-agent": `Organization Zero ${email}` } : {} } };
  }
  if (s?.kind === "blog") {
    const user = str(d.user, 200), password = str(d.password, 200), typed = str(d.extra, 300), url = cleanUrl(/^https?:/.test(typed) ? typed : `https://${typed}`);
    if (!user || !password) throw new Refused(tr`Write your user name, and paste the application password.`);
    const base = `${url.origin}${url.pathname.replace(/\/(wp-admin|wp-login\.php).*$/, "").replace(/\/$/, "")}`;
    return { connection: { id: s.id, name: s.name, kind: s.kind, account: base.replace(/^https?:\/\//, "") }, secret: { url: base, headers: { Authorization: `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}` } } };
  }
  if (s?.kind === "google") {
    const property = str(d.extra, 40).replace(/^properties\//, "");
    if (property && !/^\d+$/.test(property)) throw new Refused(tr`The number of the property has only digits. The one that begins with G- is another one.`);
    return { connection: { id: s.id, name: s.name, kind: s.kind }, secret: { url: property ? `https://analyticsdata.googleapis.com/v1beta/properties/${property}` : "", headers: keyFrom(str(d.key, 8000)) } };
  }
  const key = str(d.key, 4000);
  if (/[\r\n]/.test(key)) throw new Refused(tr`The key has more than one line. Copy only the key.`);
  if (s?.kind === "mcp" || s?.kind === "api") {
    const extra = str(d.extra, 100);
    if (!key) throw new Refused(tr`Paste the key from ${tr(s.name)}.`);
    if (s.starts && !key.startsWith(s.starts)) throw trouble(tr`This is another kind of key. The one the app needs begins with ${s.starts}.`, "", [{ text: s.steps![0][0], link: s.steps![0][1] }]);
    if (s.extra && !/^[\w-]+$/.test(extra)) throw new Refused(tr`${tr(s.extra.label)} is missing. ${tr(s.extra.hint)}`);
    const [, url] = s.places![0];
    return { connection: { id: s.id, name: s.name, kind: s.kind }, secret: { url: url.replace("{extra}", extra), headers: { ...s.headers, [s.header!]: s.header === "Authorization" ? `Bearer ${key}` : key } } };
  }
  const name = str(d.name, 40);
  if (!name) throw new Refused(tr`Give this tool a name.`);
  // A job can already wait for this tool under an id of its own.
  const id = typeof d.id === "string" && d.id && slug(d.id) === d.id ? d.id : slug(name);
  if (serviceOf(id) || id === "desk") throw new Refused(tr`Choose another name. “${toolName({}, id)}” is already used by the app.`);
  if (/[{}]/.test(str(d.url))) throw new Refused(tr`Fill in the missing part of the address first.`);
  const headers: Record<string, string> = {};
  for (const k of (Array.isArray(d.keys) ? d.keys : [{ header: d.header, value: key }]).slice(0, 4)) {
    const header = str(k?.header, 60) || "Authorization", value = str(k?.value, 4000), prefix = str(k?.prefix, 20);
    if (!/^[\w-]+$/.test(header)) throw new Refused(tr`The name of the header can only have letters, numbers and dashes.`);
    if (/[\r\n]/.test(value)) throw new Refused(tr`The key has more than one line. Copy only the key.`);
    const start = prefix || (header.toLowerCase() === "authorization" ? "Bearer" : "");
    if (value) headers[header] = start && !/^\w+ /.test(value) ? `${start} ${value}` : value;
  }
  return { connection: { id, name, kind: "mcp" }, secret: { url: cleanUrl(str(d.url)).href, headers } };
}

/** Tries an address without any key, to see if a tool lives there. */
export async function answers(url: string): Promise<"yes" | "no"> {
  try {
    const res = await fetch(url, { method: "POST", redirect: "error", signal: AbortSignal.timeout(10_000), headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "organization-zero", version: "1.0.0" } } }) });
    await res.body?.cancel();
    return res.ok || res.status === 401 || res.status === 403 ? "yes" : "no";
  } catch { return "no"; }
}
