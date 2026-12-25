import { Button, Callout, Dialog, DialogBody, DialogFooter, Icon } from "@blueprintjs/core";
import { useQueryClient } from "@tanstack/react-query";
import type { ColDef } from "ag-grid-community";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { api, detail } from "../api/client";
import { invalidateAutomation, invalidateTrading } from "../api/invalidation";
import { useAutomationQuery, useGraveyardQuery, useSystematicOverviewQuery } from "../api/queries";
import type { components } from "../api/schema";
import { AutopilotStrip } from "../components/AutopilotStrip";
import { Chart } from "../components/Chart";
import { ChartCard } from "../components/ChartCard";
import { numClass, percentCell, timeCell, toneClass } from "../components/cells";
import { Figure } from "../components/Figure";
import { Grid } from "../components/Grid";
import { Loadable } from "../components/Loadable";
import { PageHeader } from "../components/PageHeader";
import { SectionCard } from "../components/SectionCard";
import { StatusBadge } from "../components/StatusBadge";
import { day, money, percent, signedPercent } from "../format";
import { usePhone } from "../shell/mobile";
import { themePalette } from "../shell/palette";
import { useDark } from "../shell/theme";
import { breadcrumbsForPath } from "../shell/workspaces";
import { notifySuccess } from "../toaster";
import { Promotion, Tracking } from "./Promotion";
import { Archived, DefinitionActions, LibraryBar, VersionHistory } from "./StrategyLibrary";

type Item = components["schemas"]["StrategyOverview"];
type Config = components["schemas"]["AutomationConfig"];

export function standing(item: Item, config: Config | undefined): string {
  if (config?.paused?.includes(item.spec.name)) return "Paused";
  if (item.active)
    return config?.mode === "paper" ? "Paper" : config?.mode === "dry-run" ? "Dry run" : "Selected";
  if (!item.research) return "No data";
  if (item.streak > 0) return `Passing ${item.streak} of 10 days`;
  return "Failed checks";
}

interface Row {
  name: string;
  title: string;
  type: string;
  status: string;
  sharpe: number | null;
  cagr: number | null;
  drawdown: number | null;
  checks: string;
}

const COLUMNS: ColDef<Row>[] = [
  { field: "title", headerName: "Strategy", minWidth: 220 },
  { field: "type", headerName: "Type" },
  {
    field: "status",
    headerName: "Status",
    minWidth: 160,
    cellRenderer: (p: { value?: string }) => {
      const val = String(p.value ?? "");
      if (!val) return "—";
      const lower = val.toLowerCase();
      if (lower === "paper") return <StatusBadge kind="mode" value="paper" compact />;
      if (lower === "dry run") return <StatusBadge kind="mode" value="dry_run" compact />;
      if (lower === "paused")
        return <StatusBadge kind="risk" value="elevated" label="Paused" compact />;
      if (lower.startsWith("passing"))
        return <StatusBadge kind="risk" value="normal" label={val} compact />;
      if (lower === "failed checks")
        return <StatusBadge kind="risk" value="critical" label={val} compact />;
      return <StatusBadge kind="mode" value="manual" label={val} compact />;
    },
  },
  {
    field: "sharpe",
    headerName: "Sharpe",
    valueFormatter: (p) => (p.value == null ? "—" : p.value.toFixed(2)),
    cellClass: numClass,
    type: "rightAligned",
  },
  {
    field: "cagr",
    headerName: "CAGR",
    valueFormatter: percentCell,
    cellClass: toneClass,
    type: "rightAligned",
  },
  {
    field: "drawdown",
    headerName: "Max drawdown",
    valueFormatter: percentCell,
    cellClass: numClass,
    type: "rightAligned",
  },
  { field: "checks", headerName: "Checks" },
];

