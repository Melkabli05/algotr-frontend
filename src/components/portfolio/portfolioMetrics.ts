import type { components } from "../../api/schema";
import type { Mark, Point } from "../EquityChart";

export type Period = "1D" | "1W" | "1M" | "3M" | "1A";
export type EquityMetricMode = "equity" | "pnl" | "drawdown";
export type PositionPnlMetric = "pl" | "pct";

type ApiPosition = components["schemas"]["Position"];

export interface LiveQuote {
  bid_price: number;
  ask_price: number;
  time?: string;
}

export interface EquitySeriesPoint {
  timestamp: number;
  time: string;
  label: string;
  equity: number;
  benchmark: number | null;
  pnl: number;
  pnlPct: number;
  drawdownPct: number;
  mark?: { side: "buy" | "sell"; text: string };
}

export interface EquitySummary {
  current: number;
  start: number;
  pnl: number;
  pnlPct: number;
  maxDrawdownPct: number;
  high: number;
  low: number;
  benchmarkPnlPct: number | null;
  alphaPct: number | null;
}

export interface PositionRowLike {
  symbol: string;
  asset_class?: string | null;
  side: string;
  qty: number;
  avg_entry_price: number;
  current_price: number;
  market_value: number;
  unrealized_pl: number;
  price: number;
  value: number;
  weight: number;
  gain_pct: number | null;
}

export interface PositionPnlItem {
  symbol: string;
  assetClass: string;
  qty: number;
  avgEntry: number;
  price: number;
  value: number;
  cost: number;
  unrealizedPl: number;
  gainPct: number;
  weight: number;
}

export interface PortfolioPnlSummary {
  totalValue: number;
  totalCost: number;
  totalUnrealizedPl: number;
  totalReturnPct: number;
  investedWeight: number;
  winners: number;
  losers: number;
  flat: number;
  best: PositionPnlItem | null;
  worst: PositionPnlItem | null;
}

export interface IntradayPnlPoint {
  timestamp: number;
  label: string;
  pnl: number;
  pnlPct: number;
}

export function formatTickLabel(timestamp: number, period: Period): string {
  const date = new Date(timestamp);
  if (period === "1D") {
    return date.toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  }
  if (period === "1W") {
    return date.toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      hour12: false,
    });
  }
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

function dedupeAndSort(points: Point[]): { timestamp: number; time: string; value: number }[] {
  const byTs = new Map<number, { timestamp: number; time: string; value: number }>();
  for (const point of points) {
    const timestamp = new Date(point.time).getTime();
    if (!Number.isFinite(timestamp) || !Number.isFinite(point.value)) continue;
    byTs.set(timestamp, { timestamp, time: point.time, value: point.value });
  }
  return [...byTs.values()].sort((a, b) => a.timestamp - b.timestamp);
}

export function buildEquitySeries(
  equityPoints: Point[],
  benchmarkPoints: Point[],
  marks: Mark[],
  period: Period,
): EquitySeriesPoint[] {
  const eq = dedupeAndSort(equityPoints);
  if (eq.length === 0) return [];

  const startEquity = eq[0]?.value ?? 0;
  const bench = dedupeAndSort(benchmarkPoints);
  const benchStart = bench[0]?.value ?? 0;

  const markByDay = new Map<string, { side: "buy" | "sell"; text: string }>();
  for (const mark of marks) {
    const dayKey = mark.time.slice(0, 10);
    markByDay.set(dayKey, { side: mark.side, text: mark.text });
  }

  let benchIndex = 0;
  let peak = -Infinity;
  const usedMarkDays = new Set<string>();

  return eq.map((point) => {
    while (
      benchIndex + 1 < bench.length &&
      (bench[benchIndex + 1]?.timestamp ?? Infinity) <= point.timestamp
    ) {
      benchIndex += 1;
    }
    const benchPoint = bench.length > 0 && benchStart > 0 ? bench[benchIndex] : undefined;
    const benchmark =
      benchPoint && benchStart > 0
        ? Number(((benchPoint.value / benchStart) * startEquity).toFixed(2))
        : null;

    peak = Math.max(peak, point.value);
    const drawdownPct = peak > 0 ? point.value / peak - 1 : 0;
    const pnl = point.value - startEquity;
    const pnlPct = startEquity > 0 ? pnl / startEquity : 0;

    const dayKey = point.time.slice(0, 10);
    let mark: { side: "buy" | "sell"; text: string } | undefined;
    if (!usedMarkDays.has(dayKey) && markByDay.has(dayKey)) {
      mark = markByDay.get(dayKey);
      usedMarkDays.add(dayKey);
    }

    return {
      timestamp: point.timestamp,
      time: point.time,
      label: formatTickLabel(point.timestamp, period),
      equity: Number(point.value.toFixed(2)),
      benchmark,
      pnl: Number(pnl.toFixed(2)),
      pnlPct,
      drawdownPct,
      mark,
    };
  });
}

