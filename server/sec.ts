// Company numbers and reports straight from the SEC, the regulator in the United States. Free, public and without a key.
// The app does the sums, so no agent has to copy numbers from a web page or work out a growth rate by itself.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Lookup } from "../shared/connections.ts";
import { cut, trouble, type Secret, type ToolSource } from "./connections.ts";
import { Refused } from "./office.ts";
import { TICKERS } from "./tickers.ts";

const DAY = 86_400_000;
const LETTERS = 14_000;

// ---- Asking the SEC. It wants programs to say what they are, and to ask at most ten times a second.

// The numbers are open to any program. Whole reports need an address to write to, which the person can give when they connect it.
const NOBODY = "Organization Zero, open source desktop app";
let who = NOBODY;
const knock = (secret: Secret) => { const next = ("url" in secret && secret.headers["user-agent"]) || NOBODY; if (next !== who) { who = next; listed = undefined; } };
const known = () => who.includes("@");
const kept = join(tmpdir(), "organization-zero-sec");
let turn = Promise.resolve();
const inTurn = () => (turn = turn.then(() => new Promise((r) => setTimeout(r, 130))));
/** Reads an address of the SEC, and nothing else. Answers are kept for a while, because the big ones have several megabytes. */
async function get(url: string, hours = 12): Promise<string> {
  const { hostname, protocol } = new URL(url);
  if (protocol !== "https:" || !/^(www|data)\.sec\.gov$/.test(hostname)) throw new Refused("Only addresses of the SEC work here, such as https://www.sec.gov/Archives/….");
  const file = join(kept, createHash("sha1").update(url).digest("hex"));
  try { if (Date.now() - statSync(file).mtimeMs < hours * 3_600_000) return readFileSync(file, "utf8"); } catch {}
  await inTurn();
  let res: Response;
  try { res = await fetch(url, { headers: { "user-agent": who, "accept-encoding": "gzip, deflate" }, redirect: "error", signal: AbortSignal.timeout(45_000) }); } catch { throw new Refused("The SEC didn't answer. Go on with other sources, and say so."); }
  if (res.status === 404) throw new Refused("The SEC has nothing at this address.");
  if (!res.ok) throw new Refused(`The SEC refused this question (${res.status}). Go on with other sources, and say so.`);
  const text = await res.text();
  try { mkdirSync(kept, { recursive: true }); writeFileSync(file, text); } catch {} // Without the copy it's only slower.
  return text;
}
const json = async (url: string, hours?: number) => JSON.parse(await get(url, hours));

