import { Button, Callout, HTMLTable, InputGroup, Tag } from "@blueprintjs/core";
import type { ColDef } from "ag-grid-community";
import { useState } from "react";
import { api } from "../api/client";
import {
  useEvidenceQuery,
  useFreshnessQuery,
  useMarketFeedQuery,
  useModelsHealthQuery,
  useSystemConnectionQuery,
  useSystemStatusQuery,
} from "../api/queries";
import type { components } from "../api/schema";
import { PanelTitle, Th } from "../components/Explained";
import { Figure } from "../components/Figure";
import { Grid } from "../components/Grid";
import { Loadable } from "../components/Loadable";
import { PageHeader } from "../components/PageHeader";
import { SectionCard } from "../components/SectionCard";
import { StatusBadge } from "../components/StatusBadge";
import { day, percent, time } from "../format";
import { normalizeSymbol } from "../forms/validation";
import { useDark } from "../shell/theme";
import { breadcrumbsForPath } from "../shell/workspaces";
import { useStream } from "../stream/store";

type StrategyHealth = components["schemas"]["StrategyHealth"];

const bytes = (value: number | null | undefined) =>
  value == null
    ? "—"
    : value > 1e9
      ? `${(value / 1e9).toFixed(1)} GB`
      : value > 1e6
        ? `${(value / 1e6).toFixed(1)} MB`
        : `${(value / 1e3).toFixed(0)} kB`;

const ms = (value: number | null | undefined) => (value == null ? "—" : `${value.toFixed(0)} ms`);

const MODEL_HEALTH_COLUMNS: ColDef<StrategyHealth>[] = [
  { field: "subject", headerName: "Strategy / Model", flex: 1.2, filter: true },
  {
    field: "failure_type",
    headerName: "Health status",
    width: 145,
    filter: true,
    cellRenderer: (p: { data?: StrategyHealth }) => {
      if (!p.data) return null;
      if (p.data.failure_type === "technical") {
        return <StatusBadge kind="risk" value="critical" label="Technical block" compact />;
      }
      if (p.data.failure_type === "statistical") {
        return <StatusBadge kind="risk" value="warn" label="Statistical degrade" compact />;
      }
      return <StatusBadge kind="risk" value="normal" label="Healthy" compact />;
    },
  },
  {
    field: "factor",
    headerName: "Weight factor",
    width: 120,
    type: "rightAligned",
    valueFormatter: (p) => percent(p.value, 0),
    cellClass: "num",
  },
  { field: "reason", headerName: "Reason", flex: 2, cellClass: "muted" },
  {
    field: "since",
    headerName: "Since",
    width: 140,
    valueFormatter: (p) => time(p.value),
    cellClass: "num muted",
  },
  {
    field: "updated",
    headerName: "Updated",
    width: 140,
    valueFormatter: (p) => time(p.value),
    cellClass: "num muted",
  },
];

