import { api } from "../api/client";
import {
  useAutomationQuery,
  useCommandCenterQuery,
  useComplianceImpactQuery,
  useOpenOrdersQuery,
  useSystemStatusQuery,
} from "../api/queries";
import type { BadgeState } from "./workspaces";

const OPEN_STATUSES = ["new", "accepted", "partially_filled", "held", "pending_new"];

/**
 * Computes per-route status badges from shared TanStack Query caches so both the
 * 5-workspace sidebar and in-workspace M3 tab bar stay synchronized without extra requests.
 */
export function useRouteBadges(): Record<string, BadgeState> {
  const orders = useOpenOrdersQuery();
  const automation = useAutomationQuery();
  const cc = useCommandCenterQuery("SPUS", 10);
  const impact = useComplianceImpactQuery("AAOIFI_21");
  const drift = api.useQuery("get", "/drift/status", undefined, {
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
  const holdings = api.useQuery("get", "/compliance/holdings", undefined, {
    staleTime: 30_000,
  });
  const status = useSystemStatusQuery();
  const ledger = api.useQuery("get", "/ledger/reconciliation", undefined, {
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

  const badges: Record<string, BadgeState> = {};

  if (automation.data?.halted) {
    badges["/command-center"] = { text: "halted", intent: "danger" };
  } else if ((cc.data?.recent_rejection_count ?? 0) > 0) {
    badges["/command-center"] = {
      text: `${cc.data?.recent_rejection_count ?? 0} rej`,
      intent: "warning",
    };
  }

  const open = (orders.data ?? []).filter((order) => OPEN_STATUSES.includes(order.status)).length;
  if (open) badges["/orders"] = { text: String(open), intent: "none" };

  const state = automation.data?.kill_state ?? "normal";
  const openBreakers = cc.data?.active_breaker_count ?? 0;
  if (state !== "normal") {
    badges["/risk"] = { text: state, intent: state === "watch" ? "warning" : "danger" };
  } else if (openBreakers > 0) {
    badges["/risk"] = { text: `${openBreakers} brk`, intent: "danger" };
  }

  const failing = (holdings.data ?? []).filter((item) => !item.screening.allowed).length;
  const impacted = (impact.data ?? []).filter((item) => !item.allowed).length;
  const complianceCount = Math.max(failing, impacted);
  if (complianceCount) badges["/compliance"] = { text: String(complianceCount), intent: "danger" };

  const cut = (drift.data?.streams ?? []).filter((stream) => stream.until).length;
  if (cut) badges["/signals"] = { text: `${cut} cut`, intent: "warning" };

  const errors = (status.data?.checks ?? []).filter((check) => check.level === "error").length;
  if (errors) badges["/system"] = { text: String(errors), intent: "danger" };

  const differing = (ledger.data?.differences ?? []).filter((item) => item.kind === "quantity");
  if (differing.length) {
    badges["/reconciliation"] = { text: String(differing.length), intent: "danger" };
  }

  return badges;
}
