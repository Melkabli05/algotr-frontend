import type { UTCTimestamp } from "lightweight-charts";
import type { OhlcBar } from "../liveBars";

export const CANDLE_PANE = "candle_pane";

export interface IndicatorInfo {
  name: string;
  label: string;
  group: "Trend" | "Momentum" | "Volatility" | "Volume";
  main: boolean;
  about: string;
  defaultParams: number[];
  paramLabels: string[];
}

export const INDICATORS: IndicatorInfo[] = [
  {
    name: "MA",
    label: "Moving average",
    group: "Trend",
    main: true,
    about: "Plain average of the close over several lengths; shows direction and support.",
    defaultParams: [5, 10, 30, 60],
    paramLabels: ["Length 1", "Length 2", "Length 3", "Length 4"],
  },
  {
    name: "EMA",
    label: "Exponential moving average",
    group: "Trend",
    main: true,
    about: "Average that weights recent bars more, so it turns sooner than a plain average.",
    defaultParams: [12, 26],
    paramLabels: ["Fast length", "Slow length"],
  },
  {
    name: "SMA",
    label: "Smoothed moving average",
    group: "Trend",
    main: true,
    about: "Wilder smoothed moving average; filters short-term noise more than a plain average.",
    defaultParams: [20, 50],
    paramLabels: ["Length 1", "Length 2"],
  },
  {
    name: "BOLL",
    label: "Bollinger bands",
    group: "Volatility",
    main: true,
    about:
      "Moving average with bands two standard deviations away; they widen when volatility rises.",
    defaultParams: [20, 2],
    paramLabels: ["Length", "Std dev"],
  },
  {
    name: "VOL",
    label: "Volume",
    group: "Volume",
    main: false,
    about: "Shares or coins traded per bar, with moving averages of volume.",
    defaultParams: [5, 10],
    paramLabels: ["MA 1", "MA 2"],
  },
  {
    name: "RSI",
    label: "Relative strength index",
    group: "Momentum",
    main: false,
    about: "Momentum from 0 to 100; above 70 is stretched up, below 30 stretched down.",
    defaultParams: [14],
    paramLabels: ["Length"],
  },
  {
    name: "MACD",
    label: "MACD",
    group: "Momentum",
    main: false,
    about: "Gap between a fast and a slow average, its signal line and the histogram between them.",
    defaultParams: [12, 26, 9],
    paramLabels: ["Fast", "Slow", "Signal"],
  },
];

export const INDICATOR_MAP = new Map(INDICATORS.map((item) => [item.name, item]));
export const SUPPORTED_INDICATOR_NAMES = new Set(INDICATORS.map((item) => item.name));
export const MAIN_NAMES = new Set(INDICATORS.filter((item) => item.main).map((item) => item.name));

export interface ToolInfo {
  name: string;
  label: string;
  about: string;
  hotkey?: string;
  group: "lines";
}

export const TOOLS: ToolInfo[] = [
  {
    name: "priceLine",
    label: "Horizontal price line",
    about: "Click on the chart to place a horizontal price level line.",
    hotkey: "alt+h",
    group: "lines",
  },
];

export const TYPES = [
  { value: "candle_solid", label: "Candles" },
  { value: "candle_stroke", label: "Hollow candles" },
  { value: "candle_up_stroke", label: "Hollow up candles" },
  { value: "ohlc", label: "Bars" },
  { value: "area", label: "Area" },
];

export const SCALES = [
  { value: "normal", short: "Auto", label: "Linear price scale" },
  { value: "logarithm", short: "Log", label: "Logarithmic price scale", hotkey: "alt+l" },
  { value: "percentage", short: "%", label: "Percent from the first visible bar", hotkey: "alt+p" },
] as const;

export type Scale = (typeof SCALES)[number]["value"];

export const FRAMES = [
  { value: "1Min", short: "1m", label: "1 minute" },
  { value: "5Min", short: "5m", label: "5 minutes" },
  { value: "15Min", short: "15m", label: "15 minutes" },
  { value: "1Hour", short: "1h", label: "1 hour" },
  { value: "1Day", short: "1D", label: "1 day" },
] as const;

export interface SeriesLineData {
  label: string;
  data: { time: UTCTimestamp; value: number }[];
}

export interface HistogramPoint {
  time: UTCTimestamp;
  value: number;
  up: boolean;
}

export const toUtcSeconds = (ms: number): UTCTimestamp => Math.floor(ms / 1000) as UTCTimestamp;

