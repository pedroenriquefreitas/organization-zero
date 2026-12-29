#!/usr/bin/env node
// Starts the app: npx organization-zero, or npm start in a copy of the code.
//   --practice    made-up work, no key and no cost
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { register } from "tsx/esm/api";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const installed = root.includes(`${sep}node_modules${sep}`);
// npm may empty its own folder at any time, so companies and keys live in the person's home folder then.
process.env.ORGANIZATION_ZERO_HOME ??= installed ? join(homedir(), "organization-zero") : root;

if (!(installed && existsSync(join(root, "web/dist/index.html")))) {
  const { build } = await import("vite");
  await build({ root: join(root, "web"), logLevel: "error" });
}
register();
await import("../server/index.ts");
