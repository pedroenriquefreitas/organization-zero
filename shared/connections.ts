// The tools a company can connect, so employees can read them. Any tool with an MCP address works. The ones here only save the person some typing.
import { later, tr } from "./language.ts";
import { slug, type Company, type Job } from "./model.ts";

/** One thing a tool can look up. "about" comes from the tool itself. */
export type Lookup = { name: string; about: string; on: boolean; /** The tool doesn't say that this only reads. */ unsure?: boolean; /** Long to explain, so it makes each job more expensive. */ heavy?: boolean };
/** What the company's files say about a connection. The address and the key are kept somewhere else. */
export type Connection = { id: string; name: string; kind: "mcp" | "api" | "email" | "open" | "google" | /** Where the person puts finished texts. Employees never see it. */ "blog"; tools: Lookup[];
  /** For an inbox: which email company, and whose address. */ mail?: string; account?: string };

export type Service = {
  id: string; name: string; kind: "mcp" | "api" | "email" | "database" | "google" | "blog" | /** Public: no key, and everyone with the internet can use it. */ "open"; /** What employees can do with it. */ what: string;
  /** Other words people use for it. */ also?: RegExp;
  /** Where it is. With more than one place, the app tries them in this order. "{extra}" is replaced by what the person types. */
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
    id: "sec", name: later`Official company numbers`, kind: "open", what: later`Sales, profit and reports of companies listed in the US`, also: /^(sec|edgar|stocks?|stock numbers|company (numbers|reports|filings))$/,
    places: [["SEC", "https://data.sec.gov"]], readOnly: true, extra: { label: later`Your email address, if you like`, hint: later`Numbers work without it. The SEC only opens whole reports to programs that give a contact. It goes to the SEC and nowhere else.` },
    fixes: [{ text: later`The website of the SEC may be down or busy. Try again in a few minutes.`, link: "https://www.sec.gov" }],
  },
  {
    id: "google", name: later`Google Analytics and Search`, kind: "google", what: later`Who visits your website, what they do there, and how they find it`, also: /^(google ?)?(analytics|search console|webmaster tools|ga ?4?)( and search( console)?)?$/, readOnly: true,
    extra: { label: later`Number of the property in Google Analytics`, hint: later`In Google Analytics, under Admin, Property details. Leave it empty if you only use Search Console.` },
    steps: [
      [later`In Google Cloud, choose or create a project, and turn on the Google Analytics Data API.`, "https://console.cloud.google.com/apis/library/analyticsdata.googleapis.com"],
      [later`In the same project, turn on the Google Search Console API.`, "https://console.cloud.google.com/apis/library/searchconsole.googleapis.com"],
      [later`Create a service account with any name and no role. It’s an extra user for your employees. Open it, then Keys, Add key, JSON. Google downloads a file.`, "https://console.cloud.google.com/iam-admin/serviceaccounts"],
      [later`Copy the email address of the service account. In Google Analytics, open Admin, then Property access management, and add it as a Viewer.`, "https://analytics.google.com/analytics/web/#/admin"],
      [later`In Search Console, open Settings, then Users and permissions, and add the same address with restricted access.`, "https://search.google.com/search-console/users"],
      [later`Choose the downloaded file here.`],
    ],
    fixes: [
      { text: later`The API may still be off in the project of the service account. After you turn it on, it takes a few minutes.`, link: "https://console.cloud.google.com/apis/library/analyticsdata.googleapis.com", when: /has not been used|disabled|enable/i },
      { text: later`The service account has to be a Viewer of this property in Google Analytics.`, link: "https://analytics.google.com/analytics/web/#/admin", when: /permission/i },
      { text: later`The number must be the one of the property. It has only digits, and it isn’t the one that begins with G-.`, link: "https://analytics.google.com/analytics/web/#/admin", when: /property/i },
      { text: later`The key may be deleted. Create a new one for the same service account.`, link: "https://console.cloud.google.com/iam-admin/serviceaccounts", when: /grant|jwt|signature|account not found/i },
    ],
  }, {
    id: "wordpress", name: later`WordPress blog`, kind: "blog", what: later`Put finished articles on your blog, as a draft or public`, also: /^(word ?press|wp|(our |my )?blog)( blog)?$/,
    extra: { label: later`Address of the blog`, hint: later`The page where it begins, such as https://example.com.` },
    steps: [[later`In WordPress, open Users, then Profile. Under Application Passwords, write any name and add one. It needs a user who can write posts.`], [later`Copy the password and paste it here, with your user name.`]],
    fixes: [
      { text: later`Use the application password, and not the one you sign in with. The user name is the one in your WordPress profile.`, when: /password|incorrect|unknown user|not currently logged in/i },
      { text: later`Some hosts or security plugins switch application passwords or the REST API off. Look for it in their settings.`, when: /disabled|forbidden|rest/i },
    ],
  }, {
    id: "posthog", name: "PostHog", kind: "mcp", what: later`How people use your product`, also: /^post ?(hog+|hawk|hug|hock?|hoc)s?$/,
    places: [["PostHog Cloud", "https://mcp.posthog.com/mcp"]], header: "Authorization",
    headers: { "x-posthog-read-only": "true", "x-posthog-mcp-mode": "tools" }, readOnly: true,
    first: ["read-data-schema", "execute-sql", "insights-list", "insight-query", "query-retention", "query-trends"],
    key: "phx_…", steps: [[later`In PostHog, open the settings of your account and choose Personal API keys.`, "https://app.posthog.com/settings/user-api-keys"], [later`Create a key. Choose the preset called MCP Server, and only the project your employees should read.`], [later`Copy the key and paste it here.`]],
    fixes: [
      { text: later`The key must be a personal API key made with the preset called MCP Server. The project key that your website uses doesn’t work here.`, link: "https://app.posthog.com/settings/user-api-keys", when: /scope|personal api key/i },
      { text: later`The key must include the project your employees should read.`, link: "https://app.posthog.com/settings/user-api-keys", when: /project|organi[sz]ation/i },
    ],
  }, {
    id: "new-relic", name: "New Relic", kind: "api", what: later`Errors, speed and health of your product`, also: /^new ?relic$/,
    places: [[later`United States`, "https://api.newrelic.com/graphql"], [later`Europe`, "https://api.eu.newrelic.com/graphql"], [later`Japan`, "https://api.jp.newrelic.com/graphql"]], header: "API-Key", readOnly: true,
    key: "NRAK-…", steps: [[later`In New Relic, open API keys and create one of the type User. The Free plan is enough.`, "https://one.newrelic.com/api-keys"], [later`Copy the key and paste it here.`]],
    starts: "NRAK-", fixes: [
      { text: later`The key may be deleted, or not copied completely. Create a new one of the type User.`, link: "https://one.newrelic.com/api-keys" },
      { text: later`The key can only open what its owner can open. The owner needs access to the account with your data.`, link: "https://docs.newrelic.com/docs/accounts/accounts-billing/new-relic-one-user-management/user-management-concepts/", when: /access|permission|account/i },
    ],
  }, {
    id: "email", name: later`Email inbox`, kind: "email", what: later`Any other inbox with an app password`, also: /^(e ?mails?|(e ?mail )?inbox|imap|mailbox|support (e ?mail|inbox))$/,
  }, {
    id: "database", name: "MongoDB", kind: "database", what: later`Your own numbers, straight from the database`, also: /^(mongo ?db|mongo|database|db|company database|our database)$/,
  }, {
    id: "supabase", name: "Supabase", kind: "mcp", what: later`A Postgres database at Supabase`,
    places: [["Supabase", "https://mcp.supabase.com/mcp?read_only=true&features=database&project_ref={extra}"]], extra: { label: later`Project ID`, hint: later`In Supabase, under Project Settings, General.` }, header: "Authorization", readOnly: true,
    first: ["list_tables", "execute_sql"],
    key: "sbp_…", steps: [[later`In Supabase, open the access tokens of your account and create one.`, "https://supabase.com/dashboard/account/tokens"], [later`Copy the token and paste it here, with the ID of your project.`]],
    fixes: [
      { text: later`The key must be an access token of your account. It begins with sbp_. The keys of the project itself don’t work here.`, link: "https://supabase.com/dashboard/account/tokens" },
      { text: later`The project ID must be of a project this account can open. You find it under Project Settings, General.`, link: "https://supabase.com/dashboard/project/_/settings/general", when: /project/i },
    ],
  }, {
    id: "neon", name: "Neon", kind: "mcp", what: later`A Postgres database at Neon`,
    places: [["Neon", "https://mcp.neon.tech/mcp?readonly=true&category=querying&category=schema&projectId={extra}"]], extra: { label: later`Project ID`, hint: later`In Neon, under the settings of the project.` }, header: "Authorization", readOnly: true,
    first: ["get_database_tables", "describe_table_schema", "run_sql"],
    key: "napi_…", steps: [[later`In Neon, create an API key.`, "https://console.neon.tech/app/settings?modal=create_api_key"], [later`Copy the key and paste it here, with the ID of your project.`]],
    fixes: [
      { text: later`The key may be deleted, or not copied completely. Create a new one.`, link: "https://console.neon.tech/app/settings?modal=create_api_key" },
      { text: later`The project ID must be of a project this key can open. You find it under the settings of the project.`, link: "https://console.neon.tech/app/projects", when: /project/i },
    ],
  }, {
    id: "github", name: "GitHub", kind: "mcp", what: later`Issues, code and what your team shipped`, also: /^git ?hub( issues)?$/,
    places: [["GitHub", "https://api.githubcopilot.com/mcp/readonly"]], header: "Authorization", readOnly: true,
    first: ["list_issues", "search_issues", "list_pull_requests", "list_commits", "get_file_contents"],
    key: "github_pat_…", steps: [[later`In GitHub, create a fine-grained token that can only read, for the repositories your employees need.`, "https://github.com/settings/personal-access-tokens/new"], [later`Copy the token and paste it here.`]],
    fixes: [
      { text: later`The token may be expired, or not copied completely. Look at its date, or create a new one.`, link: "https://github.com/settings/personal-access-tokens" },
      { text: later`If the repositories belong to an organization, one of its owners may have to approve the token first.`, link: "https://github.com/settings/personal-access-tokens", when: /organi[sz]ation|resource not accessible|approv/i },
    ],
  },
];
export const serviceOf = (id: string) => SERVICES.find((s) => s.id === id);
/** The ready-made tool somebody means, also when it was misheard or misspelled. */
const plainName = (name: string) => name.toLowerCase().trim().replace(/^(the|our|my) /, "");
export const serviceNamed = (name: string) => { const word = plainName(name); return SERVICES.find((s) => s.id === slug(word) || plainName(tr(s.name)) === word || s.also?.test(word) || (s.kind === "email" && !!mailNamed(word))); };