export function dedupeOhlcBars(bars: OhlcBar[]): OhlcBar[] {
  const bySec = new Map<number, OhlcBar>();
  for (const bar of bars) {
    if (!Number.isFinite(bar.timestamp) || !Number.isFinite(bar.close)) continue;
    const sec = Math.floor(bar.timestamp / 1000);
    bySec.set(sec, { ...bar, timestamp: sec * 1000 });
  }
  return [...bySec.entries()].sort((a, b) => a[0] - b[0]).map(([, bar]) => bar);
}

function smaLine(bars: OhlcBar[], period: number): { time: UTCTimestamp; value: number }[] {
  const n = Math.max(1, Math.round(period));
  if (bars.length < n) return [];
  const out: { time: UTCTimestamp; value: number }[] = [];
  let sum = 0;
  for (let i = 0; i < bars.length; i += 1) {
    const close = bars[i]?.close ?? 0;
    sum += close;
    if (i >= n) sum -= bars[i - n]?.close ?? 0;
    if (i >= n - 1) {
      out.push({ time: toUtcSeconds(bars[i]?.timestamp ?? 0), value: sum / n });
    }
  }
  return out;
}

function emaValues(values: number[], period: number): (number | null)[] {
  const n = Math.max(1, Math.round(period));
  if (values.length < n) return values.map(() => null);
  const k = 2 / (n + 1);
  const out: (number | null)[] = new Array(values.length).fill(null);
  let seed = 0;
  for (let i = 0; i < n; i += 1) seed += values[i] ?? 0;
  let prev = seed / n;
  out[n - 1] = prev;
  for (let i = n; i < values.length; i += 1) {
    prev = ((values[i] ?? 0) - prev) * k + prev;
    out[i] = prev;
  }
  return out;
}

export function computeMA(bars: OhlcBar[], periods = [5, 10, 30, 60]): SeriesLineData[] {
  return periods
    .filter((p) => Number.isFinite(p) && p >= 1)
    .map((p) => ({
      label: `MA${Math.round(p)}`,
      data: smaLine(bars, p),
    }));
}

export function computeEMA(bars: OhlcBar[], periods = [12, 26]): SeriesLineData[] {
  const closes = bars.map((b) => b.close);
  return periods
    .filter((p) => Number.isFinite(p) && p >= 1)
    .map((p) => {
      const vals = emaValues(closes, p);
      const data: { time: UTCTimestamp; value: number }[] = [];
      for (let i = 0; i < bars.length; i += 1) {
        const v = vals[i];
        if (v != null && Number.isFinite(v)) {
          data.push({ time: toUtcSeconds(bars[i]?.timestamp ?? 0), value: v });
        }
      }
      return { label: `EMA${Math.round(p)}`, data };
    });
}

export function computeSMA(bars: OhlcBar[], periods = [20, 50]): SeriesLineData[] {
  return periods
    .filter((p) => Number.isFinite(p) && p >= 1)
    .map((p) => {
      const n = Math.max(1, Math.round(p));
      if (bars.length < n) return { label: `SMMA${n}`, data: [] };
      const data: { time: UTCTimestamp; value: number }[] = [];
      let sum = 0;
      for (let i = 0; i < n; i += 1) sum += bars[i]?.close ?? 0;
      let prev = sum / n;
      data.push({ time: toUtcSeconds(bars[n - 1]?.timestamp ?? 0), value: prev });
      for (let i = n; i < bars.length; i += 1) {
        prev = (prev * (n - 1) + (bars[i]?.close ?? 0)) / n;
        data.push({ time: toUtcSeconds(bars[i]?.timestamp ?? 0), value: prev });
      }
      return { label: `SMMA${n}`, data };
    });
}

export function computeBOLL(bars: OhlcBar[], params = [20, 2]): SeriesLineData[] {
  const n = Math.max(2, Math.round(params[0] ?? 20));
  const mult = Number.isFinite(params[1]) && (params[1] ?? 0) > 0 ? (params[1] ?? 2) : 2;
  if (bars.length < n) {
    return [
      { label: "UP", data: [] },
      { label: "MID", data: [] },
      { label: "DN", data: [] },
    ];
  }
  const upper: { time: UTCTimestamp; value: number }[] = [];
  const middle: { time: UTCTimestamp; value: number }[] = [];
  const lower: { time: UTCTimestamp; value: number }[] = [];
  for (let i = n - 1; i < bars.length; i += 1) {
    let sum = 0;
    for (let j = i - n + 1; j <= i; j += 1) sum += bars[j]?.close ?? 0;
    const mean = sum / n;
    let sq = 0;
    for (let j = i - n + 1; j <= i; j += 1) {
      const diff = (bars[j]?.close ?? 0) - mean;
      sq += diff * diff;
    }
    const std = Math.sqrt(sq / n);
    const t = toUtcSeconds(bars[i]?.timestamp ?? 0);
    upper.push({ time: t, value: mean + mult * std });
    middle.push({ time: t, value: mean });
    lower.push({ time: t, value: mean - mult * std });
  }
  return [
    { label: "UP", data: upper },
    { label: "MID", data: middle },
    { label: "DN", data: lower },
  ];
}

