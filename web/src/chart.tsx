// The org chart: who talks to whom, and what is moving between them right now.
import { tr } from "../../shared/language.ts";
import { useEffect, useRef, useState } from "react";
import { canMove, coordinatorOf, leaders, levels, links, reports, type Employee, type Structure } from "../../shared/model.ts";
import { colorOf, Face, Icon, You } from "./parts.tsx";

export type Team = { employees: Employee[]; structure: Structure; coordinator?: string; director?: string };
export const STRUCTURES: [Structure, string, string][] = [
  ["coordinator", tr`One coordinator`, tr`You talk to one employee, who organizes the others. One conversation for you, but if the coordinator misunderstands, everyone does.`],
  ["direct", tr`You talk to each one`, tr`Nothing gets lost on the way to you. As the team grows, you become the bottleneck.`],
  ["open", tr`Everyone talks`, tr`Colleagues solve things together without waiting. It's livelier, and harder to follow.`],
  ["director", tr`A director on top`, tr`A director sets priorities and a coordinator organizes the work. You stay out of the details, but news takes longer to reach you.`],
];

/** What someone is in the team, with an icon and a sentence for whoever points at it. */
function kindOf(t: Team, id: string): [icon: "compass" | "flag" | "people" | "one", name: string, meaning: string] {
  return !leaders(t).includes(id) ? ["one", tr`Employee`, tr`Does the jobs and hands in the results.`]
    : id === coordinatorOf(t) ? ["compass", tr`Coordinator`, tr`Plans the work, gives it to the team and checks the results.`]
      : t.structure === "director" && id === t.director ? ["flag", tr`Director`, tr`Sets the priorities. The coordinator organizes the work.`]
        : ["people", tr`Manager`, tr`Leads their own people: plans, gives out work and checks it.`];
}
/** The icon of that role. Its explanation opens when someone points at it, clicks it or reaches it with the keyboard. */
export function Kind({ team, id, size = 15, inside }: { team: Team; id: string; size?: number; /** It's part of a bigger button, so it can't be one itself. */ inside?: boolean }) {
  const [icon, name, meaning] = kindOf(team, id);
  const tip = useRef<HTMLSpanElement>(null);
  const [at, show] = useState<{ left: number; top: number }>();
  useEffect(() => {
    if (!at) return;
    tip.current?.showPopover();
    const close = () => show(undefined), key = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    addEventListener("pointerdown", close, true); addEventListener("scroll", close, true); addEventListener("keydown", key);
    return () => { tip.current?.hidePopover(); removeEventListener("pointerdown", close, true); removeEventListener("scroll", close, true); removeEventListener("keydown", key); };
  }, [at]);
  const open = (e: React.SyntheticEvent) => { const r = e.currentTarget.getBoundingClientRect(); show({ left: Math.min(Math.max(r.left + r.width / 2, 132), innerWidth - 132), top: r.bottom + 8 }); };
  const close = () => show(undefined);
  const Tag = inside ? "span" : "button";
  return (
    <Tag className="kind" {...(inside ? {} : { type: "button" as const, "aria-label": `${name}. ${meaning}`, onFocus: open, onBlur: close })} onPointerEnter={(e) => { if (e.pointerType === "mouse") open(e); }} onPointerLeave={(e) => { if (e.pointerType === "mouse") close(); }} onClick={open}>
      <Icon name={icon} size={size} />
      <span ref={tip} popover="manual" className="tipbox" aria-hidden="true" style={at}><strong>{name}</strong>{meaning}</span>
    </Tag>
  );
}

/** With managers, each one stands above their own people. Everybody at the end of a line gets the same width. */
function tree(t: Team): Record<string, [number, number]> {
  const ends = (id: string): number => reports(t, id).reduce((n, x) => n + ends(x), 0) || 1;
  const wide = 100 / ends("you"), deep = levels(t);
  const at: Record<string, [number, number]> = {};
  const put = (id: string, left: number, level: number) => {
    const under = reports(t, id);
    let x = left;
    for (const e of under) { put(e, x, level + 1); x += ends(e) * wide; }
    const middle = under.length ? (at[under[0]][0] + at[under.at(-1)!][0]) / 2 : left + wide / 2;
    // Where everyone talks, the people at the top stand in a curve, so the lines between them can be told apart.
    const bend = t.structure === "open" && level === 1 ? (middle - 50) ** 2 / 200 : 0;
    at[id] = [middle, 9 + level * (77 / deep) + bend];
  };
  put("you", 0, 0);
  return at;
}

