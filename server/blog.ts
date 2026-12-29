// Puts a finished text on the person's own blog. Employees can't reach this: it only runs when the person presses the button, for a text they said yes to.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { withTables } from "../shared/report.ts";
import { explain, trouble, type Secret, type ToolSource } from "./connections.ts";
import { Refused } from "./office.ts";

export type Post = { title: string; /** For search results and lists of posts. */ about: string; /** Markdown. */ text: string; /** A draft can only be seen by whoever runs the blog. */ live: boolean };
export type Publisher = (secret: Secret, post: Post) => Promise<{ url: string }>;

async function ask(secret: Secret, path: string, body?: object): Promise<any> {
  if (!("url" in secret)) throw new Refused("The address of the blog is missing. Connect it again.");
  let res: Response, text: string;
  try {
    res = await fetch(`${secret.url}/wp-json/wp/v2/${path}`, { method: body ? "POST" : "GET", redirect: "error", signal: AbortSignal.timeout(30_000), headers: { ...secret.headers, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
    text = await res.text();
  } catch (e) { throw body ? new Refused("The blog didn't answer. The text may or may not be there, so look at your blog before you try again.") : explain(e, secret); }
  if (!res.ok) throw explain(Object.assign(new Error(`Error POSTing to endpoint: ${text}`), { code: res.status }), secret);
  try { return JSON.parse(text); } catch { throw trouble("This address answered, but not like a WordPress blog.", "", [{ text: "Write the address of the blog itself, such as https://example.com, or https://example.com/blog if WordPress is there." }]); }
}

/** The text without pictures and without any code from it. */
export const html = (text: string) => renderToStaticMarkup(createElement(Markdown, { remarkPlugins: [remarkGfm], components: { img: () => null }, children: withTables(text) }));

export const wordpress: ToolSource & { publish: Publisher } = {
  async look(secret) {
    const me = await ask(secret, "users/me?context=edit");
    if (!me?.id) throw new Refused("This address answered, but not like a WordPress blog.");
    if (!me.capabilities?.edit_posts) throw trouble("This user can't write posts on the blog.", "", [{ text: "Use a user with the role Author or Editor." }]);
    return [];
  },
  open: async () => { throw new Refused("Employees can't open the blog."); },
  async publish(secret, { title, about, text, live }) {
    const made = await ask(secret, "posts", { title, excerpt: about, content: html(text), status: live ? "publish" : "draft" });
    const url = live ? made.link : `${(secret as { url: string }).url}/wp-admin/post.php?post=${Number(made.id)}&action=edit`;
    if (!/^https?:\/\//.test(url ?? "")) throw new Refused("The blog took the text, but didn't say where it is. Look for it there.");
    return { url };
  },
};
