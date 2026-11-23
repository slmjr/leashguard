import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { keys, sanitizeKeyPart } from "../src/storage/keys.js";
import { mergePendingList, prependCapped, summarizeUsage, utcDay, USAGE_CAP } from "../src/storage/usage.js";
import { auditLimit } from "../src/storage/audit.js";
import { HOUR_MS } from "../src/policy/constants.js";

describe("sanitizeKeyPart and KVS keys", () => {
  it("keeps allowed characters and replaces the rest", () => {
    assert.equal(sanitizeKeyPart("LG-1"), "LG-1");
    assert.equal(sanitizeKeyPart("team alpha"), "team alpha");
    assert.equal(sanitizeKeyPart("policy:v1"), "policy:v1");
    assert.equal(sanitizeKeyPart("weird/key?x"), "weird_key_x");
  });

  it("caps the sanitized part at 120 characters", () => {
    const long = "A".repeat(200);
    assert.equal(sanitizeKeyPart(long).length, 120);
  });

  it("builds prefixed keys and handles empty/null input", () => {
    assert.equal(keys.policy("LG"), "policy:LG");
    assert.equal(keys.log("LG"), "log:LG");
    assert.equal(keys.projectUsage("LG"), "usage:project:LG");
    assert.equal(keys.actorUsage("acct-1"), "usage:actor:acct-1");
    assert.equal(keys.pending("LG-9"), "pending:LG-9");
    assert.equal(keys.policyAudit("LG"), "policy-audit:LG");
    assert.equal(keys.policy(""), "policy:");
    assert.equal(keys.policy(null), "policy:");
  });
});

describe("utcDay and summarizeUsage", () => {
  const now = Date.parse("2026-11-12T15:00:00.000Z");

  it("returns a UTC calendar date and an empty string for invalid times", () => {
    assert.equal(utcDay(now), "2026-11-12");
    assert.equal(utcDay("2026-11-12T23:00:00.000Z"), "2026-11-12");
    assert.equal(utcDay(Number.NaN), "");
    assert.equal(utcDay("not-a-date"), "");
  });

  it("counts writes in the last hour and Done/Closed writes on the UTC day", () => {
    const project = {
      writes: [
        { ts: now - 10 * 60 * 1000, wasDoneOrClosed: true },
        { ts: now - 2 * HOUR_MS, wasDoneOrClosed: true },
        { ts: Date.parse("2026-11-12T01:00:00.000Z"), wasDoneOrClosed: true },
        { ts: Date.parse("2026-11-11T23:00:00.000Z"), wasDoneOrClosed: true },
        { ts: now - 5 * 60 * 1000, wasDoneOrClosed: false },
        { ts: "bad", wasDoneOrClosed: true },
      ],
    };
    const actor = {
      writes: [
        { issueKey: "LG-1", ts: now - 1000 },
        { issueKey: "LG-2", ts: "nope" },
      ],
    };
    const usage = summarizeUsage(project, actor, now);
    assert.equal(usage.writesLastHour, 2);
    assert.equal(usage.doneOrClosedToday, 3);
    assert.deepEqual(usage.recentWritesByActor.map((w) => w.issueKey), ["LG-1"]);
  });

  it("treats missing or non-array write lists as empty", () => {
    const usage = summarizeUsage({ writes: "nope" }, null, now);
    assert.equal(usage.writesLastHour, 0);
    assert.equal(usage.doneOrClosedToday, 0);
    assert.deepEqual(usage.recentWritesByActor, []);
  });
});

describe("prependCapped and mergePendingList", () => {
  it("prepends and caps usage rows", () => {
    const next = prependCapped([{ ts: 1 }], { ts: 2 }, 2);
    assert.deepEqual(next, [{ ts: 2 }, { ts: 1 }]);
    const capped = prependCapped([{ ts: 1 }, { ts: 0 }], { ts: 2 }, 2);
    assert.deepEqual(capped, [{ ts: 2 }, { ts: 1 }]);
    assert.equal(USAGE_CAP, 400);
  });

  it("replaces an existing pending id and caps the list at 20", () => {
    const updated = mergePendingList(
      [{ id: "p-1", status: "pending" }, { id: "p-2", status: "pending" }],
      { id: "p-1", status: "approved" }
    );
    assert.equal(updated[0].status, "approved");
    assert.equal(updated.length, 2);
    const many = Array.from({ length: 25 }, (_, i) => ({ id: `p-${i}` }));
    const next = mergePendingList(many, { id: "p-new" }, 20);
    assert.equal(next.length, 20);
    assert.equal(next[0].id, "p-new");
  });
});

describe("auditLimit", () => {
  it("defaults invalid limits and caps at 100", () => {
    assert.equal(auditLimit(undefined), 20);
    assert.equal(auditLimit(""), 20);
    assert.equal(auditLimit("nope"), 20);
    assert.equal(auditLimit(0), 20);
    assert.equal(auditLimit(5), 5);
    assert.equal(auditLimit(500), 100);
    assert.equal(auditLimit(-3), 1);
  });
});