export function appendLiveEquityTick(
  series: EquitySeriesPoint[],
  nextEquity: number,
  nowMs: number,
  period: Period,
  nextBenchmark?: number | null,
  maxPoints = 180,
): EquitySeriesPoint[] {
  if (!Number.isFinite(nextEquity)) return series;
  const cleanEquity = Number(nextEquity.toFixed(2));
  const timeIso = new Date(nowMs).toISOString();
  const label = formatTickLabel(nowMs, period);

  if (series.length === 0) {
    return [
      {
        timestamp: nowMs,
        time: timeIso,
        label,
        equity: cleanEquity,
        benchmark: nextBenchmark ?? null,
        pnl: 0,
        pnlPct: 0,
        drawdownPct: 0,
      },
    ];
  }

  const last = series[series.length - 1];
  const base =
    last && nowMs - last.timestamp < 500
      ? series.slice(0, -1)
      : series.length >= maxPoints
        ? series.slice(series.length - maxPoints + 1)
        : series;

  const startEquity = base[0]?.equity ?? cleanEquity;
  let peak = cleanEquity;
  for (const pt of base) {
    if (pt.equity > peak) peak = pt.equity;
  }

  const benchmark = nextBenchmark !== undefined ? nextBenchmark : (last?.benchmark ?? null);
  const pnl = Number((cleanEquity - startEquity).toFixed(2));
  const pnlPct = startEquity > 0 ? pnl / startEquity : 0;
  const drawdownPct = peak > 0 ? cleanEquity / peak - 1 : 0;

  return [
    ...base,
    {
      timestamp: nowMs,
      time: timeIso,
      label,
      equity: cleanEquity,
      benchmark: benchmark != null ? Number(benchmark.toFixed(2)) : null,
      pnl,
      pnlPct,
      drawdownPct,
    },
  ];
}

export function summarizeEquitySeries(series: EquitySeriesPoint[]): EquitySummary {
  if (series.length === 0) {
    return {
      current: 0,
      start: 0,
      pnl: 0,
      pnlPct: 0,
      maxDrawdownPct: 0,
      high: 0,
      low: 0,
      benchmarkPnlPct: null,
      alphaPct: null,
    };
  }
  const first = series[0];
  const last = series[series.length - 1];
  if (!first || !last) {
    return {
      current: 0,
      start: 0,
      pnl: 0,
      pnlPct: 0,
      maxDrawdownPct: 0,
      high: 0,
      low: 0,
      benchmarkPnlPct: null,
      alphaPct: null,
    };
  }
  let maxDrawdownPct = 0;
  let high = -Infinity;
  let low = Infinity;
  for (const pt of series) {
    if (pt.drawdownPct < maxDrawdownPct) maxDrawdownPct = pt.drawdownPct;
    if (pt.equity > high) high = pt.equity;
    if (pt.equity < low) low = pt.equity;
  }
  const pnl = Number((last.equity - first.equity).toFixed(2));
  const pnlPct = first.equity > 0 ? pnl / first.equity : 0;
  const benchmarkPnlPct =
    first.benchmark && first.benchmark > 0 && last.benchmark != null
      ? (last.benchmark - first.benchmark) / first.benchmark
      : null;
  const alphaPct = benchmarkPnlPct != null ? pnlPct - benchmarkPnlPct : null;

  return {
    current: last.equity,
    start: first.equity,
    pnl,
    pnlPct,
    maxDrawdownPct,
    high,
    low,
    benchmarkPnlPct,
    alphaPct,
  };
}

