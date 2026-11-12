/** KVS keys. Must match official format /^(?!\s+$)[a-zA-Z0-9:._\s-#]+$/ and stay under 500 chars. */
const sanitize = (value) => String(value ?? "").replace(/[^a-zA-Z0-9:._\s-#]/g, "_").slice(0, 120);

export const keys = {
  policy: (projectKey) => `policy:${sanitize(projectKey)}`,
  log: (projectKey) => `log:${sanitize(projectKey)}`,
  projectUsage: (projectKey) => `usage:project:${sanitize(projectKey)}`,
  actorUsage: (actorId) => `usage:actor:${sanitize(actorId)}`,
  pending: (issueKey) => `pending:${sanitize(issueKey)}`,
};
