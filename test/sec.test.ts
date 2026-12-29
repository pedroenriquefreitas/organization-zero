// Official numbers: what companies report, turned into years, quarters and sums.
import assert from "node:assert/strict";
import { test } from "node:test";
import { sums, investedOf, lastYear, usualMargin, neededGrowth, numbersFrom, partsAbout, pick, tableOf, signsIn, textOf, worth } from "../server/sec.ts";
import { closedPage } from "../server/desk.ts";

const fact = (start: string | undefined, end: string, val: number, form = "10-Q", filed = end) => ({ ...(start ? { start } : {}), end, val, form, filed, accn: "0000000001-26-000001" });
const usd = (...list: object[]) => ({ units: { USD: list } });
const FACTS = { "us-gaap": {
  Assets: usd(fact(undefined, "2025-12-31", 1)),
  Revenues: usd(fact("2024-01-01", "2024-12-31", 800e6, "10-K"), fact("2025-01-01", "2025-12-31", 990e6, "10-K"), fact("2025-01-01", "2025-12-31", 1000e6, "10-K", "2026-06-01"), fact("2025-01-01", "2025-12-31", 1e9, "DEF 14A", "2026-07-01"), fact("2024-10-01", "2025-09-30", 950e6),
    fact("2025-01-01", "2025-03-31", 200e6), fact("2025-04-01", "2025-06-30", 220e6), fact("2025-07-01", "2025-09-30", 260e6)),
  RevenueFromContractWithCustomerExcludingAssessedTax: usd(fact("2025-01-01", "2025-12-31", 700e6, "10-K")),
  NetCashProvidedByUsedInOperatingActivities: usd(fact("2025-01-01", "2025-03-31", 50e6), fact("2025-01-01", "2025-06-30", 110e6), fact("2025-01-01", "2025-09-30", 190e6), fact("2025-01-01", "2025-12-31", 300e6, "10-K")),
  PaymentsToAcquirePropertyPlantAndEquipment: usd(fact("2025-01-01", "2025-12-31", 100e6, "10-K")),
  CashAndCashEquivalentsAtCarryingValue: usd(fact(undefined, "2025-12-31", 80e6, "10-K")),
} };

