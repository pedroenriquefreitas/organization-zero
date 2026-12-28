// The web server: one address for the screen's data, one to start a job, and the screen itself.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import { readCompany, readRuns, spentToday } from "./company.ts";
import { Refused, startJob, type Agent } from "./run.ts";

const types: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2",
};

export function createApp(dir: string, screen: string, agent?: Agent) {
  return createServer(async (req, res) => {
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    try {
      // Only this computer's own page may talk to the app. Other websites could otherwise spend your money.
      const host = req.headers.host ?? "";
      if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) return send(403, { error: "Open the app at localhost." });
      const { pathname } = new URL(req.url ?? "/", `http://${host}`);

      if (req.method === "POST") {
        if (req.headers.origin !== `http://${host}`) return send(403, { error: "This request came from another website." });
        const job = pathname.match(/^\/api\/jobs\/([\w-]+)\/run$/)?.[1];
        if (!job) return send(404, { error: "Not found." });
        const { run, finished } = startJob(dir, job, agent);
        finished.catch((error) => console.error(error));
        return send(202, run);
      }
      if (pathname === "/api/company") {
        const company = readCompany(dir);
        const runs = readRuns(dir);
        return send(200, { ...company, runs, spentTodayUsd: spentToday(company, runs) });
      }
      const file = normalize(join(screen, pathname === "/" ? "index.html" : decodeURIComponent(pathname)));
      if (!file.startsWith(screen + sep)) return send(404, { error: "Not found." });
      const content = await readFile(file).catch(() => null);
      if (!content) return send(404, { error: "Not found." });
      res.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream" });
      res.end(content);
    } catch (error) {
      if (error instanceof Refused) return send(409, { error: error.message });
      console.error(error);
      send(500, { error: error instanceof Error ? error.message : "Something went wrong." });
    }
  });
}
