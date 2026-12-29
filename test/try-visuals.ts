// Lets the example's designer make the visuals for one brief with the real AI, and saves them as pictures. It costs money, up to the limit you give.
// Run it with: npx tsx test/try-visuals.ts <folder for the results> <limit in US$> "<brief>"
import { cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { photosIn, pageOf } from "../shared/visual.ts";
import { agent } from "../server/agent.ts";
import { Folder } from "../server/folder.ts";
import { Office } from "../server/office.ts";
import { canPhoto, dataUrl, see, typeOf } from "../server/studio.ts";

const [out, limit, brief] = process.argv.slice(2);
if (!out || !(Number(limit) > 0) || !brief) throw new Error("Give a folder for the results, a limit in US$ and the brief.");
if (existsSync(".env")) process.loadEnvFile(".env");
const from = Date.now(), dir = join(out, "company");
mkdirSync(out, { recursive: true });
cpSync("examples/marketing-agency", dir, { recursive: true });
const folder = new Folder(dir), files = folder.read();
const [path, job] = Object.entries(files).filter(([p]) => p.startsWith("jobs/")).map(([p, t]) => [p, JSON.parse(t)] as const).find(([, j]) => j.employee === "iris")!;
folder.write(path, { ...job, maxCostUsd: Number(limit) });
folder.write("company.json", { ...JSON.parse(files["company.json"]), dailyLimitUsd: Number(limit) + 1 });
const o = new Office(dir, agent);
o.do({ type: "run", job: path.slice(5, -5), request: brief });
await o.quiet();
const r = o.company().runs.at(-1)!;
writeFileSync(join(out, "work.md"), r.draft ?? r.error ?? "Nothing came back.");
writeFileSync(join(out, "steps.md"), r.activity.map((a) => `- ${a.text}`).join("\n"));
for (const [i, v] of (r.visuals ?? []).entries()) {
  const photos = Object.fromEntries(photosIn(v.html).flatMap((id) => { const b = folder.photo(id); if (b) writeFileSync(join(out, `photo-${id}.${typeOf(b).slice(6)}`), b); return b ? [[id, dataUrl(b)]] : []; }));
  writeFileSync(join(out, `visual-${i + 1}.html`), pageOf(v, photos));
  const png = await see(pageOf(v, photos), v.width, v.height);
  if (png) writeFileSync(join(out, `visual-${i + 1}.png`), png);
}
console.log(`${r.status}${r.error ? `, ${r.error}` : ""}. ${r.visuals?.length ?? 0} visuals, US$${r.costs.map((x) => x.usd.toFixed(3)).join(" + ")}, ${((Date.now() - from) / 60_000).toFixed(1)} minutes, photos ${canPhoto() ? "on" : "off"}.`);
process.exit(0);