export function computeLiveEquityFromStream(
  accountEquity: number,
  positions: ApiPosition[],
  quotes: Record<string, LiveQuote>,
): number {
  if (!Number.isFinite(accountEquity) || accountEquity <= 0) return accountEquity;
  let delta = 0;
  for (const pos of positions) {
    const quote = quotes[pos.symbol] ?? quotes[pos.symbol.replace(/USD$/, "/USD")];
    if (!quote || quote.bid_price <= 0 || quote.ask_price <= 0) continue;
    const mid = (quote.bid_price + quote.ask_price) / 2;
    delta += (mid - pos.current_price) * pos.qty;
  }
  return Number((accountEquity + delta).toFixed(2));
}

export function buildPositionPnlData(rows: PositionRowLike[]): PositionPnlItem[] {
  return rows
    .map((row) => {
      const cost = row.qty * row.avg_entry_price;
      const gainPct = row.gain_pct ?? (cost !== 0 ? row.unrealized_pl / cost : 0);
      return {
        symbol: row.symbol,
        assetClass: row.asset_class ?? "us_equity",
        qty: row.qty,
        avgEntry: row.avg_entry_price,
        price: row.price,
        value: Number(row.value.toFixed(2)),
        cost: Number(cost.toFixed(2)),
        unrealizedPl: Number(row.unrealized_pl.toFixed(2)),
        gainPct,
        weight: row.weight,
      };
    })
    .sort((a, b) => b.unrealizedPl - a.unrealizedPl);
}

export function summarizePortfolioPnl(
  items: PositionPnlItem[],
  equity: number,
): PortfolioPnlSummary {
  if (items.length === 0) {
    return {
      totalValue: 0,
      totalCost: 0,
      totalUnrealizedPl: 0,
      totalReturnPct: 0,
      investedWeight: 0,
      winners: 0,
      losers: 0,
      flat: 0,
      best: null,
      worst: null,
    };
  }

  let totalValue = 0;
  let totalCost = 0;
  let totalUnrealizedPl = 0;
  let winners = 0;
  let losers = 0;
  let flat = 0;
  let best: PositionPnlItem = items[0] as PositionPnlItem;
  let worst: PositionPnlItem = items[0] as PositionPnlItem;

  for (const item of items) {
    totalValue += item.value;
    totalCost += item.cost;
    totalUnrealizedPl += item.unrealizedPl;
    if (item.unrealizedPl > 0.005) winners += 1;
    else if (item.unrealizedPl < -0.005) losers += 1;
    else flat += 1;
    if (item.unrealizedPl > best.unrealizedPl) best = item;
    if (item.unrealizedPl < worst.unrealizedPl) worst = item;
  }

  const totalReturnPct = totalCost > 0 ? totalUnrealizedPl / totalCost : 0;
  const investedWeight = equity > 0 ? totalValue / equity : 0;

  return {
    totalValue: Number(totalValue.toFixed(2)),
    totalCost: Number(totalCost.toFixed(2)),
    totalUnrealizedPl: Number(totalUnrealizedPl.toFixed(2)),
    totalReturnPct,
    investedWeight,
    winners,
    losers,
    flat,
    best,
    worst,
  };
}

export function appendIntradayPnlTick(
  points: IntradayPnlPoint[],
  pnl: number,
  totalCost: number,
  nowMs: number,
  maxPoints = 90,
): IntradayPnlPoint[] {
  const cleanPnl = Number(pnl.toFixed(2));
  const pnlPct = totalCost > 0 ? cleanPnl / totalCost : 0;
  const label = new Date(nowMs).toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const next = { timestamp: nowMs, label, pnl: cleanPnl, pnlPct };
  if (points.length === 0) return [next];
  const trimmed = points.length >= maxPoints ? points.slice(points.length - maxPoints + 1) : points;
  return [...trimmed, next];
}

