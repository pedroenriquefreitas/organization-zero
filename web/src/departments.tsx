// Ready-made departments from the examples, for somebody who already has a team.
import { listed, tr, translated } from "../../shared/language.ts";
import { missing } from "../../shared/connections.ts";
import { departmentsOf, hasDepartment, type Department } from "../../shared/departments.ts";
import { readCompany, type Group } from "../../shared/model.ts";
import { useOffice } from "./api.ts";
import { Face } from "./parts.tsx";

const files = import.meta.glob<string>("../../examples/**/*.{md,json}", { query: "?raw", import: "default", eager: true });
const companies = Object.entries(files).reduce<Record<string, Record<string, string>>>((all, [path, text]) => {
  const [, id, rest] = path.match(/examples\/([^/]+)\/(.+)$/)!;
  return { ...all, [id]: { ...all[id], [rest]: text } };
}, {});
const DEPARTMENTS = Object.entries(companies).flatMap(([id, x]) => departmentsOf(id, readCompany(translated(x))).sort((a, b) => b.people.length - a.people.length));
/** Follows companies on the stock market, which goes better with the official numbers. */
export const wantsNumbers = (d: Department) => d.id.startsWith("financial-research/");

export function Departments({ team, onChoose }: { team: Group; onChoose: (d: Department) => void }) {
  const { c } = useOffice();
  return (
    <section className="departments">
      <h3>{tr`Or add a ready-made department`}</h3>
      <p className="soft">{tr`Free, and you can change everything before you say yes.`}</p>
      {[...new Set(DEPARTMENTS.map((d) => d.from))].map((from) => (
        <div key={from}><h4>{from}</h4><ul>{DEPARTMENTS.filter((d) => d.from === from).map((d) => {
          const has = hasDepartment(team, d), alone = d.people.length === 1, waits = d.jobs.some((j) => missing(c, j).length);
          return <li key={d.id}><button type="button" disabled={has} onClick={() => onChoose(d)}>
            <span className="faces">{d.people.map((e) => <Face key={e.id} e={e} size={30} />)}</span>
            <b>{d.name}</b><small>{has ? tr`Already in your team` : alone ? d.jobs.map((j) => j.title).join(", ") : listed(d.people.slice(1).map((e) => e.role))}{!has && waits && tr`. Needs a connection`}</small></button></li>;
        })}</ul></div>))}
    </section>
  );
}
