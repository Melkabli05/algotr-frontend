import type { UTCTimestamp } from "lightweight-charts";
import type { Candle, Rule } from "../PriceChart";
import { toUtcSeconds } from "./catalog";

export const RULE_LINES = "RULE_LINES";
export const RULE_PANE = "RULE_PANE";
export const RULE_NAMES = new Set([RULE_LINES, RULE_PANE]);

const line = (name: string) => `l:${name}`;
const value = (name: string) => `v:${name}`;

export const extra = {
  line,
  value,
  held: "held",
  target: "target",
};

export const WEIGHT = "weight";

export interface ExtractedRuleSeries {
  lines: { name: string; data: { time: UTCTimestamp; value: number }[] }[];
  held: { time: UTCTimestamp; value: number }[];
  values: { name: string; data: { time: UTCTimestamp; value: number }[] }[];
}

export function extractRuleSeries(bars: Candle[], rule: Rule): ExtractedRuleSeries {
  const sorted = [...bars]
    .map((bar) => ({ ms: Date.parse(bar.time), bar }))
    .filter((item) => Number.isFinite(item.ms))
    .sort((a, b) => a.ms - b.ms);

  const bySec = new Map<number, Candle>();
  for (const item of sorted) {
    bySec.set(Math.floor(item.ms / 1000), item.bar);
  }
  const entries = [...bySec.entries()].sort((a, b) => a[0] - b[0]);

  const lines = rule.lines.map((name) => {
    const key = line(name);
    const data: { time: UTCTimestamp; value: number }[] = [];
    for (const [sec, bar] of entries) {
      const val = bar.extra?.[key];
      if (typeof val === "number" && Number.isFinite(val)) {
        data.push({ time: toUtcSeconds(sec * 1000), value: val });
      }
    }
    return { name, data };
  });

  const held: { time: UTCTimestamp; value: number }[] = [];
  for (const [sec, bar] of entries) {
    const val = bar.extra?.[extra.held];
    if (typeof val === "number" && Number.isFinite(val)) {
      held.push({ time: toUtcSeconds(sec * 1000), value: val });
    }
  }

  const values = rule.values.map((name) => {
    const key = value(name);
    const data: { time: UTCTimestamp; value: number }[] = [];
    for (const [sec, bar] of entries) {
      const val = bar.extra?.[key];
      if (typeof val === "number" && Number.isFinite(val)) {
        data.push({ time: toUtcSeconds(sec * 1000), value: val });
      }
    }
    return { name, data };
  });

  return { lines, held, values };
}
