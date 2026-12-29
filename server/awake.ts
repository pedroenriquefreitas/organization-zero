import { spawn, type ChildProcess } from "node:child_process";
import type { Brain } from "./agent.ts";

/** A computer that falls asleep cuts off the work, which was already paid for. So a Mac stays awake while somebody works, and not a minute longer. The screen may go dark. */
export function awake(brain: Brain, start = () => spawn("caffeinate", ["-i", "-s", "-w", String(process.pid)], { stdio: "ignore" }), on = process.platform === "darwin"): Brain {
  let working = 0, holding: ChildProcess | undefined;
  return async (asked) => {
    if (on && working++ === 0) holding = start().on("error", () => {});
    try { return await brain(asked); } finally { if (on && --working === 0) { holding?.kill(); holding = undefined; } }
  };
}
