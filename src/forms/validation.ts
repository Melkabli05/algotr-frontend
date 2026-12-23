const CRYPTO_BASES = new Set([
  "BTC",
  "ETH",
  "SOL",
  "DOGE",
  "XRP",
  "ADA",
  "AVAX",
  "LTC",
  "LINK",
  "DOT",
  "MATIC",
  "UNI",
  "AAVE",
  "BCH",
  "SHIB",
  "XLM",
  "ATOM",
  "NEAR",
  "SUI",
  "APT",
  "ARB",
  "OP",
  "SOLANA",
]);

const QUOTE_CURRENCIES = ["USDT", "USDC", "USD", "EUR", "GBP", "BTC", "ETH"];

/**
 * Normalizes ticker symbols into the venue format used by the terminal:
 * - trims and uppercases equities (`aapl` -> `AAPL`, `brk.b` -> `BRK.B`)
 * - normalizes crypto pairs (`btc-usd`, `btc usd`, `btcusd` -> `BTC/USD`)
 */
export function normalizeSymbol(raw: string): string {
  const trimmed = raw.trim().toUpperCase();
  if (!trimmed) return "";

  const sepMatch = trimmed.match(/^([A-Z0-9]{2,10})[\s\-_/]+([A-Z]{3,5})$/);
  if (sepMatch) {
    const [, base, quote] = sepMatch;
    if (base && quote && QUOTE_CURRENCIES.includes(quote)) {
      return `${base}/${quote}`;
    }
  }

  for (const quote of QUOTE_CURRENCIES) {
    if (trimmed.endsWith(quote) && trimmed.length > quote.length) {
      const base = trimmed.slice(0, -quote.length);
      if (CRYPTO_BASES.has(base)) {
        return `${base}/${quote}`;
      }
    }
  }

  return trimmed.replace(/\s+/g, "");
}

/**
 * Parses flexible numeric input such as "$1,250.50", "15%", or " 1 000 ".
 * Returns `null` for blank input, `NaN` for malformed input, or a finite number.
 */
export function parseFlexibleNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const cleaned = trimmed.replace(/[$,€£%\s]/g, "");
  if (!cleaned || cleaned === "-" || cleaned === "+" || cleaned === ".") {
    return Number.NaN;
  }
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : Number.NaN;
}

/**
 * Derives a clean lowercase URL/API strategy slug from a human title.
 */
export function slugifyStrategyName(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");
}

/**
 * Case-insensitive, whitespace-trimmed confirmation phrase check.
 */
export function matchesPhrase(typed: string, expected: string): boolean {
  const want = expected.trim().toUpperCase();
  if (!want) return false;
  return typed.trim().toUpperCase() === want;
}

/**
 * Validates an audit reason string with actionable feedback.
 */
export function validateReason(reason: string, minLen = 3): string | null {
  const len = reason.trim().length;
  if (len === 0) {
    return `Enter a reason (at least ${minLen} characters).`;
  }
  if (len < minLen) {
    const remaining = minLen - len;
    return `Enter ${remaining} more character${remaining === 1 ? "" : "s"} (minimum ${minLen}).`;
  }
  return null;
}

/**
 * Validates an optional webhook URL. Blank is allowed; non-blank requires https://
 * (or http://localhost / http://127.0.0.1 for local testing).
 */
export function validateWebhookUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const isHttps = parsed.protocol === "https:";
    const isLocalHttp =
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");
    if (!isHttps && !isLocalHttp) {
      return "Use a full https:// URL (e.g. https://hooks.slack.com/...).";
    }
    return null;
  } catch {
    return "Enter a valid https:// URL (e.g. https://hooks.slack.com/...).";
  }
}

export function validateRangeNumber(
  value: number,
  min: number,
  max: number,
  unit = "",
): string | null {
  if (!Number.isFinite(value)) {
    return "Enter a valid number.";
  }
  if (value < min || value > max) {
    const suffix = unit ? ` ${unit}` : "";
    return `Enter a value between ${min} and ${max}${suffix}.`;
  }
  return null;
}

export interface OrderFieldInput {
  symbol: string;
  side: "buy" | "sell";
  type: "market" | "limit" | "stop" | "stop_limit" | "trailing_stop";
  kind: "standard" | "bracket" | "twap" | "vwap" | "iceberg";
  qty: string;
  limit: string;
  stop: string;
  trail: string;
  trailUnit: "pct" | "usd";
  takeProfit: string;
  stopLoss: string;
  display: string;
  live: boolean;
  typedConfirm: string;
  referencePrice?: number | null;
}