export type Listed = { cik: number; ticker: string; name: string };
let listed: { at: number; all: Listed[] } | undefined;
const withTickers = async (): Promise<Listed[]> => (Object.values(await json("https://www.sec.gov/files/company_tickers.json", 24)) as { cik_str: number; ticker: string; title: string }[]).map((x) => ({ cik: x.cik_str, ticker: x.ticker, name: x.title }));
/** Everyone who reported what they own at the end of a recent quarter. It has the names, and the ticker is only known one by one. */
async function withoutTickers(): Promise<Listed[]> {
  const all = new Map<number, Listed>(), now = new Date();
  let failed: unknown;
  for (let back = 1; back <= 4; back++) {
    const q = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 3 * back, 1));
    try { for (const x of (await json(`https://data.sec.gov/api/xbrl/frames/us-gaap/Assets/USD/CY${q.getUTCFullYear()}Q${Math.floor(q.getUTCMonth() / 3) + 1}I.json`, 72)).data as { cik: number; entityName: string }[]) if (!all.has(x.cik)) all.set(x.cik, { cik: x.cik, ticker: "", name: x.entityName }); } catch (e) { failed = e; }
  }
  if (!all.size) throw failed;
  return [...all.values()];
}
async function companies(): Promise<Listed[]> {
  if (!listed || Date.now() - listed.at > DAY) {
    listed = { at: Date.now(), all: known() ? await withTickers() : await withoutTickers() };
  }
  return listed.all;
}
const plainName = (s: string) => s.toLowerCase().replace(/[.,']/g, "").replace(/\b(inc|corp|corporation|company|co|plc|ltd|sa|nv|ag|the|holdings?|group)\b/g, "").replace(/\s+/g, " ").trim();
export function pick(all: Listed[], wanted: unknown): Listed {
  const w = String(wanted ?? "").trim(), ticker = w.toUpperCase().replace(".", "-"), cik = TICKERS[ticker];
  const found = all.find((x) => ticker && x.ticker === ticker) ?? (cik ? all.find((x) => x.cik === cik) ?? { cik, ticker, name: ticker } : undefined) ?? all.find((x) => plainName(x.name) === plainName(w)) ?? (plainName(w).length > 3 ? all.find((x) => plainName(x.name).startsWith(plainName(w))) : undefined);
  if (!found) throw new Refused(`“${w}” isn't in the list of the SEC. Try ${all.some((x) => x.ticker) ? "the ticker, such as MSFT" : "both the full name, such as Microsoft Corporation, and the ticker, such as MSFT"}. Companies that aren't listed in the United States aren't here, and neither are most funds.`);
  return found;
}
const title = (x: Listed) => (x.ticker ? `${x.name} (${x.ticker})` : x.name);
const padded = (cik: number) => `CIK${String(cik).padStart(10, "0")}`;
const filingUrl = (cik: number, accn: string, doc = `${accn}-index.htm`) => `https://www.sec.gov/Archives/edgar/data/${cik}/${accn.replaceAll("-", "")}/${doc}`;

// ---- Numbers. Companies choose among several names for the same thing, and change them over the years.

type Fact = { start?: string; end: string; val: number; accn: string; form: string; filed: string };
type Measure = { gaap: string[]; ifrs?: string[]; /** At one moment, and not over a period. */ point?: boolean; unit?: "shares" | "each"; /** Several names can hold a part each. The total is the largest. */ largest?: boolean };
const MEASURES = {
  sales: { gaap: ["Revenues", "RevenueFromContractWithCustomerExcludingAssessedTax", "RevenuesNetOfInterestExpense", "SalesRevenueNet", "SalesRevenueGoodsNet"], ifrs: ["Revenue", "RevenueFromContractsWithCustomers"], largest: true },
  gross: { gaap: ["GrossProfit"], ifrs: ["GrossProfit"] },
  costs: { gaap: ["CostOfRevenue", "CostOfGoodsAndServicesSold", "CostOfGoodsSold"], ifrs: ["CostOfSales"] },
  operating: { gaap: ["OperatingIncomeLoss"], ifrs: ["ProfitLossFromOperatingActivities"] },
  profit: { gaap: ["NetIncomeLoss", "ProfitLoss"], ifrs: ["ProfitLossAttributableToOwnersOfParent", "ProfitLoss"] },
  fromOperations: { gaap: ["NetCashProvidedByUsedInOperatingActivities", "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations"], ifrs: ["CashFlowsFromUsedInOperatingActivities"] },
  invested: { gaap: ["PaymentsToAcquirePropertyPlantAndEquipment", "PaymentsToAcquireProductiveAssets"], ifrs: ["PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities"], largest: true },
  // Oil and gas companies report what they spend on wells under names of their own, and the small rest next to it.
  wells: { gaap: ["PaymentsToAcquireOilAndGasPropertyAndEquipment", "PaymentsToExploreAndDevelopOilAndGasProperties"], largest: true },
  otherInvested: { gaap: ["PaymentsToAcquireOtherPropertyPlantAndEquipment", "PaymentsToAcquireOtherProductiveAssets"], largest: true },
  paidInShares: { gaap: ["ShareBasedCompensation", "AllocatedShareBasedCompensationExpense"], ifrs: ["AdjustmentsForSharebasedPayments"] },
  buybacks: { gaap: ["PaymentsForRepurchaseOfCommonStock"], ifrs: ["PaymentsToAcquireOrRedeemEntitysShares"] },
  interest: { gaap: ["InterestExpense", "InterestExpenseNonoperating", "InterestAndDebtExpense", "InterestExpenseDebt"], ifrs: ["InterestExpense"] },
  shares: { gaap: ["WeightedAverageNumberOfDilutedSharesOutstanding", "WeightedAverageNumberOfShareOutstandingBasicAndDiluted", "WeightedAverageNumberOfSharesOutstandingBasic"], ifrs: ["AdjustedWeightedAverageShares", "WeightedAverageShares"], unit: "shares" },
  perShare: { gaap: ["EarningsPerShareDiluted", "EarningsPerShareBasicAndDiluted"], ifrs: ["DilutedEarningsLossPerShare"], unit: "each" },
  cash: { gaap: ["CashAndCashEquivalentsAtCarryingValue", "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents"], ifrs: ["CashAndCashEquivalents"], point: true },
  shortInvestments: { gaap: ["ShortTermInvestments", "MarketableSecuritiesCurrent", "AvailableForSaleSecuritiesDebtSecuritiesCurrent"], point: true },
  longDebt: { gaap: ["LongTermDebtNoncurrent", "LongTermDebtAndCapitalLeaseObligations", "LongTermDebt", "SeniorLongTermNotes", "LongTermNotesPayable", "ConvertibleLongTermNotesPayable", "ConvertibleNotesPayableNoncurrent"], ifrs: ["NoncurrentPortionOfNoncurrentBorrowings", "LongtermBorrowings"], point: true },
  shortDebt: { gaap: ["DebtCurrent", "LongTermDebtCurrent", "ShortTermBorrowings", "CommercialPaper"], ifrs: ["CurrentBorrowingsAndCurrentPortionOfNoncurrentBorrowings", "ShorttermBorrowings"], point: true },
  inventory: { gaap: ["InventoryNet"], ifrs: ["Inventories"], point: true },
} satisfies Record<string, Measure>;
type Name = keyof typeof MEASURES;

/** What adds up over a year. */
const ADDS: Name[] = ["sales", "gross", "operating", "profit", "fromOperations", "invested", "paidInShares", "buybacks", "interest"];

export type Period = { start: string; end: string; accn: string; v: Partial<Record<Name, number>> };
export type Numbers = { currency: string; years: Period[]; quarters: Period[] };
const days = (f: { start?: string; end: string }) => (Date.parse(f.end) - Date.parse(f.start!)) / DAY + 1;
const isYear = (n: number) => n > 340 && n < 380, isQuarter = (n: number) => n > 76 && n < 106;
const near = (a: string, b: string, n = 5) => Math.abs(Date.parse(a) - Date.parse(b)) <= n * DAY;

/** Turns everything a company ever reported into years and quarters. Cash flows only exist as "since the year began", so single quarters are worked out. */
export function numbersFrom(facts: any): Numbers {
  const ifrs = !facts?.["us-gaap"]?.Assets && !!facts?.["ifrs-full"];
  const all = facts?.[ifrs ? "ifrs-full" : "us-gaap"] ?? {};
  const drills = Object.keys(all).some((k) => /OilAndGas|OilGas/.test(k));
  const latest = (list: Fact[] = []) => list.reduce((m, f) => (f.end > m ? f.end : m), "");
  const units = Object.entries(all.Assets?.units ?? all.NetIncomeLoss?.units ?? {}) as [string, Fact[]][];
  const currency = units.sort((a, b) => latest(b[1]).localeCompare(latest(a[1])) || b[1].length - a[1].length)[0]?.[0] ?? "USD";
  const read = (name: Name): Fact[][] => {
    const m: Measure = MEASURES[name], unit = m.unit === "shares" ? "shares" : m.unit === "each" ? `${currency}/shares` : currency;
    return ((ifrs ? m.ifrs : m.gaap) ?? []).map((tag) => (all[tag]?.units?.[unit] ?? []) as Fact[]).filter((x) => x.length);
  };
  /** One value for each period: the newest version, because companies correct older ones. */
  const once = (list: Fact[]) => { const by = new Map<string, Fact>(); for (const f of list) { const k = `${f.start}/${f.end}`, had = by.get(k); if (!had || f.filed >= had.filed) by.set(k, f); } return [...by.values()]; };
  const single = (list: Fact[]): { years: Fact[]; quarters: Fact[] } => {
    // Other papers, such as the one about what the bosses earn, repeat some numbers rounded.
    const clean = once(list.filter((f) => f.start && /^(10-|20-F|40-F|6-K|8-K|S-|F-)/.test(f.form)));
    const quarters = clean.filter((f) => isQuarter(days(f)));
    for (const f of [...clean].sort((a, b) => days(a) - days(b))) {
      if (days(f) < 150 || quarters.some((q) => near(q.end, f.end))) continue;
      const before = clean.find((x) => x !== f && near(x.start!, f.start!) && isQuarter((Date.parse(f.end) - Date.parse(x.end)) / DAY));
      const rest = isYear(days(f)) ? quarters.filter((q) => q.start! >= f.start! && q.end < f.end) : [];
      const last = before ? { end: before.end, val: f.val - before.val } : rest.length === 3 ? { end: rest.map((q) => q.end).sort()[2], val: rest.reduce((s, q) => s - q.val, f.val) } : undefined;
      if (last) quarters.push({ ...f, start: new Date(Date.parse(last.end) + DAY).toISOString().slice(0, 10), val: last.val });
    }
    // Some companies also report the last twelve months in every quarter. A year is what stands in an annual report.
    return { years: once(list.filter((f) => f.start && isYear(days(f)) && /^(10-K|20-F|40-F)/.test(f.form))), quarters };
  };
  const periods = (which: "years" | "quarters"): Period[] => {
    const by: Period[] = [];
    const put = (name: Name, f: Fact, largest?: boolean) => {
      let p = by.find((x) => near(x.end, f.end));
      if (!p) by.push(p = { start: f.start!, end: f.end, accn: f.accn, v: {} });
      if (p.v[name] === undefined || (largest && f.val > p.v[name]!)) p.v[name] = f.val;
    };
    for (const name of ["sales", "profit", "gross", "costs", "operating", "fromOperations", "invested", "wells", "otherInvested", "paidInShares", "buybacks", "interest", "perShare"] as Name[]) {
      const m: Measure = MEASURES[name];
      for (const list of read(name)) for (const f of single(list)[which]) put(name, f, m.largest);
    }
    // Some companies put everything under the "other" name. With an oil company, or when it's tiny, it's only the rest.
    for (const p of by) p.v.invested = investedOf(p.v.invested, p.v.wells, p.v.otherInvested) ?? (!drills && p.v.otherInvested! > 0.01 * (p.v.sales ?? Infinity) ? p.v.otherInvested : undefined);
    // An average number of shares can't be worked out from the others, so only what was reported counts.
    for (const list of read("shares")) for (const f of once(list.filter((f) => f.start && (which === "years" ? isYear(days(f)) : isQuarter(days(f)))))) put("shares", f);
    for (const p of by) for (const name of ["cash", "shortInvestments", "longDebt", "shortDebt", "inventory"] as Name[]) for (const list of read(name)) {
      const f = once(list).find((f) => near(f.end, p.end));
      if (f && p.v[name] === undefined) p.v[name] = f.val;
    }
    for (const p of by) if (p.v.gross === undefined && p.v.sales !== undefined && p.v.costs !== undefined) p.v.gross = p.v.sales - p.v.costs;
    return by.filter((p) => p.v.sales !== undefined || p.v.profit !== undefined).sort((a, b) => b.end.localeCompare(a.end));
  };
  const years = periods("years"), quarters = periods("quarters");
  // Some companies change the name between the quarters and the year. Then the last quarter is what the other three leave of the year.
  for (const q of quarters) {
    const y = years.find((y) => near(y.end, q.end)), rest = y ? quarters.filter((x) => x !== q && x.start >= y.start && x.end < q.end) : [];
    if (y && rest.length === 3) for (const k of ADDS) if (q.v[k] === undefined && y.v[k] !== undefined && rest.every((x) => x.v[k] !== undefined)) q.v[k] = y.v[k]! - rest.reduce((s, x) => s + x.v[k]!, 0);
  }
  return { currency, years, quarters };
}
/** Everything put into buildings, machines and wells. The "other" part alone would make a company look rich that isn't, so then nothing is known. */
export const investedOf = (all?: number, wells?: number, other = 0) => (wells === undefined || (all ?? 0) >= wells + other ? all : wells + Math.max(all ?? 0, other));
const free = (p?: Period) => (p?.v.fromOperations === undefined || p.v.invested === undefined ? undefined : p.v.fromOperations - p.v.invested);
const debt = (p?: Period) => (p?.v.longDebt === undefined && p?.v.shortDebt === undefined ? undefined : (p!.v.longDebt ?? 0) + (p!.v.shortDebt ?? 0));
const money = (p?: Period) => (p?.v.cash === undefined ? undefined : p.v.cash + (p.v.shortInvestments ?? 0));

const nr = (v: number | undefined, digits = 0) => (v === undefined || !Number.isFinite(v) ? "–" : v.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: digits }));
const mio = (v?: number) => nr(v === undefined ? undefined : v / 1e6);
const pct = (v?: number) => (v === undefined || !Number.isFinite(v) ? "–" : `${(v * 100).toFixed(1)}%`);
const share = (a?: number, b?: number) => (a === undefined || !b ? undefined : a / b);
/** Growth from a loss, or from nothing, says nothing. */
const growth = (a?: number, b?: number) => (a === undefined || b === undefined || b <= 0 ? undefined : a / b - 1);
const yearly = (a: number | undefined, b: number | undefined, n: number) => (a === undefined || b === undefined || b <= 0 || a <= 0 ? undefined : (a / b) ** (1 / n) - 1);
/** The same period one year earlier. */
const yearBefore = (list: Period[], p: Period, n = 1) => { const at = new Date(p.end); at.setUTCFullYear(at.getUTCFullYear() - n); return list.find((x) => near(x.end, at.toISOString().slice(0, 10), 12)); };