function Components() {
  const health = api.useQuery("get", "/system/health", undefined, {
    staleTime: 20_000,
    refetchInterval: 30_000,
  });
  const freshness = useFreshnessQuery();
  const connection = useSystemConnectionQuery();
  const marketFeed = useMarketFeedQuery();
  const data = health.data;
  if (health.isLoading || health.isError)
    return (
      <section className="panel">
        <Loadable query={health} rows={6}>
          {null}
        </Loadable>
      </section>
    );
  return (
    <>
      <section className="panel strip">
        <Figure
          lead
          label="API p50"
          value={ms(data?.api.p50)}
          note={`${data?.api.requests ?? 0} requests, 15 min`}
        />
        <Figure label="p95" value={ms(data?.api.p95)} />
        <Figure label="p99" value={ms(data?.api.p99)} />
        <Figure label="Server errors" value={data?.api.errors ?? 0} />
        <Figure
          label="Alpaca API"
          value={ms(data?.broker.last_ms)}
          note={data?.broker.last_ok ? `ok ${time(data.broker.last_ok)}` : "no answer yet"}
        />
        <Figure label="Alpaca error rate" value={percent(data?.broker.error_rate, 0)} />
      </section>
      {data?.broker.last_error ? (
        <Callout intent="danger" compact>
          Last Alpaca error: {data.broker.last_error}
        </Callout>
      ) : null}
      <div className="settings-grid">
        <section className="panel">
          <PanelTitle>Order path</PanelTitle>
          <HTMLTable compact className="num table-full">
            <thead>
              <tr>
                <Th>Stage</Th>
                <Th className="right">Median</Th>
                <Th className="right">Worst</Th>
                <Th className="right">Samples</Th>
              </tr>
            </thead>
            <tbody>
              {(data?.path ?? []).map((item) => (
                <tr key={item.name}>
                  <td>{item.name}</td>
                  <td className="right">
                    {item.median == null
                      ? "—"
                      : `${item.median.toFixed(item.unit === "s" ? 1 : 0)} ${item.unit}`}
                  </td>
                  <td className="right">
                    {item.worst == null
                      ? "—"
                      : `${item.worst.toFixed(item.unit === "s" ? 1 : 0)} ${item.unit}`}
                  </td>
                  <td className="right">{item.samples}</td>
                </tr>
              ))}
            </tbody>
          </HTMLTable>
          <p className="muted">
            Order attempts:{" "}
            {Object.entries(data?.outcomes ?? {})
              .map(([outcome, count]) => `${count} ${outcome}`)
              .join(", ") || "none"}
            . Slowest routes:{" "}
            {(data?.api.slowest ?? [])
              .map(([route, value]) => `${route} ${ms(Number(value))}`)
              .join(", ") || "—"}
          </p>
        </section>
        <section className="panel">
          <PanelTitle>Streams &amp; trading node</PanelTitle>
          <Loadable
            query={connection}
            isEmpty={(connection.data?.streams ?? []).length === 0}
            empty="No streams reported"
          >
            <HTMLTable compact className="num table-full">
              <tbody>
                {(connection.data?.streams ?? []).map((item) => (
                  <tr key={item.name}>
                    <td>Alpaca {item.name}</td>
                    <td>
                      <StatusBadge
                        kind="connectivity"
                        value={connection.data?.connected[item.name] ? "connected" : "offline"}
                        compact
                      />
                    </td>
                    <td className="right">{item.reconnects} reconnects</td>
                    <td className="right">{item.errors} errors</td>
                  </tr>
                ))}
                <tr>
                  <td>Trading-node heartbeat</td>
                  <td>
                    <StatusBadge
                      kind="connectivity"
                      value="unavailable"
                      label="Heartbeat unavailable"
                      compact
                    />
                  </td>
                  <td colSpan={2} className="muted">
                    No GET /system/node REST endpoint exposed by backend
                  </td>
                </tr>
              </tbody>
            </HTMLTable>
          </Loadable>
        </section>
        <section className="panel stack-sm">
          <div className="panel-head">
            <PanelTitle>Data feeds &amp; market source</PanelTitle>
            {marketFeed.data ? (
              <Tag minimal round className="num">
                Feed: {marketFeed.data.feed.toUpperCase()}
              </Tag>
            ) : null}
          </div>
          <Loadable query={marketFeed} rows={1}>
            {marketFeed.data ? (
              <div className="m3-sub-card stack-xs">
                <div className="panel-head">
                  <strong style={{ fontSize: 12.5 }}>Market feed diagnostics</strong>
                  <StatusBadge
                    kind="connectivity"
                    value="connected"
                    label={marketFeed.data.feed.toUpperCase()}
                    compact
                  />
                </div>
                <span className="muted caption">
                  {marketFeed.data.feed === "sip"
                    ? "Consolidated US SIP tape backing live quotes, charts, and market-buy price guards."
                    : "IEX exchange feed backing live quotes, charts, and market-buy price guards."}
                </span>
              </div>
            ) : null}
          </Loadable>
          <Loadable
            query={freshness}
            isEmpty={(freshness.data?.feeds ?? []).length === 0}
            empty="No data feeds reported"
          >
            <HTMLTable compact className="table-full">
              <tbody>
                {(freshness.data?.feeds ?? []).map((feed) => (
                  <tr key={feed.name}>
                    <td>{feed.name}</td>
                    <td>
                      <StatusBadge
                        kind="connectivity"
                        value={
                          feed.level === "ok"
                            ? "fresh"
                            : feed.level === "warn"
                              ? "stale"
                              : feed.level === "error"
                                ? "offline"
                                : "unavailable"
                        }
                        compact
                      />
                    </td>
                    <td className="num">{feed.detail}</td>
                  </tr>
                ))}
              </tbody>
            </HTMLTable>
          </Loadable>
        </section>
        <section className="panel">
          <PanelTitle>Models and storage</PanelTitle>
          <HTMLTable compact className="num table-full">
            <tbody>
              <tr>
                <td>Sidecar</td>
                <td colSpan={2}>
                  {data?.sidecar ? "installed" : "not installed"}
                  {data?.busy ? ` · busy: ${data.busy}` : " · idle"}
                </td>
              </tr>
              {(data?.models ?? []).map((model) => (
                <tr key={model.algorithm}>
                  <td>{model.algorithm.toUpperCase()}</td>
                  <td>trained {model.trained ? day(model.trained) : "—"}</td>
                  <td>retrains {model.next_retrain ? day(model.next_retrain) : "—"}</td>
                </tr>
              ))}
              {(data?.storage ?? []).map((item) => (
                <tr key={item.name}>
                  <td>{item.name}</td>
                  <td colSpan={2}>{bytes(item.bytes)}</td>
                </tr>
              ))}
            </tbody>
          </HTMLTable>
        </section>
      </div>
    </>
  );
}

