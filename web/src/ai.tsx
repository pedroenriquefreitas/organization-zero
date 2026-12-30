// Which AI does the work, and how to connect it.
import { tr } from "../../shared/language.ts";
import { useState } from "react";
import type { Ai, Settings } from "../../shared/model.ts";
import { call, type Home } from "./api.ts";
import { Choice, Dialog } from "./parts.tsx";

type Two = Pick<Settings, "ai" | "leadAi">;
export const isConnected = (h: Home) => h.claude || h.chatgpt;
/** What a new company starts with: what is connected, and the cheaper mix when there is a DeepSeek key. */
export const startingAi = (h: Home): Two => { const main = h.chatgpt && !h.claude ? "chatgpt" : "claude"; return { ai: h.deepseek ? "deepseek" : main, leadAi: main }; };

const EACH: [Ai, string, string][] = [["claude", "Claude Sonnet", tr`A good balance.`], ["opus", "Claude Opus", tr`The strongest, at twice the price of Sonnet.`], ["chatgpt", "ChatGPT", tr`GPT-6.2 Sol, at the price of Sonnet.`], ["deepseek", "DeepSeek", tr`The cheapest.`]];

/** One question for most people. Who wants more can choose for each group. */
export function AiChoice({ value, leads, onChange }: { value: Two; /** Somebody leads others. */ leads: boolean; onChange: (v: Two) => void }) {
  const { ai, leadAi } = value;
  const main = leadAi === "chatgpt" ? "chatgpt" as const : "claude" as const;
  const same = !leads || ai === leadAi;
  const is = same && ai === "claude" ? "claude" : same && ai === "chatgpt" ? "chatgpt" : ai === "deepseek" && (!leads || leadAi === "claude" || leadAi === "chatgpt") ? "mix" : "own";
  const [own, setOwn] = useState(is === "own");
  return (
    <>
      <Choice label={tr`Which AI does the work`} value={own ? "own" : is} onChange={(v) => { setOwn(v === "own"); if (v === "claude" || v === "chatgpt") onChange({ ai: v, leadAi: v }); if (v === "mix") onChange({ ai: "deepseek", leadAi: main }); }}
        options={[["claude", tr`Claude for everyone`, tr`Claude Sonnet, and Claude Opus for the final result of a plan.`], ["chatgpt", tr`ChatGPT for everyone`, tr`GPT-6.2 Sol. With a key it costs the same as Sonnet. It can also use the ChatGPT plan you already pay for.`],
          ["mix", tr`The cheaper mix`, tr`${main === "chatgpt" ? "ChatGPT" : "Claude"} leads, checks and writes the final result, and employees use DeepSeek, which costs 7 to 17 times less for each word. DeepSeek doesn’t promise to keep what you send out of its training, so jobs that read your private tools stay on ${main === "chatgpt" ? "ChatGPT" : "Claude"}. Their reports can still reach colleagues on DeepSeek.`],
          ["own", tr`Choose for each group`, undefined]]} />
      {own && <div className="groups">
        {leads && <Choice label={tr`Who leads the team`} value={leadAi} onChange={(v) => onChange({ ai, leadAi: v })} options={EACH} />}
        <Choice label={leads ? tr`Everyone else` : tr`Everyone`} value={ai} onChange={(v) => onChange({ ai: v, leadAi })} options={EACH} />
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
      try { await call("key", { key, ai }); setKey(""); setState(tr`Saved`); onSaved(); } catch (x) { setState((x as Error).message); }
    }}>
      <input type="password" autoComplete="off" required aria-label={tr`${name} key`} placeholder={has ? tr`Replace the ${name} key` : tr`${name} key, ${start}`} value={key} onChange={(e) => setKey(e.target.value)} />
      <button className="btn">{tr`Save key`}</button>{state && <span role="status">{state}</span>}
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
      <section><header><b>{tr`Claude`}</b><small>{home.claude ? tr`Connected with your key` : tr`Not connected`}</small></header>
        <KeyForm ai="claude" has={home.claude} onSaved={onChange} />
        <p className="soft">{tr`Create a key in the`} <Out to="https://platform.claude.com">{tr`Claude Console`}</Out>{tr`. Do you pay for Claude Max, Ultra or Team? Those plans include`} <Out to="https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan">{tr`API credits every month`}</Out> {tr`that you can use here, with a key from the Console account linked to your plan. Anthropic doesn’t let apps like this one sign in with a Claude plan.`}</p></section>
      <section><header><b>{tr`ChatGPT`}</b><small>{on ? tr`Using ChatGPT plan` : home.plan === "again" ? tr`Your sign-in ended` : home.openaiKey ? tr`Connected with your key` : tr`Not connected`}</small></header>
        {on ? <>
          <div className="row"><a className="btn" href="https://chatgpt.com/settings/usage" target="_blank" rel="noreferrer">{tr`Manage usage`}</a>
            <button type="button" className="btn" onClick={async () => { const r = await tell({ type: "out" }); if (r) setNote(r.told ? tr`Signed out.` : tr`Signed out here. OpenAI didn’t answer, so also disconnect Organization Zero in ChatGPT’s settings.`); }}>{tr`Sign out`}</button></div>
          <label className="allow"><input type="checkbox" checked={!!home.planSecret} onChange={(e) => tell({ type: "secret", on: e.target.checked })} /><span><b>{tr`Also use my plan for jobs that read my private tools`}</b><small>{tr`Such as your email or database. OpenAI doesn’t say if what goes through a plan stays out of its training, so check the data controls in ChatGPT’s settings first. When this is off, those jobs need a key.`}</small></span></label>
        </> : <div className="row"><button type="button" className="btn main" onClick={() => setAsking(true)}>{tr`Continue with ChatGPT`}</button><span className="soft">{tr`Uses the limits of your ChatGPT Plus or Pro plan, without a key.`}</span></div>}
        {(error || note) && <p role="status">{error || note}</p>}
        <KeyForm ai="chatgpt" has={home.openaiKey} onSaved={onChange} />
        <p className="soft">{on ? tr`While you’re signed in, your plan comes first. A key is used for what your plan isn’t allowed to do.` : <>{tr`Or use a key from the`} <Out to="https://platform.openai.com/api-keys">{tr`OpenAI platform`}</Out>{tr`. It’s paid apart from a ChatGPT plan.`}</>}</p></section>
      {mix && <section><header><b>DeepSeek</b><small>{home.deepseek ? tr`Connected with your key` : tr`Optional`}</small></header>
        <KeyForm ai="deepseek" has={home.deepseek} onSaved={onChange} />
        <p className="soft">{tr`Only for the cheaper mix. Create a key on the`} <Out to="https://platform.deepseek.com">{tr`DeepSeek platform`}</Out> {tr`and add a small credit there.`}</p></section>}
      {mix && <section><header><b>{tr`Photos for visuals`}</b><small>{home.photos ? tr`Connected with your key` : tr`Optional`}</small></header>
        <KeyForm ai="photos" has={home.photos} onSaved={onChange} />
        <p className="soft">{tr`With this, employees who make visuals can also have photos made by an AI, for a few cents each. Without it they draw. Create a key on`} <Out to="https://openrouter.ai/settings/keys">{tr`OpenRouter`}</Out>.</p></section>}
      {asking && <Dialog title={tr`Use your ChatGPT plan`} onClose={() => setAsking(false)}>
        <p>{tr`Your team’s work will count toward the limits of your ChatGPT plan, the same ones you use in ChatGPT itself.`}</p>
        <ul className="plain">
          <li><b>{tr`It also works in the background.`}</b> {tr`Routines and plans you approved use your plan while this app is open, also when you’re not looking.`}</li>
          <li><b>{tr`What OpenAI gets:`}</b> {tr`your texts about the company, the rules, the jobs, and what employees find and write. Your ChatGPT settings decide what OpenAI may do with it.`}</li>
          <li><b>{tr`What the app keeps:`}</b> {tr`only the sign-in, in a file on this computer. It never sees your password or your chats.`}</li>
          <li><b>{tr`You can stop any time`}</b> {tr`here in Settings. The daily money limit doesn’t count this work, but the limit of each job does.`}</li>
        </ul>
        {error && <p className="banner" role="alert">{error}</p>}
        <div className="row"><button type="button" className="btn main" onClick={async () => { const r = await tell({ type: "start", back: location.hash }); if (r) { onLeave?.(); location.href = r.url; } }}>{tr`Continue with ChatGPT`}</button><button type="button" className="btn" onClick={() => setAsking(false)}>{tr`Not now`}</button></div>
      </Dialog>}
    </div>
  );
}

/** Said once, after the first sign-in. */
export function PlanHello({ home }: { home: Home }) {
  const [seen, setSeen] = useState(() => !!localStorage.getItem("chatgpt-plan"));
  if (seen || home.plan !== "on") return null;
  const close = () => { localStorage.setItem("chatgpt-plan", "seen"); setSeen(true); };
  return <Dialog title={tr`You’re using your ChatGPT plan`} onClose={close}><p>{tr`Eligible usage in this app uses your ChatGPT plan. A new company starts with it when nothing else is connected. For one you already have, choose “ChatGPT for everyone” in its Settings.`}</p><div className="row"><button className="btn main" onClick={close}>{tr`Got it`}</button></div></Dialog>;
}
