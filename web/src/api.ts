import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { readCompany, type Company, type Files } from "../../shared/model.ts";

export type Home = { companies: { id: string; name: string; team: { color: string; shape: string }[] }[]; /** Has a key for Claude, and for DeepSeek. */ connected: boolean; deepseek: boolean; practice: boolean };
/** One saved change to a file. A recorded day is a list of them. */
export type Change = { at: string; path: string; text: string | null };

export async function call<T = any>(path: string, data?: object): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/${path}`, data ? { method: "POST", body: JSON.stringify(data) } : undefined);
  } catch { throw new Error("The app isn't answering. Check that its window is still open."); }
  const body = await res.json();
  if (!res.ok || body.error) throw Object.assign(new Error(body.error), { trouble: body.trouble });
  return body;
}

/** Like call, for an answer that arrives line by line. */
export async function* stream<T = any>(path: string, data: object, signal: AbortSignal): AsyncGenerator<T> {
  let res: Response;
  try {
    res = await fetch(`/api/${path}`, { method: "POST", body: JSON.stringify(data), signal });
  } catch { throw new Error("The app isn't answering. Check that its window is still open."); }
  if (res.headers.get("content-type") === "application/json") throw new Error((await res.json()).error);
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  for (let rest = ""; ;) {
    const { value, done } = await reader.read();
    if (done) return;
    const lines = (rest + value).split("\n");
    rest = lines.pop()!;
    for (const line of lines) yield JSON.parse(line);
  }
}

export type Office = {
  c: Company; now: Date; live: boolean; /** Has a key for Claude. */ connected?: boolean; recording: boolean; recorded: boolean;
  /** Sends an action to the app. Errors appear at the top of the screen. Returns undefined when it fails. */
  act: (action: { type: string; [k: string]: unknown }) => Promise<{ result: any } | undefined>;
  open: (view: string) => void;
};
export const OfficeContext = createContext<Office>(null!);
export const useOffice = () => useContext(OfficeContext);

/** The text every employee gets, ready to read and change. */
export function useAbout() {
  const { c, act } = useOffice();
  return { name: c.name, text: c.about.trim(), onSave: (about: string) => act({ type: "saveCompany", changes: { about } }) };
}

/** Follows a company's files. */
export function useCompany(id: string | undefined) {
  const [state, set] = useState<{ id: string; files: Files; recording: boolean; recorded: boolean }>();
  const [error, setError] = useState("");
  const version = useRef("");
  const load = useCallback(async () => {
    if (!id) return;
    try {
      const r = await call(`companies/${id}?v=${encodeURIComponent(version.current)}`);
      if (!r.same) { version.current = r.version; set({ ...r, id }); }
      setError("");
    } catch (e) { setError((e as Error).message); }
  }, [id]);
  useEffect(() => { version.current = ""; load(); const t = setInterval(load, 1200); return () => clearInterval(t); }, [load]);
  const current = state?.id === id ? state : undefined;
  const parsed = useMemo(() => {
    if (!current) return {};
    try { return { company: readCompany(current.files) }; } catch (e) { return { broken: (e as Error).message }; }
  }, [current]);
  return { ...parsed, recording: !!current?.recording, recorded: !!current?.recorded, error: error || parsed.broken || "", load };
}

export function useNow(every = 5000) {
  const [now, set] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => set(new Date()), every); return () => clearInterval(t); }, [every]);
  return now;
}
