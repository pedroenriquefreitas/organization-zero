import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { Folder } from "../server/folder.ts";
import { departmentsOf, hasDepartment, withDepartment } from "../shared/departments.ts";
import { readCompany, settle } from "../shared/model.ts";
import { partsOf } from "../shared/report.ts";

const example = (id: string) => readCompany(new Folder(join("examples", id)).read());
test("a department joins another team complete, and nobody there changes", () => {
  const all = departmentsOf("financial-research", example("financial-research")), sectors = all.find((d) => d.name === "Sectors")!;
  assert.deepEqual(all.map((d) => d.name).sort(), ["Company analysis", "Market analysis", "Report writer", "Risk", "Sectors"]);
  assert.deepEqual(sectors.people.map((e) => e.name), ["Theo", "Ada", "Emil", "Maya"]);
  const team = example("marketing-agency"), base = { ...team, employees: [...team.employees, { id: "ada", name: "Ada", role: "Friend", color: "blue", shape: "box", instructions: "You are Ada." }], rules: [] as { text: string; appliesTo: "everyone" | string[] }[] };
  const after = withDepartment(base, sectors), all_ = { ...after, ...settle(base, after) };
  assert.deepEqual(after.employees.slice(0, base.employees.length), base.employees);
  const added = after.employees.slice(base.employees.length);
  assert.ok(added.every((e) => e.id === "theo" || e.manager === "theo") && !added.some((e) => e.name === "Ada"));
  assert.match(added[1].instructions, new RegExp(`You are ${added[1].name}`));
  assert.equal(new Set(all_.jobs.map((j) => j.id)).size, all_.jobs.length);
  for (const e of added) assert.ok(all_.jobs.some((j) => j.employee === e.id), `${e.name} has something to do`);
  assert.ok(after.rules.every((r) => r.appliesTo !== "everyone" && r.appliesTo.every((x) => added.some((e) => e.id === x))), "the rules come only for the new people");
  assert.ok(hasDepartment(withDepartment(team, sectors), sectors) && !hasDepartment(team, sectors));
});
test("only a long table in the second half of a report is folded", () => {
  const table = (n: number) => ["| A | B |", "| --- | --- |", ...Array.from({ length: n }, (_, i) => `| ${i} | x |`)].join("\n");
  const text = `# T\n\nStart\n\n## Early\n${table(30)}\n\n## Two\nx\n\n## Three\n${table(5)}\n\n## All **36**\nWhy.\n${table(30)}\n\n## End\nLast.`;
  const parts = partsOf(text);
  assert.deepEqual(parts.map((p) => p.title), [undefined, "All 36", undefined]);
  assert.match(parts[0].text, /## Early[\s\S]*## Three/);
  assert.equal(partsOf("Only this").length, 1);
});
