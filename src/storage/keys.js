/** KVS keys. Must match official format /^(?!\s+$)[a-zA-Z0-9:._\s-#]+$/ and stay under 500 chars. */
export const sanitizeKeyPart = (value) => String(value ?? "").replace(/[^a-zA-Z0-9:._\s-#]/g, "_").slice(0, 120);

export const keys = {
  policy: (projectKey) => `policy:${sanitizeKeyPart(projectKey)}`,
  log: (projectKey) => `log:${sanitizeKeyPart(projectKey)}`,
  projectUsage: (projectKey) => `usage:project:${sanitizeKeyPart(projectKey)}`,
  actorUsage: (actorId) => `usage:actor:${sanitizeKeyPart(actorId)}`,
  pending: (issueKey) => `pending:${sanitizeKeyPart(issueKey)}`,
  policyAudit: (projectKey) => `policy-audit:${sanitizeKeyPart(projectKey)}`,
};
