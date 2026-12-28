// The tools a company can connect, so employees can read them. Any tool with an MCP address works. The ones here only save the person some typing.
import { slug, type Company, type Job } from "./model.ts";

/** One thing a tool can look up. "about" comes from the tool itself. */
export type Lookup = { name: string; about: string; on: boolean; /** The tool doesn't say that this only reads. */ unsure?: boolean; /** Long to explain, so it makes each job more expensive. */ heavy?: boolean };
/** What the company's files say about a connection. The address and the key are kept somewhere else. */
export type Connection = { id: string; name: string; kind: "mcp" | "email"; tools: Lookup[] };

export type Service = {
  id: string; name: string; kind: "mcp" | "email" | "database"; /** What employees can do with it. */ what: string;
  /** Other words people use for it. */ also?: RegExp;
  /** Where it is. With more than one place, the person chooses. "{extra}" is replaced by what the person types. */
  places?: [name: string, url: string][]; extra?: { label: string; hint: string };
  /** How the key is sent. */ header?: string; headers?: Record<string, string>;
  /** With these headers or this address, the service itself refuses every change. */ readOnly?: boolean;
  /** Which lookups start switched on, the most useful first. */ first?: string[];
  key?: string; steps?: [text: string, link?: string][];
  /** How a right key begins, when the tool says so. */ starts?: string;
  /** Why it usually doesn't connect, the most likely first. One whose words are in the tool's own answer goes to the top. */ fixes?: Fix[];
};
export type Fix = { text: string; link?: string; when?: RegExp };
/** Why a tool didn't connect: its own words, the places the app tried, and what to check, in order. */
export type Trouble = { said: string; tried: string[]; fixes: { text: string; link?: string }[] };
export const SERVICES: Service[] = [
  {
    id: "posthog", name: "PostHog", kind: "mcp", what: "How people use your product", also: /^post ?(hog+|hawk|hug|hock?|hoc)s?$/,
    places: [["PostHog Cloud", "https://mcp.posthog.com/mcp"]], header: "Authorization",
    headers: { "x-posthog-read-only": "true", "x-posthog-mcp-mode": "tools" }, readOnly: true,
    first: ["read-data-schema", "execute-sql", "insights-list", "insight-query", "query-retention", "query-trends"],
    key: "phx_…", steps: [["In PostHog, open the settings of your account and choose Personal API keys.", "https://app.posthog.com/settings/user-api-keys"], ["Create a key. Choose the preset called MCP Server, and only the project your employees should read."], ["Copy the key and paste it here."]],
    fixes: [
      { text: "The key must be a personal API key made with the preset called MCP Server. The project key that your website uses doesn’t work here.", link: "https://app.posthog.com/settings/user-api-keys", when: /scope|personal api key/i },
      { text: "The key must include the project your employees should read.", link: "https://app.posthog.com/settings/user-api-keys", when: /project|organi[sz]ation/i },
    ],
  }, {
    id: "new-relic", name: "New Relic", kind: "mcp", what: "Errors, speed and health of your product", also: /^new ?relic$/,
    places: [["United States", "https://mcp.newrelic.com/mcp/"], ["Europe", "https://mcp.eu.newrelic.com/mcp/"], ["Japan", "https://mcp.jp.newrelic.com/mcp/"]], header: "api-key", readOnly: true,
    first: ["list_available_new_relic_accounts", "execute_nrql_query", "list_recent_issues", "analyze_golden_metrics", "get_error_statistics"],
    key: "NRAK-…", steps: [["In New Relic, an administrator opens Administration, then Feature Control, and switches on New Relic MCP Server and the smaller switch API Keys below it.", "https://docs.newrelic.com/docs/accounts/accounts-billing/new-relic-one-user-management/feature-control-manager/"], ["Open API keys and create one of the type User.", "https://one.newrelic.com/api-keys"], ["Copy the key and paste it here. Choose where your data is: Europe if your New Relic address has “eu” in it."]],
    starts: "NRAK-", fixes: [
      { text: "API keys may be switched off for the New Relic MCP Server. An administrator opens Administration, then Feature Control, and switches on New Relic MCP Server and the smaller switch API Keys below it.", link: "https://docs.newrelic.com/docs/accounts/accounts-billing/new-relic-one-user-management/feature-control-manager/", when: /disabled|not enabled|feature/i },
      { text: "The person who made the key may not be allowed to use the MCP server. An administrator adds them to a group with a role for the whole organization, such as Organization Read Only.", link: "https://docs.newrelic.com/docs/accounts/accounts-billing/new-relic-one-user-management/user-management-concepts/", when: /capabilit|permission/i },
      { text: "The key may be deleted, or not copied completely. Create a new one of the type User.", link: "https://one.newrelic.com/api-keys", when: /authentication required|invalid|expired/i },
    ],
  }, {
    id: "email", name: "Email", kind: "email", what: "An inbox, at Gmail, iCloud, Yahoo and others", also: /^(g ?mail|google mail|e ?mails?|inbox|outlook|hotmail|icloud mail|yahoo mail|imap|mailbox|support (e ?mail|inbox))$/,
  }, {
    id: "database", name: "MongoDB", kind: "database", what: "Your own numbers, straight from the database", also: /^(mongo ?db|mongo|database|db|company database|our database)$/,
  }, {
    id: "supabase", name: "Supabase", kind: "mcp", what: "A Postgres database at Supabase",
    places: [["Supabase", "https://mcp.supabase.com/mcp?read_only=true&features=database&project_ref={extra}"]], extra: { label: "Project ID", hint: "In Supabase, under Project Settings, General." }, header: "Authorization", readOnly: true,
    first: ["list_tables", "execute_sql"],
    key: "sbp_…", steps: [["In Supabase, open the access tokens of your account and create one.", "https://supabase.com/dashboard/account/tokens"], ["Copy the token and paste it here, with the ID of your project."]],
    fixes: [
      { text: "The key must be an access token of your account. It begins with sbp_. The keys of the project itself don’t work here.", link: "https://supabase.com/dashboard/account/tokens" },
      { text: "The project ID must be of a project this account can open. You find it under Project Settings, General.", link: "https://supabase.com/dashboard/project/_/settings/general", when: /project/i },
    ],
  }, {
    id: "neon", name: "Neon", kind: "mcp", what: "A Postgres database at Neon",
    places: [["Neon", "https://mcp.neon.tech/mcp?readonly=true&category=querying&category=schema&projectId={extra}"]], extra: { label: "Project ID", hint: "In Neon, under the settings of the project." }, header: "Authorization", readOnly: true,
    first: ["get_database_tables", "describe_table_schema", "run_sql"],
    key: "napi_…", steps: [["In Neon, create an API key.", "https://console.neon.tech/app/settings?modal=create_api_key"], ["Copy the key and paste it here, with the ID of your project."]],
    fixes: [
      { text: "The key may be deleted, or not copied completely. Create a new one.", link: "https://console.neon.tech/app/settings?modal=create_api_key" },
      { text: "The project ID must be of a project this key can open. You find it under the settings of the project.", link: "https://console.neon.tech/app/projects", when: /project/i },
    ],
  }, {
    id: "github", name: "GitHub", kind: "mcp", what: "Issues, code and what your team shipped", also: /^git ?hub( issues)?$/,
    places: [["GitHub", "https://api.githubcopilot.com/mcp/readonly"]], header: "Authorization", readOnly: true,
    first: ["list_issues", "search_issues", "list_pull_requests", "list_commits", "get_file_contents"],
    key: "github_pat_…", steps: [["In GitHub, create a fine-grained token that can only read, for the repositories your employees need.", "https://github.com/settings/personal-access-tokens/new"], ["Copy the token and paste it here."]],
    fixes: [
      { text: "The token may be expired, or not copied completely. Look at its date, or create a new one.", link: "https://github.com/settings/personal-access-tokens" },
      { text: "If the repositories belong to an organization, one of its owners may have to approve the token first.", link: "https://github.com/settings/personal-access-tokens", when: /organi[sz]ation|resource not accessible|approv/i },
    ],
  },
];
export const serviceOf = (id: string) => SERVICES.find((s) => s.id === id);
/** The ready-made tool somebody means, also when it was misheard or misspelled. */
export const serviceNamed = (name: string) => { const word = name.toLowerCase().trim().replace(/^(the|our|my) /, ""); return SERVICES.find((s) => s.id === slug(word) || s.also?.test(word)); };