export function tableOf(cik: number, n: Numbers, list: Period[], many: number): string {
  const head = ["Period to", "Sales", "Growth over a year", "Gross margin", "Operating margin", "Net profit", "Free cash flow", "Free cash flow of sales", "Paid in shares", "Cash and short investments", "Debt", "Inventory", "Diluted shares (m)", "Profit per share", "Report"];
  const rows = list.slice(0, many).map((p) => [p.end, mio(p.v.sales), pct(growth(p.v.sales, yearBefore(list, p)?.v.sales)), pct(share(p.v.gross, p.v.sales)), pct(share(p.v.operating, p.v.sales)), mio(p.v.profit), mio(free(p)), pct(share(free(p), p.v.sales)), mio(p.v.paidInShares), mio(money(p)), mio(debt(p)), mio(p.v.inventory), mio(p.v.shares), nr(p.v.perShare, 2), `[filing](${filingUrl(cik, p.accn)})`]);
  const keep = head.map((_, i) => i === 0 || rows.some((r) => r[i] !== "–"));
  const line = (r: string[]) => `| ${r.filter((_, i) => keep[i]).join(" | ")} |`;
  return [`In ${n.currency} millions, except profit per share.`, line(head), line(head.map(() => "---")), ...rows.map(line)].join("\n");
}
/** Companies that report under a new number since they changed their legal form, with the number they had before. */
const BEFORE: Record<number, number> = { 2115436: 34088 }; // ExxonMobil, 2026
/** Two sets of facts as if one company had reported them. */
export function joined(a: any, b: any) {
  const out = structuredClone(a);
  for (const [kind, tags] of Object.entries(b ?? {}) as [string, any][]) for (const [tag, x] of Object.entries(tags) as [string, any][]) for (const [unit, list] of Object.entries(x.units ?? {})) ((((out[kind] ??= {})[tag] ??= { units: {} }).units[unit]) ??= []).push(...list as Fact[]);
  return out;
}
const rawOf = async (cik: number) => (await json(`https://data.sec.gov/api/xbrl/companyfacts/${padded(cik)}.json`)).facts;
const factsOf = async (x: Listed) => numbersFrom(BEFORE[x.cik] ? joined(await rawOf(x.cik), await rawOf(BEFORE[x.cik])) : await rawOf(x.cik));

