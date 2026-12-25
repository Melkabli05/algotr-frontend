import { renderHook } from "@testing-library/react";
import {
  appendIntradayPnlTick,
  appendLiveEquityTick,
  buildEquitySeries,
  buildPositionPnlData,
  computeLiveEquityFromStream,
  summarizeEquitySeries,
  summarizePortfolioPnl,
} from "./portfolioMetrics";
import { usePortfolioPnlStream } from "./usePortfolioPnlStream";

describe("portfolioMetrics", () => {
  it("builds a deduplicated equity series with rebased benchmark, cumulative PnL, drawdown, and marks", () => {
    const series = buildEquitySeries(
      [
        { time: "2026-11-01T14:30:00Z", value: 100_000 },
        { time: "2026-11-02T14:30:00Z", value: 110_000 },
        { time: "2026-11-03T14:30:00Z", value: 99_000 },
      ],
      [
        { time: "2026-11-01T14:30:00Z", value: 500 },
        { time: "2026-11-02T14:30:00Z", value: 525 },
        { time: "2026-11-03T14:30:00Z", value: 510 },
      ],
      [{ time: "2026-11-02T15:00:00Z", side: "buy", text: "SPUS" }],
      "1M",
    );

    expect(series).toHaveLength(3);
    expect(series[0]).toMatchObject({
      equity: 100_000,
      benchmark: 100_000,
      pnl: 0,
      pnlPct: 0,
      drawdownPct: 0,
    });
    expect(series[1]).toMatchObject({
      equity: 110_000,
      benchmark: 105_000,
      pnl: 10_000,
      pnlPct: 0.1,
      drawdownPct: 0,
      mark: { side: "buy", text: "SPUS" },
    });
    expect(series[2]?.drawdownPct).toBeCloseTo(-0.1, 6);
    expect(series[2]?.benchmark).toBe(102_000);
  });

  it("handles empty equity and position inputs cleanly without generating fake points", () => {
    expect(buildEquitySeries([], [], [], "1M")).toEqual([]);
    expect(summarizeEquitySeries([])).toEqual({
      current: 0,
      start: 0,
      pnl: 0,
      pnlPct: 0,
      maxDrawdownPct: 0,
      high: 0,
      low: 0,
      benchmarkPnlPct: null,
      alphaPct: null,
    });
    expect(summarizePortfolioPnl([], 0)).toEqual({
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
    });
  });

  it("appends live streaming ticks and tracks running peak drawdown and summary metrics", () => {
    const base = buildEquitySeries(
      [
        { time: "2026-11-01T14:30:00Z", value: 100_000 },
        { time: "2026-11-01T14:35:00Z", value: 105_000 },
      ],
      [
        { time: "2026-11-01T14:30:00Z", value: 500 },
        { time: "2026-11-01T14:35:00Z", value: 510 },
      ],
      [],
      "1D",
    );

    const updated = appendLiveEquityTick(
      base,
      102_900,
      new Date("2026-11-01T14:36:00Z").getTime(),
      "1D",
      101_500,
    );

    expect(updated).toHaveLength(3);
    expect(updated[2]?.pnl).toBe(2900);
    expect(updated[2]?.drawdownPct).toBeCloseTo(-0.02, 5);

    const summary = summarizeEquitySeries(updated);
    expect(summary.current).toBe(102_900);
    expect(summary.start).toBe(100_000);
    expect(summary.pnl).toBe(2900);
    expect(summary.pnlPct).toBeCloseTo(0.029, 5);
    expect(summary.maxDrawdownPct).toBeCloseTo(-0.02, 5);
    expect(summary.alphaPct).toBeCloseTo(0.014, 5);
  });

  it("computes real-time mark-to-market equity from live WebSocket quotes", () => {
    const liveEquity = computeLiveEquityFromStream(
      50_000,
      [
        {
          symbol: "SPUS",
          asset_class: "us_equity",
          side: "long",
          qty: 100,
          avg_entry_price: 40,
          current_price: 42,
          market_value: 4200,
          unrealized_pl: 200,
        },
        {
          symbol: "BTCUSD",
          asset_class: "crypto",
          side: "long",
          qty: 0.5,
          avg_entry_price: 80_000,
          current_price: 90_000,
          market_value: 45_000,
          unrealized_pl: 5000,
        },
      ],
      {
        SPUS: { bid_price: 43.5, ask_price: 44.5 },
        "BTC/USD": { bid_price: 91_800, ask_price: 92_200 },
      },
    );
    expect(liveEquity).toBe(51_200);
  });

  it("sorts position PnL data descending and summarizes winners, losers, and return %", () => {
    const items = buildPositionPnlData([
      {
        symbol: "AMZN",
        asset_class: "us_equity",
        side: "long",
        qty: 10,
        avg_entry_price: 200,
        current_price: 190,
        market_value: 1900,
        unrealized_pl: -100,
        price: 190,
        value: 1900,
        weight: 0.19,
        gain_pct: -0.05,
      },
      {
        symbol: "NVDA",
        asset_class: "us_equity",
        side: "long",
        qty: 20,
        avg_entry_price: 100,
        current_price: 120,
        market_value: 2400,
        unrealized_pl: 400,
        price: 120,
        value: 2400,
        weight: 0.24,
        gain_pct: 0.2,
      },
    ]);

    expect(items.map((item) => item.symbol)).toEqual(["NVDA", "AMZN"]);
    const summary = summarizePortfolioPnl(items, 10_000);
    expect(summary.totalValue).toBe(4300);
    expect(summary.totalCost).toBe(4000);
    expect(summary.totalUnrealizedPl).toBe(300);
    expect(summary.totalReturnPct).toBeCloseTo(0.075, 5);
    expect(summary.winners).toBe(1);
    expect(summary.losers).toBe(1);
    expect(summary.best?.symbol).toBe("NVDA");
    expect(summary.worst?.symbol).toBe("AMZN");

    const fixedNow = new Date("2026-12-23T15:00:00Z").getTime();
    const ticks = appendIntradayPnlTick([], 300, 4000, fixedNow, 20);
    expect(ticks).toHaveLength(1);
    expect(ticks[0]?.pnl).toBe(300);
    expect(ticks[0]?.pnlPct).toBeCloseTo(0.075, 5);
  });

  it("never generates simulated positions or intraday ticks when API positions are empty", () => {
    const { result } = renderHook(() =>
      usePortfolioPnlStream({
        apiPositions: undefined,
        apiEquity: undefined,
        quotes: {},
        loading: false,
      }),
    );

    expect(result.current.simulated).toBe(false);
    expect(result.current.rows).toEqual([]);
    expect(result.current.items).toEqual([]);
    expect(result.current.intradayPnl).toEqual([]);
    expect(result.current.effectiveEquity).toBe(0);
  });
});