/** Email companies whose address for reading mail is known. */
export const MAIL: Record<string, string> = {
  "gmail.com": "imap.gmail.com", "googlemail.com": "imap.gmail.com", "icloud.com": "imap.mail.me.com", "me.com": "imap.mail.me.com",
  "yahoo.com": "imap.mail.yahoo.com", "yahoo.com.br": "imap.mail.yahoo.com", "fastmail.com": "imap.fastmail.com", "zoho.com": "imap.zoho.com",
};

/** How to connect a tool the app doesn't know, found on the web by an agent. The app checks the address itself. */
export type Guide = {
  id: string; name: string; at: string; /** One or two sentences: if it can be connected, and what it gives. */ summary: string;
  steps: { text: string; link: string }[];
  /** Where it is. Parts in braces, like {account}, are for the person to fill in. Empty when there is nothing to connect. */
  url: string; /** The page that says so. */ source: string;
  keys: { label: string; header: string; prefix: string }[];
  /** same: the address is on the tool's own website. The person is warned about any other. */
  /** What usually goes wrong. Older guides don't have it. */ problems?: { text: string; link: string }[];
  site: "same" | "other"; /** What happened when the app tried the address, without a key. */ answers: "yes" | "no" | "unknown";
};
/** The part of an address that somebody owns, such as "notion" in mcp.notion.com. */
const owner = (host: string) => { const p = host.toLowerCase().split("."); return p.at(p.length > 2 && /^(com?|org|net|gov|edu)$/.test(p.at(-2)!) ? -3 : -2) ?? ""; };
const letters = (s: string) => slug(s).replaceAll("-", "");
/** If an address belongs to the website with the tool's own name. Anything that only looks similar doesn't. */
export function ownSite(name: string, url: string) {
  try { return letters(owner(new URL(url.replace(/\{\w+\}/g, "x")).hostname)) === letters(name.replace(/\.(com|io|ai|app|dev)$/i, "")); } catch { return false; }
}

const nameFrom = (id: string) => id.split("-").map((w) => w[0]?.toUpperCase() + w.slice(1)).join(" ");
/** The name of a connection, also of one that isn't there yet. */
export const toolName = (c: { connections?: { id: string; name: string }[] }, id: string) =>
  c.connections?.find((x) => x.id === id)?.name ?? serviceOf(id)?.name ?? nameFrom(id);

type Has = Pick<Company, "database"> & { connections: { id: string }[] };
/** Everything a job reads besides the web. The database is one of them. */
export const toolsOf = (j: Pick<Job, "data" | "uses">) => [...(j.data ? ["database"] : []), ...(j.uses ?? [])];
/** Reads something private, so it never opens the web and never gives work to others. */
export const isPrivate = (j: Pick<Job, "data" | "uses">) => toolsOf(j).length > 0;
/** What a job still waits for. It can start when this is empty. */
export const missing = (c: Has, j: Pick<Job, "data" | "uses">) => toolsOf(j).filter((id) => (id === "database" ? !c.database : !c.connections.some((x) => x.id === id)));
export const connected = (c: Has) => [...(c.database ? ["database"] : []), ...c.connections.map((x) => x.id)];
