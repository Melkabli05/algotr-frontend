import { Button, SegmentedControl } from "@blueprintjs/core";
import * as echarts from "echarts/core";
import type { EChartsOption } from "echarts/types/dist/shared";
import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { money, percent, quantity, signedMoney, signedPercent, tone } from "../../format";
import { themePalette } from "../../shell/palette";
import { usePref } from "../../shell/prefs";
import { Chart } from "../Chart";
import { ChartCard } from "../ChartCard";
import { StateView } from "../StateView";
import {
  buildHeatmapData,
  type HeatmapGroupMode,
  type HeatmapLeafNode,
  type HeatmapSectorNode,
  heatmapCellStyle,
} from "./pnlHeatmap";
import type { PortfolioPnlSummary, PositionPnlItem, PositionPnlMetric } from "./portfolioMetrics";

interface PortfolioPnlHeatmapProps {
  items: PositionPnlItem[];
  summary: PortfolioPnlSummary;
  dark: boolean;
  simulated?: boolean;
  paused?: boolean;
  onTogglePause?: () => void;
  onSelectSymbol?: (symbol: string) => void;
}

function formatCompactSignedPl(value: number): string {
  const abs = Math.abs(value);
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(1)}k`;
  return `${sign}$${abs.toFixed(0)}`;
}

function isSectorNode(node: HeatmapSectorNode | HeatmapLeafNode): node is HeatmapSectorNode {
  return "children" in node && Array.isArray(node.children);
}

function useTreemapClick(
  containerRef: RefObject<HTMLDivElement | null>,
  onSelectSymbol?: (symbol: string) => void,
) {
  const cbRef = useRef(onSelectSymbol);
  cbRef.current = onSelectSymbol;

  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;

    let attached: echarts.ECharts | null = null;
    const handler = (params: unknown) => {
      const p = params as { data?: { symbol?: string } };
      const sym = p.data?.symbol;
      if (typeof sym === "string" && sym.length > 0) {
        cbRef.current?.(sym);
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

/**
 * Interactive ECharts Treemap P&L heatmap for Dashboard.
 * Area encodes market value (portfolio weight); diverging M3 color scale encodes return % or P&L $.
 */
export function PortfolioPnlHeatmap({
  items,
  summary,
  dark,
  paused = false,
  onTogglePause,
  onSelectSymbol,
}: PortfolioPnlHeatmapProps) {
  const [groupMode, setGroupMode] = usePref<HeatmapGroupMode>("heatmap-group-mode", "sector");
  const [metric, setMetric] = usePref<PositionPnlMetric>("heatmap-metric", "pct");
  const [activeSector, setActiveSector] = useState<string | null>(null);
  const chartWrapRef = useRef<HTMLDivElement>(null);

  useTreemapClick(chartWrapRef, onSelectSymbol);

  const heatmap = useMemo(
    () => buildHeatmapData(items, metric, groupMode, activeSector),
    [items, metric, groupMode, activeSector],
  );

  const effectiveSector =
    activeSector && heatmap.sectors.some((s) => s.sector === activeSector) ? activeSector : null;

  const colors = themePalette(dark);
  const totalTone = tone(summary.totalUnrealizedPl);

  const visibleLeaves = useMemo<HeatmapLeafNode[]>(() => {
    const out: HeatmapLeafNode[] = [];
    for (const node of heatmap.treeData) {
      if (isSectorNode(node)) {
        out.push(...node.children);
      } else {
        out.push(node);
      }
    }
    return out;
  }, [heatmap.treeData]);

  const option = useMemo<EChartsOption>(() => {
    const mapLeaf = (leaf: HeatmapLeafNode) => {
      const cell = heatmapCellStyle(leaf.metricValue, heatmap.scaleMax, dark);
      const primary =
        metric === "pct"
          ? signedPercent(leaf.gainPct, 1)
          : formatCompactSignedPl(leaf.unrealizedPl);
      return {
        name: leaf.symbol,
        value: leaf.size,
        symbol: leaf.symbol,
        sector: leaf.sector,
        weight: leaf.weight,
        unrealizedPl: leaf.unrealizedPl,
        gainPct: leaf.gainPct,
        qty: leaf.qty,
        price: leaf.price,
        avgEntry: leaf.avgEntry,
        itemStyle: {
          color: cell.fill,
          borderColor: cell.stroke,
          borderWidth: 1.5,
          borderRadius: 6,
        },
        label: {
          show: true,
          formatter: () => `${leaf.symbol}\n${primary}`,
          color: cell.textColor,
          fontFamily: '"IBM Plex Mono", ui-monospace, monospace',
          fontWeight: 600,
          fontSize: 12,
          lineHeight: 16,
        },
      };
    };

    const data = heatmap.treeData.map((node) => {
      if (isSectorNode(node)) {
        return {
          name: node.sector,
          value: node.size,
          itemStyle: {
            color: colors.panel,
            borderColor: colors.rule,
            borderWidth: 1,
            gapWidth: 2,
          },
          upperLabel: {
            show: true,
            height: 20,
            color: colors.muted,
            fontFamily: '"IBM Plex Sans", system-ui, sans-serif',
            fontSize: 11,
            backgroundColor: "transparent",
          },
          children: node.children.map(mapLeaf),
        };
      }
      return mapLeaf(node);
    });

    return {
      grid: { left: 0, right: 0, top: 0, bottom: 0 },
      tooltip: {
        trigger: "item",
        formatter: (params: unknown) => {
          const p = params as {
            data?: {
              symbol?: string;
              sector?: string;
              unrealizedPl?: number;
              gainPct?: number;
              value?: number;
              weight?: number;
              qty?: number;
              price?: number;
              avgEntry?: number;
              name?: string;
            };
          };
          const d = p.data;
          if (!d) return "";
          if (!d.symbol) {
            return `<strong>${d.name ?? ""}</strong>`;
          }
          return [
            `<div style="font-weight:600;margin-bottom:4px">${d.symbol} <span style="opacity:0.7;font-weight:400">· ${d.sector ?? ""}</span></div>`,
            `<div>Unrealized P&amp;L: <strong>${signedMoney(d.unrealizedPl)} (${signedPercent(d.gainPct)})</strong></div>`,
            `<div>Market value: ${money(d.value)} (${percent(d.weight)})</div>`,
            `<div>Position: ${quantity(d.qty)} @ ${money(d.price)}</div>`,
            `<div>Avg entry: ${money(d.avgEntry)}</div>`,
          ].join("");
        },
      },
      series: [
        {
          type: "treemap",
          width: "100%",
          height: "100%",
          roam: false,
          nodeClick: false,
          breadcrumb: { show: false },
          data,
          levels: [
            {
              itemStyle: {
                borderColor: colors.rule,
                borderWidth: 1,
                gapWidth: 2,
              },
            },
            {
              colorSaturation: [0.35, 0.7],
              itemStyle: {
                borderColor: colors.surface,
                borderWidth: 1.5,
                gapWidth: 2,
              },
            },
          ],
        },
      ],
    };
  }, [heatmap.treeData, heatmap.scaleMax, dark, metric, colors]);

  if (items.length === 0) {
    return (
      <ChartCard id="pnl-heatmap" title="Portfolio P&L heatmap" dataNature="historical">
        <StateView
          state="empty"
          icon="heat-grid"
          message="Sector and asset performance tiles will appear here once positions are open."
        />
      </ChartCard>
    );
  }

  const negScaleLabel =
    metric === "pct"
      ? `−${(heatmap.scaleMax * 100).toFixed(0)}%`
      : formatCompactSignedPl(-heatmap.scaleMax);
  const posScaleLabel =
    metric === "pct"
      ? `+${(heatmap.scaleMax * 100).toFixed(0)}%`
      : formatCompactSignedPl(heatmap.scaleMax);

  const controls = (
    <>
      <SegmentedControl
        small
        aria-label="Heatmap grouping"
        value={groupMode}
        onValueChange={(value) => {
          setGroupMode(value as HeatmapGroupMode);
          setActiveSector(null);
        }}
        options={[
          { label: "By sector", value: "sector" },
          { label: "By asset", value: "flat" },
        ]}
      />
      <SegmentedControl
        small
        aria-label="Heatmap color metric"
        value={metric}
        onValueChange={(value) => setMetric(value as PositionPnlMetric)}
        options={[
          { label: "Return (%)", value: "pct" },
          { label: "P&L ($)", value: "pl" },
        ]}
      />
      {onTogglePause ? (
        <Button
          small
          outlined
          icon={paused ? "play" : "pause"}
          onClick={onTogglePause}
          aria-label={paused ? "Resume heatmap stream" : "Pause heatmap stream"}
        >
          {paused ? "Resume" : "Pause"}
        </Button>
      ) : null}
    </>
  );

  return (
    <ChartCard
      id="pnl-heatmap"
      title="Portfolio P&L heatmap"
      dataNature={paused ? "historical" : "live"}
      controls={controls}
      legend={
        <div
          className="heatmap-legend"
          role="img"
          aria-label={`Heatmap color scale from ${negScaleLabel} to ${posScaleLabel}`}
        >
          <span className="num muted">{negScaleLabel}</span>
          <span className="heatmap-swatch heatmap-swatch-loss-hi" aria-hidden="true" />
          <span className="heatmap-swatch heatmap-swatch-loss-lo" aria-hidden="true" />
          <span className="heatmap-swatch heatmap-swatch-flat" aria-hidden="true" />
          <span className="heatmap-swatch heatmap-swatch-gain-lo" aria-hidden="true" />
          <span className="heatmap-swatch heatmap-swatch-gain-hi" aria-hidden="true" />
          <span className="num muted">{posScaleLabel}</span>
        </div>
      }
      footer={<span className="muted">Tile area = market value · Click any tile to inspect</span>}
    >
      <div className="stack-sm" data-testid="pnl-heatmap-panel">
        <div className="chart-kpi-inline">
          <span className={`num ${totalTone !== "flat" ? totalTone : ""}`}>
            {signedMoney(summary.totalUnrealizedPl)} ({signedPercent(summary.totalReturnPct)})
          </span>
          <span className="muted" aria-hidden="true">
            ·
          </span>
          <span className="muted num">
            {heatmap.sectors.length} sector{heatmap.sectors.length === 1 ? "" : "s"} ·{" "}
            {items.length} asset{items.length === 1 ? "" : "s"}
          </span>
        </div>

        <div className="heatmap-sector-bar" role="toolbar" aria-label="Filter heatmap by sector">
          <Button
            small
            outlined={effectiveSector !== null}
            intent={effectiveSector === null ? "primary" : "none"}
            active={effectiveSector === null}
            onClick={() => setActiveSector(null)}
          >
            All ({items.length})
          </Button>
          {heatmap.sectors.map((sec) => {
            const isSelected = effectiveSector === sec.sector;
            const secTone = tone(sec.unrealizedPl);
            return (
              <Button
                key={sec.sector}
                small
                outlined={!isSelected}
                intent={isSelected ? "primary" : "none"}
                active={isSelected}
                className="heatmap-sector-btn"
                onClick={() => setActiveSector(isSelected ? null : sec.sector)}
              >
                <span>{sec.sector}</span>
                <span className={`num ${!isSelected && secTone !== "flat" ? secTone : ""}`}>
                  {metric === "pct"
                    ? signedPercent(sec.returnPct, 1)
                    : formatCompactSignedPl(sec.unrealizedPl)}
                </span>
              </Button>
            );
          })}
        </div>

        <div ref={chartWrapRef} className="heatmap-stage" data-testid="pnl-heatmap-chart">
          <Chart
            option={option}
            height={290}
            label={`Portfolio P&L treemap heatmap across ${items.length} positions`}
          />
        </div>

        <section className="inline-actions" aria-label="Inspect heatmap positions">
          {visibleLeaves.map((leaf) => {
            const valTone = tone(leaf.unrealizedPl);
            return (
              <Button
                key={leaf.symbol}
                small
                minimal
                onClick={() => onSelectSymbol?.(leaf.symbol)}
                aria-label={`${leaf.symbol}, ${leaf.sector}, ${signedPercent(leaf.gainPct, 1)}, ${signedMoney(leaf.unrealizedPl)}, ${percent(leaf.weight, 1)} weight`}
              >
                <span className="num">{leaf.symbol}</span>{" "}
                <span className={`num ${valTone !== "flat" ? valTone : ""}`}>
                  {metric === "pct"
                    ? signedPercent(leaf.gainPct, 1)
                    : formatCompactSignedPl(leaf.unrealizedPl)}
                </span>
              </Button>
            );
          })}
        </section>
      </div>
    </ChartCard>
  );
}
