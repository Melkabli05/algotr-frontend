import { Button, HTMLSelect, HTMLTable, Tab, Tabs } from "@blueprintjs/core";
import type { ColDef } from "ag-grid-community";
import { useState } from "react";
import { api } from "../api/client";
import { useAutomationQuery, useDecisionsQuery } from "../api/queries";
import type { components } from "../api/schema";
import { Chart } from "../components/Chart";
import { ChartCard } from "../components/ChartCard";
import { PanelTitle } from "../components/Explained";
import { Figure } from "../components/Figure";
import { Grid } from "../components/Grid";
import {
  DecisionDrawer,
  decisionLifecycleState,
  type TradeDecision,
} from "../components/intelligence/DecisionDetail";
import { DigitalTwinPanel } from "../components/intelligence/DigitalTwinPanel";
import { KnowledgeGraphPanel } from "../components/intelligence/KnowledgeGraphPanel";
import { PortfolioMandatesPanel } from "../components/intelligence/PortfolioMandatesPanel";
import { Loadable } from "../components/Loadable";
import { PageHeader } from "../components/PageHeader";
import { SectionCard } from "../components/SectionCard";
import { StatusBadge } from "../components/StatusBadge";
import { money, percent, time } from "../format";
import { themePalette } from "../shell/palette";
import { usePref } from "../shell/prefs";
import { useDark } from "../shell/theme";
import { breadcrumbsForPath } from "../shell/workspaces";
import { Storyboard } from "./Storyboard";

type Limit = components["schemas"]["Limit"];

const STEPS: { state: string; label: string }[] = [
  { state: "normal", label: "Normal" },
  { state: "watch", label: "Watch" },
  { state: "reduce", label: "Half size" },
  { state: "defensive", label: "Sells only" },
  { state: "flatten", label: "Flatten" },
];

export function limitValue(limit: Limit): string {
  if (limit.value == null) return limit.scope === "order" ? "per order" : "—";
  if (limit.unit === "bps") return `${limit.value.toFixed(0)} bps`;
  if (limit.unit === "ratio") return limit.value.toFixed(2);
  return percent(limit.value);
}

