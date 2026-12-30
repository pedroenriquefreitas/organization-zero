// Lets employees read a MongoDB database, and only read it. Every limit is kept here, by the app, whatever the employee asks for.
import { tr } from "../shared/language.ts";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { BSON, MongoClient } from "mongodb";
import type { Collection, DataField, Database } from "../shared/model.ts";
import { Refused } from "./office.ts";

/** Runs one question and gives the answer back as text. */
export type Desk = { ask: (collection: string, pipeline: unknown) => Promise<string>; close: () => Promise<void> };
export type DataSource = {
  /** Checks that an address can only read, and lists what is inside. With several databases and no name, it gives their names. */
  look: (address: string, db?: string) => Promise<{ map: Database } | { choose: string[] }>;
  open: (address: string, database: Database) => Promise<Desk>;
};

const TIME = 10_000; // A question that takes longer is stopped, so it can't slow down the real product.
const ROWS = 60;
const LETTERS = 5000;

/** Steps that only read, and only from the collection that was asked for. Anything else is refused. */
const STEPS = new Set(["$match", "$project", "$addFields", "$set", "$unset", "$group", "$sort", "$limit", "$skip", "$count", "$unwind", "$bucket", "$bucketAuto", "$sortByCount", "$facet", "$replaceRoot", "$replaceWith", "$setWindowFields"]);
/** These could run code, write, or reach another collection from inside a step. */
const NEVER = new Set(["$where", "$function", "$accumulator", "$code", "$scope", "$out", "$merge", "$lookup", "$graphLookup", "$unionWith"]);

function check(pipeline: unknown): asserts pipeline is Record<string, unknown>[] {
  if (!Array.isArray(pipeline)) throw new Refused("The question must be a list of steps.");
  if (JSON.stringify(pipeline).length > 8000 || pipeline.length > 20) throw new Refused("This question is too long. Make it simpler.");
  for (const step of pipeline) {
    const names = step && typeof step === "object" ? Object.keys(step) : [];
    if (names.length !== 1 || !STEPS.has(names[0])) throw new Refused(`This step isn't allowed: ${names.join(", ") || "empty"}. You can use ${[...STEPS].join(", ")}.`);
    if (names[0] === "$facet") for (const part of Object.values(step.$facet ?? {})) check(part);
  }
  const walk = (x: unknown) => {
    if (!x || typeof x !== "object") return;
    for (const [key, value] of Object.entries(x)) {
      if (NEVER.has(key)) throw new Refused(`${key} isn't allowed.`);
      walk(value);
    }
  };
  walk(pipeline);
}

/** What MongoDB is really asked: first only the fields the person opened, then the employee's question, then a limit. */
export function safePipeline(database: Database, collection: string, pipeline: unknown) {
  const c = database.collections.find((x) => x.name === collection && x.open);
  if (!c) throw new Refused(`You can't read "${collection}". You can read: ${database.collections.filter((x) => x.open).map((x) => x.name).join(", ")}.`);
  check(pipeline);
  const open = c.fields.filter((f) => f.open).map((f) => f.path);
  if (!open.length) throw new Refused(`No field of "${collection}" is open.`);
  const only: Record<string, 0 | 1> = Object.fromEntries(open.map((path) => [path, 1]));
  if (!open.some((path) => path === "_id" || path.startsWith("_id."))) only._id = 0;
  return [{ $project: only }, ...BSON.EJSON.deserialize(pipeline as any) as unknown as object[], { $limit: ROWS + 1 }];
}

/** Turns an answer into short text. Long answers cost money, because the employee reads them again at each step. */
export function asText(rows: unknown[]) {
  const plain = (x: any): any => {
    if (x === null || typeof x !== "object") return typeof x === "string" && x.length > 200 ? `${x.slice(0, 200)}…` : typeof x === "bigint" ? String(x) : typeof x === "number" ? Math.round(x * 1000) / 1000 : x;
    if (x instanceof Date) return x.toISOString();
    if (Array.isArray(x)) return x.slice(0, 50).map(plain);
    if (x._bsontype) return String(x);
    return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, plain(v)]));
  };
  if (!rows.length) return "No results.";
  let text = "", n = 0;
  for (const row of rows.slice(0, ROWS)) {
    const line = JSON.stringify(plain(row));
    if (text.length + line.length > LETTERS) break;
    text += `${line}\n`;
    n++;
  }
  return n < rows.length ? `${text}[Only the first ${n} results are shown. Group or filter more to see the whole picture.]` : text;
}

// ---- What is personal

