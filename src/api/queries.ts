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
