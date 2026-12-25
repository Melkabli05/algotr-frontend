import { Button } from "@blueprintjs/core";
import { useMemo } from "react";
import { useNavigate } from "react-router";
import { api } from "../api/client";
import { useAutomationQuery, useBreakersQuery, useSystematicOverviewQuery } from "../api/queries";
import { summarizeAutopilot } from "./autopilotSummary";
import { Figure } from "./Figure";
import { StatusBadge } from "./StatusBadge";

/**
 * Compact Autopilot status and approvals strip shared between Strategies and Automation.
 * Pulls from cached TanStack queries with zero redundant network chatter.
 */
export function AutopilotStrip({ showAutomationLink = true }: { showAutomationLink?: boolean }) {
  const navigate = useNavigate();
  const automation = useAutomationQuery();
  const overview = useSystematicOverviewQuery();
  const lifecycle = api.useQuery("get", "/lifecycle", undefined, { staleTime: 60_000 });
  const breakers = useBreakersQuery(50);

  const summary = useMemo(() => {
    const openBreakersCount = (breakers.data?.breakers ?? []).filter(
      (b) => b.state === "open",
    ).length;
    return summarizeAutopilot({
      mode: automation.data?.config.mode ?? overview.data?.status.config.mode,
      halted: automation.data?.halted,
      killState: automation.data?.kill_state,
      paused: automation.data?.config.paused ?? overview.data?.status.config.paused,
      strategies: (overview.data?.strategies ?? []).map((item) => ({
        name: item.spec.name,
        active: item.active,
        streak: item.streak,
      })),
      ensembleActive: overview.data?.ensemble_active,
      lifecycle: (lifecycle.data ?? []).map((item) => ({
        name: item.name,
        stage: item.stage,
        awaiting_approval: item.awaiting_approval,
      })),
      openBreakersCount,
    });
  }, [automation.data, overview.data, lifecycle.data, breakers.data]);

  const hasAutomation = Boolean(automation.data || overview.data);
  const hasLifecycle = Boolean(lifecycle.data);
  const hasBreakers = Boolean(breakers.data);
  const rawMode = automation.data?.config.mode ?? overview.data?.status.config.mode ?? "off";
  const badgeKind = summary.tone === "error" || summary.tone === "warn" ? "risk" : "mode";
  const badgeValue =
    summary.tone === "error" ? "halted" : summary.tone === "warn" ? "elevated" : rawMode;

  return (
    <section
      className={`panel autopilot-strip${summary.tone === "error" ? " panel-bad" : summary.tone === "warn" ? " panel-warn" : ""}`}
      aria-label="Autopilot summary"
    >
      <div className="strip grow">
        <Figure
          label="Autopilot"
          value={
            <StatusBadge kind={badgeKind} value={badgeValue} label={summary.modeLabel} compact />
          }
        />
        <Figure
          label="Active"
          value={
            summary.totalStrategies > 0
              ? `${summary.activeCount} / ${summary.totalStrategies}`
              : "—"
          }
        />
        <Figure label="Paused" value={hasAutomation ? summary.pausedCount : "—"} />
        <Figure
          label="Awaiting approval"
          value={hasLifecycle ? summary.awaitingApprovalCount : "—"}
          tone={hasLifecycle && summary.awaitingApprovalCount > 0 ? "gain" : undefined}
        />
        <Figure
          label="Circuit breakers"
          value={
            !hasBreakers ? (
              "—"
            ) : (
              <StatusBadge
                kind="risk"
                value={summary.openBreakersCount > 0 ? "tripped" : "normal"}
                label={
                  summary.openBreakersCount > 0 ? `${summary.openBreakersCount} open` : "All closed"
                }
                compact
              />
            )
          }
          tone={hasBreakers && summary.openBreakersCount > 0 ? "loss" : undefined}
        />
      </div>
      <div className="inline-actions">
        {summary.awaitingApprovalCount > 0 && showAutomationLink ? (
          <Button small intent="success" icon="endorsed" onClick={() => navigate("/automation")}>
            Review approvals ({summary.awaitingApprovalCount})
          </Button>
        ) : showAutomationLink ? (
          <Button small outlined icon="automatic-updates" onClick={() => navigate("/automation")}>
            Automation controls
          </Button>
        ) : null}
      </div>
    </section>
  );
}