const PERSONAL = /^(e?mails?|phones?|telefone|celular|mobile|cpf|cnpj|passport|password|passwd|pass|senha|hash|salt|tokens?|secrets?|jwt|otp|pin|cookies?|ip|ips|address|endereco|street|zip|cep|birth|birthday|birthdate|dob|nascimento|gender|lat|lng|latitude|longitude|geo|coordinates|avatar|photo|picture|selfie|fcm|apns|username|nickname|firstname|lastname|fullname|surname|displayname|sobrenome|apelido|bio|google|facebook|apple|oauth|useragent|fingerprint|message|messages|comment|comments|body|notes?|iban|stripe)$/;
const PEOPLE = /^(users?|players?|accounts?|profiles?|people|persons?|members?|customers?|clients?|usuarios?|jogadores?|clientes?|contacts?|friends?|friendships?|referrals?)$/;
const PRIVATE = /^(sessions?|tokens?|verifications?|otps?|passwords?|credentials?|secrets?|accounts?|chats?|messages?|devices?|subscriptions?|payments?)$/;
const words = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const looksPersonal = (v: unknown) => typeof v === "string" && (/\S+@\S+\.\S+/.test(v) || /^\+?[\d\s().-]{10,}$/.test(v) && !/^\d{4}-\d{2}-\d{2}/.test(v) || /^[\w./+=-]{48,}$/.test(v));
export function isPersonal(collection: string, path: string) {
  const w = words(path);
  const people = words(collection).some((x) => PEOPLE.test(x));
  const last = words(path.split(".").at(-1)!);
  return w.some((x) => PERSONAL.test(x)) || PERSONAL.test(last.join("")) || last.at(-1) === "name" && (people || w.some((x) => PEOPLE.test(x)));
}

/** Learns the fields from a few recent documents. The documents stay in this function. */
export function fieldsOf(collection: string, docs: any[]): DataField[] {
  const found = new Map<string, { types: Set<string>; personal: boolean; sure: boolean }>();
  const visit = (v: any, path: string, depth: number) => {
    if (v === null || v === undefined) return;
    if (Array.isArray(v)) return v.length ? v.slice(0, 5).forEach((x) => visit(x, path, depth)) : undefined;
    const object = typeof v === "object" && !(v instanceof Date) && !v._bsontype;
    const keys = object ? Object.keys(v) : [];
    // Some objects are really lists, with an id as each key. They stay closed, because their content can't be known.
    const known = object && depth < 3 && keys.length <= 40 && keys.every((k) => /^[A-Za-z_][\w-]*$/.test(k) && !/^[0-9a-f]{24}$/.test(k));
    if (known) return keys.forEach((k) => visit(v[k], path ? `${path}.${k}` : k, depth + 1));
    if (!path) return;
    const f = found.get(path) ?? { types: new Set<string>(), personal: isPersonal(collection, path), sure: true };
    f.types.add(object ? "object" : v instanceof Date ? "date" : v._bsontype === "ObjectId" ? "id" : v._bsontype ? "number" : typeof v);
    if (object) f.sure = false;
    if (looksPersonal(v)) f.personal = true;
    found.set(path, f);
  };
  docs.forEach((d) => visit(d, "", 0));
  const paths = [...found.keys()];
  return paths.filter((p) => !paths.some((q) => q.startsWith(`${p}.`))).slice(0, 60).map((path) => {
    const { types, personal, sure } = found.get(path)!;
    return { path, type: [...types].join(" or "), open: !personal && sure, ...(personal ? { personal } : {}) };
  });
}

// ---- MongoDB itself

const CHANGES = /^(insert|update|remove|drop|create|rename|collMod|convert|compact|grant|revoke|change(Password|Own|Custom)|any|internal|shutdown|bypass|enable|disable|apply|repl|move|split|merge|set|write|forceUUID|useUUID|impersonate|restore|killop|killAny)/i;

/** MongoDB's own words can contain the address, so only these sentences are shown. */
function explain(e: any): Refused {
  if (e instanceof Refused) return e;
  const text = `${e?.message} ${e?.code} ${e?.codeName}`;
  if (/bad auth|Authentication failed|\b18\b|\b8000\b/i.test(text)) return new Refused(tr`The database didn't accept the user name or password in this address.`);
  if (/ENOTFOUND|ENODATA|querySrv|getaddrinfo/i.test(text)) return new Refused(tr`This address doesn't lead to a database. Copy it again from MongoDB.`);
  if (/ServerSelection|ECONNREFUSED|timed out|ETIMEDOUT|SSL|TLS|closed/i.test(`${e?.name} ${text}`) && !/MaxTime/i.test(text)) return new Refused(tr`The database didn't answer. If it's on MongoDB Atlas, check that this computer is allowed in Network Access.`);
  return new Refused(tr`The database refused this. Check the address and try again.`);
}

