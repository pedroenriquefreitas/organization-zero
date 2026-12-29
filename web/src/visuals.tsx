// A picture an employee made. It's drawn in a closed frame, so it can't run or load anything.
import { useEffect, useRef, useState } from "react";
import { pageOf, type Visual } from "../../shared/visual.ts";
import { useOffice } from "./api.ts";
import { Icon } from "./parts.tsx";

/** Turns the drawing into a PNG on this computer. */
async function picture(v: Visual): Promise<Blob> {
  const page = new DOMParser().parseFromString(pageOf(v), "text/html");
  page.querySelectorAll("script, iframe, object, embed, link, meta").forEach((x) => x.remove());
  const body = document.createElement("div");
  body.setAttribute("xmlns", "http://www.w3.org/1999/xhtml");
  body.append(...[...page.head.querySelectorAll("style"), ...page.body.childNodes].map((x) => document.importNode(x, true)));
  // The rules for the whole page are for this box here.
  const inside = new XMLSerializer().serializeToString(body).replace(/^<div/, `<div class="page"`).replace("html,body{", ".page{position:relative;").replace(/(^|[}\s,>])body(?=[\s,{.:])/g, "$1.page");
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${v.width}" height="${v.height}"><foreignObject width="100%" height="100%">${inside}</foreignObject></svg>`)}`;
  await image.decode();
  const canvas = Object.assign(document.createElement("canvas"), { width: v.width, height: v.height });
  canvas.getContext("2d")!.drawImage(image, 0, 0);
  return new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error("empty"))), "image/png"));
}

export function VisualView({ id }: { id: string }) {
  const { c } = useOffice();
  const v = c.runs.flatMap((r) => r.visuals ?? []).find((x) => x.id === id);
  const box = useRef<HTMLSpanElement>(null);
  const [scale, setScale] = useState(0);
  const [failed, setFailed] = useState(false);
  const width = v?.width ?? 1;
  useEffect(() => {
    if (!box.current) return;
    const o = new ResizeObserver(([e]) => setScale(e.contentRect.width / width));
    o.observe(box.current);
    return () => o.disconnect();
  }, [width]);
  if (!v) return null;
  const save = async () => {
    setFailed(false);
    try {
      const url = URL.createObjectURL(await picture(v));
      Object.assign(document.createElement("a"), { href: url, download: `${v.title.toLowerCase().replace(/[^\p{L}\d]+/gu, "-").replace(/^-|-$/g, "") || "visual"}.png` }).click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch { setFailed(true); }
  };
  return (
    <span className="visual" style={{ maxWidth: Math.min(v.width, Math.round((560 * v.width) / v.height) + 60, 640) }}>
      <span className="frame" ref={box} style={{ aspectRatio: `${v.width} / ${v.height}` }}>
        {scale > 0 && <iframe title={v.title} sandbox="" srcDoc={pageOf(v)} width={v.width} height={v.height} style={{ transform: `scale(${scale})` }} tabIndex={-1} />}
      </span>
      <span className="under"><span><b>{v.title}</b><small>{v.width} × {v.height}</small></span><button type="button" className="btn iconed" onClick={save}><Icon name="save" size={15} /> Download</button></span>
      {failed && <small role="alert">This browser can’t save the picture. Try Chrome.</small>}
    </span>
  );
}