export interface OrderFieldErrors {
  symbol?: string;
  qty?: string;
  limit?: string;
  stop?: string;
  trail?: string;
  takeProfit?: string;
  stopLoss?: string;
  display?: string;
  confirm?: string;
}

export function validateOrderFields(input: OrderFieldInput): OrderFieldErrors {
  const errors: OrderFieldErrors = {};
  const sym = normalizeSymbol(input.symbol);
  if (!sym) {
    errors.symbol = "Enter a symbol (e.g. SPUS or BTC/USD).";
  } else if (!/^[A-Z0-9./-]{1,16}$/.test(sym)) {
    errors.symbol = "Use letters, numbers, '.', or '/' only.";
  }

  const qty = parseFlexibleNumber(input.qty);
  if (qty === null) {
    errors.qty = "Enter a quantity greater than 0.";
  } else if (Number.isNaN(qty) || qty <= 0) {
    errors.qty = "Quantity must be a positive number.";
  }

  const needsLimit =
    input.kind === "standard" && (input.type === "limit" || input.type === "stop_limit");
  const limit = parseFlexibleNumber(input.limit);
  if (needsLimit || input.kind === "iceberg") {
    if (limit === null) {
      errors.limit = "Enter a limit price greater than 0.";
    } else if (Number.isNaN(limit) || limit <= 0) {
      errors.limit = "Limit price must be a positive number.";
    }
  } else if (limit !== null && (Number.isNaN(limit) || limit <= 0)) {
    errors.limit = "Limit price must be a positive number.";
  }

  const needsStop =
    input.kind === "standard" && (input.type === "stop" || input.type === "stop_limit");
  if (needsStop) {
    const stop = parseFlexibleNumber(input.stop);
    if (stop === null) {
      errors.stop = "Enter a stop trigger price greater than 0.";
    } else if (Number.isNaN(stop) || stop <= 0) {
      errors.stop = "Stop price must be a positive number.";
    }
  }

  if (input.kind === "standard" && input.type === "trailing_stop") {
    const trail = parseFlexibleNumber(input.trail);
    if (trail === null) {
      errors.trail =
        input.trailUnit === "pct"
          ? "Enter a trail percentage (e.g. 2)."
          : "Enter a trail amount in dollars.";
    } else if (Number.isNaN(trail) || trail <= 0) {
      errors.trail = "Trail offset must be greater than 0.";
    } else if (input.trailUnit === "pct" && trail >= 100) {
      errors.trail = "Trail percentage must be under 100%.";
    }
  }

  if (input.kind === "bracket") {
    const tp = parseFlexibleNumber(input.takeProfit);
    const sl = parseFlexibleNumber(input.stopLoss);
    if (tp === null || Number.isNaN(tp) || tp <= 0) {
      errors.takeProfit = "Enter a positive take-profit price.";
    }
    if (sl === null || Number.isNaN(sl) || sl <= 0) {
      errors.stopLoss = "Enter a positive stop-loss price.";
    }
    if (
      tp !== null &&
      sl !== null &&
      Number.isFinite(tp) &&
      Number.isFinite(sl) &&
      tp > 0 &&
      sl > 0
    ) {
      if (input.side === "buy" && tp <= sl) {
        errors.takeProfit = "For a buy bracket, take profit must be above stop loss.";
      }
      if (input.side === "sell" && tp >= sl) {
        errors.takeProfit = "For a sell bracket, take profit must be below stop loss.";
      }
    }
  }

  if (input.kind === "iceberg") {
    const display = parseFlexibleNumber(input.display);
    if (display === null || Number.isNaN(display) || display <= 0) {
      errors.display = "Enter a visible display quantity greater than 0.";
    } else if (qty !== null && Number.isFinite(qty) && display > qty) {
      errors.display = "Display size cannot exceed total quantity.";
    }
  }

  if (input.live) {
    const typed = input.typedConfirm.trim();
    const expectedQty = input.qty.trim();
    const ok =
      matchesPhrase(typed, "CONFIRM") ||
      (expectedQty.length > 0 && matchesPhrase(typed, expectedQty));
    if (!ok) {
      errors.confirm = expectedQty
        ? `Type ${expectedQty} or CONFIRM to send on live capital.`
        : "Type CONFIRM to send on live capital.";
    }
  }

  return errors;
}

