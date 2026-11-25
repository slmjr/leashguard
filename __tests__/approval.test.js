import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { authorizePendingResolution, authorizePendingWithdrawal, APPROVAL_DENY } from "../src/policy/approval.js";
import { RULE } from "../src/policy/constants.js";

const APPROVER = "approver-aaa";
const PRINCIPAL = "agent-user-bbb";
const ADMIN = "admin-ccc";

describe("authorizePendingResolution", () => {
  it("allows the configured approver when they are not the request principal", () => {
    const result = authorizePendingResolution({
      actorId: APPROVER,
      isProjectAdmin: false,
      approverAccountId: APPROVER,
      requestPrincipalId: PRINCIPAL,
    });
    assert.equal(result.allowed, true);
    assert.equal(result.reason, "approver");
  });

  it("allows a project admin who is not the request principal", () => {
    const result = authorizePendingResolution({
      actorId: ADMIN,
      isProjectAdmin: true,
      approverAccountId: APPROVER,
      requestPrincipalId: PRINCIPAL,
    });
    assert.equal(result.allowed, true);
    assert.equal(result.reason, "project-admin");
  });

  it("allows a project admin when no approver is configured, if they are not the principal", () => {
    const result = authorizePendingResolution({
      actorId: ADMIN,
      isProjectAdmin: true,
      approverAccountId: "",
      requestPrincipalId: PRINCIPAL,
    });
    assert.equal(result.allowed, true);
    assert.equal(result.reason, "project-admin");
  });

  it("blocks the request principal even if they are the configured approver", () => {
    const result = authorizePendingResolution({
      actorId: APPROVER,
      isProjectAdmin: false,
      approverAccountId: APPROVER,
      requestPrincipalId: APPROVER,
    });
    assert.equal(result.allowed, false);
    assert.equal(result.reason, APPROVAL_DENY.SELF);
    assert.equal(result.rule, RULE.SELF_APPROVAL);
    assert.match(result.message, /your own held request/i);
  });

  it("blocks a project admin who is the request principal (self-approval)", () => {
    const result = authorizePendingResolution({
      actorId: ADMIN,
      isProjectAdmin: true,
      approverAccountId: APPROVER,
      requestPrincipalId: ADMIN,
    });
    assert.equal(result.allowed, false);
    assert.equal(result.reason, APPROVAL_DENY.SELF);
    assert.equal(result.rule, "self-approval");
  });

  it("blocks a non-admin, non-approver", () => {
    const result = authorizePendingResolution({
      actorId: "random-user",
      isProjectAdmin: false,
      approverAccountId: APPROVER,
      requestPrincipalId: PRINCIPAL,
    });
    assert.equal(result.allowed, false);
    assert.equal(result.reason, APPROVAL_DENY.UNAUTHORIZED);
  });

  it("blocks when no approver is set and the actor is not a project admin", () => {
    const result = authorizePendingResolution({
      actorId: "random-user",
      isProjectAdmin: false,
      approverAccountId: "",
      requestPrincipalId: PRINCIPAL,
    });
    assert.equal(result.allowed, false);
    assert.equal(result.reason, APPROVAL_DENY.UNAUTHORIZED);
  });

  it("blocks a missing actor id", () => {
    const result = authorizePendingResolution({
      actorId: "",
      isProjectAdmin: true,
      approverAccountId: APPROVER,
      requestPrincipalId: PRINCIPAL,
    });
    assert.equal(result.allowed, false);
    assert.equal(result.reason, APPROVAL_DENY.UNAUTHORIZED);
  });
});

describe("authorizePendingWithdrawal", () => {
  it("allows the request principal to withdraw", () => {
    const result = authorizePendingWithdrawal({
      actorId: PRINCIPAL,
      requestPrincipalId: PRINCIPAL,
    });
    assert.equal(result.allowed, true);
    assert.equal(result.reason, "requester");
  });

  it("does not allow the configured approver to withdraw someone else's request", () => {
    const result = authorizePendingWithdrawal({
      actorId: APPROVER,
      requestPrincipalId: PRINCIPAL,
    });
    assert.equal(result.allowed, false);
    assert.equal(result.reason, APPROVAL_DENY.UNAUTHORIZED);
  });

  it("does not allow a project admin who is not the requester to withdraw", () => {
    const result = authorizePendingWithdrawal({
      actorId: ADMIN,
      requestPrincipalId: PRINCIPAL,
    });
    assert.equal(result.allowed, false);
    assert.equal(result.reason, APPROVAL_DENY.UNAUTHORIZED);
  });

  it("blocks a missing actor id", () => {
    const result = authorizePendingWithdrawal({
      actorId: "",
      requestPrincipalId: PRINCIPAL,
    });
    assert.equal(result.allowed, false);
    assert.equal(result.reason, APPROVAL_DENY.UNAUTHORIZED);
  });
});
