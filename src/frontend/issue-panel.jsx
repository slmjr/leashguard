import React, { useCallback, useEffect, useState } from "react";
import ForgeReconciler, {
  Box,
  Button,
  ButtonGroup,
  DynamicTable,
  Heading,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Strong,
  Text,
} from "@forge/react";
import { invoke } from "@forge/bridge";
import { useProductContext } from "@forge/react";
import { formatChange, formatTime, pendingViewerActions } from "./format.js";

const verdictAppearance = {
  allow: "success",
  "needs-approval": "moved",
  block: "removed",
  withdrawn: "default",
};

const App = () => {
  const context = useProductContext();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setError("");
    const result = await invoke("getIssuePanelData");
    if (!result?.ok) {
      setError(result?.error || "Could not load the Leashguard log.");
      return;
    }
    setData(result);
  }, []);

  useEffect(() => {
    if (context?.extension?.issue?.key) {
      load().catch((err) => setError(err.message || String(err)));
    }
  }, [context, load]);

  const resolve = async (pendingId, approved) => {
    setBusyId(pendingId);
    setNotice("");
    setError("");
    try {
      const result = await invoke("resolvePending", { pendingId, approved });
      if (!result?.ok) {
        setError(result?.error || "The decision could not be recorded.");
      } else {
        setNotice(
          approved
            ? "The change was approved and applied."
            : "The change was rejected and was not applied."
        );
        await load();
      }
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setBusyId("");
    }
  };

  const withdraw = async (pendingId) => {
    setBusyId(pendingId);
    setNotice("");
    setError("");
    try {
      const result = await invoke("withdrawPending", { pendingId });
      if (!result?.ok) {
        setError(result?.error || "The request could not be withdrawn.");
      } else {
        setNotice("The request was withdrawn. The change was not applied.");
        await load();
      }
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setBusyId("");
    }
  };

  if (!data && !error) {
    return (
      <Box padding="space.200">
        <Spinner size="medium" />
      </Box>
    );
  }

  const rows = (data?.entries || []).map((entry, index) => ({
    key: `${entry.ts}-${entry.pendingId || index}`,
    cells: [
      { key: "ts", content: formatTime(entry.ts) },
      { key: "actor", content: entry.actorType ? `${entry.actorType}` : "—" },
      { key: "change", content: formatChange(entry.change) },
      {
        key: "verdict",
        content: (
          <Lozenge appearance={verdictAppearance[entry.verdict] || "default"}>
            {entry.verdict}
          </Lozenge>
        ),
      },
      { key: "rule", content: entry.rule || "—" },
    ],
  }));

  return (
    <Box padding="space.200">
      <Stack space="space.200">
        <Heading size="medium">Leashguard</Heading>
        {data?.freeze ? (
          <SectionMessage appearance="warning" title="Freeze is on">
            <Text>Every guarded agent write in this project is blocked until a project admin turns freeze off.</Text>
          </SectionMessage>
        ) : null}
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

        <Heading size="small">Pending approvals</Heading>
        {(data?.pending || []).length === 0 ? (
          <Text>No changes are waiting for approval on this issue.</Text>
        ) : (
          <Stack space="space.150">
            {data.pending.map((item) => (
              <Box key={item.id} padding="space.100">
                <Stack space="space.100">
                  <Text>
                    <Strong>{formatChange(item.change)}</Strong>
                    {item.decision?.rule ? ` — ${item.decision.rule}` : ""}
                  </Text>
                  <Text>{item.decision?.reason || "Held for approval."}</Text>
                  {pendingActionButtons(item, data, busyId, resolve, withdraw)}
                </Stack>
              </Box>
            ))}
          </Stack>
        )}

        <Heading size="small">Decision log</Heading>
        {rows.length === 0 ? (
          <Text>No policy decisions have been recorded for this issue yet.</Text>
        ) : (
          <DynamicTable
            head={{
              cells: [
                { key: "ts", content: "Time" },
                { key: "actor", content: "Actor" },
                { key: "change", content: "Intended change" },
                { key: "verdict", content: "Verdict" },
                { key: "rule", content: "Rule" },
              ],
            }}
            rows={rows}
          />
        )}
      </Stack>
    </Box>
  );
};



function pendingActionButtons(item, data, busyId, resolve, withdraw) {
  const actions = pendingViewerActions(item, {
    viewerAccountId: data?.viewerAccountId,
    isAdmin: data?.isAdmin,
  });
  return (
    <Stack space="space.100">
      {actions.canResolve ? (
        <ButtonGroup>
          <Button
            appearance="primary"
            isDisabled={Boolean(busyId)}
            onClick={() => resolve(item.id, true)}
          >
            {busyId === item.id ? "Working…" : "Approve"}
          </Button>
          <Button
            appearance="danger"
            isDisabled={Boolean(busyId)}
            onClick={() => resolve(item.id, false)}
          >
            Reject
          </Button>
        </ButtonGroup>
      ) : null}
      {actions.canWithdraw ? (
        <Button
          appearance="default"
          isDisabled={Boolean(busyId)}
          onClick={() => withdraw(item.id)}
        >
          {busyId === item.id ? "Working…" : "Withdraw"}
        </Button>
      ) : null}
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
