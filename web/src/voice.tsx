// A text box you can also speak to. The browser turns speech into text, so it needs no key, no setup and no AI tokens.
// Chrome and Edge do that on their maker's servers. Where a browser can't do it, the button isn't there.
import { language as appLanguage, tr } from "../../shared/language.ts";
import { useEffect, useLayoutEffect, useRef, useState, type ComponentProps } from "react";
import { Icon } from "./parts.tsx";

const Recognition = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
/** Chrome stops listening after a short silence. We go on until nobody has spoken for this long. */
const PATIENCE = 20000;
const LANGUAGES = ["de-DE", "en-US", "es-ES", "fr-FR", "hi-IN", "id-ID", "it-IT", "ja-JP", "ko-KR", "nl-NL", "pl-PL", "pt-BR", "ru-RU", "tr-TR", "zh-CN"];
const KEPT = "voice-language";
const here = appLanguage().slice(0, 2);
const firstLanguage = () => localStorage.getItem(KEPT) ?? (navigator.language.startsWith(here) ? navigator.language : LANGUAGES.find((x) => x.startsWith(here)) ?? navigator.language);
const nameOf = (tag: string) => new Intl.DisplayNames([appLanguage()], { type: "language" }).of(tag) ?? tag;
const PROBLEMS: Record<string, string> = {
  "not-allowed": tr`The browser didn’t get permission to use the microphone. Allow it with the icon next to the page’s address, then try again.`,
  "audio-capture": tr`No microphone was found.`,
  network: tr`This browser couldn’t reach its speech service. Check your internet, or try Chrome.`,
  "language-not-supported": tr`Your browser can’t understand this language yet. Choose another one.`,
};
PROBLEMS["service-not-allowed"] = PROBLEMS["not-allowed"];

/** Puts what was said between the text before and after the cursor. */
function join(before: string, said: string, after: string) {
  if (!said) return before + after;
  const starts = !before.trim() || /[.!?]\s*$|\n$/.test(before);
  const text = starts ? said[0].toUpperCase() + said.slice(1) : said;
  return `${before}${before && !/\s$/.test(before) ? " " : ""}${text}${after && !/^\s/.test(after) ? " " : ""}${after}`;
}

let stopOther: (() => void) | undefined; // Only one box listens at a time.

type Props = Omit<ComponentProps<"textarea">, "value" | "onChange" | "ref"> & { value: string; onText: (text: string) => void; /** One line, where Enter sends. */ single?: boolean };
export function Write({ value, onText, single, ...rest }: Props) {
  const box = useRef<HTMLTextAreaElement & HTMLInputElement>(null);
  const now = useRef<{ stop: () => void; text: string }>(undefined);
  const [on, setOn] = useState(false);
  const [problem, setProblem] = useState("");
  const [language, setLanguage] = useState(firstLanguage);
  const latest = useRef(onText);
  latest.current = onText;

  function listen(lang = language) {
    stopOther?.();
    setProblem("");
    const el = box.current!;
    let before = el.value.slice(0, el.selectionStart ?? el.value.length), after = el.value.slice(el.selectionEnd ?? el.value.length);
    let done = false, began = false, heard = Date.now(), said = "", r: any;
    const stop = () => {
      if (done) return;
      done = true;
      r.abort();
      now.current = undefined;
      if (stopOther === stop) stopOther = undefined;
      setOn(false);
    };
    const mine = now.current = { stop, text: el.value };
    const start = () => {
      r = new Recognition();
      r.lang = lang;
      r.continuous = r.interimResults = true;
      // The first time, the browser may be asking for permission until now.
      r.onstart = () => { if (!began) { began = true; heard = Date.now(); } };
      r.onresult = (e: any) => {
        if (done) return;
        heard = Date.now();
        said = Array.from(e.results as ArrayLike<any>, (x) => x[0].transcript.trim()).filter(Boolean).join(" ");
        mine.text = join(before, said, after).slice(0, rest.maxLength);
        latest.current(mine.text);
      };
      r.onerror = (e: any) => { if (!done && PROBLEMS[e.error]) { setProblem(PROBLEMS[e.error]); stop(); } };
      r.onend = () => {
        if (done) return;
        if (Date.now() - heard > PATIENCE) return stop();
        // Keep what was said so far, and go on after it.
        before = join(before, said, "");
        said = "";
        // A short pause, so a browser that ends at once isn't asked again and again.
        setTimeout(() => { if (!done) start(); }, 250);
      };
      try { r.start(); } catch { stop(); }
    };
    stopOther = stop;
    setOn(true);
    start();
  }
  // Typing, sending or closing the box ends the listening, so nothing said later lands in it.
  useLayoutEffect(() => { if (now.current && value !== now.current.text) now.current.stop(); }, [value]);
  useEffect(() => () => now.current?.stop(), []);

  const Box = (single ? "input" : "textarea") as "textarea";
  return (
    <div className={`write ${single ? "single" : ""} ${Recognition ? "speaks" : ""}`}>
      <Box {...rest} ref={box} value={value} onChange={(e) => onText(e.target.value)} />
      {Recognition && !rest.disabled && <div className="voice">
        {on && <select aria-label={tr`The language you speak`} value={language} onChange={(e) => { const x = e.target.value; localStorage.setItem(KEPT, x); setLanguage(x); listen(x); }}>
          {[...new Set([language, ...navigator.languages.filter((x) => x.includes("-")), ...LANGUAGES])].map((x) => <option key={x} value={x}>{nameOf(x)}</option>)}</select>}
        <button type="button" className={`mic ${on ? "on" : ""}`} aria-pressed={on} aria-label={on ? tr`Stop listening` : tr`Speak instead of typing`} title={on ? tr`Stop listening` : tr`Speak instead of typing. Your browser turns it into text, for free.`}
          onClick={() => (on ? now.current?.stop() : listen())}><Icon name="mic" size={20} /></button>
      </div>}
      {problem && <small role="alert">{problem}</small>}
    </div>
  );
}
