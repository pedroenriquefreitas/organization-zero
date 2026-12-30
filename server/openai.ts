// ChatGPT at work. OpenAI has no address that understands Claude's requests, so the app goes back and forth with it by itself:
// ask, do what it wants to look up, ask again, until the answer is complete. The limits are the same as for the other AIs.
import { tr } from "../shared/language.ts";
import { AIS, type Depth } from "../shared/model.ts";
import { apiUrl, chatgptBy, planToken, SignInError } from "./chatgpt.ts";
import { AgentError, openDesk, TOO_EXPENSIVE, WORDS, type Ask, type Brain, type Said } from "./desk.ts";

/** US$ per million tokens for GPT-6.2 Sol, from https://developers.openai.com/api/docs/pricing (December 2026). Each search costs US$0.01 on top. */
export const OPENAI_PRICES = { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5, search: 0.01 };
/** Requests longer than this cost more. */
const LONG = 272_000;

const text = (description: string) => ({ type: "string", description });
const tool = (name: string, description: string, properties: Record<string, object>, strict = true) =>
  ({ type: "function", name, description, strict, parameters: { type: "object", properties, required: Object.keys(properties), additionalProperties: false } });
const PROGRESS = tool("progress", WORDS.progress, { step: text(WORDS.sentence) });
const PLAN = tool("plan", WORDS.plan, { plan: text(WORDS.sentence), depth: { type: "string", enum: ["quick", "focused", "deep"] } });
// The stages can look like anything, so OpenAI can't check their form.
const QUERY = tool("query", WORDS.query, { why: text(WORDS.why), collection: { type: "string" }, pipeline: { type: "array", items: { type: "object" }, description: WORDS.pipeline } }, false);

type Problem = { code?: string; message?: string; param?: string };
class ApiError extends Error {
  constructor(readonly status: number, readonly problem: Problem) { super(problem.message || `OpenAI answered with error ${status}.`); }
}
/** In words for the person. */
export function explainOpenAi(e: unknown, plan: boolean) {
  if (!(e instanceof ApiError)) return e instanceof Error ? e.message : String(e);
  const { code = "", message = "" } = e.problem;
  if (code === "subscription_sharing_usage_limit_exceeded") return "Your ChatGPT plan has reached its limit for now. See when it resets at chatgpt.com/settings/usage. You can also choose another AI in Settings.";
  if (code === "subscription_sharing_user_not_eligible") return "Your ChatGPT account doesn't let apps use its plan. This works with ChatGPT Plus and Pro. You can use an OpenAI key instead.";
  if (/^subscription_sharing_.*unavailable$/.test(code)) return "ChatGPT can't check your plan right now. Try again in a few minutes.";
  if (e.status === 401) return plan ? "ChatGPT didn't accept your sign-in. Sign in again in Settings." : "The app couldn't sign in to OpenAI. Check your OpenAI key in Settings.";
  if (/insufficient_quota|billing/.test(code)) return "Your OpenAI account has no credit left. Add some on the OpenAI platform. A ChatGPT plan doesn't include credit for keys.";
  if (e.status === 429) return "OpenAI asked the app to slow down. New accounts can only send a little each minute. Try again soon.";
  if (/model_not_found/.test(code)) return `Your OpenAI account can't use the model ${AIS.chatgpt.model} yet. ${message}`.trim();
  return e.message;
}

const wait = (ms: number, signal?: AbortSignal) => new Promise<void>((ok, no) => {
  const t = setTimeout(ok, ms);
  signal?.addEventListener("abort", () => { clearTimeout(t); no(new Error(tr`Stopped.`)); }, { once: true });
});
const BUSY = [429, 500, 502, 503, 504];

/** Sends a request. A busy moment gets three more tries, and nothing was paid for those. */
async function send(path: string, plan: boolean, body?: object, signal?: AbortSignal) {
  let refused: string | undefined;
  for (let n = 0; ; n++) {
    const key = plan ? await planToken(refused) : process.env.OPENAI_API_KEY!;
    let res: Response | undefined;
    try {
      res = await fetch(`${apiUrl()}/${path}`, { method: body ? "POST" : "GET", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}), signal });
    } catch (e) { if (signal?.aborted || n >= 3) throw signal?.aborted ? e : new Error(tr`OpenAI isn't answering. Check your internet and try again.`); }
    if (res?.ok) return res;
    if (res) {
      const problem: Problem = (await res.json().catch(() => ({})) as any)?.error ?? {};
      if (plan && res.status === 401 && !refused) { refused = key; continue; }
      if (n >= 3 || !BUSY.includes(res.status) || /quota|billing|subscription_sharing/.test(problem.code ?? "")) throw new ApiError(res.status, problem);
    }
    await wait(Math.min(20_000, Number(res?.headers.get("retry-after")) * 1000 || 1000 * 2 ** n), signal);
  }
}