export function Strategies() {
  const overview = useSystematicOverviewQuery();
  const navigate = useNavigate();
  const dark = useDark();
  const phone = usePhone();
  const config = overview.data?.status.config;
  const rows: Row[] = (overview.data?.strategies ?? []).map((item) => ({
    name: item.spec.name,
    title: item.spec.title,
    type: "Rule",
    status: standing(item, config),
    sharpe: item.research?.metrics.sharpe ?? null,
    cagr: item.research?.metrics.cagr ?? null,
    drawdown: item.research?.metrics.max_drawdown ?? null,
    checks: item.research
      ? `${item.research.checks.filter((c) => c.passed).length} of ${item.research.checks.length}`
      : "",
  }));
  if (overview.data) {
    rows.push({
      name: "ai-ensemble",
      title: "Agent ensemble (PPO, SAC, A2C)",
      type: "Reinforcement learning",
      status: overview.data.ensemble_active
        ? "Paper"
        : overview.data.ensemble_streak > 0
          ? `Passing ${overview.data.ensemble_streak} of 10 days`
          : "Failed checks",
      sharpe: null,
      cagr: null,
      drawdown: null,
      checks: "See Signals",
    });
  }

  const mode = config?.mode ?? "off";

  return (
    <div className="stack">
      <PageHeader
        title="Strategies"
        glossaryKey="Strategies"
        subtitle="Saved versions progress from research to shadow, canary, and live approval in Automation."
        breadcrumbs={breadcrumbsForPath("/strategies")}
        badges={
          <>
            <StatusBadge kind="mode" value={mode} compact />
            <StatusBadge kind="dataNature" value="historical" label="Backtest metrics" compact />
          </>
        }
        actions={
          <>
            <LibraryBar />
            <RunNow />
          </>
        }
      />
      {phone ? (
        <Callout intent="primary" icon="mobile-phone" compact>
          Mobile view is monitoring-first. Strategy creation, editing, and manual autopilot runs
          require a desktop viewport.
        </Callout>
      ) : null}
      <AutopilotStrip />
      <SectionCard
        title="Strategy catalog"
        badge={<StatusBadge kind="dataNature" value="historical" compact />}
      >
        <Loadable
          query={overview}
          rows={5}
          isEmpty={rows.length === 0}
          empty="No strategies defined yet"
          emptyIcon="layout-auto"
          emptyAction={<LibraryBar />}
        >
          <Grid
            rows={rows}
            columns={COLUMNS}
            rowId={(row) => row.name}
            onRow={(row) =>
              navigate(row.name === "ai-ensemble" ? "/signals" : `/strategies/${row.name}`)
            }
            empty="No strategies"
            dark={dark}
            ariaLabel="Strategy catalog"
          />
        </Loadable>
      </SectionCard>
      <Archived />
      <Promotion />
    </div>
  );
}

function Pause({ name, config }: { name: string; config: Config }) {
  const [open, setOpen] = useState(false);
  const client = useQueryClient();
  const phone = usePhone();
  const paused = (config.paused ?? []).includes(name as never);
  const save = api.useMutation("put", "/systematic/automation", {
    onSuccess: () => {
      void invalidateAutomation(client);
      setOpen(false);
      notifySuccess(paused ? `Resumed ${name}` : `Paused ${name}`);
    },
  });
  const next = paused
    ? (config.paused ?? []).filter((item) => item !== name)
    : [...(config.paused ?? []), name];
  if (phone) return null;
  return (
    <>
      <Button icon={paused ? "play" : "pause"} onClick={() => setOpen(true)}>
        {paused ? "Resume" : "Pause"}
      </Button>
      <Dialog
        isOpen={open}
        onClose={() => setOpen(false)}
        title={paused ? "Resume strategy" : "Pause strategy"}
      >
        <DialogBody>
          <p>
            {paused
              ? "The strategy is chosen again when it passes its checks; the next run trades it."
              : "The next run sells what this strategy holds and leaves it out until resumed."}
          </p>
          {save.error ? <Callout intent="danger">{detail(save.error)}</Callout> : null}
        </DialogBody>
        <DialogFooter
          actions={
            <>
              <Button onClick={() => setOpen(false)}>Cancel</Button>
              <Button
                intent="primary"
                loading={save.isPending}
                onClick={() => save.mutate({ body: { ...config, paused: next as never } })}
              >
                {paused ? "Resume" : "Pause"}
              </Button>
            </>
          }
        />
      </Dialog>
    </>
  );
}

