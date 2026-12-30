// Reads an inbox. It opens it in a way that can't change anything: mail stays unread, and there is no way to send.
import { tr } from "../shared/language.ts";
import { ImapFlow } from "imapflow";
import PostalMime from "postal-mime";
import type { Kit, Secret, ToolSource } from "./connections.ts";
import { cut, helped, hide, trouble, words } from "./connections.ts";
import { Refused } from "./office.ts";

const MOST = 40; // Emails in one list.
const EACH = 2000; // Letters of one email.
const BIG = 3_000_000; // Bytes read of one email. Attachments beyond this don't matter, because only their names are shown.

const TOOLS: Kit["tools"] = [
  { name: "list_emails", description: `Lists emails in the inbox, newest first, at most ${MOST}: id, date, sender, subject and if it was read. Doesn't show the text.`,
    inputSchema: { type: "object", properties: {
      since: { type: "string", description: "Only emails that arrived on this day or later, such as 2026-01-31." },
      unread: { type: "boolean", description: "Only emails nobody has opened." }, from: { type: "string", description: "Only from senders with this text in the name or address." },
      words: { type: "string", description: "Only emails with these words in the subject or text." },
    } } },
  { name: "read_emails", description: "Opens up to 10 emails at once and gives their text. Leave out newsletters, receipts and advertising.",
    inputSchema: { type: "object", properties: { ids: { type: "array", items: { type: "integer" }, maxItems: 10 } }, required: ["ids"] } },
];
export const EMAIL_LOOKUPS = [{ name: "list_emails", about: "See who wrote, when and about what", on: true }, { name: "read_emails", about: "Read the text of emails", on: true }];

/** Whoever has these can take over an account, so no employee ever sees them. */
const CODES = /(password|passcode|senha|contraseña)|(verif|confirm|security|login|log-in|sign-in|acesso|seguran|segurid|one-time|2fa|otp)\S*.{0,40}(code|c[oó]digo|link|alert|alerta)|(code|c[oó]digo).{0,30}(verif|confirm|security|login|acesso|seguran|segurid)|(sign|log)[- ]?in (attempt|link|code)|\b\d{6}\b.{0,30}(code|c[oó]digo)|(code|c[oó]digo).{0,30}\b\d{6}\b/i;
const ROBOT = /(no|not)[-_.]?reply|account|secur|auth|verif|login|notif|mailer|password/i;
/** A customer who writes "I forgot my password" is not one of them. */
export const isCode = (subject: string, from = "") => ROBOT.test(from) && CODES.test(subject);

/** The text of an email that only has a designed version. */
export const plain = (html: string) => html.replace(/<(style|script|head|title)\b[\s\S]*?<\/\1>/gi, " ").replace(/<(br|\/p|\/div|\/tr|\/li|\/h\d)\b[^>]*>/gi, "\n").replace(/<[^>]+>/g, " ")
  .replace(/&nbsp;|&#160;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&amp;/g, "&");
/** Answers repeat everything that came before. Only the new part matters. */
const fresh = (text: string) => text.replace(/\r/g, "").replace(/\n[ \t]*(On|Em|El) [^\n]{5,200}(\n[^\n]{0,100})?(wrote|escreveu|escribió):\s*\n[\s\S]*$/i, "\n[older messages left out]").split("\n").filter((l) => !/^\s*>/.test(l)).join("\n").replace(/[ \t\u200b\u200c\u034f\u00ad]+/g, " ").replace(/\n\s*\n\s*/g, "\n\n").trim();

function explain(e: any, s: Secret & { host: string }): Refused {
  if (e instanceof Refused) return e;
  const text = `${e?.code} ${e?.message} ${e?.responseText ?? ""} ${e?.serverResponseCode ?? ""}`;
  if (e?.authenticationFailed || /auth|credential|login/i.test(text)) {
    const google = /gmail|google/.test(s.host), link = google ? "https://myaccount.google.com/apppasswords" : undefined;
    return helped(trouble(tr`The inbox didn't accept this address and password.`, words(hide(String(e?.responseText ?? ""), s)), [
      { text: google ? tr`Gmail needs an app password here, not your usual one.` : tr`Many email companies need a separate app password for this, not your usual one.`, link, when: /app(lication)?[- ](specific )?password/i },
      ...(google ? [{ text: tr`Google deletes app passwords when you change your usual password. Then create a new one.`, link }] : []),
      { text: tr`With a company address, an administrator may have switched off app passwords, or reading mail from other apps (IMAP).` },
    ])) as Refused;
  }
  if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED/i.test(text)) return new Refused(tr`There is no mail server at this address. Check it with your email company.`);
  return new Refused(tr`The mail server didn't answer as expected. Try again in a moment.`);
}

