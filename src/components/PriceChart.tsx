import { Button, type HotkeyConfig, useHotkeys } from "@blueprintjs/core";
import {
  AreaSeries,
  BarSeries,
  CandlestickSeries,
  createChart,
  createSeriesMarkers,
  HistogramSeries,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  LineSeries,
  LineStyle,
  type SeriesType,
  type Time,
} from "lightweight-charts";
import { type KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useEffectiveReducedMotion } from "../shell/prefs";
import { stream } from "../stream/store";
import {
  computeBOLL,
  computeEMA,
  computeMA,
  computeMACD,
  computeRSI,
  computeSMA,
  computeVOL,
  dedupeOhlcBars,
  INDICATOR_MAP,
  MAIN_NAMES,
  toUtcSeconds,
} from "./chart/catalog";
import { DrawingBar } from "./chart/DrawingBar";
import { IndicatorSearch } from "./chart/IndicatorSearch";
import { IndicatorSettings } from "./chart/IndicatorSettings";
import {
  type Drawing,
  type Layout,
  loadDrawings,
  loadLayout,
  saveDrawings,
  saveLayout,
} from "./chart/layout";
import { MarkerCard } from "./chart/MarkerCard";
import { findMarkerAtTime, type Hover, type Marker, toSeriesMarkers } from "./chart/markers";
import { extractRuleSeries } from "./chart/rule";
import { type SourceControl, TopBar } from "./chart/TopBar";
import { legend, lightweightChartOptions, palette, toPriceScaleMode } from "./chart/theme";
import { applyTrade, mergeBar, type OhlcBar } from "./liveBars";
import { StateView } from "./StateView";

export interface Candle {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  extra?: Record<string, number | null>;
}

export interface Rule {
  lines: string[];
  values: string[];
}

export interface Focus {
  time: number;
  until: number | null;
  n: number;
}

function precision(price: number | undefined): number {
  if (price == null || price >= 10) return 2;
  return price >= 1 ? 3 : 5;
}

function toOhlcBar(bar: Candle): OhlcBar {
  return {
    timestamp: new Date(bar.time).getTime(),
    open: bar.open,
    high: bar.high,
    low: bar.low,
    close: bar.close,
    volume: bar.volume,
  };
}

function toSeriesDatum(bar: OhlcBar, chartType: string) {
  const t = toUtcSeconds(bar.timestamp);
  if (chartType === "area") {
    return { time: t, value: bar.close };
  }
  return {
    time: t,
    open: bar.open,
    high: bar.high,
    low: bar.low,
    close: bar.close,
  };
}

