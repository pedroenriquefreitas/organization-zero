// Reads and writes a company's files on disk.
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Files } from "../shared/model.ts";

const FOLDERS = ["employees", "jobs", "rules", "forum", "runs", "plans"];
const KEEP_RUNS = 200;
const FILES = ["company.json", "about.md", "database.json", "connections.json", "guides.json", "you.json", "routines.json", "pictures.json"];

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
    return FILES.filter((p) => existsSync(join(this.dir, p)))
      .concat(...FOLDERS.map((f) => (f === "runs" ? list(f).slice(-KEEP_RUNS) : list(f))));
  }
  read(): Files {
    return Object.fromEntries(this.paths().map((p) => [p, readFileSync(join(this.dir, p), "utf8")]));
  }
  /** Changes whenever any file changes, also when someone edits one by hand. */
  version() {
    return this.paths().map((p) => { const s = statSync(join(this.dir, p)); return `${p}${s.mtimeMs}${s.size}`; }).join();
  }
  write(path: string, content: string | object) {
    if (this.gone) return;
    const text = typeof content === "string" ? content : JSON.stringify(content, null, 2) + "\n";
    const full = join(this.dir, path);
    mkdirSync(dirname(full), { recursive: true });
    // Write to the side and swap, so a reader never sees half a file.
    writeFileSync(`${full}.tmp`, text);
    renameSync(`${full}.tmp`, full);
  }
  /** Photos lie next to the texts, and nobody reads them as text. */
  keepPhoto(id: string, data: Buffer) {
    if (this.gone) return;
    mkdirSync(join(this.dir, "photos"), { recursive: true });
    writeFileSync(join(this.dir, "photos", id), data);
  }
  photo(id: string): Buffer | undefined {
    const file = join(this.dir, "photos", id);
    return /^[0-9a-f]{8}$/.test(id) && existsSync(file) ? readFileSync(file) : undefined;
  }
  remove(path: string) {
    if (this.gone) return;
    rmSync(join(this.dir, path), { force: true });
  }
}
