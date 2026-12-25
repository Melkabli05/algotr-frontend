import { Callout, ProgressBar } from "@blueprintjs/core";
import type { ColDef } from "ag-grid-community";
import { useMemo } from "react";
import { api } from "../api/client";
import { useSystematicOverviewQuery } from "../api/queries";
import { Chart } from "../components/Chart";
import { ChartCard } from "../components/ChartCard";
import { numClass } from "../components/cells";
import { Grid } from "../components/Grid";
import { Loadable } from "../components/Loadable";
import { SectionCard } from "../components/SectionCard";
import { StatusBadge } from "../components/StatusBadge";
import { signedPercent } from "../format";
import { themePalette } from "../shell/palette";
import { useDark } from "../shell/theme";

const DAYS = 10;

export function nextPromotion(days: number, from = new Date()): string {
  const found = new Date(from);
  let left = days;
  while (left > 0) {
    found.setDate(found.getDate() + 1);
    if (found.getDay() !== 0 && found.getDay() !== 6) left -= 1;
  }
  return found.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function stage(active: boolean, streak: number, mode: string): string {
  if (active)
    return mode === "paper" ? "Paper" : mode === "dry-run" ? "Dry run" : "Passing, autopilot off";
  if (streak > 0) return "Candidate";
  return "Research";
}

interface PromotionRow {
  name: string;
  active: boolean;
  streak: number;
  stageLabel: string;
  checks: { name: string; passed: boolean }[];
  daysInStage: number;
  nextStep: string;
}

interface ExecutionSummaryRow {
  asset: string;
  orders: number;
  cost_bps: number | null | undefined;
  assumed_bps: number;
  shortfall_bps: number | null | undefined;
}

export function Promotion() {
  const dark = useDark();
  const overview = useSystematicOverviewQuery();
  const execution = api.useQuery("get", "/systematic/execution", undefined, { staleTime: 300_000 });
  const mode = overview.data?.status.config.mode ?? "off";

  const rows: PromotionRow[] = useMemo(
    () => [
      ...(overview.data?.strategies ?? []).map((item) => {
        const passing = Math.max(item.streak, 0);
        const failing = Math.max(-item.streak, 0);
        return {
          name: item.spec.title,
          active: item.active,
          streak: item.streak,
          stageLabel: stage(item.active, item.streak, mode),
          checks: item.research?.checks ?? [],
          daysInStage: Math.abs(item.streak),
          nextStep: item.active
            ? failing
              ? `stops after ${DAYS - failing} more failing days`
              : "holds while the gates pass"
            : passing
              ? `trades on ${nextPromotion(DAYS - passing)} if it keeps passing`
              : "needs every gate to pass",
        };
      }),
      ...(overview.data
        ? [
            {
              name: "Agent ensemble",
              active: overview.data.ensemble_active,
              streak: overview.data.ensemble_streak,
              stageLabel: stage(overview.data.ensemble_active, overview.data.ensemble_streak, mode),
              checks: [],
              daysInStage: Math.abs(overview.data.ensemble_streak),
              nextStep: overview.data.ensemble_active
                ? Math.max(-overview.data.ensemble_streak, 0)
                  ? `stops after ${DAYS - Math.max(-overview.data.ensemble_streak, 0)} more failing days`
                  : "holds while the gates pass"
                : Math.max(overview.data.ensemble_streak, 0)
                  ? `trades on ${nextPromotion(DAYS - Math.max(overview.data.ensemble_streak, 0))} if it keeps passing`
                  : "needs every gate to pass",
            },
          ]
        : []),
    ],
    [overview.data, mode],
  );

  const promotionCols = useMemo<ColDef<PromotionRow>[]>(
    () => [
      { field: "name", headerName: "Strategy", minWidth: 180 },
      {
        field: "stageLabel",
        headerName: "Stage",
        minWidth: 150,
        cellRenderer: (p: { data?: PromotionRow }) => {
          if (!p.data) return null;
          const kind = p.data.active ? "mode" : "risk";
          const val = p.data.active
            ? mode === "paper"
              ? "paper"
              : mode === "dry-run"
                ? "dry_run"
                : "manual"
            : p.data.streak > 0
              ? "elevated"
              : "normal";
          return <StatusBadge kind={kind} value={val} label={p.data.stageLabel} compact />;
        },
      },
      {
        headerName: "Gates",
        minWidth: 140,
        valueGetter: (p) =>
          p.data?.checks.length
            ? `${p.data.checks.filter((c) => c.passed).length}/${p.data.checks.length}`
            : "see Research",
        cellRenderer: (p: { data?: PromotionRow }) => {
          const row = p.data;
          if (!row) return null;
          if (!row.checks.length) return <span className="muted">see Research</span>;
          const passed = row.checks.filter((c) => c.passed).length;
          return (
            <span
              className="gate-row"
              title={row.checks
                .map((check) => `${check.passed ? "pass" : "fail"}: ${check.name}`)
                .join("\n")}
            >
              {row.checks.map((check) => (
                <span
                  key={check.name}
                  className={`gate ${check.passed ? "gate-pass" : "gate-fail"}`}
                />
              ))}
              <span className="num muted">
                {" "}
                {passed}/{row.checks.length}
              </span>
            </span>
          );
        },
      },
      {
        headerName: "Days in a row",
        minWidth: 130,
        sortable: false,
        cellRenderer: (p: { data?: PromotionRow }) => {
          const row = p.data;
          if (!row) return null;
          const passing = Math.max(row.streak, 0);
          const failing = Math.max(-row.streak, 0);
          return (
            <div style={{ display: "flex", alignItems: "center", height: "100%" }}>
              <ProgressBar
                animate={false}
                stripes={false}
                intent={row.active ? (failing ? "danger" : "success") : "warning"}
                value={row.active ? 1 - failing / DAYS : passing / DAYS}
              />
            </div>
          );
        },
      },
      {
        field: "daysInStage",
        headerName: "Days in stage",
        cellClass: numClass,
        type: "rightAligned",
      },
      { field: "nextStep", headerName: "Next step", flex: 1.5, cellClass: "muted" },
    ],
    [mode],
  );

  const executionCols = useMemo<ColDef<ExecutionSummaryRow>[]>(
    () => [
      { field: "asset", headerName: "Asset", minWidth: 110 },
      { field: "orders", headerName: "Orders", cellClass: numClass, type: "rightAligned" },
      {
        field: "cost_bps",
        headerName: "Paid, bps",
        valueFormatter: (p) => (p.value == null ? "—" : Number(p.value).toFixed(1)),
        cellClass: (p) =>
          p.data && p.value != null && Number(p.value) > p.data.assumed_bps ? "num loss" : "num",
        type: "rightAligned",
      },
      {
        field: "assumed_bps",
        headerName: "Backtest assumes, bps",
        valueFormatter: (p) => Number(p.value).toFixed(1),
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "shortfall_bps",
        headerName: "Shortfall, bps",
        valueFormatter: (p) => (p.value == null ? "—" : Number(p.value).toFixed(1)),
        cellClass: numClass,
        type: "rightAligned",
      },
    ],
    [],
  );

  return (
    <SectionCard
      title="Promotion readiness"
      badge={<StatusBadge kind="dataNature" value="historical" compact />}
    >
      <Loadable
        query={overview}
        isEmpty={rows.length === 0}
        empty="No promotion state recorded yet"
      >
        <Grid
          rows={rows}
          columns={promotionCols}
          rowId={(row) => row.name}
          dark={dark}
          ariaLabel="Promotion readiness"
        />
      </Loadable>
      <div className="stack-xs">
        <h3 className="panel-title m-0">Paper fills against the backtest's cost</h3>
        <Loadable
          query={execution}
          isEmpty={(execution.data?.summaries ?? []).length === 0}
          empty="No settled autopilot fills yet"
        >
          <Grid
            rows={execution.data?.summaries ?? []}
            columns={executionCols}
            rowId={(row) => row.asset}
            dark={dark}
            ariaLabel="Paper fills against backtest cost"
          />
          <p className="muted caption m-0">
            Paid above what the backtest assumes means paper results will trail it. The fills shown
            are this account's, paper or live.
          </p>
        </Loadable>
      </div>
    </SectionCard>
  );
}

export function Tracking({ name }: { name: string }) {
  const dark = useDark();
  const colors = themePalette(dark);
  const found = api.useQuery("get", "/systematic/strategies/{name}/tracking", {
    params: { path: { name: name as never } },
  });
  const points = found.data?.points ?? [];
  const gap = found.data?.gap;
  const lastDay = points.at(-1)?.day;

  return (
    <ChartCard
      title={`Paper against the backtest${found.data?.gap != null ? `, gap ${signedPercent(found.data.gap)}` : ""}`}
      subtitle="Realized paper equity curve compared against the backtest model over matching trading sessions"
      dataNature="historical"
      asOf={lastDay}
      footer={found.data?.note ? <span className="muted caption">{found.data.note}</span> : null}
    >
      <Loadable query={found} isEmpty={points.length === 0} empty={found.data?.note}>
        {gap != null && Math.abs(gap) > 0.1 ? (
          <Callout intent="warning" compact>
            Paper is {signedPercent(gap)} from the backtest since {found.data?.since}: the rule's
            assumptions may no longer hold.
          </Callout>
        ) : null}
        <Chart
          label="Paper value against the backtest over the same days"
          height={240}
          option={{
            tooltip: { trigger: "axis" },
            legend: { top: 0 },
            grid: { top: 28 },
            xAxis: { type: "time" },
            yAxis: [
              { type: "value", scale: true, name: "Value ($)" },
              {
                type: "value",
                show: false,
                min:
                  -Math.max(
                    0.01,
                    ...points.map((point) => Math.abs(point.paper - (point.model ?? point.paper))),
                  ) * 4,
                max:
                  Math.max(
                    0.01,
                    ...points.map((point) => Math.abs(point.paper - (point.model ?? point.paper))),
                  ) * 4,
              },
            ],
            series: [
              {
                type: "bar",
                name: "Divergence",
                yAxisIndex: 1,
                barWidth: "90%",
                data: points.map((point) => {
                  const diff = point.paper - (point.model ?? point.paper);
                  return {
                    value: [point.day, diff],
                    itemStyle: { color: diff >= 0 ? colors.gain : colors.loss, opacity: 0.28 },
                  };
                }),
              },
              {
                type: "line",
                name: "Paper",
                showSymbol: false,
                data: points.map((point) => [point.day, point.paper]),
                color: colors.accent,
              },
              {
                type: "line",
                name: "Backtest",
                showSymbol: false,
                data: points.map((point) => [point.day, point.model]),
                color: colors.muted,
                lineStyle: { type: "dashed" },
              },
            ],
          }}
        />
      </Loadable>
    </ChartCard>
  );
}
