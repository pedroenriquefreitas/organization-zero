import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { createApp } from "./app.ts";
import { closeInterruptedRuns } from "./run.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
if (existsSync(resolve(root, ".env"))) process.loadEnvFile(resolve(root, ".env"));

const dir = resolve(root, process.env.COMPANY ?? "companies/stoccer");
const port = Number(process.env.PORT ?? 4000);
closeInterruptedRuns(dir);

createApp(dir, resolve(root, "web/dist"))
  .on("error", (error: NodeJS.ErrnoException) => {
    console.error(error.code === "EADDRINUSE" ? `Port ${port} is busy. Try: PORT=4001 npm start` : error);
    process.exit(1);
  })
  .listen(port, "127.0.0.1", () => console.log(`\nOrganization Zero is open at http://localhost:${port}\n`));
