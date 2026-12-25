import { Button, Icon, Tag } from "@blueprintjs/core";
import { useMemo } from "react";
import { useNavigate } from "react-router";
import { api } from "../../api/client";
import {
  useAutomationQuery,
  useCommandCenterQuery,
  useComplianceImpactQuery,
  useSystemStatusQuery,
} from "../../api/queries";
import { useSymbolDrawer } from "../../shell/symbolDrawer";
import { buildActionItems } from "./actionInboxModel";

interface ActionInboxProps {
  dayPl?: number | null;
  lastEquity?: number | null;
}

/**
 * Prioritized "Needs your decision" queue on Desk.
 * Reuses cached TanStack queries already polled by the shell so zero extra API traffic is added.
 */
export function ActionInbox({ dayPl, lastEquity }: ActionInboxProps) {
  const navigate = useNavigate();
  const openSymbol = useSymbolDrawer();

  const automation = useAutomationQuery();
  const status = useSystemStatusQuery();
  const cc = useCommandCenterQuery("SPUS", 10);
  const impact = useComplianceImpactQuery("AAOIFI_21");
  const limits = api.useQuery("get", "/orders/limits", undefined, { staleTime: 60_000 });
  const holdings = api.useQuery("get", "/compliance/holdings", undefined, { staleTime: 30_000 });
  const drift = api.useQuery("get", "/drift/status", undefined, {
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
  const ledger = api.useQuery("get", "/ledger/reconciliation", undefined, {
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

  const items = useMemo(() => {
    const failingHoldings = (holdings.data ?? [])
      .filter((item) => !item.screening.allowed)
      .map((item) => ({
        symbol: item.symbol,
        reason: item.screening.reason,
      }));

    const driftCutStreams = (drift.data?.streams ?? [])
      .filter((stream) => Boolean(stream.until))
      .map((stream) => ({ name: stream.name, until: stream.until }));

    const reconciliationDiffs = (ledger.data?.differences ?? []).map((diff) => ({
      symbol: diff.symbol,
      kind: diff.kind,
    }));

    const systemErrors = (status.data?.checks ?? [])
      .filter((check) => check.level === "error")
      .map((check) => ({ name: check.name, detail: check.detail }));

    const failingSet = new Set(failingHoldings.map((h) => h.symbol));
    const nonCompliantImpacts = (impact.data ?? [])
      .filter((item) => item.action_required !== "none" && !failingSet.has(item.symbol))
      .map((item) => ({
        symbol: item.symbol,
        action_required: item.action_required,
      }));

    return buildActionItems({
      killState: automation.data?.kill_state,
      haltedReason: automation.data?.halted,
      dayPl,
      lastEquity,
      dailyLossLimit: limits.data?.limits.daily_loss,
      failingHoldings,
      driftCutStreams,
      reconciliationDiffs,
      systemErrors,
      activeBreakers: cc.data?.active_breaker_count,
      recentRejections: cc.data?.recent_rejection_count,
      nonCompliantImpacts,
    });
  }, [
    automation.data?.kill_state,
    automation.data?.halted,
    dayPl,
    lastEquity,
    limits.data?.limits.daily_loss,
    holdings.data,
    drift.data?.streams,
    ledger.data?.differences,
    status.data?.checks,
    cc.data?.active_breaker_count,
    cc.data?.recent_rejection_count,
    impact.data,
  ]);

  const backendOffline = automation.isError || status.isError || holdings.isError || ledger.isError;
  const checking =
    !backendOffline &&
    ((automation.isLoading && !automation.data) || (holdings.isLoading && !holdings.data));

  if (items.length === 0) {
    if (backendOffline) {
      return (
        <section
          className="action-inbox-clear action-inbox-offline"
          role="status"
          aria-label="Desk status"
        >
          <Icon icon="offline" size={16} className="action-inbox-offline-icon" />
          <span className="grow">
            Backend offline — live risk, Shariah, and reconciliation checks are unavailable.
          </span>
          <Button small outlined onClick={() => navigate("/system")}>
            System health
          </Button>
        </section>
      );
    }
    if (checking) {
      return (
        <section className="action-inbox-clear" role="status" aria-label="Desk status">
          <Icon icon="time" size={16} />
          <span>Checking risk, Shariah compliance, and reconciliation…</span>
        </section>
      );
    }
    return (
      <section className="action-inbox-clear" role="status" aria-label="Desk status">
        <Icon icon="tick-circle" size={16} className="action-inbox-clear-icon" />
        <span>All clear — Shariah compliant, risk within limits, no pending decisions.</span>
      </section>
    );
  }

  const criticalCount = items.filter((item) => item.severity === "critical").length;

  return (
    <section
      className={`panel action-inbox stack-sm${criticalCount > 0 ? " panel-warn" : ""}`}
      aria-labelledby="action-inbox-title"
    >
      <div className="panel-head">
        <div className="row">
          <h2 className="panel-title m-0" id="action-inbox-title">
            Needs your decision
          </h2>
          <Tag minimal round intent={criticalCount > 0 ? "danger" : "warning"}>
            {items.length}
          </Tag>
        </div>
      </div>
      <ul className="action-inbox-list">
        {items.map((item) => (
          <li key={item.id} className="action-inbox-row">
            <span
              className={`dot ${
                item.severity === "critical"
                  ? "dot-error"
                  : item.severity === "warning"
                    ? "dot-warn"
                    : "dot-ok"
              }`}
              aria-hidden="true"
            />
            <div className="action-inbox-copy">
              <strong className="action-inbox-title">{item.title}</strong>
              <span className="muted">{item.detail}</span>
            </div>
            <Button
              small
              outlined
              intent={item.severity === "critical" ? "danger" : "none"}
              onClick={() => {
                if (item.symbol) openSymbol(item.symbol);
                else if (item.route) navigate(item.route);
              }}
            >
              {item.actionLabel}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
