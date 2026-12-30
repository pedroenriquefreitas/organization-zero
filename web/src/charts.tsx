// Draws the small charts an employee puts in a report. The numbers come from its text, and the same numbers are always there as a table.
import { tr } from "../../shared/language.ts";
import { chartOf, type Chart } from "../../shared/report.ts";

/** Round steps for the scale at the side: 0, 20, 40. */
function scale(values: number[], fromZero: boolean) {
  let low = Math.min(...values, ...(fromZero ? [0] : [])), high = Math.max(...values, ...(fromZero ? [0] : []));
  if (low === high) { low -= 1; high += 1; }
  const rough = (high - low) / 3, size = 10 ** Math.floor(Math.log10(rough)), step = [1, 2, 2.5, 5, 10].map((x) => x * size).find((x) => x >= rough)!;
  low = Math.floor(low / step + 1e-9) * step; high = Math.ceil(high / step - 1e-9) * step;
  return { low, high, ticks: Array.from({ length: Math.round((high - low) / step) + 1 }, (_, i) => +(low + i * step).toPrecision(12)) };
}
/** What stands before and after the number, such as US$ or %, for the scale. */
const unitOf = (c: Chart) => { const [, before = "", after = ""] = c.rows.flatMap((r) => r.cells).find((x) => x.value !== undefined)!.text.match(/^([^\d−–+-]*)[-−–+]?[\d.,]+(.*)$/) ?? []; return (n: number) => `${n < 0 ? "−" : ""}${before}${Math.abs(n).toLocaleString("en")}${after}`; };

export function ChartView({ code }: { code: string }) {
  const c = chartOf(code);
  if (!c) return null;
  return (
    <figure className="chart">
      <figcaption>{c.title}</figcaption>
      {c.series.length > 1 && <ul className="ch-legend" aria-hidden="true">{c.series.map((s, i) => <li key={i}><i className={`s${i + 1}`} />{s}</li>)}</ul>}
      {c.kind === "bars" ? <Bars c={c} /> : <Line c={c} />}
      <details className={c.kind === "bars" ? "unseen" : ""}><summary>{tr`See the numbers`}</summary>
        <div className="scroll"><table><thead><tr><th />{c.series.map((s, i) => <th key={i}>{s}</th>)}</tr></thead><tbody>{c.rows.map((r, i) => <tr key={i}><th scope="row">{r.label}</th>{r.cells.map((x, n) => <td key={n}>{x.text}</td>)}</tr>)}</tbody></table></div></details>
    </figure>
  );
}

const name = (c: Chart, row: Chart["rows"][number], i: number) => `${row.label}${c.series.length > 1 || c.series[i] ? `, ${c.series[i]}` : ""}: ${row.cells[i].text}`;

/** Every bar has its number at the end, so there is no scale to read. */
function Bars({ c }: { c: Chart }) {
  const values = c.rows.flatMap((r) => r.cells.flatMap((x) => x.value ?? []));
  const low = Math.min(0, ...values), high = Math.max(0, ...values), all = high - low || 1;
  const zero = (-low / all) * 100;
  return (
    <div className="ch-bars" role="img" aria-label={`${c.title}. ${c.rows.flatMap((r) => r.cells.map((_, i) => name(c, r, i))).join("; ")}`}>
      {c.rows.map((r, n) => <div key={n} className="ch-row"><b>{r.label}</b><div>{r.cells.map((x, i) => {
        const v = x.value ?? 0, wide = (Math.abs(v) / all) * 100, left = v < 0 ? zero - wide : zero;
        return <div key={i} className="ch-bar" title={name(c, r, i)}><i className={`s${i + 1} ${v < 0 ? "less" : ""}`} style={{ left: `${left}%`, width: `${wide}%` }} /><span style={{ left: `${v < 0 ? zero : left + wide}%` }}>{x.text}</span></div>;
      })}</div></div>)}
    </div>
  );
}

function Line({ c }: { c: Chart }) {
  const { low, high, ticks } = scale(c.rows.flatMap((r) => r.cells.flatMap((x) => x.value ?? [])), false);
  const unit = unitOf(c), last = c.rows.length - 1;
  const x = (i: number) => (i / last) * 100, y = (v: number) => (1 - (v - low) / (high - low)) * 100;
  // As many labels below as fit, and always the first and the last.
  const every = Math.ceil(last / 5) || 1;
  return (
    <div className="ch-line" role="img" aria-label={`${c.title}. ${c.series.map((s, i) => tr`${s}: from ${c.rows[0].cells[i].text} to ${c.rows[last].cells[i].text}`).join("; ")}`}>
      <div className="ch-plot">
        {ticks.map((t) => <span key={t} className="ch-grid" style={{ top: `${y(t)}%` }}><small>{unit(t)}</small></span>)}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none">{c.series.map((_, i) => {
          let pen = false;
          return <path key={i} className={`s${i + 1}`} d={c.rows.map((r, n) => { const v = r.cells[i].value; if (v === undefined) { pen = false; return ""; } const d = `${pen ? "L" : "M"}${x(n)} ${y(v)}`; pen = true; return d; }).join("")} />;
        })}</svg>
        {c.series.map((_, i) => c.rows[last].cells[i].value !== undefined && <i key={i} className={`ch-end s${i + 1}`} style={{ left: "100%", top: `${y(c.rows[last].cells[i].value!)}%` }} />)}
        {c.rows.map((r, n) => <div key={n} className="ch-at" style={{ left: `${x(n)}%`, width: `${100 / last}%` }}><span className={n > last / 2 ? "to-left" : ""}><b>{r.label}</b>{r.cells.map((v, i) => <em key={i}><i className={`s${i + 1}`} />{c.series[i]} <strong>{v.text}</strong></em>)}</span></div>)}
      </div>
      <div className="ch-when">{c.rows.map((r, n) => (n === last || (n % every === 0 && last - n >= every)) && <small key={n} style={{ left: `${x(n)}%` }} className={n === 0 ? "at-start" : n === last ? "at-end" : ""}>{r.label}</small>)}</div>
    </div>
  );
}