/** An email company. The person connects an inbox at one of them, or several. */
export type Mail = {
  id: string; name: string; what: string; also: RegExp; domains: string[]; /** Where mail is read. */ imap: string;
  /** Where the same app password can send, for the reports a person emails to themselves. */ smtp?: [host: string, port: number];
  steps: [text: string, link?: string][];
  /** Why it can't be connected, and what works instead. */ cannot?: string; /** Not shown until somebody asks for it. */ rare?: boolean;
};
export const MAILS: Mail[] = [
  { id: "gmail", name: "Gmail", what: later`An inbox at Google, also with your company’s own address`, also: /^(g ?mail|google ?(mail|workspace))$/, domains: ["gmail.com", "googlemail.com"], imap: "imap.gmail.com", smtp: ["smtp.gmail.com", 465],
    steps: [[later`Turn on 2-Step Verification in your Google account, if it’s off.`, "https://myaccount.google.com/security"], [later`Create an app password, and give it any name.`, "https://myaccount.google.com/apppasswords"], [later`Copy the 16 letters and paste them here. Your usual password doesn’t work, and you can delete this one at Google at any time.`]] },
  { id: "outlook", name: later`Outlook or Hotmail`, what: later`Can’t be connected directly yet`, also: /^(outlook|hotmail|live|msn|microsoft|office) ?(mail|365)?$/, domains: ["outlook.com", "hotmail.com", "live.com", "msn.com", "outlook.com.br", "hotmail.com.br"], imap: "outlook.office365.com", steps: [],
    cannot: later`Microsoft only lets apps in through its own sign-in page, and this app can’t use that yet. A password or an app password doesn’t work anymore. What works today: in Outlook, open Settings, Mail, Forwarding, and forward your mail to a Gmail inbox. Then connect that Gmail inbox here.` },
  { id: "icloud", name: "iCloud Mail", what: later`An inbox at Apple`, also: /^(i ?cloud|apple)( mail)?$/, domains: ["icloud.com", "me.com", "mac.com"], imap: "imap.mail.me.com", smtp: ["smtp.mail.me.com", 587],
    steps: [[later`In your Apple account, open Sign-In and Security, then App-Specific Passwords, and create one.`, "https://account.apple.com"], [later`Copy it and paste it here.`]] },
  { id: "yahoo", name: "Yahoo Mail", what: later`An inbox at Yahoo`, also: /^yahoo( mail)?$/, domains: ["yahoo.com", "yahoo.com.br", "ymail.com"], imap: "imap.mail.yahoo.com", smtp: ["smtp.mail.yahoo.com", 465],
    steps: [[later`In your Yahoo account, open Security and create an app password.`, "https://login.yahoo.com/account/security"], [later`Copy it and paste it here.`]] },
  { id: "fastmail", name: "Fastmail", what: later`An inbox at Fastmail`, also: /^fast ?mail$/, domains: ["fastmail.com"], imap: "imap.fastmail.com", smtp: ["smtp.fastmail.com", 465], rare: true,
    steps: [[later`In Fastmail, open Settings, then Privacy & Security, and create an app password for mail.`], [later`Copy it and paste it here.`]] },
  { id: "zoho", name: "Zoho Mail", what: later`An inbox at Zoho`, also: /^zoho( mail)?$/, domains: ["zoho.com"], imap: "imap.zoho.com", smtp: ["smtp.zoho.com", 465], rare: true,
    steps: [[later`In Zoho Mail, allow IMAP in the settings of your account. In your Zoho account, open Security and create an app password.`, "https://accounts.zoho.com/home#security/app_password"], [later`Copy it and paste it here.`]] },
];
/** The email company somebody means by name, by the end of an address, or by its mail server. */
export const mailNamed = (name: string) => MAILS.find((m) => m.also.test(plainName(name)));
export const mailOf = (address = "") => MAILS.find((m) => m.domains.includes(address.split("@")[1]?.trim().toLowerCase() ?? ""));
export const mailAt = (host: string) => MAILS.find((m) => m.imap === host.trim().toLowerCase());
/** If the app can send the person their own reports from this inbox. */
export const canSend = (x: Pick<Connection, "kind" | "mail">) => x.kind === "email" && !!MAILS.find((m) => m.id === x.mail)?.smtp;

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
/** The name of a connection, also of one that isn't there yet. Two inboxes at the same company are told apart by their address. */
export const toolName = (c: { connections?: { id: string; name: string; account?: string }[] }, id: string) => {
  const x = c.connections?.find((x) => x.id === id);
  if (x) return x.account && c.connections!.some((y) => y !== x && y.name === x.name) ? `${x.name} (${x.account})` : tr(x.name);
  return tr(serviceOf(id)?.name ?? nameFrom(id));
};

type Has = Pick<Company, "database"> & { connections: { id: string }[] };
/** Everything a job reads besides the web. The database is one of them. */
export const toolsOf = (j: Pick<Job, "data" | "uses">) => [...(j.data ? ["database"] : []), ...(j.uses ?? [])];
/** Reads something private, so it never opens the web and never gives work to others. */
export const isPrivate = (j: Pick<Job, "data" | "uses">) => toolsOf(j).length > 0;
/** What a job still waits for. It can start when this is empty. */
export const missing = (c: Has, j: Pick<Job, "data" | "uses">) => toolsOf(j).filter((id) => (id === "database" ? !c.database : !c.connections.some((x) => x.id === id)));
/** What a job can be told to read. Public tools are there for everyone with the internet, so nobody has to choose them. */
export const connected = (c: Has) => [...(c.database ? ["database"] : []), ...c.connections.filter((x) => !["open", "blog"].includes((x as Connection).kind)).map((x) => x.id)];
export const openTools = (c: { connections: Connection[] }) => c.connections.filter((x) => x.kind === "open" && x.tools.some((t) => t.on));
