// The first thing that runs. It gets the words for the person's language before any screen is made, because many texts are kept in lists that are made only once.
import { speak, type Words } from "../../shared/language.ts";
import { call } from "./api.ts";

const files = import.meta.glob<Words>("../../shared/languages/*.json", { import: "default" });
try {
  let { language } = await call<{ language?: string }>("language");
  // On the very first start, the browser knows which languages the person reads.
  if (!language) ({ language } = await call<{ language: string }>("language", { prefers: navigator.languages }));
  const words = files[`../../shared/languages/${language}.json`];
  if (words) speak(language!, await words());
  document.documentElement.lang = language!;
} catch { /* The screen itself says that the app isn't answering. */ }
await import("./main.tsx");