function OperationalReadiness() {
  const status = useSystemStatusQuery();
  const freshness = useFreshnessQuery();
  const connection = useSystemConnectionQuery();
  const drift = api.useQuery("get", "/drift/status", undefined, { refetchInterval: 60_000 });
  const evidence = useEvidenceQuery(10);
  const modelsHealth = useModelsHealthQuery();
  const dq = api.useQuery("get", "/data-quality", { params: { query: { limit: 50 } } });
  const [probeSym, setProbeSym] = useState("SPUS");
  const cleanProbe = normalizeSymbol(probeSym) || "SPUS";
  const reliability = api.useQuery(
    "get",
    "/data-quality/reliability/{symbol}",
    { params: { path: { symbol: cleanProbe } } },
    { enabled: Boolean(cleanProbe), retry: false, staleTime: 60_000 },
  );

  const staleFeeds = (freshness.data?.feeds ?? []).filter((f) => f.level !== "ok").length;
  const brokerDown = Object.values(connection.data?.connected ?? {}).some((v) => !v);
  const driftCut = (drift.data?.streams ?? []).filter((s) => Boolean(s.until)).length;
  const modelTechnical = (modelsHealth.data ?? []).filter(
    (m) => m.failure_type === "technical",
  ).length;
  const modelStatistical = (modelsHealth.data ?? []).filter(
    (m) => m.failure_type === "statistical",
  ).length;
  const breakersOpen = evidence.data?.active_breakers.length ?? 0;
  const halted = Boolean(evidence.data?.halted);
  const backendErrors = (status.data?.checks ?? []).filter((c) => c.level === "error").length;
  const dqIntact = dq.data?.verified ?? true;

  const safe =
    !halted &&
    breakersOpen === 0 &&
    !brokerDown &&
    backendErrors === 0 &&
    dqIntact &&
    modelTechnical === 0;
  const domains: {
    label: string;
    badgeKind: "risk" | "connectivity";
    badgeValue: string;
    badgeLabel: string;
    detail: string;
  }[] = [
    {
      label: "Data provider",
      badgeKind: "connectivity",
      badgeValue: !dqIntact ? "offline" : staleFeeds > 0 ? "stale" : "connected",
      badgeLabel: !dqIntact ? "Down" : staleFeeds > 0 ? "Degraded" : "OK",
      detail:
        staleFeeds > 0 ? `${staleFeeds} stale feeds` : dqIntact ? "Hash chain OK" : "Chain broken",
    },
    {
      label: "Models & drift",
      badgeKind: "risk",
      badgeValue:
        modelTechnical > 0 ? "critical" : driftCut > 0 || modelStatistical > 0 ? "warn" : "normal",
      badgeLabel:
        modelTechnical > 0 ? "Blocked" : driftCut > 0 || modelStatistical > 0 ? "Degraded" : "OK",
      detail: `${driftCut} drift cut · ${modelTechnical} tech · ${modelStatistical} stat`,
    },
    {
      label: "Broker",
      badgeKind: "connectivity",
      badgeValue: brokerDown ? "offline" : "connected",
      badgeLabel: brokerDown ? "Down" : "Connected",
      detail: brokerDown ? "Stream disconnected" : "Connected",
    },
    {
      label: "Backend & breakers",
      badgeKind: "risk",
      badgeValue: halted || breakersOpen > 0 || backendErrors > 0 ? "critical" : "normal",
      badgeLabel: halted || breakersOpen > 0 || backendErrors > 0 ? "Attention" : "OK",
      detail: halted ? "Halted" : `${breakersOpen} breakers · ${backendErrors} errors`,
    },
    {
      label: "Trading-node heartbeat",
      badgeKind: "connectivity",
      badgeValue: "unavailable",
      badgeLabel: "Unavailable",
      detail: "GET /system/node endpoint not exposed",
    },
  ];

  return (
    <div className="stack">
      <SectionCard
        id="system-readiness"
        title="Operational readiness"
        subtitle="Is the autonomous system safe to run right now?"
        tone={safe ? "default" : "warn"}
        badge={
          <StatusBadge
            kind="risk"
            value={safe ? "normal" : "critical"}
            label={safe ? "Safe & operational" : "Attention required"}
            compact
          />
        }
      >
        <div className="m3-stat-grid">
          {domains.map((d) => (
            <div key={d.label} className="m3-sub-card stack-xs">
              <div className="panel-head">
                <strong style={{ fontSize: 12.5 }}>{d.label}</strong>
                <StatusBadge kind={d.badgeKind} value={d.badgeValue} label={d.badgeLabel} compact />
              </div>
              <span className="muted" style={{ fontSize: 12 }}>
                {d.detail}
              </span>
            </div>
          ))}
        </div>
      </SectionCard>

      <div className="grid-2">
        <SectionCard
          id="system-reliability-probe"
          title="Data reliability probe"
          actions={
            <div className="inline-actions">
              <InputGroup
                small
                value={probeSym}
                onValueChange={setProbeSym}
                placeholder="SPUS"
                aria-label="Probe symbol"
                style={{ width: 110 }}
              />
              <Button small icon="refresh" onClick={() => void reliability.refetch()}>
                Check
              </Button>
            </div>
          }
        >
          <Loadable query={reliability} rows={2}>
            {reliability.data ? (
              <div className="m3-stat-grid">
                <Figure
                  label="Score"
                  value={`${reliability.data.score.toFixed(0)}/100`}
                  tone={reliability.data.tradable ? "gain" : "loss"}
                  note={reliability.data.tradable ? "tradable" : "blocked"}
                />
                <Figure label="Missing" value={reliability.data.missing_sessions} />
                <Figure label="Stale" value={reliability.data.stale_sessions} />
                <Figure label="Duplicates" value={reliability.data.duplicate_timestamps} />
                <Figure label="Anomalies" value={reliability.data.anomalies} />
              </div>
            ) : null}
          </Loadable>
        </SectionCard>

        <SectionCard
          id="system-data-quality"
          title="Data quality findings"
          badge={
            dq.data ? (
              <StatusBadge
                kind="risk"
                value={dq.data.verified ? "normal" : "critical"}
                label={dq.data.verified ? "Chain verified" : "Chain broken"}
                compact
              />
            ) : null
          }
        >
          <Loadable
            query={dq}
            rows={2}
            isEmpty={(dq.data?.findings ?? []).length === 0}
            empty="No data quality anomalies logged."
          >
            <Callout compact intent={dq.data?.verified ? "none" : "danger"}>
              {(dq.data?.findings ?? []).length} finding(s) recorded in tamper-evident chain.
            </Callout>
          </Loadable>
        </SectionCard>
      </div>
    </div>
  );
}

