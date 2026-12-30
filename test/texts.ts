// Finds every text the app shows, so each language can be checked against the code.
//   npx tsx test/texts.ts es    puts what is missing into shared/languages/es.json, in English, and takes out what isn't used anymore
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseSync } from "vite";
import { Folder } from "../server/folder.ts";
import { readCompany } from "../shared/model.ts";

/** Every tr`...` and later`...` in the code, and the texts of the example companies. */
export function texts(): string[] {
  const found = new Set<string>();
  const look = (n: any) => {
    if (!n || typeof n !== "object") return;
    if (n.type === "TaggedTemplateExpression" && ["tr", "later"].includes(n.tag.name)) found.add(n.quasi.quasis.map((q: any) => q.value.cooked).reduce((all: string, part: string, i: number) => `${all}{${i - 1}}${part}`));
    for (const x of Object.values(n)) look(x);
  };
  for (const folder of ["shared", "server", "web/src"]) for (const f of readdirSync(folder).filter((f) => /\.tsx?$/.test(f))) look(parseSync(f, readFileSync(join(folder, f), "utf8")).program);
  for (const id of readdirSync("examples")) {
    const c = readCompany(new Folder(join("examples", id)).read());
    for (const x of [c.about.trim(), c.name, ...c.employees.flatMap((e) => [e.role, e.instructions]), ...c.jobs.flatMap((j) => [j.title, j.instructions, j.ask ?? ""]), ...c.rules.map((r) => r.text)]) if (x) found.add(x);
  }
  return [...found];
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const file = `shared/languages/${process.argv[2]}.json`, old = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {}, all = texts();
  writeFileSync(file, `${JSON.stringify(Object.fromEntries(all.map((x) => [x, old[x] ?? x])), null, 1)}\n`);
  console.log(`${all.filter((x) => !(x in old)).length} new texts are still in English in ${file}`);
}
