import { Button, SegmentedControl } from "@blueprintjs/core";
import {
  AreaSeries,
  ColorType,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  LineSeries,
  LineStyle,
  type SeriesMarker,
  type SeriesType,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import { useEffect, useMemo, useRef, useState } from "react";
import { time as formatTime, money, percent, signedMoney, signedPercent, tone } from "../../format";
import { themePalette } from "../../shell/palette";
import { useEffectiveReducedMotion } from "../../shell/prefs";
import { ChartCard } from "../ChartCard";
import type { Mark, Point } from "../EquityChart";
import { StateView } from "../StateView";
import { StatusBadge } from "../StatusBadge";
import {
  appendLiveEquityTick,
  buildEquitySeries,
  type EquityMetricMode,
  type EquitySeriesPoint,
  type Period,
  summarizeEquitySeries,
} from "./portfolioMetrics";

const PERIODS: Period[] = ["1D", "1W", "1M", "3M", "1A"];

interface Props {
  equity: Point[];
  benchmark?: Point[];
  marks?: Mark[];
  liveEquity: number | null;
  streamConnected: boolean;
  period: Period;
  onPeriodChange: (period: Period) => void;
  dark: boolean;
  loading?: boolean;
  height?: number;
}

const toSec = (ms: number): UTCTimestamp => Math.floor(ms / 1000) as UTCTimestamp;

function dedupeSecPoints(points: { time: UTCTimestamp; value: number }[]) {
  const seen = new Map<number, number>();
  for (const pt of points) {
    if (!Number.isFinite(pt.time) || !Number.isFinite(pt.value)) continue;
    seen.set(pt.time, pt.value);
  }
  return [...seen.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([time, value]) => ({ time: time as UTCTimestamp, value }));
}

export function StreamingEquityChart({
  equity,
  benchmark = [],
  marks = [],
  liveEquity,
  streamConnected,
  period,
  onPeriodChange,
  dark,
  loading = false,
  height = 310,
}: Props) {
  const [mode, setMode] = useState<EquityMetricMode>("equity");
  const [showBenchmark, setShowBenchmark] = useState(true);
  const [paused, setPaused] = useState(false);
  const reducedMotion = useEffectiveReducedMotion();

  const hasBackendData = equity.length > 0;
  const baseSeries = useMemo(() => {
    if (!hasBackendData) return [];
    return buildEquitySeries(equity, benchmark, marks, period);
  }, [hasBackendData, equity, benchmark, marks, period]);

  const [series, setSeries] = useState<EquitySeriesPoint[]>(baseSeries);

  useEffect(() => {
    setSeries(baseSeries);
  }, [baseSeries]);

  useEffect(() => {
    if (paused || !hasBackendData || liveEquity == null || !Number.isFinite(liveEquity)) return;
    setSeries((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      if (last && Math.abs(last.equity - liveEquity) < 0.01) return prev;
      return appendLiveEquityTick(prev, liveEquity, Date.now(), period);
    });
  }, [paused, hasBackendData, liveEquity, period]);

  const colors = themePalette(dark);
  const summary = useMemo(() => summarizeEquitySeries(series), [series]);
  const plTone = tone(summary.pnl);
  const lastUpdated = series[series.length - 1]?.time;
  const isLive = hasBackendData && streamConnected && !paused;

  const boxRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const mainSeriesRef = useRef<ISeriesApi<SeriesType, Time> | null>(null);
  const ddSeriesRef = useRef<ISeriesApi<"Area", Time> | null>(null);
  const markersPluginRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);

  useEffect(() => {
    const element = boxRef.current;
    if (!element || series.length === 0) return;

    const created = createChart(element, {
      height,
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: colors.muted,
        fontFamily: '"IBM Plex Mono", ui-monospace, monospace',
        fontSize: 11,
        attributionLogo: false,
        panes: {
          separatorColor: colors.rule,
          separatorHoverColor: colors.accent,
          enableResize: true,
        },
      },
      grid: {
        vertLines: { visible: false },
        horzLines: { color: colors.rule },
      },
      rightPriceScale: { borderColor: colors.rule },
      timeScale: {
        borderColor: colors.rule,
        timeVisible: period === "1D" || period === "1W",
      },
      kineticScroll: {
        mouse: !reducedMotion,
        touch: !reducedMotion,
      },
    });
    chartRef.current = created;

    const startEq = series[0]?.equity ?? 0;
    const stroke =
      mode === "drawdown"
        ? colors.loss
        : mode === "pnl"
          ? summary.pnl >= 0
            ? colors.gain
            : colors.loss
          : colors.accent;

    const main = created.addSeries(AreaSeries, {
      lineColor: stroke,
      topColor:
        mode === "drawdown"
          ? colors.drawdownTop
          : mode === "pnl"
            ? summary.pnl >= 0
              ? `${colors.gain}44`
              : `${colors.loss}44`
            : `${colors.accent}44`,
      bottomColor:
        mode === "drawdown"
          ? colors.drawdownBottom
          : mode === "pnl"
            ? `${stroke}06`
            : `${colors.accent}05`,
      lineWidth: 2,
      priceLineVisible: false,
      priceFormat:
        mode === "drawdown" ? { type: "percent" } : { type: "price", precision: 2, minMove: 0.01 },
      title: mode === "equity" ? "Equity" : mode === "pnl" ? "P&L" : "Drawdown",
    });
    mainSeriesRef.current = main;

    const mainPoints = dedupeSecPoints(
      series.map((pt) => ({
        time: toSec(pt.timestamp),
        value:
          mode === "equity"
            ? pt.equity
            : mode === "pnl"
              ? pt.pnl
              : Number((pt.drawdownPct * 100).toFixed(2)),
      })),
    );
    main.setData(mainPoints);

    if (mode === "equity" && startEq > 0) {
      main.createPriceLine({
        price: startEq,
        color: colors.muted,
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: false,
      });
    } else if (mode === "pnl" || mode === "drawdown") {
      main.createPriceLine({
        price: 0,
        color: colors.muted,
        lineWidth: 1,
        lineStyle: LineStyle.Solid,
        axisLabelVisible: false,
      });
    }

    if (showBenchmark && mode !== "drawdown") {
      const benchPoints = dedupeSecPoints(
        series
          .filter((pt) => pt.benchmark != null)
          .map((pt) => ({
            time: toSec(pt.timestamp),
            value:
              mode === "pnl"
                ? Number(((pt.benchmark ?? 0) - startEq).toFixed(2))
                : (pt.benchmark ?? 0),
          })),
      );
      if (benchPoints.length > 0) {
        const spy = created.addSeries(LineSeries, {
          color: colors.muted,
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          priceLineVisible: false,
          lastValueVisible: false,
          title: "SPY",
        });
        spy.setData(benchPoints);
      }
    }

    if (mode === "equity") {
      const dd = created.addSeries(
        AreaSeries,
        {
          lineColor: colors.loss,
          topColor: colors.drawdownTop,
          bottomColor: colors.drawdownBottom,
          lineWidth: 1,
          priceLineVisible: false,
          priceFormat: { type: "percent" },
          title: "Drawdown",
        },
        1,
      );
      dd.setData(
        dedupeSecPoints(
          series.map((pt) => ({
            time: toSec(pt.timestamp),
            value: Number((pt.drawdownPct * 100).toFixed(2)),
          })),
        ),
      );
      ddSeriesRef.current = dd;
      created.panes()[1]?.setHeight(68);

      const markItems: SeriesMarker<Time>[] = series
        .filter((pt) => pt.mark != null)
        .map((pt) => ({
          time: toSec(pt.timestamp),
          position: pt.mark?.side === "buy" ? ("belowBar" as const) : ("aboveBar" as const),
          shape: pt.mark?.side === "buy" ? ("arrowUp" as const) : ("arrowDown" as const),
          color: pt.mark?.side === "buy" ? colors.gain : colors.loss,
          text: pt.mark?.text ?? "",
        }))
        .sort((a, b) => a.time - b.time);
      if (markItems.length > 0) {
        markersPluginRef.current = createSeriesMarkers(main, markItems);
      }
    }

    created.timeScale().fitContent();

    const observer = new ResizeObserver(() => {
      if (element.clientWidth > 0 && element.clientHeight > 0) {
        created.resize(element.clientWidth, element.clientHeight);
      }
    });
    observer.observe(element);

    return () => {
      observer.disconnect();
      markersPluginRef.current?.detach();
      markersPluginRef.current = null;
      mainSeriesRef.current = null;
      ddSeriesRef.current = null;
      created.remove();
      chartRef.current = null;
    };
  }, [series, mode, showBenchmark, period, height, reducedMotion, colors, summary.pnl]);

  const controls = (
    <>
      <SegmentedControl
        small
        aria-label="Equity chart metric"
        options={[
          { label: "Equity", value: "equity" },
          { label: "P&L", value: "pnl" },
          { label: "Drawdown", value: "drawdown" },
        ]}
        value={mode}
        onValueChange={(value) => setMode(value as EquityMetricMode)}
      />
      <SegmentedControl
        small
        aria-label="Equity timeframe"
        options={PERIODS.map((value) => ({ label: value === "1A" ? "1Y" : value, value }))}
        value={period}
        onValueChange={(value) => onPeriodChange(value as Period)}
      />
      {mode !== "drawdown" ? (
        <Button
          small
          className="m3-filter-chip"
          outlined={!showBenchmark}
          active={showBenchmark}
          icon={showBenchmark ? "tick" : undefined}
          onClick={() => setShowBenchmark((prev) => !prev)}
          aria-pressed={showBenchmark}
        >
          SPY
        </Button>
      ) : null}
      {hasBackendData ? (
        <Button
          small
          outlined
          icon={paused ? "play" : "pause"}
          onClick={() => setPaused((prev) => !prev)}
          aria-label={paused ? "Resume live stream" : "Pause live stream"}
        >
          {paused ? "Resume" : "Pause"}
        </Button>
      ) : null}
    </>
  );

  const legend =
    series.length > 0 ? (
      <>
        <span className="chart-legend-item">
          <span
            className="chart-swatch"
            style={{
              background:
                mode === "drawdown"
                  ? colors.loss
                  : mode === "pnl"
                    ? summary.pnl >= 0
                      ? colors.gain
                      : colors.loss
                    : colors.accent,
            }}
          />
          {mode === "equity"
            ? "Account equity"
            : mode === "pnl"
              ? "Cumulative P&L"
              : "Drawdown from peak"}
        </span>
        {showBenchmark && mode !== "drawdown" ? (
          <span className="chart-legend-item">
            <span
              className="chart-swatch chart-swatch-dashed"
              style={{ borderColor: colors.muted }}
            />
            SPY rebased
          </span>
        ) : null}
        {mode === "equity" && marks.length > 0 ? (
          <span className="chart-legend-item">
            <span className="chart-swatch-dot" style={{ background: colors.gain }} />
            Buy /
            <span className="chart-swatch-dot" style={{ background: colors.loss }} />
            Sell fills
          </span>
        ) : null}
      </>
    ) : undefined;

  return (
    <ChartCard
      id="equity-curve"
      title="Equity curve"
      dataNature={isLive ? "live" : "historical"}
      asOf={lastUpdated ? formatTime(lastUpdated) : undefined}
      controls={controls}
      legend={legend}
      footer={
        series.length > 0 ? (
          <StatusBadge
            kind="connectivity"
            value={isLive ? "connected" : paused ? "degraded" : "ok"}
            label={isLive ? "Live mark-to-market" : paused ? "Live paused" : "Historical snapshot"}
            compact
          />
        ) : undefined
      }
    >
      <div data-testid="streaming-equity-panel">
        {loading && !hasBackendData ? (
          <StateView state="loading" rows={4} title="Loading equity history" />
        ) : !hasBackendData ? (
          <StateView
            state="empty"
            icon="timeline-line-chart"
            title="No historical equity data"
            message="No portfolio equity history returned for this period."
          />
        ) : (
          <>
            <div className="chart-kpi-inline" style={{ marginBottom: 8 }}>
              <span className="chart-kpi-primary num" data-testid="equity-current-value">
                {money(summary.current)}
              </span>
              <span className={`num ${plTone !== "flat" ? plTone : "muted"}`}>
                {signedMoney(summary.pnl)} ({signedPercent(summary.pnlPct)})
              </span>
              <span className="muted" aria-hidden="true">
                ·
              </span>
              <span className="muted">
                Max DD <span className="num loss">{percent(summary.maxDrawdownPct, 2)}</span>
              </span>
              {showBenchmark && summary.alphaPct != null && mode !== "drawdown" ? (
                <>
                  <span className="muted" aria-hidden="true">
                    ·
                  </span>
                  <span className="muted">
                    vs SPY{" "}
                    <span
                      className={`num ${tone(summary.alphaPct) !== "flat" ? tone(summary.alphaPct) : ""}`}
                    >
                      {signedPercent(summary.alphaPct)}
                    </span>
                  </span>
                </>
              ) : null}
            </div>
            <div
              ref={boxRef}
              style={{ height, width: "100%" }}
              role="img"
              aria-label={`Equity curve (${mode}, ${period})`}
              data-testid="streaming-equity-chart"
            />
          </>
        )}
      </div>
    </ChartCard>
  );
}
