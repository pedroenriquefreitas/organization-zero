// Where a designer works: they draw a picture, see how it really looks, change it, and can have photos made for it.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pageOf, photosIn, visualLine, type Visual } from "../shared/visual.ts";
import type { Kit, Shown } from "./connections.ts";
import type { Folder } from "./folder.ts";

const newId = () => randomBytes(4).toString("hex");
const DRAWINGS = 14, PHOTOS = 8;

// ---- Seeing it

const BROWSERS = [
  process.env.CHROME_PATH ?? "",
  ...["Google Chrome", "Chromium", "Microsoft Edge", "Brave Browser"].map((n) => `/Applications/${n}.app/Contents/MacOS/${n}`),
  ...["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge"].map((n) => `/usr/bin/${n}`), "/opt/pw-browsers/chromium",
  ...[process.env.PROGRAMFILES, process.env["PROGRAMFILES(X86)"], process.env.LOCALAPPDATA].filter(Boolean).flatMap((p) => [`${p}\\Google\\Chrome\\Application\\chrome.exe`, `${p}\\Microsoft\\Edge\\Application\\msedge.exe`]),
];
/** Opens the picture in a hidden browser of its own, without internet and apart from the person's, and takes a photo of it. Undefined when this computer has no such browser. */
export async function see(html: string, width: number, height: number, signal?: AbortSignal): Promise<Buffer | undefined> {
  const browser = BROWSERS.find((b) => b && existsSync(b));
  if (!browser || signal?.aborted) return undefined;
  const dir = mkdtempSync(join(tmpdir(), "organization-zero-look-")), page = join(dir, "page.html"), out = join(dir, "page.png");
  try {
    writeFileSync(page, html);
    await new Promise<void>((ok) => {
      const p = spawn(browser, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-sync", "--use-mock-keychain", "--force-device-scale-factor=1",
        "--host-resolver-rules=MAP * ~NOTFOUND", ...(process.getuid?.() === 0 ? ["--no-sandbox"] : []), `--user-data-dir=${join(dir, "profile")}`, `--window-size=${width},${height}`, `--screenshot=${out}`, `file://${page}`], { stdio: "ignore", windowsHide: true });
      const end = () => { p.kill("SIGKILL"); ok(); };
      const slow = setTimeout(end, 25_000);
      signal?.addEventListener("abort", end, { once: true });
      p.on("error", () => ok()).on("exit", () => { clearTimeout(slow); signal?.removeEventListener("abort", end); ok(); });
    });
    return existsSync(out) ? readFileSync(out) : undefined;
  } catch { return undefined; } finally { try { rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); } catch { /* The system empties this folder by itself. */ } }
}

// ---- Photos

/** One address for the models of many companies. https://openrouter.ai/docs/guides/overview/multimodal/image-generation */
const PHOTO = { model: "openai/gpt-image-2.5-flare", quality: "medium", usd: 0.03 };
export const canPhoto = () => !!process.env.OPENROUTER_API_KEY;
const SHAPES = ["1:1", "4:5", "3:4", "9:16", "16:9", "3:2", "2:3"];

export async function makePhoto(what: string, shape: string, like: Buffer[] = [], signal?: AbortSignal): Promise<{ data: Buffer; type: string; usd: number }> {
  const own = process.env.OPENROUTER_IMAGE_MODEL;
  let res: Response;
  try {
    res = await fetch(`${process.env.OPENROUTER_BASE_URL ?? "https://openrouter.ai/api/v1"}/images`, {
      method: "POST", headers: { authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ ...(own ? { model: own } : { model: PHOTO.model, quality: PHOTO.quality }), ...(like.length ? { input_references: like.map((b) => ({ type: "image_url", image_url: { url: dataUrl(b) } })) } : {}), prompt: what, aspect_ratio: SHAPES.includes(shape) ? shape : "1:1", n: 1 }), signal: AbortSignal.any([AbortSignal.timeout(150_000), ...(signal ? [signal] : [])]),
    });
  } catch { throw new Error(signal?.aborted ? "Stopped." : "OpenRouter didn't answer. Go on without a photo, or try once more."); }
  const answer = await res.json().catch(() => ({})) as any;
  if (!res.ok) throw new Error(res.status === 401 ? "OpenRouter didn't accept the key. Go on without a photo, and tell the person to check the key in Settings." : res.status === 402 || res.status === 403 ? "The OpenRouter account has no credit left for this. Go on without a photo, and tell the person." : `No photo came back: ${String(answer?.error?.message ?? res.status).slice(0, 300)}`);
  const data = Buffer.from(String(answer?.data?.[0]?.b64_json ?? ""), "base64");
  const type = typeOf(data);
  if (!type) throw new Error("No photo came back. Describe it in another way, or go on without one.");
  return { data, type, usd: Number(answer.usage?.cost) || PHOTO.usd };
}
/** What a file really is, read from its first letters. */
export const typeOf = (b: Buffer): string => (b[0] === 0xff && b[1] === 0xd8 ? "image/jpeg" : b.subarray(1, 4).toString("latin1") === "PNG" ? "image/png" : b.subarray(8, 12).toString("latin1") === "WEBP" ? "image/webp" : "");
const dataUrl = (b: Buffer) => `data:${typeOf(b)};base64,${b.toString("base64")}`;
/** The photos of a picture, ready to be put in. */
export const photosFor = (folder: Folder, v: Visual): Record<string, string> => Object.fromEntries(photosIn(v.html).flatMap((id) => { const b = folder.photo(id); return b ? [[id, dataUrl(b)]] : []; }));

