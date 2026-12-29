// Which AI does the work, and how to connect it.
import { useState } from "react";
import type { Ai, Settings } from "../../shared/model.ts";
import { call, type Home } from "./api.ts";
import { Choice, Dialog } from "./parts.tsx";

type Two = Pick<Settings, "ai" | "leadAi">;
export const isConnected = (h: Home) => h.claude || h.chatgpt;
/** What a new company starts with: what is connected, and the cheaper mix when there is a DeepSeek key. */
export const startingAi = (h: Home): Two => { const main = h.chatgpt && !h.claude ? "chatgpt" : "claude"; return { ai: h.deepseek ? "deepseek" : main, leadAi: main }; };

const EACH: [Ai, string, string][] = [["claude", "Claude Sonnet", "A good balance."], ["opus", "Claude Opus", "The strongest, at twice the price of Sonnet."], ["chatgpt", "ChatGPT", "GPT-6.2 Sol, at the price of Sonnet."], ["deepseek", "DeepSeek", "The cheapest."]];

/** One question for most people. Who wants more can choose for each group. */
export function AiChoice({ value, leads, onChange }: { value: Two; /** Somebody leads others. */ leads: boolean; onChange: (v: Two) => void }) {
  const { ai, leadAi } = value;
  const main = leadAi === "chatgpt" ? "chatgpt" as const : "claude" as const;
  const same = !leads || ai === leadAi;
  const is = same && ai === "claude" ? "claude" : same && ai === "chatgpt" ? "chatgpt" : ai === "deepseek" && (!leads || leadAi === "claude" || leadAi === "chatgpt") ? "mix" : "own";
  const [own, setOwn] = useState(is === "own");
  return (
    <>
      <Choice label="Which AI does the work" value={own ? "own" : is} onChange={(v) => { setOwn(v === "own"); if (v === "claude" || v === "chatgpt") onChange({ ai: v, leadAi: v }); if (v === "mix") onChange({ ai: "deepseek", leadAi: main }); }}
        options={[["claude", "Claude for everyone", "Claude Sonnet, and Claude Opus for the final result of a plan."], ["chatgpt", "ChatGPT for everyone", "GPT-6.2 Sol. With a key it costs the same as Sonnet. It can also use the ChatGPT plan you already pay for."],
          ["mix", "The cheaper mix", `${main === "chatgpt" ? "ChatGPT" : "Claude"} leads, checks and writes the final result, and employees use DeepSeek, which costs 7 to 17 times less for each word. DeepSeek doesn’t promise to keep what you send out of its training, so jobs that read your private tools stay on ${main === "chatgpt" ? "ChatGPT" : "Claude"}. Their reports can still reach colleagues on DeepSeek.`],
          ["own", "Choose for each group", undefined]]} />
      {own && <div className="groups">
        {leads && <Choice label="Who leads the team" value={leadAi} onChange={(v) => onChange({ ai, leadAi: v })} options={EACH} />}
        <Choice label={leads ? "Everyone else" : "Everyone"} value={ai} onChange={(v) => onChange({ ai: v, leadAi })} options={EACH} />
      </div>}
    </>
  );
}

const PLACES: Record<"claude" | "chatgpt" | "deepseek" | "photos", [name: string, start: string]> = { claude: ["Anthropic", "sk-ant-…"], chatgpt: ["OpenAI", "sk-proj-…"], deepseek: ["DeepSeek", "sk-…"], photos: ["OpenRouter", "sk-or-…"] };
function KeyForm({ ai, has, onSaved }: { ai: keyof typeof PLACES; has: boolean; onSaved: () => void }) {
  const [name, start] = PLACES[ai];
  const [key, setKey] = useState("");
  const [state, setState] = useState("");
  return (
    <form className="row keyform" onSubmit={async (e) => {
      e.preventDefault();
      try { await call("key", { key, ai }); setKey(""); setState("Saved"); onSaved(); } catch (x) { setState((x as Error).message); }
    }}>
      <input type="password" autoComplete="off" required aria-label={`${name} key`} placeholder={has ? `Replace the ${name} key` : `${name} key, ${start}`} value={key} onChange={(e) => setKey(e.target.value)} />
      <button className="btn">Save key</button>{state && <span role="status">{state}</span>}
    </form>
  );
}
const Out = ({ to, children }: { to: string; children: string }) => <a href={to} target="_blank" rel="noreferrer">{children}</a>;

