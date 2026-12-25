import type { QueryClient } from "@tanstack/react-query";
import type { paths } from "./schema";

export type GetPath = {
  [K in keyof paths]: paths[K] extends { get: unknown } ? K : never;
}[keyof paths];

/** Lightweight invalidation for non-fill order status transitions (new, accepted, canceled, rejected). */
export const ORDER_LIFECYCLE_PATHS: readonly GetPath[] = [
  "/orders",
  "/orders/algo",
  "/orders/iceberg",
  "/activity",
];

/** Full portfolio/ledger invalidation for fills and manual order/position mutations. */
export const TRADING_PATHS: readonly GetPath[] = [
  "/orders",
  "/orders/algo",
  "/orders/iceberg",
  "/positions",
  "/account",
  "/activity",
  "/ledger/fills",
  "/ledger/realized",
  "/ledger/lots",
  "/ledger/positions",
  "/risk/summary",
];

export const AUTOMATION_PATHS: readonly GetPath[] = [
  "/systematic/automation",
  "/systematic/overview",
  "/lifecycle",
  "/lifecycle/events",
  "/breakers",
  "/models",
  "/models/health",
  "/activity",
  "/alerts",
  "/status",
];

export const STRATEGY_PATHS: readonly GetPath[] = [
  "/strategies",
  "/strategies/{name}",
  "/strategies/{name}/versions/{version}",
  "/strategies/schema",
  "/systematic/strategies",
  "/systematic/overview",
  "/lifecycle",
  "/lifecycle/events",
  "/activity",
];

export const LEDGER_PATHS: readonly GetPath[] = [
  "/ledger/comparison",
  "/ledger/reconciliation",
  "/ledger/status",
  "/ledger/positions",
  "/ledger/fills",
  "/ledger/realized",
  "/ledger/lots",
  "/positions",
  "/activity",
];

export const SCANNER_PATHS: readonly GetPath[] = [
  "/scanner/status",
  "/scanner/latest",
  "/scanner/review",
  "/scanner/vetoes",
  "/scanner/crypto",
  "/scanner/evaluation",
  "/scanner/shadow",
  "/intelligence/opportunities/snapshot",
  "/activity",
];

export const COMPLIANCE_PATHS: readonly GetPath[] = [
  "/compliance/holdings",
  "/compliance/universe",
  "/compliance/impact",
  "/compliance/audit-report",
  "/scanner/status",
  "/scanner/latest",
  "/scanner/crypto",
  "/ledger/purification",
  "/ledger/purification/ratios",
  "/activity",
];

export const INTELLIGENCE_PATHS: readonly GetPath[] = [
  "/intelligence/command-center",
  "/intelligence/decisions",
  "/intelligence/evidence",
  "/intelligence/graveyard",
  "/intelligence/portfolios",
  "/intelligence/regime",
  "/intelligence/opportunities/snapshot",
  "/intelligence/knowledge-graph/snapshot",
];

export const SETTINGS_PATHS: readonly GetPath[] = [
  "/settings/limits",
  "/risk/summary",
  "/systematic/automation",
  "/systematic/overview",
  "/alerts/settings",
  "/alerts",
  "/activity",
];

const FILL_EVENTS = new Set(["fill", "partial_fill"]);

export function pathsForOrderEvent(event: string): readonly GetPath[] {
  return FILL_EVENTS.has(event) ? TRADING_PATHS : ORDER_LIFECYCLE_PATHS;
}

export function invalidatePaths(client: QueryClient, list: readonly GetPath[]): Promise<void> {
  return Promise.all(
    list.map((path) => client.invalidateQueries({ queryKey: ["get", path] })),
  ).then(() => undefined);
}

/**
 * Coalesces rapid bursts of WebSocket order events (e.g., partial fill sequences)
 * into a single deduplicated invalidation flush per window.
 */
export function createCoalescedInvalidator(
  client: QueryClient,
  windowMs = 250,
): {
  schedule: (list: readonly GetPath[]) => void;
  flush: () => Promise<void>;
  cancel: () => void;
} {
  const pending = new Set<GetPath>();
  let timer: ReturnType<typeof setTimeout> | null = null;

  const flush = (): Promise<void> => {
    if (timer != null) {
      clearTimeout(timer);
      timer = null;
    }
    if (pending.size === 0) return Promise.resolve();
    const batch = [...pending];
    pending.clear();
    return invalidatePaths(client, batch);
  };

  const schedule = (list: readonly GetPath[]) => {
    for (const path of list) pending.add(path);
    if (timer == null) {
      timer = setTimeout(() => {
        void flush();
      }, windowMs);
    }
  };

  const cancel = () => {
    if (timer != null) {
      clearTimeout(timer);
      timer = null;
    }
    pending.clear();
  };

  return { schedule, flush, cancel };
}

export function invalidateTrading(client: QueryClient): Promise<void> {
  return invalidatePaths(client, TRADING_PATHS);
}

export function invalidateAutomation(client: QueryClient): Promise<void> {
  return invalidatePaths(client, AUTOMATION_PATHS);
}

export function invalidateStrategies(client: QueryClient): Promise<void> {
  return invalidatePaths(client, STRATEGY_PATHS);
}

export function invalidateLedger(client: QueryClient): Promise<void> {
  return invalidatePaths(client, LEDGER_PATHS);
}

export function invalidateCompliance(client: QueryClient): Promise<void> {
  return invalidatePaths(client, COMPLIANCE_PATHS);
}

export function invalidateSettings(client: QueryClient): Promise<void> {
  return invalidatePaths(client, SETTINGS_PATHS);
}

export function invalidateIntelligence(client: QueryClient): Promise<void> {
  return invalidatePaths(client, INTELLIGENCE_PATHS);
}

export function invalidateScanner(client: QueryClient): Promise<void> {
  return invalidatePaths(client, SCANNER_PATHS);
}
