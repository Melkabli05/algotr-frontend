export type SizeMode = "shares" | "dollars" | "pct";

export interface MaxBuyInput {
  cash: number | null | undefined;
  equity: number | null | undefined;
  heldValue: number;
  price: number | null | undefined;
  maxPositionShare: number | null | undefined;
  isCrypto: boolean;
}

export interface MaxBuyResult {
  qty: number;
  dollars: number;
  limitingFactor: "cash" | "position_limit" | "none";
}

function roundQty(raw: number, isCrypto: boolean): number {
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  if (isCrypto) return Math.floor(raw * 10_000) / 10_000;
  return Math.floor(raw);
}

/**
 * Converts a dollar notional target into an executable share/coin quantity.
 * Rounds down so the computed quantity never exceeds the requested dollar budget.
 */
export function sharesFromDollars(
  dollars: number,
  price: number | null | undefined,
  isCrypto: boolean,
): number {
  if (!Number.isFinite(dollars) || dollars <= 0 || !price || price <= 0) return 0;
  return roundQty(dollars / price, isCrypto);
}

/**
 * Converts a portfolio equity percentage target (e.g. 5 for 5%) into quantity.
 */
export function sharesFromEquityPct(
  pct: number,
  equity: number | null | undefined,
  price: number | null | undefined,
  isCrypto: boolean,
): number {
  if (!Number.isFinite(pct) || pct <= 0 || !equity || equity <= 0 || !price || price <= 0) {
    return 0;
  }
  const dollars = (pct / 100) * equity;
  return sharesFromDollars(dollars, price, isCrypto);
}

/**
 * Estimates the maximum buy quantity allowed under both available cash and the
 * per-position share-of-equity limit (leaving a tiny 0.5% safety buffer for market
 * ticks so pre-trade checks pass cleanly).
 */
export function computeMaxBuySize(input: MaxBuyInput): MaxBuyResult {
  const { cash, equity, heldValue, price, maxPositionShare, isCrypto } = input;
  if (!price || price <= 0) {
    return { qty: 0, dollars: 0, limitingFactor: "none" };
  }

  const cashBudget = cash != null && cash > 0 ? cash * 0.995 : Number.POSITIVE_INFINITY;
  const posCapDollars =
    equity != null && equity > 0 && maxPositionShare != null && maxPositionShare > 0
      ? Math.max(0, equity * maxPositionShare - Math.max(0, heldValue)) * 0.995
      : Number.POSITIVE_INFINITY;

  if (!Number.isFinite(cashBudget) && !Number.isFinite(posCapDollars)) {
    return { qty: 0, dollars: 0, limitingFactor: "none" };
  }

  const limitingFactor: MaxBuyResult["limitingFactor"] =
    posCapDollars <= cashBudget ? "position_limit" : "cash";
  const maxDollars = Math.min(cashBudget, posCapDollars);
  const qty = roundQty(maxDollars / price, isCrypto);

  return {
    qty,
    dollars: qty * price,
    limitingFactor,
  };
}

export interface OrderImpactInput {
  side: "buy" | "sell";
  qty: number;
  price: number | null | undefined;
  heldValue: number;
  equity: number | null | undefined;
}

export interface OrderImpactResult {
  estimatedCost: number | null;
  positionAfter: number | null;
  shareAfter: number | null;
}

/**
 * Computes immediate local estimates of order notional, resulting position value,
 * and post-trade portfolio weight before the server pre-trade check returns.
 */
export function estimateOrderImpact(input: OrderImpactInput): OrderImpactResult {
  const { side, qty, price, heldValue, equity } = input;
  if (!Number.isFinite(qty) || qty <= 0 || !price || !Number.isFinite(price) || price <= 0) {
    return { estimatedCost: null, positionAfter: null, shareAfter: null };
  }
  const estimatedCost = qty * price;
  const safeHeld = Number.isFinite(heldValue) ? Math.max(0, heldValue) : 0;
  const positionAfter =
    side === "buy" ? safeHeld + estimatedCost : Math.max(0, safeHeld - estimatedCost);
  const shareAfter =
    equity != null && Number.isFinite(equity) && equity > 0 ? positionAfter / equity : null;

  return { estimatedCost, positionAfter, shareAfter };
}
