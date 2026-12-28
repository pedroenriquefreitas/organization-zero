import assert from "node:assert/strict";
import { test } from "node:test";
import { MongoClient } from "mongodb";
import { asText, cleanDatabase, fieldsOf, isPersonal, mongo, safePipeline } from "../server/database.ts";
import type { Database } from "../shared/model.ts";

const field = (path: string, open = true) => ({ path, type: "string", open });
const db: Database = { name: "game", collections: [
  { name: "users", count: 1, open: true, fields: [field("_id", false), field("createdAt"), field("email", false), field("streak.level")] },
  { name: "sessions", count: 1, open: false, fields: [field("token")] },
] };

test("a question starts from the open fields and ends with a limit", () => {
  assert.deepEqual(safePipeline(db, "users", [{ $count: "n" }]), [{ $project: { createdAt: 1, "streak.level": 1, _id: 0 } }, { $count: "n" }, { $limit: 61 }]);
  const [, match] = safePipeline(db, "users", [{ $match: { createdAt: { $gte: { $date: "2026-01-01T00:00:00Z" } } } }]) as any;
  assert.ok(match.$match.createdAt.$gte instanceof Date);
});

test("questions that could write, run code or reach other data are refused", () => {
  const bad = [
    [{ $out: "x" }], [{ $merge: "x" }], [{ $lookup: { from: "sessions" } }], [{ $unionWith: "sessions" }], [{ $match: { $where: "1" } }],
    [{ $addFields: { a: { $function: { body: "x", args: [], lang: "js" } } } }], [{ $facet: { a: [{ $lookup: {} }] } }], [{ $facet: { a: [{ $out: "x" }] } }],
    [{ $group: { _id: null, a: { $accumulator: {} } } }], [{ $match: {}, $out: "x" }], [{}], [null], "x", [{ $currentOp: {} }], [{ $match: { a: { $code: "x" } } }],
  ];
  for (const p of bad) assert.throws(() => safePipeline(db, "users", p), JSON.stringify(p));
  assert.throws(() => safePipeline(db, "sessions", []), /can't read "sessions"/);
  assert.throws(() => cleanDatabase({ name: "x", collections: [{ name: "a", open: false, fields: [] }] }), /at least one/);
});

test("personal fields are recognised, and lists with ids as keys stay closed", () => {
  for (const [c, f] of [["users", "email"], ["users", "name"], ["users", "firstName"], ["users", "profile.phone_number"], ["logs", "ipAddress"], ["leagues", "owner.pushToken"], ["users", "passwordHash"]]) assert.ok(isPersonal(c, f), `${c}.${f}`);
  for (const [c, f] of [["clubs", "name"], ["users", "createdAt"], ["trades", "userId"], ["cards", "cardId"], ["matches", "home.goals"]]) assert.ok(!isPersonal(c, f), `${c}.${f}`);
  const fields = fieldsOf("users", [{ contact: "ana@example.com", wallet: { "64a000000000000000000001": 3 }, streak: { level: 2 }, tags: ["a"], at: new Date() }]);
  assert.deepEqual(fields.map((f) => [f.path, f.open]), [["contact", false], ["wallet", false], ["streak.level", true], ["tags", true], ["at", true]]);
});

test("long answers are cut", () => {
  const text = asText(Array.from({ length: 500 }, (_, i) => ({ i, s: "x".repeat(300) })));
  assert.ok(text.length < 5200);
  assert.match(text, /Only the first \d+ results/);
});

/** Needs a real MongoDB with users: MONGO_TEST=mongodb://root:root@127.0.0.1:4700/?authSource=admin npm test */
test("a real MongoDB: reads what is open, and refuses users that can change things", { skip: !process.env.MONGO_TEST && "no MongoDB here" }, async () => {
  const root = process.env.MONGO_TEST!;
  const as = (user: string) => root.replace("root:root", `${user}:pw`);
  const admin = await new MongoClient(root).connect();
  const game = admin.db("game");
  await game.dropDatabase();
  await admin.db("other").dropDatabase();
  await game.collection("users").insertMany(Array.from({ length: 200 }, (_, i) => ({ email: `p${i}@example.com`, name: `P${i}`, createdAt: new Date(Date.UTC(2026, 11, 1 + (i % 10))), streak: { level: i % 5 } })));
  await game.collection("sessions").insertOne({ token: "secret" });
  for (const [user, role] of [["reader", "read"], ["readall", "readAnyDatabase"], ["writer", "readWrite"], ["owner", "dbOwner"]]) {
    await admin.db("admin").command({ dropUser: user }).catch(() => {});
    await admin.db("admin").command({ createUser: user, pwd: "pw", roles: [{ role, db: role === "readAnyDatabase" ? "admin" : "game" }] });
  }
  try {
    for (const bad of [root, as("writer"), as("owner")]) await assert.rejects(mongo.look(bad), /can also change your data/);
    await assert.rejects(mongo.look(as("reader").replace(":pw", ":no")), /user name or password/);
    await assert.rejects(mongo.look("mongodb://reader:pw@127.0.0.1:1/?serverSelectionTimeoutMS=500"), (e: Error) => /didn't answer/.test(e.message) && !e.message.includes("pw"));
    const found = await mongo.look(as("reader"));
    assert.ok("map" in found);
    const users = found.map.collections.find((c) => c.name === "users")!;
    assert.equal(users.count, 200);
    assert.deepEqual(users.fields.map((f) => [f.path, f.open]), [["_id", true], ["email", false], ["name", false], ["createdAt", true], ["streak.level", true]]);
    assert.equal(found.map.collections.find((c) => c.name === "sessions")!.open, false);
    assert.doesNotMatch(JSON.stringify(found), /example\.com|secret/, "no value leaves the check");
    await admin.db("other").collection("x").insertOne({ a: 1 });
    assert.deepEqual(await mongo.look(as("readall")), { choose: ["game", "other"] });

    const desk = await mongo.open(as("reader"), found.map);
    try {
      assert.equal(await desk.ask("users", [{ $match: { createdAt: { $gte: { $date: "2026-12-06T00:00:00Z" } } } }, { $count: "n" }]), '{"n":100}\n');
      const all = await desk.ask("users", [{ $replaceRoot: { newRoot: { all: "$$ROOT", mail: "$email" } } }, { $limit: 2 }]);
      assert.doesNotMatch(all, /example\.com|"P\d/, "a hidden field can't be reached in another way");
      assert.match(all, /level/);
      assert.equal(await desk.ask("users", [{ $match: { email: { $exists: true } } }]), "No results.");
      await assert.rejects(desk.ask("users", [{ $group: { a: 1 } }]), /has a mistake/);
      assert.equal(await game.collection("users").countDocuments(), 200);
      const plan: any = await game.collection("users").createIndex({ createdAt: 1 }).then(() => game.collection("users").aggregate(safePipeline(found.map, "users", [{ $match: { createdAt: { $gte: { $date: "2026-12-10T00:00:00Z" } } } }]) as any).explain());
      assert.match(JSON.stringify(plan), /IXSCAN/, "the date filter can still use an index");
    } finally { await desk.close(); }
  } finally { await admin.close(); }
});
