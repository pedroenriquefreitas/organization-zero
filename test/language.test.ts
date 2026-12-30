import { strict as assert } from "node:assert";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, test } from "node:test";
import { createApp } from "../server/app.ts";
import { languages, wordsOf } from "../server/language.ts";
import { closest, inEnglish, later, speak, tr, translated } from "../shared/language.ts";
import { serviceNamed, SERVICES } from "../shared/connections.ts";
import { departmentsOf } from "../shared/departments.ts";
import { planOf, readCompany } from "../shared/model.ts";
import { Folder } from "../server/folder.ts";
import { texts } from "./texts.ts";

afterEach(() => speak("en", {}));
const all = texts(), codes = languages().filter((x) => x !== "en");
const holes = (s: string) => [...new Set(s.match(/\{\d\}/g) ?? [])].sort().join();
const edges = (s: string) => [/^\s*/.exec(s)![0], /\s*$/.exec(s)![0]];

for (const code of codes) test(`${code} has every text of the app, with the same gaps to fill`, () => {
  const words = wordsOf(code);
  assert.deepEqual(all.filter((x) => !(x in words)), [], `Run "npx tsx test/texts.ts ${code}" and translate what it adds`);
  assert.deepEqual(Object.keys(words).filter((x) => !all.includes(x)), [], "These aren't used anymore");
  for (const [en, own] of Object.entries(words)) {
    assert.equal(holes(own), holes(en), en);
    assert.deepEqual(edges(own), edges(en), `The spaces around "${en}" join it to other words`);
    // A text that names a button uses the words that are on the button.
    for (const [, name] of en.matchAll(/“([^”{}]+)”/g)) if (words[name]) assert.ok(own.includes(words[name]), `“${words[name]}” in: ${own}`);
  }
});

test("texts are filled in, and one without a translation stays in English", () => {
  speak("pt-BR", { "Asked by {0}": "Pedido de {0}", "{0} of {1}": "de {1}, {0}", Green: "Verde" });
  assert.equal(tr`Asked by ${"Rosa"}`, "Pedido de Rosa");
  assert.equal(tr`${1} of ${2}`, "de 2, 1");
  assert.equal(tr(later`Green`), "Verde");
  assert.equal(tr`Nobody${false}`, "Nobody");
});

test("the browser's languages lead to the closest one the app has", () => {
  assert.equal(closest(["pt-PT", "en"], ["en", "pt-BR"]), "pt-BR");
  assert.equal(closest(["ja", "de-AT"], ["en", "de"]), "de");
  assert.equal(closest(["ja"], ["en", "de"]), "en");
  assert.equal(inEnglish("pt-BR"), "Brazilian Portuguese");
});

test("the example companies work the same in every language", () => {
  for (const id of readdirSync("examples")) {
    const files = new Folder(join("examples", id)).read(), en = readCompany(files);
    for (const code of codes) {
      speak(code, wordsOf(code));
      const c = readCompany(translated(files));
      assert.equal(c.language, inEnglish(code));
      assert.deepEqual(c.jobs.map((j) => [j.id, j.employee, j.autonomy, j.uses]), en.jobs.map((j) => [j.id, j.employee, j.autonomy, j.uses]));
      assert.deepEqual(c.rules.map((r) => [r.number, r.appliesTo]), en.rules.map((r) => [r.number, r.appliesTo]));
      assert.equal(planOf(c, c.coordinator!)?.id, planOf(en, en.coordinator!)?.id);
      const found = departmentsOf(id, c);
      assert.equal(found.length, departmentsOf(id, en).length);
      assert.ok(found.every((d) => !/\(/.test(d.from)), "The word for example is left out");
      speak("en", {});
    }
  }
});

test("the first start asks for the language, and the examples come in it", async () => {
  const home = mkdtempSync(join(tmpdir(), "oz-")), companies = join(home, "companies"), language = join(home, ".language");
  const open = () => new Promise<[string, () => void]>((done) => {
    const s = createApp({ companies, language, examples: resolve("examples"), screen: home, envFile: join(home, ".env"), addresses: join(home, "a"), secrets: join(home, "s"), signIn: join(home, "c"), brain: {} as any, data: {} as any, tools: {} as any, practice: false, mail: async () => {}, publish: async () => ({ url: "" }) })
      .listen(0, "127.0.0.1", () => done([`http://localhost:${(s.address() as AddressInfo).port}/api/`, () => s.close()]));
  });
  const post = (at: string, prefers: string[]) => fetch(`${at}language`, { method: "POST", headers: { "content-type": "application/json", origin: new URL(at).origin }, body: JSON.stringify({ prefers }) }).then((r) => r.json());
  let [at, close] = await open();
  assert.deepEqual(await (await fetch(`${at}language`)).json(), {});
  assert.deepEqual(readdirSync(companies), []);
  assert.deepEqual(await post(at, ["pt-PT", "en"]), { language: "pt-BR" });
  const about = () => readFileSync(join(companies, "marketing-agency", "about.md"), "utf8");
  assert.match(about(), /padaria/);
  close();
  // Later it is remembered, and a change never touches the companies.
  [at, close] = await open();
  assert.deepEqual(await (await fetch(`${at}language`)).json(), { language: "pt-BR" });
  assert.deepEqual(await post(at, ["de"]), { language: "de" });
  assert.match(about(), /padaria/);
  close();
});

test("a ready-made tool is found by its name in every language", () => {
  for (const code of codes) {
    speak(code, wordsOf(code));
    for (const s of SERVICES.filter((s) => s.kind !== "email")) assert.equal(serviceNamed(tr(s.name))?.id, s.id);
  }
});
