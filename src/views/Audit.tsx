import {
  Button,
  Callout,
  HTMLSelect,
  HTMLTable,
  InputGroup,
  Tab,
  Tabs,
  Tag,
} from "@blueprintjs/core";
import type { ColDef } from "ag-grid-community";
import { useMemo, useState } from "react";
import { api } from "../api/client";
import { useDecisionsQuery } from "../api/queries";
import type { components } from "../api/schema";
import { Explained, Th } from "../components/Explained";
import { Grid } from "../components/Grid";
import {
  DecisionDrawer,
  decisionActionMeta,
  type TradeDecision,
} from "../components/intelligence/DecisionDetail";
import { Loadable } from "../components/Loadable";
import { download } from "../csv";
import { percent, time } from "../format";
import { page } from "../glossary";
import { usePref } from "../shell/prefs";
import { useDark } from "../shell/theme";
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
      <section className="panel stack">
        <div className="row">
          <h2 className="panel-title grow">Entries</h2>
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
          />
        </Loadable>
      </section>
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
    <section className="panel stack-sm">
      <Loadable
        query={decisions}
        rows={5}
        isEmpty={decisionRows.length === 0}
        empty="No persisted trade decisions yet."
        emptyIcon="shield"
      >
        <HTMLTable compact striped interactive className="table-full num">
          <thead>
            <tr>
              <Th>As of</Th>
              <Th>Instrument</Th>
              <Th>Strategy</Th>
              <Th>Action</Th>
              <Th className="right">Weight</Th>
              <Th className="right">Conf.</Th>
              <Th className="right">Uncert.</Th>
              <Th>Governance</Th>
            </tr>
          </thead>
          <tbody>
            {decisionRows.map((d) => {
              const meta = decisionActionMeta(d.action);
              return (
                <tr key={d.id} onClick={() => setSelectedDecision(d)} style={{ cursor: "pointer" }}>
                  <td>{d.as_of}</td>
                  <td>
                    <strong>{d.instrument}</strong>
                  </td>
                  <td>{d.strategy}</td>
                  <td>
                    <Tag minimal round intent={meta.intent} icon={meta.icon}>
                      {meta.label}
                    </Tag>
                  </td>
                  <td className="right">{percent(d.proposed_weight, 1)}</td>
                  <td className="right">{percent(d.confidence, 0)}</td>
                  <td className="right">{percent(d.uncertainty, 0)}</td>
                  <td>
                    <div className="m3-badge-row">
                      <Tag minimal intent={d.risk_assessment.approved ? "success" : "danger"}>
                        Risk {d.risk_assessment.approved ? "OK" : "Block"}
                      </Tag>
                      <Tag minimal intent={d.shariah_assessment.allowed ? "success" : "danger"}>
                        Shariah {d.shariah_assessment.allowed ? "OK" : "Block"}
                      </Tag>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </HTMLTable>
      </Loadable>
      <DecisionDrawer decision={selectedDecision} onClose={() => setSelectedDecision(null)} />
    </section>
  );

  return (
    <div className="stack">
      <h1 className="panel-title m-0">
        <Explained text={page("Audit log")}>Audit log</Explained>
      </h1>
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
