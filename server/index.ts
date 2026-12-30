import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { agent } from "./agent.ts";
import { createApp } from "./app.ts";
import { awake } from "./awake.ts";
import { api } from "./api.ts";
import { wordpress } from "./blog.ts";
import { google } from "./google.ts";
import { mcp } from "./connections.ts";
import { mongo } from "./database.ts";
import { email } from "./email.ts";
import { sendMail } from "./mailer.ts";
import { practice, practiceData, practiceTools } from "./practice.ts";
import { sec } from "./sec.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
/** Where companies and keys are kept. The folder of the app, unless it was started with npx. */
const home = process.env.ORGANIZATION_ZERO_HOME ?? root;
mkdirSync(home, { recursive: true });
const envFile = resolve(home, ".env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

const practicing = process.argv.includes("--practice");
const port = Number(process.env.PORT ?? 4000);

createApp({
  // Practice work is kept apart, so it never mixes with real work.
  companies: resolve(home, process.env.COMPANIES ?? (practicing ? "practice" : "companies")),
  examples: resolve(root, "examples"), language: resolve(home, ".language"), screen: resolve(root, "web/dist"), envFile,
  brain: practicing ? practice() : awake(agent), practice: practicing,
  addresses: resolve(home, practicing ? "practice/.databases.json" : ".databases.json"), data: practicing ? practiceData : mongo,
  secrets: resolve(home, practicing ? "practice/.connections.json" : ".connections.json"), tools: practicing ? { mcp: practiceTools, api: practiceTools, email: practiceTools, open: practiceTools, google: practiceTools, blog: practiceTools } : { mcp, api, email, open: sec, google, blog: wordpress },
  signIn: resolve(home, practicing ? "practice/.chatgpt.json" : ".chatgpt.json"),
  mail: practicing ? async () => {} : sendMail,
  publish: practicing ? async () => ({ url: "https://example.com/practice" }) : wordpress.publish,
})
  .on("error", (e: NodeJS.ErrnoException) => {
    console.error(e.code === "EADDRINUSE" ? `\nPort ${port} is busy. Organization Zero may already be open at http://localhost:${port}\n` : e);
    process.exit(1);
  })
  .listen(port, "127.0.0.1", () => {
    const address = `http://localhost:${port}`;
    console.log(`\nOrganization Zero is open at ${address}\nYour companies are in ${home}\nClose this window to stop it.\n`);
    if (process.env.CI || process.argv.includes("--no-open")) return;
    const [command, ...args] = process.platform === "darwin" ? ["open"] : process.platform === "win32" ? ["cmd", "/c", "start", ""] : ["xdg-open"];
    // Without a browser, the address above is enough.
    spawn(command, [...args, address], { stdio: "ignore", detached: true }).on("error", () => {}).unref();
  });
