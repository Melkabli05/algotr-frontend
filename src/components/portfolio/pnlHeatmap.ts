import type { PositionPnlItem, PositionPnlMetric } from "./portfolioMetrics";

export type HeatmapGroupMode = "sector" | "flat";

export interface HeatmapLeafNode {
  [key: string]: unknown;
  name: string;
  symbol: string;
  sector: string;
  assetClass: string;
  size: number;
  value: number;
  weight: number;
  unrealizedPl: number;
  gainPct: number;
  qty: number;
  price: number;
  avgEntry: number;
  metricValue: number;
}

export interface HeatmapSectorNode {
  [key: string]: unknown;
  name: string;
  sector: string;
  size: number;
  value: number;
  weight: number;
  unrealizedPl: number;
  returnPct: number;
  count: number;
  children: HeatmapLeafNode[];
}

export interface HeatmapSectorSummary {
  sector: string;
  value: number;
  weight: number;
  unrealizedPl: number;
  returnPct: number;
  count: number;
}

export interface HeatmapCellPalette {
  fill: string;
  textColor: string;
  mutedTextColor: string;
  stroke: string;
}

const SHARIAH_ETFS = new Set([
  "SPUS",
  "HLAL",
  "UMMA",
  "SPRE",
  "SPSK",
  "SPY",
  "QQQ",
  "VOO",
  "VTI",
  "ISUS",
  "IGDA",
]);

const TECHNOLOGY = new Set([
  "NVDA",
  "MSFT",
  "AAPL",
  "AVGO",
  "AMD",
  "TSM",
  "ORCL",
  "ADBE",
  "CRM",
  "ASML",
  "QCOM",
  "TXN",
  "GOOGL",
  "GOOG",
  "META",
  "INTC",
  "PANW",
]);

const CONSUMER = new Set([
  "AMZN",
  "TSLA",
  "COST",
  "HD",
  "PG",
  "KO",
  "PEP",
  "NKE",
  "WMT",
  "MCD",
  "SBUX",
  "LOW",
  "TJX",
]);

const HEALTHCARE = new Set([
  "LLY",
  "JNJ",
  "UNH",
  "ABBV",
  "MRK",
  "TMO",
  "ISRG",
  "VRTX",
  "NVO",
  "DHR",
  "PFE",
]);

const ENERGY_INDUSTRIALS = new Set([
  "XOM",
  "CVX",
  "CAT",
  "HON",
  "UNP",
  "GE",
  "DE",
  "COP",
  "SLB",
  "ETN",
  "UPS",
]);

/**
 * Classifies a position ticker into a clear portfolio sector / asset bucket for heatmap grouping.
 */
export function classifySector(symbol: string, assetClass?: string | null): string {
  const clean = symbol.trim().toUpperCase();
  if (assetClass === "crypto" || clean.includes("/") || (/USD$/.test(clean) && clean.length >= 6)) {
    return "Crypto";
  }
  if (SHARIAH_ETFS.has(clean)) return "Shariah & ETFs";
  if (TECHNOLOGY.has(clean)) return "Technology";
  if (CONSUMER.has(clean)) return "Consumer";
  if (HEALTHCARE.has(clean)) return "Healthcare";
  if (ENERGY_INDUSTRIALS.has(clean)) return "Energy & Industrials";
  return "Equities";
}

export interface HeatmapBuildResult {
  sectors: HeatmapSectorSummary[];
  treeData: (HeatmapSectorNode | HeatmapLeafNode)[];
  scaleMax: number;
  totalValue: number;
}

/**
 * Transforms live or simulated position P&L rows into Recharts Treemap data,
 * supporting both sector-clustered and flat asset distributions plus sector filtering.
 */