function places(t: Team): Record<string, [number, number]> {
  if (levels(t) > { direct: 1, open: 1, coordinator: 2, director: 3 }[t.structure]) return tree(t);
  const ids = t.employees.map((e) => e.id);
  const spread = (list: string[], y: number, gap: number) => {
    const perRow = list.length > 5 ? Math.ceil(list.length / 2) : list.length;
    return Object.fromEntries(list.map((id, i) => {
      const row = Math.floor(i / perRow);
      const inRow = Math.min(perRow, list.length - row * perRow);
      return [id, [((i % perRow) + 0.5) * (100 / inRow), y + (list.length > perRow ? (row ? gap / 2 : -gap / 2) : 0)] as [number, number]];
    }));
  };
  const lines = links(t);
  const [first] = lines;
  if (t.structure === "open" && ids.length > 1) {
    const at = ids.map((id, i): [string, [number, number]] => {
      const a = -Math.PI / 2 + ((i + 0.5) / ids.length) * 2 * Math.PI;
      return [id, [50 + 38 * Math.cos(a), 49 + 34 * Math.sin(a)]];
    });
    return { you: [50, 49], ...Object.fromEntries(at) };
  }
  // Without a valid leader, the chart falls back to one line for each employee.
  if (lines.length === ids.length && first?.[1] === t.coordinator && ids.length > 1 && lines[1][0] === first[1]) {
    return { you: [50, 11], [first[1]]: [50, 42], ...spread(ids.filter((i) => i !== first[1]), 78, 26) };
  }
  if (first?.[1] === t.director && lines[1]?.[0] === t.director) {
    return { you: [50, 9], [t.director!]: [50, 33], [t.coordinator!]: [50, 58], ...spread(ids.filter((i) => i !== t.director && i !== t.coordinator), 85, 22) };
  }
  return { you: [50, 17], ...spread(ids, 68, 34) };
}