/** The last four quarters together. When a quarter is missing, the last full year. */
export function lastYear(n: Numbers): Period | undefined {
  const q = n.quarters.slice(0, 4), y = n.years[0];
  const whole = q.length === 4 && isYear((Date.parse(q[0].end) - Date.parse(q[3].start)) / DAY + 1) && ["sales", "fromOperations"].every((k) => q.every((p) => p.v[k as Name] !== undefined));
  if (!whole || (y && y.end >= q[0].end)) return y && (!q[0]?.v.shares || y.end >= q[0].end ? y : { ...y, v: { ...y.v, shares: q[0].v.shares } });
  const v = { ...q[0].v };
  for (const k of ADDS) v[k] = q.every((p) => p.v[k] !== undefined) ? q.reduce((s, p) => s + p.v[k]!, 0) : undefined;
  v.perShare = undefined;
  return { start: q[3].start, end: q[0].end, accn: q[0].accn, v };
}

// ---- Signs that something is wrong

const SIGNS: [RegExp, RegExp, string][] = [
  [/^NT 10-/, /./, "told the SEC that a report would be late"], [/^8-K/, /\b4\.02\b/, "said that earlier numbers can't be relied on"], [/^8-K/, /\b4\.01\b/, "changed its auditor"],
  [/^8-K/, /\b2\.04\b/, "said that a debt can fall due early"], [/^8-K/, /\b3\.01\b/, "reported a problem with its listing, or a move to another exchange"], [/^8-K/, /\b1\.05\b/, "reported a security breach"], [/^10-[KQ]\/A/, /^/, "corrected or added to a report"],
  [/^8-K/, /\b5\.02\b/, "reported a change among its directors or top managers"],
];
/** What the kind of a paper alone gives away. Exact, and nobody has to read anything. */
export function signsIn(recent: any, since: string): { date: string; what: string; accn: string }[] {
  // Managers come and go, so that only counts when it is recent.
  const lately = new Date(Date.parse(since) + 280 * DAY).toISOString().slice(0, 10);
  return ((recent?.form ?? []) as string[]).flatMap((form, i) => recent.filingDate[i] < since ? [] : SIGNS.filter(([f, items, what]) => (recent.filingDate[i] >= lately || !/top managers/.test(what)) && f.test(form) && items.test(/^NT/.test(form) ? form : recent.items?.[i] ?? "")).map(([, , what]) => ({ date: recent.filingDate[i], what, accn: recent.accessionNumber[i] })));
}
async function signsText(x: Listed): Promise<string> {
  try {
    const found = signsIn((await json(`https://data.sec.gov/submissions/${padded(x.cik)}.json`, 2)).filings?.recent, new Date(Date.now() - 400 * DAY).toISOString().slice(0, 10));
    // Most companies get a new director now and then. So that is only a hint, and never hides or outweighs a real sign.
    const people = found.filter((s) => /top managers/.test(s.what)), serious = found.filter((s) => !people.includes(s));
    const paper = (s: { date: string; accn: string }) => `[${s.date}](${filingUrl(x.cik, s.accn)})`;
    return [
      serious.length ? `Signs to look into before you trust the numbers, from its own papers of the last 13 months:\n${serious.slice(0, 8).map((s) => `- ${paper(s)}: it ${s.what}`).join("\n")}\nFind out why, and pass it on, even if the answer is harmless.` : "",
      people.length ? `It also reported ${people.length === 1 ? "a change" : `${people.length} changes`} among its directors or top managers in the last months: ${people.slice(0, 5).map(paper).join(", ")}. Mostly that is routine, such as a new director, and then it isn't worth a word. ${serious.length || people.length > 2 ? "Here it comes together with other signs or several times, so find out who left and why." : "Only look into it if you hear that the head of the company or of its finances left."}` : "",
    ].filter(Boolean).join("\n\n");
  } catch { return ""; }
}

// ---- What a price assumes

/** What ten years of free cash flow are worth today. The part of sales that stays as cash moves in a straight line to where the person thinks it will be. After year ten it grows by "later". */
export function worth(sales: number, now: number, then: number, grow: number, rate: number, later: number) {
  let total = 0, s = sales, cash = 0;
  for (let y = 1; y <= 10; y++) { s *= 1 + grow; cash = s * (now + (then - now) * (y / 10)); total += cash / (1 + rate) ** y; }
  return total + (cash * (1 + later)) / (rate - later) / (1 + rate) ** 10;
}
/** The yearly growth of sales that makes the business worth what it costs. */
export function neededGrowth(value: number, sales: number, now: number, then: number, rate = 0.09, later = 0.03): number | undefined {
  let low = -0.3, high = 1;
  const at = (g: number) => worth(sales, now, then, g, rate, later);
  if (!(then > 0) || !(sales > 0) || at(high) < value || at(low) > value) return undefined;
  for (let i = 0; i < 60; i++) { const mid = (low + high) / 2; if (at(mid) < value) low = mid; else high = mid; }
  return (low + high) / 2;
}

/** What stays of sales as free cash flow after pay in shares, over the last three years together. Longer ago, a young company was another one. */
export function usualMargin(n: Numbers): number | undefined {
  const all = n.years.slice(0, 3).flatMap((p) => { const f = free(p); return f === undefined || !p.v.sales ? [] : [(f - (p.v.paidInShares ?? 0)) / p.v.sales]; });
  return all.length < 3 ? undefined : all.reduce((a, b) => a + b, 0) / 3;
}

