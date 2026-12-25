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
