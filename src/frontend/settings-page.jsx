import React, { useCallback, useEffect, useState } from "react";
import ForgeReconciler, {
  Box,
  Button,
  DynamicTable,
  Form,
  Heading,
  Label,
  SectionMessage,
  Spinner,
  Stack,
  Text,
  Textfield,
  Toggle,
} from "@forge/react";
import { invoke } from "@forge/bridge";
import { useProductContext } from "@forge/react";

const emptyForm = {
  freeze: false,
  rateCapPerHour: "20",
  dailyDoneCap: "10",
  protectedPriorities: "Highest",
  protectedLabels: "prod, security",
  bulkIssueLimit: "5",
  bulkWindowMinutes: "5",
  approverAccountId: "",
};

const App = () => {
  const context = useProductContext();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminCheckError, setAdminCheckError] = useState("");
  const [form, setForm] = useState(emptyForm);
  const [audit, setAudit] = useState([]);

  const load = useCallback(async () => {
    setError("");
    const result = await invoke("getSettingsData");
    if (!result?.ok) {
      setError(result?.error || "Could not load the project policy.");
      setLoading(false);
      return;
    }
    setIsAdmin(Boolean(result.isAdmin));
    setAdminCheckError(result.adminCheckError || "");
    setForm(policyToForm(result.policy));
    setAudit(result.audit || []);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (context?.extension?.project?.key) {
      load().catch((err) => {
        setError(err.message || String(err));
        setLoading(false);
      });
    }
  }, [context, load]);

  const setField = (field) => (event) => {
    const value = event?.target ? event.target.value : event;
    setForm((current) => ({ ...current, [field]: value }));
  };

  const onSubmit = async () => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const result = await invoke("saveSettings", { policy: formToPolicy(form) });
      if (!result?.ok) {
        setError(result?.error || "The policy could not be saved.");
      } else {
        setForm(policyToForm(result.policy));
        setAudit(result.audit || []);
        setNotice("Policy saved. The change is in the policy log below.");
      }
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <Box padding="space.200">
        <Spinner size="medium" />
      </Box>
    );
  }

  const auditRows = audit.map((entry, index) => ({
    key: `${entry.ts}-${index}`,
    cells: [
      { key: "ts", content: entry.ts ? String(entry.ts).replace("T", " ").slice(0, 19) + " UTC" : "—" },
      { key: "actor", content: entry.actorId || "—" },
      { key: "summary", content: entry.summary || "—" },
    ],
  }));

  return (
    <Box padding="space.200">
      <Stack space="space.200">
        <Heading size="large">Leashguard policy</Heading>
        <Text>
          These rules apply to every guarded agent write in this project. Enforcement runs in code, not in the agent prompt.
        </Text>
        {error ? (
          <SectionMessage appearance="error" title="Something went wrong">
            <Text>{error}</Text>
          </SectionMessage>
        ) : null}
        {notice ? (
          <SectionMessage appearance="success">
            <Text>{notice}</Text>
          </SectionMessage>
        ) : null}
        {!isAdmin ? (
          <SectionMessage appearance="information" title="View only">
            <Text>
              {adminCheckError
                ? `Only a project admin can change this policy. ${adminCheckError}`
                : "Only a project admin can change this policy."}
            </Text>
          </SectionMessage>
        ) : null}

        <Form onSubmit={onSubmit}>
          <Stack space="space.200">
            <Heading size="medium">Freeze agent writes</Heading>
            <Toggle
              id="freeze"
              isChecked={Boolean(form.freeze)}
              isDisabled={!isAdmin || saving}
              label="Freeze agent writes"
              onChange={() => setForm((current) => ({ ...current, freeze: !current.freeze }))}
            />
            <Text>When freeze is on, every guarded agent write is blocked.</Text>

            <Label labelFor="rateCapPerHour">Agent writes per project per hour (block after this)</Label>
            <Textfield id="rateCapPerHour" isDisabled={!isAdmin} value={form.rateCapPerHour} onChange={setField("rateCapPerHour")} />

            <Label labelFor="dailyDoneCap">Agent transitions to Done or Closed per day (needs approval after this)</Label>
            <Textfield id="dailyDoneCap" isDisabled={!isAdmin} value={form.dailyDoneCap} onChange={setField("dailyDoneCap")} />
            <Text>Daily caps use UTC days (00:00–24:00 Coordinated Universal Time), not the site's local timezone. The hourly rate cap is a rolling 60 minutes.</Text>

            <Label labelFor="protectedPriorities">Protected priorities (comma-separated)</Label>
            <Textfield id="protectedPriorities" isDisabled={!isAdmin} value={form.protectedPriorities} onChange={setField("protectedPriorities")} />

            <Label labelFor="protectedLabels">Protected labels (comma-separated)</Label>
            <Textfield id="protectedLabels" isDisabled={!isAdmin} value={form.protectedLabels} onChange={setField("protectedLabels")} />

            <Label labelFor="bulkIssueLimit">Bulk guard: different issues in the window</Label>
            <Textfield id="bulkIssueLimit" isDisabled={!isAdmin} value={form.bulkIssueLimit} onChange={setField("bulkIssueLimit")} />

            <Label labelFor="bulkWindowMinutes">Bulk guard window (minutes)</Label>
            <Textfield id="bulkWindowMinutes" isDisabled={!isAdmin} value={form.bulkWindowMinutes} onChange={setField("bulkWindowMinutes")} />

            <Label labelFor="approverAccountId">Approver accountId (mentioned when approval is requested)</Label>
            <Textfield id="approverAccountId" isDisabled={!isAdmin} value={form.approverAccountId} onChange={setField("approverAccountId")} />

            <Button appearance="primary" type="submit" isDisabled={!isAdmin || saving}>
              {saving ? "Saving…" : "Save policy"}
            </Button>
          </Stack>
        </Form>

        <Heading size="small">Policy changes</Heading>
        {auditRows.length === 0 ? (
          <Text>No policy changes have been recorded in this project yet.</Text>
        ) : (
          <DynamicTable
            head={{
              cells: [
                { key: "ts", content: "Time" },
                { key: "actor", content: "Changed by" },
                { key: "summary", content: "What changed" },
              ],
            }}
            rows={auditRows}
          />
        )}
      </Stack>
    </Box>
  );
};

function policyToForm(policy) {
  return {
    freeze: Boolean(policy?.freeze),
    rateCapPerHour: String(policy?.rateCapPerHour ?? 20),
    dailyDoneCap: String(policy?.dailyDoneCap ?? 10),
    protectedPriorities: (policy?.protectedPriorities || []).join(", "),
    protectedLabels: (policy?.protectedLabels || []).join(", "),
    bulkIssueLimit: String(policy?.bulkIssueLimit ?? 5),
    bulkWindowMinutes: String(policy?.bulkWindowMinutes ?? 5),
    approverAccountId: policy?.approverAccountId || "",
  };
}

function formToPolicy(form) {
  const list = (value) =>
    String(value || "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
  return {
    freeze: Boolean(form.freeze),
    rateCapPerHour: Number(form.rateCapPerHour),
    dailyDoneCap: Number(form.dailyDoneCap),
    protectedPriorities: list(form.protectedPriorities),
    protectedLabels: list(form.protectedLabels),
    bulkIssueLimit: Number(form.bulkIssueLimit),
    bulkWindowMinutes: Number(form.bulkWindowMinutes),
    approverAccountId: String(form.approverAccountId || "").trim(),
  };
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