const PARAMETERS: [string, string][] = [
  ["signal", "Signal"],
  ["window", "Window, days"],
  ["lookbacks", "Lookbacks, days"],
  ["top_n", "Holdings"],
  ["target_vol", "Target volatility"],
  ["vol_window", "Volatility window, days"],
  ["trade_rate", "Traded each day"],
  ["band", "No-trade band"],
  ["fee_bps", "Cost per trade, bps"],
  ["fills", "Fills"],
  ["proxy", "Long-history proxy"],
];

const WORDS: Record<string, string> = {
  sma: "Price above its average",
  momentum: "Dual momentum",
  donchian: "Donchian breakout",
  multitrend: "Multi-speed trend",
  next_open: "Next open",
  close: "Close",
  true: "Yes",
  false: "No",
};

export function shown(value: unknown): string {
  if (Array.isArray(value)) return value.join(", ");
  return WORDS[String(value)] ?? String(value);
}

function StrategyIntelligenceSummary({ name }: { name: string }) {
  const dark = useDark();
  const phone = usePhone();
  const capacity = api.useQuery(
    "get",
    "/intelligence/capacity/{strategy_name}",
    { params: { path: { strategy_name: name }, query: { adv_notional: 10_000_000 } } },
    { enabled: Boolean(name), staleTime: 60_000, retry: false },
  );
  const graveyard = useGraveyardQuery(name, 5, Boolean(name));
  const replay = api.useMutation("post", "/intelligence/replay");
  const priorFailures = graveyard.data ?? [];

  return (
    <SectionCard
      title="Capacity, Graveyard & replay"
      subtitle="Computed on demand — not persisted"
      badge={<StatusBadge kind="dataNature" value="simulated" compact />}
      actions={
        <>
          {!phone ? (
            <Button
              small
              outlined
              icon="play"
              loading={replay.isPending}
              onClick={() =>
                replay.mutate({ body: { strategy_name: name, initial_equity: 100_000 } })
              }
            >
              Deterministic replay
            </Button>
          ) : null}
          <Link to="/research" className="chart-link">
            Open Research
          </Link>
        </>
      }
    >
      {priorFailures.length > 0 ? (
        <Callout intent="warning" compact icon="archive">
          {priorFailures.length} archived failure{priorFailures.length === 1 ? "" : "s"} in the
          Strategy Graveyard: {priorFailures[0]?.failure_reasons.join("; ")}
        </Callout>
      ) : null}

      {capacity.data ? (
        <div className="m3-stat-grid">
          <Figure label="Max practical AUM" value={money(capacity.data.max_practical_aum_usd)} />
          <Figure
            label="Breakeven AUM"
            value={
              capacity.data.breakeven_aum_usd == null ? "—" : money(capacity.data.breakeven_aum_usd)
            }
          />
          <Figure label="Annual turnover" value={`${capacity.data.annual_turnover.toFixed(1)}x`} />
          <Figure label="Gross Sharpe" value={capacity.data.gross_sharpe.toFixed(2)} />
        </div>
      ) : capacity.isError ? (
        <p className="muted m-0">
          Capacity estimate unavailable for {name} (requires cached daily return history).
        </p>
      ) : null}

      {replay.isError ? (
        <Callout intent="danger" compact>
          {detail(replay.error)}
        </Callout>
      ) : null}

      {replay.data ? (
        <div className="m3-sub-card stack-xs">
          <div className="m3-stat-grid">
            <Figure label="Sessions" value={replay.data.sessions} />
            <Figure
              label="Initial → Final"
              value={`${money(replay.data.initial_equity)} → ${money(replay.data.final_equity)}`}
            />
            <Figure label="Total orders" value={replay.data.total_orders} />
            <Figure
              label="Manifest SHA-256"
              value={
                <span className="inline-actions">
                  <span>{replay.data.manifest_sha256.slice(0, 14)}</span>
                  <Button
                    small
                    minimal
                    icon="clipboard"
                    aria-label="Copy manifest SHA-256"
                    onClick={() => {
                      if (!replay.data) return;
                      void navigator.clipboard?.writeText(replay.data.manifest_sha256);
                      void notifySuccess("Copied manifest SHA-256");
                    }}
                  />
                </span>
              }
            />
          </div>
          {replay.data.sample_orders.length > 0 ? (
            <Grid
              rows={replay.data.sample_orders.slice(0, 10)}
              columns={[
                { field: "date", headerName: "Date", cellClass: numClass },
                { field: "symbol", headerName: "Symbol" },
                {
                  field: "side",
                  headerName: "Side",
                  cellClass: (p) => (p.value === "buy" ? "gain" : "loss"),
                },
                { field: "qty", headerName: "Qty", cellClass: numClass, type: "rightAligned" },
                {
                  field: "price",
                  headerName: "Price",
                  valueFormatter: (p) => (typeof p.value === "number" ? money(p.value) : "—"),
                  cellClass: numClass,
                  type: "rightAligned",
                },
              ]}
              rowId={(row) =>
                `${String(row.date)}-${String(row.symbol)}-${String(row.side)}-${String(row.qty)}`
              }
              dark={dark}
              ariaLabel="Deterministic replay sample orders"
            />
          ) : null}
        </div>
      ) : null}
    </SectionCard>
  );
}

