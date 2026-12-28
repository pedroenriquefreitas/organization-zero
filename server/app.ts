// The web server. It only answers this computer's own page.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { readCompany, slug, type Draft } from "../shared/model.ts";
import type { Brain } from "./agent.ts";
import { Addresses, cleanDatabase, type DataSource } from "./database.ts";
import { Office, Refused } from "./office.ts";
import { createCompany, suggestTeam, teamSoFar } from "./onboarding.ts";

const types: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2",
};
export type Options = {
  companies: string; examples: string; screen: string; envFile: string; brain: Brain;
  /** Practice mode uses made-up work, so it needs no key. */
  practice: boolean;
  /** Where the addresses of databases are kept. */
  addresses: string; data: DataSource;
};

async function body(req: IncomingMessage) {
  let text = "";
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 2_000_000) throw new Refused("This is too long.");
  }
  try { return JSON.parse(text || "{}"); } catch { throw new Refused("The app couldn't read this."); }
}

export function createApp(o: Options) {
  if (!existsSync(o.companies) || !readdirSync(o.companies).length) {
    mkdirSync(o.companies, { recursive: true });
    if (existsSync(o.examples)) cpSync(o.examples, o.companies, { recursive: true });
  }
  const addresses = new Addresses(o.addresses);
  const offices = new Map<string, Office>();
  const ids = () => readdirSync(o.companies).filter((d) => slug(d) === d && existsSync(join(o.companies, d, "company.json")));
  const office = (id: string) => {
    if (!ids().includes(id)) throw new Refused("This company doesn't exist.");
    if (!offices.has(id)) offices.set(id, new Office(join(o.companies, id), o.brain, (d) => {
      const address = addresses.get(id);
      if (!address) throw new Refused("The address of the database is missing. Connect it again in Settings.");
      return o.data.open(address, d);
    }));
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
      if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) return send(403, { error: "Open the app at localhost." });
      const url = new URL(req.url ?? "/", `http://${host}`);
      const [, api, area, id, action] = url.pathname.split("/");

      if (req.method === "POST") {
        if (req.headers.origin !== `http://${host}`) return send(403, { error: "This request came from another website." });
        const data = await body(req);
        if (area === "key") {
          const key = String(data.key ?? "").trim();
          const deepseek = data.ai === "deepseek";
          if (!deepseek && !/^sk-ant-[\w-]{10,}$/.test(key)) throw new Refused("This doesn't look like an Anthropic key. It starts with sk-ant-.");
          if (deepseek && (!/^sk-[\w-]{10,}$/.test(key) || key.startsWith("sk-ant-"))) throw new Refused("This doesn't look like a DeepSeek key. It starts with sk-.");
          const name = deepseek ? "DEEPSEEK_API_KEY" : "ANTHROPIC_API_KEY";
          const other = existsSync(o.envFile) ? readFileSync(o.envFile, "utf8").split("\n").filter((l) => l.trim() && !l.startsWith(`${name}=`)) : [];
          writeFileSync(o.envFile, [...other, `${name}=${key}`, ""].join("\n"), { mode: 0o600 });
          process.env[name] = key;
          return send(200, {});
        }
        if (area === "suggest") {
          const about = String(data.about ?? "").slice(0, 5000);
          if (about.trim().length < 10) throw new Refused("Say a little about the company first.");
          // The answer is sent line by line, so the screen can show the team while it's being put together.
          const stop = new AbortController();
          res.on("close", () => stop.abort());
          res.writeHead(200, { "content-type": "application/x-ndjson", "cache-control": "no-store" });
          const line = (x: object) => { if (!res.writableEnded) res.write(`${JSON.stringify(x)}\n`); };
          let last = "";
          try {
            line({ team: await suggestTeam(o.brain, {
              name: String(data.name ?? "").slice(0, 80), about, language: String(data.language ?? "English").slice(0, 60),
              change: String(data.change ?? "").slice(0, 1000), team: JSON.stringify(data.team ?? "").slice(0, 20000),
            }, { signal: stop.signal, onPartial: (json) => {
              const soFar = teamSoFar(json);
              const now = JSON.stringify(soFar);
              if (now !== last) { last = now; line({ soFar }); }
            } }) });
          } catch (e) { line({ error: e instanceof Error ? e.message : "Something went wrong." }); }
          return void res.end();
        }
        if (area === "companies" && !id) return send(201, { id: createCompany(o.companies, data as Draft) });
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
            if (!address) throw new Refused("Paste the address of your database first.");
            const found = await o.data.look(address, data.db ? String(data.db) : undefined);
            if (!("map" in found)) return send(200, found);
            if (typed) addresses.set(id, typed); // Kept only after the app knows that it can't change anything.
            // Choices made before stay as they are. New fields start closed there, so nothing opens by surprise.
            const old = office(id).company().database;
            if (old?.name === found.map.name) for (const c of found.map.collections) {
              const was = old.collections.find((x) => x.name === c.name);
              c.open = !!was?.open;
              if (was) for (const f of c.fields) f.open = !!was.fields.find((x) => x.path === f.path)?.open;
            }
            return send(200, found);
          }
          return send(200, {});
        }
        return send(404, { error: "Not found." });
      }
      if (api === "api") {
        if (area === "companies" && !id) {
          const companies = ids().map((id) => {
            try {
              const c = readCompany(office(id).folder.read());
              return { id, name: c.name, team: c.employees.map(({ color, shape }) => ({ color, shape })) };
            } catch { return { id, name: id, team: [] }; }
          });
          return send(200, { companies, connected: o.practice || !!process.env.ANTHROPIC_API_KEY, deepseek: o.practice || !!process.env.DEEPSEEK_API_KEY, practice: o.practice });
        }
        if (area === "companies" && action === undefined) {
          const { folder } = office(id);
          const version = folder.version();
          if (url.searchParams.get("v") === version) return send(200, { same: true });
          return send(200, { version, files: folder.read(), recording: folder.recording, recorded: folder.recorded });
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
      send(e instanceof Refused ? 409 : 500, { error: e instanceof Error ? e.message : "Something went wrong." });
    }
  });
  server.on("close", () => clearInterval(timer));
  return server;
}