export function computeVOL(
  bars: OhlcBar[],
  periods = [5, 10],
): { histogram: HistogramPoint[]; lines: SeriesLineData[] } {
  const histogram: HistogramPoint[] = bars.map((bar) => ({
    time: toUtcSeconds(bar.timestamp),
    value: Math.max(0, bar.volume ?? 0),
    up: bar.close >= bar.open,
  }));
  const volBars: OhlcBar[] = bars.map((bar) => ({
    ...bar,
    close: Math.max(0, bar.volume ?? 0),
  }));
  const lines = periods
    .filter((p) => Number.isFinite(p) && p >= 1)
    .map((p) => ({
      label: `VOL${Math.round(p)}`,
      data: smaLine(volBars, p),
    }));
  return { histogram, lines };
}

export function computeRSI(bars: OhlcBar[], params = [14]): SeriesLineData {
  const n = Math.max(1, Math.round(params[0] ?? 14));
  if (bars.length <= n) return { label: `RSI${n}`, data: [] };
  let gains = 0;
  let losses = 0;
  for (let i = 1; i <= n; i += 1) {
    const diff = (bars[i]?.close ?? 0) - (bars[i - 1]?.close ?? 0);
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }
  let avgGain = gains / n;
  let avgLoss = losses / n;
  const rsiOf = (g: number, l: number) => (l === 0 ? 100 : g === 0 ? 0 : 100 - 100 / (1 + g / l));
  const data: { time: UTCTimestamp; value: number }[] = [
    { time: toUtcSeconds(bars[n]?.timestamp ?? 0), value: rsiOf(avgGain, avgLoss) },
  ];
  for (let i = n + 1; i < bars.length; i += 1) {
    const diff = (bars[i]?.close ?? 0) - (bars[i - 1]?.close ?? 0);
    const gain = Math.max(diff, 0);
    const loss = Math.max(-diff, 0);
    avgGain = (avgGain * (n - 1) + gain) / n;
    avgLoss = (avgLoss * (n - 1) + loss) / n;
    data.push({ time: toUtcSeconds(bars[i]?.timestamp ?? 0), value: rsiOf(avgGain, avgLoss) });
  }
  return { label: `RSI${n}`, data };
}

export function computeMACD(
  bars: OhlcBar[],
  params = [12, 26, 9],
): {
  macd: { time: UTCTimestamp; value: number }[];
  signal: { time: UTCTimestamp; value: number }[];
  histogram: HistogramPoint[];
} {
  const fast = Math.max(1, Math.round(params[0] ?? 12));
  const slow = Math.max(fast + 1, Math.round(params[1] ?? 26));
  const sig = Math.max(1, Math.round(params[2] ?? 9));
  const closes = bars.map((b) => b.close);
  const fastEma = emaValues(closes, fast);
  const slowEma = emaValues(closes, slow);

  const macd: { time: UTCTimestamp; value: number }[] = [];
  const macdVals: number[] = [];
  const macdTimes: UTCTimestamp[] = [];
  for (let i = 0; i < bars.length; i += 1) {
    const f = fastEma[i];
    const s = slowEma[i];
    if (f != null && s != null) {
      const val = f - s;
      const t = toUtcSeconds(bars[i]?.timestamp ?? 0);
      macd.push({ time: t, value: val });
      macdVals.push(val);
      macdTimes.push(t);
    }
  }

  const sigEma = emaValues(macdVals, sig);
  const signal: { time: UTCTimestamp; value: number }[] = [];
  const histogram: HistogramPoint[] = [];
  for (let i = 0; i < macdVals.length; i += 1) {
    const s = sigEma[i];
    const m = macdVals[i];
    const t = macdTimes[i];
    if (s != null && m != null && t != null) {
      signal.push({ time: t, value: s });
      const hist = m - s;
      histogram.push({ time: t, value: hist, up: hist >= 0 });
    }
  }
  return { macd, signal, histogram };
}
