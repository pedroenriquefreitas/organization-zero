// The web server. It only answers this computer's own page.
import { later, tr, translated } from "../shared/language.ts";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { articleOf } from "../shared/report.ts";
import type { Publisher } from "./blog.ts";
import { AIS, headline, readCompany, slug, workOf, type Ai, type Draft, type Me } from "../shared/model.ts";
import type { Sender } from "./mailer.ts";
import type { Brain } from "./agent.ts";
import { allowSecret, chatgptBy, finishSignIn, keepSignInAt, signInState, signOut, startSignIn } from "./chatgpt.ts";
import { canSend, mailAt, serviceOf, type Connection, type Guide } from "../shared/connections.ts";
import { fromForm, lookAround, type Secret, type ToolSource } from "./connections.ts";
import { Addresses, cleanDatabase, type DataSource } from "./database.ts";
import { Office, ready, Refused } from "./office.ts";
import { createCompany } from "./onboarding.ts";
import { Folder } from "./folder.ts";
import { chooseLanguage, rememberedLanguage } from "./language.ts";
import { findGuide } from "./guide.ts";
import { photosFor, see, typeOf } from "./studio.ts";
import { pageOf } from "../shared/visual.ts";
import { promptForOwnAi, readAnswer, suggestTeam, teamSoFar, type Now } from "./team.ts";

const types: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2",
};
export type Options = {
  companies: string; examples: string; screen: string; envFile: string; brain: Brain;
  /** Practice mode uses made-up work, so it needs no key. */
  practice: boolean;
  /** Where the addresses of databases are kept. */
  addresses: string; data: DataSource;
  /** Where the keys of connected tools are kept. */
  secrets: string; /** Where the language of the screens is kept. Without it, the app speaks English. */ language?: string; /** Where the sign-in to ChatGPT is kept. */ signIn: string; tools: Record<Connection["kind"], ToolSource>;
  /** Sends a report to the person, from an inbox they connected. */
  mail: Sender; /** Puts a finished text on the blog, only when the person presses the button. */ publish: Publisher;
};

const str = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
async function body(req: IncomingMessage) {
  let text = "";
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 2_000_000) throw new Refused(tr`This is too long.`);
  }
  try { return JSON.parse(text || "{}"); } catch { throw new Refused(tr`The app couldn't read this.`); }
}

/** The key each AI needs. Keys look alike, so a mistake is caught before it lands at the wrong company. */
const KEYS = {
  claude: { name: "ANTHROPIC_API_KEY", ok: /^sk-ant-[\w-]{10,}$/, no: later`This doesn't look like an Anthropic key. It starts with sk-ant-.` },
  chatgpt: { name: "OPENAI_API_KEY", ok: /^sk-(?!ant-|or-|[0-9a-f]{32}$)[\w-]{20,}$/, no: later`This doesn't look like an OpenAI key. It usually starts with sk-proj-.` },
  deepseek: { name: "DEEPSEEK_API_KEY", ok: /^sk-(?!ant-|or-|proj-|svcacct-|admin-)[\w-]{10,}$/, no: later`This doesn't look like a DeepSeek key. It starts with sk-.` },
  photos: { name: "OPENROUTER_API_KEY", ok: /^sk-or-[\w-]{20,}$/, no: later`This doesn't look like an OpenRouter key. It starts with sk-or-.` },
};

/** Puts each example next to the person's companies, once. A folder that is already there is never touched, and a deleted example doesn't come back. */
function addExamples(companies: string, examples: string) {
  mkdirSync(companies, { recursive: true });
  const list = join(companies, ".examples.json");
  let known: string[] = [];
  try { const x = JSON.parse(readFileSync(list, "utf8")); if (Array.isArray(x)) known = x; } catch { /* The first start, or a list that can't be read. */ }
  const fresh = existsSync(examples) ? readdirSync(examples).filter((id) => !known.includes(id) && existsSync(join(examples, id, "company.json"))) : [];
  if (!fresh.length) return;
  for (const id of fresh) if (!existsSync(join(companies, id))) {
    const to = new Folder(join(companies, id));
    for (const [path, text] of Object.entries(translated(new Folder(join(examples, id)).read()))) to.write(path, text);
  }
  writeFileSync(list, JSON.stringify([...known, ...fresh]));
}

