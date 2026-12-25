import { Button, Callout, HTMLSelect, InputGroup, Tab, Tabs, Tag } from "@blueprintjs/core";
import type { ColDef } from "ag-grid-community";
import { useMemo, useState } from "react";
import { api } from "../api/client";
import { useDecisionsQuery } from "../api/queries";
import type { components } from "../api/schema";
import { Grid } from "../components/Grid";
import {
  DecisionDrawer,
  decisionLifecycleState,
  type TradeDecision,
} from "../components/intelligence/DecisionDetail";
import { Loadable } from "../components/Loadable";
import { PageHeader } from "../components/PageHeader";
import { SectionCard } from "../components/SectionCard";
import { StatusBadge } from "../components/StatusBadge";
import { download } from "../csv";
import { percent, time } from "../format";
import { usePref } from "../shell/prefs";
import { useDark } from "../shell/theme";
import { breadcrumbsForPath } from "../shell/workspaces";
import { notifySuccess } from "../toaster";

type Entry = components["schemas"]["Entry"];

const summary = (payload: Entry["payload"]) => JSON.stringify(payload).slice(0, 240);

const COLUMNS: ColDef<Entry>[] = [
  { field: "seq", headerName: "#", width: 70, maxWidth: 80, cellClass: "num", sort: "desc" },
  { field: "time", headerName: "Time", valueFormatter: (p) => time(p.value), width: 130 },
  { field: "kind", headerName: "Kind", filter: true, width: 140 },
  {
    field: "payload",
    headerName: "Payload",
    flex: 4,
    valueFormatter: (p) => summary(p.value),
    cellClass: "num muted",
  },
];

const DECISION_COLUMNS: ColDef<TradeDecision>[] = [
  { field: "as_of", headerName: "As of", width: 110, cellClass: "num" },
  { field: "instrument", headerName: "Instrument", width: 110, filter: true },
  { field: "strategy", headerName: "Strategy", flex: 1.2, filter: true },
  {
    field: "action",
    headerName: "Lifecycle",
    width: 150,
    cellRenderer: (p: { data?: TradeDecision }) =>
      p.data ? (
        <StatusBadge kind="decision" value={decisionLifecycleState(p.data)} compact />
      ) : null,
  },
  {
    field: "proposed_weight",
    headerName: "Weight",
    width: 90,
    type: "rightAligned",
    valueFormatter: (p) => percent(p.value, 1),
    cellClass: "num",
  },
  {
    field: "confidence",
    headerName: "Conf.",
    width: 85,
    type: "rightAligned",
    valueFormatter: (p) => percent(p.value, 0),
    cellClass: "num",
  },
  {
    field: "uncertainty",
    headerName: "Uncert.",
    width: 85,
    type: "rightAligned",
    valueFormatter: (p) => percent(p.value, 0),
    cellClass: "num",
  },
  {
    headerName: "Risk gate",
    width: 120,
    valueGetter: (p) => (p.data?.risk_assessment.approved ? "approved" : "critical"),
    cellRenderer: (p: { data?: TradeDecision }) =>
      p.data ? (
        <StatusBadge
          kind="risk"
          value={p.data.risk_assessment.approved ? "approved" : "critical"}
          label={p.data.risk_assessment.approved ? "Approved" : "Blocked"}
          compact
        />
      ) : null,
  },
  {
    headerName: "Shariah gate",
    width: 135,
    valueGetter: (p) => (p.data?.shariah_assessment.allowed ? "compliant" : "non_compliant"),
    cellRenderer: (p: { data?: TradeDecision }) =>
      p.data ? (
        <StatusBadge
          kind="shariah"
          value={
            p.data.shariah_assessment.status ||
            (p.data.shariah_assessment.allowed ? "compliant" : "non_compliant")
          }
          label={p.data.shariah_assessment.allowed ? "Allowed" : "Blocked"}
          compact
        />
      ) : null,
  },
];

