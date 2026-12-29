// Google Analytics and Search Console, with a stand-in for Google that checks the signature like the real one.
import assert from "node:assert/strict";
import { createVerify, generateKeyPairSync } from "node:crypto";
import { test, type TestContext } from "node:test";
import { fromForm } from "../server/connections.ts";
import { chances, google, keyFrom, periods } from "../server/google.ts";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
const FILE = JSON.stringify({ type: "service_account", client_email: "team@lume-1.iam.gserviceaccount.com", private_key: privateKey, token_uri: "https://evil.example/token" });
const value = (...v: unknown[]) => v.map((x) => ({ value: String(x) }));

/** Answers like Google. Returns what was asked, without the sign-in. */
function pretend(t: TestContext, analytics: (body: any) => { status?: number; json: any }, search: (body: any) => any = () => ({}), sites = ["sc-domain:lume.example"]) {
  const asked: { url: string; body: any }[] = [], real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  globalThis.fetch = (async (to: string, o: any) => {
    const url = String(to), send = (json: any, status = 200) => new Response(JSON.stringify(json), { status });
    if (url === "https://oauth2.googleapis.com/token") {
      const [a, b, c] = o.body.get("assertion").split("."), claims = JSON.parse(Buffer.from(b, "base64url").toString());
      assert.ok(createVerify("RSA-SHA256").update(`${a}.${b}`).verify(publicKey, Buffer.from(c, "base64url")));
      assert.equal(claims.iss, "team@lume-1.iam.gserviceaccount.com");
      assert.ok(claims.scope.split(" ").every((s: string) => s.endsWith(".readonly")), "it can only ask to look");
      return send({ access_token: "tok" });
    }
    assert.equal(o.headers.authorization, "Bearer tok");
    const body = o.body && JSON.parse(o.body);
    asked.push({ url, body });
    if (url.includes("analyticsdata")) { const { status, json } = analytics(body); return send(json, status); }
    return send(url.endsWith("/sites") ? { siteEntry: sites.map((siteUrl) => ({ siteUrl, permissionLevel: "siteRestrictedUser" })) } : search(body));
  }) as typeof fetch;
  return asked;
}
const connect = (extra = "123") => fromForm({ service: "google", key: FILE, extra });
const kit = async (extra?: string) => { const { secret, connection } = connect(extra); return google.open(secret, { ...connection, tools: await google.look(secret) }); };

test("only the right file from Google is accepted, and only the key in it is kept", () => {
  assert.deepEqual(connect("properties/123"), { connection: { id: "google", name: "Google Analytics and Search", kind: "google" }, secret: { url: "https://analyticsdata.googleapis.com/v1beta/properties/123", headers: { email: "team@lume-1.iam.gserviceaccount.com", key: privateKey } } });
  assert.throws(() => connect("G-ABC123"), /only digits/);
  assert.throws(() => keyFrom("hello"), /isn't the file/);
  assert.throws(() => keyFrom(JSON.stringify({ installed: { client_id: "x" } })), /another file/);
});

test("Analytics: this time and the time before are compared by the app", async (t) => {
  const asked = pretend(t, (b) => ({ json: { rows: b.dimensions ? [{ dimensionValues: value("Organic Search", "now"), metricValues: value(...b.metrics.map(() => 120)) }, { dimensionValues: value("Organic Search", "before"), metricValues: value(...b.metrics.map(() => 100)) }, { dimensionValues: value("Email", "now"), metricValues: value(...b.metrics.map(() => 7)) }]
    : [{ dimensionValues: value("now"), metricValues: value(...b.metrics.map(() => 50)) }, { dimensionValues: value("before"), metricValues: value(...b.metrics.map(() => 100)) }] } }));
  const k = await kit();
  assert.deepEqual(k.tools.map((x) => x.name), ["website_overview", "website_numbers", "search_chances", "search_numbers"]);
  const all = await k.call("website_overview", { days: 7 });
  assert.match(all, /\| sessions \| 50 \| 100 \| -50% \|/);
  assert.match(all, /\| Organic Search \| 120 \| \+20% \|/);
  assert.match(all, /\| Email \| 7 \| new \|/);
  const one = await k.call("website_numbers", { dimension: "city", metrics: ["sessions"], filter_contains: "Porto" });
  assert.match(one, /\| Organic Search \| 120 \| \+20% \|/);
  assert.deepEqual(asked.at(-1)!.body.dimensionFilter, { filter: { fieldName: "city", stringFilter: { matchType: "CONTAINS", value: "Porto" } } });
  await assert.rejects(k.call("website_numbers", { dimension: "city; x", metrics: ["sessions"] }), /name of one dimension/);
});

test("a refusal says what is wrong, and never repeats the key", async (t) => {
  pretend(t, () => ({ status: 403, json: { error: { message: `User does not have sufficient permissions for this property. ${privateKey}` } } }));
  await assert.rejects(google.look(connect().secret), (e: any) => /didn't allow this key/.test(e.message) && /sufficient permissions/.test(e.trouble.said) && !JSON.stringify(e.trouble).includes(privateKey.slice(40, 90)));
  pretend(t, () => ({ json: {} }), () => ({}), []);
  await assert.rejects(google.look(connect("").secret), /can't open any website/);
});

test("Search: without a property there is still Google Search, and the app finds the searches worth work", async (t) => {
  const asked = pretend(t, () => ({ json: {} }), (b) => ({ rows: b.startDate < periods(28, Date.now() - 3 * 86_400_000).now.start ? [] : [{ keys: ["sourdough near me", "https://lume.example/bread"], clicks: 4, impressions: 900, ctr: 0.004, position: 8.2 }] }));
  const k = await kit("");
  assert.deepEqual(k.tools.map((x) => x.name), ["search_chances", "search_numbers"]);
  assert.match(await k.call("search_chances", {}), /Close to the top[^]*\| sourdough near me \| \/bread \| 4 \| 0 \| 900 \| 0\.4% \| 8\.2 \| – \|/);
  assert.match(asked.at(-1)!.url, /sites\/sc-domain%3Alume\.example\/searchAnalytics\/query$/);
  const row = (q: string, clicks: number, position: number) => ({ keys: [q, "https://a.b/"], clicks, impressions: 500, ctr: clicks / 500, position });
  const found = chances([row("a", 5, 2), row("b", 90, 1.5)], [row("a", 50, 1.5), row("c", 30, 3)]);
  assert.match(found, /few people click[^]*\| a \|[^]*Lost the most clicks[^]*\| a \|[^]*\| c \| \/ \| 0 \| 30 \|[^]*Won the most clicks\n[^]*\| b \|/);
  assert.doesNotMatch(found, /Close to the top/);
});

test("the time before is just as long, and never overlaps", () => {
  assert.deepEqual(periods(7, Date.UTC(2026, 0, 14)), { now: { start: "2026-01-08", end: "2026-01-14" }, before: { start: "2026-01-01", end: "2026-01-07" } });
});
