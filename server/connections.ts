// Lets employees read the person's other tools. The app is the one that connects: it knows the key, keeps the list of
// what may be used, and passes on only that. Employees never see a key, and never reach a tool by themselves.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { serviceOf, toolName, type Connection, type Lookup } from "../shared/connections.ts";
import { slug } from "../shared/model.ts";
import { Refused } from "./office.ts";

/** What the app keeps in a private file on this computer. */
export type Secret = { url: string; headers: Record<string, string> } | { host: string; port: number; user: string; password: string };
/** A connected tool, ready for one job. */
export type Kit = {
  id: string; name: string;
  tools: { name: string; description: string; inputSchema: Record<string, unknown> }[];
  call: (tool: string, input: Record<string, unknown>) => Promise<string>;
  close: () => Promise<void>;
};
export type ToolSource = {
  /** Connects once, and lists what the tool can look up. */
  look: (secret: Secret, service?: string) => Promise<Lookup[]>;
  open: (secret: Secret, connection: Connection) => Promise<Kit>;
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
  try { url = new URL(text.trim()); } catch { throw new Refused("This doesn't look like an address. It starts with https://."); }
  // A key must not travel in the open. On this computer it doesn't travel.
  if (url.protocol !== "https:" && !(url.protocol === "http:" && /^(localhost|127\.0\.0\.1)$/.test(url.hostname))) throw new Refused("The address must start with https://.");
  if (url.username || url.password) throw new Refused("Leave the user name and password out of the address, and put the key in its own field.");
  return url;
}

/** Nothing the tool says may contain the key. */
function hide(text: string, secret: Secret) {
  const words = "url" in secret ? Object.values(secret.headers).flatMap((v) => [v, v.replace(/^Bearer /, "")]) : [secret.password];
  return words.filter((w) => w.length > 5).reduce((s, w) => s.replaceAll(w, "[hidden]"), text);
}

function explain(e: any, secret: Extract<Secret, { url: string }>): Refused {
  if (e instanceof Refused) return e;
  const text = `${e?.name} ${e?.code} ${e?.message} ${e?.cause?.code ?? ""}`;
  const hasKey = Object.values(secret.headers).some(Boolean);
  if (/\b(401|403)\b|Unauthorized|Forbidden/i.test(text)) {
    return new Refused(hasKey ? "It didn't accept this key. Check that you copied all of it, and that it's allowed to read." : "It wants a key, or a sign-in in the browser. The app can only use a key for now. Look for “API key” or “token” in the settings of the tool.");
  }
  if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|fetch failed/i.test(text)) return new Refused("Nothing answered at this address. Check it, and your internet connection.");
  if (/timed? ?out|abort/i.test(text)) return new Refused("It took too long to answer. Try again in a moment.");
  if (/\b429\b/.test(text)) return new Refused("It says that there were too many requests. Try again later.");
  return new Refused("This address answered, but not in the way the app needs. It should be the tool's MCP address.");
}

async function connect(secret: Extract<Secret, { url: string }>) {
  const url = cleanUrl(secret.url);
  const client = new Client({ name: "organization-zero", version: "1.0.0" });
  try {
    // Without redirects, the key can only go to the address the person gave.
    await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: secret.headers }, fetch: (u, init) => fetch(u, { ...init, redirect: "error" }) }), { timeout: WAIT });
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

export const mcp: ToolSource = {
  async look(secret, service) {
    if (!("url" in secret)) throw new Refused("The address is missing.");
    const { client, offered } = await connect(secret);
    await client.close().catch(() => {});
    const list = choose(offered, service);
    if (!list.length) throw new Refused(offered.length ? "This tool can only change things. The app needs something that reads." : "This tool didn't offer anything to read.");
    return list;
  },
  async open(secret, connection) {
    if (!("url" in secret)) throw new Refused("The address is missing.");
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
          throw typeof e?.code === "number" && e.code < 0 && e.code !== -32001 ? new Refused(cut(hide(e.message, secret), 600)) : explain(e, secret);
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
export function fromForm(d: any): { connection: Omit<Connection, "tools">; secret: Secret } {
  const str = (v: unknown, max = 2000) => String(v ?? "").trim().slice(0, max);
  const s = serviceOf(str(d.service));
  if (s?.kind === "email") {
    const user = str(d.user, 200), password = str(d.password, 200);
    if (!/^\S+@\S+\.\S+$/.test(user)) throw new Refused("Write the email address of the inbox.");
    if (!password) throw new Refused("Paste the app password.");
    const [host, port] = str(d.host, 200).split(":");
    if (!/^[\w-]+(\.[\w-]+)*$/.test(host)) throw new Refused("Write the address of the mail server, such as imap.example.com.");
    // Google shows its app passwords in groups of four, and the spaces aren't part of them.
    return { connection: { id: "email", name: s.name, kind: "email" }, secret: { host, port: Number(port) || 993, user, password: /^([a-z]{4} ){3}[a-z]{4}$/.test(password) ? password.replaceAll(" ", "") : password } };
  }
  const key = str(d.key, 4000);
  if (/[\r\n]/.test(key)) throw new Refused("The key has more than one line. Copy only the key.");
  if (s?.kind === "mcp") {
    const extra = str(d.extra, 100);
    if (!key) throw new Refused(`Paste the key from ${s.name}.`);
    if (s.extra && !/^[\w-]+$/.test(extra)) throw new Refused(`${s.extra.label} is missing. ${s.extra.hint}`);
    const [, url] = s.places!.find(([name]) => name === d.place) ?? s.places![0];
    return { connection: { id: s.id, name: s.name, kind: "mcp" }, secret: { url: url.replace("{extra}", extra), headers: { ...s.headers, [s.header!]: s.header === "Authorization" ? `Bearer ${key}` : key } } };
  }
  const name = str(d.name, 40);
  if (!name) throw new Refused("Give this tool a name.");
  // A job can already wait for this tool under an id of its own.
  const id = typeof d.id === "string" && d.id && slug(d.id) === d.id ? d.id : slug(name);
  if (serviceOf(id) || id === "desk") throw new Refused(`Choose another name. “${toolName({}, id)}” is already used by the app.`);
  if (/[{}]/.test(str(d.url))) throw new Refused("Fill in the missing part of the address first.");
  const headers: Record<string, string> = {};
  for (const k of (Array.isArray(d.keys) ? d.keys : [{ header: d.header, value: key }]).slice(0, 4)) {
    const header = str(k?.header, 60) || "Authorization", value = str(k?.value, 4000), prefix = str(k?.prefix, 20);
    if (!/^[\w-]+$/.test(header)) throw new Refused("The name of the header can only have letters, numbers and dashes.");
    if (/[\r\n]/.test(value)) throw new Refused("The key has more than one line. Copy only the key.");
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
