import { kvs } from "@forge/kvs";
import { keys } from "./keys.js";

export async function appendPolicyAudit(projectKey, entry) {
  const current = (await kvs.get(keys.policyAudit(projectKey))) || [];
  const list = Array.isArray(current) ? current : [];
  const next = [entry, ...list].slice(0, 100);
  await kvs.set(keys.policyAudit(projectKey), next);
  return next;
}

export async function loadPolicyAudit(projectKey, limit = 20) {
  const current = (await kvs.get(keys.policyAudit(projectKey))) || [];
  const list = Array.isArray(current) ? current : [];
  return list.slice(0, auditLimit(limit));
}

export function auditLimit(limit) {
  return Math.min(Math.max(Number(limit) || 20, 1), 100);
}
