// Tools the app reads through their normal API, because their MCP server isn't open to everyone.
// To add one: give it kind "api" in shared/connections.ts, and write here what it can look up.
import { tr } from "../shared/language.ts";
import type { Lookup } from "../shared/connections.ts";
import { cut, explain, hide, trouble, words, type Secret, type ToolSource } from "./connections.ts";
import { Refused } from "./office.ts";

type Ask = (body: object) => Promise<any>;
type Reader = {
  /** Finds out if the key works. It throws if it doesn't. */
  check: (ask: Ask) => Promise<unknown>;
  tools: { name: string; about: string; description: string; inputSchema: Record<string, unknown>; run: (ask: Ask, input: any) => Promise<unknown> }[];
};

const ROWS = 100;
const form = (properties: Record<string, object>, required: string[] = []) => ({ type: "object", properties, required, additionalProperties: false });

// ---- New Relic. Its MCP server needs a paid plan. This way works on every plan.

const accounts = async (ask: Ask): Promise<{ id: number; name: string }[]> => {
  const list = (await ask({ query: "{ actor { accounts { id name } } }" }))?.actor?.accounts ?? [];
  if (!list.length) throw Object.assign(trouble(tr`The key works, but it can't open any account.`, ""), { denied: "key" });
  return list;
};
/** Only questions pass. NRQL also has a word that removes data. */
export function cleanNrql(text: unknown): string {
  const nrql = String(text ?? "").trim();
  const bare = nrql.replace(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`[^`]*`/g, "''");
  if (!nrql || nrql.length > 4000) throw new Refused("Write one NRQL query, up to 4000 letters.");
  if (!/^(select|from|show|with)\b/i.test(bare) || /\b(delete|drop)\b/i.test(bare)) throw new Refused("Only questions are allowed. Begin with SELECT, FROM or SHOW.");
  return nrql;
}
async function nrql(ask: Ask, account: unknown, text: unknown): Promise<any[]> {
  const id = Number(account);
  if (!Number.isInteger(id) || id <= 0) throw new Refused("Give the number of the account. what_is_there lists them.");
  // Written as a quoted text, so nothing in it can become a command of its own.
  const data = await ask({ query: `{ actor { account(id: ${id}) { nrql(query: ${JSON.stringify(cleanNrql(text))}, timeout: 30) { results } } } }` });
  return data?.actor?.account?.nrql?.results ?? [];
}
const newRelic: Reader = {
  check: accounts,
  tools: [
    { name: "what_is_there", about: "See which kinds of data exist, and their details", description: "Call this first, without anything: it lists the accounts and the event types with data of the last 7 days. With an account and an event, it lists the attributes of that event, and the first moment it has data for. How far back data goes depends on the plan.",
      inputSchema: form({ account: { type: "integer" }, event: { type: "string", description: "An event type, such as Transaction." } }),
      async run(ask, { account, event }) {
        if (event) {
          if (!/^[\w:.]+$/.test(event)) throw new Refused("Give the name of one event type.");
          const id = account ?? (await accounts(ask))[0].id;
          const [keys, first] = await Promise.all([nrql(ask, id, `SELECT keyset() FROM \`${event}\` SINCE 7 days ago`), nrql(ask, id, `SELECT min(timestamp) AS first FROM \`${event}\` SINCE 90 days ago`).catch(() => [])]);
          const since = Number(first[0]?.first);
          return [{ dataSince: since > 0 ? new Date(since).toISOString() : "unknown" }, ...keys];
        }
        const all = await accounts(ask);
        return Promise.all(all.filter((a) => !account || a.id === account).slice(0, 5).map(async (a) => ({ account: a.id, name: a.name,
          events: await nrql(ask, a.id, "SHOW EVENT TYPES SINCE 7 days ago").then((r) => r.map((x) => x.eventType ?? x), (e: Error) => e.message) })));
      } },
    { name: "query", about: "Ask a question about errors, speed, visits or logs", description: `Asks one question in NRQL, New Relic's query language. Read only. At most ${ROWS} rows come back, so prefer count, average, percentile, FACET and TIMESERIES over single rows. Always give a period with SINCE. Don't ask for names, emails or addresses of people unless the job needs them.`,
      inputSchema: form({ account: { type: "integer" }, nrql: { type: "string", description: "Such as SELECT count(*) FROM TransactionError FACET error.class SINCE 1 day ago" } }, ["account", "nrql"]),
      run: (ask, input) => nrql(ask, input.account, input.nrql) },
  ],
};

const READERS: Record<string, Reader> = { "new-relic": newRelic };
const readerOf = (id = "") => { const r = READERS[id]; if (!r) throw new Refused(tr`The app doesn't know how to read this tool.`); return r; };

/** Sends one question, always to the address the app itself knows for this tool. */
const asking = (secret: Secret): Ask => async (body) => {
  if (!("url" in secret)) throw new Refused(tr`The address is missing.`);
  try {
    const res = await fetch(secret.url, { method: "POST", redirect: "error", signal: AbortSignal.timeout(45_000), headers: { "content-type": "application/json", ...secret.headers }, body: JSON.stringify(body) });
    const text = await res.text();
    if (!res.ok) throw Object.assign(new Error(`Error POSTing to endpoint: ${text}`), { code: res.status });
    const answer = JSON.parse(text);
    // Part of the answer can be there together with a mistake. The mistake helps to ask better.
    if (answer.errors?.length) {
      const said = words(hide(JSON.stringify({ errors: answer.errors }), secret));
      const e = explain(new Error(`Error POSTing to endpoint: ${said}`), secret);
      throw e.denied ? e : new Refused(said || "The tool didn't understand this question.");
    }
    return answer.data;
  } catch (e) { throw explain(e, secret); }
};

export const api: ToolSource = {
  async look(secret, service) {
    const reader = readerOf(service);
    await reader.check(asking(secret));
    return reader.tools.map(({ name, about }): Lookup => ({ name, about, on: true }));
  },
  async open(secret, connection) {
    const tools = readerOf(connection.id).tools.filter((t) => connection.tools.some((x) => x.on && x.name === t.name));
    if (!tools.length) throw new Refused("Nothing is switched on. Choose what employees can look up, under Connections.");
    const ask = asking(secret);
    await readerOf(connection.id).check(ask);
    return {
      id: connection.id, name: connection.name,
      tools: tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
      async call(name, input) {
        const t = tools.find((t) => t.name === name);
        if (!t) throw new Refused("This isn't switched on.");
        const found = await t.run(ask, input);
        const rows = Array.isArray(found) ? found : [found];
        return rows.length ? cut(hide(JSON.stringify(rows.slice(0, ROWS)), secret) + (rows.length > ROWS ? `\n[${rows.length - ROWS} more rows left out. Ask for something narrower.]` : "")) : "No results.";
      },
      close: async () => {},
    };
  },
};
