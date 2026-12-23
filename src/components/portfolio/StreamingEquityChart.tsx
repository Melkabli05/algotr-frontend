import { Button, SegmentedControl } from "@blueprintjs/core";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { time as formatTime, money, percent, signedMoney, signedPercent, tone } from "../../format";
import { themePalette } from "../../shell/palette";
import type { Mark, Point } from "../EquityChart";
import {
  appendLiveEquityTick,
  buildEquitySeries,
  type EquityMetricMode,
  type EquitySeriesPoint,
  generateSimulatedEquitySeries,
  type Period,
  stepSimulatedEquity,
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

interface ChartDatum extends EquitySeriesPoint {
  benchmarkPnl: number | null;
  drawdownDisplay: number;
}

function formatAxisCurrency(value: number, signed = false): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? "−" : signed && value > 0 ? "+" : "";
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(abs >= 100_000 ? 0 : 1)}k`;
  return `${sign}$${abs.toFixed(0)}`;
}

interface TooltipProps {
  active?: boolean;
  payload?: { payload?: ChartDatum }[];
  showBenchmark: boolean;
  mode: EquityMetricMode;
}

function EquityTooltip({ active, payload, showBenchmark, mode }: TooltipProps) {
  const datum = payload?.[0]?.payload;
  if (!active || !datum) return null;
  const plTone = tone(datum.pnl);
  return (
    <div className="m3-chart-tooltip">
      <div className="m3-chart-tooltip-time num">{formatTime(datum.time)}</div>
      <div className="m3-chart-tooltip-row">
        <span className="muted">Account equity</span>
        <strong className="num">{money(datum.equity)}</strong>
      </div>
      <div className="m3-chart-tooltip-row">
        <span className="muted">Period P&amp;L</span>
        <strong className={`num ${plTone !== "flat" ? plTone : ""}`}>
          {signedMoney(datum.pnl)} ({signedPercent(datum.pnlPct)})
        </strong>
      </div>
      {showBenchmark && datum.benchmark != null && mode !== "drawdown" ? (
        <div className="m3-chart-tooltip-row">
          <span className="muted">SPY rebased</span>
          <span className="num">
            {mode === "pnl" && datum.benchmarkPnl != null
              ? signedMoney(datum.benchmarkPnl)
              : money(datum.benchmark)}
          </span>
        </div>
      ) : null}
      <div className="m3-chart-tooltip-row">
        <span className="muted">Drawdown</span>
        <span className={`num ${datum.drawdownPct < -0.0005 ? "loss" : ""}`}>
          {percent(datum.drawdownPct, 2)}
        </span>
      </div>
      {datum.mark ? (
        <div className="m3-chart-tooltip-mark">
          <span className={datum.mark.side === "buy" ? "gain" : "loss"}>
            {datum.mark.side === "buy" ? "Buy fill" : "Sell fill"}
          </span>
          <span className="num">{datum.mark.text}</span>
        </div>
      ) : null}
    </div>
  );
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
  const gradientId = useId().replace(/:/g, "");
  const [mode, setMode] = useState<EquityMetricMode>("equity");
  const [showBenchmark, setShowBenchmark] = useState(true);
  const [paused, setPaused] = useState(false);

  const hasBackendData = equity.length > 0;
  const [anchorEquity, setAnchorEquity] = useState<number | null>(() =>
    liveEquity != null && Number.isFinite(liveEquity) ? liveEquity : null,
  );

  useEffect(() => {
    if (hasBackendData) {
      setAnchorEquity(null);
      return;
    }
    if (liveEquity != null && Number.isFinite(liveEquity)) {
      setAnchorEquity((prev) => (prev == null ? liveEquity : prev));
    }
  }, [hasBackendData, liveEquity]);

  const handlePeriodChange = (nextPeriod: Period) => {
    if (!hasBackendData && liveEquity != null && Number.isFinite(liveEquity)) {
      setAnchorEquity(liveEquity);
    }
    onPeriodChange(nextPeriod);
  };

  const baseSeries = useMemo(() => {
    if (hasBackendData) {
      return buildEquitySeries(equity, benchmark, marks, period);
    }
    return generateSimulatedEquitySeries(period, Date.now(), anchorEquity ?? undefined);
  }, [hasBackendData, equity, benchmark, marks, period, anchorEquity]);

  const [series, setSeries] = useState<EquitySeriesPoint[]>(baseSeries);
  const tickRef = useRef(0);

  useEffect(() => {
    setSeries(baseSeries);
    tickRef.current = 0;
  }, [baseSeries]);

  // Append live mark-to-market equity ticks from WebSocket quotes or shared simulated portfolio stream
  useEffect(() => {
    if (paused || liveEquity == null || !Number.isFinite(liveEquity)) return;
    // Wait until simulated baseSeries is anchored to the initial liveEquity to prevent a cliff jump
    if (!hasBackendData && anchorEquity == null) return;
    setSeries((prev) => {
      const last = prev[prev.length - 1];
      if (last && Math.abs(last.equity - liveEquity) < 0.01) return prev;
      tickRef.current += 1;
      const nextBench =
        !hasBackendData && last?.benchmark != null
          ? stepSimulatedEquity(last.equity, last.benchmark, tickRef.current).benchmark
          : undefined;
      return appendLiveEquityTick(prev, liveEquity, Date.now(), period, nextBench);
    });
  }, [paused, hasBackendData, anchorEquity, liveEquity, period]);

  // Standalone fallback ticker only when no external liveEquity stream is supplied
  useEffect(() => {
    if (paused || hasBackendData || loading || liveEquity != null) return;
    const timer = window.setInterval(() => {
      tickRef.current += 1;
      const step = tickRef.current;
      setSeries((prev) => {
        const last = prev[prev.length - 1];
        if (!last) return prev;
        const next = stepSimulatedEquity(last.equity, last.benchmark, step);
        return appendLiveEquityTick(prev, next.equity, Date.now(), period, next.benchmark);
      });
    }, 1500);
    return () => window.clearInterval(timer);
  }, [paused, hasBackendData, loading, liveEquity, period]);

  const colors = themePalette(dark);
  const summary = useMemo(() => summarizeEquitySeries(series), [series]);

  const chartData = useMemo<ChartDatum[]>(() => {
    const startEq = series[0]?.equity ?? 0;
    return series.map((pt) => ({
      ...pt,
      benchmarkPnl: pt.benchmark != null ? Number((pt.benchmark - startEq).toFixed(2)) : null,
      drawdownDisplay: Number((pt.drawdownPct * 100).toFixed(2)),
    }));
  }, [series]);

  // Split gradient offset for PnL mode (gain above 0, loss below 0)
  const pnlZeroOffset = useMemo(() => {
    if (chartData.length === 0) return 0.5;
    let maxVal = -Infinity;
    let minVal = Infinity;
    for (const pt of chartData) {
      if (pt.pnl > maxVal) maxVal = pt.pnl;
      if (pt.pnl < minVal) minVal = pt.pnl;
    }
    if (maxVal <= 0) return 0;
    if (minVal >= 0) return 1;
    return maxVal / (maxVal - minVal);
  }, [chartData]);

  const markDots = useMemo(() => chartData.filter((pt) => pt.mark != null), [chartData]);

  const areaKey = mode === "equity" ? "equity" : mode === "pnl" ? "pnl" : "drawdownDisplay";
  const areaStroke =
    mode === "drawdown"
      ? colors.loss
      : mode === "pnl"
        ? summary.pnl >= 0
          ? colors.gain
          : colors.loss
        : colors.accent;

  const streamLabel = paused
    ? "Stream paused"
    : hasBackendData
      ? streamConnected
        ? "Live stream"
        : "API snapshot"
      : "Simulated live stream";

  const isStreamingActive = !paused && (!hasBackendData || streamConnected);
  const plTone = tone(summary.pnl);
  const lastUpdated = series[series.length - 1]?.time;

  return (
    <section className="panel" aria-labelledby="equity-title" data-testid="streaming-equity-panel">
      <div className="chart-panel-head">
        <div className="chart-panel-title-block">
          <div className="chart-panel-title-row">
            <h2 className="panel-title" id="equity-title" style={{ margin: 0 }}>
              Streaming equity curve
            </h2>
            <span className="stream-status-text" data-testid="equity-stream-status">
              <span
                className={`dot ${isStreamingActive ? "dot-ok" : "dot-warn"}`}
                aria-hidden="true"
              />
              {streamLabel}
            </span>
          </div>
          <div className="chart-kpi-inline">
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
        </div>
        <div className="chart-panel-controls">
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
            onValueChange={(value) => handlePeriodChange(value as Period)}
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
          <Button
            small
            outlined
            icon={paused ? "play" : "pause"}
            onClick={() => setPaused((prev) => !prev)}
            aria-label={paused ? "Resume live stream" : "Pause live stream"}
          >
            {paused ? "Resume" : "Pause"}
          </Button>
        </div>
      </div>

      <div className="recharts-stage" style={{ height }} data-testid="streaming-equity-chart">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={chartData} margin={{ top: 10, right: 12, left: 4, bottom: 2 }}>
            <defs>
              <linearGradient id={`eq-fill-${gradientId}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={colors.accent} stopOpacity={dark ? 0.28 : 0.22} />
                <stop offset="100%" stopColor={colors.accent} stopOpacity={0.01} />
              </linearGradient>
              <linearGradient id={`pnl-fill-${gradientId}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={colors.gain} stopOpacity={dark ? 0.3 : 0.22} />
                <stop
                  offset={`${pnlZeroOffset * 100}%`}
                  stopColor={colors.gain}
                  stopOpacity={0.03}
                />
                <stop
                  offset={`${pnlZeroOffset * 100}%`}
                  stopColor={colors.loss}
                  stopOpacity={0.04}
                />
                <stop offset="100%" stopColor={colors.loss} stopOpacity={dark ? 0.32 : 0.24} />
              </linearGradient>
              <linearGradient id={`dd-fill-${gradientId}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={colors.loss} stopOpacity={0.05} />
                <stop offset="100%" stopColor={colors.loss} stopOpacity={dark ? 0.34 : 0.24} />
              </linearGradient>
            </defs>
            <CartesianGrid
              vertical={false}
              stroke={colors.rule}
              strokeOpacity={dark ? 0.45 : 0.65}
              strokeDasharray="3 3"
            />
            <XAxis
              dataKey="label"
              tick={{ fill: colors.muted, fontSize: 11, fontFamily: "IBM Plex Mono, monospace" }}
              axisLine={{ stroke: colors.rule }}
              tickLine={false}
              minTickGap={34}
            />
            <YAxis
              orientation="right"
              width={66}
              domain={mode === "drawdown" ? ["dataMin - 0.5", 0] : ["auto", "auto"]}
              tick={{ fill: colors.muted, fontSize: 11, fontFamily: "IBM Plex Mono, monospace" }}
              axisLine={false}
              tickLine={false}
              tickFormatter={(value: number) =>
                mode === "drawdown"
                  ? `${value.toFixed(1)}%`
                  : formatAxisCurrency(value, mode === "pnl")
              }
            />
            <Tooltip
              content={<EquityTooltip showBenchmark={showBenchmark} mode={mode} />}
              cursor={{ stroke: colors.muted, strokeWidth: 1, strokeDasharray: "3 3" }}
            />
            {mode === "equity" && summary.start > 0 ? (
              <ReferenceLine
                y={summary.start}
                stroke={colors.muted}
                strokeOpacity={0.55}
                strokeDasharray="4 4"
              />
            ) : null}
            {mode === "pnl" || mode === "drawdown" ? (
              <ReferenceLine y={0} stroke={colors.muted} strokeOpacity={0.75} />
            ) : null}
            <Area
              type="monotone"
              dataKey={areaKey}
              stroke={areaStroke}
              strokeWidth={2}
              fill={
                mode === "equity"
                  ? `url(#eq-fill-${gradientId})`
                  : mode === "pnl"
                    ? `url(#pnl-fill-${gradientId})`
                    : `url(#dd-fill-${gradientId})`
              }
              isAnimationActive={false}
              dot={false}
              activeDot={{ r: 4, strokeWidth: 2, stroke: colors.panel, fill: areaStroke }}
            />
            {showBenchmark && mode !== "drawdown" ? (
              <Line
                type="monotone"
                dataKey={mode === "pnl" ? "benchmarkPnl" : "benchmark"}
                stroke={colors.muted}
                strokeWidth={1.5}
                strokeDasharray="5 4"
                dot={false}
                isAnimationActive={false}
                connectNulls
              />
            ) : null}
            {mode === "equity"
              ? markDots.map((pt) => (
                  <ReferenceDot
                    key={`${pt.timestamp}-${pt.mark?.side}`}
                    x={pt.label}
                    y={pt.equity}
                    r={4}
                    fill={pt.mark?.side === "buy" ? colors.gain : colors.loss}
                    stroke={colors.panel}
                    strokeWidth={1.5}
                  />
                ))
              : null}
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      <div className="chart-panel-foot">
        <div className="chart-legend">
          <span className="chart-legend-item">
            <span className="chart-swatch" style={{ background: areaStroke }} />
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
          {mode === "equity" && markDots.length > 0 ? (
            <span className="chart-legend-item">
              <span className="chart-swatch-dot" style={{ background: colors.gain }} />
              Buy /
              <span className="chart-swatch-dot" style={{ background: colors.loss }} />
              Sell fills
            </span>
          ) : null}
        </div>
        <span className="muted num">
          {lastUpdated ? `Updated ${formatTime(lastUpdated)}` : "Awaiting ticks"}
        </span>
      </div>
    </section>
  );
}