// ---- The tools

const text = (description: string) => ({ type: "string", description });
export type Studio = Kit & { /** What was drawn or changed in this piece of work. */ drawn: () => Visual[]; spent: () => number };

/** For whoever judges pictures and doesn't make any. */
export function viewer(folder: Folder, visuals: Visual[], say: (what: string) => void, signal?: AbortSignal, look = see): Kit {
  return { id: "studio", name: "Studio", open: true, own: true, tools: [SEE], close: async () => {}, call: async (_, input) => { const x = await seen(folder, visuals, String(input.picture ?? ""), look, signal); say(`“${x.text.split(",")[0]}”`); return x; } };
}
const SEE = { name: "see", description: "Shows you a picture from a line such as ![Name](visual:1a2b3c4d), or a photo such as photo:1a2b3c4d.", inputSchema: { type: "object", additionalProperties: false, properties: { picture: text("visual:… or photo:…") }, required: ["picture"] } };
async function seen(folder: Folder, visuals: Visual[], which: string, look: typeof see, signal?: AbortSignal): Promise<Shown> {
  const id = which.match(/[0-9a-f]{8}/)?.[0] ?? "", v = visuals.find((x) => x.id === id), photo = folder.photo(id);
  const png = v ? await look(pageOf(v, photosFor(folder, v)), v.width, v.height, signal) : photo;
  if (!png) throw new Error(v ? "This computer can't show pictures. Judge by the words around it." : "There is no such picture.");
  return { text: v ? `${v.title}, ${v.width} × ${v.height}` : `photo:${id}`, images: [{ data: png.toString("base64"), type: typeOf(png) }] };
}