async function connect(address: string) {
  if (!/^mongodb(\+srv)?:\/\/\S+$/.test(address)) throw new Refused(tr`This doesn't look like a MongoDB address. It starts with mongodb:// or mongodb+srv://.`);
  if (/<[^>]*>/.test(address)) throw new Refused(tr`Replace the part between < and > in the address with the real password.`);
  let client: MongoClient | undefined;
  try {
    client = new MongoClient(address, { serverSelectionTimeoutMS: 10_000, connectTimeoutMS: 10_000, maxPoolSize: 1, appName: "organization-zero", readPreference: "secondaryPreferred", retryWrites: false });
    await client.connect();
    // The app never writes. This makes sure that nobody could, even with a mistake in the app.
    const { authInfo } = await client.db("admin").command({ connectionStatus: 1, showPrivileges: true });
    if (!authInfo?.authenticatedUsers?.length) throw new Refused(tr`This database is open to everyone, without a user. Create a user that can only read, and use its address.`);
    const actions: string[] = (authInfo.authenticatedUserPrivileges ?? []).flatMap((p: any) => p.actions ?? []);
    if (!actions.length) throw new Refused(tr`The app couldn't confirm that this user can only read, so it didn't connect.`);
    if (actions.some((a) => CHANGES.test(a))) throw new Refused(tr`This user can also change your data, so the app won't use it. Create one that can only read, and paste its address.`);
    return client;
  } catch (e) {
    await client?.close().catch(() => {});
    throw explain(e);
  }
}

export const mongo: DataSource = {
  async look(address, wanted) {
    const client = await connect(address);
    try {
      const inAddress = address.match(/^mongodb(?:\+srv)?:\/\/[^/]+\/([^?/]+)/)?.[1];
      let db = wanted ?? (inAddress && inAddress !== "admin" ? decodeURIComponent(inAddress) : undefined);
      if (!db) {
        const { databases } = await client.db("admin").admin().listDatabases({ nameOnly: true, authorizedDatabases: true });
        const names = databases.map((d) => d.name).filter((n) => !["admin", "local", "config"].includes(n));
        if (!names.length) throw new Refused(tr`This user can't see any database.`);
        if (names.length > 1) return { choose: names };
        db = names[0];
      }
      const list = (await client.db(db).listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name).filter((n) => !n.startsWith("system.")).sort().slice(0, 100);
      if (!list.length) throw new Refused(tr`There is nothing to read in "${db}". Check the name of the database in the address.`);
      const collections: Collection[] = [];
      for (const name of list) {
        const from = client.db(db).collection(name);
        try {
          const docs = await from.find({}, { sort: { _id: -1 }, limit: 30, maxTimeMS: TIME }).toArray();
          const fields = fieldsOf(name, docs);
          if (fields.length) collections.push({ name, count: await from.estimatedDocumentCount({ maxTimeMS: TIME }).catch(() => 0), open: !words(name).some((w) => PRIVATE.test(w)), fields });
        } catch { /* A collection this user can't read isn't offered. */ }
      }
      if (!collections.length) throw new Refused(tr`This user can't read anything in this database, or it is empty.`);
      return { map: { name: db, collections } };
    } catch (e) { throw explain(e); } finally { await client.close().catch(() => {}); }
  },
  async open(address, database) {
    const client = await connect(address);
    return {
      async ask(collection, pipeline) {
        const steps = safePipeline(database, collection, pipeline);
        try {
          return asText(await client.db(database.name).collection(collection).aggregate(steps as any, { maxTimeMS: TIME, allowDiskUse: false }).toArray());
        } catch (e: any) {
          if (/MaxTimeMS/i.test(`${e?.codeName} ${e?.message}`)) throw new Refused(tr`This took too long and was stopped, to protect the database. Look at a shorter period or fewer documents.`);
          // The employee needs to know what to fix. These messages speak about the question, never about the address.
          if (typeof e?.code === "number" && e.name === "MongoServerError") throw new Refused(`The question has a mistake: ${String(e.message).slice(0, 300)}`);
          throw explain(e);
        }
      },
      close: () => client.close(),
    };
  },
};

/** Addresses hold a password. They stay in one file on this computer, outside the companies, so they never reach the screen or an employee. */
export class Addresses<T = string> {
  constructor(private file: string) {}
  private all(): Record<string, T> { return existsSync(this.file) ? JSON.parse(readFileSync(this.file, "utf8")) : {}; }
  get(company: string): T | undefined { return this.all()[company]; }
  set(company: string, address?: T) {
    const all = this.all();
    if (address) all[company] = address; else delete all[company];
    writeFileSync(this.file, JSON.stringify(all, null, 2) + "\n", { mode: 0o600 });
  }
}

export function cleanDatabase(d: any): Database {
  const collections = (Array.isArray(d?.collections) ? d.collections : []).slice(0, 100).map((c: any): Collection => ({
    name: String(c.name), count: Number(c.count) || 0, open: !!c.open,
    fields: (Array.isArray(c.fields) ? c.fields : []).slice(0, 60).map((f: any): DataField => ({ path: String(f.path), type: String(f.type), open: !!f.open, ...(f.personal ? { personal: true } : {}) })),
  }));
  if (!d?.name || !collections.some((c: Collection) => c.open && c.fields.some((f) => f.open))) throw new Refused(tr`Open at least one collection for your employees.`);
  return { name: String(d.name), collections };
}
