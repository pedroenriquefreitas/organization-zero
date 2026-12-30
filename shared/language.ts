// The language of the screens and of what the app says. The code keeps every text in English, and a file in shared/languages has the other words for it.
// To add a language, copy one of those files and translate it. Its name is the language's code, such as pt-BR or es.

/** English text to the same text in another language. "{0}" stands for the first value in it, "{1}" for the second. */
export type Words = Record<string, string>;
let code = "en", words: Words = {};

/** From now on, the app speaks this language. A text that a file doesn't have stays in English. */
export function speak(to: string, its: Words = {}) { code = to; words = its; }
/** The code of the language the app speaks now. */
export const language = () => code;

type Value = string | number | boolean | null | undefined;
/** A text for the person: tr`Asked by ${name}`. Also translates a text that was marked with "later". */
export function tr(text: string | TemplateStringsArray, ...values: Value[]): string {
  if (typeof text === "string") return words[text] ?? text;
  const english = text.reduce((all, part, i) => `${all}{${i - 1}}${part}`);
  return (words[english] ?? english).replace(/\{(\d+)\}/g, (all, i) => {
    if (+i >= values.length) return all;
    const v = values[+i];
    return v === false || v === null || v === undefined ? "" : String(v);
  });
}
/** Marks a text in a list that is made before the app knows its language. It's translated with "tr" where it's shown. */
export const later = (text: TemplateStringsArray) => text[0];

/** "Ana, Leo and Mia" */
export const listed = (names: Iterable<string>) => new Intl.ListFormat(code).format(names);
/** For dates and times. English ones are written the British way, with the day first. */
export const region = () => (code === "en" ? "en-GB" : code);
/** The language from a list that fits best to what somebody prefers: "pt" and "pt-PT" find "pt-BR" when there is nothing closer. */
export function closest(prefers: readonly string[], there: string[]) {
  const base = (x: string) => x.toLowerCase().split("-")[0], all = ["en", ...there];
  for (const p of prefers) {
    const found = all.find((x) => x.toLowerCase() === p.toLowerCase()) ?? all.find((x) => base(x) === base(p));
    if (found) return found;
  }
  return "en";
}

/** What an agent is told to write in, for the language of the screens. */
export const inEnglish = (of = code) => new Intl.DisplayNames(["en"], { type: "language" }).of(of) ?? "English";
/** The texts of an example company in the language of the app. Its files are only written in English. */
export function translated(files: Record<string, string>): Record<string, string> {
  if (code === "en") return files;
  return Object.fromEntries(Object.entries(files).map(([path, text]) => {
    if (path === "about.md") return [path, `${tr(text.trim())}\n`];
    if (path.endsWith(".md")) return [path, text.replace(/^role: (.+)$/m, (_, role) => `role: ${tr(role)}`).replace(/(\n---\n)([\s\S]+)$/, (_, line, body) => `${line}${tr(body.trim())}\n`)];
    const x = JSON.parse(text);
    if (path === "company.json") return [path, JSON.stringify({ ...x, name: tr(x.name), language: inEnglish() }, null, 2) + "\n"];
    for (const key of ["title", "instructions", "ask", "text"]) if (typeof x[key] === "string") x[key] = tr(x[key]);
    return [path, JSON.stringify(x, null, 2) + "\n"];
  }));
}