/* ============================================================================
   Deterministic Simulated Stream (Fallback when trading API is offline)
   ============================================================================ */

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PERIOD_SIM: Record<
  Period,
  { points: number; stepMs: number; startEquity: number; drift: number; vol: number; seed: number }
> = {
  "1D": {
    points: 60,
    stepMs: 5 * 60_000,
    startEquity: 126_480,
    drift: 0.00024,
    vol: 0.0018,
    seed: 101,
  },
  "1W": {
    points: 56,
    stepMs: 3 * 3600_000,
    startEquity: 124_150,
    drift: 0.00058,
    vol: 0.0036,
    seed: 202,
  },
  "1M": {
    points: 30,
    stepMs: 24 * 3600_000,
    startEquity: 119_800,
    drift: 0.0021,
    vol: 0.0075,
    seed: 303,
  },
  "3M": {
    points: 64,
    stepMs: 36 * 3600_000,
    startEquity: 114_200,
    drift: 0.0017,
    vol: 0.0082,
    seed: 404,
  },
  "1A": {
    points: 72,
    stepMs: 5 * 24 * 3600_000,
    startEquity: 100_000,
    drift: 0.0036,
    vol: 0.0125,
    seed: 505,
  },
};

export function generateSimulatedEquitySeries(
  period: Period,
  nowMs = Date.now(),
  targetEndEquity?: number,
): EquitySeriesPoint[] {
  const cfg = PERIOD_SIM[period];
  const rand = mulberry32(cfg.seed);
  const equityPoints: Point[] = [];
  const benchPoints: Point[] = [];
  const marks: Mark[] = [];

  let eq = cfg.startEquity;
  let spy = 540;
  const originMs = nowMs - (cfg.points - 1) * cfg.stepMs;

  for (let i = 0; i < cfg.points; i += 1) {
    const ts = originMs + i * cfg.stepMs;
    const iso = new Date(ts).toISOString();
    if (i > 0) {
      const shockEq = (rand() - 0.48) * 2 * cfg.vol + cfg.drift;
      const shockSpy = (rand() - 0.49) * 1.8 * cfg.vol + cfg.drift * 0.72;
      eq = Math.max(cfg.startEquity * 0.72, eq * (1 + shockEq));
      spy = Math.max(320, spy * (1 + shockSpy));
    }
    equityPoints.push({ time: iso, value: Number(eq.toFixed(2)) });
    benchPoints.push({ time: iso, value: Number(spy.toFixed(2)) });
    if (i === Math.floor(cfg.points * 0.28)) {
      marks.push({ time: iso, side: "buy", text: "SPUS NVDA" });
    } else if (i === Math.floor(cfg.points * 0.68)) {
      marks.push({ time: iso, side: "sell", text: "AMZN" });
    }
  }

  const lastEq = equityPoints[equityPoints.length - 1]?.value;
  if (
    targetEndEquity != null &&
    Number.isFinite(targetEndEquity) &&
    targetEndEquity > 0 &&
    lastEq &&
    lastEq > 0
  ) {
    const scale = targetEndEquity / lastEq;
    for (let i = 0; i < equityPoints.length; i += 1) {
      const pt = equityPoints[i];
      if (!pt) continue;
      pt.value =
        i === equityPoints.length - 1
          ? Number(targetEndEquity.toFixed(2))
          : Number((pt.value * scale).toFixed(2));
    }
  }

  return buildEquitySeries(equityPoints, benchPoints, marks, period);
}

export function stepSimulatedEquity(
  currentEquity: number,
  currentBenchmark: number | null,
  tick: number,
): { equity: number; benchmark: number | null } {
  const wave = Math.sin(tick * 0.85) * 0.00075 + Math.cos(tick * 0.37) * 0.00055 + 0.00008;
  const spyWave = Math.sin(tick * 0.62 + 0.4) * 0.00055 + 0.00005;
  const equity = Number((currentEquity * (1 + wave)).toFixed(2));
  const benchmark =
    currentBenchmark != null ? Number((currentBenchmark * (1 + spyWave)).toFixed(2)) : null;
  return { equity, benchmark };
}