export function createApp(o: Options) {
  // The examples come in the person's language, so on the very first start they wait for it.
  let chosen = o.language && rememberedLanguage(o.language);
  if (chosen || !o.language) addExamples(o.companies, o.examples);
  else mkdirSync(o.companies, { recursive: true });
  keepSignInAt(o.signIn);
  const addresses = new Addresses(o.addresses);
  const secrets = new Addresses<Record<string, Secret>>(o.secrets);
  const offices = new Map<string, Office>();
  const ids = () => readdirSync(o.companies).filter((d) => slug(d) === d && existsSync(join(o.companies, d, "company.json")));
  /** Until version 0.16 every inbox was just called "Email". */
  const named = (id: string) => {
    const { folder } = offices.get(id)!;
    const all = readCompany(folder.read()).connections;
    const known = (x: Connection) => { const s = secrets.get(id)?.[x.id]; return x.kind === "email" && !x.account && s && "host" in s ? s : undefined; };
    if (all.some(known)) folder.write("connections.json", all.map((x) => { const s = known(x), at = s && mailAt(s.host); return s ? { ...x, account: s.user, name: at?.name ?? tr`Email at ${s.user.split("@")[1]}`, ...(at ? { mail: at.id } : {}) } : x; }));
  };
  const publishing = new Set<string>();
  /** Only a finished text, only on the blog the person connected, and only once. */
  const toBlog = async (id: string, runId: unknown, { title, about, live }: { title: string; about: string; live: boolean }) => {
    const c = office(id).company(), run = c.runs.find((r) => r.id === runId), work = run && articleOf(workOf(run).text);
    if (!run || run.status !== "done" || !work?.text) throw new Refused(tr`Only finished work that you said yes to can go on the blog.`);
    if (run.published || publishing.has(run.id)) throw new Refused(tr`This is already on your blog.`);
    const blog = c.connections.find((x) => x.kind === "blog"), secret = blog && secrets.get(id)?.[blog.id];
    if (!secret) throw new Refused(tr`Connect your blog first, under Connections.`);
    if (!title) throw new Refused(tr`Give it a title.`);
    publishing.add(run.id);
    try {
      const { folder } = office(id), pictures: { id: string; title: string; png: Buffer }[] = [];
      for (const v of c.runs.flatMap((r) => r.visuals ?? []).filter((v) => work.text.includes(`(visual:${v.id})`)).slice(0, 8)) {
        const png = await see(pageOf(v, photosFor(folder, v)), v.width, v.height);
        if (png) pictures.push({ id: v.id, title: v.title, png });
      }
      const { url } = await o.publish(secret, { title, about, text: work.text, live, pictures });
      office(id).published(run.id, { url, live });
      return { url };
    } finally { publishing.delete(run.id); }
  };
  const office = (id: string) => {
    if (!ids().includes(id)) throw new Refused(tr`This company doesn't exist.`);
    if (!offices.has(id)) offices.set(id, new Office(join(o.companies, id), o.brain, (d) => {
      const address = addresses.get(id);
      if (!address) throw new Refused(tr`The address of the database is missing. Connect it again in Settings.`);
      return o.data.open(address, d);
    }, (x) => {
      const secret = secrets.get(id)?.[x.id];
      if (!secret) throw new Refused(tr`The key is missing. Connect ${x.name} again under Connections.`);
      return o.tools[x.kind].open(secret, x);
    }, (run) => { const { title, about } = articleOf(workOf(run).text); return toBlog(id, run.id, { title: title || run.title, about, live: false }); }));
    named(id);
    return offices.get(id)!;
  };

  // Routines and waiting work also move when nobody is looking at the screen.
  const tick = () => {
    for (const id of ids()) {
      try { office(id).tick(); } catch (e) { console.error(`${id}: ${e instanceof Error ? e.message : e}`); }
    }
  };
  const timer = setInterval(tick, 15000);

  const server = createServer(async (req, res) => {
    const send = (status: number, data: unknown) => {
      res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
      res.end(JSON.stringify(data ?? {}));
    };
    try {
      // Other websites could otherwise read your company or spend your money.
      const host = req.headers.host ?? "";
      if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) return send(403, { error: tr`Open the app at localhost.` });
      const url = new URL(req.url ?? "/", `http://${host}`);
      const [, api, area, id, action] = url.pathname.split("/");

      if (req.method === "POST") {
        if (req.headers.origin !== `http://${host}`) return send(403, { error: tr`This request came from another website.` });
        const data = await body(req);
        const live = () => {
          const stop = new AbortController();
          res.on("close", () => stop.abort());
          res.writeHead(200, { "content-type": "application/x-ndjson", "cache-control": "no-store" });
          return { stop, line: (x: object) => { if (!res.writableEnded) res.write(`${JSON.stringify(x)}\n`); } };
        };
        if (area === "language") {
          if (o.language) {
            chosen = chooseLanguage(o.language, (Array.isArray(data.prefers) ? data.prefers : []).map(String));
            addExamples(o.companies, o.examples);
          }
          return send(200, { language: chosen ?? "en" });
        }
        if (area === "key") {
          const key = String(data.key ?? "").trim();
          const { name, ok, no } = KEYS[Object.hasOwn(KEYS, data.ai) ? data.ai as keyof typeof KEYS : "claude"];
          if (!ok.test(key)) throw new Refused(no);
          const other = existsSync(o.envFile) ? readFileSync(o.envFile, "utf8").split("\n").filter((l) => l.trim() && !l.startsWith(`${name}=`)) : [];
          writeFileSync(o.envFile, [...other, `${name}=${key}`, ""].join("\n"), { mode: 0o600 });
          process.env[name] = key;
          return send(200, {});
        }
        if (area === "chatgpt") {
          if (data.type === "start") return send(200, { url: startSignIn(host.split(":")[1] ?? "80", `http://${host}/${/^#[\w/-]*$/.test(data.back) ? data.back : ""}`) });
          if (data.type === "secret") allowSecret(data.on === true);
          else if (data.type === "out") return send(200, { told: await signOut() });
          else throw new Refused(tr`The app doesn't know this action.`);
          return send(200, {});
        }
        const now: Now = { structure: "direct", employees: [], jobs: [], rules: [], ...data.team };
        const wish = { name: str(data.name, 80), about: str(data.about, 5000), language: str(data.language, 60) || "English", wants: str(data.wants, 20000), ...(data.ai in AIS ? { ai: data.ai as Ai } : {}) };
        // The same proposal can come from the person's own AI, for free: a text to copy, and an answer to paste.
        if (area === "prompt") return send(200, { prompt: promptForOwnAi(now, wish) });
        if (area === "paste") return send(200, { team: readAnswer(str(data.text, 200_000), now) });
        if (area === "suggest") {
          if (wish.wants.length < 10) throw new Refused(tr`Say a little more about what you want.`);
          // The answer is sent line by line, so the screen can show the team while it's being put together.
          const { stop, line } = live();
          let last = "";
          try {
            line({ team: await suggestTeam(o.brain, now, wish, { signal: stop.signal, onPartial: (json) => {
              const soFar = teamSoFar(json);
              const now = JSON.stringify(soFar);
              if (now !== last) { last = now; line({ soFar }); }
            } }) });
          } catch (e) { line({ error: e instanceof Error ? e.message : tr`Something went wrong.` }); }
          return void res.end();
        }
        if (area === "companies" && !id) return send(201, { id: createCompany(o.companies, data as Draft) });
        if (area === "companies" && action === "delete") {
          // The files go first, so nothing can read a key while they are still there.
          try { office(id).destroy(data.name); } catch (e) { if (!(e instanceof Refused)) offices.delete(id); throw e; }
          offices.delete(id);
          addresses.set(id);
          secrets.set(id);
          return send(200, {});
        }
        if (area === "companies" && action === "do") return send(200, { result: office(id).do(data) });
        if (area === "companies" && action === "database") {
          const { folder } = office(id);
          if (data.type === "disconnect") {
            folder.remove("database.json");
            addresses.set(id);
          } else if (data.type === "save") folder.write("database.json", cleanDatabase(data.database));
          else {
            const typed = String(data.address ?? "").trim();
            const address = typed || addresses.get(id);
            if (!address) throw new Refused(tr`Paste the address of your database first.`);
            const found = await o.data.look(address, data.db ? String(data.db) : undefined);
            if (!("map" in found)) return send(200, found);
            const old = office(id).company().database;
            if (typed) addresses.set(id, typed); // Kept only after the app knows that it can't change anything.
            // Choices made before stay as they are. New fields start closed there, so nothing opens by surprise.
            if (old?.name === found.map.name) for (const c of found.map.collections) {
              const was = old.collections.find((x) => x.name === c.name);
              c.open = !!was?.open;
              if (was) for (const f of c.fields) f.open = !!was.fields.find((x) => x.path === f.path)?.open;
            }
            return send(200, found);
          }
          return send(200, {});
        }
        if (area === "companies" && action === "me") {
          const c = office(id).company();
          if (data.type === "save") {
            const email = str(data.email, 200);
            if (!/^[^\s@<>,;:"]+@[^\s@<>,;:"]+\.[^\s@<>,;:"]+$/.test(email)) throw new Refused(tr`Write your email address, such as ana@example.com.`);
            if (data.from !== "app" && !c.connections.some((x) => x.id === data.from && canSend(x))) throw new Refused(tr`Choose how the reports should reach you.`);
            office(id).folder.write("you.json", { email, from: data.from } satisfies Me);
            return send(200, {});
          }
          // Only to the address in Settings. Nothing in the request can name another one.
          const run = c.runs.find((r) => r.id === data.run), work = run && workOf(run);
          if (!run || !work?.text) throw new Refused(tr`There is no report to send yet.`);
          const from = c.connections.find((x) => x.id === c.me?.from && canSend(x)), secret = from && secrets.get(id)?.[from.id];
          if (!c.me || !from || !secret) throw new Refused(tr`The inbox that sends your reports isn't connected anymore. Choose another way in Settings.`);
          await o.mail(secret, from.mail, { to: c.me.email, subject: `${headline(run)} (${c.name})`, ...work, foot: tr`Made by ${c.employees.find((e) => e.id === run.employee)?.name ?? tr`an employee`}, an AI employee at ${c.name}. You asked the app to send you this.` });
          return send(200, { to: c.me.email });
        }
        if (area === "companies" && action === "publish") {
          return send(200, await toBlog(id, data.run, { title: str(data.title, 200), about: str(data.about, 400), live: data.live === true }));
        }
        if (area === "companies" && action === "connection") {
          const { folder } = office(id);
          if (data.type === "guide") {
            const c = office(id).company();
            const { stop, line } = live();
            try {
              const guide = await findGuide(o.brain, str(data.name, 60), { ai: ready(c.ai), language: c.language, signal: stop.signal, onActivity: (kind, text) => line({ kind, text }) });
              // Kept, so opening it again costs nothing.
              folder.write("guides.json", [guide, ...office(id).company().guides.filter((g: Guide) => g.id !== guide.id)].slice(0, 30));
              line({ guide });
            } catch (e) { line({ error: e instanceof Error ? e.message : tr`Something went wrong.` }); }
            return void res.end();
          }
          const all = office(id).company().connections;
          const save = (list: Connection[]) => folder.write("connections.json", list);
          const old = all.find((x) => x.id === data.id);
          if (data.type === "connect" || data.type === "refresh") {
            const known = old && secrets.get(id)?.[old.id];
            if (data.type === "refresh" && !known) throw new Refused(tr`The key is missing. Connect it again.`);
            const { connection, secret: typed } = data.type === "refresh" ? { connection: old!, secret: known! } : fromForm(data, all);
            const { secret, tools } = await lookAround(o.tools[connection.kind], typed, connection, office(id).company().guides.find((g) => g.id === connection.id)?.problems);
            // Nothing is kept until it worked. What the person switched on or off stays that way, and new things start switched off.
            const list = office(id).company().connections;
            const was = list.find((x) => x.id === connection.id);
            const now: Connection = { ...connection, tools: was ? tools.map((t) => ({ ...t, on: was.tools.find((x) => x.name === t.name)?.on ?? connection.kind === "open" })) : tools };
            secrets.set(id, { ...secrets.get(id), [now.id]: secret });
            save([...list.filter((x) => x.id !== now.id), now]);
            office(id).tick();
            // Said only when the tool was somewhere else than the person thought.
            const place = secret !== typed && "url" in secret && "url" in typed && secret.url !== typed.url ? serviceOf(now.id)?.places?.find(([, url]) => url === secret.url)?.[0] : undefined;
            return send(200, { id: now.id, ...(place ? { place } : {}) });
          }
          if (!old) throw new Refused(tr`This isn't connected anymore.`);
          if (data.type === "disconnect") {
            const { [old.id]: _, ...rest } = secrets.get(id) ?? {};
            secrets.set(id, Object.keys(rest).length ? rest : undefined);
            save(all.filter((x) => x !== old));
          } else if (data.type === "tools") {
            const on: unknown[] = Array.isArray(data.on) ? data.on : [];
            const tools = old.tools.map((t) => ({ ...t, on: on.includes(t.name) }));
            if (!tools.some((t) => t.on)) throw new Refused(tr`Leave at least one switched on, or disconnect it.`);
            save(all.map((x) => (x === old ? { ...x, tools } : x)));
          } else throw new Refused(tr`The app doesn't know this action.`);
          return send(200, {});
        }
        return send(404, { error: "Not found." });
      }
      // OpenAI sends the person back here after they signed in.
      if (url.pathname === "/auth/callback") {
        let back: string;
        try { back = await finishSignIn(url.searchParams); } catch (e) {
          const said = e instanceof Error ? e.message : tr`Something went wrong.`;
          res.writeHead(200, { "content-type": "text/html; charset=utf-8", "referrer-policy": "no-referrer" });
          return void res.end(`<!doctype html><title>Organization Zero</title><p style="font:18px system-ui;max-width:34em;margin:15vh auto;padding:0 20px">${said.replace(/[<&]/g, "")}<br><br><a href="/">${tr`Back to the app`}</a></p>`);
        }
        res.writeHead(302, { location: back, "referrer-policy": "no-referrer" });
        return void res.end();
      }
      if (api === "api") {
        if (area === "language") return send(200, { language: o.language ? chosen : "en" });
        if (area === "companies" && !id) {
          const companies = ids().map((id) => {
            try {
              const c = readCompany(office(id).folder.read());
              return { id, name: c.name, team: c.employees.map(({ color, shape }) => ({ color, shape })) };
            } catch { return { id, name: id, team: [] }; }
          });
          const has = (name: string) => o.practice || !!process.env[name];
          return send(200, { companies, claude: has("ANTHROPIC_API_KEY"), chatgpt: o.practice || !!chatgptBy(), deepseek: has("DEEPSEEK_API_KEY"), openaiKey: has("OPENAI_API_KEY"), photos: has("OPENROUTER_API_KEY"), ...signInState(), practice: o.practice });
        }
        if (area === "companies" && action === undefined) {
          const { folder } = office(id);
          const version = folder.version();
          if (url.searchParams.get("v") === version) return send(200, { same: true });
          return send(200, { version, files: folder.read() });
        }
        if (area === "photos") {
          const photo = ids().includes(id) ? office(id).folder.photo(action ?? "") : undefined;
          if (!photo) return send(404, { error: "Not found." });
          res.writeHead(200, { "content-type": typeOf(photo) || "application/octet-stream", "x-content-type-options": "nosniff", "cache-control": "private, max-age=31536000, immutable" });
          return void res.end(photo);
        }
        return send(404, { error: "Not found." });
      }
      const file = normalize(join(o.screen, url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname)));
      const content = file.startsWith(o.screen + sep) ? await readFile(file).catch(() => null) : null;
      if (!content) return send(404, { error: "Not found." });
      res.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream" });
      res.end(content);
    } catch (e) {
      if (!(e instanceof Refused)) console.error(e);
      // A refusal is a normal answer with one plain sentence. The browser would show any other code to the person as a failure.
      send(e instanceof Refused ? 200 : 500, { error: e instanceof Error ? e.message : tr`Something went wrong.`, ...(e instanceof Refused && e.trouble ? { trouble: e.trouble } : {}), ...(e instanceof Refused && e.stops ? { stops: e.stops } : {}) });
    }
  });
  server.on("close", () => clearInterval(timer));
  return server;
}
