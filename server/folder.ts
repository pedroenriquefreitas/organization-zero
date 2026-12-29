// Reads and writes a company's files on disk. With a recording on, every change is also written to a log.
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Files } from "../shared/model.ts";

const FOLDERS = ["employees", "jobs", "rules", "forum", "runs", "plans"];
const KEEP_RUNS = 200;
/** They say who the person is and what they have connected, so a recording leaves them out. */
const PRIVATE = ["database.json", "connections.json", "guides.json", "you.json", "routines.json"];

export class Folder {
  constructor(readonly dir: string) {}
  /** The company was deleted. Work that was just ending can't bring a file back. */
  private gone = false;
  /** Deletes the whole company, without a copy anywhere. */
  destroy() {
    this.gone = true;
    rmSync(this.dir, { recursive: true, force: true, maxRetries: 3 });
  }

  private paths() {
    const list = (f: string) => existsSync(join(this.dir, f))
      ? readdirSync(join(this.dir, f)).filter((n) => /^[\w-]+\.(md|json)$/.test(n)).sort().map((n) => `${f}/${n}`) : [];
    return ["company.json", "about.md", ...PRIVATE].filter((p) => existsSync(join(this.dir, p)))
      .concat(...FOLDERS.map((f) => (f === "runs" ? list(f).slice(-KEEP_RUNS) : list(f))));
  }
  read(): Files {
    return Object.fromEntries(this.paths().map((p) => [p, readFileSync(join(this.dir, p), "utf8")]));
  }
  /** Changes whenever any file changes, also when someone edits one by hand. */
  version() {
    return this.paths().map((p) => { const s = statSync(join(this.dir, p)); return `${p}${s.mtimeMs}${s.size}`; }).join() + this.recording;
  }
  write(path: string, content: string | object) {
    if (this.gone) return;
    const text = typeof content === "string" ? content : JSON.stringify(content, null, 2) + "\n";
    const full = join(this.dir, path);
    mkdirSync(dirname(full), { recursive: true });
    // Write to the side and swap, so a reader never sees half a file.
    writeFileSync(`${full}.tmp`, text);
    renameSync(`${full}.tmp`, full);
    this.log({ path, text });
  }
  remove(path: string) {
    if (this.gone) return;
    rmSync(join(this.dir, path), { force: true });
    this.log({ path, text: null });
  }

  private get log_() { return join(this.dir, "recording.jsonl"); }
  private get flag() { return join(this.dir, "recording.on"); }
  get recording() { return existsSync(this.flag); }
  get recorded() { return existsSync(this.log_); }
  record(on: boolean) {
    if (this.gone) return;
    if (!on) return rmSync(this.flag, { force: true });
    // A recording starts from the team as it is, without older work.
    const files = Object.entries(this.read()).filter(([p]) => !/^(runs|plans)\//.test(p) && !PRIVATE.includes(p));
    writeFileSync(this.log_, files.map(([path, text]) => JSON.stringify({ at: new Date().toISOString(), path, text })).join("\n") + "\n");
    writeFileSync(this.flag, "");
  }
  private log(change: { path: string; text: string | null }) {
    if (this.recording && !PRIVATE.includes(change.path)) {
      appendFileSync(this.log_, JSON.stringify({ at: new Date().toISOString(), ...change }) + "\n");
    }
  }
}