/** What the person asking knows better than the app. */
type Own = { shares?: number; debt?: number; margin?: number };
/** Everything a price test needs, worked out in one way for every company: pay in shares is a cost, debt belongs to the price, and what stays of sales moves from now to the average of three years, or to what the person assumes. */
export function sums(n: Numbers, price: number, more: Own = {}) {
  const t = lastYear(n), shares = more.shares ?? t?.v.shares;
  if (!(price > 0)) throw new Refused("Give today's price of one share, in the currency of the reports.");
  if (t && Date.now() - Date.parse(t.end) > 460 * DAY) throw new Refused(`The newest numbers here are from ${t.end}, too old for today's price. Take newer ones from its website, and say so.`);
  if (!t?.v.sales) throw new Refused("The SEC doesn't have enough numbers of this company for this sum.");
  if (!shares) throw new Refused("The number of shares is missing, often because there are several kinds. Find the total of all kinds on the first page of its newest report, and ask again with shares_in_millions.");
  // Interest gives away a debt that stands under a name the app doesn't know. Without it, a company in debt would look cheap.
  const owes = more.debt ?? debt(t) ?? 0, interest = t.v.interest ?? n.years[0]?.v.interest ?? 0, hidden = more.debt === undefined && interest > 0.01 * t.v.sales && interest > 0.15 * owes;
  const value = price * shares, whole = value + owes - (money(t) ?? 0), all = share(free(t), t.v.sales), unknownPay = t.v.paidInShares === undefined;
  const now = all === undefined ? undefined : all - (t.v.paidInShares ?? 0) / t.v.sales, later = more.margin ?? usualMargin(n) ?? now;
  const needs = (rate: number, then = later) => (now === undefined || then === undefined || hidden ? undefined : neededGrowth(whole, t.v.sales!, now, then, rate));
  const years = n.years, past = (k: number) => yearly(years[0]?.v.sales, yearBefore(years, years[0], k)?.v.sales, k);
  return { t, shares, hidden, owes, value, whole, all, now, later, unknownPay, needs, past, lately: growth(n.quarters[0]?.v.sales, n.quarters[0] && yearBefore(n.quarters, n.quarters[0])?.v.sales) };
}
const HIDDEN = "It pays more interest than the debt the app found explains, so most of its debt is missing here. Find all debt on its newest balance sheet, and ask again with debt_in_millions.";
const OUTSIDE = "This doesn't fit banks, insurers and real estate companies, because cash flow means something else there. If one paper stands for several shares, or there are several kinds of shares, check the value of all shares against another source.";

async function priceText(x: Listed, price: number, more: Own): Promise<string> {
  const n = await factsOf(x), s = sums(n, price, more), { t } = s, cash = free(t);
  const row = (name: string, v: string) => `| ${name} | ${v} |`;
  return [
    ...(n.currency !== "USD" ? [`Careful: this company reports in ${n.currency}, so the price has to be in ${n.currency} for one ordinary share. A paper sold in New York can stand for several of them.`] : []),
    `${title(x)} at ${price} ${n.currency} a share. Numbers for the twelve months to ${t.end}, from [this filing](${filingUrl(x.cik, t.accn)}) and the ones before it. The app did the sums.`,
    ["| What | Value |", "| --- | --- |", row(`Value of all shares, ${n.currency} millions`, mio(s.value)), row("Value with debt and without cash", mio(s.whole)), row("Price for one of profit (P/E)", t.v.profit && t.v.profit > 0 ? nr(s.value / t.v.profit, 1) : "no profit"), row("Price for one of free cash flow", cash === undefined ? "not known" : cash > 0 ? nr(s.value / cash, 1) : "no free cash flow"), row("Value for one of sales", nr(s.whole / t.v.sales!, 1)), row("Free cash flow of sales", pct(s.all)), row(s.unknownPay ? "Pay in shares" : "The same, after pay in shares", s.unknownPay ? "not known" : pct(s.now)), row("The same on average in the last three full years", pct(usualMargin(n))), row("Sales growth a year, last 3, 5 and 10 years", [3, 5, 10].map((k) => pct(s.past(k))).join(", "))].join("\n"),
    s.hidden ? `${HIDDEN} Without the debt, there is no honest answer to what growth this price needs.` : s.needs(0.09) === undefined ? "There is no honest answer to what growth this price needs: the free cash flow is missing or too small. Look up the cash flow statement, or ask again with margin_in_ten_years, the part of sales you think can stay as free cash flow after pay in shares, in percent, and say in your work why you think so."
      : `What the price needs: sales have to grow ${pct(s.needs(0.09))} a year for ten years if the owner wants 9% a year, ${pct(s.needs(0.1))} for 10%, and ${pct(s.needs(0.11))} for 11%. Growth after that is 3%. ${s.unknownPay ? "What it pays in shares isn't known here, so it isn't counted" : "Pay in shares counts as a cost"}, and what stays of sales moves from ${pct(s.now)} now to ${pct(s.later)}${more.margin === undefined ? ", the average of the last three years, so that one very good or bad year doesn't decide" : ", your assumption"}. It's a sum with assumptions and not a forecast, so name them. ${more.margin === undefined ? "" : "It answers “what if” for this one company, and has no place in a table with others. "}To compare several companies, use compare_prices: it does the same for all of them.`,
    await signsText(x), OUTSIDE,
  ].filter(Boolean).join("\n\n");
}

