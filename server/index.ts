import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { agent } from "./agent.ts";
import { createApp } from "./app.ts";
import { api } from "./api.ts";
import { mcp } from "./connections.ts";
import { mongo } from "./database.ts";
import { email } from "./email.ts";
import { sendMail } from "./mailer.ts";
import { practice, practiceData, practiceTools } from "./practice.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const envFile = resolve(root, ".env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

const practicing = process.argv.includes("--practice");
const port = Number(process.env.PORT ?? 4000);

createApp({
  // Practice work is kept apart, so it never mixes with real work.
  companies: resolve(root, process.env.COMPANIES ?? (practicing ? "practice" : "companies")),
  examples: resolve(root, "examples"), screen: resolve(root, "web/dist"), envFile,
  brain: practicing ? practice() : agent, practice: practicing,
  addresses: resolve(root, practicing ? "practice/.databases.json" : ".databases.json"), data: practicing ? practiceData : mongo,
  secrets: resolve(root, practicing ? "practice/.connections.json" : ".connections.json"), tools: practicing ? { mcp: practiceTools, api: practiceTools, email: practiceTools } : { mcp, api, email },
  mail: practicing ? async () => {} : sendMail,
})
  .on("error", (e: NodeJS.ErrnoException) => {
    console.error(e.code === "EADDRINUSE" ? `\nPort ${port} is busy. Organization Zero may already be open at http://localhost:${port}\n` : e);
    process.exit(1);
  })
  .listen(port, "127.0.0.1", () => console.log(`\nOrganization Zero is open at http://localhost:${port}\nClose this window to stop it.\n`));
