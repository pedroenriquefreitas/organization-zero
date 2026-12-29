// Pictures for campaigns: kept apart from the text, and closed in.
import assert from "node:assert/strict";
import { test } from "node:test";
import { pageOf, putBack, takeVisuals } from "../shared/visual.ts";
import { honest } from "../shared/report.ts";

test("a drawing becomes one line in the text, and comes back for whoever changes it", () => {
  const work = "Idea one\n\n```visual 1080x1350 The [last] loaf\n<style>p{color:red}</style>\n<p>$& Gone by nine</p>\n```\n\nThe text\n\n```visual 99999x628\n<p>Two</p>\n```\n\n```js\nleft alone\n```";
  let n = 0;
  const { text, visuals } = takeVisuals(work, () => `v${++n}`);
  assert.deepEqual(visuals.map((v) => [v.id, v.title, v.width, v.height]), [["v1", "The last loaf", 1080, 1350]], "a size with too many digits isn't a picture");
  assert.match(text, /^Idea one\n+!\[The last loaf, 1080 × 1350\]\(visual:v1\)\n+The text/);
  assert.match(text, /```js\nleft alone/);
  assert.match(putBack(text, visuals), /```visual 1080x1350 The last loaf\n<style>p\{color:red\}<\/style>\n<p>\$& Gone by nine<\/p>\n```/);
  assert.equal(honest(text, "").text.includes("(visual:v1)"), true, "the line survives the check for made-up links");
});
test("a drawing can't load or run anything", () => {
  assert.match(pageOf({ id: "a", title: "A", width: 10, height: 10, html: "<p>x</p>" }), /default-src 'none'; style-src 'unsafe-inline'; img-src data:"/);
});
