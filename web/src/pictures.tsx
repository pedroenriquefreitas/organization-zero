// The company's own photos and its logo. Whoever makes visuals can use them.
import { tr } from "../../shared/language.ts";
import { useRef, useState } from "react";
import { useOffice } from "./api.ts";
import { Icon } from "./parts.tsx";

/** Makes a picture small enough to work with. What can be see-through, such as a logo, stays that way. */
async function smaller(file: File) {
  const image = new Image(), url = URL.createObjectURL(file);
  try {
    image.src = url;
    await image.decode();
    const clear = !/jpe?g/.test(file.type), w = image.naturalWidth || 1000, h = image.naturalHeight || 1000;
    for (let most = 1600; ; most = Math.round(most * 0.75)) {
      const scale = Math.min(1, most / Math.max(w, h)), canvas = Object.assign(document.createElement("canvas"), { width: Math.round(w * scale), height: Math.round(h * scale) });
      canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL(clear ? "image/png" : "image/jpeg", 0.86).split(",")[1];
      if (data.length < 1_800_000 || most < 300) return { data, width: canvas.width, height: canvas.height };
    }
  } finally { URL.revokeObjectURL(url); }
}

export function Pictures() {
  const { c, id, act } = useOffice();
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState("");
  const add = async (files: FileList | null) => {
    setState("");
    for (const f of files ?? []) {
      try { if ((await act({ type: "picture", name: f.name.replace(/\.\w+$/, "").replace(/[_-]+/g, " "), ...await smaller(f) })) === undefined) return; } catch { setState(tr`The app couldn’t open ${f.name}. Try a JPEG or PNG.`); }
    }
    if (input.current) input.current.value = "";
  };
  return (
    <section className="pictures" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); add(e.dataTransfer.files); }}>
      <h3>{tr`Your photos and logo`}</h3>
      <p className="soft">{tr`Employees who make visuals use them in ads and posts. Name each one, so they know what it shows.`}</p>
      <div className="shots">
        {c.pictures.map((p) => (
          <figure key={p.id}>
            <img src={`/api/photos/${id}/${p.id}`} alt={p.name} />
            <input aria-label={tr`What it shows`} defaultValue={p.name} maxLength={80} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} onBlur={(e) => { if (e.target.value.trim() && e.target.value !== p.name) act({ type: "pictureName", id: p.id, name: e.target.value }); }} />
            <button type="button" className="out" aria-label={tr`Take out ${p.name}`} onClick={() => act({ type: "pictureOut", id: p.id })}><Icon name="trash" size={14} /></button>
          </figure>
        ))}
        <button type="button" className="add" onClick={() => input.current?.click()}>{tr`Add pictures`}</button>
      </div>
      <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => add(e.target.files)} />
      {state && <p role="alert">{state}</p>}
    </section>
  );
}
