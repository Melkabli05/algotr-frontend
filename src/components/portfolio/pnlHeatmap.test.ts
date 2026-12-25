import { buildHeatmapData, classifySector, heatmapCellStyle } from "./pnlHeatmap";
import type { PositionPnlItem } from "./portfolioMetrics";

const SAMPLE_ITEMS: PositionPnlItem[] = [
  {
    symbol: "SPUS",
    assetClass: "us_equity",
    qty: 580,
    avgEntry: 41.2,
    price: 44.15,
    value: 25_607,
    cost: 23_896,
    unrealizedPl: 1_711,
    gainPct: 0.0716,
    weight: 0.25,
  },
  {
    symbol: "NVDA",
    assetClass: "us_equity",
    qty: 145,
    avgEntry: 128.4,
    price: 141.8,
    value: 20_561,
    cost: 18_618,
    unrealizedPl: 1_943,
    gainPct: 0.1044,
    weight: 0.2,
  },
  {
    symbol: "MSFT",
    assetClass: "us_equity",
    qty: 42,
    avgEntry: 432.5,
    price: 448.2,
    value: 18_824.4,
    cost: 18_165,
    unrealizedPl: 659.4,
    gainPct: 0.0363,
    weight: 0.18,
  },
  {
    symbol: "ETHUSD",
    assetClass: "crypto",
    qty: 3.2,
    avgEntry: 3490,
    price: 3345,
    value: 10_704,
    cost: 11_168,
    unrealizedPl: -464,
    gainPct: -0.0415,
    weight: 0.1,
  },
];

describe("Portfolio P&L heatmap data & sector classification", () => {
  it("classifies tickers into meaningful sectors and asset buckets", () => {
    expect(classifySector("SPUS", "us_equity")).toBe("Shariah & ETFs");
    expect(classifySector("NVDA", "us_equity")).toBe("Technology");
    expect(classifySector("AMZN", "us_equity")).toBe("Consumer");
    expect(classifySector("LLY", "us_equity")).toBe("Healthcare");
    expect(classifySector("XOM", "us_equity")).toBe("Energy & Industrials");
    expect(classifySector("BTCUSD", "crypto")).toBe("Crypto");
    expect(classifySector("BTC/USD")).toBe("Crypto");
    expect(classifySector("ACME", "us_equity")).toBe("Equities");
  });

  it("builds sector-grouped and flat treemap datasets with accurate sector rollups", () => {
    const grouped = buildHeatmapData(SAMPLE_ITEMS, "pct", "sector", null);
    expect(grouped.sectors.map((s) => s.sector)).toEqual([
      "Technology",
      "Shariah & ETFs",
      "Crypto",
    ]);
    expect(grouped.treeData.length).toBe(3);
    const tech = grouped.sectors.find((s) => s.sector === "Technology");
    expect(tech?.count).toBe(2);
    expect(tech?.unrealizedPl).toBeCloseTo(2602.4, 1);
    expect(grouped.scaleMax).toBeCloseTo(0.1044, 4);

    // Filtering by sector flattens to the assets inside that sector
    const filtered = buildHeatmapData(SAMPLE_ITEMS, "pl", "sector", "Technology");
    expect(filtered.treeData.length).toBe(2);
    expect(filtered.treeData.map((n) => n.name)).toEqual(["NVDA", "MSFT"]);

    // Flat mode sorts all assets by market value descending
    const flat = buildHeatmapData(SAMPLE_ITEMS, "pct", "flat", null);
    expect(flat.treeData.map((n) => n.name)).toEqual(["SPUS", "NVDA", "MSFT", "ETHUSD"]);
  });

  it("handles empty inputs gracefully", () => {
    const empty = buildHeatmapData([], "pct", "sector", null);
    expect(empty).toEqual({ sectors: [], treeData: [], scaleMax: 0, totalValue: 0 });
  });

  it("returns calibrated diverging colors with distinct positive, negative, and flat states", () => {
    const darkGain = heatmapCellStyle(0.1, 0.1, true);
    const darkLoss = heatmapCellStyle(-0.1, 0.1, true);
    const darkFlat = heatmapCellStyle(0.001, 0.1, true);

    expect(darkGain.fill).not.toBe(darkLoss.fill);
    expect(darkFlat.fill).not.toBe(darkGain.fill);
    expect(darkFlat.fill).not.toBe(darkLoss.fill);

    const lightGain = heatmapCellStyle(0.08, 0.1, false);
    const lightLoss = heatmapCellStyle(-0.08, 0.1, false);
    expect(lightGain.textColor).toBe("#ffffff");
    expect(lightLoss.textColor).toBe("#ffffff");
  });
});
