import { Button, SegmentedControl } from "@blueprintjs/core";
import { useId, useMemo, useState } from "react";
import { Link } from "react-router";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { money, percent, quantity, signedMoney, signedPercent, tone } from "../../format";
import { themePalette } from "../../shell/palette";
import { Figure } from "../Figure";
import type {
  IntradayPnlPoint,
  PortfolioPnlSummary,
  PositionPnlItem,
  PositionPnlMetric,
} from "./portfolioMetrics";

interface Props {
  items: PositionPnlItem[];
  summary: PortfolioPnlSummary;
  intradayPnl?: IntradayPnlPoint[];
  dark: boolean;
  simulated?: boolean;
  paused?: boolean;
  onTogglePause?: () => void;
  onSelectSymbol?: (symbol: string) => void;
  selectedSymbol?: string | null;
  compact?: boolean;
  embedded?: boolean;
}

interface BarDatum extends PositionPnlItem {
  gainPctDisplay: number;
  weightDisplay: number;
}

function formatAxisSigned(value: number, metric: PositionPnlMetric): string {
  if (metric === "pct") {
    const sign = value > 0 ? "+" : value < 0 ? "−" : "";
    return `${sign}${Math.abs(value).toFixed(1)}%`;
  }
  const abs = Math.abs(value);
  const sign = value < 0 ? "−" : value > 0 ? "+" : "";
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(1)}k`;
  return `${sign}$${abs.toFixed(0)}`;
}

function PositionTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: { payload?: BarDatum }[];
}) {
  const item = payload?.[0]?.payload;
  if (!active || !item) return null;
  const plTone = tone(item.unrealizedPl);
  return (
    <div className="m3-chart-tooltip">
      <div className="m3-chart-tooltip-time">
        <strong>{item.symbol}</strong>
        <span className="muted"> · {item.assetClass === "crypto" ? "Crypto" : "Equity"}</span>
      </div>
      <div className="m3-chart-tooltip-row">
        <span className="muted">Unrealized P&amp;L</span>
        <strong className={`num ${plTone !== "flat" ? plTone : ""}`}>
          {signedMoney(item.unrealizedPl)} ({signedPercent(item.gainPct)})
        </strong>
      </div>
      <div className="m3-chart-tooltip-row">
        <span className="muted">Market value</span>
        <span className="num">
          {money(item.value)} ({percent(item.weight)})
        </span>
      </div>
      <div className="m3-chart-tooltip-row">
        <span className="muted">Qty · Mark</span>
        <span className="num">
          {quantity(item.qty)} @ {money(item.price)}
        </span>
      </div>
      <div className="m3-chart-tooltip-row">
        <span className="muted">Avg entry</span>
        <span className="num">{money(item.avgEntry)}</span>
      </div>
    </div>
  );
}

function IntradayPnlTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: { payload?: IntradayPnlPoint }[];
}) {
  const pt = payload?.[0]?.payload;
  if (!active || !pt) return null;
  const plTone = tone(pt.pnl);
  return (
    <div className="m3-chart-tooltip">
      <div className="m3-chart-tooltip-time num">{pt.label}</div>
      <div className="m3-chart-tooltip-row">
        <span className="muted">Portfolio P&amp;L</span>
        <strong className={`num ${plTone !== "flat" ? plTone : ""}`}>{signedMoney(pt.pnl)}</strong>
      </div>
      <div className="m3-chart-tooltip-row">
        <span className="muted">Return on cost</span>
        <span className={`num ${plTone !== "flat" ? plTone : ""}`}>{signedPercent(pt.pnlPct)}</span>
      </div>
    </div>
  );
}

export function PortfolioPnlChart({
  items,
  summary,
  intradayPnl = [],
  dark,
  simulated = false,
  paused = false,
  onTogglePause,
  onSelectSymbol,
  selectedSymbol = null,
  compact = false,
  embedded = false,
}: Props) {
  const gradId = useId().replace(/:/g, "");
  const [metric, setMetric] = useState<PositionPnlMetric>("pl");
  const [rightTab, setRightTab] = useState<"intraday" | "allocation">("intraday");
  const colors = themePalette(dark);

  const barData = useMemo<BarDatum[]>(() => {
    const mapped = items.map((item) => ({
      ...item,
      gainPctDisplay: Number((item.gainPct * 100).toFixed(2)),
      weightDisplay: Number((item.weight * 100).toFixed(2)),
    }));
    if (metric === "pct") {
      return [...mapped].sort((a, b) => b.gainPctDisplay - a.gainPctDisplay);
    }
    return mapped;
  }, [items, metric]);

  const allocationData = useMemo<BarDatum[]>(
    () =>
      items
        .map((item) => ({
          ...item,
          gainPctDisplay: Number((item.gainPct * 100).toFixed(2)),
          weightDisplay: Number((item.weight * 100).toFixed(2)),
        }))
        .sort((a, b) => b.weightDisplay - a.weightDisplay),
    [items],
  );

  const intradayZeroOffset = useMemo(() => {
    if (intradayPnl.length === 0) return 0.5;
    let maxVal = -Infinity;
    let minVal = Infinity;
    for (const pt of intradayPnl) {
      if (pt.pnl > maxVal) maxVal = pt.pnl;
      if (pt.pnl < minVal) minVal = pt.pnl;
    }
    if (maxVal <= 0) return 0;
    if (minVal >= 0) return 1;
    return maxVal / (maxVal - minVal);
  }, [intradayPnl]);

  const barHeight = Math.max(210, Math.min(340, barData.length * 34 + 36));
  const totalTone = tone(summary.totalUnrealizedPl);

  if (items.length === 0) {
    if (embedded) {
      return (
        <p className="muted m-0">
          Open positions will appear here with real-time P&amp;L and exposure breakdowns.
        </p>
      );
    }
    return (
      <section className="panel" aria-labelledby="portfolio-pnl-title">
        <h2 className="panel-title" id="portfolio-pnl-title">
          Portfolio P&amp;L
        </h2>
        <p className="muted m-0">
          Open positions will appear here with real-time P&amp;L and exposure breakdowns.
        </p>
      </section>
    );
  }

  const Wrapper = embedded ? "div" : "section";

  return (
    <Wrapper
      className={embedded ? "stack-sm" : "panel"}
      aria-labelledby={embedded ? undefined : "portfolio-pnl-title"}
      data-testid="portfolio-pnl-panel"
    >
      <div className="chart-panel-head">
        <div className="chart-panel-title-block">
          {!embedded ? (
            <div className="chart-panel-title-row">
              <h2 className="panel-title m-0" id="portfolio-pnl-title">
                {compact ? "Portfolio P&L breakdown" : "Portfolio P&L & exposure"}
              </h2>
              {simulated ? (
                <span className="stream-status-text">
                  <span className={`dot ${paused ? "dot-warn" : "dot-ok"}`} aria-hidden="true" />
                  {paused ? "Stream paused" : "Simulated live stream"}
                </span>
              ) : null}
            </div>
          ) : null}
          {compact ? (
            <div className="chart-kpi-inline">
              <span className={`num ${totalTone !== "flat" ? totalTone : ""}`}>
                {signedMoney(summary.totalUnrealizedPl)} ({signedPercent(summary.totalReturnPct)})
              </span>
              <span className="muted" aria-hidden="true">
                ·
              </span>
              <span className="muted">
                <span className="gain num">{summary.winners}</span> gainers ·{" "}
                <span className="loss num">{summary.losers}</span> losers
              </span>
              {embedded && simulated ? (
                <>
                  <span className="muted" aria-hidden="true">
                    ·
                  </span>
                  <span className="stream-status-text">
                    <span className={`dot ${paused ? "dot-warn" : "dot-ok"}`} aria-hidden="true" />
                    {paused ? "Stream paused" : "Simulated live stream"}
                  </span>
                </>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="chart-panel-controls">
          <SegmentedControl
            small
            aria-label="Position P&L metric"
            options={[
              { label: "P&L ($)", value: "pl" },
              { label: "Return (%)", value: "pct" },
            ]}
            value={metric}
            onValueChange={(value) => setMetric(value as PositionPnlMetric)}
          />
          {!compact && onTogglePause ? (
            <Button
              small
              outlined
              icon={paused ? "play" : "pause"}
              onClick={onTogglePause}
              aria-label={paused ? "Resume portfolio stream" : "Pause portfolio stream"}
            >
              {paused ? "Resume" : "Pause"}
            </Button>
          ) : null}
          {compact && !embedded ? (
            <Link to="/positions" className="chart-link">
              All positions
            </Link>
          ) : null}
        </div>
      </div>

      {!compact ? (
        <div className="strip pnl-summary-strip">
          <Figure
            lead
            label="Unrealized P&L"
            value={signedMoney(summary.totalUnrealizedPl)}
            tone={totalTone}
            note={signedPercent(summary.totalReturnPct)}
          />
          <Figure
            label="Market value"
            value={money(summary.totalValue)}
            note={
              summary.investedWeight > 0
                ? `${percent(summary.investedWeight)} of equity`
                : undefined
            }
          />
          <Figure label="Cost basis" value={money(summary.totalCost)} />
          <Figure
            label="Breadth"
            value={
              <span>
                <span className="gain">{summary.winners}</span>
                <span className="muted"> / </span>
                <span className="loss">{summary.losers}</span>
              </span>
            }
            note="gainers / losers"
          />
          {summary.best ? (
            <Figure
              label="Top contributor"
              value={summary.best.symbol}
              tone={tone(summary.best.unrealizedPl)}
              note={signedMoney(summary.best.unrealizedPl)}
            />
          ) : null}
          {summary.worst && summary.worst.symbol !== summary.best?.symbol ? (
            <Figure
              label="Largest drag"
              value={summary.worst.symbol}
              tone={tone(summary.worst.unrealizedPl)}
              note={signedMoney(summary.worst.unrealizedPl)}
            />
          ) : null}
        </div>
      ) : null}

      <div className={compact ? "pnl-grid-compact" : "pnl-grid"}>
        <div className="pnl-subchart">
          {!compact ? (
            <div className="pnl-subchart-head">
              <span className="figure-label">
                {metric === "pl" ? "Unrealized P&L by position" : "Return on cost by position"}
              </span>
              <span className="muted caption">Click any bar to inspect lots</span>
            </div>
          ) : null}
          <div
            className="recharts-stage"
            style={{ height: barHeight }}
            data-testid="position-pnl-chart"
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={barData}
                layout="vertical"
                margin={{ top: 6, right: 32, left: 4, bottom: 4 }}
              >
                <CartesianGrid
                  horizontal={false}
                  stroke={colors.rule}
                  strokeOpacity={dark ? 0.4 : 0.6}
                  strokeDasharray="3 3"
                />
                <XAxis
                  type="number"
                  tick={{
                    fill: colors.muted,
                    fontSize: 11,
                    fontFamily: "IBM Plex Mono, monospace",
                  }}
                  axisLine={{ stroke: colors.rule }}
                  tickLine={false}
                  tickFormatter={(value: number) => formatAxisSigned(value, metric)}
                />
                <YAxis
                  type="category"
                  dataKey="symbol"
                  width={68}
                  tick={{
                    fill: colors.ink,
                    fontSize: 12,
                    fontWeight: 500,
                    fontFamily: "IBM Plex Mono, monospace",
                  }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  content={<PositionTooltip />}
                  cursor={{
                    fill: dark ? "rgba(230, 224, 233, 0.06)" : "rgba(29, 27, 32, 0.05)",
                  }}
                />
                <ReferenceLine x={0} stroke={colors.muted} strokeOpacity={0.8} />
                <Bar
                  dataKey={metric === "pl" ? "unrealizedPl" : "gainPctDisplay"}
                  radius={[4, 4, 4, 4]}
                  maxBarSize={22}
                  isAnimationActive={false}
                  style={{ cursor: onSelectSymbol ? "pointer" : "default" }}
                  onClick={(entry) => {
                    const sym = (entry as { symbol?: string } | undefined)?.symbol;
                    if (sym && onSelectSymbol) onSelectSymbol(sym);
                  }}
                >
                  {barData.map((entry) => {
                    const val = metric === "pl" ? entry.unrealizedPl : entry.gainPctDisplay;
                    const fill = val >= 0 ? colors.gain : colors.loss;
                    const dimmed = selectedSymbol != null && selectedSymbol !== entry.symbol;
                    return <Cell key={entry.symbol} fill={fill} fillOpacity={dimmed ? 0.4 : 0.9} />;
                  })}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {!compact ? (
          <div className="pnl-subchart pnl-subchart-divider">
            <div className="pnl-subchart-head">
              <span className="figure-label">
                {rightTab === "intraday" ? "Intraday portfolio P&L" : "Portfolio allocation"}
              </span>
              <SegmentedControl
                small
                aria-label="Secondary portfolio chart"
                options={[
                  { label: "Intraday P&L", value: "intraday" },
                  { label: "Allocation", value: "allocation" },
                ]}
                value={rightTab}
                onValueChange={(value) => setRightTab(value as "intraday" | "allocation")}
              />
            </div>

            {rightTab === "intraday" ? (
              <div
                className="recharts-stage"
                style={{ height: barHeight }}
                data-testid="intraday-pnl-chart"
              >
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={intradayPnl} margin={{ top: 10, right: 10, left: 4, bottom: 4 }}>
                    <defs>
                      <linearGradient id={`intra-pnl-${gradId}`} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={colors.gain} stopOpacity={dark ? 0.3 : 0.22} />
                        <stop
                          offset={`${intradayZeroOffset * 100}%`}
                          stopColor={colors.gain}
                          stopOpacity={0.04}
                        />
                        <stop
                          offset={`${intradayZeroOffset * 100}%`}
                          stopColor={colors.loss}
                          stopOpacity={0.04}
                        />
                        <stop
                          offset="100%"
                          stopColor={colors.loss}
                          stopOpacity={dark ? 0.32 : 0.24}
                        />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      vertical={false}
                      stroke={colors.rule}
                      strokeOpacity={dark ? 0.4 : 0.6}
                      strokeDasharray="3 3"
                    />
                    <XAxis
                      dataKey="label"
                      tick={{
                        fill: colors.muted,
                        fontSize: 11,
                        fontFamily: "IBM Plex Mono, monospace",
                      }}
                      axisLine={{ stroke: colors.rule }}
                      tickLine={false}
                      minTickGap={36}
                    />
                    <YAxis
                      orientation="right"
                      width={58}
                      domain={["auto", "auto"]}
                      tick={{
                        fill: colors.muted,
                        fontSize: 11,
                        fontFamily: "IBM Plex Mono, monospace",
                      }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(value: number) => formatAxisSigned(value, "pl")}
                    />
                    <Tooltip
                      content={<IntradayPnlTooltip />}
                      cursor={{ stroke: colors.muted, strokeWidth: 1, strokeDasharray: "3 3" }}
                    />
                    <ReferenceLine y={0} stroke={colors.muted} strokeOpacity={0.75} />
                    <Area
                      type="monotone"
                      dataKey="pnl"
                      stroke={summary.totalUnrealizedPl >= 0 ? colors.gain : colors.loss}
                      strokeWidth={2}
                      fill={`url(#intra-pnl-${gradId})`}
                      isAnimationActive={false}
                      dot={false}
                      activeDot={{
                        r: 4,
                        strokeWidth: 2,
                        stroke: colors.panel,
                        fill: summary.totalUnrealizedPl >= 0 ? colors.gain : colors.loss,
                      }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div
                className="recharts-stage"
                style={{ height: barHeight }}
                data-testid="allocation-chart"
              >
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={allocationData}
                    layout="vertical"
                    margin={{ top: 6, right: 32, left: 4, bottom: 4 }}
                  >
                    <CartesianGrid
                      horizontal={false}
                      stroke={colors.rule}
                      strokeOpacity={dark ? 0.4 : 0.6}
                      strokeDasharray="3 3"
                    />
                    <XAxis
                      type="number"
                      tick={{
                        fill: colors.muted,
                        fontSize: 11,
                        fontFamily: "IBM Plex Mono, monospace",
                      }}
                      axisLine={{ stroke: colors.rule }}
                      tickLine={false}
                      tickFormatter={(value: number) => `${value.toFixed(0)}%`}
                    />
                    <YAxis
                      type="category"
                      dataKey="symbol"
                      width={68}
                      tick={{
                        fill: colors.ink,
                        fontSize: 12,
                        fontWeight: 500,
                        fontFamily: "IBM Plex Mono, monospace",
                      }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      content={<PositionTooltip />}
                      cursor={{
                        fill: dark ? "rgba(230, 224, 233, 0.06)" : "rgba(29, 27, 32, 0.05)",
                      }}
                    />
                    <Bar
                      dataKey="weightDisplay"
                      radius={[0, 4, 4, 0]}
                      maxBarSize={20}
                      isAnimationActive={false}
                      style={{ cursor: onSelectSymbol ? "pointer" : "default" }}
                      onClick={(entry) => {
                        const sym = (entry as { symbol?: string } | undefined)?.symbol;
                        if (sym && onSelectSymbol) onSelectSymbol(sym);
                      }}
                    >
                      {allocationData.map((entry) => (
                        <Cell
                          key={entry.symbol}
                          fill={colors.accent}
                          fillOpacity={
                            selectedSymbol != null && selectedSymbol !== entry.symbol ? 0.35 : 0.88
                          }
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        ) : null}
      </div>
    </Wrapper>
  );
}