export function OrgChart({ team, chosen, onChoose, onMove, onYou, marks = {}, needsYou = 0, news = 0, working = [], moving = [], ready = [], arriving = [], small }: {
  team: Team; chosen?: string; onChoose?: (id: string) => void; /** Someone was dragged onto someone else, and reports to them from now on. */ onMove?: (id: string, boss: string) => void; onYou?: () => void; /** What a proposal does with each person. */ marks?: Record<string, string>; needsYou?: number; /** Finished work to read. */ news?: number;
  /** Who is busy right now. */
  working?: string[];
  moving?: [from: string, to: string][]; /** Who worked on something the person hasn't read yet. */ ready?: string[]; /** Results on their way to the person. */ arriving?: [run: string, from: string][]; small?: boolean;
}) {
  const at = places(team);
  // How many stand in the fullest row. The names get the room that is left for each one.
  const rows = Object.values(at).reduce<Record<number, number>>((n, [, y]) => ({ ...n, [Math.round(y)]: (n[Math.round(y)] ?? 0) + 1 }), {}), row = Math.max(...Object.values(rows));
  const lines = links(team);
  const [drag, setDrag] = useState<{ id: string; x: number; y: number; over?: string }>();
  const moved = useRef(false);
  const free = (id: string) => !!onMove && ["you", ...team.employees.map((e) => e.id)].some((b) => canMove(team, id, b));
  /** Follows the mouse until the button is let go. On a phone a finger scrolls, so there the change is made in "Edit". */
  const grab = (id: string) => (e: React.PointerEvent) => {
    moved.current = false;
    if (e.pointerType === "touch" || e.button || !free(id)) return;
    const { clientX, clientY } = e;
    let over: string | undefined;
    const move = (m: PointerEvent) => {
      const x = m.clientX - clientX, y = m.clientY - clientY;
      if (!moved.current && Math.hypot(x, y) < 7) return;
      moved.current = true;
      const under = document.elementsFromPoint(m.clientX, m.clientY).map((el) => el.closest<HTMLElement>("[data-who]")?.dataset.who).find((w) => w && w !== id);
      over = under && canMove(team, id, under) ? under : undefined;
      setDrag({ id, x, y, over });
    };
    const end = (drop: boolean) => {
      removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", cancel); removeEventListener("keydown", key, true);
      setDrag(undefined);
      if (drop && over) onMove!(id, over);
    };
    const up = () => end(true), cancel = () => end(false);
    const key = (k: KeyboardEvent) => { if (k.key === "Escape") { k.preventDefault(); k.stopPropagation(); cancel(); } };
    addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", cancel); addEventListener("keydown", key, true);
  };
  return (
    <div className={`org ${small ? "small" : ""} ${drag ? "dragging" : ""}`} style={{ "--row": row, ...(levels(team) > 2 ? { minHeight: (levels(team) + 1) * (small ? 104 : 124) } : {}) } as React.CSSProperties}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {lines.map(([a, b]) => <path key={a + b} className={moving.some(([x, y]) => (x === a && y === b) || (x === b && y === a)) ? "hot" : ""} d={`M${at[a]}L${at[b]}`} />)}
      </svg>
      {moving.filter(([a, b]) => at[a] && at[b]).map(([a, b]) => (
        <i key={a + b} className="dot" style={{ background: a === "you" ? "var(--ink)" : colorOf(team.employees.find((e) => e.id === a)),
          "--x1": `${at[a][0]}%`, "--y1": `${at[a][1]}%`, "--x2": `${at[b][0]}%`, "--y2": `${at[b][1]}%` } as React.CSSProperties} />
      ))}
      {arriving.filter(([, a]) => at[a]).map(([run, a], n) => (
        <span key={run} className="letter" aria-hidden="true" style={{ color: colorOf(team.employees.find((e) => e.id === a)), animationDelay: `${n * .35}s`, "--x1": `${at[a][0]}%`, "--y1": `${at[a][1]}%`, "--x2": `${at.you[0]}%`, "--y2": `${at.you[1]}%` } as React.CSSProperties}><Icon name="mail" size={26} /></span>
      ))}
      <button className={`node ${drag?.over === "you" ? "target" : ""} ${arriving.length ? "gets" : ""}`} data-who="you" style={{ left: `${at.you[0]}%`, top: `${at.you[1]}%` }} onClick={onYou} disabled={!onYou && !onMove} aria-label={needsYou ? tr`You. ${needsYou} waiting for you` : news ? tr`You. ${news} to read` : tr`You`}>
        <span className="pic"><You size={small ? 44 : 64} />{needsYou > 0 ? <em>{needsYou}</em> : news > 0 && <em className="new">{news}</em>}</span>
      </button>
      {team.employees.map((e) => (
        <button key={e.id} data-who={e.id} onPointerDown={grab(e.id)}
          className={`node ${working.includes(e.id) ? "busy" : ""} ${free(e.id) ? "free" : ""} ${drag?.id === e.id ? "held" : ""} ${drag?.over === e.id ? "target" : ""}`}
          style={{ ...(rows[Math.round(at[e.id][1])] === 1 ? { "--row": 1 } : {}), left: `${at[e.id][0]}%`, top: `${at[e.id][1]}%`, ...(drag?.id === e.id ? { translate: `${drag.x}px ${drag.y}px` } : {}) } as React.CSSProperties} aria-pressed={chosen === e.id} onClick={() => { if (!moved.current) onChoose?.(e.id); }} disabled={!onChoose && !onMove}>
          <span className="pic"><Face e={e} size={small ? 44 : 68} working={working.includes(e.id)} />{ready.includes(e.id) && !working.includes(e.id) && <em className="ready" title={tr`Worked on a result in your inbox`}><Icon name="check" size={14} /></em>}{["new", "changed"].includes(marks[e.id]) && <em className="mark">{marks[e.id] === "new" ? tr`New` : tr`Changes`}</em>}</span>
          <b><Kind inside team={team} id={e.id} size={small ? 13 : 15} /><span>{e.name}</span></b><small>{e.role}</small>
        </button>
      ))}
    </div>
  );
}
