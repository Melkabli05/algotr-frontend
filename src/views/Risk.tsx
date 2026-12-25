import { HTMLSelect, HTMLTable, Tab, Tabs, Tag } from "@blueprintjs/core";
import { useState } from "react";
import { api } from "../api/client";
import { useDecisionsQuery } from "../api/queries";
import type { components } from "../api/schema";
import { Chart } from "../components/Chart";
import { Explained, PanelTitle, Th } from "../components/Explained";
import { Figure } from "../components/Figure";
import {
  DecisionDrawer,
  decisionActionMeta,
  type TradeDecision,
} from "../components/intelligence/DecisionDetail";
import { DigitalTwinPanel } from "../components/intelligence/DigitalTwinPanel";
import { KnowledgeGraphPanel } from "../components/intelligence/KnowledgeGraphPanel";
import { PortfolioMandatesPanel } from "../components/intelligence/PortfolioMandatesPanel";
import { Loadable } from "../components/Loadable";
import { money, percent, time } from "../format";
import { page } from "../glossary";
import { themePalette } from "../shell/palette";
import { usePref } from "../shell/prefs";
import { useDark } from "../shell/theme";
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

function KillPanel() {
  const automation = api.useQuery("get", "/systematic/automation");
  const state = automation.data?.kill_state;
  const config = automation.data?.config;
  const at = state ? STEPS.findIndex((step) => step.state === state) : -1;
  const severe = Boolean(automation.data?.halted) || state === "defensive" || state === "flatten";
  const elevated = state === "watch" || state === "reduce";
  const panelTone = severe ? " panel-bad" : elevated ? " panel-warn" : "";
  return (
    <section className={`panel${panelTone}`}>
      <PanelTitle>Kill switch</PanelTitle>
      <ol className="kill-steps" aria-label="Kill switch steps">
        {STEPS.map((step, index) => {
          const active = index === at;
          const tone = index >= 3 ? "bad" : index >= 1 ? "warn" : "ok";
          return (
            <li
              key={step.state}
              aria-current={active ? "step" : undefined}
              className={`kill-step${active ? ` kill-step-${tone}` : ""}`}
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
    </section>
  );
}

function DecisionGovernanceLog() {
  const decisions = useDecisionsQuery(30);
  const [selected, setSelected] = useState<TradeDecision | null>(null);
  const rows = decisions.data ?? [];
  return (
    <section className="panel stack-sm">
      <PanelTitle>Persisted trade decisions</PanelTitle>
      <Loadable
        query={decisions}
        rows={4}
        isEmpty={rows.length === 0}
        empty="No persisted trade decisions recorded yet."
      >
        <HTMLTable compact striped interactive className="table-full num">
          <thead>
            <tr>
              <Th>As of</Th>
              <Th>Instrument</Th>
              <Th>Strategy</Th>
              <Th>Action</Th>
              <Th className="right">Weight</Th>
              <Th className="right">Risk</Th>
              <Th className="right">Shariah</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((d) => {
              const meta = decisionActionMeta(d.action);
              return (
                <tr key={d.id} onClick={() => setSelected(d)} style={{ cursor: "pointer" }}>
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
                  <td className={`right ${d.risk_assessment.approved ? "gain" : "loss"}`}>
                    {d.risk_assessment.approved ? "OK" : "Block"}
                  </td>
                  <td className={`right ${d.shariah_assessment.allowed ? "gain" : "loss"}`}>
                    {d.shariah_assessment.allowed ? "OK" : "Block"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </HTMLTable>
      </Loadable>
      <DecisionDrawer decision={selected} onClose={() => setSelected(null)} />
    </section>
  );
}

const RISK_TABS = ["portfolio", "mandates", "governance"] as const;

export function Risk() {
  const dark = useDark();
  const [tab, setTab] = usePref<(typeof RISK_TABS)[number]>("risk-tab", "portfolio");
  const summary = api.useQuery("get", "/risk/summary", undefined, { refetchInterval: 60_000 });
  const [severity, setSeverity] = useState("all");
  const data = summary.data;
  const events = (data?.events ?? []).filter(
    (event) => severity === "all" || event.severity === severity,
  );
  const colors = themePalette(dark);
  const accent = colors.accent;
  const sectorCap = data?.limits.find((limit) => limit.name === "Sector")?.threshold;
  const positionCap = data?.limits.find((limit) => limit.name === "Position size")?.threshold;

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
          <section className="panel">
            <h2 className="panel-title">
              Value at risk, last {data.days} days of today's holdings
            </h2>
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
          </section>
          <div className="grid-2">
            <section className="panel">
              <h2 className="panel-title">By sector, cap {percent(sectorCap, 0)} for stocks</h2>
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
            </section>
            <section className="panel">
              <PanelTitle>By strategy</PanelTitle>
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
            </section>
            <section className="panel">
              <h2 className="panel-title">Top positions, limit {percent(positionCap, 0)}</h2>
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
            </section>
            <section className="panel">
              <h2 className="panel-title">Correlation of daily returns, last {data.days} days</h2>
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
            </section>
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
        <section className="panel">
          <PanelTitle>Limits</PanelTitle>
          <HTMLTable compact striped className="table-full">
            <thead>
              <tr>
                <Th>Limit</Th>
                <Th>Now</Th>
                <Th>Threshold</Th>
                <Th className="col-meter">Use</Th>
                <Th>Last triggered</Th>
              </tr>
            </thead>
            <tbody>
              {data.limits.map((limit) => {
                const nearCap = limit.used != null && limit.used >= 0.9;
                const atCap = limit.used != null && limit.used >= 1;
                return (
                  <tr key={limit.name}>
                    <td>
                      <span className="inline-actions">
                        <span>{limit.name}</span>
                        {nearCap ? (
                          <Tag minimal intent={atCap ? "danger" : "warning"} icon="warning-sign">
                            {atCap ? "At cap" : "Near cap"}
                          </Tag>
                        ) : null}
                      </span>
                    </td>
                    <td className={`num${atCap ? " loss" : nearCap ? " warn-text" : ""}`}>
                      {limitValue(limit)}
                    </td>
                    <td className="num">{limitThreshold(limit)}</td>
                    <td>
                      {limit.used == null ? (
                        <span className="muted">
                          {limit.scope === "order"
                            ? "checked on each buy"
                            : "not enough holdings to measure"}
                        </span>
                      ) : (
                        <meter
                          className="meter"
                          aria-label={limit.name}
                          min={0}
                          max={1}
                          low={0.5}
                          high={0.9}
                          optimum={0}
                          value={Math.min(limit.used, 1)}
                        />
                      )}
                    </td>
                    <td className="num">
                      {limit.last_triggered ? time(limit.last_triggered) : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </HTMLTable>
        </section>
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
              <span
                className={
                  event.severity === "critical"
                    ? "loss"
                    : event.severity === "warning"
                      ? "warn-text"
                      : undefined
                }
              >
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
      <h1 className="panel-title m-0">
        <Explained text={page("Risk")}>Risk</Explained>
      </h1>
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
