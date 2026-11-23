import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  assigneePayload,
  buildCommentDocument,
  buildEditFields,
  extractPlainText,
  findTransition,
  formatJiraError,
  mapIssue,
} from "../src/jira/client.js";
import { planHeldWrite, applyWriteForChange } from "../src/actions/apply-held.js";
import { CHANGE_TYPE } from "../src/policy/constants.js";

describe("mapIssue", () => {
  it("maps a full Jira issue payload", () => {
    const mapped = mapIssue({
      id: 10001,
      key: "LG-1",
      fields: {
        summary: "Close the loop",
        project: { key: "LG", id: 10200 },
        status: { name: "In Progress", statusCategory: { key: "indeterminate" } },
        priority: { name: "Highest" },
        labels: ["prod", 7],
        assignee: { accountId: "acct-1" },
        fixVersions: [{ name: "1.0" }],
        subtasks: [
          {
            key: "LG-2",
            fields: { status: { name: "To Do", statusCategory: { key: "new" } } },
          },
        ],
      },
    });
    assert.equal(mapped.id, "10001");
    assert.equal(mapped.key, "LG-1");
    assert.equal(mapped.projectKey, "LG");
    assert.equal(mapped.priority, "Highest");
    assert.deepEqual(mapped.labels, ["prod", "7"]);
    assert.equal(mapped.assignee, "acct-1");
    assert.deepEqual(mapped.fixVersions, ["1.0"]);
    assert.deepEqual(mapped.subtasks, [{ key: "LG-2", status: "To Do", statusCategory: "new" }]);
  });

  it("uses empty defaults when fields are missing", () => {
    const mapped = mapIssue({ id: "1", key: "LG-1", fields: {} });
    assert.equal(mapped.summary, "");
    assert.equal(mapped.projectKey, "");
    assert.equal(mapped.priority, "");
    assert.deepEqual(mapped.labels, []);
    assert.deepEqual(mapped.subtasks, []);
    assert.equal(mapped.assignee, "");
  });
});

describe("formatJiraError and extractPlainText", () => {
  it("prefers errorMessages, then field errors, then message, and truncates strings", () => {
    assert.equal(formatJiraError(null), "");
    assert.equal(formatJiraError("x".repeat(400)).length, 300);
    assert.equal(formatJiraError({ errorMessages: ["A", "B"] }), "A; B");
    assert.equal(formatJiraError({ errors: { priority: "unknown", labels: "bad" } }), "priority: unknown; labels: bad");
    assert.equal(formatJiraError({ message: "nope" }), "nope");
    assert.equal(formatJiraError({}), "");
  });

  it("walks ADF text nodes and joins them", () => {
    assert.equal(extractPlainText(null), "");
    assert.equal(extractPlainText("plain"), "plain");
    const adf = {
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "Hello" }, { type: "text", text: "world" }] },
      ],
    };
    assert.equal(extractPlainText(adf), "Hello world");
  });
});

describe("findTransition, assignee, edit fields, comment body", () => {
  it("matches a transition by target name (case-insensitive) or id", () => {
    const transitions = [
      { id: "11", name: "Start", to: { name: "In Progress" } },
      { id: "21", name: "Close", to: { name: "Done" } },
    ];
    assert.equal(findTransition(transitions, "done").id, "21");
    assert.equal(findTransition(transitions, "21").id, "21");
    assert.equal(findTransition(transitions, "Missing"), undefined);
    assert.equal(findTransition(null, "Done"), undefined);
  });

  it("sends a null accountId for unassigned or a blank assignee", () => {
    assert.deepEqual(assigneePayload("unassigned"), { accountId: null });
    assert.deepEqual(assigneePayload("  Unassigned  "), { accountId: null });
    assert.deepEqual(assigneePayload(""), { accountId: null });
    assert.deepEqual(assigneePayload("acct-1"), { accountId: "acct-1" });
  });

  it("builds edit fields from priority, labels, and fixVersion, and throws when none are set", () => {
    assert.deepEqual(buildEditFields({ priority: "High" }).priority, { name: "High" });
    assert.deepEqual(buildEditFields({ labels: "prod, security" }).labels, ["prod", "security"]);
    assert.deepEqual(buildEditFields({ labels: ["pci"] }).labels, ["pci"]);
    assert.deepEqual(buildEditFields({ fixVersion: "1.2" }).fixVersions, [{ name: "1.2" }]);
    assert.throws(() => buildEditFields({}), /No fields to edit/);
    assert.throws(() => buildEditFields({ labels: "" }), /No fields to edit/);
  });

  it("mentions the approver when an account id is provided", () => {
    const withMention = buildCommentDocument("Please review", "acct-9");
    assert.equal(withMention.body.content[0].content[0].type, "mention");
    assert.equal(withMention.body.content[0].content[0].attrs.id, "acct-9");
    const plain = buildCommentDocument("Hello");
    assert.equal(plain.body.content[0].content[0].text, "Hello");
  });
});

describe("planHeldWrite and applyWriteForChange", () => {
  it("rejects missing fields and unknown types before any Jira call", () => {
    assert.throws(() => planHeldWrite({ type: CHANGE_TYPE.TRANSITION, intended: {} }), /missing toStatus/);
    assert.throws(() => planHeldWrite({ type: CHANGE_TYPE.ASSIGN, intended: {} }), /missing an assignee/);
    assert.throws(() => planHeldWrite({ type: CHANGE_TYPE.COMMENT, intended: {} }), /missing comment text/);
    assert.throws(() => planHeldWrite({ type: "delete", intended: {} }), /Unsupported held change type/);
    assert.throws(() => planHeldWrite({}), /Unsupported held change type: unknown/);
  });

  it("routes a valid held write to the matching client and does not call the others", async () => {
    const calls = [];
    const clients = {
      transitionIssue: async (key, status) => {
        calls.push(["transition", key, status]);
        return { transitionId: "21" };
      },
      assignIssue: async () => {
        throw new Error("assign should not be called");
      },
      editIssueFields: async () => {
        throw new Error("edit should not be called");
      },
      addIssueComment: async () => {
        throw new Error("comment should not be called");
      },
    };
    const result = await applyWriteForChange(
      "LG-9",
      { type: CHANGE_TYPE.TRANSITION, intended: { toStatus: "Done" } },
      clients
    );
    assert.deepEqual(result, { transitionId: "21" });
    assert.deepEqual(calls, [["transition", "LG-9", "Done"]]);
  });
});
