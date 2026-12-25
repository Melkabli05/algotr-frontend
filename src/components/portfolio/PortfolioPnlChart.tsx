import { Button, SegmentedControl } from "@blueprintjs/core";
import * as echarts from "echarts/core";
import type { EChartsOption } from "echarts/types/dist/shared";
import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { money, percent, quantity, signedMoney, signedPercent, tone } from "../../format";
import { themePalette } from "../../shell/palette";
import { Chart } from "../Chart";
import { ChartCard } from "../ChartCard";
import { Figure } from "../Figure";
import { StateView } from "../StateView";
import { StatusBadge } from "../StatusBadge";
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

function useEChartsClick(
  containerRef: RefObject<HTMLDivElement | null>,
  onClick: (symbol: string) => void,
) {
  const onClickRef = useRef(onClick);
  onClickRef.current = onClick;

  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;

    let attached: echarts.ECharts | null = null;
    const handler = (params: unknown) => {
      const p = params as { name?: string; data?: { symbol?: string } };
      const sym = p.data?.symbol ?? p.name;
      if (typeof sym === "string" && sym.length > 0) {
        onClickRef.current(sym);
      }
    };

    const bind = () => {
      const el = root.querySelector<HTMLElement>(".echarts-for-react");
      if (!el) return;
      const instance = echarts.getInstanceByDom(el);
      if (instance && instance !== attached) {
        attached?.off("click", handler);
        instance.on("click", handler);
        attached = instance;
      }
    };

    bind();
    const observer = new MutationObserver(() => bind());
    observer.observe(root, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      attached?.off("click", handler);
    };
  }, [containerRef]);
}

function formatPositionTooltipHtml(item: BarDatum): string {
  const asset = item.assetClass === "crypto" ? "Crypto" : "Equity";
  return [
    `<div style="font-weight:600;margin-bottom:4px">${item.symbol} <span style="opacity:0.7;font-weight:400">· ${asset}</span></div>`,
    `<div>Unrealized P&amp;L: <strong>${signedMoney(item.unrealizedPl)} (${signedPercent(item.gainPct)})</strong></div>`,
    `<div>Market value: ${money(item.value)} (${percent(item.weight)})</div>`,
    `<div>Position: ${quantity(item.qty)} @ ${money(item.price)}</div>`,
    `<div>Avg entry: ${money(item.avgEntry)}</div>`,
  ].join("");
}