export function limitThreshold(limit: Limit): string {
  if (limit.unit === "bps") return `${limit.threshold.toFixed(0)} bps`;
  if (limit.unit === "ratio") return limit.threshold.toFixed(2);
  return percent(limit.threshold, limit.threshold < 0.05 ? 1 : 0);
}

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
    width: 95,
    type: "rightAligned",
    valueFormatter: (p) => percent(p.value, 1),
    cellClass: "num",
  },
  {
    headerName: "Risk",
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
    headerName: "Shariah",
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

const LIMIT_COLUMNS: ColDef<Limit>[] = [
  { field: "name", headerName: "Limit", flex: 1.3, filter: true },
  {
    headerName: "Status",
    width: 125,
    valueGetter: (p) => {
      const used = p.data?.used;
      if (used == null) return "normal";
      if (used >= 1) return "critical";
      if (used >= 0.9) return "warn";
      return "normal";
    },
    cellRenderer: (p: { data?: Limit }) => {
      if (!p.data) return null;
      const used = p.data.used;
      if (used == null) {
        return <StatusBadge kind="risk" value="normal" label="Per order" compact />;
      }
      if (used >= 1) {
        return <StatusBadge kind="risk" value="critical" label="At cap" compact />;
      }
      if (used >= 0.9) {
        return <StatusBadge kind="risk" value="warn" label="Near cap" compact />;
      }
      return <StatusBadge kind="risk" value="normal" label="Within cap" compact />;
    },
  },
  {
    headerName: "Now",
    width: 115,
    type: "rightAligned",
    valueGetter: (p) => (p.data ? limitValue(p.data) : "—"),
    cellClass: (p) => {
      const used = p.data?.used;
      if (used != null && used >= 1) return "num loss";
      if (used != null && used >= 0.9) return "num warn-text";
      return "num";
    },
  },
  {
    headerName: "Threshold",
    width: 115,
    type: "rightAligned",
    valueGetter: (p) => (p.data ? limitThreshold(p.data) : "—"),
    cellClass: "num",
  },
  {
    field: "used",
    headerName: "Use",
    width: 190,
    cellRenderer: (p: { data?: Limit }) => {
      if (!p.data) return null;
      if (p.data.used == null) {
        return (
          <span className="muted">
            {p.data.scope === "order" ? "checked on each buy" : "not enough holdings"}
          </span>
        );
      }
      return (
        <span className="inline-actions">
          <meter
            className="meter"
            aria-label={p.data.name}
            min={0}
            max={1}
            low={0.5}
            high={0.9}
            optimum={0}
            value={Math.min(p.data.used, 1)}
          />
          <span className="num">{percent(p.data.used, 0)}</span>
        </span>
      );
    },
  },
  {
    field: "last_triggered",
    headerName: "Last triggered",
    width: 155,
    valueFormatter: (p) => (p.value ? time(p.value) : "—"),
    cellClass: "num muted",
  },
];

function KillPanel() {
  const automation = useAutomationQuery();
  const state = automation.data?.kill_state;
  const config = automation.data?.config;
  const at = state ? STEPS.findIndex((step) => step.state === state) : -1;
  const severe = Boolean(automation.data?.halted) || state === "defensive" || state === "flatten";
  const elevated = state === "watch" || state === "reduce";
  const tone = severe ? "bad" : elevated ? "warn" : "default";
  return (
    <SectionCard
      id="risk-kill-switch"
      title="Kill switch"
      tone={tone}
      badge={
        <StatusBadge
          kind="risk"
          value={automation.data?.halted ? "halted" : (state ?? "normal")}
          compact
        />
      }
    >
      <ol className="kill-steps" aria-label="Kill switch steps">
        {STEPS.map((step, index) => {
          const active = index === at;
          const stepTone = index >= 3 ? "bad" : index >= 1 ? "warn" : "ok";
          return (
            <li
              key={step.state}
              aria-current={active ? "step" : undefined}
              className={`kill-step${active ? ` kill-step-${stepTone}` : ""}`}
            >
              {step.label}
            </li>
          );
        })}
      </ol>
      {config ? (
        <p className="muted mb-0">
          Autopilot drawdown {percent(automation.data?.book.drawdown)}: watch from{" "}
          {percent(config.max_drawdown * 0.25)}, half size from{" "}
          {percent(config.max_drawdown * config.reduce_at)}, sells only from{" "}
          {percent(config.max_drawdown * 0.75)}, flatten at {percent(config.max_drawdown, 0)}.{" "}
          {automation.data?.halted ? `Halted: ${automation.data.halted}` : ""}
        </p>
      ) : automation.isError ? (
        <p className="muted mb-0">Kill switch status unavailable while backend is offline.</p>
      ) : null}
    </SectionCard>
  );
}

function DecisionGovernanceLog() {
  const dark = useDark();
  const decisions = useDecisionsQuery(30);
  const [selected, setSelected] = useState<TradeDecision | null>(null);
  const rows = decisions.data ?? [];
  return (
    <SectionCard
      id="risk-decisions"
      title="Persisted trade decisions"
      subtitle="Select any decision row (click or Enter/Space) to inspect full risk and Shariah gate details."
      badge={<StatusBadge kind="dataNature" value="historical" compact />}
    >
      <Loadable
        query={decisions}
        rows={4}
        isEmpty={rows.length === 0}
        empty="No persisted trade decisions recorded yet."
      >
        <Grid
          rows={rows}
          columns={DECISION_COLUMNS}
          rowId={(d) => d.id}
          onRow={setSelected}
          height="auto"
          dark={dark}
          ariaLabel="Persisted trade decisions"
        />
      </Loadable>
      <DecisionDrawer decision={selected} onClose={() => setSelected(null)} />
    </SectionCard>
  );
}

const RISK_TABS = ["portfolio", "mandates", "governance"] as const;

export function Risk() {
  const dark = useDark();
  const [tab, setTab] = usePref<(typeof RISK_TABS)[number]>("risk-tab", "portfolio");
  const automation = useAutomationQuery();
  const summary = api.useQuery("get", "/risk/summary", undefined, { refetchInterval: 60_000 });
  const [severity, setSeverity] = useState("all");
  const [selectedLimit, setSelectedLimit] = useState<Limit | null>(null);
  const data = summary.data;
  const events = (data?.events ?? []).filter(
    (event) => severity === "all" || event.severity === severity,
  );
  const colors = themePalette(dark);
  const accent = colors.accent;
  const sectorCap = data?.limits.find((limit) => limit.name === "Sector")?.threshold;
  const positionCap = data?.limits.find((limit) => limit.name === "Position size")?.threshold;
  const killState = automation.data?.halted ? "halted" : (automation.data?.kill_state ?? "normal");
  const anyLimitAtCap = (data?.limits ?? []).some((l) => l.used != null && l.used >= 1);

  const portfolioTab = (
    <div className="stack">
      <KillPanel />
      {!data ? (
        <section className="panel">
          <Loadable query={summary} rows={6} isEmpty empty="No risk data">
            {null}
          </Loadable>
        </section>
      ) : (
        <>
          <SectionCard
            id="risk-var"
            title={`Value at risk, last ${data.days} days of today's holdings`}
            badge={<StatusBadge kind="dataNature" value="historical" compact />}
          >
            <div className="strip">
              {data.var.map((row) => (
                <Figure
                  key={`${row.confidence}-${row.horizon}`}
                  label={`${percent(row.confidence, 0)}, ${row.horizon} day${row.horizon > 1 ? "s" : ""}`}
                  value={money(row.dollars)}
                  note={`${percent(row.historical, 2)} historical · ${percent(row.parametric, 2)} normal · ${percent(row.shortfall, 2)} shortfall`}
                />
              ))}
              {data.var.length === 0 ? <span className="muted">No holdings</span> : null}
            </div>
          </SectionCard>
          <div className="grid-2">
            <ChartCard
              title={`By sector, cap ${percent(sectorCap, 0)} for stocks`}
              dataNature="historical"
            >
              <Chart
                label="Exposure by sector"
                height={40 + data.sectors.length * 30}
                option={{
                  tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
                  xAxis: {
                    type: "value",
                    max: 1,
                    axisLabel: { formatter: (value: number) => `${(value * 100).toFixed(0)}%` },
                  },
                  yAxis: {
                    type: "category",
                    inverse: true,
                    data: data.sectors.map((item) => item.name),
                  },
                  series: [
                    {
                      type: "bar",
                      data: data.sectors.map((item) => item.share),
                      color: accent,
                      markLine: sectorCap
                        ? {
                            symbol: "none",
                            data: [{ xAxis: sectorCap }],
                            lineStyle: { color: colors.loss },
                            label: { formatter: "cap" },
                          }
                        : undefined,
                    },
                  ],
                }}
              />
            </ChartCard>
            <ChartCard title="By strategy" dataNature="historical">
              <Chart
                label="Exposure by strategy"
                height={40 + data.strategies.length * 30}
                option={{
                  tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
                  xAxis: {
                    type: "value",
                    axisLabel: { formatter: (value: number) => `${(value * 100).toFixed(0)}%` },
                  },
                  yAxis: {
                    type: "category",
                    inverse: true,
                    data: data.strategies.map((item) => item.name),
                  },
                  series: [
                    {
                      type: "bar",
                      data: data.strategies.map((item) => item.share),
                      color: colors.muted,
                    },
                  ],
                }}
              />
            </ChartCard>
            <ChartCard
              title={`Top positions, limit ${percent(positionCap, 0)}`}
              dataNature="historical"
            >
              <Chart
                label="Largest positions"
                height={40 + data.concentration.length * 30}
                option={{
                  tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
                  xAxis: {
                    type: "value",
                    axisLabel: { formatter: (value: number) => `${(value * 100).toFixed(0)}%` },
                  },
                  yAxis: {
                    type: "category",
                    inverse: true,
                    data: data.concentration.map((item) => item.name),
                  },
                  series: [
                    {
                      type: "bar",
                      data: data.concentration.map((item) => item.share),
                      color: accent,
                      markLine: positionCap
                        ? {
                            symbol: "none",
                            data: [{ xAxis: positionCap }],
                            lineStyle: { color: colors.loss },
                            label: { formatter: "limit" },
                          }
                        : undefined,
                    },
                  ],
                }}
              />
            </ChartCard>
            <SectionCard
              id="risk-correlation"
              title={`Correlation of daily returns, last ${data.days} days`}
              badge={<StatusBadge kind="dataNature" value="historical" compact />}
            >
              {data.correlation.symbols.length < 2 ? (
                <p className="muted">Fewer than two holdings</p>
              ) : (
                <HTMLTable compact className="num">
                  <thead>
                    <tr>
                      <th />
                      {data.correlation.symbols.map((symbol) => (
                        <th key={symbol}>{symbol}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.correlation.symbols.map((symbol, row) => (
                      <tr key={symbol}>
                        <th>{symbol}</th>
                        {data.correlation.matrix[row]?.map((value, column) => (
                          <td
                            key={data.correlation.symbols[column]}
                            style={{
                              background: `color-mix(in srgb, ${value >= 0 ? accent : colors.loss} ${Math.round(Math.abs(value) * 55)}%, transparent)`,
                            }}
                          >
                            {value.toFixed(2)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </HTMLTable>
              )}
            </SectionCard>
          </div>
        </>
      )}
      <DigitalTwinPanel />
      <KnowledgeGraphPanel />
    </div>
  );

  const governanceTab = (
    <div className="stack">
      <KillPanel />
      {data ? (
        <SectionCard
          id="risk-limits"
          title="Limits"
          subtitle="Deterministic pre-trade and portfolio risk thresholds."
          badge={
            <StatusBadge
              kind="risk"
              value={anyLimitAtCap ? "critical" : "normal"}
              label={anyLimitAtCap ? "Limit reached" : "Within limits"}
              compact
            />
          }
        >
          <Grid
            rows={data.limits}
            columns={LIMIT_COLUMNS}
            rowId={(limit) => limit.name}
            onRow={(limit) => setSelectedLimit(limit)}
            height="auto"
            dark={dark}
            ariaLabel="Risk limits"
          />
          {selectedLimit ? (
            <div className="m3-sub-card panel-head">
              <span className="num">
                <strong>{selectedLimit.name}</strong>: {limitValue(selectedLimit)} / threshold{" "}
                {limitThreshold(selectedLimit)}
                {selectedLimit.last_triggered
                  ? ` · last triggered ${time(selectedLimit.last_triggered)}`
                  : ""}
              </span>
              <Button
                small
                minimal
                icon="cross"
                aria-label="Clear selected limit"
                onClick={() => setSelectedLimit(null)}
              />
            </div>
          ) : null}
        </SectionCard>
      ) : null}
      <DecisionGovernanceLog />
      <Storyboard events={data?.events ?? []} />
      <section className="panel">
        <div className="panel-head">
          <PanelTitle>Risk events</PanelTitle>
          <HTMLSelect
            minimal
            value={severity}
            onChange={(event) => setSeverity(event.currentTarget.value)}
            options={[
              { value: "all", label: "All" },
              { value: "critical", label: "Critical" },
              { value: "warning", label: "Warnings" },
              { value: "info", label: "Drift" },
            ]}
            aria-label="Severity"
          />
        </div>
        {events.length === 0 ? <p className="muted">No events</p> : null}
        <ul className="feed">
          {events.map((event) => (
            <li key={`${event.time}-${event.title}`}>
              <span className="num muted">{time(event.time)}</span>
              <StatusBadge
                kind="risk"
                value={event.severity === "info" ? "normal" : event.severity}
                label={
                  event.severity === "critical"
                    ? "Critical"
                    : event.severity === "warning"
                      ? "Warning"
                      : "Drift"
                }
                compact
              />
              <span>
                {event.title}
                {event.detail ? <span className="muted"> · {event.detail}</span> : null}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );

  return (
    <div className="stack">
      <PageHeader
        title="Risk"
        glossaryKey="Risk"
        subtitle="Portfolio value at risk, stress Digital Twin, exposure knowledge graph, policy mandates, and deterministic limits."
        breadcrumbs={breadcrumbsForPath("/risk")}
        badges={
          <>
            <StatusBadge kind="risk" value={killState} compact />
            {anyLimitAtCap ? (
              <StatusBadge kind="risk" value="critical" label="Limit at cap" compact />
            ) : null}
          </>
        }
      />
      <Tabs
        id="risk-tabs"
        selectedTabId={tab}
        onChange={(next) => setTab(next as (typeof RISK_TABS)[number])}
        renderActiveTabPanelOnly
      >
        <Tab id="portfolio" title="Portfolio risk & Digital Twin" panel={portfolioTab} />
        <Tab id="mandates" title="Mandates & allocation" panel={<PortfolioMandatesPanel />} />
        <Tab id="governance" title="Risk governance & decisions" panel={governanceTab} />
      </Tabs>
    </div>
  );
}