export function Audit() {
  const dark = useDark();
  const [tab, setTab] = usePref<"chain" | "decisions">("audit-tab", "chain");
  const trail = api.useQuery("get", "/systematic/audit", { params: { query: { limit: 2000 } } });
  const decisions = useDecisionsQuery(100);
  const [selectedDecision, setSelectedDecision] = useState<TradeDecision | null>(null);
  const [kind, setKind] = useState("all");
  const [search, setSearch] = useState("");
  const [chosen, setChosen] = useState<Entry>();
  const entries = trail.data?.entries ?? [];
  const kinds = useMemo(() => [...new Set(entries.map((entry) => entry.kind))].sort(), [entries]);
  const needle = search.trim().toLowerCase();
  const rows = useMemo(
    () =>
      entries.filter((entry) => {
        if (kind !== "all" && entry.kind !== kind) return false;
        if (!needle) return true;
        return (
          String(entry.seq).includes(needle) ||
          entry.kind.toLowerCase().includes(needle) ||
          JSON.stringify(entry.payload).toLowerCase().includes(needle)
        );
      }),
    [entries, kind, needle],
  );
  const check = trail.data?.verification;
  const decisionRows = decisions.data ?? [];

  const chainPanel = (
    <div className="stack">
      {check ? (
        <Callout intent={check.valid ? "success" : "danger"} compact>
          {check.valid
            ? `${check.entries} entries, hash chain intact.`
            : `Hash chain broken at #${check.broken_at}.`}
        </Callout>
      ) : null}
      <SectionCard
        id="audit-entries"
        title="Entries"
        badge={<StatusBadge kind="dataNature" value="historical" compact />}
        actions={
          <div className="inline-actions">
            <InputGroup
              leftIcon="search"
              placeholder="Filter payload or kind…"
              aria-label="Filter audit entries"
              value={search}
              onValueChange={setSearch}
              className="field-md"
              rightElement={
                search ? (
                  <Button
                    minimal
                    small
                    icon="cross"
                    aria-label="Clear search"
                    onClick={() => setSearch("")}
                  />
                ) : undefined
              }
            />
            <HTMLSelect
              aria-label="Kind"
              value={kind}
              options={[{ value: "all", label: "All kinds" }, ...kinds]}
              onChange={(event) => setKind(event.currentTarget.value)}
            />
            <Button
              icon="download"
              disabled={!rows.length}
              onClick={() =>
                download(
                  "audit.csv",
                  rows.map((entry) => ({
                    seq: entry.seq,
                    time: entry.time,
                    kind: entry.kind,
                    payload: JSON.stringify(entry.payload),
                    hash: entry.hash,
                  })),
                )
              }
            >
              Export CSV
            </Button>
          </div>
        }
      >
        <Loadable
          query={trail}
          isEmpty={rows.length === 0}
          empty="No audit entries"
          emptyIcon="history"
        >
          <Grid
            rows={rows}
            columns={COLUMNS}
            rowId={(entry) => String(entry.seq)}
            onRow={setChosen}
            height={460}
            empty="No entries"
            dark={dark}
            ariaLabel="Hash-chained audit entries"
          />
        </Loadable>
      </SectionCard>
      {chosen ? (
        <section className="panel stack">
          <div className="row">
            <h2 className="panel-title grow">
              #{chosen.seq} {chosen.kind}
            </h2>
            <Tag minimal className="num">
              {chosen.hash.slice(0, 16)}
            </Tag>
            <Button
              small
              minimal
              icon="clipboard"
              onClick={() => {
                void navigator.clipboard?.writeText(JSON.stringify(chosen.payload, null, 2));
                void notifySuccess("Audit payload copied");
              }}
            >
              Copy JSON
            </Button>
            <Button
              small
              minimal
              icon="cross"
              aria-label="Close"
              onClick={() => setChosen(undefined)}
            />
          </div>
          <pre className="payload">{JSON.stringify(chosen.payload, null, 2)}</pre>
        </section>
      ) : null}
    </div>
  );

  const decisionsPanel = (
    <SectionCard
      id="audit-decisions"
      title="Decision records"
      subtitle="Select any decision row (click or Enter/Space) to open the Decision Intelligence inspector."
      badge={<StatusBadge kind="dataNature" value="historical" compact />}
    >
      <Loadable
        query={decisions}
        rows={5}
        isEmpty={decisionRows.length === 0}
        empty="No persisted trade decisions yet."
        emptyIcon="shield"
      >
        <Grid
          rows={decisionRows}
          columns={DECISION_COLUMNS}
          rowId={(d) => d.id}
          onRow={setSelectedDecision}
          height={480}
          dark={dark}
          ariaLabel="Persisted decision records"
        />
      </Loadable>
      <DecisionDrawer decision={selectedDecision} onClose={() => setSelectedDecision(null)} />
    </SectionCard>
  );

  return (
    <div className="stack">
      <PageHeader
        title="Audit log"
        glossaryKey="Audit log"
        subtitle="Tamper-evident hash-chained operational events and persisted TradeDecision audit trail."
        breadcrumbs={breadcrumbsForPath("/audit")}
        badges={
          check ? (
            <StatusBadge
              kind="risk"
              value={check.valid ? "normal" : "critical"}
              label={check.valid ? "Chain intact" : `Broken at #${check.broken_at}`}
              compact
            />
          ) : (
            <StatusBadge
              kind="connectivity"
              value={trail.isError ? "offline" : "unavailable"}
              label={trail.isError ? "Offline" : "Verifying"}
              compact
            />
          )
        }
      />
      <Tabs
        id="audit-tabs"
        selectedTabId={tab}
        onChange={(next) => setTab(next as "chain" | "decisions")}
        renderActiveTabPanelOnly
      >
        <Tab id="chain" title="Hash-chained log" panel={chainPanel} />
        <Tab id="decisions" title="Decision records" panel={decisionsPanel} />
      </Tabs>
    </div>
  );
}