export function StrategyDetail() {
  const { name = "" } = useParams();
  const dark = useDark();
  const phone = usePhone();
  const overview = useSystematicOverviewQuery();
  const stats = api.useQuery("get", "/systematic/strategies/{name}/stats", {
    params: { path: { name: name as never } },
  });
  const check = api.useMutation("post", "/systematic/validate/{name}");
  const item = overview.data?.strategies.find((found) => found.spec.name === name);
  const config = overview.data?.status.config;

  const parameterRows = useMemo(() => {
    if (!item) return [];
    const rows = PARAMETERS.filter(([key]) => {
      const value = item.spec[key as keyof typeof item.spec];
      if (key === "top_n" && item.spec.signal !== "momentum") return false;
      if (key === "vol_window" && item.spec.target_vol == null) return false;
      if (key === "trade_rate" && item.spec.trade_rate === 1) return false;
      if (key === "band" && !item.spec.band) return false;
      return value != null && !(Array.isArray(value) && value.length === 0);
    }).map(([key, label]) => ({
      parameter: label,
      value: shown(item.spec[key as keyof typeof item.spec]),
    }));
    rows.push({ parameter: "Universe", value: item.spec.universe.join(", ") });
    return rows;
  }, [item]);

  const parameterCols = useMemo<ColDef<{ parameter: string; value: string }>[]>(
    () => [
      { field: "parameter", headerName: "Parameter", minWidth: 160 },
      { field: "value", headerName: "Setting", cellClass: numClass, flex: 1 },
    ],
    [],
  );

  type SignalRow = NonNullable<typeof stats.data>["signals"][number];
  const signalCols = useMemo<ColDef<SignalRow>[]>(
    () => [
      {
        field: "time",
        headerName: "Run",
        valueFormatter: timeCell,
        cellClass: numClass,
        minWidth: 150,
      },
      {
        headerName: "Weights",
        flex: 2,
        cellClass: numClass,
        valueGetter: (p) =>
          p.data
            ? Object.entries(p.data.weights)
                .map(([symbol, weight]) => `${symbol} ${percent(weight, 0)}`)
                .join(" · ")
            : "",
      },
      { field: "status", headerName: "Run status" },
    ],
    [],
  );

  if (!item)
    return (
      <Loadable query={overview} rows={6} isEmpty empty="No such strategy">
        {null}
      </Loadable>
    );

  const research = item.research;
  const record = stats.data?.stats;
  const growth = research?.growth ?? [];
  const colors = themePalette(dark);
  const standingLabel = standing(item, config);

  return (
    <div className="stack">
      <PageHeader
        title={item.spec.title}
        subtitle={`${item.spec.description}${item.spec.note ? ` ${item.spec.note}` : ""}`}
        breadcrumbs={breadcrumbsForPath(`/strategies/${encodeURIComponent(name)}`)}
        badges={
          <>
            <StatusBadge
              kind={standingLabel === "Paper" || standingLabel === "Dry run" ? "mode" : "risk"}
              value={
                standingLabel === "Paper"
                  ? "paper"
                  : standingLabel === "Dry run"
                    ? "dry_run"
                    : standingLabel === "Paused"
                      ? "elevated"
                      : standingLabel === "Failed checks"
                        ? "critical"
                        : "normal"
              }
              label={standingLabel}
              compact
            />
            <StatusBadge kind="dataNature" value="historical" compact />
          </>
        }
        actions={
          <>
            <DefinitionActions name={name} />
            {config ? <Pause name={name} config={config} /> : null}
          </>
        }
      />

      <section className="panel strip" aria-label="Key performance metrics">
        <Figure lead label="CAGR" value={percent(research?.metrics.cagr)} />
        <Figure label="Sharpe" value={research?.metrics.sharpe.toFixed(2) ?? "—"} />
        <Figure label="Sortino" value={record?.sortino?.toFixed(2) ?? "—"} />
        <Figure label="Calmar" value={record?.calmar?.toFixed(2) ?? "—"} />
        <Figure label="Max drawdown" value={percent(research?.metrics.max_drawdown)} />
        <Figure label="Win rate" value={percent(record?.win_rate)} />
        <Figure label="Profit factor" value={record?.profit_factor?.toFixed(2) ?? "—"} />
        <Figure
          label="Average holding"
          value={record?.average_days == null ? "—" : `${record.average_days.toFixed(0)} days`}
        />
        <Figure label="Capital now" value={money(stats.data?.capital)} />
      </section>

      <Tracking name={name} />

      <ChartCard
        title="Growth of $10,000 against buy and hold"
        subtitle={research ? `${day(research.start)} to ${day(research.end)}` : undefined}
        dataNature="historical"
        asOf={research ? day(research.end) : undefined}
      >
        <Chart
          label="Strategy against buy and hold"
          height={280}
          option={{
            tooltip: { trigger: "axis" },
            legend: { top: 0, right: 0 },
            xAxis: { type: "time" },
            yAxis: { type: "value", scale: true, name: "Equity ($)" },
            series: [
              {
                type: "line",
                name: "Strategy",
                symbol: "none",
                color: colors.accent,
                data: growth.map((p) => [p.time, p.strategy]),
              },
              {
                type: "line",
                name: "Buy and hold",
                symbol: "none",
                color: colors.muted,
                data: growth.map((p) => [p.time, p.benchmark]),
              },
            ],
          }}
        />
      </ChartCard>

      <div className="grid-2">
        <SectionCard title="Checks">
          {research?.checks.map((found) => (
            <div key={found.name} className="inline-actions">
              <Icon
                icon={found.passed ? "tick" : "cross"}
                size={14}
                className={found.passed ? "status-icon-gain" : "status-icon-loss"}
              />
              <span>{found.name}</span>
            </div>
          ))}
          {research?.evidence ? (
            <p className="muted m-0">
              On {research.evidence.name}: Sharpe {research.evidence.metrics.sharpe.toFixed(2)}{" "}
              against {research.evidence.benchmark.sharpe.toFixed(2)}, p{" "}
              {percent(research.evidence.sharpe_p)}.
            </p>
          ) : null}
        </SectionCard>
        <SectionCard title="Parameters of the current version">
          <Grid
            rows={parameterRows}
            columns={parameterCols}
            rowId={(row) => row.parameter}
            dark={dark}
            ariaLabel="Strategy parameters"
          />
        </SectionCard>
      </div>

      <VersionHistory name={name} />
      <StrategyIntelligenceSummary name={name} />

      <SectionCard
        title="Recent signals"
        badge={<StatusBadge kind="dataNature" value="historical" compact />}
      >
        <Loadable
          query={stats}
          rows={3}
          isEmpty={(stats.data?.signals ?? []).length === 0}
          empty="No signals recorded yet"
          emptyIcon="pulse"
        >
          <Grid
            rows={(stats.data?.signals ?? []).slice(0, 15)}
            columns={signalCols}
            rowId={(row) => row.time}
            dark={dark}
            ariaLabel="Recent strategy signals"
          />
        </Loadable>
      </SectionCard>

      {item.spec.signal === "sma" ? (
        <SectionCard
          title="Event-driven check"
          subtitle="Computed on demand — not persisted"
          badge={<StatusBadge kind="dataNature" value="simulated" compact />}
        >
          {!phone ? (
            <div>
              <Button
                icon="play"
                loading={check.isPending}
                onClick={() => check.mutate({ params: { path: { name: name as never } } })}
              >
                Run in Nautilus
              </Button>
            </div>
          ) : (
            <p className="muted caption m-0">Nautilus event-driven validation runs on desktop.</p>
          )}
          {check.data ? (
            <p className="num m-0">
              CAGR {percent(check.data.event.cagr)} event-driven against{" "}
              {percent(check.data.vector.cagr)} vectorised · gap{" "}
              {signedPercent(check.data.cagr_gap)} a year · {check.data.orders} orders ·{" "}
              {money(check.data.commissions)} fees
            </p>
          ) : null}
          {check.error ? <Callout intent="danger">{detail(check.error)}</Callout> : null}
        </SectionCard>
      ) : null}
    </div>
  );
}