/** The events of one answer, as they arrive. */
async function* events(res: Response): AsyncGenerator<any> {
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  for (let rest = ""; ;) {
    const { value, done } = await reader.read();
    if (done) return;
    const lines = (rest + value).split("\n");
    rest = lines.pop()!;
    for (const line of lines) if (line.startsWith("data:") && !line.includes("[DONE]")) yield JSON.parse(line.slice(5));
  }
}

/** A plan can offer other models than a key does. */
async function modelFor(plan: boolean, signal?: AbortSignal) {
  const wanted = AIS.chatgpt.model;
  if (!plan) return wanted;
  const { data = [] } = await (await send("models", true, undefined, signal)).json() as { data?: { id: string; visibility?: string }[] };
  const ids = data.filter((m) => !m.visibility || m.visibility === "list").map((m) => m.id);
  return !ids.length || ids.includes(wanted) ? wanted : ids.find((id) => id.endsWith("-sol")) ?? ids[0];
}

export const chatgpt: Brain = async (ask: Ask) => {
  const { system, prompt, schema, web, offline, data, kits, effort, maxCostUsd, signal, onActivity, onPartial, onCost } = ask;
  const by = chatgptBy(!!(ask.secret || data || kits?.list.some((k) => !k.open)));
  if (!by) throw new AgentError(chatgptBy() ? tr`This work reads private things, and you haven't allowed that on your ChatGPT plan. Allow it in Settings, or add an OpenAI or Anthropic key.` : tr`Connect ChatGPT in Settings first.`, 0);
  const plan = by === "plan";
  const desk = openDesk(ask, false, () => worth() > maxCostUsd * 0.7);
  const { looks, used } = desk;
  // The name of a tool is limited to 64 letters.
  const lookups = new Map((kits?.list ?? []).flatMap((kit) => kit.tools.map((t) => ({ kit, t }))).map((x, i) => [`${x.kit.id}_${x.t.name}`.replace(/[^\w-]/g, "_").slice(0, 60) + `_${i}`, x]));
  const own = (mine: boolean) => [...lookups].filter(([, { kit }]) => !!kit.own === mine).map(([name, { t }]) => ({ type: "function", name, description: t.description, strict: false, parameters: { properties: {}, ...t.inputSchema, type: "object" } }));

  // On a plan nothing is paid, but the same limit keeps a job from using up the week.
  let spent = 0, found = 0;
  const worth = () => spent + found * OPENAI_PRICES.search;
  const paid = () => (plan ? 0 : worth());
  // Until OpenAI says what a request used, the app guesses: about four letters for a token, and a fifth more to stay on the safe side.
  let guess = 0;
  const count = () => onCost?.(plan ? 0 : Math.min(maxCostUsd, worth() + guess * 1.2));
  const input: any[] = [{ role: "user", content: prompt }];
  try {
    count();
    const model = await modelFor(plan, signal);
    for (let turn = 0; turn < 40; turn++) {
      if (worth() >= maxCostUsd) throw new Error(TOO_EXPENSIVE);
      const { allowed } = desk;
      const left = web && allowed && worth() <= maxCostUsd * 0.7 && used.searches < allowed.searches ? allowed.searches + allowed.pages - used.searches - used.pages : 0;
      const tools = [...(looks && !allowed ? [PLAN] : []), ...(looks || offline ? [PROGRESS] : []), ...(allowed && data ? [QUERY] : []), ...own(true), ...(allowed ? own(false) : []), ...(left > 0 ? [{ type: "web_search" }] : [])];
      const body = {
        model, instructions: system, input, reasoning: { effort }, include: ["reasoning.encrypted_content"], store: false, stream: true,
        text: { format: { type: "json_schema", name: "answer", schema, strict: true } }, ...(tools.length ? { tools } : {}),
        // A plan doesn't take these two.
        ...(plan ? {} : { max_output_tokens: Math.max(2000, Math.min(64_000, Math.floor((maxCostUsd - worth()) / OPENAI_PRICES.output * 1e6))), ...(left > 0 ? { max_tool_calls: left } : {}) }),
      };
      guess = JSON.stringify(input).length / 4 * OPENAI_PRICES.input / 1e6;
      count();
      const items: any[] = [];
      let end: any, partial = "";
      for await (const e of events(await send("responses", plan, body, signal))) {
        if (e.type === "response.output_text.delta") { onPartial?.(partial += e.delta); guess += e.delta.length / 4 * OPENAI_PRICES.output / 1e6; }
        else if (e.type === "response.output_item.added") partial = "";
        else if (e.type === "response.output_item.done") {
          items.push(e.item);
          if (e.item.type === "web_search_call") {
            const a = e.item.action ?? {};
            if (a.type === "search") { used.searches++; found++; onActivity?.("search", a.query || [a.queries ?? []].flat().join(", ")); } else { used.pages++; if (a.type === "open_page" && a.url) onActivity?.("read", a.url); }
            count();
          }
        } else if (/^response\.(completed|failed|incomplete)$/.test(e.type)) end = e.response;
        else if (e.type === "error") throw new ApiError(0, e.error ?? e);
      }
      const u = end?.usage;
      if (u) {
        const { cached_tokens: read = 0, cache_write_tokens: wrote = 0 } = u.input_tokens_details ?? {};
        spent += ((u.input_tokens - read - wrote) * OPENAI_PRICES.input + read * OPENAI_PRICES.cacheRead + wrote * OPENAI_PRICES.cacheWrite + u.output_tokens * OPENAI_PRICES.output) / 1e6 * (u.input_tokens > LONG ? 2 : 1);
      } else spent += guess * 1.2;
      guess = 0;
      count();
      if (!end) throw new Error(tr`The connection to OpenAI broke off. Try again.`);
      if (end.status === "failed") throw new ApiError(0, end.error ?? {});
      if (end.status === "incomplete") throw new Error(end.incomplete_details?.reason === "max_output_tokens" ? TOO_EXPENSIVE : tr`ChatGPT stopped before finishing, because its safety filter stepped in.`);

      const calls = items.filter((x) => x.type === "function_call");
      if (!calls.length) {
        const parts = items.filter((x) => x.type === "message").at(-1)?.content;
        // It only searched or thought, so it isn't done yet.
        if (!parts?.length && items.length) { input.push(...items); continue; }
        if (!parts?.length) throw new Error(tr`It finished without delivering anything.`);
        const no = parts.find((x: any) => x.type === "refusal");
        if (no) throw new Error(tr`ChatGPT didn't want to do this: ${no.refusal}`);
        let value: unknown;
        try { value = JSON.parse(parts.map((x: any) => x.text ?? "").join("")); } catch { throw new Error(tr`The answer came back in a form the app couldn't read. Trying again usually helps.`); }
        return { value, costUsd: paid(), searches: used.searches };
      }
      const answers = await Promise.all(calls.map(async ({ name, arguments: raw, call_id }) => {
        let said: Said;
        try {
          const a = JSON.parse(raw || "{}"), look = lookups.get(name);
          said = name === "plan" && looks ? desk.plan(String(a.plan), (["quick", "focused", "deep"].includes(a.depth) ? a.depth : "quick") as Depth)
            : name === "progress" ? desk.step(String(a.step)) : name === "query" && data ? await desk.query(String(a.why), String(a.collection), a.pipeline)
              : look ? await desk.lookup(look.kit, look.t.name, a) : { text: "This isn't switched on.", isError: true };
        } catch { said = { text: "The app couldn't read this. Check the form and try once more.", isError: true }; }
        return { type: "function_call_output", call_id, output: said.isError ? `Error: ${said.text}` : said.images?.length ? [{ type: "input_text", text: said.text }, ...said.images.map((x) => ({ type: "input_image", image_url: `data:${x.type};base64,${x.data}` }))] : said.text };
      }));
      if (signal?.aborted) throw new Error(tr`Stopped.`);
      input.push(...items, ...answers);
    }
    throw new Error(tr`It took too many turns and was stopped.`);
  } catch (e) {
    if (signal?.aborted) throw new AgentError(tr`Stopped.`, paid());
    throw new AgentError(e instanceof SignInError ? e.message : explainOpenAi(e, plan), paid());
  }
};
