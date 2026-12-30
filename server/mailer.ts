// Sends a report to the person who runs the company, and to nobody else. Employees can't reach this: it only runs when the person presses the button.
import { tr } from "../shared/language.ts";
import nodemailer from "nodemailer";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { MAILS } from "../shared/connections.ts";
import { plain, siteOf, type Source } from "../shared/model.ts";
import type { Secret } from "./connections.ts";
import { withTables } from "../shared/report.ts";
import { Refused } from "./office.ts";

export type Letter = { to: string; subject: string; /** Markdown. */ text: string; sources: Source[]; /** One line under the report. */ foot: string };
export type Sender = (secret: Secret, from: string | undefined, letter: Letter) => Promise<void>;

const style = (css: string) => ({ style: Object.fromEntries(css.split(";").filter(Boolean).map((x) => x.split(":").map((y) => y.trim()))) });
/** The same limits as on the screen: no images, because one could tell its owner that you opened it, and no code from the report. */
export const page = ({ text, sources, foot }: Pick<Letter, "text" | "sources" | "foot">) => `<!doctype html><meta charset="utf-8"><body style="margin:0;padding:24px;background:#ffffff;color:#1c1c1f;font:16px/1.55 -apple-system,Segoe UI,Arial,sans-serif"><div style="max-width:640px;margin:0 auto">${renderToStaticMarkup(createElement(Markdown, {
  remarkPlugins: [remarkGfm],
  components: {
    img: () => null,
    a: ({ href, children }) => createElement("a", { href }, String(children) === href ? siteOf(href!) : children),
    table: ({ children }) => createElement("table", style("borderCollapse:collapse;width:100%"), children),
    th: ({ children }) => createElement("th", style("border:1px solid #d5d4d8;padding:7px 10px;textAlign:left"), children),
    td: ({ children }) => createElement("td", style("border:1px solid #d5d4d8;padding:7px 10px;textAlign:left"), children),
  },
}, withTables(text).replace(/!\[([^\]]+)\]\(visual:[^)]*\)/g, `*${tr`Picture: $1. Open it in the app.`}*`)))}${sources.length ? `<p style="color:#6b6a75;font-size:13px;margin-top:28px">${renderToStaticMarkup(createElement("span", null, `${tr`Sources`}: `, ...sources.flatMap((s, i) => [i ? ", " : "", createElement("a", { href: s.url, style: { color: "#6b6a75" } }, s.title || siteOf(s.url))])))}</p>` : ""}<p style="color:#6b6a75;font-size:13px;margin-top:28px">${renderToStaticMarkup(createElement("span", null, foot))}</p></div></body>`;

/** Where each email company takes mail, for the same app password that reads it. */
export async function deliver(server: { host: string; port: number; secure: boolean; requireTLS?: boolean }, auth: { user: string; pass: string }, { to, subject, text, sources, foot }: Letter) {
  const mail = nodemailer.createTransport({ ...server, auth, connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000, disableFileAccess: true, disableUrlAccess: true });
  try {
    await mail.sendMail({ from: { name: "Organization Zero", address: auth.user }, to: { name: "", address: to }, subject: subject.replace(/\s+/g, " ").slice(0, 150), text: `${plain({ text, sources })}\n\n${foot}`, html: page({ text, sources, foot }) });
  } catch (e: any) {
    if (e?.code === "EAUTH") throw new Refused(tr`Your inbox didn't accept the app password for sending. Connect it again with a new app password, or choose your own email app in Settings.`);
    if (["EENVELOPE", "EMESSAGE"].includes(e?.code)) throw new Refused(tr`Your inbox refused to send this. Check your address in Settings.`);
    throw new Refused(tr`The mail server didn't answer. Nothing was sent. Try again in a moment.`);
  } finally { mail.close(); }
}

export const sendMail: Sender = async (secret, from, letter) => {
  const smtp = MAILS.find((m) => m.id === from)?.smtp;
  if (!smtp || !("host" in secret)) throw new Refused(tr`The app can't send from this inbox. Choose another way in Settings.`);
  const [host, port] = smtp;
  await deliver({ host, port, secure: port === 465, requireTLS: port !== 465 }, { user: secret.user, pass: secret.password }, letter);
};
