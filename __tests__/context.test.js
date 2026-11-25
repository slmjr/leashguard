import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { getActor, newId, parseChangeDetails, resolveIssueRef, resolveProjectKey } from "../src/actions/context.js";
import { ACTOR_TYPE } from "../src/policy/constants.js";

describe("getActor", () => {
  it("prefers context.principal.accountId over accountId", () => {
    const actor = getActor({ principal: { accountId: "prin-1" }, accountId: "acct-2" });
    assert.equal(actor.id, "prin-1");
    assert.equal(actor.type, ACTOR_TYPE.AGENT);
  });

  it("falls back to context.accountId, then unknown", () => {
    assert.equal(getActor({ accountId: "acct-2" }).id, "acct-2");
    assert.equal(getActor({}).id, "unknown");
    assert.equal(getActor(undefined).id, "unknown");
  });

  it("can set actorType to human", () => {
    const actor = getActor({ principal: { accountId: "h-1" } }, { actorType: ACTOR_TYPE.HUMAN });
    assert.equal(actor.type, ACTOR_TYPE.HUMAN);
  });
});

describe("resolveIssueRef", () => {
  it("reads issueKey, then issueId, then jira context", () => {
    assert.equal(resolveIssueRef({ issueKey: "LG-1" }), "LG-1");
    assert.equal(resolveIssueRef({ issueId: "10001" }), "10001");
    assert.equal(resolveIssueRef({ context: { jira: { issueKey: "LG-9" } } }), "LG-9");
    assert.equal(resolveIssueRef({ context: { jira: { issueId: "10002" } } }), "10002");
  });

  it("treats whitespace-only and missing values as empty", () => {
    assert.equal(resolveIssueRef({ issueKey: "   " }), "");
    assert.equal(resolveIssueRef({ issueKey: "" }), "");
    assert.equal(resolveIssueRef({}), "");
    assert.equal(resolveIssueRef(null), "");
  });

  it("prefers an explicit issueKey over the jira context", () => {
    assert.equal(
      resolveIssueRef({ issueKey: "LG-1", context: { jira: { issueKey: "OTHER-2" } } }),
      "LG-1"
    );
  });
});

describe("resolveProjectKey", () => {
  it("prefers payload, then jira context, then the fetched issue", () => {
    assert.equal(resolveProjectKey({ projectKey: "AA" }, { projectKey: "LG" }), "AA");
    assert.equal(resolveProjectKey({ context: { jira: { projectKey: "BB" } } }, { projectKey: "LG" }), "BB");
    assert.equal(resolveProjectKey({}, { projectKey: "LG" }), "LG");
    assert.equal(resolveProjectKey({}, {}), "");
  });
});

describe("parseChangeDetails", () => {
  it("returns an object as-is and parses a JSON string", () => {
    assert.deepEqual(parseChangeDetails({ toStatus: "Done" }), { toStatus: "Done" });
    assert.deepEqual(parseChangeDetails('{"toStatus":"Done"}'), { toStatus: "Done" });
  });

  it("returns {} for missing, malformed, or non-object JSON", () => {
    assert.deepEqual(parseChangeDetails(null), {});
    assert.deepEqual(parseChangeDetails(""), {});
    assert.deepEqual(parseChangeDetails(undefined), {});
    assert.deepEqual(parseChangeDetails("{not-json"), {});
    assert.deepEqual(parseChangeDetails("42"), {});
    assert.deepEqual(parseChangeDetails("[1,2]"), {});
    assert.deepEqual(parseChangeDetails([1, 2]), {});
  });
});

describe("newId", () => {
  it("prefixes the id and produces distinct values", () => {
    const a = newId("pending");
    const b = newId("pending");
    assert.match(a, /^pending-/);
    assert.match(b, /^pending-/);
    assert.notEqual(a, b);
  });
});
