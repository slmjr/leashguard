import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { appendAndCap, buildLogEntry, filterLog } from "../src/policy/log.js";
import { VERDICT, RULE, CHANGE_TYPE, ACTOR_TYPE } from "../src/policy/constants.js";

describe("buildLogEntry", () => {
  it("records time, actor, intended change, verdict and rule", () => {
    const entry = buildLogEntry({
      ts: "2026-11-12T00:00:00.000Z",
      actorId: "abc-123",
      actorType: ACTOR_TYPE.AGENT,
      issueKey: "LG-7",
      projectKey: "LG",
      change: { type: CHANGE_TYPE.TRANSITION, intended: { toStatus: "Done" } },
      verdict: VERDICT.HOLD,
      rule: RULE.PROTECTED,
      reason: "protected",
      applied: false,
      pendingId: "p-1",
    });
    assert.equal(entry.ts, "2026-11-12T00:00:00.000Z");
    assert.equal(entry.actorId, "abc-123");
    assert.equal(entry.actorType, ACTOR_TYPE.AGENT);
    assert.equal(entry.issueKey, "LG-7");
    assert.equal(entry.projectKey, "LG");
    assert.deepEqual(entry.change, { type: CHANGE_TYPE.TRANSITION, intended: { toStatus: "Done" } });
    assert.equal(entry.verdict, VERDICT.HOLD);
    assert.equal(entry.rule, RULE.PROTECTED);
    assert.equal(entry.applied, false);
    assert.equal(entry.pendingId, "p-1");
  });
});

describe("appendAndCap", () => {
  it("prepends the newest entry and keeps the last 500", () => {
    const existing = Array.from({ length: 500 }, (_, i) => ({ ts: String(i), issueKey: `LG-${i}` }));
    const next = appendAndCap(existing, { ts: "new", issueKey: "LG-NEW" }, { cap: 500 });
    assert.equal(next.length, 500);
    assert.equal(next[0].issueKey, "LG-NEW");
    assert.equal(next[1].issueKey, "LG-0");
    assert.equal(next.at(-1).issueKey, "LG-498");
  });

  it("trims older entries to stay under the KVS size budget", () => {
    const bulky = { ts: "x", reason: "r".repeat(1000), change: { type: "comment", intended: { comment: "c".repeat(1000) } } };
    const many = Array.from({ length: 300 }, () => ({ ...bulky }));
    const next = appendAndCap(many, { ...bulky, ts: "new" }, { cap: 500, budgetBytes: 50 * 1024 });
    assert.ok(next.length < 300);
    assert.equal(next[0].ts, "new");
    assert.ok(Buffer.byteLength(JSON.stringify(next), "utf8") <= 50 * 1024);
  });
});

describe("filterLog", () => {
  const entries = [
    { issueKey: "LG-1", projectKey: "LG", ts: "3" },
    { issueKey: "LG-2", projectKey: "LG", ts: "2" },
    { issueKey: "LG-1", projectKey: "OT", ts: "1" },
  ];

  it("returns the last N entries for an issue", () => {
    const result = filterLog(entries, { issueKey: "LG-1", limit: 10 });
    assert.deepEqual(result.map((e) => e.ts), ["3", "1"]);
  });

  it("filters by project and caps the limit at 100", () => {
    const lots = Array.from({ length: 200 }, (_, i) => ({ issueKey: `LG-${i}`, projectKey: "LG" }));
    const result = filterLog(lots, { projectKey: "LG", limit: 500 });
    assert.equal(result.length, 100);
  });
});