async function connect(s: Secret) {
  if (!("host" in s)) throw new Refused(tr`The address of the inbox is missing.`);
  if (/(^|\.)(outlook|office365|hotmail|live)\.com$/i.test(s.host) || /@(outlook|hotmail|live|msn)\./i.test(s.user)) throw new Refused(tr`Microsoft stopped accepting passwords for reading mail, so the app can't open Outlook or Hotmail yet. You can forward the mail to an inbox at Gmail and connect that one.`);
  const local = /^(localhost|127\.0\.0\.1)$/.test(s.host);
  const client = new ImapFlow({ host: s.host, port: s.port, secure: s.port === 993, ...(s.port !== 993 && !local ? { doSTARTTLS: true } : {}), auth: { user: s.user, pass: s.password }, logger: false,
    connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 60_000 });
  client.on("error", () => {}); // The next question reports it.
  try {
    await client.connect();
    await client.mailboxOpen("INBOX", { readOnly: true });
    return client;
  } catch (e) {
    client.close();
    throw explain(e, s);
  }
}

export const email: ToolSource = {
  async look(secret) {
    const client = await connect(secret);
    await client.logout().catch(() => {});
    return EMAIL_LOOKUPS;
  },
  async open(secret, connection) {
    const client = await connect(secret);
    const who = (a?: { name?: string; address?: string }[]) => a?.map((x) => (x.name ? `${x.name} <${x.address}>` : x.address)).join(", ") || "unknown";
    const list = async (q: any) => {
      const since = q.since ? new Date(q.since) : undefined;
      if (since && isNaN(+since)) throw new Refused("Write the day like 2026-01-31.");
      const word = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 200) : undefined);
      const query = { ...(since ? { since } : {}), ...(q.unread ? { seen: false } : {}), ...(word(q.from) ? { from: word(q.from) } : {}), ...(word(q.words) ? { text: word(q.words) } : {}) };
      const found = (await client.search(Object.keys(query).length ? query : { all: true }, { uid: true })) || [];
      if (!found.length) return "No emails.";
      const newest = found.slice(-MOST);
      const mails = await client.fetchAll(newest, { uid: true, envelope: true, flags: true, internalDate: true }, { uid: true });
      const lines = mails.sort((a, b) => b.uid - a.uid).map((m) => {
        const subject = m.envelope?.subject ?? "";
        return isCode(subject, m.envelope?.from?.[0]?.address) ? `${m.uid} | [hidden, because it's about signing in]` : `${m.uid} | ${new Date(m.internalDate ?? 0).toISOString().slice(0, 16)} | ${who(m.envelope?.from)} | ${subject.slice(0, 150)}${m.flags?.has("\\Seen") ? "" : " | unread"}`;
      });
      return `${lines.join("\n")}${found.length > MOST ? `\n[${found.length} emails match. Only the newest ${MOST} are here.]` : ""}`;
    };
    const read = async (q: any) => {
      const ids = (Array.isArray(q.ids) ? q.ids : []).filter((x: unknown) => Number.isInteger(x) && (x as number) > 0).slice(0, 10) as number[];
      if (!ids.length) throw new Refused("Say which emails, with the ids from list_emails.");
      const out: string[] = [];
      for (const m of await client.fetchAll(ids, { uid: true, envelope: true, source: { maxLength: BIG } }, { uid: true })) {
        const subject = m.envelope?.subject ?? "";
        if (isCode(subject, m.envelope?.from?.[0]?.address)) { out.push(`Email ${m.uid}: hidden, because it's about signing in.`); continue; }
        const mail = await PostalMime.parse(m.source!);
        const text = fresh(mail.text?.trim() ? mail.text : plain(mail.html ?? ""));
        out.push([`Email ${m.uid}`, `From: ${who(m.envelope?.from)}`, `Date: ${m.envelope?.date ? new Date(m.envelope.date).toISOString() : "unknown"}`, `Subject: ${subject}`,
          ...(mail.attachments.length ? [`Attachments, not opened: ${mail.attachments.map((a) => a.filename ?? a.mimeType).slice(0, 10).join(", ")}`] : []), "", text.length > EACH ? `${text.slice(0, EACH)}\n[cut here]` : text || "[no text]"].join("\n"));
      }
      return out.join("\n\n---\n\n") || "These emails aren't there anymore.";
    };
    const on = connection.tools.filter((t) => t.on).map((t) => t.name);
    return {
      id: connection.id, name: connection.name, tools: TOOLS.filter((t) => on.includes(t.name)),
      async call(name, input) {
        if (!on.includes(name)) throw new Refused("This isn't switched on.");
        try { return cut(await (name === "list_emails" ? list(input) : read(input)), 20_000); } catch (e) { throw explain(e, secret as Secret & { host: string }); }
      },
      close: async () => { await client.logout().catch(() => client.close()); },
    };
  },
};
