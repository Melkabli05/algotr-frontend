import { useCallback, useEffect, useMemo, useState } from "react";
import type { components } from "../../api/schema";
import { positionRows, type Row } from "../../views/Dashboard";
import {
  appendIntradayPnlTick,
  buildPositionPnlData,
  type IntradayPnlPoint,
  type LiveQuote,
  type PortfolioPnlSummary,
  type PositionPnlItem,
  summarizePortfolioPnl,
} from "./portfolioMetrics";

type ApiPosition = components["schemas"]["Position"];

interface Options {
  apiPositions: ApiPosition[] | undefined;
  apiEquity: number | undefined;
  quotes: Record<string, LiveQuote>;
  loading?: boolean;
}

export interface PortfolioPnlStream {
  rows: Row[];
  items: PositionPnlItem[];
  summary: PortfolioPnlSummary;
  intradayPnl: IntradayPnlPoint[];
  effectiveEquity: number;
  simulated: boolean;
  paused: boolean;
  togglePause: () => void;
}

export function usePortfolioPnlStream({
  apiPositions,
  apiEquity,
  quotes,
  loading = false,
}: Options): PortfolioPnlStream {
  const hasRealPositions = (apiPositions?.length ?? 0) > 0;
  const [paused, setPaused] = useState(false);

  const togglePause = useCallback(() => setPaused((prev) => !prev), []);

  const effectiveEquity = apiEquity ?? 0;

  const rows = useMemo(() => {
    if (loading || !hasRealPositions || !apiPositions) {
      return [] as Row[];
    }
    return positionRows(apiPositions, effectiveEquity, quotes);
  }, [loading, hasRealPositions, apiPositions, effectiveEquity, quotes]);

  const items = useMemo(() => buildPositionPnlData(rows), [rows]);
  const summary = useMemo(
    () => summarizePortfolioPnl(items, effectiveEquity),
    [items, effectiveEquity],
  );

  const [intradayPnl, setIntradayPnl] = useState<IntradayPnlPoint[]>([]);

  useEffect(() => {
    if (items.length === 0) {
      setIntradayPnl([]);
      return;
    }
    if (paused) return;
    setIntradayPnl((prev) => {
      const last = prev[prev.length - 1];
      if (last && Math.abs(last.pnl - summary.totalUnrealizedPl) < 0.01) return prev;
      return appendIntradayPnlTick(prev, summary.totalUnrealizedPl, summary.totalCost, Date.now());
    });
  }, [paused, items.length, summary.totalUnrealizedPl, summary.totalCost]);

  return {
    rows,
    items,
    summary,
    intradayPnl,
    effectiveEquity,
    simulated: false,
    paused,
    togglePause,
  };
}
