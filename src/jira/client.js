import api, { route } from "@forge/api";

async function jira(path, init = {}) {
  const response = await api.asUser().requestJira(path, {
    ...init,
    headers: {
      Accept: "application/json",
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...(init.headers || {}),
    },
  });
  const text = await response.text();
  let body = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  if (!response.ok) {
    const message = formatJiraError(body) || `Jira request failed (${response.status})`;
    const error = new Error(message);
    error.status = response.status;
    error.body = body;
    throw error;
  }
  return body;
}

export function formatJiraError(body) {
  if (!body) return "";
  if (typeof body === "string") return body.slice(0, 300);
  if (body.errorMessages && body.errorMessages.length) return body.errorMessages.join("; ");
  if (body.errors && typeof body.errors === "object") {
    return Object.entries(body.errors).map(([k, v]) => `${k}: ${v}`).join("; ");
  }
  if (body.message) return String(body.message);
  return "";
}

export async function fetchIssue(issueIdOrKey) {
  const data = await jira(
    route`/rest/api/3/issue/${issueIdOrKey}?fields=summary,status,priority,labels,fixVersions,subtasks,assignee,project,issuetype`
  );
  return mapIssue(data);
}

export function mapIssue(data) {
  const fields = data.fields || {};
  const project = fields.project || {};
  const status = fields.status || {};
  return {
    id: String(data.id),
    key: data.key,
    summary: fields.summary || "",
    projectKey: project.key || "",
    projectId: project.id ? String(project.id) : "",
    priority: fields.priority?.name || "",
    labels: Array.isArray(fields.labels) ? fields.labels.map(String) : [],
    status: status.name || "",
    statusCategory: status.statusCategory?.key || "",
    assignee: fields.assignee?.accountId || "",
    fixVersions: Array.isArray(fields.fixVersions) ? fields.fixVersions.map((v) => v.name) : [],
    subtasks: Array.isArray(fields.subtasks)
      ? fields.subtasks.map((sub) => ({
          key: sub.key,
          status: sub.fields?.status?.name || "",
          statusCategory: sub.fields?.status?.statusCategory?.key || "",
        }))
      : [],
  };
}

export async function fetchComments(issueIdOrKey) {
  const data = await jira(route`/rest/api/3/issue/${issueIdOrKey}/comment`);
  const comments = Array.isArray(data?.comments) ? data.comments : [];
  return comments.map((comment) => ({
    id: comment.id,
    author: comment.author?.displayName || comment.author?.accountId || "",
    created: comment.created,
    body: extractPlainText(comment.body).slice(0, 2000),
  }));
}

export function findTransition(transitions, toStatus) {
  const list = Array.isArray(transitions) ? transitions : [];
  const target = String(toStatus || "").trim().toLowerCase();
  return list.find((t) => {
    const name = String(t.to?.name || t.name || "").toLowerCase();
    return name === target || String(t.id) === String(toStatus);
  });
}

export async function transitionIssue(issueIdOrKey, toStatus) {
  const available = await jira(route`/rest/api/3/issue/${issueIdOrKey}/transitions`);
  const transitions = Array.isArray(available?.transitions) ? available.transitions : [];
  const match = findTransition(transitions, toStatus);
  if (!match) {
    const names = transitions.map((t) => t.to?.name || t.name).filter(Boolean);
    throw new Error(`No transition to "${toStatus}" is available. Available: ${names.join(", ") || "none"}.`);
  }
  await jira(route`/rest/api/3/issue/${issueIdOrKey}/transitions`, {
    method: "POST",
    body: JSON.stringify({ transition: { id: match.id } }),
  });
  return { transitionId: match.id, toStatus: match.to?.name || toStatus };
}

export function assigneePayload(assigneeAccountId) {
  const accountId = String(assigneeAccountId || "").trim();
  return accountId === "" || accountId.toLowerCase() === "unassigned"
    ? { accountId: null }
    : { accountId };
}

export async function assignIssue(issueIdOrKey, assigneeAccountId) {
  const body = assigneePayload(assigneeAccountId);
  await jira(route`/rest/api/3/issue/${issueIdOrKey}/assignee`, {
    method: "PUT",
    body: JSON.stringify(body),
  });
  return { assignee: body.accountId };
}

export function buildEditFields(intended) {
  const fields = {};
  if (intended.priority) {
    fields.priority = { name: String(intended.priority) };
  }
  if (intended.labels !== undefined && intended.labels !== null && intended.labels !== "") {
    const labels = Array.isArray(intended.labels)
      ? intended.labels
      : String(intended.labels).split(",").map((s) => s.trim()).filter(Boolean);
    fields.labels = labels;
  }
  if (intended.fixVersion) {
    fields.fixVersions = [{ name: String(intended.fixVersion) }];
  }
  if (Object.keys(fields).length === 0) {
    throw new Error("No fields to edit. Provide priority, labels, and/or fixVersion.");
  }
  return fields;
}

export async function editIssueFields(issueIdOrKey, intended) {
  const fields = buildEditFields(intended);
  await jira(route`/rest/api/3/issue/${issueIdOrKey}`, {
    method: "PUT",
    body: JSON.stringify({ fields }),
  });
  return { fields: Object.keys(fields) };
}

export function buildCommentDocument(commentText, mentionAccountId) {
  const content = [];
  if (mentionAccountId) {
    content.push({
      type: "mention",
      attrs: { id: String(mentionAccountId), text: "@approver", accessLevel: "" },
    });
    content.push({ type: "text", text: " " });
  }
  content.push({ type: "text", text: String(commentText || "") });
  return {
    body: {
      type: "doc",
      version: 1,
      content: [{ type: "paragraph", content }],
    },
  };
}

export async function addIssueComment(issueIdOrKey, commentText, mentionAccountId) {
  const body = buildCommentDocument(commentText, mentionAccountId);
  const result = await jira(route`/rest/api/3/issue/${issueIdOrKey}/comment`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  return { commentId: result?.id };
}

export function extractPlainText(adf) {
  if (!adf) return "";
  if (typeof adf === "string") return adf;
  const bits = [];
  const walk = (node) => {
    if (!node) return;
    if (typeof node.text === "string") bits.push(node.text);
    if (Array.isArray(node.content)) node.content.forEach(walk);
  };
  walk(adf);
  return bits.join(" ");
}
