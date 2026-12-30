// Choosing the language of the screens. The team can write in another one.
import { inEnglish, language, tr } from "../../shared/language.ts";
import { useState } from "react";
import { call } from "./api.ts";

const CODES = ["en", ...Object.keys(import.meta.glob("../../shared/languages/*.json")).map((f) => f.match(/([^/]+)\.json$/)![1])];
/** Each language in its own words, so everybody finds theirs. */
const own = (code: string) => { const name = new Intl.DisplayNames([code], { type: "language" }).of(code) ?? code; return name[0].toLocaleUpperCase(code) + name.slice(1); };
/** The name of a language in the language of the screens. */
export const nameHere = (code: string) => { const name = new Intl.DisplayNames([language()], { type: "language" }).of(code) ?? code; return name[0].toLocaleUpperCase(language()) + name.slice(1); };

/** What a new team can write in. In Settings, the person can write any other language. */
export const WRITTEN = ["en", "pt-BR", "es", "fr", "de", "it"];

/** The language a team writes in is kept by its English name, because that is what the AI reads. The person sees it in their own language. */
export function TeamLanguage({ value, onChange }: { value: string; onChange: (language: string) => void }) {
  const [text, setText] = useState(() => { const code = WRITTEN.find((x) => inEnglish(x) === value); return code ? nameHere(code) : value; });
  return <input value={text} onChange={(e) => { const code = WRITTEN.find((x) => nameHere(x).toLowerCase() === e.target.value.trim().toLowerCase()); setText(e.target.value); onChange(code ? inEnglish(code) : e.target.value); }} />;
}

export function LanguageSelect() {
  const [error, setError] = useState("");
  return (
    <>
      <select className="chip" aria-label={tr`Language of the app`} value={language()} onChange={async (e) => {
        // Every text is made again, so the page starts anew.
        try { await call("language", { prefers: [e.target.value] }); location.reload(); } catch (x) { setError((x as Error).message); }
      }}>{CODES.map((x) => <option key={x} value={x} lang={x}>{own(x)}</option>)}</select>
      {error && <small role="alert">{error}</small>}
    </>
  );
}