export function System() {
  const dark = useDark();
  const stream = useStream();
  const status = useSystemStatusQuery();
  const modelsHealth = useModelsHealthQuery();
  const jobs = api.useQuery("get", "/system/jobs", undefined, {
    staleTime: 20_000,
    refetchInterval: 30_000,
  });

  const healthRows = modelsHealth.data ?? [];
  const techFailures = healthRows.filter((m) => m.failure_type === "technical").length;
  const statFailures = healthRows.filter((m) => m.failure_type === "statistical").length;

  return (
    <div className="stack">
      <PageHeader
        title="System"
        glossaryKey="System"
        subtitle="Operational readiness, market feed diagnostics, strategy & model health, API latency, and scheduled jobs."
        breadcrumbs={breadcrumbsForPath("/system")}
        badges={
          <>
            <StatusBadge
              kind="connectivity"
              value={stream.connected ? "connected" : "offline"}
              label={stream.connected ? "Stream connected" : "Stream offline"}
              compact
            />
            <StatusBadge
              kind="connectivity"
              value="unavailable"
              label="Node heartbeat unavailable"
              compact
            />
          </>
        }
      />
      <OperationalReadiness />
      <SectionCard
        id="system-models-health"
        title="Strategy & model health readiness"
        subtitle="Nightly failure taxonomy from GET /models/health: technical failures are blocked, statistical degradations trade at their factor."
        badge={
          <div className="m3-badge-row">
            <StatusBadge kind="dataNature" value="historical" compact />
            {modelsHealth.data ? (
              <StatusBadge
                kind="risk"
                value={techFailures > 0 ? "critical" : statFailures > 0 ? "warn" : "normal"}
                label={
                  techFailures > 0
                    ? `${techFailures} blocked`
                    : statFailures > 0
                      ? `${statFailures} degraded`
                      : `${healthRows.length} healthy`
                }
                compact
              />
            ) : null}
          </div>
        }
      >
        <Loadable
          query={modelsHealth}
          rows={4}
          isEmpty={healthRows.length === 0}
          empty="No nightly strategy/model health failures or checks recorded yet."
          emptyIcon="pulse"
        >
          <Grid
            rows={healthRows}
            columns={MODEL_HEALTH_COLUMNS}
            rowId={(row) => row.subject}
            height="auto"
            dark={dark}
            ariaLabel="Strategy and model health readiness"
          />
        </Loadable>
      </SectionCard>
      <Components />
      <div className="settings-grid">
        <SectionCard id="system-checks" title="Checks">
          <Loadable
            query={status}
            isEmpty={(status.data?.checks ?? []).length === 0}
            empty="No checks reported"
          >
            <HTMLTable compact className="table-full">
              <tbody>
                {(status.data?.checks ?? []).map((check) => (
                  <tr key={check.name}>
                    <td>{check.name}</td>
                    <td>
                      <StatusBadge
                        kind="risk"
                        value={
                          check.level === "error"
                            ? "critical"
                            : check.level === "warn"
                              ? "warn"
                              : "normal"
                        }
                        label={
                          check.level === "error"
                            ? "Error"
                            : check.level === "warn"
                              ? "Warning"
                              : "OK"
                        }
                        compact
                      />
                    </td>
                    <td>{check.detail}</td>
                  </tr>
                ))}
              </tbody>
            </HTMLTable>
          </Loadable>
        </SectionCard>
        <SectionCard id="system-jobs" title="Scheduled jobs">
          <Loadable query={jobs} isEmpty={(jobs.data ?? []).length === 0} empty="No scheduled jobs">
            <HTMLTable compact className="table-full">
              <thead>
                <tr>
                  <Th>Part</Th>
                  <Th>Job</Th>
                  <Th>Next run</Th>
                </tr>
              </thead>
              <tbody>
                {(jobs.data ?? []).map((job) => (
                  <tr key={`${job.owner}-${job.id}`}>
                    <td>{job.owner}</td>
                    <td className="num">{job.id}</td>
                    <td className="num">{job.next_run ? time(job.next_run) : "paused"}</td>
                  </tr>
                ))}
              </tbody>
            </HTMLTable>
          </Loadable>
        </SectionCard>
      </div>
    </div>
  );
}
