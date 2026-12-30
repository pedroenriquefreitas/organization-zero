// Remembers the language the person chose for the screens, and gives the app the words for it.
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { closest, speak, type Words } from "../shared/language.ts";

const folder = new URL("../shared/languages/", import.meta.url);
/** The languages the app can speak. English needs no file. */
export const languages = () => ["en", ...readdirSync(folder).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).sort()];
export const wordsOf = (code: string): Words => (code === "en" ? {} : JSON.parse(readFileSync(new URL(`${code}.json`, folder), "utf8")));

/** The language chosen before, or nothing on the very first start. */
export function rememberedLanguage(file: string) {
  const code = existsSync(file) ? readFileSync(file, "utf8").trim() : "";
  if (!languages().includes(code)) return undefined;
  speak(code, wordsOf(code));
  return code;
}
/** Takes the first language in the list that the app has, or the closest one. */
export function chooseLanguage(file: string, prefers: string[]) {
  const code = closest(prefers, languages());
  writeFileSync(file, `${code}\n`);
  speak(code, wordsOf(code));
  return code;
}
