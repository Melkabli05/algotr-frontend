import { Button, Icon, Tag } from "@blueprintjs/core";
import { useMemo } from "react";
import { useNavigate } from "react-router";
import { api } from "../../api/client";
import {
  useAutomationQuery,
  useCommandCenterQuery,
  useComplianceHoldingsQuery,
  useComplianceImpactQuery,
  useLedgerReconciliationQuery,
  useModelsHealthQuery,
  useSystemStatusQuery,
} from "../../api/queries";
import { useSymbolDrawer } from "../../shell/symbolDrawer";
import { SectionCard } from "../SectionCard";
import { StatusBadge } from "../StatusBadge";
import { type ActionSeverity, buildActionItems } from "./actionInboxModel";

interface ActionInboxProps {
  dayPl?: number | null;
  lastEquity?: number | null;
}

function severityToRiskBadge(severity: ActionSeverity): {
  value: "critical" | "warn" | "normal";
  label: string;
} {
  if (severity === "critical") return { value: "critical", label: "Critical" };
  if (severity === "warning") return { value: "warn", label: "Warning" };
  return { value: "normal", label: "Info" };
}

/**
 * Prioritized Attention Center ("Needs your decision") rendered on Desk & Command Center.
 * Reuses cached TanStack queries polled by the shell and renders non-color severity StatusBadges.
 */
export function ActionInbox({ dayPl, lastEquity }: ActionInboxProps) {
  const navigate = useNavigate();
  const openSymbol = useSymbolDrawer();

  const automation = useAutomationQuery();
  const status = useSystemStatusQuery();
  const cc = useCommandCenterQuery("SPUS", 10);
  const impact = useComplianceImpactQuery("AAOIFI_21");
  const holdings = useComplianceHoldingsQuery();
  const ledger = useLedgerReconciliationQuery();
  const modelsHealth = useModelsHealthQuery();
  const limits = api.useQuery("get", "/orders/limits", undefined, { staleTime: 60_000 });
  const drift = api.useQuery("get", "/drift/status", undefined, {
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
        status: item.status,
        rationale: item.rationale,
      }));

    const technicalModelFailures = (modelsHealth.data ?? [])
      .filter((m) => m.failure_type === "technical")
      .map((m) => ({ subject: m.subject, reason: m.reason }));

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
      technicalModelFailures,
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
    modelsHealth.data,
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
          aria-label="Attention center status"
        >
          <StatusBadge kind="connectivity" value="offline" compact />
          <span className="grow">
            Backend offline — live risk, Shariah, and reconciliation checks are unavailable.
          </span>
          <Button small outlined icon="pulse" onClick={() => navigate("/system")}>
            System health
          </Button>
        </section>
      );
    }
    if (checking) {
      return (
        <section className="action-inbox-clear" role="status" aria-label="Attention center status">
          <Icon icon="time" size={16} aria-hidden="true" />
          <span>Checking risk, Shariah compliance, and reconciliation…</span>
        </section>
      );
    }
    return (
      <section className="action-inbox-clear" role="status" aria-label="Attention center status">
        <StatusBadge kind="risk" value="clear" label="All clear" compact />
        <span>Risk, Shariah, and reconciliation gates nominal.</span>
      </section>
    );
  }

  const criticalCount = items.filter((item) => item.severity === "critical").length;

  return (
    <SectionCard
      id="action-inbox"
      title="Attention center"
      info="Prioritized risk, Shariah, drift, and execution items requiring operator awareness."
      tone={criticalCount > 0 ? "warn" : "default"}
      className="action-inbox"
      badge={
        <div className="m3-badge-row">
          <StatusBadge
            kind="risk"
            value={criticalCount > 0 ? "critical" : "warn"}
            label={criticalCount > 0 ? `${criticalCount} critical` : `${items.length} attention`}
            compact
          />
          <Tag minimal round>
            {items.length}
          </Tag>
        </div>
      }
    >
      <ul className="action-inbox-list">
        {items.map((item) => {
          const riskBadge = severityToRiskBadge(item.severity);
          return (
            <li key={item.id} className="action-inbox-row">
              <StatusBadge kind="risk" value={riskBadge.value} label={riskBadge.label} compact />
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
          );
        })}
      </ul>
    </SectionCard>
  );
}
