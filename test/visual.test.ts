// Pictures for campaigns: kept apart from the text, and closed in.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pageOf, photosIn, takeVisuals } from "../shared/visual.ts";
import { honest } from "../shared/report.ts";
import { answerSchema, agent } from "../server/agent.ts";
import { Folder } from "../server/folder.ts";
import { see, studio } from "../server/studio.ts";
import { pretendClaude, use } from "./pretend.ts";

test("a drawing becomes one line in the text, and comes back for whoever changes it", () => {
  const work = "Idea one\n\n```visual 1080x1350 The [last] loaf\n<style>p{color:red}</style>\n<p>$& Gone by nine</p>\n```\n\nThe text\n\n```visual 99999x628\n<p>Two</p>\n```\n\n```js\nleft alone\n```";
  let n = 0;
  const { text, visuals } = takeVisuals(work, () => `v${++n}`);
  assert.deepEqual(visuals.map((v) => [v.id, v.title, v.width, v.height]), [["v1", "The last loaf", 1080, 1350]], "a size with too many digits isn't a picture");
  assert.match(text, /^Idea one\n+!\[The last loaf, 1080 × 1350\]\(visual:v1\)\n+The text/);
  assert.match(text, /```js\nleft alone/);
  assert.equal(honest(text, "").text.includes("(visual:v1)"), true, "the line survives the check for made-up links");
});
test("a drawing can't load or run anything", () => {
  assert.match(pageOf({ id: "a", title: "A", width: 10, height: 10, html: "<p>x</p>" }), /default-src 'none'; style-src 'unsafe-inline'; img-src data:"/);
});

test("photos are put in only when somebody looks, and nothing can lead out of the picture", () => {
  const html = `<meta http-equiv="refresh" content="0;url=https://example.com"><img src="photo:0a1b2c3d"><i style="background:url(photo:ffffffff)">`;
  assert.deepEqual(photosIn(html), ["0a1b2c3d", "ffffffff"]);
  const page = pageOf({ id: "a", title: "A", width: 10, height: 10, html }, { "0a1b2c3d": "data:image/png;base64,AA" });
  assert.match(page, /<img src="data:image\/png;base64,AA"><i style="background:url\(data:,\)">/);
  assert.doesNotMatch(page, /refresh/);
});

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const place = (t: { after: (f: () => void) => void }) => { const dir = mkdtempSync(join(tmpdir(), "oz-studio-")); t.after(() => rmSync(dir, { recursive: true, force: true })); return new Folder(dir); };
const answer = (x: unknown) => x as { text: string; images?: { data: string }[] };

test("a designer draws, looks, corrects, and gets photos within the limit", async (t) => {
  const asked: any[] = [], before = { ...process.env };
  const shop = createServer(async (req, res) => { let s = ""; for await (const x of req) s += x; asked.push({ ...JSON.parse(s), url: req.url, key: req.headers.authorization }); res.end(JSON.stringify({ data: [{ b64_json: PNG.toString("base64") }], usage: { cost: 0.04 } })); });
  await new Promise<void>((ok) => shop.listen(0, "127.0.0.1", ok));
  t.after(() => { process.env = before; shop.close(); });
  delete process.env.OPENROUTER_API_KEY;
  assert.deepEqual(studio({ folder: place(t), old: [], maxUsd: 1, say: () => {} }).tools.map((x) => x.name), ["draw", "see"], "without a key nobody is offered a photo");
  process.env.OPENROUTER_API_KEY = "sk-or-test"; process.env.OPENROUTER_BASE_URL = `http://127.0.0.1:${(shop.address() as AddressInfo).port}/api/v1`;
  const seen: string[] = [], said: string[] = [], folder = place(t);
  const s = studio({ folder, old: [{ id: "00000001", title: "Old", width: 500, height: 500, html: "<p>old</p>" }], maxUsd: 0.07, say: (x) => said.push(x), look: async (html) => { seen.push(html); return PNG; } });
  const photo = answer(await s.call("photo", { what: "Bread at dawn. No text.", shape: "4:5" }));
  assert.deepEqual([asked[0].model, asked[0].input_references], ["openai/gpt-image-2.5-flare", undefined]);
  assert.equal(photo.images?.length, 1);
  assert.deepEqual([asked[0].url, asked[0].key, asked[0].aspect_ratio], ["/api/v1/images", "Bearer sk-or-test", "4:5"]);
  const id = photo.text.match(/photo:([0-9a-f]{8})/)![1];
  const first = answer(await s.call("draw", { name: "Dawn", width: 1080, height: 1350, html: `<img src="photo:${id}"><h1>Early</h1>` }));
  assert.match(first.text, /!\[Dawn, 1080 × 1350\]\(visual:[0-9a-f]{8}\)/);
  assert.match(seen[0], /<img src="data:image\/png;base64,/);
  const pic = first.text.match(/visual:([0-9a-f]{8})/)![1];
  await s.call("draw", { picture: pic, change: [{ from: "Early", to: "Earlier $&" }] });
  await assert.rejects(s.call("draw", { picture: pic, change: [{ from: "nowhere", to: "x" }] }), /0 times/);
  await s.call("draw", { picture: "visual:00000001", change: [{ from: "old", to: "new" }] });
  assert.deepEqual(s.drawn().map((v) => [v.id === pic, v.id === "00000001", v.html.replace(id, "ID")]), [[true, false, `<img src="photo:ID"><h1>Earlier $&</h1>`], [false, false, "<p>new</p>"]], "an older picture stays as it was");
  await s.call("photo", { what: "One more", shape: "odd", like: [`photo:${id}`, "photo:99999999"] });
  assert.match(asked[1].input_references.map((x: any) => x.image_url.url).join(), /^data:image\/png;base64,[^,]+$/);
  assert.equal(asked[1].aspect_ratio, "1:1");
  await assert.rejects(s.call("photo", { what: "Too many", shape: "1:1" }), /all the photos/);
  assert.equal(Math.round(s.spent() * 100), 8);
  assert.equal(answer(await s.call("see", { picture: `visual:${pic}` })).images?.length, 1);
  await assert.rejects(s.call("see", { picture: "visual:12345678" }), /no such picture/);
  assert.deepEqual(said.slice(0, 3), ["Having a photo made: Bread at dawn", "Drawing “Dawn”", "Changing “Dawn”"]);
  assert.equal(folder.photo("../../etc"), undefined);
});

test("Claude really gets to see the picture", async (t) => {
  let step = 0;
  const seen = await pretendClaude(t, () => (step++ === 0 ? use("t1", "mcp__studio__draw", { name: "One", width: 300, height: 300, html: "<p>x</p>" }) : use("t2", "StructuredOutput", { status: "done", question: "", work: "Done", needsYes: false, decisions: [], handoffs: [], sources: [], covered: "", sendBack: [], posts: [] })));
  const s = studio({ folder: place(t), old: [], maxUsd: 1, say: () => {}, look: async () => PNG });
  await agent({ system: "s", prompt: "p", schema: answerSchema, maxCostUsd: 1, effort: "low", offline: true, kits: { most: 2, list: [s] } });
  assert.equal(s.drawn().length, 1);
  assert.match(JSON.stringify(seen.at(-1).messages), /"type":"image","source":\{"type":"base64"/);
});

test("the hidden browser takes a picture of the right size", async (t) => {
  const png = await see(pageOf({ id: "a", title: "A", width: 640, height: 800, html: `<p>x</p>` }), 640, 800);
  if (!png) return t.skip("This computer has no Chrome.");
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [640, 800]);
});
