import ResolverModule from "@forge/resolver";
import api, { route } from "@forge/api";
import { loadPolicy, savePolicy, readLog, loadPending } from "../storage/store.js";
import { appendPolicyAudit, loadPolicyAudit } from "../storage/audit.js";
import { resolvePendingRequest, withdrawPendingRequest } from "../actions/apply-held.js";
import {
  canAdministerProject as checkProjectAdmin,
  getIssuePanelData,
  getSettingsData,
  resolvePending,
  saveSettings,
  withdrawPending,
} from "./logic.js";

// @forge/resolver is CommonJS (exports.default = Resolver). A default ESM import
// of that package, especially when package.json has "type": "module", can leave
// webpack passing the module namespace to `new`, which throws
// "resolver_out_namespaceObject is not a constructor". Unwrap defensively.
const Resolver =
  typeof ResolverModule === "function"
    ? ResolverModule
    : typeof ResolverModule?.default === "function"
      ? ResolverModule.default
      : typeof ResolverModule?.Resolver === "function"
        ? ResolverModule.Resolver
        : null;

if (typeof Resolver !== "function") {
  throw new Error("Leashguard could not load the Forge Resolver constructor.");
}

const resolver = new Resolver();

async function requestMyPermissions(projectKey) {
  const permissions = "ADMINISTER,ADMINISTER_PROJECTS";
  return api.asUser().requestJira(
    route`/rest/api/3/mypermissions?permissions=${permissions}&projectKey=${projectKey}`,
    { headers: { Accept: "application/json" } }
  );
}

function canAdministerProject(projectKey) {
  return checkProjectAdmin(projectKey, requestMyPermissions);
}

const deps = {
  readLog,
  loadPending,
  loadPolicy,
  savePolicy,
  loadPolicyAudit,
  appendPolicyAudit,
  resolvePendingRequest,
  withdrawPendingRequest,
  canAdministerProject,
};

resolver.define("getIssuePanelData", (req) => getIssuePanelData(req, deps));
resolver.define("resolvePending", (req) => resolvePending(req, deps));
resolver.define("withdrawPending", (req) => withdrawPending(req, deps));
resolver.define("getSettingsData", (req) => getSettingsData(req, deps));
resolver.define("saveSettings", (req) => saveSettings(req, deps));

export const issuePanelHandler = resolver.getDefinitions();
