// A pretend Claude, to check the real Agent SDK without spending money.
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";

type Block = { start: object; delta: object; stop: string };
export const use = (id: string, name: string, input: object): Block =>
  ({ start: { type: "tool_use", id, name, input: {} }, delta: { type: "input_json_delta", partial_json: JSON.stringify(input) }, stop: "tool_use" });
export const say = (text: string): Block => ({ start: { type: "text", text: "" }, delta: { type: "text_delta", text }, stop: "end_turn" });

/** Answers each request with what "next" returns. "said" is the conversation so far. Gives back every request. */
export async function pretendClaude(t: TestContext, next: (tools: string[], said: string) => Block) {
  const seen: any[] = [];
  const api = createServer(async (req, res) => {
    let text = "";
    for await (const x of req) text += x;
    const body = text ? JSON.parse(text) : {};
    if (!req.url?.startsWith("/v1/messages") || req.url.includes("count_tokens")) { res.writeHead(404); return res.end("{}"); }
    seen.push({ ...body, key: `${req.headers["x-api-key"] ?? ""} ${req.headers.authorization ?? ""}` });
    const tool = body.tools?.find((x: any) => x.name === "StructuredOutput");
    const progress = body.tools?.find((x: any) => x.name === "mcp__desk__plan");
    const said = JSON.stringify(body.messages);
    const block = next((body.tools ?? []).map((x: any) => x.name), JSON.stringify(body.messages));
    const events = [
      { type: "message_start", message: { id: "msg_1", type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 1 } } },
      { type: "content_block_start", index: 0, content_block: block.start },
      { type: "content_block_delta", index: 0, delta: block.delta },
      { type: "content_block_stop", index: 0 },
      { type: "message_delta", delta: { stop_reason: block.stop, stop_sequence: null }, usage: { output_tokens: 100, ...(/^deepseek/.test(body.model) && !body.tools?.some((x: any) => x.name === "StructuredOutput") ? { server_tool_use: { web_search_requests: 1 } } : {}) } },
      { type: "message_stop" },
    ];
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""));
  });
  await new Promise<void>((ok) => api.listen(0, "127.0.0.1", ok));
  const before = { ...process.env };
  t.after(() => { process.env = before; api.closeAllConnections(); api.close(); });
  for (const k of Object.keys(process.env)) if (/^(CLAUDE|ANTHROPIC)/.test(k)) delete process.env[k];
  Object.assign(process.env, { ANTHROPIC_BASE_URL: `http://127.0.0.1:${(api.address() as AddressInfo).port}`, ANTHROPIC_API_KEY: "sk-ant-pretend", NO_PROXY: "127.0.0.1", CLAUDE_CONFIG_DIR: mkdtempSync(join(tmpdir(), "oz-config-")) });
  return seen;
}
