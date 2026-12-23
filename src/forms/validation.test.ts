import { describe, expect, it } from "vitest";
import {
  matchesPhrase,
  normalizeSymbol,
  orderSummaryText,
  parseFlexibleNumber,
  slugifyStrategyName,
  validateBacktestBounds,
  validateOrderFields,
  validateRangeNumber,
  validateReason,
  validateWebhookUrl,
} from "./validation";

describe("normalizeSymbol", () => {
  it("trims and uppercases stock symbols", () => {
    expect(normalizeSymbol("  spus ")).toBe("SPUS");
    expect(normalizeSymbol("brk.b")).toBe("BRK.B");
  });

  it("normalizes crypto pairs with separators or concatenated quote currencies", () => {
    expect(normalizeSymbol("btc-usd")).toBe("BTC/USD");
    expect(normalizeSymbol("eth usd")).toBe("ETH/USD");
    expect(normalizeSymbol("sol_usdt")).toBe("SOL/USDT");
    expect(normalizeSymbol("btcusd")).toBe("BTC/USD");
    expect(normalizeSymbol("ethusdc")).toBe("ETH/USDC");
  });

  it("does not corrupt normal equity tickers ending in USD-like suffixes", () => {
    expect(normalizeSymbol("SPY")).toBe("SPY");
    expect(normalizeSymbol("AAPL")).toBe("AAPL");
    expect(normalizeSymbol("")).toBe("");
  });
});

describe("parseFlexibleNumber", () => {
  it("strips currency symbols, commas, percent signs, and spaces", () => {
    expect(parseFlexibleNumber("$1,250.50")).toBe(1250.5);
    expect(parseFlexibleNumber("15%")).toBe(15);
    expect(parseFlexibleNumber(" 1 000 ")).toBe(1000);
    expect(parseFlexibleNumber("-42.5")).toBe(-42.5);
  });

  it("returns null for empty strings and NaN for invalid tokens", () => {
    expect(parseFlexibleNumber("   ")).toBeNull();
    expect(Number.isNaN(parseFlexibleNumber("12abc"))).toBe(true);
    expect(Number.isNaN(parseFlexibleNumber("$"))).toBe(true);
  });
});

describe("slugifyStrategyName", () => {
  it("converts human titles into clean lowercase slugs", () => {
    expect(slugifyStrategyName("Halal Momentum (20-day)")).toBe("halal-momentum-20-day");
    expect(slugifyStrategyName("  ---My Strategy!!!  ")).toBe("my-strategy");
  });
});

describe("matchesPhrase & validateReason", () => {
  it("matches confirmation phrases case-insensitively with trimming", () => {
    expect(matchesPhrase(" halt ", "HALT")).toBe(true);
    expect(matchesPhrase("confirm", "CONFIRM")).toBe(true);
    expect(matchesPhrase("nope", "HALT")).toBe(false);
    expect(matchesPhrase("", "")).toBe(false);
  });

  it("returns actionable reason messages when too short", () => {
    expect(validateReason("")).toContain("at least 3 characters");
    expect(validateReason("ab")).toContain("1 more character");
    expect(validateReason("ops")).toBeNull();
  });
});

describe("validateWebhookUrl & validateRangeNumber", () => {
  it("accepts blank, https, and localhost http URLs and rejects invalid values", () => {
    expect(validateWebhookUrl("")).toBeNull();
    expect(validateWebhookUrl("https://hooks.slack.com/services/T/B/X")).toBeNull();
    expect(validateWebhookUrl("http://localhost:8080/hook")).toBeNull();
    expect(validateWebhookUrl("ftp://example.com")).not.toBeNull();
    expect(validateWebhookUrl("not-a-url")).not.toBeNull();
  });

  it("validates numeric bounds cleanly", () => {
    expect(validateRangeNumber(10, 1, 50, "%")).toBeNull();
    expect(validateRangeNumber(0, 1, 50, "%")).toContain("between 1 and 50 %");
  });
});

describe("validateOrderFields & orderSummaryText", () => {
  const base = {
    symbol: "SPUS",
    side: "buy" as const,
    type: "limit" as const,
    kind: "standard" as const,
    qty: "10",
    limit: "42.10",
    stop: "",
    trail: "2",
    trailUnit: "pct" as const,
    takeProfit: "",
    stopLoss: "",
    display: "",
    live: false,
    typedConfirm: "",
    referencePrice: 42.0,
  };

  it("passes valid limit orders and renders plain-English summary", () => {
    expect(validateOrderFields(base)).toEqual({});
    expect(orderSummaryText(base)).toBe("Buy 10 SPUS · Limit @ $42.10 · Est. $421.00");
  });

  it("flags invalid quantity, missing limit, bracket inversions, and live confirmation", () => {
    const errs = validateOrderFields({
      ...base,
      qty: "0",
      limit: "",
      live: true,
      typedConfirm: "",
    });
    expect(errs.qty).toBeDefined();
    expect(errs.limit).toBeDefined();
    expect(errs.confirm).toBeDefined();

    const bracketErrs = validateOrderFields({
      ...base,
      kind: "bracket",
      takeProfit: "40",
      stopLoss: "45",
    });
    expect(bracketErrs.takeProfit).toContain("above stop loss");

    const liveOk = validateOrderFields({
      ...base,
      live: true,
      typedConfirm: "confirm",
    });
    expect(liveOk.confirm).toBeUndefined();
  });
});

describe("validateBacktestBounds", () => {
  it("accepts valid ranges and catches inverted bounds", () => {
    expect(
      validateBacktestBounds({
        years: 4,
        windowFrom: 20,
        windowTo: 120,
        windowStep: 20,
        topFrom: 3,
        topTo: 8,
        momentum: "5, 10, 20",
      }),
    ).toEqual({});

    const errs = validateBacktestBounds({
      years: 10,
      windowFrom: 120,
      windowTo: 60,
      windowStep: 0,
      topFrom: 10,
      topTo: 4,
      momentum: "5, bad",
    });
    expect(errs.years).toBeDefined();
    expect(errs.windowTo).toBeDefined();
    expect(errs.windowStep).toBeDefined();
    expect(errs.topTo).toBeDefined();
    expect(errs.momentum).toBeDefined();
  });
});
