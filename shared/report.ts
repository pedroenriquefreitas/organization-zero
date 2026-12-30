// What makes a finished text a report: charts, sources next to what they prove, and a check that nothing in it was made up.
import { tr } from "./language.ts";
import type { Source } from "./model.ts";

/** Numbers the way people write them: 1,234.5 and 1.234,5 and −3. */
const NUMBER = /[-−–+]?\d+(?:[.,]\d+)*/;
export function numberIn(text: string): number | undefined {
  let s = text.match(NUMBER)?.[0].replace(/[−–]/, "-");
  if (!s) return;
  const comma = s.lastIndexOf(","), dot = s.lastIndexOf(".");
  if (comma >= 0 && dot >= 0) s = comma > dot ? s.replaceAll(".", "").replace(",", ".") : s.replaceAll(",", "");
  else if (comma >= 0) s = /^[-+]?\d{1,3}(,\d{3})+$/.test(s) ? s.replaceAll(",", "") : s.replace(",", ".");
  else if (/(\.\d{3}){2,}$/.test(s)) s = s.replaceAll(".", "");
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}

export type Chart = { kind: "bars" | "line"; title: string; series: string[]; rows: { label: string; cells: { text: string; value?: number }[] }[] };
const CHART = /^```chart[^\n]*\n([\s\S]*?)^```[ \t]*$/gm;
const read = (code: string) => {
  const [first = "", ...rest] = code.trim().split("\n");
  const title = first.replace(/^(bars|line)\s*:\s*/i, "").trim();
  const rows = rest.filter((l) => l.includes("|") && !/^[\s|:-]+$/.test(l)).map((l) => l.trim().replace(/^\||\|$/g, "").split("|").map((x) => x.trim()));
  return { kind: /^line\b/i.test(first) ? "line" as const : "bars" as const, title, rows };
};
/** The chart in a block of text, if its numbers can really be compared: one unit, and not too much for one picture. */
export function chartOf(code: string): Chart | undefined {
  const { kind, title, rows: [head, ...body] } = read(code);
  if (!head || !title) return;
  const series = head.slice(1), rows = body.map(([label, ...cells]) => ({ label, cells: series.map((_, i) => ({ text: cells[i] || "–", value: numberIn(cells[i] ?? "") })) }));
  const known = rows.flatMap((r) => r.cells).filter((x) => x.value !== undefined);
  const units = new Set(known.map((x) => x.text.replace(NUMBER, "").replace(/\s/g, "")));
  const most = kind === "line" ? 40 : 12;
  if (!series.length || series.length > 4 || rows.length < 2 || rows.length > most || units.size !== 1 || known.length < 2) return;
  return { kind, title, series, rows };
}
/** The same numbers as a table, for an email, or when they make no good chart. */
const asTable = (code: string) => {
  const { title, rows: [head, ...body] } = read(code);
  const line = (cells: string[]) => `| ${cells.map((x) => x || " ").join(" | ")} |`;
  return head ? `${title ? `**${title}**\n\n` : ""}${[line(head), line(head.map(() => "---")), ...body.map(line)].join("\n")}\n` : "";
};
export const withTables = (text: string, keep?: "good charts") => text.replace(CHART, (all, code) => (keep && chartOf(code) ? all : asTable(code)));

