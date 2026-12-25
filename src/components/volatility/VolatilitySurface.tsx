import { Button, InputGroup, SegmentedControl } from "@blueprintjs/core";
import { drag, line, select } from "d3";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { money } from "../../format";
import { normalizeSymbol } from "../../forms/validation";
import { themePalette } from "../../shell/palette";
import { usePref } from "../../shell/prefs";
import {
  buildSurfaceMesh,
  buildVolSurface,
  type Camera3D,
  createVolColorScale,
  type OptionSideFilter,
  projectPoint3D,
  type SurfaceQuad,
  TENOR_SPECS,
  type VolRegime,
} from "./volSurfaceModel";

interface VolatilitySurfaceProps {
  symbol: string;
  spot?: number | null;
  dark: boolean;
  onSymbolChange?: (symbol: string) => void;
}

type SliceMode = "skew" | "term";

const CAMERA_PRESETS: Record<"iso" | "skew" | "term", Camera3D> = {
  iso: { azimuthDeg: 38, elevationDeg: 28 },
  skew: { azimuthDeg: 6, elevationDeg: 18 },
  term: { azimuthDeg: 82, elevationDeg: 20 },
};

const QUICK_SYMBOLS = ["SPUS", "NVDA", "MSFT", "AAPL", "BTC/USD", "ETH/USD"] as const;

const VIEWBOX_W = 620;
const VIEWBOX_H = 340;

function formatIv(v: number, digits = 1): string {
  return `${(v * 100).toFixed(digits)}%`;
}

function formatVolPts(v: number): string {
  const pts = v * 100;
  const sign = pts > 0.05 ? "+" : pts < -0.05 ? "−" : "";
  return `${sign}${Math.abs(pts).toFixed(1)} pts`;
}

function formatStrikeShort(strike: number): string {
  if (strike >= 10000) return `$${(strike / 1000).toFixed(0)}k`;
  if (strike >= 1000) return `$${(strike / 1000).toFixed(1)}k`;
  return `$${strike}`;
}

interface SkewChartDatum {
  moneynessLabel: string;
  strike: number;
  selectedIv: number;
  compareIv: number;
  delta: number;
}

interface TermChartDatum {
  tenor: string;
  atmIv: number;
  putWingIv: number;
  callWingIv: number;
}

function SkewTooltip({
  active,
  payload,
  selectedLabel,
  compareLabel,
}: {
  active?: boolean;
  payload?: { payload?: SkewChartDatum }[];
  selectedLabel: string;
  compareLabel: string;
}) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  return (
    <div className="m3-chart-tooltip">
      <div className="m3-chart-tooltip-time">
        <strong>{formatStrikeShort(row.strike)}</strong>{" "}
        <span className="muted">({row.moneynessLabel} spot)</span>
      </div>
      <div className="m3-chart-tooltip-row">
        <span className="muted">{selectedLabel} IV</span>
        <strong className="num">{row.selectedIv.toFixed(1)}%</strong>
      </div>
      <div className="m3-chart-tooltip-row">
        <span className="muted">{compareLabel} IV</span>
        <span className="num">{row.compareIv.toFixed(1)}%</span>
      </div>
      <div className="m3-chart-tooltip-row">
        <span className="muted">Approx Δ</span>
        <span className="num">{row.delta.toFixed(2)}</span>
      </div>
    </div>
  );
}

function TermTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: { payload?: TermChartDatum }[];
}) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  return (
    <div className="m3-chart-tooltip">
      <div className="m3-chart-tooltip-time">
        <strong>{row.tenor} expiry</strong>
      </div>
      <div className="m3-chart-tooltip-row">
        <span className="muted">ATM (100%)</span>
        <strong className="num">{row.atmIv.toFixed(1)}%</strong>
      </div>
      <div className="m3-chart-tooltip-row">
        <span className="muted">91% Put wing</span>
        <span className="num">{row.putWingIv.toFixed(1)}%</span>
      </div>
      <div className="m3-chart-tooltip-row">
        <span className="muted">109% Call wing</span>
        <span className="num">{row.callWingIv.toFixed(1)}%</span>
      </div>
    </div>
  );
}

/**
 * Interactive 3D Implied Volatility Surface (D3 perspective mesh + drag-to-orbit)
 * paired with a synchronized Recharts 2D Skew Smile & Term Structure analyzer.
 */