const own = (w: any): Own => ({ ...(Number(w?.shares_in_millions) > 0 ? { shares: Number(w.shares_in_millions) * 1e6 } : {}), ...(Number(w?.debt_in_millions) >= 0 ? { debt: Number(w.debt_in_millions) * 1e6 } : {}) });
async function compareText(input: any): Promise<string> {
  const all = await companies(), asked = [input.companies ?? []].flat().slice(0, 15), missing: string[] = [], notes: string[] = [];
  if (!asked.length) throw new Refused("Name the companies, each with today's price.");
  const rows = await Promise.all(asked.map(async (w: any) => {
    try {
      const x = pick(all, w?.company), n = await factsOf(x), s = sums(n, Number(w?.price), own(w));
      if (n.currency !== "USD") notes.push(`${x.name} reports in ${n.currency}, so its price has to be in ${n.currency} for one ordinary share.`);
      if (s.unknownPay) notes.push(`${x.name}: what it pays in shares isn't known here, so its needed growth is a little too low.`);
      if (s.now === undefined) notes.push(`${x.name}: what it invests isn't reported under a name the app knows, so there is no free cash flow. Take it from the cash flow statement.`);
      else if (s.hidden) notes.push(`${x.name}: ${HIDDEN}`);
      else if (s.needs(0.09) === undefined) notes.push(`${x.name}: too little stays of sales to work out what the price needs.`);
      return { at: s.needs(0.11) ?? Infinity, line: `| [${title(x)}](${filingUrl(x.cik, s.t.accn)}) | ${mio(s.value)} | ${pct(s.now)} | ${pct(s.later)} | ${pct(s.needs(0.09))} | ${pct(s.needs(0.11))} | ${pct(s.needs(0.09, s.now))} | ${pct(s.past(5))} | ${pct(s.past(10))} | ${pct(s.lately)} |` };
    } catch (e) { missing.push(`${w?.company}: ${e instanceof Error ? e.message : "It didn't work."}`); return undefined; }
  }));
  const found = rows.filter((r) => r !== undefined).sort((a, b) => a.at - b.at);
  return [
    found.length ? ["The app did these sums the same way for every company. Copy the numbers as they are, never work them out by hand, and never mix them with sums made in another way.", ["| Company, newest report | Value of all shares, millions | Stays of sales now | Stays on average, 3 years | Price needs, for 9% a year | Price needs, for 11% a year | For 9%, if as much stays as now | Sales grew a year, 5 years | Sales grew a year, 10 years | Newest quarter, over a year |", "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |", ...found.map((r) => r.line)].join("\n"),
      `"Stays of sales" is free cash flow after pay in shares. "Price needs" is how much sales have to grow each year for ten years, and 3% after that, so that somebody who buys today earns 9% or 11% a year. Debt is added to the price and cash taken off, and what stays of sales moves from now to the three-year average. The column behind that shows how much depends on it. Judge every company by the same column, and never choose another assumption for one of them. If you think that one is judged too hard or too kindly, leave its number and say so in a sentence. It's a sum with assumptions and not a forecast.`].join("\n\n") : "",
    notes.join("\n"), missing.length ? `Not in the table:\n${missing.map((m) => `- ${m}`).join("\n")}` : "", OUTSIDE,
  ].filter(Boolean).join("\n\n");
}

// ---- Finding companies by their numbers

const FIELDS: Record<string, [from: number, to: number][]> = {
  technology: [[3570, 3579], [3660, 3679], [3820, 3829], [7370, 7379]], energy: [[1200, 1399], [2900, 2999], [3533, 3533], [4900, 4991], [5170, 5172]], healthcare: [[2830, 2836], [3840, 3851], [5120, 5122], [6324, 6324], [8000, 8099], [8731, 8731]],
  finance: [[6000, 6323], [6325, 6499], [6700, 6799]], consumer: [[2000, 2399], [2840, 2844], [3140, 3149], [3630, 3639], [3711, 3716], [5200, 5999], [7000, 7299], [7800, 7999]], industry: [[1000, 1199], [1400, 1799], [2400, 2829], [2850, 2899], [3000, 3139], [3200, 3532], [3534, 3569], [3580, 3629], [3720, 3819], [4000, 4799]], property: [[6500, 6599], [6798, 6798]],
};
const frame = async (tag: string, year: number): Promise<Map<number, number>> => {
  try { return new Map(((await json(`https://data.sec.gov/api/xbrl/frames/us-gaap/${tag}/USD/CY${year}.json`, 72)).data as { cik: number; val: number }[]).map((x) => [x.cik, x.val])); } catch { return new Map(); }
};
const largest = (maps: Map<number, number>[]) => { const all = new Map<number, number>(); for (const m of maps) for (const [k, v] of m) all.set(k, Math.max(v, all.get(k) ?? -Infinity)); return all; };
const doing = async (cik: number) => { const s = await json(`https://data.sec.gov/submissions/${padded(cik)}.json`, 24); return { sic: Number(s.sic) || 0, field: String(s.sicDescription ?? ""), ticker: String(s.tickers?.[0] ?? "") }; };
const SORTS = ["growth", "growth_3y", "operating_margin", "cash_margin", "sales"] as const;

async function findText(input: any): Promise<string> {
  const field = String(input.field ?? "").toLowerCase(), wanted = FIELDS[field];
  if (field && !wanted) throw new Refused(`Choose one field: ${Object.keys(FIELDS).join(", ")}.`);
  const all = await companies(), sales = (y: number) => Promise.all(["Revenues", "RevenueFromContractWithCustomerExcludingAssessedTax"].map((t) => frame(t, y))).then(largest);
  // The last year for which most companies have reported.
  let year = Number(input.year) || new Date().getUTCFullYear() - 1, now = await sales(year);
  if (now.size < 2000 && !input.year) now = await sales(--year);
  const [one, three, operating, flow, invested] = await Promise.all([sales(year - 1), sales(year - 3), frame("OperatingIncomeLoss", year), frame("NetCashProvidedByUsedInOperatingActivities", year), Promise.all([...MEASURES.invested.gaap, ...MEASURES.wells.gaap, ...MEASURES.otherInvested.gaap].map((t) => frame(t, year)))]);
  const [plants, assets, wellsA, wellsB, other] = invested;
  const [spent, drilled] = [largest([plants, assets]), largest([wellsA, wellsB])], put = (cik: number) => investedOf(spent.get(cik), drilled.get(cik), other.get(cik));
  const seen = new Set<number>();
  const rows = all.filter((x) => !seen.has(x.cik) && seen.add(x.cik)).flatMap((x) => {
    const s = now.get(x.cik);
    if (!s || s < (Number(input.min_sales) || 500) * 1e6 || s > (Number(input.max_sales) || Infinity) * 1e6) return [];
    const cash = flow.has(x.cik) && put(x.cik) !== undefined ? flow.get(x.cik)! - put(x.cik)! : undefined;
    return [{ x, sales: s, growth: growth(s, one.get(x.cik)), growth_3y: yearly(s, three.get(x.cik), 3), operating_margin: share(operating.get(x.cik), s), cash_margin: share(cash, s) }];
  }).filter((r) => ([["min_growth", "growth"], ["min_growth_3y", "growth_3y"], ["min_operating_margin", "operating_margin"], ["min_cash_margin", "cash_margin"]] as const).every(([limit, k]) => input[limit] === undefined || (r[k] !== undefined && r[k]! * 100 >= Number(input[limit]))));
  const by = SORTS.find((s) => s === input.sort) ?? "growth_3y";
  rows.sort((a, b) => (b[by] ?? -Infinity) - (a[by] ?? -Infinity));
  // What a company does is only known one by one, so the best ones are asked first, up to a limit.
  const many = Math.min(Number(input.limit) || 25, 40), out: string[] = [];
  let asked = 0;
  for (const r of rows) {
    if (out.length >= many || asked >= (wanted ? 250 : many)) break;
    asked++;
    const { sic, field: does, ticker } = await doing(r.x.cik).catch(() => ({ sic: 0, field: "", ticker: "" }));
    if (!r.x.ticker && !ticker) continue; // It reports, but nobody can buy it on an exchange.
    if (wanted && !wanted.some(([a, b]) => sic >= a && sic <= b)) continue;
    out.push(`| ${r.x.ticker || ticker} | ${r.x.name} | ${does.toLowerCase()} | ${mio(r.sales)} | ${pct(r.growth)} | ${pct(r.growth_3y)} | ${pct(r.operating_margin)} | ${pct(r.cash_margin)} |`);
  }
  if (!out.length) return "No company fits. Ask for less, or leave the field out.";
  return [`${rows.length} companies pass the numbers${wanted ? `, before looking at the field. These are the first ${out.length} in ${field}, sorted by ${by}` : `. These are the first ${out.length}, sorted by ${by}`}. Year ${year}, from reports to the SEC ([source](https://data.sec.gov/api/xbrl/frames/us-gaap/Revenues/USD/CY${year}.json)). Sales in USD millions.`,
    "| Ticker | Company | What it does | Sales | Growth, 1 year | Growth a year, 3 years | Operating margin | Free cash flow of sales |\n| --- | --- | --- | --- | --- | --- | --- | --- |", ...out,
    "\nThis is a list to start from. Sales can jump because a company bought another one. Companies from abroad that report in another form are missing. Look at the newest quarters with company_numbers before you say anything about one of them."].join("\n");
}

