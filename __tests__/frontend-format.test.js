import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formatChange, formatTime, formToPolicy, pendingViewerActions, policyToForm } from "../src/frontend/format.js";
import { normalizePolicy, DEFAULT_POLICY } from "../src/policy/index.js";

describe("formatTime", () => {
  it("formats a UTC timestamp with an explicit UTC label", () => {
    assert.equal(formatTime("2026-11-12T01:02:03.000Z"), "2026-11-12 01:02:03 UTC");
  });

  it("returns an em dash when the timestamp is missing", () => {
    assert.equal(formatTime(""), "—");
    assert.equal(formatTime(null), "—");
    assert.equal(formatTime(undefined), "—");
  });

  it("falls back to the raw value when the date is invalid", () => {
    assert.equal(formatTime("not-a-date"), "not-a-date");
  });
});

describe("formatChange", () => {
  it("joins the change type with intended field values", () => {
    assert.equal(
      formatChange({ type: "transition", intended: { toStatus: "Done" } }),
      "transition · toStatus=Done"
    );
    assert.equal(
      formatChange({ type: "edit-fields", intended: { labels: ["prod", "security"] } }),
      "edit-fields · labels=prod,security"
    );
  });

  it("skips empty intended values and returns an em dash when there is nothing to show", () => {
    assert.equal(formatChange({ type: "comment", intended: { comment: "" } }), "comment");
    assert.equal(formatChange(null), "—");
    assert.equal(formatChange({ type: "", intended: {} }), "—");
  });
});

describe("policy form mapping", () => {
  it("round-trips official defaults through the settings form", () => {
    const form = policyToForm(DEFAULT_POLICY);
    assert.equal(form.freeze, false);
    assert.equal(form.rateCapPerHour, "20");
    assert.equal(form.protectedLabels, "prod, security");
    assert.equal(form.approverAccountId, "");
    const policy = formToPolicy(form);
    assert.deepEqual(policy.protectedPriorities, ["Highest"]);
    assert.deepEqual(policy.protectedLabels, ["prod", "security"]);
    assert.equal(policy.approverAccountId, "");
  });

  it("treats an empty approver field as a blank account id", () => {
    const policy = formToPolicy({ ...policyToForm(DEFAULT_POLICY), approverAccountId: "  " });
    assert.equal(policy.approverAccountId, "");
  });

  it("splits and trims comma-separated protected lists", () => {
    const policy = formToPolicy({
      freeze: true,
      rateCapPerHour: "3",
      dailyDoneCap: "2",
      protectedPriorities: "Highest, High",
      protectedLabels: " pci , prod ",
      bulkIssueLimit: "4",
      bulkWindowMinutes: "6",
      approverAccountId: " approx-1 ",
    });
    assert.equal(policy.freeze, true);
    assert.deepEqual(policy.protectedPriorities, ["Highest", "High"]);
    assert.deepEqual(policy.protectedLabels, ["pci", "prod"]);
    assert.equal(policy.approverAccountId, "approx-1");
  });

  it("falls blank, whitespace, or invalid cap fields back to official defaults", () => {
    const raw = formToPolicy({
      freeze: false,
      rateCapPerHour: "",
      dailyDoneCap: "  ",
      protectedPriorities: "",
      protectedLabels: "",
      bulkIssueLimit: "abc",
      bulkWindowMinutes: "-3",
      approverAccountId: "",
    });
    assert.equal(raw.rateCapPerHour, 20);
    assert.equal(raw.dailyDoneCap, 10);
    assert.equal(raw.bulkIssueLimit, 5);
    assert.equal(raw.bulkWindowMinutes, 5);
    const policy = normalizePolicy(raw);
    assert.equal(policy.rateCapPerHour, 20);
    assert.equal(policy.dailyDoneCap, 10);
    assert.deepEqual(policy.protectedPriorities, []);
    assert.deepEqual(policy.protectedLabels, []);
  });

  it("keeps an explicit 0 typed in a cap field", () => {
    const raw = formToPolicy({
      freeze: false,
      rateCapPerHour: "0",
      dailyDoneCap: " 0 ",
      protectedPriorities: "Highest",
      protectedLabels: "prod",
      bulkIssueLimit: "5",
      bulkWindowMinutes: "5",
      approverAccountId: "",
    });
    assert.equal(raw.rateCapPerHour, 0);
    assert.equal(raw.dailyDoneCap, 0);
    assert.equal(normalizePolicy(raw).rateCapPerHour, 0);
  });
});

describe("pendingViewerActions", () => {
  const item = { id: "p-1", actorId: "requester-1" };
  const orphan = { id: "p-2", actorId: "" };

  it("lets only the requester withdraw their own request", () => {
    const requester = pendingViewerActions(item, { viewerAccountId: "requester-1", isAdmin: false });
    assert.deepEqual(requester, { canWithdraw: true, canResolve: false });
    const other = pendingViewerActions(item, { viewerAccountId: "admin-1", isAdmin: true });
    assert.deepEqual(other, { canWithdraw: false, canResolve: true });
  });

  it("lets a project admin withdraw an orphaned request and still approve or reject it", () => {
    const admin = pendingViewerActions(orphan, { viewerAccountId: "admin-1", isAdmin: true });
    assert.deepEqual(admin, { canWithdraw: true, canResolve: true });
    const other = pendingViewerActions(orphan, { viewerAccountId: "user-1", isAdmin: false });
    assert.deepEqual(other, { canWithdraw: false, canResolve: true });
  });
});