interface SimSeedPosition {
  symbol: string;
  asset_class: string;
  qty: number;
  avg_entry_price: number;
  current_price: number;
  phase: number;
  vol: number;
}

const SIM_POSITIONS_SEED: SimSeedPosition[] = [
  {
    symbol: "SPUS",
    asset_class: "us_equity",
    qty: 580,
    avg_entry_price: 41.2,
    current_price: 44.15,
    phase: 0.4,
    vol: 0.0014,
  },
  {
    symbol: "NVDA",
    asset_class: "us_equity",
    qty: 145,
    avg_entry_price: 128.4,
    current_price: 141.8,
    phase: 1.2,
    vol: 0.0032,
  },
  {
    symbol: "HLAL",
    asset_class: "us_equity",
    qty: 360,
    avg_entry_price: 52.1,
    current_price: 54.65,
    phase: 2.1,
    vol: 0.0012,
  },
  {
    symbol: "MSFT",
    asset_class: "us_equity",
    qty: 42,
    avg_entry_price: 432.5,
    current_price: 448.2,
    phase: 2.9,
    vol: 0.0018,
  },
  {
    symbol: "BTCUSD",
    asset_class: "crypto",
    qty: 0.18,
    avg_entry_price: 89400,
    current_price: 94150,
    phase: 0.9,
    vol: 0.0042,
  },
  {
    symbol: "AMZN",
    asset_class: "us_equity",
    qty: 68,
    avg_entry_price: 214.6,
    current_price: 209.15,
    phase: 3.7,
    vol: 0.0022,
  },
  {
    symbol: "UMMA",
    asset_class: "us_equity",
    qty: 420,
    avg_entry_price: 25.8,
    current_price: 24.92,
    phase: 4.5,
    vol: 0.0016,
  },
  {
    symbol: "ETHUSD",
    asset_class: "crypto",
    qty: 3.2,
    avg_entry_price: 3490,
    current_price: 3345,
    phase: 5.2,
    vol: 0.0048,
  },
];

export const SIMULATED_CASH = 14_820;

export function createSimulatedPositions(tick = 0): ApiPosition[] {
  return SIM_POSITIONS_SEED.map((seed) => {
    const move =
      tick === 0
        ? 0
        : Math.sin(tick * 0.55 + seed.phase) * seed.vol +
          Math.cos(tick * 0.23 + seed.phase * 1.7) * seed.vol * 0.65;
    const price = Number((seed.current_price * (1 + move)).toFixed(2));
    const marketValue = Number((seed.qty * price).toFixed(2));
    const cost = seed.qty * seed.avg_entry_price;
    const unrealizedPl = Number((marketValue - cost).toFixed(2));
    return {
      symbol: seed.symbol,
      asset_class: seed.asset_class,
      side: "long",
      qty: seed.qty,
      avg_entry_price: seed.avg_entry_price,
      current_price: price,
      market_value: marketValue,
      unrealized_pl: unrealizedPl,
    };
  });
}

export function generateSimulatedIntradayPnl(
  basePnl: number,
  totalCost: number,
  nowMs = Date.now(),
  count = 36,
): IntradayPnlPoint[] {
  const rand = mulberry32(707);
  const points: IntradayPnlPoint[] = [];
  const stepMs = 60_000;
  let running = basePnl * 0.72;
  const targetStep = (basePnl - running) / Math.max(1, count - 1);

  for (let i = 0; i < count; i += 1) {
    const ts = nowMs - (count - 1 - i) * stepMs;
    if (i === count - 1) {
      running = basePnl;
    } else if (i > 0) {
      running += targetStep + (rand() - 0.48) * Math.max(120, Math.abs(basePnl) * 0.06);
    }
    const cleanPnl = Number(running.toFixed(2));
    points.push({
      timestamp: ts,
      label: new Date(ts).toLocaleTimeString("en-US", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }),
      pnl: cleanPnl,
      pnlPct: totalCost > 0 ? cleanPnl / totalCost : 0,
    });
  }
  return points;
}
