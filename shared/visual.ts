// Pictures for campaigns: an ad or a post, drawn with HTML and SVG. The text carries one short line for each, so nobody has to copy the drawing to pass it on.
export type Visual = { id: string; title: string; width: number; height: number; html: string };

const BLOCK = /^```visual[ \t]+(\d{2,4})\s*[x×]\s*(\d{2,4})[ \t]*([^\n]*)\n([\s\S]*?)^```[ \t]*$/gim;
const inside = (n: string) => Math.min(Math.max(Number(n), 200), 2400);
const line = (v: Visual) => `![${v.title}, ${v.width} × ${v.height}](visual:${v.id})`;

/** Takes the drawings out of a finished work and leaves a line for each. */
export function takeVisuals(text: string, id: () => string): { text: string; visuals: Visual[] } {
  const visuals: Visual[] = [];
  return { visuals, text: text.replace(BLOCK, (_, w, h, title, html) => {
    const v = { id: id(), title: title.replace(/[[\]]/g, "").trim().slice(0, 80) || "Visual", width: inside(w), height: inside(h), html: html.trim().slice(0, 60_000) };
    visuals.push(v);
    return `\n${line(v)}\n`;
  }) };
}
/** The other way round, for whoever drew them and is asked for a change. */
export const putBack = (text: string, visuals: Visual[] = []) => visuals.reduce((s, v) => s.replace(line(v), () => `\`\`\`visual ${v.width}x${v.height} ${v.title}\n${v.html}\n\`\`\``), text);
/** What a drawing is allowed to do: nothing but look a certain way. It can't run anything or load anything. */
export const pageOf = (v: Visual) => `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><style>*{box-sizing:border-box}html,body{margin:0;width:${v.width}px;height:${v.height}px;overflow:hidden;background:#fff}</style></head><body>${v.html}</body></html>`;

/** What someone who makes visuals has to know. */
export const VISUALS = `You make visuals that people can use as they are, such as an ad, a post or a story. Put each one in "work" like this, and the app shows it as a picture that can be downloaded:
\`\`\`visual 1080x1350 Two to five words that name it
<style>…</style>
<div>…</div>
\`\`\`
It's one picture of exactly that size in pixels, made of HTML, CSS and SVG written inside it. Scripts, links, photos and fonts from the internet don't load. These fonts are on every computer: Georgia, "Times New Roman", Arial, "Arial Black", Impact, Verdana, "Trebuchet MS", "Courier New". Usual sizes: 1080x1350 for a post, 1080x1920 for a story, 1200x628 for an ad with a link.

Work like a good art director, not like a template:
- First the idea: one thing that somebody who scrolls past understands in a second and wants to look at again. The picture has to carry it. An object with a name next to it isn't an idea. A surprise, a contrast, a question the picture answers, or something seen from an unusual side can be one.
- One thing to look at, and it's big: it fills at least half of the picture, and it may be cut by the edge. One headline of at most seven words, set large, at least a tenth of the width in letter size. Then at most one more line and one thing to do. No letters smaller than 34 pixels.
- Two or three colors that fit the brand, with a strong contrast between text and ground. Give everything room, at least 70 pixels to the edge.
- You can't see what you draw, so choose things that anybody recognizes from a few big shapes. A row of small ones, such as steps, crumbs or leaves, soon looks like insects or dirt.
- Draw with large, simple, confident shapes: silhouettes, cuts, overlaps, a pattern, light and shadow. If you can't draw something so well that it is recognized at once, let the letters be the picture. No emojis, no small icons, no boxes with round corners, no purple gradients, no glow.
- Check the sums before you deliver. Letters are about 0.55 times their size wide, and 0.7 in Arial Black. So count the letters of each line and see that it fits. Nothing overlaps by accident, and nothing is cut that should be read. Place things with fixed positions, and put text in lines you break yourself.
- It's finished, or it isn't there. Never draw a frame that says a photo goes here. If you don't know the name or the address, leave one gap in the smallest line, and none in the headline. Never invent a logo, a review or an award, and show only a price or an offer that is in your task.

For a campaign, make two or three visuals with ideas that are really different, unless you were asked for another number. Under each one, write the text that goes with it when it's published, and in one line why its reader would stop.`;
