// The way to the person's blog: only what they approved, as a draft unless they say otherwise.
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { html, wordpress } from "../server/blog.ts";
import { fromForm } from "../server/connections.ts";
import { articleOf } from "../shared/report.ts";
import { connected, isPrivate } from "../shared/connections.ts";

function blog(t: TestContext, answer: (url: string, o: any) => { status?: number; json: unknown }) {
  const asked: { url: string; body: any; auth: string }[] = [], real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  globalThis.fetch = (async (url: string, o: any) => { asked.push({ url, body: typeof o.body === "string" ? JSON.parse(o.body) : undefined, auth: o.headers.Authorization }); const { status = 200, json } = answer(url, o); return new Response(typeof json === "string" ? json : JSON.stringify(json), { status }); }) as typeof fetch;
  return asked;
}
const { connection, secret } = fromForm({ service: "wordpress", extra: "lume.example/blog/wp-admin/", user: "ana", password: "abcd efgh" });

test("the address people copy from their browser works, and employees can't read the blog", () => {
  assert.deepEqual(connection, { id: "wordpress", name: "WordPress blog", kind: "blog", account: "lume.example/blog" });
  assert.deepEqual(secret, { url: "https://lume.example/blog", headers: { Authorization: `Basic ${Buffer.from("ana:abcd efgh").toString("base64")}` } });
  assert.throws(() => fromForm({ service: "wordpress", extra: "http://lume.example", user: "a", password: "b" }), /https/);
  assert.deepEqual(connected({ connections: [{ ...connection, tools: [] }] } as any), []);
  assert.equal(isPrivate({}), false);
});
test("a text becomes a draft, or public only when asked", async (t) => {
  const asked = blog(t, (_, o) => ({ json: { id: 7, link: "https://lume.example/blog/warm-light" } }));
  const post = { title: "Warm light", about: "Why", text: "Hello **you** <script>x</script>\n\n![A, 1 × 1](visual:ab)", live: false };
  assert.deepEqual(await wordpress.publish(secret, post), { url: "https://lume.example/blog/wp-admin/post.php?post=7&action=edit" });
  assert.deepEqual(await wordpress.publish(secret, { ...post, live: true }), { url: "https://lume.example/blog/warm-light" });
  assert.deepEqual(asked.map((a) => [a.url, a.body.status]), [["https://lume.example/blog/wp-json/wp/v2/posts", "draft"], ["https://lume.example/blog/wp-json/wp/v2/posts", "publish"]]);
  assert.match(asked[0].body.content, /<strong>you<\/strong>/);
  assert.doesNotMatch(html(post.text), /<script|<img|visual:/);
});
test("pictures go along, the first one on top", async (t) => {
  let n = 0;
  const asked = blog(t, (url) => ({ json: url.endsWith("/media") ? { id: ++n, source_url: `https://lume.example/${n}.png` } : { id: 7, link: "https://lume.example/p" } }));
  const png = Buffer.from("x");
  await wordpress.publish(secret, { title: "T", about: "", text: "![Pão, 1 × 1](visual:aa)\n\nHi\n\n![Two, 1 × 1](visual:bb)\n\n![Lost, 1 × 1](visual:cc)", live: false, pictures: [{ id: "aa", title: "Pão", png }, { id: "bb", title: "Two", png }] });
  assert.deepEqual(asked.map((a) => a.url.split("/").at(-1)), ["media", "media", "posts"]);
  assert.equal(asked[2].body.featured_media, 1);
  assert.equal(asked[2].body.content.match(/<img[^>]*>/g).join(), '<img src="https://lume.example/2.png" alt="Two"/>');
});
test("connecting only looks, and says what is wrong", async (t) => {
  const asked = blog(t, () => ({ json: { id: 1, capabilities: { edit_posts: true } } }));
  assert.deepEqual(await wordpress.look(secret), []);
  assert.equal(asked[0].body, undefined);
  blog(t, () => ({ json: { id: 1, capabilities: {} } }));
  await assert.rejects(wordpress.look(secret), /can't write posts/);
  blog(t, () => ({ json: "<html>A shop</html>" }));
  await assert.rejects(wordpress.look(secret), /not like a WordPress blog/);
  blog(t, () => ({ status: 401, json: { code: "incorrect_password", message: "The provided password is an invalid application password." } }));
  await assert.rejects(wordpress.look(secret), /didn't accept this key/);
});
test("an article is taken apart into title, description and text", () => {
  assert.deepEqual(articleOf("# Warm *light*\n\n*Why lamps glow.*\n\nFirst.\n\nSecond."), { title: "Warm light", about: "Why lamps glow.", text: "First.\n\nSecond." });
  assert.deepEqual(articleOf("Only text"), { title: "", about: "", text: "Only text" });
  assert.deepEqual(articleOf("# T\n\n**Bold** start"), { title: "T", about: "", text: "**Bold** start" });
});
