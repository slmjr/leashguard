/**
 * Who may Approve or Reject a held request.
 *
 * Allowed:
 * - the approver accountId set in project settings, if that person is not
 *   the held request's context principal
 * - a project admin who is not that held request's context principal
 *
 * A principal who tries to Approve or Reject their own request is always
 * blocked, even if they are the configured approver or a project admin.
 * Callers must log that attempt as a blocked self-approval.
 *
 * The principal may WITHDRAW their own pending request. That is the only
 * action they can take on it. If the request has no actorId (orphaned), a
 * project admin may withdraw it so it is not stuck. Withdraw never applies
 * the held change.
 */
export const APPROVAL_DENY = Object.freeze({
  SELF: "self-approval",
  UNAUTHORIZED: "unauthorized",
});

export function authorizePendingResolution({
  actorId,
  isProjectAdmin,
  approverAccountId,
  requestPrincipalId,
}) {
  const actor = String(actorId || "").trim();
  const principal = String(requestPrincipalId || "").trim();
  const approver = String(approverAccountId || "").trim();

  if (!actor) {
    return {
      allowed: false,
      reason: APPROVAL_DENY.UNAUTHORIZED,
      rule: "approval-unauthorized",
      message: "Sign in to approve or reject a change.",
    };
  }

  if (principal && actor === principal) {
    return {
      allowed: false,
      reason: APPROVAL_DENY.SELF,
      rule: "self-approval",
      message: "You cannot approve or reject your own held request.",
    };
  }

  if (approver && actor === approver) {
    return { allowed: true, reason: "approver" };
  }

  if (isProjectAdmin) {
    return { allowed: true, reason: "project-admin" };
  }

  return {
    allowed: false,
    reason: APPROVAL_DENY.UNAUTHORIZED,
    rule: "approval-unauthorized",
    message: "Only the configured approver, or a project admin who is not the request's principal, can approve or reject this change.",
  };
}

/**
 * The held request's context principal may withdraw it. If the request has
 * no principal (orphaned), a project admin may withdraw it. A principal
 * who is also an admin still cannot withdraw someone else's request.
 */
export function authorizePendingWithdrawal({ actorId, requestPrincipalId, isProjectAdmin = false }) {
  const actor = String(actorId || "").trim();
  const principal = String(requestPrincipalId || "").trim();

  if (!actor) {
    return {
      allowed: false,
      reason: APPROVAL_DENY.UNAUTHORIZED,
      rule: "approval-unauthorized",
      message: "Sign in to withdraw a change.",
    };
  }

  if (principal && actor === principal) {
    return { allowed: true, reason: "requester" };
  }

  if (!principal && isProjectAdmin) {
    return { allowed: true, reason: "project-admin" };
  }

  return {
    allowed: false,
    reason: APPROVAL_DENY.UNAUTHORIZED,
    rule: "approval-unauthorized",
    message: principal
      ? "Only the requester can withdraw this held request."
      : "Only a project admin can withdraw a held request that has no requester.",
  };
}