export function VolatilitySurface({ symbol, spot, dark, onSymbolChange }: VolatilitySurfaceProps) {
  const [regime, setRegime] = usePref<VolRegime>("vol-surface-regime", "base");
  const [side, setSide] = usePref<OptionSideFilter>("vol-surface-side", "mid");
  const [sliceMode, setSliceMode] = usePref<SliceMode>("vol-surface-slice", "skew");
  const [selectedTenorIdx, setSelectedTenorIdx] = useState(2); // 30D default
  const [camera, setCamera] = useState<Camera3D>(CAMERA_PRESETS.iso);
  const [hoveredQuadId, setHoveredQuadId] = useState<string | null>(null);
  const [pointerPos, setPointerPos] = useState<{ x: number; y: number } | null>(null);
  const [typedSymbol, setTypedSymbol] = useState(symbol);

  useEffect(() => {
    setTypedSymbol(symbol);
  }, [symbol]);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const isDraggingRef = useRef(false);

  // Wire D3 pointer drag behavior to smoothly orbit camera azimuth & elevation
  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;

    const dragBehavior = drag<SVGSVGElement, unknown>()
      .on("start", () => {
        isDraggingRef.current = false;
      })
      .on("drag", (event) => {
        if (Math.abs(event.dx) > 0.5 || Math.abs(event.dy) > 0.5) {
          isDraggingRef.current = true;
          setHoveredQuadId(null);
        }
        setCamera((prev) => ({
          azimuthDeg: prev.azimuthDeg + event.dx * 0.45,
          elevationDeg: Math.max(8, Math.min(72, prev.elevationDeg + event.dy * 0.35)),
        }));
      });

    const selection = select(svgEl);
    selection.call(dragBehavior);
    return () => {
      selection.on(".drag", null);
    };
  }, []);

  const surface = useMemo(
    () => buildVolSurface(symbol, { spot, regime, side }),
    [symbol, spot, regime, side],
  );

  const mesh = useMemo(
    () => buildSurfaceMesh(surface, camera, { width: VIEWBOX_W, height: VIEWBOX_H }),
    [surface, camera],
  );

  const colorScale = useMemo(
    () => createVolColorScale(mesh.ivMin, mesh.ivMax, dark),
    [mesh.ivMin, mesh.ivMax, dark],
  );

  const quadMap = useMemo(() => {
    const map = new Map<string, SurfaceQuad>();
    for (const q of mesh.quads) map.set(q.id, q);
    return map;
  }, [mesh.quads]);

  const hoveredQuad = hoveredQuadId ? (quadMap.get(hoveredQuadId) ?? null) : null;

  // Build 3D floor gridlines, Z-axis ticks, selected expiry highlight curve & ATM ridge via D3 line()
  const pathGen = useMemo(() => line<[number, number]>(), []);

  const geometry3D = useMemo(() => {
    const vp = { width: VIEWBOX_W, height: VIEWBOX_H };
    const project = (x: number, y: number, z: number) => projectPoint3D(x, y, z, camera, vp);

    const floorLines: { key: string; d: string }[] = [];
    // Lines along strike axis (constant tenor)
    for (let ti = 0; ti < surface.tenors.length; ti += 1) {
      const ny = (ti / (surface.tenors.length - 1)) * 2 - 1;
      const a = project(-1, ny, 0);
      const b = project(1, ny, 0);
      const d = pathGen([
        [a.x, a.y],
        [b.x, b.y],
      ]);
      if (d) floorLines.push({ key: `t-${ti}`, d });
    }
    // Lines along tenor axis (constant strike, every 2nd strike)
    for (let si = 0; si < surface.moneynessGrid.length; si += 2) {
      const nx = (si / (surface.moneynessGrid.length - 1)) * 2 - 1;
      const a = project(nx, -1, 0);
      const b = project(nx, 1, 0);
      const d = pathGen([
        [a.x, a.y],
        [b.x, b.y],
      ]);
      if (d) floorLines.push({ key: `s-${si}`, d });
    }

    // Z-axis spine at (-1, +1) — far-left outer silhouette edge so surface never occludes IV ticks
    const zBase = project(-1, 1, 0);
    const zTop = project(-1, 1, 1);
    const zTicks = [0, 0.5, 1].map((frac) => {
      const p = project(-1, 1, frac);
      const ivVal = mesh.ivMin + frac * (mesh.ivMax - mesh.ivMin);
      return { x: p.x, y: p.y, label: formatIv(ivVal, 0) };
    });

    // Strike axis labels along front edge (y = +1, z = 0)
    const strikeLabelIndices = [0, 3, 6, 9, 12];
    const strikeLabels = strikeLabelIndices.map((si) => {
      const nx = (si / (surface.moneynessGrid.length - 1)) * 2 - 1;
      const p = project(nx, 1.12, 0);
      const m = surface.moneynessGrid[si] ?? 1;
      return {
        key: si,
        x: p.x,
        y: p.y,
        label: m === 1 ? "ATM" : `${Math.round(m * 100)}%`,
      };
    });

    // Tenor axis labels along right edge (x = +1, z = 0)
    const tenorLabelIndices = [0, 2, 4, 6];
    const tenorLabels = tenorLabelIndices.map((ti) => {
      const ny = (ti / (surface.tenors.length - 1)) * 2 - 1;
      const p = project(1.13, ny, 0);
      return {
        key: ti,
        x: p.x,
        y: p.y,
        label: surface.tenors[ti]?.label ?? "",
      };
    });

    // Selected expiry 3D curve across all strikes
    const slicePts = (mesh.projectedGrid[selectedTenorIdx] ?? []).map((p): [number, number] => [
      p.x,
      p.y,
    ]);
    const selectedSlicePath = pathGen(slicePts) ?? "";

    // ATM ridge 3D curve across all tenors (strikeIndex 6 = 100%)
    const atmPts = mesh.projectedGrid
      .map((row) => row[6])
      .filter((p): p is NonNullable<typeof p> => p != null)
      .map((p): [number, number] => [p.x, p.y]);
    const atmRidgePath = pathGen(atmPts) ?? "";

    return {
      floorLines,
      zSpine: pathGen([
        [zBase.x, zBase.y],
        [zTop.x, zTop.y],
      ]),
      zTicks,
      strikeLabels,
      tenorLabels,
      selectedSlicePath,
      atmRidgePath,
    };
  }, [camera, mesh, pathGen, selectedTenorIdx, surface]);

  // Synchronized Recharts 2D datasets
  const compareTenorIdx = selectedTenorIdx === 5 ? 2 : 5; // Compare against 180D (or 30D when 180D is selected)
  const selectedTenor = surface.tenors[selectedTenorIdx] ?? {
    id: "30D",
    label: "30D",
    days: 30,
    years: 30 / 365,
  };
  const compareTenor = surface.tenors[compareTenorIdx] ?? {
    id: "180D",
    label: "180D",
    days: 180,
    years: 180 / 365,
  };

  const skewChartData = useMemo<SkewChartDatum[]>(() => {
    const selRow = surface.grid[selectedTenorIdx] ?? [];
    const cmpRow = surface.grid[compareTenorIdx] ?? [];
    return surface.moneynessGrid.map((m, si) => {
      const selPt = selRow[si];
      const cmpPt = cmpRow[si];
      return {
        moneynessLabel: m === 1 ? "100%" : `${Math.round(m * 100)}%`,
        strike: selPt?.strike ?? 0,
        selectedIv: Number(((selPt?.iv ?? 0) * 100).toFixed(2)),
        compareIv: Number(((cmpPt?.iv ?? 0) * 100).toFixed(2)),
        delta: selPt?.delta ?? 0,
      };
    });
  }, [compareTenorIdx, selectedTenorIdx, surface]);

  const termChartData = useMemo<TermChartDatum[]>(() => {
    return surface.tenors.map((tenor, ti) => {
      const row = surface.grid[ti] ?? [];
      return {
        tenor: tenor.label,
        atmIv: Number(((row[6]?.iv ?? 0) * 100).toFixed(2)),
        putWingIv: Number(((row[3]?.iv ?? 0) * 100).toFixed(2)),
        callWingIv: Number(((row[9]?.iv ?? 0) * 100).toFixed(2)),
      };
    });
  }, [surface]);

  const skewDirection =
    surface.summary.riskReversal25d > 0.01
      ? "Put skew"
      : surface.summary.riskReversal25d < -0.01
        ? "Call skew"
        : "Balanced";

  const termStructureState =
    surface.summary.termSlope > 0.004
      ? "Contango"
      : surface.summary.termSlope < -0.004
        ? "Backwardation"
        : "Flat";

  const palette = themePalette(dark);
  const axisColor = dark ? "rgba(227, 232, 236, 0.56)" : "rgba(23, 28, 31, 0.62)";
  const gridColor = dark ? "rgba(227, 232, 236, 0.14)" : "rgba(23, 28, 31, 0.12)";
  const accentStroke = palette.accent;
  const secondaryStroke = dark ? "#93a3b8" : "#64748b";
  const putStroke = palette.loss;
  const callStroke = palette.gain;

  const handleSvgMouseMove = (event: React.MouseEvent<SVGSVGElement>) => {
    const target = (event.target as Element | null)?.closest("[data-quad-id]");
    const id = target?.getAttribute("data-quad-id") ?? null;
    setHoveredQuadId(id);
    if (id && stageRef.current) {
      const rect = stageRef.current.getBoundingClientRect();
      setPointerPos({
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      });
    }
  };

  const handleSvgClick = (event: React.MouseEvent<SVGSVGElement>) => {
    if (isDraggingRef.current) {
      isDraggingRef.current = false;
      return;
    }
    const target = (event.target as Element | null)?.closest("[data-tenor-idx]");
    const raw = target?.getAttribute("data-tenor-idx");
    if (raw != null) {
      const idx = Number(raw);
      if (Number.isInteger(idx) && idx >= 0 && idx < surface.tenors.length) {
        setSelectedTenorIdx(idx);
      }
    }
  };

  const handleSvgKeyDown = (event: React.KeyboardEvent<SVGSVGElement>) => {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      setCamera((c) => ({ ...c, azimuthDeg: c.azimuthDeg - 10 }));
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      setCamera((c) => ({ ...c, azimuthDeg: c.azimuthDeg + 10 }));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setCamera((c) => ({ ...c, elevationDeg: Math.min(72, c.elevationDeg + 6) }));
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      setCamera((c) => ({ ...c, elevationDeg: Math.max(8, c.elevationDeg - 6) }));
    } else if (event.key === "r" || event.key === "R") {
      setCamera(CAMERA_PRESETS.iso);
    }
  };

  const tooltipLeft = pointerPos ? Math.min(Math.max(12, pointerPos.x + 14), 380) : 12;
  const tooltipTop = pointerPos ? Math.max(12, pointerPos.y - 96) : 12;

  return (
    <section
      className="panel stack-sm"
      aria-labelledby="vol-surface-title"
      data-testid="vol-surface-panel"
    >
      <div className="chart-panel-head">
        <div className="chart-panel-title-block">
          <div className="chart-panel-title-row">
            <h2 className="panel-title m-0" id="vol-surface-title">
              3D volatility surface
            </h2>
            <span className="muted num">
              {surface.symbol} · Spot {money(surface.spot)} · Model surface
            </span>
          </div>
          <div className="vol-kpi-strip">
            <span>
              <span className="muted">30D ATM</span>{" "}
              <strong className="num">{formatIv(surface.summary.atm30d)}</strong>
            </span>
            <span className="muted" aria-hidden="true">
              ·
            </span>
            <span>
              <span className="muted">25Δ Skew</span>{" "}
              <strong className="num">{formatVolPts(surface.summary.riskReversal25d)}</strong>{" "}
              <span className="muted">({skewDirection})</span>
            </span>
            <span className="muted" aria-hidden="true">
              ·
            </span>
            <span>
              <span className="muted">25Δ Wings</span>{" "}
              <strong className="num">{formatVolPts(surface.summary.butterfly25d)}</strong>
            </span>
            <span className="muted" aria-hidden="true">
              ·
            </span>
            <span>
              <span className="muted">Term 180D−30D</span>{" "}
              <strong className="num">{formatVolPts(surface.summary.termSlope)}</strong>{" "}
              <span className="muted">({termStructureState})</span>
            </span>
          </div>
        </div>

        <div className="chart-panel-controls">
          <SegmentedControl
            small
            aria-label="Volatility regime"
            value={regime}
            onValueChange={(v) => setRegime(v as VolRegime)}
            options={[
              { label: "Base", value: "base" },
              { label: "Stress", value: "stress" },
              { label: "Event", value: "event" },
              { label: "Calm", value: "calm" },
            ]}
          />
          <SegmentedControl
            small
            aria-label="Option side"
            value={side}
            onValueChange={(v) => setSide(v as OptionSideFilter)}
            options={[
              { label: "Mid", value: "mid" },
              { label: "Calls", value: "calls" },
              { label: "Puts", value: "puts" },
            ]}
          />
        </div>
      </div>

      {onSymbolChange ? (
        <div className="vol-symbol-bar">
          <div className="vol-symbol-presets" role="toolbar" aria-label="Quick volatility symbols">
            {QUICK_SYMBOLS.map((sym) => {
              const active = sym.toUpperCase() === surface.symbol;
              return (
                <Button
                  key={sym}
                  small
                  outlined={!active}
                  intent={active ? "primary" : "none"}
                  active={active}
                  onClick={() => onSymbolChange(sym)}
                >
                  {sym}
                </Button>
              );
            })}
          </div>
          <form
            className="vol-symbol-form"
            onSubmit={(event) => {
              event.preventDefault();
              const clean = normalizeSymbol(typedSymbol);
              if (clean) onSymbolChange(clean);
            }}
          >
            <InputGroup
              small
              leftIcon="search"
              placeholder="Ticker (e.g. QQQ)"
              aria-label="Volatility surface symbol"
              value={typedSymbol}
              onValueChange={setTypedSymbol}
            />
          </form>
        </div>
      ) : null}

      <div className="vol-surface-grid">
        <div className="vol-3d-col">
          <div className="vol-subbar">
            <span className="muted">Strike × Expiry × Implied Vol</span>
            <div className="vol-camera-controls" role="toolbar" aria-label="3D camera presets">
              <Button
                small
                minimal
                onClick={() => setCamera(CAMERA_PRESETS.iso)}
                aria-label="Isometric view"
              >
                Iso
              </Button>
              <Button
                small
                minimal
                onClick={() => setCamera(CAMERA_PRESETS.skew)}
                aria-label="Skew front view"
              >
                Skew
              </Button>
              <Button
                small
                minimal
                onClick={() => setCamera(CAMERA_PRESETS.term)}
                aria-label="Term structure side view"
              >
                Term
              </Button>
            </div>
          </div>

          <div className="vol-3d-stage" ref={stageRef} data-testid="vol-surface-3d">
            <svg
              ref={svgRef}
              className="vol-3d-svg"
              viewBox={`0 0 ${VIEWBOX_W} ${VIEWBOX_H}`}
              preserveAspectRatio="xMidYMid meet"
              role="application"
              // biome-ignore lint/a11y/noNoninteractiveTabindex: Interactive 3D SVG viewport supports keyboard arrow-key orbit
              tabIndex={0}
              aria-label={`Interactive 3D implied volatility surface for ${surface.symbol}. Drag or use arrow keys to rotate.`}
              onMouseMove={handleSvgMouseMove}
              onMouseLeave={() => setHoveredQuadId(null)}
              onClick={handleSvgClick}
              onKeyDown={handleSvgKeyDown}
            >
              {/* Base floor projection grid */}
              <g>
                {geometry3D.floorLines.map((lineObj) => (
                  <path
                    key={lineObj.key}
                    d={lineObj.d}
                    fill="none"
                    stroke={gridColor}
                    strokeWidth={1}
                  />
                ))}
                {geometry3D.zSpine ? (
                  <path
                    d={geometry3D.zSpine}
                    fill="none"
                    stroke={axisColor}
                    strokeWidth={1}
                    strokeDasharray="3 3"
                  />
                ) : null}
                {geometry3D.strikeLabels.map((s) => (
                  <text
                    key={`s-${s.key}`}
                    x={s.x}
                    y={s.y + 4}
                    textAnchor="middle"
                    fill={axisColor}
                    fontSize={10}
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {s.label}
                  </text>
                ))}
                {geometry3D.tenorLabels.map((t) => (
                  <text
                    key={`t-${t.key}`}
                    x={t.x}
                    y={t.y + 4}
                    textAnchor="start"
                    fill={axisColor}
                    fontSize={10}
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {t.label}
                  </text>
                ))}
              </g>

              {/* Painter's-algorithm depth-sorted D3 surface facets */}
              <g>
                {mesh.quads.map((quad) => {
                  const isHovered = hoveredQuadId === quad.id;
                  const isSelectedSlice = quad.tenorIndex === selectedTenorIdx;
                  const pts = quad.points
                    .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
                    .join(" ");
                  const fill = colorScale(quad.avgIv);
                  return (
                    <polygon
                      key={quad.id}
                      data-quad-id={quad.id}
                      data-tenor-idx={quad.tenorIndex}
                      className="vol-surface-quad"
                      points={pts}
                      fill={fill}
                      fillOpacity={isHovered ? 1 : isSelectedSlice ? 0.94 : 0.84}
                      stroke={
                        isHovered
                          ? dark
                            ? "#ffffff"
                            : "#1d1b20"
                          : dark
                            ? "rgba(20, 18, 24, 0.55)"
                            : "rgba(255, 255, 255, 0.55)"
                      }
                      strokeWidth={isHovered ? 1.8 : 0.75}
                    />
                  );
                })}
              </g>

              {/* Foreground Z-axis IV tick labels */}
              <g style={{ pointerEvents: "none" }}>
                {geometry3D.zTicks.map((t) => (
                  <text
                    key={`z-${t.label}`}
                    x={t.x - 10}
                    y={t.y + 3}
                    textAnchor="end"
                    fill={axisColor}
                    fontSize={10}
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {t.label}
                  </text>
                ))}
              </g>

              {/* ATM (100%) term ridge overlay */}
              {geometry3D.atmRidgePath ? (
                <path
                  d={geometry3D.atmRidgePath}
                  fill="none"
                  stroke={dark ? "rgba(255,255,255,0.68)" : "rgba(29,27,32,0.55)"}
                  strokeWidth={1.3}
                  strokeDasharray="4 3"
                  style={{ pointerEvents: "none" }}
                />
              ) : null}

              {/* Active expiry slice highlight line */}
              {geometry3D.selectedSlicePath ? (
                <path
                  d={geometry3D.selectedSlicePath}
                  fill="none"
                  stroke={accentStroke}
                  strokeWidth={2.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ pointerEvents: "none" }}
                />
              ) : null}
            </svg>

            {hoveredQuad ? (
              <div
                className="m3-chart-tooltip vol-3d-tooltip"
                style={{ left: `${tooltipLeft}px`, top: `${tooltipTop}px` }}
              >
                <div className="m3-chart-tooltip-time">
                  <strong>{formatStrikeShort(hoveredQuad.center.strike)}</strong>{" "}
                  <span className="muted">
                    ({Math.round(hoveredQuad.center.moneyness * 100)}% ·{" "}
                    {hoveredQuad.center.tenor.label})
                  </span>
                </div>
                <div className="m3-chart-tooltip-row">
                  <span className="muted">Implied Vol</span>
                  <strong className="num">{formatIv(hoveredQuad.avgIv)}</strong>
                </div>
                <div className="m3-chart-tooltip-row">
                  <span className="muted">Skew vs ATM</span>
                  <span className="num">{formatVolPts(hoveredQuad.center.skewVsAtm)}</span>
                </div>
                <div className="m3-chart-tooltip-row">
                  <span className="muted">Approx Δ</span>
                  <span className="num">{hoveredQuad.center.delta.toFixed(2)}</span>
                </div>
              </div>
            ) : null}
          </div>

          <div className="vol-3d-footer">
            <div
              className="vol-color-legend"
              role="img"
              aria-label={`Implied volatility color scale from ${formatIv(mesh.ivMin, 0)} to ${formatIv(mesh.ivMax, 0)}`}
            >
              <span className="num muted">{formatIv(mesh.ivMin, 0)}</span>
              <span className="vol-color-ramp" aria-hidden="true" />
              <span className="num muted">{formatIv(mesh.ivMax, 0)}</span>
            </div>
            <span className="muted">Drag to orbit · Click surface to slice expiry</span>
          </div>
        </div>

        <div className="vol-slice-col">
          <div className="vol-subbar">
            <SegmentedControl
              small
              aria-label="2D cross-section view"
              value={sliceMode}
              onValueChange={(v) => setSliceMode(v as SliceMode)}
              options={[
                { label: "Skew smile", value: "skew" },
                { label: "Term structure", value: "term" },
              ]}
            />
          </div>

          {sliceMode === "skew" ? (
            <div className="vol-tenor-bar" role="toolbar" aria-label="Select expiry slice">
              {TENOR_SPECS.map((tenor, idx) => {
                const active = idx === selectedTenorIdx;
                return (
                  <Button
                    key={tenor.id}
                    small
                    outlined={!active}
                    intent={active ? "primary" : "none"}
                    active={active}
                    onClick={() => setSelectedTenorIdx(idx)}
                  >
                    {tenor.label}
                  </Button>
                );
              })}
            </div>
          ) : (
            <div className="vol-slice-caption muted">
              ATM (100%) vs 91% put wing and 109% call wing across expirations
            </div>
          )}

          <div className="recharts-stage vol-slice-stage" data-testid="vol-surface-slice">
            <ResponsiveContainer width="100%" height="100%">
              {sliceMode === "skew" ? (
                <ComposedChart
                  data={skewChartData}
                  margin={{ top: 10, right: 12, left: -12, bottom: 2 }}
                >
                  <CartesianGrid stroke={gridColor} strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="moneynessLabel"
                    tick={{ fill: axisColor, fontSize: 10, fontFamily: "IBM Plex Mono, monospace" }}
                    tickLine={false}
                    axisLine={{ stroke: gridColor }}
                    interval={2}
                  />
                  <YAxis
                    tick={{ fill: axisColor, fontSize: 10, fontFamily: "IBM Plex Mono, monospace" }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v: number) => `${v.toFixed(0)}%`}
                    domain={["auto", "auto"]}
                  />
                  <ReferenceLine x="100%" stroke={axisColor} strokeDasharray="3 3" />
                  <Tooltip
                    content={
                      <SkewTooltip
                        selectedLabel={selectedTenor.label}
                        compareLabel={compareTenor.label}
                      />
                    }
                  />
                  <Area
                    type="monotone"
                    dataKey="selectedIv"
                    fill={accentStroke}
                    fillOpacity={dark ? 0.16 : 0.12}
                    stroke="none"
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="compareIv"
                    name={`${compareTenor.label} IV`}
                    stroke={secondaryStroke}
                    strokeWidth={1.5}
                    strokeDasharray="4 3"
                    dot={false}
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="selectedIv"
                    name={`${selectedTenor.label} IV`}
                    stroke={accentStroke}
                    strokeWidth={2.2}
                    dot={{ r: 2.5, fill: accentStroke }}
                    activeDot={{ r: 4.5 }}
                    isAnimationActive={false}
                  />
                </ComposedChart>
              ) : (
                <ComposedChart
                  data={termChartData}
                  margin={{ top: 10, right: 12, left: -12, bottom: 2 }}
                >
                  <CartesianGrid stroke={gridColor} strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="tenor"
                    tick={{ fill: axisColor, fontSize: 10, fontFamily: "IBM Plex Mono, monospace" }}
                    tickLine={false}
                    axisLine={{ stroke: gridColor }}
                  />
                  <YAxis
                    tick={{ fill: axisColor, fontSize: 10, fontFamily: "IBM Plex Mono, monospace" }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v: number) => `${v.toFixed(0)}%`}
                    domain={["auto", "auto"]}
                  />
                  <Tooltip content={<TermTooltip />} />
                  <Line
                    type="monotone"
                    dataKey="putWingIv"
                    name="91% Put"
                    stroke={putStroke}
                    strokeWidth={1.5}
                    strokeDasharray="4 3"
                    dot={false}
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="callWingIv"
                    name="109% Call"
                    stroke={callStroke}
                    strokeWidth={1.5}
                    strokeDasharray="4 3"
                    dot={false}
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="atmIv"
                    name="ATM (100%)"
                    stroke={accentStroke}
                    strokeWidth={2.2}
                    dot={{ r: 3, fill: accentStroke }}
                    activeDot={{ r: 5 }}
                    isAnimationActive={false}
                  />
                </ComposedChart>
              )}
            </ResponsiveContainer>
          </div>

          <div className="vol-slice-legend">
            {sliceMode === "skew" ? (
              <>
                <span className="vol-legend-item">
                  <span className="vol-legend-line vol-legend-primary" aria-hidden="true" />
                  {selectedTenor.label} skew
                </span>
                <span className="vol-legend-item muted">
                  <span className="vol-legend-line vol-legend-dashed" aria-hidden="true" />
                  {compareTenor.label} benchmark
                </span>
              </>
            ) : (
              <>
                <span className="vol-legend-item">
                  <span className="vol-legend-line vol-legend-primary" aria-hidden="true" />
                  ATM
                </span>
                <span className="vol-legend-item muted">
                  <span className="vol-legend-line vol-legend-put" aria-hidden="true" />
                  91% Put
                </span>
                <span className="vol-legend-item muted">
                  <span className="vol-legend-line vol-legend-call" aria-hidden="true" />
                  109% Call
                </span>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
