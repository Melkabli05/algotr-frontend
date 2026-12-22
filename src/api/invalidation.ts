import type { QueryClient } from "@tanstack/react-query";
import type { paths } from "./schema";

export type GetPath = {
  [K in keyof paths]: paths[K] extends { get: unknown } ? K : never;
}[keyof paths];

export const TRADING_PATHS: readonly GetPath[] = [
  "/orders",
  "/orders/algo",
  "/positions",
  "/account",
  "/activity",
  "/ledger/fills",
  "/ledger/realized",
  "/ledger/lots",
  "/risk/summary",
];

export const AUTOMATION_PATHS: readonly GetPath[] = [
  "/systematic/automation",
  "/systematic/overview",
  "/lifecycle",
  "/lifecycle/events",
  "/breakers",
  "/models",
  "/activity",
  "/alerts",
  "/status",
];

export const STRATEGY_PATHS: readonly GetPath[] = [
  "/strategies",
  "/strategies/{name}",
  "/strategies/{name}/versions/{version}",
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
  "/ledger/fills",
  "/ledger/realized",
  "/ledger/lots",
  "/positions",
  "/activity",
];

export const COMPLIANCE_PATHS: readonly GetPath[] = [
  "/compliance/holdings",
  "/compliance/universe",
  "/scanner/latest",
  "/scanner/crypto",
  "/ledger/purification",
  "/ledger/purification/ratios",
  "/activity",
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

export function invalidatePaths(client: QueryClient, list: readonly GetPath[]): Promise<void> {
  return Promise.all(
    list.map((path) => client.invalidateQueries({ queryKey: ["get", path] })),
  ).then(() => undefined);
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