const LINK = /\[([^\]]+)\]\((https?:\/\/[^\s)]+(?:\([^\s)]*\)[^\s)]*)*)\)/g;
/** The pages linked in a text, each one once. */
export function linksIn(text: string): Source[] {
  const seen = new Set<string>();
  return [...text.matchAll(LINK)].map((m) => ({ title: m[1].replace(/[*_`]/g, "").trim(), url: m[2] })).filter((s) => !seen.has(s.url) && seen.add(s.url));
}

const numbersIn = (text: string) => (text.replace(/https?:\/\/[^\s)]+/g, " ").match(/\d+(?:[.,]\d+)*/g) ?? []);
/** Numbers in a text that nobody gave to its writer. Some are sums, and some may be made up. Small counts and years are left out. */
export function unfounded(text: string, given: string, all = false): string[] {
  const known = [...new Set(numbersIn(given).map((x) => numberIn(x)!))];
  return [...new Set(numbersIn(text))].filter((x) => {
    const n = numberIn(x)!, decimals = String(n).split(".")[1]?.length ?? 0;
    // A number that was only rounded is fine.
    return !(!all && Number.isInteger(n) && (n <= 31 || (n >= 1990 && n <= 2100))) && !known.some((k) => k === n || +k.toFixed(decimals) === n);
  });
}
/** For someone who looked nothing up: a chart with numbers nobody gave them is taken out, and a link nobody gave them is only its words. */
export function honest(text: string, given: string) {
  const out: string[] = [];
  const clean = text.replace(CHART, (all, code) => {
    const { title, rows } = read(code);
    const odd = unfounded(rows.slice(1).map((r) => r.slice(1).join(" | ")).join("\n"), given, true);
    if (!odd.length) return all;
    out.push(tr`Left out the chart “${title}”, because ${odd.slice(0, 3).join(", ")} ${odd.length === 1 ? tr`isn’t` : tr`aren’t`} in what the team found`);
    return "";
  }).replace(LINK, (all, words, url) => {
    if (given.includes(url)) return all;
    out.push(tr`Took out a link that nobody on the team had found: ${url}`);
    return words;
  });
  return { text: clean.replace(/\n{3,}/g, "\n\n"), out };
}

/** A text for a blog in its parts. The title is the first heading, and the description is a line in italics right below it. */
export function articleOf(text: string): { title: string; about: string; text: string } {
  const [, title = "", rest = text] = text.match(/^\s*#{1,2} +([^\n]+)\n([\s\S]*)$/) ?? [];
  const [, about = "", body = rest] = rest.match(/^\s*(?:\*|_)(?![*_\s])([^\n]+?)(?:\*|_)[ \t]*(?:\n|$)([\s\S]*)$/) ?? [];
  return { title: title.replace(/[*_`]/g, "").trim(), about: about.trim(), text: body.trim() };
}

/** A report in its parts. A long table far down is for looking something up, so it can stay folded: the title is all that shows. */
export function partsOf(text: string): { title?: string; text: string }[] {
  const parts: { title?: string; text: string }[] = [];
  let inside = false, lines: string[] = [];
  const close = () => { const t = lines.join("\n"); if (t.trim()) parts.push({ text: t }); lines = []; };
  for (const line of text.split("\n")) {
    if (/^\s*```/.test(line)) inside = !inside;
    if (!inside && /^## /.test(line)) close();
    lines.push(line);
  }
  close();
  const rows = (t: string) => t.replace(/^```[\s\S]*?^```/gm, "").split("\n").filter((l) => /^\s*\|/.test(l)).length;
  return parts.reduce<{ title?: string; text: string }[]>((all, p, i) => {
    const heading = p.text.match(/^## +([^\n]+)\n([\s\S]*)$/);
    // Never the first half, because that's where the answer is.
    if (heading && i >= parts.length / 2 && rows(p.text) >= 14) return [...all, { title: heading[1].replace(/[*_`#]/g, "").trim(), text: heading[2] }];
    const last = all.at(-1);
    return last && !last.title ? [...all.slice(0, -1), { text: `${last.text}\n${p.text}` }] : [...all, p];
  }, []);
}

/** Gaps like [your phone number] that only the person can fill. Links, pictures, ticks, footnotes and code aren't gaps. */
const GAP = /(?<![\]!\\\w])\[(?=[^\[\]\n]*\p{L}{2})([^\[\]\n]{2,80})\](?![(\[:])/gu;
const outsideCode = (text: string, change: (t: string) => string) => text.split(/(^```[\s\S]*?^```[ \t]*$|`[^`\n]*`)/m).map((t, i) => (i % 2 ? t : change(t))).join("");
export function gapsIn(text: string): string[] {
  const all = new Set<string>();
  outsideCode(text, (t) => { for (const m of t.matchAll(GAP)) all.add(m[1].trim()); return t; });
  return [...all].slice(0, 20);
}
/** The text with what the person wrote in its gaps, everywhere they stand. An empty one stays. */
export const fillGaps = (text: string, values: Record<string, string>) => outsideCode(text, (t) => t.replace(GAP, (all, gap: string) => (Object.hasOwn(values, gap.trim()) && values[gap.trim()].trim()) || all));

export type Piece = { n: number; title: string; text: string };
/** A big result comes in finished pieces, each under a heading with its number: "## 1. The email to the landlord". What stands before and after them belongs to all. */
export function piecesOf(text: string): { intro: string; pieces: Piece[]; rest: string } | undefined {
  const pieces: Piece[] = [], intro: string[] = [], rest: string[] = [];
  let inside = false, now = intro;
  const lines = text.split("\n");
  for (const [i, line] of lines.entries()) {
    if (/^\s*```/.test(line)) inside = !inside;
    const [, n, title] = (!inside && line.match(/^## +(\d{1,2})[.):] +(\S.*)$/)) || [];
    // Only numbers that go on from the last one. Anything else is a heading like others.
    if (title && +n === pieces.length + 1 && now !== rest) { pieces.push({ n: +n, title: title.replace(/[*_`#]/g, "").trim(), text: "" }); continue; }
    // A line across the page that no other piece follows ends the last one: notes come after it.
    if (!inside && pieces.length && (/^##? +\S/.test(line) || (/^\s*(-{3,}|\*{3,})\s*$/.test(line) && !lines.slice(i).some((l) => l.startsWith(`## ${pieces.length + 1}`))))) now = rest;
    if (pieces.length && now !== rest) pieces.at(-1)!.text += `${line}\n`;
    else now.push(line);
  }
  if (pieces.length < 2 || pieces.some((p) => !p.text.trim())) return;
  return { intro: intro.join("\n").trim(), pieces: pieces.map((p) => ({ ...p, text: p.text.replace(/\n\s*(-{3,}|\*{3,})\s*$/, "").trim() })), rest: rest.join("\n").replace(/^\s*(-{3,}|\*{3,})\s*\n/, "").trim() };
}
/** The old text with one piece from the new one. Undefined if the new one doesn't have it. */
export function swapPiece(old: string, anew: string, n: number): string | undefined {
  const was = piecesOf(old), next = piecesOf(anew)?.pieces.find((p) => p.n === n);
  if (!was?.pieces.some((p) => p.n === n) || !next) return;
  return [was.intro, ...was.pieces.map((p) => (p.n === n ? next : p)).map((p) => `## ${p.n}. ${p.title}\n\n${p.text}`), was.rest].filter(Boolean).join("\n\n");
}
