// Puts a finished text on the person's own blog. Employees can't reach this: it only runs when the person presses the button, for a text they said yes to.
import { tr } from "../shared/language.ts";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Markdown, { defaultUrlTransform } from "react-markdown";
import remarkGfm from "remark-gfm";
import { withTables } from "../shared/report.ts";
import { explain, trouble, type Secret, type ToolSource } from "./connections.ts";
import { Refused } from "./office.ts";

export type Post = { title: string; /** For search results and lists of posts. */ about: string; /** Markdown. */ text: string; /** A draft can only be seen by whoever runs the blog. */ live: boolean; /** The finished pictures in the text, by their id. */ pictures?: { id: string; title: string; png: Buffer }[] };
export type Publisher = (secret: Secret, post: Post) => Promise<{ url: string }>;

async function ask(secret: Secret, path: string, body?: object | Buffer, more: Record<string, string> = {}): Promise<any> {
  if (!("url" in secret)) throw new Refused(tr`The address of the blog is missing. Connect it again.`);
  let res: Response, text: string;
  try {
    res = await fetch(`${secret.url}/wp-json/wp/v2/${path}`, { method: body ? "POST" : "GET", redirect: "error", signal: AbortSignal.timeout(30_000), headers: { ...secret.headers, "content-type": "application/json", ...more }, ...(body ? { body: Buffer.isBuffer(body) ? new Uint8Array(body) : JSON.stringify(body) } : {}) });
    text = await res.text();
  } catch (e) { throw body ? new Refused(tr`The blog didn't answer. The text may or may not be there, so look at your blog before you try again.`) : explain(e, secret); }
  if (!res.ok) throw explain(Object.assign(new Error(`Error POSTing to endpoint: ${text}`), { code: res.status }), secret);
  try { return JSON.parse(text); } catch { throw trouble(tr`This address answered, but not like a WordPress blog.`, "", [{ text: tr`Write the address of the blog itself, such as https://example.com, or https://example.com/blog if WordPress is there.` }]); }
}

/** The text without any code from it, and only with pictures that are on the blog already. */
export const html = (text: string, pictures: Record<string, string> = {}) => renderToStaticMarkup(createElement(Markdown, { remarkPlugins: [remarkGfm], urlTransform: (url) => (url.startsWith("visual:") ? url : defaultUrlTransform(url)), components: { img: ({ src, alt }) => { const at = pictures[String(src).replace("visual:", "")]; return at ? createElement("img", { src: at, alt: String(alt).replace(/, \d+ × \d+$/, "") }) : null; } }, children: withTables(text) }));

export const wordpress: ToolSource & { publish: Publisher } = {
  async look(secret) {
    const me = await ask(secret, "users/me?context=edit");
    if (!me?.id) throw new Refused(tr`This address answered, but not like a WordPress blog.`);
    if (!me.capabilities?.edit_posts) throw trouble(tr`This user can't write posts on the blog.`, "", [{ text: tr`Use a user with the role Author or Editor.` }]);
    return [];
  },
  open: async () => { throw new Refused(tr`Employees can't open the blog.`); },
  async publish(secret, { title, about, text, live, pictures = [] }) {
    // The first picture goes on top, where the blog's design wants it. One that doesn't arrive holds nothing up.
    const there: Record<string, string> = {};
    let top: number | undefined;
    for (const p of pictures) {
      const name = p.title.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "picture";
      const m = await ask(secret, "media", p.png, { "content-type": "image/png", "content-disposition": `attachment; filename="${name}.png"` }).catch(() => undefined);
      if (top === undefined && Number(m?.id)) top = Number(m.id);
      else if (/^https?:\/\//.test(m?.source_url ?? "")) there[p.id] = m.source_url;
    }
    const made = await ask(secret, "posts", { title, excerpt: about, content: html(text, there), ...(top ? { featured_media: top } : {}), status: live ? "publish" : "draft" });
    const url = live ? made.link : `${(secret as { url: string }).url}/wp-admin/post.php?post=${Number(made.id)}&action=edit`;
    if (!/^https?:\/\//.test(url ?? "")) throw new Refused(tr`The blog took the text, but didn't say where it is. Look for it there.`);
    return { url };
  },
};
