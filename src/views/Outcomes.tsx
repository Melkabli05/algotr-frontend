import type { ColDef } from "ag-grid-community";
import { useMemo } from "react";
import { api } from "../api/client";
import type { components } from "../api/schema";
import { Chart } from "../components/Chart";
import { ChartCard } from "../components/ChartCard";
import { numClass } from "../components/cells";
import { Grid } from "../components/Grid";
import { Loadable } from "../components/Loadable";
import { SectionCard } from "../components/SectionCard";
import { StatusBadge } from "../components/StatusBadge";
import { percent, signedPercent } from "../format";
import { themePalette } from "../shell/palette";
import { useDark } from "../shell/theme";
import { nameOf } from "./xai";

const WINDOWS = [30, 90, 365];

const rate = (value: number | null | undefined) => (value == null ? "—" : percent(value, 0));

type RegimeStateRow = components["schemas"]["RegimeState"];
type RecentOutcomeRow = components["schemas"]["Outcomes"]["recent"][number];

interface AccuracyMatrixRow {
  source: string;
  drifting: boolean;
  values: Record<string, string>;
}

interface ImportanceRankRow {
  group: string;
  label: string;
  agents: Record<
    string,
    { r30?: number | null; r60?: number | null; r90?: number | null; moved: number }
  >;
}