/** The accounts the team can work with. One is enough. */
export function ConnectAi({ home, onChange, onLeave, mix = true }: { home: Home; onChange: () => void; /** The person goes to OpenAI's page now, and comes back later. */ onLeave?: () => void; /** Also shows DeepSeek. */ mix?: boolean }) {
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const tell = async (data: object) => { setError(""); try { return await call("chatgpt", data); } catch (e) { setError((e as Error).message); } finally { onChange(); } };
  const on = home.plan === "on";
  return (
    <div className="ais">
      <section><header><b>Claude</b><small>{home.claude ? "Connected with your key" : "Not connected"}</small></header>
        <KeyForm ai="claude" has={home.claude} onSaved={onChange} />
        <p className="soft">Create a key in the <Out to="https://platform.claude.com">Claude Console</Out>. Do you pay for Claude Max, Ultra or Team? Those plans include <Out to="https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan">API credits every month</Out> that you can use here, with a key from the Console account linked to your plan. Anthropic doesn’t let apps like this one sign in with a Claude plan.</p></section>
      <section><header><b>ChatGPT</b><small>{on ? "Using ChatGPT plan" : home.plan === "again" ? "Your sign-in ended" : home.openaiKey ? "Connected with your key" : "Not connected"}</small></header>
        {on ? <>
          <div className="row"><a className="btn" href="https://chatgpt.com/settings/usage" target="_blank" rel="noreferrer">Manage usage</a>
            <button type="button" className="btn" onClick={async () => { const r = await tell({ type: "out" }); if (r) setNote(r.told ? "Signed out." : "Signed out here. OpenAI didn’t answer, so also disconnect Organization Zero in ChatGPT’s settings."); }}>Sign out</button></div>
          <label className="allow"><input type="checkbox" checked={!!home.planSecret} onChange={(e) => tell({ type: "secret", on: e.target.checked })} /><span><b>Also use my plan for jobs that read my private tools</b><small>Such as your email or database. OpenAI doesn’t say if what goes through a plan stays out of its training, so check the data controls in ChatGPT’s settings first. When this is off, those jobs need a key.</small></span></label>
        </> : <div className="row"><button type="button" className="btn main" onClick={() => setAsking(true)}>Continue with ChatGPT</button><span className="soft">Uses the limits of your ChatGPT Plus or Pro plan, without a key.</span></div>}
        {(error || note) && <p role="status">{error || note}</p>}
        <KeyForm ai="chatgpt" has={home.openaiKey} onSaved={onChange} />
        <p className="soft">{on ? "While you’re signed in, your plan comes first. A key is used for what your plan isn’t allowed to do." : <>Or use a key from the <Out to="https://platform.openai.com/api-keys">OpenAI platform</Out>. It’s paid apart from a ChatGPT plan.</>}</p></section>
      {mix && <section><header><b>DeepSeek</b><small>{home.deepseek ? "Connected with your key" : "Optional"}</small></header>
        <KeyForm ai="deepseek" has={home.deepseek} onSaved={onChange} />
        <p className="soft">Only for the cheaper mix. Create a key on the <Out to="https://platform.deepseek.com">DeepSeek platform</Out> and add a small credit there.</p></section>}
      {mix && <section><header><b>Photos for visuals</b><small>{home.photos ? "Connected with your key" : "Optional"}</small></header>
        <KeyForm ai="photos" has={home.photos} onSaved={onChange} />
        <p className="soft">With this, employees who make visuals can also have photos made by an AI, for a few cents each. Without it they draw. Create a key on <Out to="https://openrouter.ai/settings/keys">OpenRouter</Out>.</p></section>}
      {asking && <Dialog title="Use your ChatGPT plan" onClose={() => setAsking(false)}>
        <p>Your team’s work will count toward the limits of your ChatGPT plan, the same ones you use in ChatGPT itself.</p>
        <ul className="plain">
          <li><b>It also works in the background.</b> Routines and plans you approved use your plan while this app is open, also when you’re not looking.</li>
          <li><b>What OpenAI gets:</b> your texts about the company, the rules, the jobs, and what employees find and write. Your ChatGPT settings decide what OpenAI may do with it.</li>
          <li><b>What the app keeps:</b> only the sign-in, in a file on this computer. It never sees your password or your chats.</li>
          <li><b>You can stop any time</b> here in Settings. The daily money limit doesn’t count this work, but the limit of each job does.</li>
        </ul>
        {error && <p className="banner" role="alert">{error}</p>}
        <div className="row"><button type="button" className="btn main" onClick={async () => { const r = await tell({ type: "start", back: location.hash }); if (r) { onLeave?.(); location.href = r.url; } }}>Continue with ChatGPT</button><button type="button" className="btn" onClick={() => setAsking(false)}>Not now</button></div>
      </Dialog>}
    </div>
  );
}

/** Said once, after the first sign-in. */
export function PlanHello({ home }: { home: Home }) {
  const [seen, setSeen] = useState(() => !!localStorage.getItem("chatgpt-plan"));
  if (seen || home.plan !== "on") return null;
  const close = () => { localStorage.setItem("chatgpt-plan", "seen"); setSeen(true); };
  return <Dialog title="You’re using your ChatGPT plan" onClose={close}><p>Eligible usage in this app uses your ChatGPT plan. A new company starts with it when nothing else is connected. For one you already have, choose “ChatGPT for everyone” in its Settings.</p><div className="row"><button className="btn main" onClick={close}>Got it</button></div></Dialog>;
}
