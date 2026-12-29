import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { Folder } from "../server/folder.ts";
import { bosses, coordinatorOf, leaders, readCompany, slug } from "../shared/model.ts";

test("every example company is complete, and costs nothing until somebody asks for work", () => {
  const all = readdirSync("examples");
  assert.deepEqual(all.sort(), ["financial-research", "marketing-agency"]);
  for (const id of all) {
    const c = readCompany(new Folder(join("examples", id)).read()), people = c.employees.map((e) => e.id);
    assert.ok(id === slug(id) && c.name.endsWith(" (example)") && c.about.trim(), id);
    assert.ok(coordinatorOf(c), `${id} has a coordinator`);
    for (const e of c.employees) if (e.manager) assert.equal(bosses(c)[e.id], e.manager, `${e.name} reports to a real manager`);
    for (const e of people) assert.ok(c.jobs.some((j) => j.employee === e), `${e} at ${id} can start`);
    for (const j of c.jobs) assert.ok(people.includes(j.employee) && j.instructions && !j.schedule?.on, `${j.id} at ${id}`);
    for (const l of leaders(c)) assert.equal(c.jobs.filter((j) => j.employee === l).length, 1, `${l} only leads`);
    assert.deepEqual(c.rules.map((r) => r.number), c.rules.map((_, i) => i + 1));
    for (const r of c.rules) if (r.appliesTo !== "everyone") assert.ok(r.appliesTo.every((e) => people.includes(e)), `rule ${r.number} at ${id}`);
  }
});
