import type { components } from "../api/schema";

export type Draft = components["schemas"]["StrategyDraft"];
export type Signal = Draft["signal"];
export type StrategyFile = components["schemas"]["StrategyFile"];
export type Change = components["schemas"]["FieldChange"];

const WORDING: (keyof Draft)[] = ["title", "description", "note"];

export const SIGNALS: Record<Signal, string> = {
  sma: "Price above its average",
  momentum: "Dual momentum",
  donchian: "Donchian breakout",
  multitrend: "Multi-speed trend",
};

export const STRATEGY_LABELS: [keyof Draft, string][] = [
  ["title", "Title"],
  ["universe", "Universe"],
  ["signal", "Signal"],
  ["window", "Window, days"],
  ["lookbacks", "Lookbacks, days"],
  ["top_n", "Holdings"],
  ["target_vol", "Target volatility"],
  ["vol_window", "Volatility window, days"],
  ["trade_rate", "Traded each day"],
  ["band", "No-trade band"],
  ["fee_bps", "Cost per trade, bps"],
  ["fills", "Fills"],
  ["proxy", "Long-history proxy"],
  ["note", "Note"],
];

const SHARES = new Set<keyof Draft>(["target_vol", "trade_rate", "band"]);

export function rewordedOnly(before: Draft, after: Draft): boolean {
  const rule = (draft: Draft) =>
    JSON.stringify(Object.entries(draft).filter(([key]) => !WORDING.includes(key as keyof Draft)));
  return rule(before) === rule(after);
}

export function described(key: keyof Draft, value: unknown): string {
  if (value == null || (Array.isArray(value) && value.length === 0)) return "—";
  if (Array.isArray(value)) return value.join(", ");
  if (SHARES.has(key)) return `${Math.round(Number(value) * 100)}%`;
  if (key === "signal") return SIGNALS[value as Signal] ?? String(value);
  if (key === "fills") return value === "close" ? "Close" : "Next open";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return String(value);
}

export function changed(changes: Change[]): string {
  const label = (field: string) =>
    STRATEGY_LABELS.find(([key]) => key === field)?.[1] ?? field.replace(/_/g, " ");
  return changes
    .map((item) => {
      const field = item.field as keyof Draft;
      return `${label(item.field)} ${described(field, item.before)} → ${described(field, item.after)}`;
    })
    .join(" · ");
}

export function parseStrategyFile(
  raw: string,
): { ok: true; file: StrategyFile } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: "The file is not valid JSON" };
  }
  if (!parsed || typeof parsed !== "object" || !("strategies" in parsed)) {
    return { ok: false, error: "The file is missing a strategies list" };
  }
  const strategies = (parsed as { strategies: unknown }).strategies;
  if (!Array.isArray(strategies) || strategies.length === 0) {
    return { ok: false, error: "The file contains no strategies to import" };
  }
  const valid = strategies.every(
    (entry) =>
      entry &&
      typeof entry === "object" &&
      "draft" in entry &&
      entry.draft &&
      typeof entry.draft === "object" &&
      "name" in entry.draft &&
      typeof (entry.draft as { name: unknown }).name === "string" &&
      (entry.draft as { name: string }).name.trim().length > 0,
  );
  if (!valid) {
    return {
      ok: false,
      error: "One or more entries in the strategy file are missing a valid draft name",
    };
  }
  return { ok: true, file: parsed as StrategyFile };
}
