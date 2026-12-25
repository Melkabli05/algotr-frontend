import { Button, SegmentedControl } from "@blueprintjs/core";
import { useMemo, useState } from "react";
import { ResponsiveContainer, Tooltip, Treemap } from "recharts";
import { money, percent, quantity, signedMoney, signedPercent, tone } from "../../format";
import { themePalette } from "../../shell/palette";
import { usePref } from "../../shell/prefs";
import {
  buildHeatmapData,
  type HeatmapGroupMode,
  type HeatmapLeafNode,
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

interface TreemapCellProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  depth?: number;
  symbol?: string;
  sector?: string;
  weight?: number;
  unrealizedPl?: number;
  gainPct?: number;
  metricValue?: number;
  children?: readonly unknown[] | null;
}

function formatCompactSignedPl(value: number): string {
  const abs = Math.abs(value);
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(1)}k`;
  return `${sign}$${abs.toFixed(0)}`;
}

function HeatmapTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: { payload?: Partial<HeatmapLeafNode> }[];
}) {
  const item = payload?.[0]?.payload;
  if (!active || !item?.symbol) return null;
  const pl = item.unrealizedPl ?? 0;
  const gainPct = item.gainPct ?? 0;
  const plTone = tone(pl);

  return (
    <div className="m3-chart-tooltip">
      <div className="m3-chart-tooltip-time">
        <strong>{item.symbol}</strong>
        {item.sector ? <span className="muted"> · {item.sector}</span> : null}
      </div>
      <div className="m3-chart-tooltip-row">
        <span className="muted">Unrealized P&amp;L</span>
        <strong className={`num ${plTone !== "flat" ? plTone : ""}`}>
          {signedMoney(pl)} ({signedPercent(gainPct)})
        </strong>
      </div>
      <div className="m3-chart-tooltip-row">
        <span className="muted">Market value</span>
        <span className="num">
          {money(item.value)} ({percent(item.weight)})
        </span>
      </div>
      <div className="m3-chart-tooltip-row">
        <span className="muted">Position</span>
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

/**
 * Interactive real-time Recharts Treemap P&L heatmap for Dashboard.
 * Area encodes market value (portfolio weight); diverging M3 color scale encodes return % or P&L $.
 */
export function PortfolioPnlHeatmap({
  items,
  summary,
  dark,
  simulated = false,
  paused = false,
  onTogglePause,
  onSelectSymbol,
}: PortfolioPnlHeatmapProps) {
  const [groupMode, setGroupMode] = usePref<HeatmapGroupMode>("heatmap-group-mode", "sector");
  const [metric, setMetric] = usePref<PositionPnlMetric>("heatmap-metric", "pct");
  const [activeSector, setActiveSector] = useState<string | null>(null);
  const [hoveredSymbol, setHoveredSymbol] = useState<string | null>(null);

  const heatmap = useMemo(
    () => buildHeatmapData(items, metric, groupMode, activeSector),
    [items, metric, groupMode, activeSector],
  );

  const effectiveSector =
    activeSector && heatmap.sectors.some((s) => s.sector === activeSector) ? activeSector : null;

  const totalTone = tone(summary.totalUnrealizedPl);

  const renderTile = (props: TreemapCellProps) => {
    const x = props.x ?? 0;
    const y = props.y ?? 0;
    const width = props.width ?? 0;
    const height = props.height ?? 0;
    const isGroup = Array.isArray(props.children) && props.children.length > 0;

    if (width <= 2 || height <= 2) return <g />;

    if (isGroup) {
      return (
        <g>
          <rect
            x={x}
            y={y}
            width={width}
            height={height}
            fill="none"
            stroke={dark ? "rgba(230, 224, 233, 0.16)" : "rgba(29, 27, 32, 0.14)"}
            strokeWidth={1}
          />
        </g>
      );
    }

    const symbol = props.symbol;
    if (!symbol) return <g />;

    const metricVal = props.metricValue ?? 0;
    const gainPct = props.gainPct ?? 0;
    const unrealizedPl = props.unrealizedPl ?? 0;
    const weight = props.weight ?? 0;
    const sector = props.sector ?? "";

    const palette = heatmapCellStyle(metricVal, heatmap.scaleMax, dark);
    const hovered = hoveredSymbol === symbol;
    const inset = 1.5;
    const rw = Math.max(0, width - inset * 2);
    const rh = Math.max(0, height - inset * 2);
    const cx = x + width / 2;
    const cy = y + height / 2;

    const primaryText =
      metric === "pct" ? signedPercent(gainPct, 1) : formatCompactSignedPl(unrealizedPl);
    const secondaryText =
      metric === "pct" ? formatCompactSignedPl(unrealizedPl) : signedPercent(gainPct, 1);

    const showFull = rw >= 104 && rh >= 74;
    const showMedium = !showFull && rw >= 48 && rh >= 42;
    const showTickerOnly = !showFull && !showMedium && rw >= 34 && rh >= 22;
    const narrowMedium = showMedium && rw < 68;
    const topLeftLabel = rw >= 142 ? `${sector} · ${percent(weight, 1)}` : `${percent(weight, 1)}`;

    const handleActivate = () => {
      setHoveredSymbol(null);
      if (onSelectSymbol) onSelectSymbol(symbol);
    };

    return (
      // biome-ignore lint/a11y/useSemanticElements: SVG <g> cannot be an HTML <button>; role="button" is standard SVG a11y
      <g
        role="button"
        tabIndex={onSelectSymbol ? 0 : -1}
        aria-disabled={!onSelectSymbol || undefined}
        aria-label={`${symbol}, ${sector}, ${signedPercent(gainPct, 1)}, ${signedMoney(unrealizedPl)}, ${percent(weight, 1)} weight`}
        className="heatmap-tile"
        style={{ cursor: onSelectSymbol ? "pointer" : "default" }}
        onClick={handleActivate}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            handleActivate();
          }
        }}
        onMouseEnter={() => setHoveredSymbol(symbol)}
        onMouseLeave={() => setHoveredSymbol((prev) => (prev === symbol ? null : prev))}
      >
        <rect
          x={x + inset}
          y={y + inset}
          width={rw}
          height={rh}
          rx={6}
          ry={6}
          fill={palette.fill}
          stroke={hovered ? themePalette(dark).accent : palette.stroke}
          strokeWidth={hovered ? 2 : 1}
        />
        {showFull ? (
          <>
            <text
              x={x + 10}
              y={y + 18}
              fill={palette.mutedTextColor}
              fontSize={10}
              fontFamily="IBM Plex Sans, sans-serif"
              style={{ pointerEvents: "none" }}
            >
              {topLeftLabel}
            </text>
            <text
              x={cx}
              y={cy - 2}
              textAnchor="middle"
              dominantBaseline="central"
              fill={palette.textColor}
              fontSize={14}
              fontWeight={600}
              fontFamily="IBM Plex Mono, monospace"
              style={{ pointerEvents: "none" }}
            >
              {symbol}
            </text>
            <text
              x={cx}
              y={cy + 16}
              textAnchor="middle"
              dominantBaseline="central"
              fill={palette.textColor}
              fontSize={12}
              fontWeight={500}
              fontFamily="IBM Plex Mono, monospace"
              style={{ pointerEvents: "none" }}
            >
              {primaryText}
            </text>
            {rh >= 94 ? (
              <text
                x={cx}
                y={cy + 32}
                textAnchor="middle"
                dominantBaseline="central"
                fill={palette.mutedTextColor}
                fontSize={11}
                fontFamily="IBM Plex Mono, monospace"
                style={{ pointerEvents: "none" }}
              >
                {secondaryText}
              </text>
            ) : null}
          </>
        ) : showMedium ? (
          <>
            <text
              x={cx}
              y={cy - 7}
              textAnchor="middle"
              dominantBaseline="central"
              fill={palette.textColor}
              fontSize={narrowMedium ? 11 : 12}
              fontWeight={600}
              fontFamily="IBM Plex Mono, monospace"
              style={{ pointerEvents: "none" }}
            >
              {symbol}
            </text>
            <text
              x={cx}
              y={cy + 9}
              textAnchor="middle"
              dominantBaseline="central"
              fill={palette.mutedTextColor}
              fontSize={narrowMedium ? 10 : 11}
              fontFamily="IBM Plex Mono, monospace"
              style={{ pointerEvents: "none" }}
            >
              {primaryText}
            </text>
          </>
        ) : showTickerOnly ? (
          <text
            x={cx}
            y={cy}
            textAnchor="middle"
            dominantBaseline="central"
            fill={palette.textColor}
            fontSize={10}
            fontWeight={600}
            fontFamily="IBM Plex Mono, monospace"
            style={{ pointerEvents: "none" }}
          >
            {symbol}
          </text>
        ) : null}
      </g>
    );
  };

  if (items.length === 0) {
    return (
      <section className="panel stack-sm" aria-labelledby="pnl-heatmap-title">
        <h2 className="panel-title m-0" id="pnl-heatmap-title">
          Portfolio P&amp;L heatmap
        </h2>
        <p className="muted m-0">
          Sector and asset performance tiles will appear here once positions are open.
        </p>
      </section>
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

  return (
    <section
      className="panel stack-sm"
      aria-labelledby="pnl-heatmap-title"
      data-testid="pnl-heatmap-panel"
    >
      <div className="chart-panel-head">
        <div className="chart-panel-title-block">
          <div className="chart-panel-title-row">
            <h2 className="panel-title m-0" id="pnl-heatmap-title">
              Portfolio P&amp;L heatmap
            </h2>
            {simulated ? (
              <span className="stream-status-text">
                <span className={`dot ${paused ? "dot-warn" : "dot-ok"}`} aria-hidden="true" />
                {paused ? "Stream paused" : "Simulated live stream"}
              </span>
            ) : null}
          </div>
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
        </div>

        <div className="chart-panel-controls">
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
        </div>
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

      <div className="recharts-stage heatmap-stage" data-testid="pnl-heatmap-chart">
        <ResponsiveContainer width="100%" height="100%">
          <Treemap
            data={heatmap.treeData}
            dataKey="size"
            nameKey="name"
            aspectRatio={16 / 9}
            isAnimationActive={false}
            content={renderTile}
          >
            <Tooltip content={<HeatmapTooltip />} />
          </Treemap>
        </ResponsiveContainer>
      </div>

      <div className="heatmap-footer">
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
        <span className="muted">Tile area = market value · Click any tile to inspect</span>
      </div>
    </section>
  );
}