export function buildHeatmapData(
  items: PositionPnlItem[],
  metric: PositionPnlMetric,
  groupMode: HeatmapGroupMode,
  activeSector: string | null = null,
): HeatmapBuildResult {
  const positiveSized = items.filter((item) => Math.abs(item.value) > 0.01);
  if (positiveSized.length === 0) {
    return { sectors: [], treeData: [], scaleMax: 0, totalValue: 0 };
  }

  const sectorMap = new Map<
    string,
    { value: number; cost: number; weight: number; unrealizedPl: number; leaves: HeatmapLeafNode[] }
  >();

  let totalValue = 0;
  for (const item of positiveSized) {
    const sector = classifySector(item.symbol, item.assetClass);
    const absVal = Math.abs(item.value);
    totalValue += absVal;
    const metricValue = metric === "pct" ? item.gainPct : item.unrealizedPl;

    const leaf: HeatmapLeafNode = {
      name: item.symbol,
      symbol: item.symbol,
      sector,
      assetClass: item.assetClass,
      size: Number(absVal.toFixed(2)),
      value: item.value,
      weight: item.weight,
      unrealizedPl: item.unrealizedPl,
      gainPct: item.gainPct,
      qty: item.qty,
      price: item.price,
      avgEntry: item.avgEntry,
      metricValue,
    };

    const bucket = sectorMap.get(sector) ?? {
      value: 0,
      cost: 0,
      weight: 0,
      unrealizedPl: 0,
      leaves: [],
    };
    bucket.value += absVal;
    bucket.cost += Math.abs(item.cost);
    bucket.weight += item.weight;
    bucket.unrealizedPl += item.unrealizedPl;
    bucket.leaves.push(leaf);
    sectorMap.set(sector, bucket);
  }

  const sectorNodes: HeatmapSectorNode[] = [...sectorMap.entries()]
    .map(([sector, bucket]) => ({
      name: sector,
      sector,
      size: Number(bucket.value.toFixed(2)),
      value: Number(bucket.value.toFixed(2)),
      weight: bucket.weight,
      unrealizedPl: Number(bucket.unrealizedPl.toFixed(2)),
      returnPct: bucket.cost > 0 ? bucket.unrealizedPl / bucket.cost : 0,
      count: bucket.leaves.length,
      children: [...bucket.leaves].sort((a, b) => b.size - a.size),
    }))
    .sort((a, b) => b.size - a.size);

  const sectors: HeatmapSectorSummary[] = sectorNodes.map((node) => ({
    sector: node.sector,
    value: node.value,
    weight: node.weight,
    unrealizedPl: node.unrealizedPl,
    returnPct: node.returnPct,
    count: node.count,
  }));

  const filteredSectors =
    activeSector && sectorMap.has(activeSector)
      ? sectorNodes.filter((node) => node.sector === activeSector)
      : sectorNodes;

  const visibleLeaves = filteredSectors.flatMap((node) => node.children);
  const rawMax = visibleLeaves.reduce((max, leaf) => Math.max(max, Math.abs(leaf.metricValue)), 0);
  // Keep a sensible minimum floor so tiny +/-0.2% ticks don't saturate to deep crimson/emerald
  const scaleMax = metric === "pct" ? Math.max(0.06, rawMax) : Math.max(250, rawMax);

  const treeData: (HeatmapSectorNode | HeatmapLeafNode)[] =
    groupMode === "sector" && !activeSector
      ? filteredSectors
      : [...visibleLeaves].sort((a, b) => b.size - a.size);

  return {
    sectors,
    treeData,
    scaleMax,
    totalValue: Number(totalValue.toFixed(2)),
  };
}

/**
 * Calibrated Material Design 3 diverging heatmap tile colors with WCAG AA text contrast.
 */
export function heatmapCellStyle(
  value: number,
  scaleMax: number,
  dark: boolean,
): HeatmapCellPalette {
  const stroke = dark ? "#141218" : "#fdf8fd";
  const safeMax = scaleMax > 0 ? scaleMax : 1;
  const intensity = Math.min(1, Math.abs(value) / safeMax);

  if (!Number.isFinite(value) || intensity < 0.04) {
    return dark
      ? {
          fill: "#2b2930",
          textColor: "#e6e0e9",
          mutedTextColor: "#cac4d0",
          stroke,
        }
      : {
          fill: "#e6e0e9",
          textColor: "#1d1b20",
          mutedTextColor: "#49454f",
          stroke,
        };
  }

  if (value > 0) {
    if (dark) {
      const fill = intensity > 0.68 ? "#1f6f4a" : intensity > 0.34 ? "#1d553b" : "#1c3f2f";
      return {
        fill,
        textColor: "#f0faf4",
        mutedTextColor: "#c5ebd6",
        stroke,
      };
    }
    const fill = intensity > 0.68 ? "#217a4d" : intensity > 0.34 ? "#64b888" : "#c7ead5";
    const strong = intensity > 0.68;
    return {
      fill,
      textColor: strong ? "#ffffff" : "#0d291a",
      mutedTextColor: strong ? "#d9f5e6" : "#1f4a33",
      stroke,
    };
  }

  if (dark) {
    const fill = intensity > 0.68 ? "#8f2f38" : intensity > 0.34 ? "#6e2a31" : "#4b2328";
    return {
      fill,
      textColor: "#fff2f3",
      mutedTextColor: "#f5c7cb",
      stroke,
    };
  }
  const fill = intensity > 0.68 ? "#b43640" : intensity > 0.34 ? "#df888f" : "#f6d2d5";
  const strong = intensity > 0.68;
  return {
    fill,
    textColor: strong ? "#ffffff" : "#3a0e13",
    mutedTextColor: strong ? "#ffe0e3" : "#5e1c23",
    stroke,
  };
}
