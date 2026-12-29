// Turns a recorded day into a web page anyone can open: npm run demo my-company
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { isPrivate } from "../shared/connections.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const home = process.env.ORGANIZATION_ZERO_HOME ?? root;
const practice = process.argv.includes("--practice");
const id = process.argv.slice(2).find((a) => !a.startsWith("--"));
if (!id) {
  console.error("\nWrite the name of the company's folder too, such as: npm run demo marketing-agency\n");
  process.exit(1);
}
const file = join(home, practice ? "practice" : "companies", id, "recording.jsonl");
if (!existsSync(file)) {
  console.error(`\n"${id}" has no recording yet. Start one in the app: Settings, Record a day.\n`);
  process.exit(1);
}
const changes = readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l));
// Reports about your own data are not something to publish by accident.
if (!process.argv.includes("--with-database") && changes.some((c) => c.path.startsWith("runs/") && c.text && isPrivate(JSON.parse(c.text)))) {
  console.error(`\nThis day has work that read your database or a connected tool, and the page would show its results.\nRecord another day without it, or add --with-database after reading everything.\n`);
  process.exit(1);
}
const out = resolve(home, "demo");
await build({ root: join(root, "web"), logLevel: "warn" });
rmSync(out, { recursive: true, force: true });
cpSync(join(root, "web/dist"), out, { recursive: true });
const page = readFileSync(join(out, "index.html"), "utf8");
// "<" is escaped so that text inside the recording can never end the script tag.
const data = JSON.stringify(changes).replace(/</g, "\\u003c");
writeFileSync(join(out, "index.html"), page.replace('<div id="root"></div>', () => `<div id="root"></div>\n    <script type="application/json" id="recording" data-practice="${practice ? "yes" : "no"}">${data}</script>`));
console.log(`\nThe page is in ${out}. Read it before you publish it: it shows ${id}'s description, rules and work.\n`);
