/**
 * Canonical shared React Query hooks for shell and cross-view resources.
 * Using consistent query keys, staleTimes, and polling cadences prevents
 * duplicate requests across Sidebar, TopBar, Alerts, Freshness, Dashboard,
 * Positions, Orders, Recovery, and System views.
 */
import { api } from "./client";

export const ALERTS_QUERY_LIMIT = 100;

export function useAccountQuery(enabled = true) {
  return api.useQuery("get", "/account", undefined, {
    enabled,
    staleTime: 10_000,
    refetchInterval: 15_000,
  });
}

export function usePositionsQuery(enabled = true) {
  return api.useQuery("get", "/positions", undefined, {
    enabled,
    staleTime: 10_000,
    refetchInterval: 15_000,
  });
}

export function useMarketClockQuery() {
  return api.useQuery("get", "/market/clock", undefined, {
    staleTime: 45_000,
    refetchInterval: 60_000,
  });
}

export function useAlertsQuery() {
  return api.useQuery(
    "get",
    "/alerts",
    { params: { query: { limit: ALERTS_QUERY_LIMIT } } },
    {
      staleTime: 15_000,
      refetchInterval: 30_000,
    },
  );
}

export function useFreshnessQuery() {
  return api.useQuery("get", "/system/freshness", undefined, {
    staleTime: 12_000,
    refetchInterval: 20_000,
  });
}

export function useSystemStatusQuery() {
  return api.useQuery("get", "/status", undefined, {
    staleTime: 25_000,
    refetchInterval: 45_000,
  });
}

export function useSystemNodeQuery() {
  return api.useQuery("get", "/system/node", undefined, {
    staleTime: 5_000,
    refetchInterval: 10_000,
    retry: false,
  });
}

export function useAutomationQuery() {
  return api.useQuery("get", "/systematic/automation", undefined, {
    staleTime: 15_000,
    refetchInterval: 30_000,
  });
}

export function useOpenOrdersQuery(enabled = true) {
  return api.useQuery(
    "get",
    "/orders",
    { params: { query: { limit: 100 } } },
    {
      enabled,
      staleTime: 10_000,
    },
  );
}

export function useStreamSymbolsQuery(enabled = true) {
  return api.useQuery("get", "/stream/symbols", undefined, {
    enabled,
    staleTime: 300_000,
  });
}

export function useCommandCenterQuery(benchmark = "SPUS", limit = 10, enabled = true) {
  return api.useQuery(
    "get",
    "/intelligence/command-center",
    { params: { query: { benchmark, limit } } },
    {
      enabled,
      staleTime: 20_000,
      refetchInterval: 45_000,
    },
  );
}

export function useRegimeQuery(symbol = "SPUS", enabled = true) {
  return api.useQuery(
    "get",
    "/intelligence/regime",
    { params: { query: { symbol } } },
    {
      enabled: enabled && symbol.trim().length > 0,
      staleTime: 60_000,
      retry: false,
    },
  );
}

export function useDecisionsQuery(limit = 20, enabled = true) {
  return api.useQuery(
    "get",
    "/intelligence/decisions",
    { params: { query: { limit } } },
    {
      enabled,
      staleTime: 15_000,
      refetchInterval: 45_000,
    },
  );
}

export function useEvidenceQuery(limit = 10, enabled = true) {
  return api.useQuery(
    "get",
    "/intelligence/evidence",
    { params: { query: { limit } } },
    {
      enabled,
      staleTime: 20_000,
      refetchInterval: 45_000,
    },
  );
}

export function usePortfoliosQuery(enabled = true) {
  return api.useQuery("get", "/intelligence/portfolios", undefined, {
    enabled,
    staleTime: 30_000,
  });
}

export function useGraveyardQuery(strategyName?: string, limit = 100, enabled = true) {
  return api.useQuery(
    "get",
    "/intelligence/graveyard",
    {
      params: {
        query: {
          limit,
          ...(strategyName ? { strategy_name: strategyName } : {}),
        },
      },
    },
    {
      enabled,
      staleTime: 30_000,
    },
  );
}

export function useComplianceImpactQuery(
  standard: "AAOIFI_21" | "DJIM" | "SP_SHARIAH" | "MSCI_ISLAMIC" = "AAOIFI_21",
  enabled = true,
) {
  return api.useQuery(
    "get",
    "/compliance/impact",
    { params: { query: { standard } } },
    {
      enabled,
      staleTime: 30_000,
    },
  );
}