export function Outcomes() {
  const dark = useDark();
  const colors = themePalette(dark);
  const found = api.useQuery("get", "/systematic/outcomes", undefined, { staleTime: 600_000 });
  const data = found.data;

  const sources = useMemo(
    () => (data ? [...new Set(data.accuracy.map((item) => item.source))] : []),
    [data],
  );
  const regimes = useMemo(
    () => (data ? [...new Set(data.regimes.map((item) => item.regime))].sort() : []),
    [data],
  );
  const agents = useMemo(
    () => (data ? [...new Set(data.importance.map((item) => item.algorithm))] : []),
    [data],
  );

  const regimeCols = useMemo<ColDef<RegimeStateRow>[]>(
    () => [
      { field: "label", headerName: "State", minWidth: 120 },
      {
        field: "probability",
        headerName: "Probability now",
        valueFormatter: (p) => percent(p.value, 0),
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "mean",
        headerName: "Daily mean",
        valueFormatter: (p) => signedPercent(p.value, 2),
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "volatility",
        headerName: "Daily volatility",
        valueFormatter: (p) => percent(p.value, 2),
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "expected_days",
        headerName: "Typical stay",
        valueFormatter: (p) =>
          Number.isFinite(p.value) ? `${Number(p.value).toFixed(0)} days` : "—",
        cellClass: numClass,
        type: "rightAligned",
      },
    ],
    [],
  );

  const accuracyRows = useMemo<AccuracyMatrixRow[]>(() => {
    if (!data) return [];
    const cell = (source: string, window: number) =>
      data.accuracy.find((item) => item.source === source && item.window === window);
    const regime = (source: string, name: string) =>
      data.regimes.find((item) => item.source === source && item.regime === name);
    return sources.map((source) => {
      const short = cell(source, 30)?.hit_rate;
      const long = cell(source, 365)?.hit_rate;
      const drifting = short != null && long != null && Math.abs(short - long) >= 0.1;
      const values: Record<string, string> = {};
      for (const w of WINDOWS) {
        const item = cell(source, w);
        values[`w_${w}`] = `${rate(item?.hit_rate)} (${item?.signals ?? 0})`;
      }
      for (const r of regimes) {
        const item = regime(source, r);
        values[`r_${r}`] = `${rate(item?.hit_rate)} (${item?.signals ?? 0})`;
      }
      return { source, drifting, values };
    });
  }, [data, regimes, sources]);

  const accuracyCols = useMemo<ColDef<AccuracyMatrixRow>[]>(
    () => [
      {
        field: "source",
        headerName: "Source",
        minWidth: 150,
        cellRenderer: (p: { data?: AccuracyMatrixRow }) => {
          const row = p.data;
          if (!row) return null;
          return (
            <span className="inline-actions">
              <span>{row.source}</span>
              {row.drifting ? (
                <StatusBadge
                  kind="risk"
                  value="elevated"
                  label="Drifting"
                  title="30-day hit rate is 10 points or more from the 365-day one"
                  compact
                />
              ) : null}
            </span>
          );
        },
      },
      ...WINDOWS.map(
        (w): ColDef<AccuracyMatrixRow> => ({
          headerName: `${w} days`,
          valueGetter: (p) => p.data?.values[`w_${w}`] ?? "—",
          cellClass: numClass,
          type: "rightAligned",
        }),
      ),
      ...regimes.map(
        (r): ColDef<AccuracyMatrixRow> => ({
          headerName: r,
          valueGetter: (p) => p.data?.values[`r_${r}`] ?? "—",
          cellClass: numClass,
          type: "rightAligned",
        }),
      ),
    ],
    [regimes],
  );

  const importanceRows = useMemo<ImportanceRankRow[]>(() => {
    if (!data) return [];
    const groups = [...new Set(data.importance.map((item) => item.group))];
    return groups.map((group) => {
      const entry: ImportanceRankRow["agents"] = {};
      for (const agent of agents) {
        const item = data.importance.find((row) => row.algorithm === agent && row.group === group);
        const r30 = item?.rank["30"];
        const r60 = item?.rank["60"];
        const r90 = item?.rank["90"];
        entry[agent] = { r30, r60, r90, moved: (r90 ?? 0) - (r30 ?? 0) };
      }
      return { group, label: nameOf(group), agents: entry };
    });
  }, [agents, data]);

  const importanceCols = useMemo<ColDef<ImportanceRankRow>[]>(
    () => [
      { field: "label", headerName: "Indicator", minWidth: 180 },
      ...agents.map(
        (agent): ColDef<ImportanceRankRow> => ({
          headerName: `${agent} 30 / 60 / 90 days`,
          minWidth: 180,
          cellClass: numClass,
          type: "rightAligned",
          valueGetter: (p) => {
            const info = p.data?.agents[agent];
            if (!info) return "—";
            return `#${info.r30 ?? "—"} / #${info.r60 ?? "—"} / #${info.r90 ?? "—"}`;
          },
          cellRenderer: (p: { data?: ImportanceRankRow }) => {
            const info = p.data?.agents[agent];
            if (!info) return "—";
            return (
              <span className="inline-actions num" style={{ justifyContent: "flex-end" }}>
                <span>
                  #{info.r30 ?? "—"} / #{info.r60 ?? "—"} / #{info.r90 ?? "—"}
                </span>
                {info.moved > 0 ? (
                  <StatusBadge kind="risk" value="normal" label={`up ${info.moved}`} compact />
                ) : info.moved < 0 ? (
                  <StatusBadge kind="risk" value="elevated" label={`down ${-info.moved}`} compact />
                ) : null}
              </span>
            );
          },
        }),
      ),
    ],
    [agents],
  );

  const recentCols = useMemo<ColDef<RecentOutcomeRow>[]>(
    () => [
      { field: "day", headerName: "Day", cellClass: numClass, width: 110 },
      { field: "source", headerName: "Source", width: 110 },
      { field: "symbol", headerName: "Symbol", width: 100 },
      { field: "direction", headerName: "Signal", width: 90 },
      {
        field: "confidence",
        headerName: "Confidence",
        valueFormatter: (p) => (p.value == null ? "—" : percent(p.value, 0)),
        cellClass: numClass,
        type: "rightAligned",
        width: 110,
      },
      {
        field: "realized",
        headerName: "Next day",
        valueFormatter: (p) => signedPercent(p.value),
        cellClass: numClass,
        type: "rightAligned",
        width: 110,
      },
      {
        field: "right",
        headerName: "Right?",
        width: 120,
        cellRenderer: (p: { value?: boolean | null }) => {
          if (p.value == null) {
            return <StatusBadge kind="decision" value="evaluated" label="Pending" compact />;
          }
          return (
            <StatusBadge
              kind="risk"
              value={p.value ? "normal" : "critical"}
              label={p.value ? "Yes" : "No"}
              compact
            />
          );
        },
      },
      { field: "detail", headerName: "Detail", flex: 2, cellClass: "muted" },
    ],
    [],
  );

  if (!data) {
    return (
      <SectionCard title="Prediction outcomes">
        <Loadable query={found} isEmpty={!data} empty="No outcomes recorded yet" emptyIcon="chart">
          {null}
        </Loadable>
      </SectionCard>
    );
  }

  const bins = data.calibration.filter((item) => item.hit_rate != null);
  const market = data.regime;

  return (
    <div className="stack">
      {market ? (
        <SectionCard
          title="Market regime, hidden Markov model of SPUS"
          badge={
            <>
              <StatusBadge kind="dataNature" value="forecast" compact />
              <StatusBadge
                kind="risk"
                value={
                  market.label === "volatile"
                    ? "critical"
                    : market.label === "trending"
                      ? "normal"
                      : "elevated"
                }
                label={`${market.label ?? "unknown"} on ${market.day ?? "—"}`}
                compact
              />
            </>
          }
        >
          <Grid
            rows={market.states}
            columns={regimeCols}
            rowId={(row) => row.label}
            dark={dark}
            ariaLabel="Market regime state probabilities"
          />
          <div className="regime-strip" role="img" aria-label="Regime over the last 120 sessions">
            {market.history.map(([day, label]) => (
              <span key={String(day)} className={`regime-${label}`} title={`${day}: ${label}`} />
            ))}
          </div>
          <span className="muted caption">Last 120 sessions, oldest on the left.</span>
        </SectionCard>
      ) : null}

      <div className="settings-grid">
        <SectionCard
          title="Right the next day"
          badge={<StatusBadge kind="dataNature" value="historical" compact />}
        >
          <Grid
            rows={accuracyRows}
            columns={accuracyCols}
            rowId={(row) => row.source}
            dark={dark}
            ariaLabel="Next-day directional accuracy"
          />
          <p className="muted caption m-0">
            A coin toss scores 50%; the count of signals is in brackets.
          </p>
        </SectionCard>

        <ChartCard
          title="Calibration: stated confidence against hit rate"
          dataNature="historical"
          subtitle="Realized next-day accuracy vs stated confidence bin"
        >
          <Chart
            label="Share of signals right against each source's confidence"
            height={240}
            option={{
              tooltip: { trigger: "axis" },
              legend: { top: 0 },
              grid: { top: 28 },
              xAxis: {
                type: "value",
                min: 0,
                max: 1,
                name: "confidence",
                nameLocation: "middle",
                nameGap: 24,
              },
              yAxis: {
                type: "value",
                min: 0,
                max: 1,
                axisLabel: { formatter: (v: number) => `${Math.round(v * 100)}%` },
              },
              series: [
                ...sources
                  .filter((source) => bins.some((item) => item.source === source))
                  .map((source, index) => ({
                    type: "line" as const,
                    name: source,
                    symbolSize: 8,
                    data: bins
                      .filter((item) => item.source === source)
                      .map((item) => [(item.low + item.high) / 2, item.hit_rate]),
                    color: index === 0 ? colors.accent : undefined,
                  })),
                {
                  type: "line" as const,
                  name: "perfectly calibrated",
                  data: [
                    [0, 0],
                    [1, 1],
                  ],
                  color: colors.muted,
                  lineStyle: { type: "dashed" as const },
                  symbol: "none",
                },
              ],
            }}
          />
          <p className="muted caption m-0">
            Agent confidence is recorded from 7 November 2026, so their curves fill in as decisions
            are judged; FinBERT's covers a year of headlines.
          </p>
        </ChartCard>
      </div>

      <SectionCard
        title="What the agents rely on, mean SHAP push and rank"
        badge={<StatusBadge kind="dataNature" value="historical" compact />}
      >
        <Grid
          rows={importanceRows}
          columns={importanceCols}
          rowId={(row) => row.group}
          dark={dark}
          ariaLabel="SHAP feature importance rank"
        />
        <p className="muted caption m-0">
          From the explained decisions; a rank that climbs means the agent leans on that indicator
          more lately.
        </p>
      </SectionCard>

      <SectionCard
        title="Recent outcomes"
        badge={<StatusBadge kind="dataNature" value="historical" compact />}
      >
        <Grid
          rows={data.recent}
          columns={recentCols}
          rowId={(row) => `${row.source}-${row.day}-${row.symbol}-${row.detail}`}
          dark={dark}
          ariaLabel="Recent prediction outcomes"
        />
        {data.notes.map((note) => (
          <p key={note} className="muted caption m-0">
            {note}
          </p>
        ))}
      </SectionCard>
    </div>
  );
}
