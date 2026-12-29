import assert from "node:assert/strict";
import { test } from "node:test";
import { awake } from "../server/awake.ts";

test("The computer stays awake while anybody works, and only then", async () => {
  const log: string[] = [], done: (() => void)[] = [];
  const brain = awake((() => new Promise((ok) => done.push(() => ok({ value: {}, costUsd: 0 })))) as never, (() => { log.push("start"); const child = { on: () => child, kill: () => log.push("stop") }; return child; }) as never, true);
  const two = [brain({} as never), brain({} as never)];
  assert.deepEqual(log, ["start"]);
  done[0](); await two[0];
  assert.deepEqual(log, ["start"]);
  done[1](); await two[1];
  assert.deepEqual(log, ["start", "stop"]);
});