export function useStrategyCatalogQuery(enabled = true) {
  return api.useQuery("get", "/systematic/strategies", undefined, {
    enabled,
    staleTime: 300_000,
  });
}

export function useOrderRulesQuery(params: { symbol: string; qty?: number }, enabled = true) {
  const cleanSymbol = params.symbol.trim().toUpperCase();
  return api.useQuery(
    "get",
    "/orders/rules",
    {
      params: {
        query: {
          symbol: cleanSymbol,
          ...(params.qty != null && Number.isFinite(params.qty) && params.qty > 0
            ? { qty: params.qty }
            : {}),
        },
      },
    },
    {
      enabled: enabled && cleanSymbol.length > 0,
      staleTime: 60_000,
    },
  );
}

export function useIcebergOrdersQuery(enabled = true) {
  return api.useQuery("get", "/orders/iceberg", undefined, {
    enabled,
    staleTime: 10_000,
    refetchInterval: 20_000,
  });
}

export function useScannerReviewQuery(enabled = true) {
  return api.useQuery("get", "/scanner/review", undefined, {
    enabled,
    staleTime: 30_000,
  });
}

export function useScannerStatusQuery(enabled = true) {
  return api.useQuery("get", "/scanner/status", undefined, {
    enabled,
    staleTime: 15_000,
    refetchInterval: 30_000,
  });
}

export function useScannerVetoesQuery(enabled = true) {
  return api.useQuery("get", "/scanner/vetoes", undefined, {
    enabled,
    staleTime: 60_000,
  });
}

export function useBookImpactQuery(
  params: { symbol: string; side: "buy" | "sell"; qty: number },
  enabled = true,
) {
  const cleanSymbol = params.symbol.trim().toUpperCase();
  return api.useQuery(
    "get",
    "/book/impact",
    {
      params: {
        query: {
          symbol: cleanSymbol,
          side: params.side,
          qty: params.qty,
        },
      },
    },
    {
      enabled: enabled && cleanSymbol.length > 0 && Number.isFinite(params.qty) && params.qty > 0,
      staleTime: 5_000,
    },
  );
}

export function useModelsHealthQuery(enabled = true) {
  return api.useQuery("get", "/models/health", undefined, {
    enabled,
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
}

export function useStrategySchemaQuery(enabled = true) {
  return api.useQuery("get", "/strategies/schema", undefined, {
    enabled,
    staleTime: 300_000,
  });
}

export function useBacktestRunQuery(runId: string, enabled = true) {
  const cleanId = runId.trim();
  return api.useQuery(
    "get",
    "/systematic/backtests/{run_id}",
    {
      params: {
        path: { run_id: cleanId },
      },
    },
    {
      enabled: enabled && cleanId.length > 0,
      staleTime: 5_000,
    },
  );
}

export function useLedgerPositionsQuery(method?: "fifo" | "average" | "specific", enabled = true) {
  return api.useQuery(
    "get",
    "/ledger/positions",
    method ? { params: { query: { method } } } : undefined,
    {
      enabled,
      staleTime: 15_000,
    },
  );
}

export function useMarketFeedQuery(enabled = true) {
  return api.useQuery("get", "/market/feed", undefined, {
    enabled,
    staleTime: 60_000,
  });
}

export function useSystematicOverviewQuery(enabled = true) {
  return api.useQuery("get", "/systematic/overview", undefined, {
    enabled,
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
}

export function useSystematicAgentsQuery(enabled = true) {
  return api.useQuery("get", "/systematic/agents", undefined, {
    enabled,
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
}

export function useLedgerReconciliationQuery(enabled = true) {
  return api.useQuery("get", "/ledger/reconciliation", undefined, {
    enabled,
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
}

export function useSystemConnectionQuery(enabled = true) {
  return api.useQuery("get", "/system/connection", undefined, {
    enabled,
    staleTime: 10_000,
    refetchInterval: 15_000,
  });
}

export function useBreakersQuery(limit = 50, enabled = true) {
  return api.useQuery(
    "get",
    "/breakers",
    { params: { query: { limit } } },
    {
      enabled,
      staleTime: 15_000,
      refetchInterval: 30_000,
    },
  );
}

export function useComplianceHoldingsQuery(enabled = true) {
  return api.useQuery("get", "/compliance/holdings", undefined, {
    enabled,
    staleTime: 30_000,
  });
}
