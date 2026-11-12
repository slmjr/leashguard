import { kvs } from "@forge/kvs";

const sanitize = (value) => String(value ?? "").replace(/[^a-zA-Z0-9:._\s-#]/g, "_").slice(0, 120);
const keyFor = (projectKey) => `policy-audit:${sanitize(projectKey)}`;

export async function appendPolicyAudit(projectKey, entry) {
  const current = (await kvs.get(keyFor(projectKey))) || [];
  const list = Array.isArray(current) ? current : [];
  const next = [entry, ...list].slice(0, 100);
  await kvs.set(keyFor(projectKey), next);
  return next;
}

export async function loadPolicyAudit(projectKey, limit = 20) {
  const current = (await kvs.get(keyFor(projectKey))) || [];
  const list = Array.isArray(current) ? current : [];
  return list.slice(0, Math.min(Math.max(Number(limit) || 20, 1), 100));
}