export function studio(o: { folder: Folder; /** Pictures from before, which can be changed. */ old: Visual[]; maxUsd: number; signal?: AbortSignal; say: (step: string) => void; look?: typeof see }): Studio {
  const drawn = new Map<string, Visual>();
  let drawings = 0, photos = 0, usd = 0;
  const show = async (v: Visual): Promise<Shown> => {
    const own = photosIn(v.html), found = photosFor(o.folder, v);
    const png = await (o.look ?? see)(pageOf(v, found), v.width, v.height, o.signal);
    const lost = own.filter((id) => !found[id]);
    const said = [`To show it in your work, put this line there, alone in its own paragraph:\n${visualLine(v)}`, ...(lost.length ? [`There is no photo ${lost.join(", ")}.`] : [])];
    if (!png) return { text: [...said, "This computer can't show you how it looks. Check the sums of positions and letters twice."].join("\n\n") };
    return { text: [...said, `This is how it really looks. Judge it as a stranger who scrolls past: is it clear in a second what it is and what it says? Is every shape recognized at once? Does all text fit, with room around it, and can it be read on its ground? Would a good studio show it? If not, change it, or start again with a simpler idea. You can still draw ${DRAWINGS - drawings} times.`].join("\n\n"), images: [{ data: png.toString("base64"), type: "image/png" }] };
  };
  return {
    id: "studio", name: "Studio", open: true, own: true,
    tools: [
      { name: "draw", description: "Draws a picture and shows you how it looks. Give name, width, height and html for a new one. To change one, give its id as picture, and either change, for small corrections, or the complete new html.",
        inputSchema: { type: "object", additionalProperties: false, properties: {
          picture: text("Only to change a picture: its id, the letters after visual: in its line."), name: text("Two to five words that name it."), width: { type: "integer" }, height: { type: "integer" }, html: text("HTML, CSS and SVG of the whole picture."),
          change: { type: "array", description: "Corrections, one after the other. Each “from” has to be in the picture exactly once.", items: { type: "object", additionalProperties: false, properties: { from: { type: "string" }, to: { type: "string" } }, required: ["from", "to"] } },
        } } },
      SEE,
      ...(canPhoto() ? [{ name: "photo", description: "Has a photo or a painted picture made by an AI, and shows it to you. Then use it in a drawing as <img src=\"photo:ID\">, or as url(photo:ID) in CSS. Each one costs the person a few cents.",
        inputSchema: { type: "object", additionalProperties: false, properties: { what: text("What it shows, in English, as you would brief a photographer: subject, moment, place, light, angle, distance, colors, mood, and which part stays empty for the text. Always say that there is no text and no logo in it."), shape: { type: "string", enum: SHAPES }, like: { type: "array", items: { type: "string" }, description: "Up to four photos to stay close to, such as photo:1a2b3c4d. Use the company's own ones to show its real product in a new scene, and say in the text what has to stay exactly as it is." } }, required: ["what", "shape"] } }] : []),
    ],
    drawn: () => [...drawn.values()], spent: () => usd,
    close: async () => {},
    async call(tool, input) {
      if (tool === "see") return seen(o.folder, [...drawn.values(), ...o.old], String(input.picture ?? ""), o.look ?? see, o.signal);
      if (tool === "photo") {
        if (!canPhoto()) throw new Error("Photos aren't connected.");
        if (photos >= PHOTOS || usd >= o.maxUsd) throw new Error("That were all the photos for this job. Work with the ones you have.");
        photos++;
        const what = String(input.what ?? "").trim().slice(0, 3000);
        if (!what) throw new Error("Say what the photo shows.");
        o.say(`Having a photo made: ${what.split(/[.\n]/)[0].slice(0, 140)}`);
        const made = await makePhoto(what, String(input.shape), (Array.isArray(input.like) ? input.like : []).slice(0, 4).flatMap((x) => o.folder.photo(String(x).replace("photo:", "")) ?? []), o.signal);
        usd += made.usd;
        const id = newId();
        o.folder.keepPhoto(id, made.data);
        return { text: `This is photo:${id}. Look at it closely. If hands, faces, letters or things look wrong, crop that away or have another one made.`, images: [{ data: made.data.toString("base64"), type: made.type }] };
      }
      if (drawings >= DRAWINGS) throw new Error("That were all the drawings for this job. Deliver the best ones you have.");
      const id = String(input.picture ?? "").replace(/^visual:/, "").trim(), before = id ? drawn.get(id) ?? o.old.find((v) => v.id === id) : undefined;
      if (id && !before) throw new Error(`There is no picture ${id}. Leave “picture” out for a new one.`);
      let html = String(input.html ?? "").trim() || before?.html || "";
      for (const { from, to } of (Array.isArray(input.change) ? input.change : []) as { from: string; to: string }[]) {
        const many = from ? html.split(from).length - 1 : 0;
        if (many !== 1) throw new Error(`“${String(from).slice(0, 80)}” is in the picture ${many} times and not once. Nothing was changed.`);
        html = html.replace(from, () => to);
      }
      if (!html) throw new Error("Give the html of the picture.");
      if (html.length > 60_000) throw new Error("This is too long. Draw it with fewer, larger shapes.");
      const size = (n: unknown, old = 1080) => Math.round(Math.min(Math.max(Number(n) || old, 200), 2400));
      // A picture from before stays as it was in the older version, so its new version gets a new name.
      const v: Visual = { id: before && drawn.has(before.id) ? before.id : newId(), title: String(input.name || before?.title || "Visual").replace(/[[\]\n]/g, "").trim().slice(0, 80), width: size(input.width, before?.width), height: size(input.height, before?.height), html };
      drawings++;
      o.say(`${before ? "Changing" : "Drawing"} “${v.title}”`);
      drawn.set(v.id, v);
      return show(v);
    },
  };
}
