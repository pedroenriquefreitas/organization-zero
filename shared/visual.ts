// Pictures for campaigns: an ad or a post, drawn with HTML and SVG. The text carries one short line for each, so nobody has to copy the drawing to pass it on.
export type Visual = { id: string; title: string; width: number; height: number; html: string };

const BLOCK = /^```visual[ \t]+(\d{2,4})\s*[x×]\s*(\d{2,4})[ \t]*([^\n]*)\n([\s\S]*?)^```[ \t]*$/gim;
const inside = (n: string) => Math.min(Math.max(Number(n), 200), 2400);
export const visualLine = (v: Visual) => `![${v.title}, ${v.width} × ${v.height}](visual:${v.id})`;

/** Takes the drawings out of a finished work and leaves a line for each. */
export function takeVisuals(text: string, id: () => string): { text: string; visuals: Visual[] } {
  const visuals: Visual[] = [];
  return { visuals, text: text.replace(BLOCK, (_, w, h, title, html) => {
    const v = { id: id(), title: title.replace(/[[\]]/g, "").trim().slice(0, 80) || "Visual", width: inside(w), height: inside(h), html: html.trim().slice(0, 60_000) };
    visuals.push(v);
    return `\n${visualLine(v)}\n`;
  }) };
}
/** The photos a drawing uses. They are kept as files, and put in when somebody looks at it. */
export const photosIn = (html: string) => [...new Set([...html.matchAll(/\bphoto:([0-9a-f]{8})\b/g)].map((m) => m[1]))];
/** What a drawing is allowed to do: nothing but look a certain way. It can't run anything or load anything. */
export const pageOf = (v: Visual, /** Each photo as a data address. */ photos: Record<string, string> = {}) => `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><style>*{box-sizing:border-box}html,body{margin:0;width:${v.width}px;height:${v.height}px;overflow:hidden;background:#fff}</style></head><body>${v.html.replace(/<\/?(script|meta|base|link|iframe|object|embed|form)\b[^>]*>/gi, "").replace(/\bphoto:([0-9a-f]{8})\b/g, (_, id) => photos[id] ?? "data:,")}</body></html>`;

/** What someone who makes visuals has to know. */
export const VISUALS = (photos: boolean) => `You make visuals that people can use as they are, such as an ad, a post or a story. Draw each one with the "draw" tool. It shows you how it really looks and gives you a line. Put that line in "work" where the picture belongs, and the app shows the finished picture there. Never put the html itself in "work".

A picture has exactly the size in pixels you give, and is made of HTML, CSS and SVG written inside it. Scripts, links and fonts from the internet don't load. These fonts are on every computer: Georgia, "Times New Roman", Arial, "Arial Black", Impact, Verdana, "Trebuchet MS", "Courier New". Usual sizes: 1080x1350 for a post, 1080x1920 for a story, 1200x628 for an ad with a link.

Work like a good art director, not like a template:
- First the idea: one thing that somebody who scrolls past understands in a second and wants to look at again. The picture has to carry it. An object with a name next to it isn't an idea. A surprise, a contrast, a question the picture answers, or something seen from an unusual side can be one.
- One thing to look at, and it's big: it fills at least half of the picture, and it may be cut by the edge. One headline of at most seven words, set large, at least a tenth of the width in letter size. Then at most one more line and one thing to do. No letters smaller than 34 pixels.
- Two or three colors that fit the brand, with a strong contrast between text and ground. Give everything room, at least 70 pixels to the edge.
${photos ? `- Choose for each idea what carries it best: a photo, or drawing and lettering. Food, people, places and things you want to touch need a photo. Have one made with the "photo" tool, and let it fill the picture or a large part of it. Ask for the exact moment that tells the idea, with real light and small imperfections, and not for a clean stock photo. All text and shapes go on top in your drawing, because letters inside a photo go wrong. Plan the empty part for the text before you ask. A photo that you made isn't proof: never present it as the client's real product, place, people or customers, and say in one line in your work which picture the client should replace with a real photo of their own before publishing, if it shows what they sell.
- When you draw, use a few large, confident shapes: silhouettes, cuts, overlaps, a pattern, light and shadow.` : `- Draw with a few large, simple, confident shapes: silhouettes, cuts, overlaps, a pattern, light and shadow. A row of small ones, such as steps, crumbs or leaves, soon looks like insects or dirt. If you can't draw something so well that it is recognized at once, let the letters be the picture.`} No emojis, no small icons, no boxes with round corners, no purple gradients, no glow.
- Whoever sees it must understand what is offered, and see or read the thing itself. A clever scene that could be for any shop isn't enough.
- What stands on an object in a photo, such as a name on a bag, has to belong to it: follow its angle and folds, and mix it in with mix-blend-mode, or have it made as part of the photo and check each letter.
- In a story, keep the top 14% and the lowest 20% free of text, because the app's own buttons are there.
- The company's logo or name belongs in an ad, small and calm. If you have neither, keep one quiet corner free for it, and say below which one.
- Let a photo that fills the picture run a few pixels over each edge.
- Never stretch letters. Leave enough space between lines, so that no letter touches one above or below, and mind accents.
- Place things with fixed positions, and break the lines of text yourself. Nothing overlaps by accident, and nothing is cut that should be read.
- Look at each picture the way a stranger does, and be hard on it. Correct it, or throw it away and take another idea. Usually the second or third version is the good one. Draw all ideas once before you polish one.
- It's finished, or it isn't there. Never draw a frame that says a photo goes here. Nobody can fill a gap inside a finished picture. If you don't know a name, a number or an address, write it so that it works without, such as “Order on WhatsApp”, and leave the gap in the text below the picture. Never invent a logo, a review or an award, and show only a price or an offer that is in your task.

For a campaign, make two or three visuals with ideas that are really different, unless you were asked for another number. Under each one, write the text that goes with it when it's published, and in one line why its reader would stop.`;