test("years and quarters come out of what a company reported, corrected, and without mixing up names", () => {
  const n = numbersFrom(FACTS);
  assert.deepEqual(n.years.map((y) => [y.end, y.v.sales]), [["2025-12-31", 1000e6], ["2024-12-31", 800e6]], "the corrected number counts, and twelve months to September aren't a year");
  assert.deepEqual(n.quarters.map((q) => [q.end, q.v.sales! / 1e6, q.v.fromOperations! / 1e6]), [["2025-12-31", 320, 110], ["2025-09-30", 260, 80], ["2025-06-30", 220, 60], ["2025-03-31", 200, 50]], "what is only reported since January is split into quarters");
  const table = tableOf(7, n, n.years, 5);
  assert.match(table, /\| 2025-12-31 \| 1,000 \| 25\.0% \| 200 \| 20\.0% \| 80 \| \[filing\]\(https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/7\/000000000126000001\//);
  assert.doesNotMatch(table, /Inventory|Debt/, "columns without a number are left out");
  assert.equal(lastYear(n)!.v.sales, 1000e6);
  const { PaymentsToAcquirePropertyPlantAndEquipment: _, ...rest } = FACTS["us-gaap"];
  assert.doesNotMatch(tableOf(7, numbersFrom({ "us-gaap": rest }), numbersFrom({ "us-gaap": rest }).years, 5), /Free cash flow/, "without what was invested, nobody knows the free cash flow");
});
test("money put into oil wells counts, and the small rest alone never stands for everything", () => {
  const { PaymentsToAcquirePropertyPlantAndEquipment: _, ...rest } = FACTS["us-gaap"];
  const year = (v: number) => usd(fact("2025-01-01", "2025-12-31", v, "10-K"));
  const of = (more: object) => numbersFrom({ "us-gaap": { ...rest, ...more } }).years[0].v.invested;
  assert.equal(of({ PaymentsToAcquireOtherPropertyPlantAndEquipment: year(90e6), OilAndGasRevenue: year(1) }), undefined);
  assert.equal(of({ PaymentsToAcquireOtherPropertyPlantAndEquipment: year(90e6) }), 90e6, "without oil, some put everything there");
  assert.equal(of({ PaymentsToAcquireOilAndGasPropertyAndEquipment: year(90e6), PaymentsToAcquireOtherPropertyPlantAndEquipment: year(9e6) }), 99e6);
  assert.equal(of({ PaymentsToAcquireProductiveAssets: year(95e6), PaymentsToAcquireOilAndGasPropertyAndEquipment: year(90e6) }), 95e6, "the total isn't added to its part");
  assert.equal(investedOf(5e6, 90e6), 95e6);
  assert.equal(usualMargin({ currency: "USD", quarters: [], years: [0.25, 0.5, 0.75].map((m) => ({ start: "", end: "", accn: "", v: { sales: 100, fromOperations: m * 100 + 10, invested: 5, paidInShares: 5 } })) }), 0.5);
});
test("one price test for everybody: nothing missing passes for zero, and a quarter under another name is found", () => {
  const { PaymentsToAcquirePropertyPlantAndEquipment: _, ...rest } = FACTS["us-gaap"];
  const n = numbersFrom({ "us-gaap": { ...rest, PaymentsToAcquireProductiveAssets: usd(fact("2025-01-01", "2025-12-31", 100e6, "10-K")), PaymentsToAcquirePropertyPlantAndEquipment: usd(fact("2025-01-01", "2025-03-31", 20e6), fact("2025-04-01", "2025-06-30", 20e6), fact("2025-07-01", "2025-09-30", 20e6)) } });
  assert.equal(n.quarters[0].v.invested, 40e6);
  assert.throws(() => sums(n, 10), /shares_in_millions/);
  const s = sums(n, 10, { shares: 300e6 });
  assert.deepEqual([s.value, s.whole, s.all, s.hidden, s.unknownPay], [3000e6, 2920e6, 0.2, false, true]);
  assert.ok(s.needs(0.11)! > s.needs(0.09)!);
  const owing = numbersFrom({ "us-gaap": { ...FACTS["us-gaap"], InterestExpense: usd(fact("2025-01-01", "2025-12-31", 90e6, "10-K")) } });
  assert.equal(sums(owing, 10, { shares: 300e6 }).needs(0.09), undefined, "interest without a debt means that the debt is missing");
  assert.ok(sums(owing, 10, { shares: 300e6, debt: 1200e6 }).needs(0.09)! > s.needs(0.09)!);
});
test("what a price assumes: the sum goes both ways, and says when it can't be done", () => {
  const value = worth(1000, 0.2, 0.25, 0.12, 0.09, 0.03);
  assert.ok(Math.abs(neededGrowth(value, 1000, 0.2, 0.25)! - 0.12) < 1e-6);
  assert.ok(neededGrowth(value * 1.5, 1000, 0.2, 0.25)! > 0.12);
  assert.equal(neededGrowth(value, 1000, -0.1, -0.1), undefined);
});
test("companies by ticker or name, and the right part of a long report", () => {
  const all = [{ cik: 1, ticker: "MSFT", name: "MICROSOFT CORP" }, { cik: 2, ticker: "BRK-B", name: "Berkshire Hathaway Inc" }];
  assert.deepEqual([pick(all, "msft").cik, pick(all, "Microsoft").cik, pick(all, "BRK.B").cik], [1, 1, 2]);
  assert.throws(() => pick(all, "Padaria do Zé"), /isn't in the list/);
  const nameless = all.map((x) => ({ ...x, ticker: "" }));
  assert.equal(pick(nameless, "Microsoft").cik, 1, "without an email address there are only names");
  assert.throws(() => pick(nameless, "QQQQZ"), /full name/);
  assert.throws(() => pick(nameless, ""), /isn't in the list/);
  const text = textOf(`<html><head><style>x{}</style></head><body><p>Weather &amp; sales were fine.</p>${"<p>Nothing to see here at all in this part.</p>".repeat(60)}<div>One customer accounted for 31% of revenue.</div></body></html>`);
  assert.ok(text.startsWith("Weather & sales were fine."));
  assert.match(partsAbout(text, "customer accounted revenue"), /31% of revenue/);
  assert.ok(partsAbout(text, "customer accounted revenue").length < 2500);
  assert.match(partsAbout(text, "volcano"), /Nothing in this report/);
});

test("Warning signs come from the kind of paper, and only from the time asked for", () => {
  const recent = { form: ["8-K", "NT 10-Q", "8-K", "10-K", "8-K", "10-K/A"], filingDate: ["2026-12-01", "2026-11-20", "2026-10-01", "2026-03-01", "2024-01-01", "2026-04-01"], items: ["5.02,9.01", "", "4.02,9.01", "", "4.02", ""], accessionNumber: ["a", "b", "c", "d", "e", "f"] };
  assert.deepEqual(signsIn(recent, "2026-01-01").map((s) => s.accn), ["a", "b", "c", "f"]);
  assert.deepEqual(signsIn({ ...recent, filingDate: recent.filingDate.map((d) => d.replace("2026-12-01", "2026-02-01")) }, "2026-01-01").map((s) => s.accn), ["b", "c", "f"], "an old change at the top is no sign");
  assert.deepEqual(signsIn(undefined, "2026-01-01"), []);
});
test("a website's no counts, and the SEC's papers have their own way", () => {
  const kit = { tools: [{ name: "read_report" }] } as any;
  for (const u of ["https://r.jina.ai/https://www.sec.gov/x", "https://archive.ph/abc"]) assert.match(closedPage(u)!, /way|no counts/);
  assert.match(closedPage("https://www.sec.gov/Archives/x.htm")!, /hasn't added one/);
  assert.match(closedPage("https://data.sec.gov/x", [kit])!, /read_report/);
  for (const u of ["https://notsec.gov.example.com/", "https://investor.nvidia.com/news", "nonsense"]) assert.equal(closedPage(u), undefined);
});
