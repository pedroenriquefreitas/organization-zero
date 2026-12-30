// Ready-made departments: a manager with their people, or one specialist, taken out of an example company and added to somebody's own team.
import { coordinatorOf, leaders, planOf, slug, type Company, type Draft, type Employee, type Group, type Job } from "./model.ts";

/** How the name of an example company ends, in each language of the app. */
export const EXAMPLE = / \((example|exemplo|ejemplo|exemple|Beispiel)\)$/;

type Team = Group & Pick<Draft, "rules">;
export type Department = { id: string; name: string; /** The example it comes from. */ from: string; people: Employee[]; jobs: Job[]; rules: Draft["rules"] };

/** Everyone right below the coordinator is a department: managers with their people, and specialists alone. */
export function departmentsOf(id: string, c: Company): Department[] {
  const lead = coordinatorOf(c);
  return c.employees.filter((e) => e.id !== lead && !e.manager).map((head) => {
    const people = [head, ...c.employees.filter((e) => e.manager === head.id)], ids = people.map((e) => e.id);
    return { id: `${id}/${head.id}`, name: head.role, from: c.name.replace(EXAMPLE, ""), people,
      // How a manager plans belongs to the app, so nothing has to be copied for it.
      jobs: c.jobs.filter((j) => ids.includes(j.employee) && !(leaders(c).includes(j.employee) && planOf(c, j.employee)?.id === j.id)),
      rules: c.rules.map((r) => ({ text: r.text, appliesTo: r.appliesTo === "everyone" ? ids : r.appliesTo.filter((x) => ids.includes(x)) })).filter((r) => r.appliesTo.length) };
  });
}
/** Everyone in it already works here, in the same role. */
export const hasDepartment = (t: Group, d: Department) => d.people.every((p) => t.employees.some((e) => e.role.toLowerCase() === p.role.toLowerCase() && e.name === p.name));

const SPARE = ["Alma", "Bruno", "Celia", "Dario", "Elsa", "Fabio", "Gina", "Hugo", "Iara", "Jonas", "Kira", "Luca", "Mona", "Nico", "Olga", "Paulo", "Rita", "Samir", "Tess", "Yuri"];
/** The team with the department in it. Nobody who works there already changes. */
export function withDepartment<T extends Team>(t: T, d: Department): T {
  const names = new Set(t.employees.map((e) => e.name.toLowerCase())), taken = t.employees.map((e) => e.id), as: Record<string, string> = {};
  const people = d.people.map((p): Employee => {
    const name = names.has(p.name.toLowerCase()) ? SPARE.find((n) => !names.has(n.toLowerCase()) && !d.people.some((x) => x.name === n)) ?? `${p.name} ${names.size}` : p.name;
    names.add(name.toLowerCase());
    as[p.id] = slug(name, taken);
    taken.push(as[p.id]);
    return { ...p, id: as[p.id], name, instructions: name === p.name ? p.instructions : p.instructions.replace(new RegExp(`\\b${p.name}\\b`, "g"), name) };
  }).map((p) => (p.manager ? { ...p, manager: as[p.manager] } : p));
  const jobIds = ["forum", ...t.jobs.map((j) => j.id)];
  const jobs = d.jobs.map((j) => { const id = slug(j.title, jobIds); jobIds.push(id); return { ...j, id, employee: as[j.employee] }; });
  const rules = d.rules.filter((r) => !t.rules.some((x) => x.text === r.text && x.appliesTo === "everyone")).map((r) => ({ text: r.text, appliesTo: r.appliesTo === "everyone" ? r.appliesTo : r.appliesTo.map((x) => as[x]) }));
  return { ...t, employees: [...t.employees, ...people], jobs: [...t.jobs, ...jobs], rules: [...t.rules, ...rules] };
}