// ---- Reading a report

/** The text of a report, without the code around it. */
export function textOf(html: string): string {
  return html.replace(/<ix:header[\s\S]*?<\/ix:header>/gi, " ").replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, " ").replace(/<\/t[dh]>/gi, " ").replace(/<(br|\/p|\/div|\/tr|\/h\d|\/li)\b[^>]*>/gi, "\n").replace(/<[^>]*>/g, "")
    .replace(/&nbsp;|&#160;|&#xa0;/gi, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(+n, 0x10ffff))).replace(/&(rsquo|lsquo);/g, "'").replace(/&(rdquo|ldquo|quot);/g, "\"").replace(/&(m|n)dash;/g, "-")
    .replace(/[ \t\u00a0]+/g, " ").replace(/ ?\n[ \n]*/g, "\n").trim();
}
/** The parts of a long text that talk about something: the paragraphs with the most of the words, in the order of the text. */
export function partsAbout(text: string, about: string, most = 9000): string {
  const wanted = [...new Set(about.toLowerCase().match(/[\p{L}\d]{3,}/gu) ?? [])];
  if (!wanted.length) return text.slice(0, most);
  const blocks: string[] = [];
  for (const line of text.split("\n")) { if (blocks.length && blocks.at(-1)!.length + line.length < 900) blocks[blocks.length - 1] += `\n${line}`; else blocks.push(line.slice(0, 2500)); }
  const lower = blocks.map((b) => b.toLowerCase());
  // A word that is everywhere in the report says little.
  const weight = wanted.map((w) => { const n = lower.filter((b) => b.includes(w)).length; return n ? Math.log(1 + blocks.length / n) : 0; });
  const scored = blocks.map((b, i) => ({ i, b, score: wanted.reduce((s, w, k) => s + (lower[i].includes(w) ? weight[k] : 0), 0) })).filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
  const chosen: typeof scored = [];
  let room = most;
  for (const x of scored) { if (x.b.length > room) continue; chosen.push(x); room -= x.b.length; if (room < 300) break; }
  return chosen.sort((a, b) => a.i - b.i).map((x) => x.b).join("\n[…]\n") || "Nothing in this report uses these words.";
}
const KINDS: Record<string, RegExp> = { annual: /^(10-K|20-F|40-F)/, quarterly: /^(10-Q|6-K)/, events: /^(8-K|6-K)/ };

async function filingsText(x: Listed, kind: string): Promise<string> {
  const r = (await json(`https://data.sec.gov/submissions/${padded(x.cik)}.json`, 2)).filings?.recent ?? {};
  const rows = (r.form ?? []).map((form: string, i: number) => ({ form, filed: r.filingDate[i], to: r.reportDate[i], accn: r.accessionNumber[i], doc: r.primaryDocument[i], items: r.items?.[i] ?? "" }))
    .filter((f: any) => (KINDS[kind] ?? /^(10-[KQ]|20-F|40-F|6-K|8-K)/).test(f.form)).slice(0, kind === "events" ? 15 : 10);
  if (!rows.length) return "The SEC has no reports of this kind for this company.";
  return `Reports of ${title(x)} to the SEC, the newest first. In 8-K reports, item 2.02 means results, 1.01 a contract, 2.01 a purchase or sale, 5.02 a change at the top, 1.05 a security breach.\n${rows.map((f: any) => `- ${f.form}, filed ${f.filed}${f.to ? `, for ${f.to}` : ""}${f.items ? `, items ${f.items}` : ""}: ${filingUrl(x.cik, f.accn, f.doc)}`).join("\n")}`;
}

// ---- What employees get