export function PriceChart({
  bars,
  symbol,
  timeframe,
  onTimeframe,
  dark,
  recent,
  streaming,
  loading,
  failed,
  dataKey,
  markers,
  rule,
  source,
  focus,
  height: heightOverride,
}: {
  bars: Candle[];
  symbol: string;
  timeframe: string;
  onTimeframe: (frame: string) => void;
  dark: boolean;
  recent?: Candle[];
  streaming: boolean;
  loading: boolean;
  failed: boolean;
  dataKey: string;
  markers: Marker[];
  rule: Rule | null;
  source?: SourceControl;
  focus: Focus | null;
  height?: number;
}) {
  const frozen = rule != null;
  const reducedMotion = useEffectiveReducedMotion();
  const wrap = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [chart, setChart] = useState<IChartApi | null>(null);
  const [mainSeries, setMainSeries] = useState<ISeriesApi<SeriesType, Time> | null>(null);
  const [layout, setLayout] = useState<Layout>(loadLayout);
  const [tool, setTool] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);
  const [drawings, setDrawings] = useState<Drawing[]>(() => loadDrawings(symbol));
  const [hiddenIndicators, setHiddenIndicators] = useState<Set<string>>(() => new Set());
  const [searching, setSearching] = useState(false);
  const [settingsFor, setSettingsFor] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [hover, setHover] = useState<Hover | null>(null);
  const [hoveredTimeSec, setHoveredTimeSec] = useState<number | null>(null);

  const mainSeriesRef = useRef<ISeriesApi<SeriesType, Time> | null>(null);
  const volHistRef = useRef<ISeriesApi<"Histogram", Time> | null>(null);
  const extraSeriesRef = useRef<ISeriesApi<SeriesType, Time>[]>([]);
  const markersPluginRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const loadedRef = useRef<{
    symbol: string;
    timeframe: string;
    key: string;
    type: string;
    data: OhlcBar[];
  }>({
    symbol: "",
    timeframe: "",
    key: "",
    type: "",
    data: [],
  });
  const lastRef = useRef<OhlcBar | null>(null);
  const frameRef = useRef<number | null>(null);

  const ohlcBars = useMemo(() => dedupeOhlcBars(bars.map(toOhlcBar)), [bars]);
  const digits = useMemo(() => precision(ohlcBars.at(-1)?.close), [ohlcBars]);
  const colours = useMemo(() => palette(dark, layout.colours), [dark, layout.colours]);
  const timezone: "UTC" | "America/New_York" =
    frozen || symbol.includes("/") ? "UTC" : "America/New_York";

  // Keep refs fresh for event callbacks without recreating chart instance
  const ohlcRef = useRef<OhlcBar[]>(ohlcBars);
  ohlcRef.current = ohlcBars;
  const markersRef = useRef<Marker[]>(markers);
  markersRef.current = markers;
  const toolRef = useRef<string | null>(tool);
  toolRef.current = tool;
  const magnetRef = useRef<boolean>(layout.magnet);
  magnetRef.current = layout.magnet;
  const symbolRef = useRef<string>(symbol);
  symbolRef.current = symbol;
  const digitsRef = useRef<number>(digits);
  digitsRef.current = digits;

  useEffect(() => saveLayout(layout), [layout]);

  useEffect(() => {
    setDrawings(loadDrawings(symbol));
    setTool(null);
  }, [symbol]);

  const initialOptionsRef = useRef(
    lightweightChartOptions(dark, layout.colours, layout.scale, timezone, reducedMotion),
  );

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const created = createChart(element, initialOptionsRef.current);
    setChart(created);

    const handleCrosshair = (param: { time?: Time; point?: { x: number; y: number } }) => {
      if (typeof param.time === "number") {
        setHoveredTimeSec(param.time);
        if (param.point) {
          const found = findMarkerAtTime(markersRef.current, param.time);
          if (found && box.current) {
            const rect = box.current.getBoundingClientRect();
            setHover({
              marker: found,
              x: rect.left + window.scrollX + param.point.x,
              y: rect.top + window.scrollY + param.point.y,
            });
            return;
          }
        }
      } else {
        setHoveredTimeSec(null);
      }
      setHover(null);
    };

    const handleClick = (param: { time?: Time; point?: { x: number; y: number } }) => {
      if (toolRef.current !== "priceLine" || !param.point || !mainSeriesRef.current) return;
      const rawPrice = mainSeriesRef.current.coordinateToPrice(param.point.y);
      if (rawPrice == null || !Number.isFinite(rawPrice)) return;
      let price = Number(rawPrice);
      if (magnetRef.current && typeof param.time === "number") {
        const bar = ohlcRef.current.find((b) => toUtcSeconds(b.timestamp) === param.time);
        if (bar) {
          const candidates = [bar.open, bar.high, bar.low, bar.close];
          price = candidates.reduce((best, c) =>
            Math.abs(c - price) < Math.abs(best - price) ? c : best,
          );
        }
      }
      const nextDrawing: Drawing = {
        name: "priceLine",
        points: [{ timestamp: Date.now(), value: Number(price.toFixed(digitsRef.current)) }],
      };
      setDrawings((prev) => {
        const updated = [...prev, nextDrawing];
        saveDrawings(symbolRef.current, updated);
        return updated;
      });
      setHidden(false);
      setTool(null);
    };

    created.subscribeCrosshairMove(handleCrosshair);
    created.subscribeClick(handleClick);

    const observer = new ResizeObserver(() => {
      if (element.clientWidth > 0 && element.clientHeight > 0) {
        created.resize(element.clientWidth, element.clientHeight);
      }
    });
    observer.observe(element);

    return () => {
      observer.disconnect();
      created.unsubscribeCrosshairMove(handleCrosshair);
      created.unsubscribeClick(handleClick);
      markersPluginRef.current?.detach();
      markersPluginRef.current = null;
      mainSeriesRef.current = null;
      setMainSeries(null);
      volHistRef.current = null;
      extraSeriesRef.current = [];
      priceLinesRef.current = [];
      created.remove();
      setChart(null);
    };
  }, []);

  // Apply chart options (theme, scale, timezone, reduced motion) cleanly without teardown
  useEffect(() => {
    if (!chart) return;
    chart.applyOptions(
      lightweightChartOptions(dark, layout.colours, layout.scale, timezone, reducedMotion),
    );
    chart.priceScale("right", 0).applyOptions({ mode: toPriceScaleMode(layout.scale) });
  }, [chart, dark, layout.colours, layout.scale, timezone, reducedMotion]);

  // Synchronize main series, indicators, and rule overlays
  useEffect(() => {
    if (!chart) return;

    const now = loadedRef.current;
    const sameContext =
      now.symbol === symbol &&
      now.timeframe === timeframe &&
      now.key === dataKey &&
      now.type === layout.type &&
      mainSeriesRef.current != null &&
      now.data.length > 0 &&
      ohlcBars.length >= now.data.length &&
      ohlcBars.length - now.data.length <= 1;

    if (sameContext && mainSeriesRef.current) {
      const tail = ohlcBars.at(-1);
      const merged = tail ? mergeBar(lastRef.current, tail) : null;
      if (merged) {
        lastRef.current = merged;
        loadedRef.current = { ...now, data: ohlcBars };
        mainSeriesRef.current.update(toSeriesDatum(merged, layout.type) as never);
        if (volHistRef.current) {
          volHistRef.current.update({
            time: toUtcSeconds(merged.timestamp),
            value: Math.max(0, merged.volume ?? 0),
            color: merged.close >= merged.open ? `${colours.gain}aa` : `${colours.loss}aa`,
          });
        }
      }
      return;
    }

    // Clear previous series and sub-panes
    markersPluginRef.current?.detach();
    markersPluginRef.current = null;
    for (const line of priceLinesRef.current) {
      try {
        mainSeriesRef.current?.removePriceLine(line);
      } catch {
        // Ignore if series already removed
      }
    }
    priceLinesRef.current = [];
    for (const s of extraSeriesRef.current) {
      try {
        chart.removeSeries(s);
      } catch {
        // Ignore
      }
    }
    extraSeriesRef.current = [];
    volHistRef.current = null;
    if (mainSeriesRef.current) {
      try {
        chart.removeSeries(mainSeriesRef.current);
      } catch {
        // Ignore
      }
      mainSeriesRef.current = null;
    }
    while (chart.panes().length > 1) {
      chart.removePane(chart.panes().length - 1);
    }

    const priceFormat = {
      type: "price" as const,
      precision: digits,
      minMove: 10 ** -digits,
    };

    let main: ISeriesApi<SeriesType, Time>;
    if (layout.type === "area") {
      main = chart.addSeries(AreaSeries, {
        lineColor: colours.accent,
        topColor: `${colours.accent}44`,
        bottomColor: `${colours.accent}05`,
        lineWidth: 2,
        priceFormat,
      });
    } else if (layout.type === "ohlc") {
      main = chart.addSeries(BarSeries, {
        upColor: colours.gain,
        downColor: colours.loss,
        priceFormat,
      });
    } else if (layout.type === "candle_stroke") {
      main = chart.addSeries(CandlestickSeries, {
        upColor: "transparent",
        downColor: "transparent",
        borderVisible: true,
        borderUpColor: colours.gain,
        borderDownColor: colours.loss,
        wickUpColor: colours.gain,
        wickDownColor: colours.loss,
        priceFormat,
      });
    } else if (layout.type === "candle_up_stroke") {
      main = chart.addSeries(CandlestickSeries, {
        upColor: "transparent",
        downColor: colours.loss,
        borderVisible: true,
        borderUpColor: colours.gain,
        borderDownColor: colours.loss,
        wickUpColor: colours.gain,
        wickDownColor: colours.loss,
        priceFormat,
      });
    } else {
      main = chart.addSeries(CandlestickSeries, {
        upColor: colours.gain,
        downColor: colours.loss,
        borderVisible: false,
        wickUpColor: colours.gain,
        wickDownColor: colours.loss,
        priceFormat,
      });
    }

    main.setData(ohlcBars.map((bar) => toSeriesDatum(bar, layout.type)) as never);
    mainSeriesRef.current = main;
    setMainSeries(main);

    const linePalette = [colours.accent, colours.warn, colours.tertiary, colours.secondary];

    // Add main-pane indicators
    for (const name of layout.indicators) {
      if (hiddenIndicators.has(name) || !MAIN_NAMES.has(name)) continue;
      const info = INDICATOR_MAP.get(name);
      const params = layout.params[name] ?? info?.defaultParams ?? [];
      const lines =
        name === "MA"
          ? computeMA(ohlcBars, params)
          : name === "EMA"
            ? computeEMA(ohlcBars, params)
            : name === "SMA"
              ? computeSMA(ohlcBars, params)
              : name === "BOLL"
                ? computeBOLL(ohlcBars, params)
                : [];
      lines.forEach((line, idx) => {
        if (line.data.length === 0) return;
        const series = chart.addSeries(
          LineSeries,
          {
            color: linePalette[idx % linePalette.length],
            lineWidth: 1,
            priceLineVisible: false,
            lastValueVisible: false,
            title: line.label,
          },
          0,
        );
        series.setData(line.data);
        extraSeriesRef.current.push(series);
      });
    }

    let nextPane = 1;

    // Add Rule overlays (backtest trace)
    if (rule) {
      const extracted = extractRuleSeries(bars, rule);
      extracted.lines.forEach((line, idx) => {
        if (line.data.length === 0) return;
        const s = chart.addSeries(
          LineSeries,
          {
            color: linePalette[idx % linePalette.length],
            lineWidth: 2,
            priceLineVisible: false,
            lastValueVisible: true,
            title: line.name,
          },
          0,
        );
        s.setData(line.data);
        extraSeriesRef.current.push(s);
      });

      const paneIdx = nextPane++;
      if (extracted.held.length > 0) {
        const heldSeries = chart.addSeries(
          HistogramSeries,
          {
            color: `${colours.gain}77`,
            priceLineVisible: false,
            lastValueVisible: false,
            title: "Held",
          },
          paneIdx,
        );
        heldSeries.setData(extracted.held);
        extraSeriesRef.current.push(heldSeries);
      }
      extracted.values.forEach((val, idx) => {
        if (val.data.length === 0) return;
        const s = chart.addSeries(
          LineSeries,
          {
            color: linePalette[(idx + 1) % linePalette.length],
            lineWidth: 1,
            priceLineVisible: false,
            lastValueVisible: true,
            title: val.name,
          },
          paneIdx,
        );
        s.setData(val.data);
        extraSeriesRef.current.push(s);
      });
      chart.panes()[paneIdx]?.setHeight(96);
    }

    // Add sub-pane indicators (VOL, RSI, MACD)
    for (const name of layout.indicators) {
      if (hiddenIndicators.has(name) || MAIN_NAMES.has(name)) continue;
      const info = INDICATOR_MAP.get(name);
      const params = layout.params[name] ?? info?.defaultParams ?? [];
      const paneIdx = nextPane++;

      if (name === "VOL") {
        const vol = computeVOL(ohlcBars, params);
        const hist = chart.addSeries(
          HistogramSeries,
          {
            priceFormat: { type: "volume" },
            priceLineVisible: false,
            lastValueVisible: false,
            title: "VOL",
          },
          paneIdx,
        );
        hist.setData(
          vol.histogram.map((pt) => ({
            time: pt.time,
            value: pt.value,
            color: pt.up ? `${colours.gain}99` : `${colours.loss}99`,
          })),
        );
        volHistRef.current = hist;
        extraSeriesRef.current.push(hist);
        vol.lines.forEach((line, idx) => {
          if (line.data.length === 0) return;
          const s = chart.addSeries(
            LineSeries,
            {
              color: linePalette[idx % linePalette.length],
              lineWidth: 1,
              priceLineVisible: false,
              lastValueVisible: false,
              title: line.label,
            },
            paneIdx,
          );
          s.setData(line.data);
          extraSeriesRef.current.push(s);
        });
      } else if (name === "RSI") {
        const rsi = computeRSI(ohlcBars, params);
        const s = chart.addSeries(
          LineSeries,
          {
            color: colours.accent,
            lineWidth: 2,
            priceLineVisible: false,
            title: rsi.label,
          },
          paneIdx,
        );
        s.setData(rsi.data);
        s.createPriceLine({
          price: 70,
          color: colours.loss,
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: false,
        });
        s.createPriceLine({
          price: 30,
          color: colours.gain,
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: false,
        });
        extraSeriesRef.current.push(s);
      } else if (name === "MACD") {
        const macd = computeMACD(ohlcBars, params);
        const hist = chart.addSeries(
          HistogramSeries,
          {
            priceLineVisible: false,
            lastValueVisible: false,
            title: "MACD Hist",
          },
          paneIdx,
        );
        hist.setData(
          macd.histogram.map((pt) => ({
            time: pt.time,
            value: pt.value,
            color: pt.up ? `${colours.gain}aa` : `${colours.loss}aa`,
          })),
        );
        hist.createPriceLine({
          price: 0,
          color: colours.rule,
          lineWidth: 1,
          lineStyle: LineStyle.Solid,
          axisLabelVisible: false,
        });
        const macdLine = chart.addSeries(
          LineSeries,
          {
            color: colours.accent,
            lineWidth: 1,
            priceLineVisible: false,
            lastValueVisible: false,
            title: "MACD",
          },
          paneIdx,
        );
        macdLine.setData(macd.macd);
        const sigLine = chart.addSeries(
          LineSeries,
          {
            color: colours.warn,
            lineWidth: 1,
            priceLineVisible: false,
            lastValueVisible: false,
            title: "Signal",
          },
          paneIdx,
        );
        sigLine.setData(macd.signal);
        extraSeriesRef.current.push(hist, macdLine, sigLine);
      }
      chart.panes()[paneIdx]?.setHeight(96);
    }

    const switched = now.symbol !== symbol || now.timeframe !== timeframe || now.key !== dataKey;
    loadedRef.current = { symbol, timeframe, key: dataKey, type: layout.type, data: ohlcBars };
    lastRef.current = ohlcBars.at(-1) ?? null;

    if (switched && ohlcBars.length > 0) {
      chart.timeScale().fitContent();
    }
  }, [
    chart,
    ohlcBars,
    bars,
    symbol,
    timeframe,
    dataKey,
    layout.type,
    layout.indicators,
    layout.params,
    hiddenIndicators,
    rule,
    digits,
    colours,
  ]);

  // Sync markers onto the main series
  useEffect(() => {
    if (!chart || !mainSeries) return;
    markersPluginRef.current?.detach();
    const seriesMarkers = toSeriesMarkers(markers, {
      buy: colours.gain,
      sell: colours.loss,
      edge: colours.panel,
    });
    markersPluginRef.current = createSeriesMarkers(mainSeries, seriesMarkers);
    return () => {
      markersPluginRef.current?.detach();
      markersPluginRef.current = null;
      setHover(null);
    };
  }, [chart, mainSeries, markers, colours.gain, colours.loss, colours.panel]);

  // Sync saved horizontal price lines onto the main series
  useEffect(() => {
    if (!chart || !mainSeries) return;
    for (const line of priceLinesRef.current) {
      try {
        mainSeries.removePriceLine(line);
      } catch {
        // Ignore
      }
    }
    priceLinesRef.current = [];
    if (hidden) return;
    for (const item of drawings) {
      const price = item.points[0]?.value;
      if (price == null || !Number.isFinite(price)) continue;
      const createdLine = mainSeries.createPriceLine({
        price,
        color: colours.accent,
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: "Level",
      });
      priceLinesRef.current.push(createdLine);
    }
  }, [chart, mainSeries, drawings, hidden, colours.accent]);

  // Apply polled `recent` bar updates incrementally
  useEffect(() => {
    if (!chart || frozen || !mainSeriesRef.current) return;
    const recentOhlc = dedupeOhlcBars((recent ?? []).map(toOhlcBar));
    for (const bar of recentOhlc) {
      const merged = mergeBar(lastRef.current, bar);
      if (merged) {
        lastRef.current = merged;
        mainSeriesRef.current.update(toSeriesDatum(merged, layout.type) as never);
        if (volHistRef.current) {
          volHistRef.current.update({
            time: toUtcSeconds(merged.timestamp),
            value: Math.max(0, merged.volume ?? 0),
            color: merged.close >= merged.open ? `${colours.gain}aa` : `${colours.loss}aa`,
          });
        }
      }
    }
  }, [chart, recent, frozen, layout.type, colours.gain, colours.loss]);

  // Subscribe to WebSocket trade ticks for real-time last bar updates
  useEffect(() => {
    if (!chart || frozen) return;
    const crypto = symbol.includes("/");
    const push = () => {
      frameRef.current = null;
      const latest = lastRef.current;
      if (!latest || !mainSeriesRef.current) return;
      mainSeriesRef.current.update(toSeriesDatum(latest, layout.type) as never);
      if (volHistRef.current) {
        volHistRef.current.update({
          time: toUtcSeconds(latest.timestamp),
          value: Math.max(0, latest.volume ?? 0),
          color: latest.close >= latest.open ? `${colours.gain}aa` : `${colours.loss}aa`,
        });
      }
    };
    const unwatch = stream.watch(symbol);
    const off = stream.onTrade(symbol, (trade) => {
      const result = applyTrade(
        lastRef.current,
        { price: trade.price, size: trade.size, ms: Date.parse(trade.time) },
        timeframe,
        crypto,
      );
      if (!result) return;
      if (result.opened && lastRef.current && mainSeriesRef.current) {
        mainSeriesRef.current.update(toSeriesDatum(lastRef.current, layout.type) as never);
      }
      lastRef.current = result.bar;
      if (frameRef.current == null) {
        frameRef.current = requestAnimationFrame(push);
      }
    });
    return () => {
      off();
      unwatch();
      if (frameRef.current != null) cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    };
  }, [chart, symbol, timeframe, frozen, layout.type, colours.gain, colours.loss]);

  // Focus zoom via timeScale().setVisibleRange
  useEffect(() => {
    if (!chart || !focus || ohlcBars.length === 0) return;
    const firstIdx = ohlcBars.findIndex((b) => b.timestamp >= focus.time);
    if (firstIdx < 0) return;
    const until = focus.until;
    const lastIdxRaw = until == null ? -1 : ohlcBars.findIndex((b) => b.timestamp >= until);
    const lastIdx = lastIdxRaw < 0 ? ohlcBars.length - 1 : lastIdxRaw;
    const span = Math.max(1, lastIdx - firstIdx + 1);
    const pad = Math.max(Math.round(span * 0.25), 6);
    const fromBar = ohlcBars[Math.max(0, firstIdx - pad)];
    const toBar = ohlcBars[Math.min(ohlcBars.length - 1, lastIdx + pad)];
    if (!fromBar || !toBar) return;
    const fromSec = toUtcSeconds(fromBar.timestamp);
    const toSec = toUtcSeconds(toBar.timestamp);
    if (fromSec < toSec) {
      chart.timeScale().setVisibleRange({ from: fromSec, to: toSec });
    }
  }, [chart, focus, ohlcBars]);

  const pickTool = useCallback((name: string) => {
    setTool((prev) => (prev === name ? null : name));
  }, []);

  const toggleHidden = () => setHidden((prev) => !prev);

  const clearDrawings = () => {
    setTool(null);
    setDrawings([]);
    saveDrawings(symbol, []);
  };

  const reset = useCallback(() => {
    chart?.timeScale().fitContent();
  }, [chart]);

  const shoot = () => {
    if (!chart) return;
    const canvas = chart.takeScreenshot();
    const link = document.createElement("a");
    link.href = canvas.toDataURL("image/png");
    link.download = `${symbol.replace("/", "-")}-${timeframe}.png`;
    link.click();
  };

  const toggleExpanded = useCallback(() => setExpanded((now) => !now), []);

  const toggleIndicator = (name: string) =>
    setLayout((now) => ({
      ...now,
      indicators: now.indicators.includes(name)
        ? now.indicators.filter((item) => item !== name)
        : [...now.indicators, name],
    }));

  const toggleIndicatorHidden = (name: string) => {
    setHiddenIndicators((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const hotkeys = useMemo<HotkeyConfig[]>(() => {
    const chartKey = (combo: string, label: string, run: () => void): HotkeyConfig => ({
      combo,
      label,
      group: "Chart",
      global: true,
      preventDefault: true,
      onKeyDown: run,
    });
    return [
      chartKey("alt+h", "Horizontal price line", () => pickTool("priceLine")),
      chartKey("alt+m", "Magnet", () => setLayout((now) => ({ ...now, magnet: !now.magnet }))),
      chartKey("alt+i", "Indicators", () => setSearching(true)),
      chartKey("alt+r", "Reset view", reset),
      chartKey("alt+l", "Logarithmic scale", () =>
        setLayout((now) => ({ ...now, scale: now.scale === "logarithm" ? "normal" : "logarithm" })),
      ),
      chartKey("alt+p", "Percent scale", () =>
        setLayout((now) => ({
          ...now,
          scale: now.scale === "percentage" ? "normal" : "percentage",
        })),
      ),
      chartKey("alt+enter", "Full window", toggleExpanded),
    ];
  }, [pickTool, reset, toggleExpanded]);
  useHotkeys(hotkeys);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape" && (tool || expanded)) {
      event.stopPropagation();
      if (tool) setTool(null);
      else setExpanded(false);
    } else if ((event.key === "Delete" || event.key === "Backspace") && drawings.length > 0) {
      event.stopPropagation();
      event.preventDefault();
      setDrawings((prev) => {
        const next = prev.slice(0, -1);
        saveDrawings(symbol, next);
        return next;
      });
    }
  };

  // Compute OHLC legend bar items for hovered or latest bar
  const legendItems = useMemo(() => {
    if (ohlcBars.length === 0) return [];
    let idx = ohlcBars.length - 1;
    if (hoveredTimeSec != null) {
      const foundIdx = ohlcBars.findIndex((b) => toUtcSeconds(b.timestamp) === hoveredTimeSec);
      if (foundIdx >= 0) idx = foundIdx;
    }
    const currentBar = ohlcBars[idx] ?? null;
    const prevBar = idx > 0 ? (ohlcBars[idx - 1] ?? currentBar) : currentBar;
    return legend(
      digits,
      colours.gain,
      colours.loss,
      colours.muted,
    )({
      prev: prevBar,
      current: currentBar,
    });
  }, [ohlcBars, hoveredTimeSec, digits, colours.gain, colours.loss, colours.muted]);

  const subPanesCount =
    layout.indicators.filter((name) => !MAIN_NAMES.has(name) && !hiddenIndicators.has(name))
      .length + (rule ? 1 : 0);
  const canvasHeight = heightOverride ?? 400 + 96 * subPanesCount;
  const empty = !loading && !failed && bars.length === 0;
  const settings = useMemo(() => {
    if (!settingsFor) return [];
    return layout.params[settingsFor] ?? INDICATOR_MAP.get(settingsFor)?.defaultParams ?? [];
  }, [settingsFor, layout.params]);

  return (
    <div className={expanded ? "price-chart expanded" : "price-chart"} ref={wrap}>
      <TopBar
        frame={timeframe}
        onFrame={onTimeframe}
        frozen={frozen}
        source={source}
        indicators={layout.indicators.length}
        onIndicators={() => setSearching(true)}
        type={layout.type}
        onType={(type) => setLayout((now) => ({ ...now, type }))}
        colours={layout.colours}
        onColours={(c) => setLayout((now) => ({ ...now, colours: c }))}
        scale={layout.scale}
        onScale={(scale) => setLayout((now) => ({ ...now, scale }))}
        streaming={streaming}
        expanded={expanded}
        onReset={reset}
        onShot={shoot}
        onExpand={toggleExpanded}
      />
      {(legendItems.length > 0 || layout.indicators.length > 0) && (
        <div
          className="chart-panel-foot"
          style={{
            marginTop: 0,
            padding: "6px 10px",
            borderTop: 0,
            borderBottom: "1px solid var(--rule)",
          }}
        >
          <section className="chart-legend num" aria-label="OHLC bar readout">
            {legendItems.map((item) => (
              <span key={`${item.title}-${item.value}`} className="chart-legend-item">
                {item.title ? <span className="muted">{item.title}</span> : null}
                <span style={{ color: item.color }}>{item.value}</span>
              </span>
            ))}
          </section>
          {layout.indicators.length > 0 ? (
            <section className="inline-actions" aria-label="Active indicators">
              {layout.indicators.map((name) => {
                const isHidden = hiddenIndicators.has(name);
                const params = layout.params[name] ?? INDICATOR_MAP.get(name)?.defaultParams ?? [];
                return (
                  <span key={name} className="inline-actions" style={{ gap: 2 }}>
                    <Button
                      small
                      minimal
                      active={!isHidden}
                      aria-pressed={!isHidden}
                      icon={isHidden ? "eye-off" : "eye-open"}
                      aria-label={`${isHidden ? "Show" : "Hide"} ${name}`}
                      onClick={() => toggleIndicatorHidden(name)}
                    >
                      {name}
                      {params.length ? `(${params.join(",")})` : ""}
                    </Button>
                    <Button
                      small
                      minimal
                      icon="cog"
                      aria-label={`${name} settings`}
                      onClick={() => setSettingsFor(name)}
                    />
                    <Button
                      small
                      minimal
                      icon="cross"
                      aria-label={`Remove ${name}`}
                      onClick={() => toggleIndicator(name)}
                    />
                  </span>
                );
              })}
            </section>
          ) : null}
        </div>
      )}
      <div className="chart-body">
        <DrawingBar
          tool={tool}
          magnet={layout.magnet}
          hidden={hidden}
          count={drawings.length}
          onTool={pickTool}
          onMagnet={() => setLayout((now) => ({ ...now, magnet: !now.magnet }))}
          onHidden={toggleHidden}
          onClear={clearDrawings}
        />
        <div
          className="chart-stage"
          role="application"
          aria-roledescription="chart"
          aria-label={`Price chart for ${symbol}`}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: the chart region takes keyboard commands (Delete, Esc)
          tabIndex={0}
          onKeyDown={onKeyDown}
        >
          <div
            ref={box}
            className="chart-canvas"
            style={expanded ? undefined : { height: canvasHeight }}
          />
          <MarkerCard hover={hover} />
          {loading || failed || empty ? (
            <div className="chart-state">
              {loading ? (
                <StateView state="loading" rows={4} title={`Loading ${symbol} chart`} />
              ) : failed ? (
                <StateView
                  state="unavailable"
                  title={`Could not load ${symbol}`}
                  message="The market data service did not answer. Try again in a moment."
                />
              ) : (
                <StateView
                  state="empty"
                  icon="timeline-line-chart"
                  title={`No bars for ${symbol}`}
                  message="Nothing traded in this window. Try a longer bar size."
                />
              )}
            </div>
          ) : null}
        </div>
      </div>
      <IndicatorSearch
        open={searching}
        active={layout.indicators}
        onToggle={toggleIndicator}
        onClose={() => setSearching(false)}
      />
      <IndicatorSettings
        name={settingsFor}
        current={settings}
        onApply={(name, params) => {
          setLayout((now) => ({ ...now, params: { ...now.params, [name]: params } }));
          setSettingsFor(null);
        }}
        onReset={(name) => {
          setLayout((now) => {
            const { [name]: _dropped, ...params } = now.params;
            return { ...now, params };
          });
          setSettingsFor(null);
        }}
        onClose={() => setSettingsFor(null)}
      />
    </div>
  );
}