function RunNow() {
  const client = useQueryClient();
  const phone = usePhone();
  const [asked, setAsked] = useState(false);
  const automation = useAutomationQuery();
  const run = api.useMutation("post", "/systematic/automation/run", {
    onSuccess: () => {
      void invalidateAutomation(client);
      void invalidateTrading(client);
      setAsked(false);
      notifySuccess("Autopilot run completed");
    },
  });
  const mode = automation.data?.config.mode ?? "off";
  if (phone) return null;
  return (
    <>
      <Button small icon="play" disabled={mode === "off"} onClick={() => setAsked(true)}>
        Run now
      </Button>
      <Dialog isOpen={asked} onClose={() => setAsked(false)} title="Run the autopilot now">
        <DialogBody>
          <p>
            Rebalances the chosen strategies now, in {mode} mode
            {mode === "paper" ? ", placing paper orders" : ", without placing orders"}.
          </p>
          {run.isError ? <Callout intent="danger">{detail(run.error)}</Callout> : null}
          {run.data ? (
            <Callout intent={run.data.status === "ok" ? "success" : "warning"}>
              {run.data.status}
              {run.data.detail ? `: ${run.data.detail}` : ""}
            </Callout>
          ) : null}
        </DialogBody>
        <DialogFooter
          actions={
            <>
              <Button onClick={() => setAsked(false)}>Cancel</Button>
              <Button intent="primary" loading={run.isPending} onClick={() => run.mutate({})}>
                Run
              </Button>
            </>
          }
        />
      </Dialog>
    </>
  );
}
