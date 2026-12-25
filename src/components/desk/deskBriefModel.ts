export interface BriefPositionInput {
  symbol: string;
  value: number;
  unrealized_pl: number;
  weight: number;
  gain_pct: number | null;
}

export interface DeskBriefInput {
  positions: BriefPositionInput[];
  equity: number | null | undefined;
  cash: number | null | undefined;
  openOrdersCount: number;
  marketOpen?: boolean | null;
  concentrationThreshold?: number;
}

export interface DeskBrief {
  sessionLabel: "Market open" | "Market closed" | "Session unknown";
  investedPct: number | null;
  cashPct: number | null;
  topWinner: BriefPositionInput | null;
  largestDrag: BriefPositionInput | null;
  overweight: BriefPositionInput[];
  openOrdersCount: number;
  headline: string;
}

const DEFAULT_CONCENTRATION_THRESHOLD = 0.15;

/**
 * Computes a deterministic, zero-noise daily portfolio brief from live or simulated holdings.
 * Surfaces only decision-relevant metrics: cash vs invested split, best/worst mover, and concentration flags.
 */
export function computeDeskBrief(input: DeskBriefInput): DeskBrief {
  const threshold = input.concentrationThreshold ?? DEFAULT_CONCENTRATION_THRESHOLD;
  const positions = input.positions.filter((p) => Math.abs(p.value) >= 0.01);
  const invested = positions.reduce((sum, p) => sum + Math.abs(p.value), 0);
  const equity = input.equity && input.equity > 0 ? input.equity : null;
  const cash = input.cash != null && Number.isFinite(input.cash) ? Math.max(0, input.cash) : null;

  const investedPct = equity ? invested / equity : null;
  const cashPct = equity && cash != null ? cash / equity : null;

  const sortedByPl = [...positions].sort((a, b) => b.unrealized_pl - a.unrealized_pl);
  const best = sortedByPl[0];
  const worst = sortedByPl[sortedByPl.length - 1];

  const topWinner = best && best.unrealized_pl > 0 ? best : null;
  const largestDrag = worst && worst.unrealized_pl < 0 ? worst : null;

  const overweight = positions
    .filter((p) => p.weight > threshold)
    .sort((a, b) => b.weight - a.weight);

  const sessionLabel: DeskBrief["sessionLabel"] =
    input.marketOpen === true
      ? "Market open"
      : input.marketOpen === false
        ? "Market closed"
        : "Session unknown";

  let headline: string;
  if (positions.length === 0) {
    headline = "100% cash — no open positions.";
  } else if (overweight.length > 0) {
    const top = overweight[0] as BriefPositionInput;
    headline = `${top.symbol} is ${(top.weight * 100).toFixed(1)}% of portfolio (above ${(threshold * 100).toFixed(0)}% guideline).`;
  } else if (topWinner && largestDrag) {
    headline = `${topWinner.symbol} leads gains while ${largestDrag.symbol} is the main drag across ${positions.length} holdings.`;
  } else if (topWinner) {
    headline = `All ${positions.length} holdings positive, led by ${topWinner.symbol}.`;
  } else if (largestDrag) {
    headline = `${largestDrag.symbol} leads unrealized drawdown across ${positions.length} holdings.`;
  } else {
    headline = `${positions.length} open position${positions.length === 1 ? "" : "s"} flat on the session.`;
  }

  return {
    sessionLabel,
    investedPct,
    cashPct,
    topWinner,
    largestDrag,
    overweight,
    openOrdersCount: input.openOrdersCount,
    headline,
  };
}