export function PortfolioPnlChart({
  items,
  summary,
  intradayPnl = [],
  dark,
  paused = false,
  onTogglePause,
  onSelectSymbol,
  selectedSymbol = null,
  compact = false,
  embedded = false,
}: Props) {
  const [metric, setMetric] = useState<PositionPnlMetric>("pl");
  const [rightTab, setRightTab] = useState<"intraday" | "allocation">("intraday");
  const colors = themePalette(dark);
  const pnlChartWrapRef = useRef<HTMLDivElement>(null);
  const allocChartWrapRef = useRef<HTMLDivElement>(null);

  useEChartsClick(pnlChartWrapRef, (symbol) => {
    onSelectSymbol?.(symbol);
  });
  useEChartsClick(allocChartWrapRef, (symbol) => {
    onSelectSymbol?.(symbol);
  });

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

  const barHeight = Math.max(210, Math.min(340, barData.length * 34 + 36));
  const totalTone = tone(summary.totalUnrealizedPl);

  const pnlOption = useMemo<EChartsOption>(() => {
    const bySymbol = new Map(barData.map((d) => [d.symbol, d]));
    return {
      grid: { left: 8, right: 24, top: 8, bottom: 8, containLabel: true },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [params];
          const first = list[0] as { name?: string } | undefined;
          const item = first?.name ? bySymbol.get(first.name) : undefined;
          return item ? formatPositionTooltipHtml(item) : "";
        },
      },
      xAxis: {
        type: "value",
        axisLabel: {
          formatter: (val: number) => formatAxisSigned(val, metric),
        },
      },
      yAxis: {
        type: "category",
        inverse: true,
        data: barData.map((d) => d.symbol),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          color: colors.ink,
          fontWeight: 600,
          fontFamily: '"IBM Plex Mono", ui-monospace, monospace',
        },
      },
      series: [
        {
          type: "bar",
          barMaxWidth: 22,
          data: barData.map((entry) => {
            const val = metric === "pl" ? entry.unrealizedPl : entry.gainPctDisplay;
            const fill = val >= 0 ? colors.gain : colors.loss;
            const dimmed = selectedSymbol != null && selectedSymbol !== entry.symbol;
            return {
              value: val,
              symbol: entry.symbol,
              itemStyle: {
                color: fill,
                opacity: dimmed ? 0.4 : 0.9,
                borderRadius: 4,
              },
            };
          }),
          markLine: {
            silent: true,
            symbol: "none",
            lineStyle: { color: colors.muted, type: "solid", opacity: 0.7 },
            label: { show: false },
            data: [{ xAxis: 0 }],
          },
        },
      ],
    };
  }, [barData, metric, colors, selectedSymbol]);

  const intradayOption = useMemo<EChartsOption>(() => {
    const stroke = summary.totalUnrealizedPl >= 0 ? colors.gain : colors.loss;
    return {
      grid: { left: 8, right: 16, top: 12, bottom: 8, containLabel: true },
      tooltip: {
        trigger: "axis",
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [params];
          const first = list[0] as { dataIndex?: number } | undefined;
          const pt = first?.dataIndex != null ? intradayPnl[first.dataIndex] : undefined;
          if (!pt) return "";
          return [
            `<div style="font-weight:600;margin-bottom:4px">${pt.label}</div>`,
            `<div>Portfolio P&amp;L: <strong>${signedMoney(pt.pnl)}</strong></div>`,
            `<div>Return on cost: ${signedPercent(pt.pnlPct)}</div>`,
          ].join("");
        },
      },
      xAxis: {
        type: "category",
        data: intradayPnl.map((pt) => pt.label),
        axisTick: { show: false },
      },
      yAxis: {
        type: "value",
        position: "right",
        scale: true,
        axisLabel: {
          formatter: (val: number) => formatAxisSigned(val, "pl"),
        },
      },
      series: [
        {
          type: "line",
          smooth: false,
          showSymbol: false,
          lineStyle: { color: stroke, width: 2 },
          itemStyle: { color: stroke },
          areaStyle: {
            color: stroke,
            opacity: dark ? 0.18 : 0.14,
          },
          data: intradayPnl.map((pt) => pt.pnl),
          markLine: {
            silent: true,
            symbol: "none",
            lineStyle: { color: colors.muted, type: "solid", opacity: 0.7 },
            label: { show: false },
            data: [{ yAxis: 0 }],
          },
        },
      ],
    };
  }, [intradayPnl, summary.totalUnrealizedPl, colors, dark]);

  const allocationOption = useMemo<EChartsOption>(() => {
    const bySymbol = new Map(allocationData.map((d) => [d.symbol, d]));
    return {
      grid: { left: 8, right: 24, top: 8, bottom: 8, containLabel: true },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [params];
          const first = list[0] as { name?: string } | undefined;
          const item = first?.name ? bySymbol.get(first.name) : undefined;
          return item ? formatPositionTooltipHtml(item) : "";
        },
      },
      xAxis: {
        type: "value",
        axisLabel: {
          formatter: (val: number) => `${val.toFixed(0)}%`,
        },
      },
      yAxis: {
        type: "category",
        inverse: true,
        data: allocationData.map((d) => d.symbol),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          color: colors.ink,
          fontWeight: 600,
          fontFamily: '"IBM Plex Mono", ui-monospace, monospace',
        },
      },
      series: [
        {
          type: "bar",
          barMaxWidth: 20,
          data: allocationData.map((entry) => ({
            value: entry.weightDisplay,
            symbol: entry.symbol,
            itemStyle: {
              color: colors.accent,
              opacity: selectedSymbol != null && selectedSymbol !== entry.symbol ? 0.35 : 0.88,
              borderRadius: [0, 4, 4, 0],
            },
          })),
        },
      ],
    };
  }, [allocationData, colors, selectedSymbol]);

  if (items.length === 0) {
    if (embedded) {
      return (
        <StateView
          state="empty"
          icon="chart"
          message="No open positions. Real-time P&L and exposure breakdowns appear here when positions are held."
        />
      );
    }
    return (
      <ChartCard id="portfolio-pnl" title="Portfolio P&L" dataNature="historical">
        <StateView
          state="empty"
          icon="chart"
          message="No open positions. Real-time P&L and exposure breakdowns appear here when positions are held."
        />
      </ChartCard>
    );
  }

  const controls = (
    <>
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
    </>
  );

  const body = (
    <>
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
          <StatusBadge kind="dataNature" value={paused ? "historical" : "live"} compact />
        </div>
      ) : (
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
      )}

      <div className={compact ? "pnl-grid-compact" : "pnl-grid"}>
        <div className="pnl-subchart">
          {!compact ? (
            <div className="pnl-subchart-head">
              <span className="figure-label">
                {metric === "pl" ? "Unrealized P&L by position" : "Return on cost by position"}
              </span>
              <span className="muted caption">Click any bar or ticker to inspect lots</span>
            </div>
          ) : null}
          <div ref={pnlChartWrapRef} data-testid="position-pnl-chart">
            <Chart
              option={pnlOption}
              height={barHeight}
              label={
                metric === "pl"
                  ? "Unrealized P&L by position horizontal bar chart"
                  : "Return percentage by position horizontal bar chart"
              }
            />
          </div>
          {onSelectSymbol ? (
            <section className="inline-actions mt-2" aria-label="Inspect position by symbol">
              {barData.map((entry) => (
                <Button
                  key={entry.symbol}
                  small
                  minimal
                  active={selectedSymbol === entry.symbol}
                  aria-pressed={selectedSymbol === entry.symbol}
                  onClick={() => onSelectSymbol(entry.symbol)}
                >
                  <span className="num">{entry.symbol}</span>{" "}
                  <span className={`num ${tone(entry.unrealizedPl)}`}>
                    {metric === "pl"
                      ? signedMoney(entry.unrealizedPl)
                      : signedPercent(entry.gainPct, 1)}
                  </span>
                </Button>
              ))}
            </section>
          ) : null}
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
              <div data-testid="intraday-pnl-chart">
                {intradayPnl.length >= 2 ? (
                  <Chart
                    option={intradayOption}
                    height={barHeight}
                    label="Intraday portfolio P&L area chart"
                  />
                ) : (
                  <StateView
                    state="empty"
                    icon="pulse"
                    message={
                      intradayPnl.length === 1
                        ? "Initial session mark recorded; waiting for live quote updates to trace intraday P&L."
                        : "No intraday session P&L ticks recorded yet."
                    }
                  />
                )}
              </div>
            ) : (
              <div ref={allocChartWrapRef} data-testid="allocation-chart">
                <Chart
                  option={allocationOption}
                  height={barHeight}
                  label="Portfolio allocation by position horizontal bar chart"
                />
              </div>
            )}
          </div>
        ) : null}
      </div>
    </>
  );

  if (embedded) {
    return (
      <div className="stack-sm" data-testid="portfolio-pnl-panel">
        <div className="chart-panel-head" style={{ marginBottom: 4 }}>
          <div className="chart-panel-title-block" />
          <div className="chart-panel-controls">{controls}</div>
        </div>
        {body}
      </div>
    );
  }

  return (
    <ChartCard
      id="portfolio-pnl"
      title={compact ? "Portfolio P&L breakdown" : "Portfolio P&L & exposure"}
      dataNature={paused ? "historical" : "live"}
      controls={controls}
    >
      <div data-testid="portfolio-pnl-panel">{body}</div>
    </ChartCard>
  );
}
