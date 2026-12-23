import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { components } from "../../api/schema";
import { positionRows, type Row } from "../../views/Dashboard";
import {
  appendIntradayPnlTick,
  buildPositionPnlData,
  createSimulatedPositions,
  generateSimulatedIntradayPnl,
  type IntradayPnlPoint,
  type LiveQuote,
  type PortfolioPnlSummary,
  type PositionPnlItem,
  SIMULATED_CASH,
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
  const [simTick, setSimTick] = useState(0);

  const togglePause = useCallback(() => setPaused((prev) => !prev), []);

  useEffect(() => {
    if (paused || hasRealPositions || loading) return;
    const timer = window.setInterval(() => {
      setSimTick((prev) => prev + 1);
    }, 1500);
    return () => window.clearInterval(timer);
  }, [paused, hasRealPositions, loading]);

  const simulated = !hasRealPositions && !loading;

  const { rows, effectiveEquity } = useMemo(() => {
    if (hasRealPositions && apiPositions) {
      const equity = apiEquity ?? 0;
      return {
        rows: positionRows(apiPositions, equity, quotes),
        effectiveEquity: equity,
      };
    }
    if (loading) {
      return { rows: [] as Row[], effectiveEquity: apiEquity ?? 0 };
    }
    const simPositions = createSimulatedPositions(simTick);
    const totalMarketVal = simPositions.reduce((sum, p) => sum + p.market_value, 0);
    const simEquity = Number((totalMarketVal + SIMULATED_CASH).toFixed(2));
    return {
      rows: positionRows(simPositions, simEquity, {}),
      effectiveEquity: simEquity,
    };
  }, [hasRealPositions, apiPositions, apiEquity, quotes, loading, simTick]);

  const items = useMemo(() => buildPositionPnlData(rows), [rows]);
  const summary = useMemo(
    () => summarizePortfolioPnl(items, effectiveEquity),
    [items, effectiveEquity],
  );

  const initializedRef = useRef(false);
  const [intradayPnl, setIntradayPnl] = useState<IntradayPnlPoint[]>(() =>
    generateSimulatedIntradayPnl(summary.totalUnrealizedPl, summary.totalCost),
  );

  // Re-seed intraday curve when switching between real and simulated sources
  const prevSimulatedRef = useRef(simulated);
  useEffect(() => {
    if (!initializedRef.current || prevSimulatedRef.current !== simulated) {
      initializedRef.current = true;
      prevSimulatedRef.current = simulated;
      if (items.length > 0) {
        setIntradayPnl(
          simulated
            ? generateSimulatedIntradayPnl(summary.totalUnrealizedPl, summary.totalCost)
            : appendIntradayPnlTick([], summary.totalUnrealizedPl, summary.totalCost, Date.now()),
        );
      }
      return;
    }
    if (paused || items.length === 0) return;
    setIntradayPnl((prev) => {
      const last = prev[prev.length - 1];
      if (last && Math.abs(last.pnl - summary.totalUnrealizedPl) < 0.01) return prev;
      return appendIntradayPnlTick(prev, summary.totalUnrealizedPl, summary.totalCost, Date.now());
    });
  }, [simulated, paused, items.length, summary.totalUnrealizedPl, summary.totalCost]);

  return {
    rows,
    items,
    summary,
    intradayPnl,
    effectiveEquity,
    simulated,
    paused,
    togglePause,
  };
}