const text = { type: "string" }, number = { type: "number" };
const form = (properties: Record<string, object>, required: string[] = []) => ({ type: "object", properties, required, additionalProperties: false });
const KNOWN = { shares_in_millions: { ...number, description: "All kinds of shares together. Only if the app said that the number is missing." }, debt_in_millions: { ...number, description: "All debt. Only if the app said that debt is missing." } };
const TOOLS: { name: string; about: string; description: string; inputSchema: Record<string, unknown>; run: (input: any) => Promise<string> }[] = [
  { name: "company_numbers", about: "Sales, margins, profit, cash, debt and shares by year and quarter", description: "Official numbers of up to four companies listed in the United States, by year and by quarter, with margins and growth already worked out and a link to each report. Always start here for numbers of a company, instead of the web.",
    inputSchema: form({ companies: { type: "array", items: text, description: "Full names, such as Microsoft Corporation, or tickers." }, years: { ...number, description: "How many years, up to 12. 5 if left out." }, quarters: { ...number, description: "How many quarters, up to 12. 6 if left out." } }, ["companies"]),
    async run({ companies: wanted, years = 5, quarters = 6 }) {
      const all = await companies(), list = [wanted ?? []].flat().slice(0, 4);
      if (!list.length) throw new Refused("Name at least one company.");
      // A long answer gets cut at the end, and then the last company would be missing. So with several, each gets fewer rows.
      const fits = (many: number) => Math.min(Number(many) || 0, list.length > 3 ? 4 : list.length > 2 ? 7 : 12);
      const parts = await Promise.all(list.map(async (w: unknown) => {
        try {
          const x = pick(all, w), n = await factsOf(x);
          if (!n.years.length && !n.quarters.length) return `${x.name}: the SEC has no numbers in a form the app can read.`;
          const table = (name: string, l: Period[], many: number) => (l.length && many > 0 ? `${name}\n${tableOf(x.cik, n, l, Math.min(many, 12))}` : "");
          const newest = [n.years[0]?.end ?? "", n.quarters[0]?.end ?? ""].sort().at(-1)!, old = Date.now() - Date.parse(newest) > 200 * DAY;
          const past = (k: number) => pct(yearly(n.years[0]?.v.sales, yearBefore(n.years, n.years[0], k)?.v.sales, k));
          return [`${title(x)}${old ? `. Careful: the newest numbers here are from ${newest}. Find newer ones in its reports or on its own website` : ""}`, n.years[0] ? `Sales grew a year, to ${n.years[0].end}: ${[3, 5, 10].map((k) => `${past(k)} over ${k} years`).join(", ")}. Use these, and don't work out growth by hand.` : "", table("Years", n.years, fits(years)), table("Single quarters", n.quarters, fits(quarters)), await signsText(x)].filter(Boolean).join("\n\n");
        } catch (e) { return `${w}: ${e instanceof Error ? e.message : "It didn't work."}`; }
      }));
      return `${parts.join("\n\n---\n\n")}\n\nFree cash flow is cash from operations without spending on buildings and equipment. "–" means the company didn't report it under a name the app knows, and not zero. Numbers of shares from before a split can't be compared with later ones.`;
    } },
  { name: "what_the_price_assumes", about: "What growth today's share price needs to make sense", description: "Tells how expensive a share is, and which yearly growth of sales its price needs over ten years, compared with what the company did in the past. Find today's price on the web first.",
    inputSchema: form({ company: text, price: { ...number, description: "Price of one share, in the currency of the company's reports." }, margin_in_ten_years: { ...number, description: "The part of sales that you think stays as free cash flow in ten years, after pay in shares, in percent. Leave it out for the average of the last three years." }, ...KNOWN }, ["company", "price"]),
    run: async ({ company, price, margin_in_ten_years, ...known }) => priceText(pick(await companies(), company), Number(price), { ...(margin_in_ten_years === undefined ? {} : { margin: Number(margin_in_ten_years) / 100 }), ...own(known) }) },
  { name: "compare_prices", about: "One table that tests the prices of up to 15 companies in the same way", description: "Whenever two or more companies are compared by price, use this and nothing else. It gives a finished table: what stays of sales as cash, the growth each price needs for a return of 9% and 11%, and how fast sales really grew. Find today's prices on the web first, then ask once for all companies.",
    inputSchema: form({ companies: { type: "array", items: form({ company: text, price: { ...number, description: "Price of one share, in the currency of the company's reports." }, ...KNOWN }, ["company", "price"]) } }, ["companies"]), run: compareText },
  { name: "find_companies", about: "Find companies by growth, margins and field, also the ones nobody talks about", description: "Goes through all companies that report to the SEC and lists those with certain numbers. Good for finding candidates that aren't famous. Limits are in percent, and sales in USD millions. Can take half a minute.",
    inputSchema: form({ field: { ...text, enum: Object.keys(FIELDS) }, min_sales: { ...number, description: "500 if left out." }, max_sales: number, min_growth: number, min_growth_3y: { ...number, description: "Growth a year over three years." }, min_operating_margin: number, min_cash_margin: number, sort: { ...text, enum: SORTS }, limit: number, year: number }), run: findText },
  { name: "list_reports", about: "The latest annual and quarterly reports and announcements, with links", description: "Lists the newest reports of a company with their dates and links. Then use read_report to see what is in one.",
    inputSchema: form({ company: text, kind: { ...text, enum: Object.keys(KINDS) } }, ["company"]), run: async ({ company, kind }) => filingsText(pick(await companies(), company), String(kind ?? "")) },
  { name: "read_report", about: "What a report says about one subject", description: "Reads one report and gives back the parts about your subject. Use the words the company itself would use, such as \"customers accounted for more than 10% revenue concentration\". Read it again with other words for another subject.",
    inputSchema: form({ url: { ...text, description: "A link from list_reports." }, about: { ...text, description: "Five to ten words that would be in that part." } }, ["url", "about"]),
    run: async ({ url, about }) => partsAbout(textOf(await get(String(url), 72)), String(about ?? "")) },
];

/** Without an address to write to, the SEC doesn't open the reports themselves. */
const usable = () => TOOLS.filter((t) => known() || t.name !== "read_report");

export const sec: ToolSource = {
  look: async (secret) => { knock(secret); try { await companies(); } catch (e) { throw trouble("The SEC didn't let the app in.", e instanceof Error ? e.message : ""); } return usable().map(({ name, about }): Lookup => ({ name, about, on: true })); },
  open: async (secret, connection) => {
    knock(secret);
    const tools = usable().filter((t) => connection.tools.find((x) => x.name === t.name)?.on ?? connection.tools.some((x) => x.on)) /* what came with a newer version of the app is on */;
    return {
      id: connection.id, name: connection.name, open: true, tools: tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
      async call(name, input) {
        const t = tools.find((t) => t.name === name);
        if (!t) throw new Refused("This isn't switched on.");
        return cut(await t.run(input), LETTERS);
      },
      close: async () => {},
    };
  },
};
/** Where answers are kept, so tests can bring their own. */
export const SEC_FOLDER = kept;
export const SEC_LOOKUPS = TOOLS.map(({ name, about }): Lookup => ({ name, about, on: true }));