const TYPE_LABEL: Record<OrderFieldInput["type"], string> = {
  market: "Market",
  limit: "Limit",
  stop: "Stop",
  stop_limit: "Stop limit",
  trailing_stop: "Trailing stop",
};

const KIND_LABEL: Record<OrderFieldInput["kind"], string> = {
  standard: "",
  bracket: "Bracket",
  twap: "TWAP",
  vwap: "VWAP",
  iceberg: "Iceberg",
};

/**
 * Produces a concise, plain-English review string for the order ticket summary bar.
 */
export function orderSummaryText(input: OrderFieldInput): string {
  const side = input.side === "buy" ? "Buy" : "Sell";
  const sym = normalizeSymbol(input.symbol) || "—";
  const qtyNum = parseFlexibleNumber(input.qty);
  const qtyText = qtyNum !== null && Number.isFinite(qtyNum) && qtyNum > 0 ? String(qtyNum) : "—";
  const orderLabel = input.kind === "standard" ? TYPE_LABEL[input.type] : KIND_LABEL[input.kind];

  const limitNum = parseFlexibleNumber(input.limit);
  const stopNum = parseFlexibleNumber(input.stop);
  let pricePart = "";
  if (
    (input.kind === "standard" && (input.type === "limit" || input.type === "stop_limit")) ||
    input.kind === "iceberg"
  ) {
    if (limitNum !== null && Number.isFinite(limitNum) && limitNum > 0) {
      pricePart = ` @ $${limitNum.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
    }
  } else if (input.kind === "standard" && input.type === "stop") {
    if (stopNum !== null && Number.isFinite(stopNum) && stopNum > 0) {
      pricePart = ` stop $${stopNum.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
    }
  }

  const estPrice =
    limitNum !== null && Number.isFinite(limitNum) && limitNum > 0
      ? limitNum
      : input.referencePrice && input.referencePrice > 0
        ? input.referencePrice
        : null;

  const estPart =
    qtyNum !== null && Number.isFinite(qtyNum) && qtyNum > 0 && estPrice !== null
      ? ` · Est. $${(qtyNum * estPrice).toLocaleString("en-US", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}`
      : "";

  return `${side} ${qtyText} ${sym} · ${orderLabel}${pricePart}${estPart}`;
}

export interface BacktestBoundsInput {
  years: number;
  windowFrom: number;
  windowTo: number;
  windowStep: number;
  topFrom: number;
  topTo: number;
  momentum: string;
}

export interface BacktestBoundsErrors {
  years?: string;
  windowFrom?: string;
  windowTo?: string;
  windowStep?: string;
  topFrom?: string;
  topTo?: string;
  momentum?: string;
}

export function validateBacktestBounds(input: BacktestBoundsInput): BacktestBoundsErrors {
  const errors: BacktestBoundsErrors = {};
  if (!Number.isFinite(input.years) || input.years < 2 || input.years > 8) {
    errors.years = "Use between 2 and 8 years.";
  }
  if (!Number.isFinite(input.windowFrom) || input.windowFrom < 10 || input.windowFrom > 252) {
    errors.windowFrom = "From must be 10–252 days.";
  }
  if (!Number.isFinite(input.windowTo) || input.windowTo < 10 || input.windowTo > 252) {
    errors.windowTo = "To must be 10–252 days.";
  } else if (Number.isFinite(input.windowFrom) && input.windowTo < input.windowFrom) {
    errors.windowTo = "To must be at least From.";
  }
  if (!Number.isFinite(input.windowStep) || input.windowStep < 1) {
    errors.windowStep = "Step must be at least 1.";
  }
  if (!Number.isFinite(input.topFrom) || input.topFrom < 1 || input.topFrom > 30) {
    errors.topFrom = "Min must be 1–30 funds.";
  }
  if (!Number.isFinite(input.topTo) || input.topTo < 1 || input.topTo > 30) {
    errors.topTo = "Max must be 1–30 funds.";
  } else if (Number.isFinite(input.topFrom) && input.topTo < input.topFrom) {
    errors.topTo = "Max must be at least Min.";
  }
  const trimmedMom = input.momentum.trim();
  if (trimmedMom) {
    const parts = trimmedMom
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean);
    const bad = parts.some((p) => !/^\d+$/.test(p) || Number(p) < 1 || Number(p) > 252);
    if (bad) {
      errors.momentum = "Enter comma-separated days from 1 to 252 (e.g. 5, 10, 20).";
    }
  }
  return errors;
}
