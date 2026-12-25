import { Button, Icon, Tag } from "@blueprintjs/core";
import type { ColDef } from "ag-grid-community";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import {
  useAutomationQuery,
  useCommandCenterQuery,
  useComplianceImpactQuery,
  useDecisionsQuery,
  useFreshnessQuery,
  useLedgerReconciliationQuery,
  useModelsHealthQuery,
  useOpenOrdersQuery,
  usePortfoliosQuery,
  useSystematicAgentsQuery,
  useSystematicOverviewQuery,
  useSystemStatusQuery,
} from "../../api/queries";
import { percent } from "../../format";
import { useDark } from "../../shell/theme";
import { numClass } from "../cells";
import { Figure } from "../Figure";
import { Grid } from "../Grid";
import {
  DecisionDrawer,
  decisionLifecycleState,
  EvaluateDecisionDialog,
  RegimeProbBar,
  type TradeDecision,
} from "../intelligence/DecisionDetail";
import { Loadable } from "../Loadable";
import { SectionCard } from "../SectionCard";
import { StateView } from "../StateView";
import { StatusBadge } from "../StatusBadge";

const OPEN_ORDER_STATUSES = new Set(["new", "accepted", "partially_filled", "held", "pending_new"]);

type StageTone = "ok" | "warn" | "bad" | "muted" | "accent";

interface PipelineStage {
  index: string;
  title: string;
  note: string;
  to: string;
  tone?: "warn" | "bad";
  statusTone: StageTone;
  statusLabel: string;
  evaluating?: boolean;
}

/**
 * 7-Stage Autonomous Investment Operations Overview rendered on Desk (compact) & Command Center:
 * 1) Operational & Market Regime telemetry
 * 2) 7-stage Intelligence Pipeline (Market Intelligence -> Monitoring)
 * 3) Accessible AG Grid of persisted TradeDecisions + on-demand evaluator
 */
export function IntelligenceOverview({ compact = false }: { compact?: boolean }) {
  const dark = useDark();
  const cc = useCommandCenterQuery("SPUS", 10);
  const decisions = useDecisionsQuery(compact ? 6 : 15);
  const automation = useAutomationQuery();
  const freshness = useFreshnessQuery();
  const impact = useComplianceImpactQuery("AAOIFI_21");
  const agents = useSystematicAgentsQuery();
  const overview = useSystematicOverviewQuery();
  const modelsHealth = useModelsHealthQuery();
  const portfolios = usePortfoliosQuery();
  const orders = useOpenOrdersQuery();
  const systemStatus = useSystemStatusQuery();
  const reconciliation = useLedgerReconciliationQuery();

  const [selectedDecision, setSelectedDecision] = useState<TradeDecision | null>(null);
  const [evaluateOpen, setEvaluateOpen] = useState(false);

  const snapshot = cc.data;
  const regime = snapshot?.regime;
  const mode = automation.data?.config.mode ?? "off";
  const halted = Boolean(automation.data?.halted);
  const activeBreakers = snapshot?.active_breaker_count ?? 0;
  const rejections = snapshot?.recent_rejection_count ?? 0;
  const drifts = snapshot?.recent_drift_count ?? 0;
  const impactedHoldings = (impact.data ?? []).filter((item) => !item.allowed).length;
  const staleFeeds = (freshness.data?.feeds ?? []).filter((f) => f.level !== "ok").length;

  const agentRows = agents.data?.status.agents ?? [];
  const unexplainedAgents = agentRows.reduce((sum, a) => sum + (a.unexplained ?? 0), 0);
  const agentsBusy = Boolean(agents.data?.status.busy);

  const activeStrategies =
    (overview.data?.strategies ?? []).filter((s) => s.active).length +
    (overview.data?.ensemble_active ? 1 : 0);
  const degradedModels = (modelsHealth.data ?? []).filter((m) => m.failure_type !== "none").length;
  const technicalModelFailures = (modelsHealth.data ?? []).filter(
    (m) => m.failure_type === "technical",
  ).length;

  const activeMandates = (portfolios.data ?? []).filter((p) => p.active).length;
  const openOrdersCount = (orders.data ?? []).filter((o) =>
    OPEN_ORDER_STATUSES.has(o.status),
  ).length;

  const sysChecks = systemStatus.data?.checks ?? [];
  const sysErrors = sysChecks.filter((c) => c.level === "error").length;
  const sysWarnings = sysChecks.filter((c) => c.level === "warn").length;
  const reconDiffs = reconciliation.data?.differences?.length ?? 0;
  const reconOk = reconciliation.data ? reconciliation.data.ok : null;

  const isEvaluating = cc.isFetching || decisions.isFetching || agentsBusy;

  const pipelineStages: PipelineStage[] = [
    {
      index: "01",
      title: "Market Intelligence",
      note: regime
        ? `${regime.dominant_regime} · ${regime.volatility_state} vol`
        : staleFeeds > 0
          ? `${staleFeeds} feed${staleFeeds === 1 ? "" : "s"} lagging`
          : "Regime standby",
      to: "/markets",
      tone: regime?.volatility_state === "stressed" || staleFeeds > 0 ? "warn" : undefined,
      statusTone: staleFeeds > 0 ? "warn" : freshness.isError ? "muted" : "ok",
      statusLabel: staleFeeds > 0 ? "Stale" : freshness.isError ? "Offline" : "Fresh",
      evaluating: cc.isFetching,
    },
    {
      index: "02",
      title: "Signal Evaluation",
      note:
        drifts > 0
          ? `${drifts} drift · ${unexplainedAgents} unexpl.`
          : unexplainedAgents > 0
            ? `${unexplainedAgents} unexplained`
            : `${agentRows.length} agent${agentRows.length === 1 ? "" : "s"}`,
      to: "/signals",
      tone: drifts > 0 || unexplainedAgents > 0 ? "warn" : undefined,
      statusTone: drifts > 0 || unexplainedAgents > 0 ? "warn" : "ok",
      statusLabel: drifts > 0 ? "Drift" : unexplainedAgents > 0 ? "Watch" : "Nominal",
      evaluating: agentsBusy,
    },
    {
      index: "03",
      title: "Strategy Selection",
      note:
        degradedModels > 0
          ? `${activeStrategies} active · ${degradedModels} deg.`
          : `${activeStrategies} active${overview.data?.ensemble_active ? " + ens." : ""}`,
      to: "/strategies",
      tone: technicalModelFailures > 0 ? "bad" : degradedModels > 0 ? "warn" : undefined,
      statusTone:
        technicalModelFailures > 0
          ? "bad"
          : degradedModels > 0
            ? "warn"
            : activeStrategies > 0
              ? "ok"
              : "muted",
      statusLabel:
        technicalModelFailures > 0
          ? "Fault"
          : degradedModels > 0
            ? "Degraded"
            : activeStrategies > 0
              ? "Active"
              : "Idle",
    },
    {
      index: "04",
      title: "Portfolio Construction",
      note: `${activeMandates} mandate${activeMandates === 1 ? "" : "s"}`,
      to: "/positions",
      statusTone: mode === "off" ? "muted" : "accent",
      statusLabel: mode === "off" ? "Manual" : mode,
    },
    {
      index: "05",
      title: "Risk & Shariah Governance",
      note:
        halted || activeBreakers > 0 || impactedHoldings > 0
          ? `${activeBreakers} brk · ${impactedHoldings} Shariah`
          : "0 brk · 0 flags",
      to: impactedHoldings > 0 ? "/compliance" : "/risk",
      tone: halted || activeBreakers > 0 || impactedHoldings > 0 ? "bad" : undefined,
      statusTone: halted || activeBreakers > 0 || impactedHoldings > 0 ? "bad" : "ok",
      statusLabel: halted
        ? "Halted"
        : activeBreakers > 0 || impactedHoldings > 0
          ? "Blocked"
          : "Clear",
    },
    {
      index: "06",
      title: "Execution Authorization",
      note:
        rejections > 0
          ? `${rejections} rej. · ${openOrdersCount} open`
          : `${snapshot?.recent_decision_count ?? 0} dec. · ${openOrdersCount} open`,
      to: "/orders",
      tone: rejections > 0 ? "warn" : undefined,
      statusTone: rejections > 0 ? "warn" : openOrdersCount > 0 ? "accent" : "ok",
      statusLabel: rejections > 0 ? "Rejected" : openOrdersCount > 0 ? "Working" : "Ready",
      evaluating: decisions.isFetching,
    },
    {
      index: "07",
      title: "Monitoring",
      note:
        sysErrors > 0 || reconDiffs > 0
          ? `${sysErrors} err · ${reconDiffs} diff`
          : sysWarnings > 0
            ? `${sysWarnings} warn · recon OK`
            : reconOk === false
              ? "Ledger mismatch"
              : "Ledger synced",
      to: "/system",
      tone: sysErrors > 0 || reconOk === false ? "bad" : sysWarnings > 0 ? "warn" : undefined,
      statusTone:
        sysErrors > 0 || reconOk === false
          ? "bad"
          : systemStatus.isError
            ? "muted"
            : sysWarnings > 0
              ? "warn"
              : "ok",
      statusLabel:
        sysErrors > 0 || reconOk === false
          ? "Attention"
          : systemStatus.isError
            ? "Offline"
            : sysWarnings > 0
              ? "Watch"
              : "Healthy",
    },
  ];

  const decisionColumns = useMemo<ColDef<TradeDecision>[]>(
    () => [
      { field: "as_of", headerName: "As of", minWidth: 116, width: 118, cellClass: numClass },
      {
        field: "instrument",
        headerName: "Instrument",
        minWidth: 96,
        width: 108,
        cellStyle: { fontWeight: 600 },
      },
      { field: "strategy", headerName: "Strategy", minWidth: 140, flex: 1.4 },
      {
        field: "action",
        headerName: "Lifecycle",
        minWidth: 144,
        width: 152,
        cellRenderer: (params: { data?: TradeDecision }) => {
          if (!params.data) return null;
          return (
            <StatusBadge kind="decision" value={decisionLifecycleState(params.data)} compact />
          );
        },
      },
      {
        field: "proposed_weight",
        headerName: "Weight",
        type: "rightAligned",
        cellClass: numClass,
        minWidth: 86,
        width: 92,
        maxWidth: 110,
        valueFormatter: (params) => percent(params.value as number | null | undefined, 1),
      },
      {
        field: "confidence",
        headerName: "Conf.",
        type: "rightAligned",
        cellClass: numClass,
        minWidth: 78,
        width: 84,
        maxWidth: 100,
        valueFormatter: (params) => percent(params.value as number | null | undefined, 0),
      },
      {
        field: "uncertainty",
        headerName: "Uncert.",
        type: "rightAligned",
        cellClass: numClass,
        minWidth: 82,
        width: 88,
        maxWidth: 104,
        valueFormatter: (params) => percent(params.value as number | null | undefined, 0),
      },
      {
        headerName: "Risk",
        minWidth: 112,
        width: 118,
        valueGetter: (params) =>
          params.data ? (params.data.risk_assessment.approved ? "Approved" : "Blocked") : "",
        cellRenderer: (params: { data?: TradeDecision }) => {
          const d = params.data;
          if (!d) return null;
          return (
            <StatusBadge
              kind="risk"
              value={d.risk_assessment.approved ? "approved" : "critical"}
              label={d.risk_assessment.approved ? "Approved" : "Blocked"}
              title={
                d.risk_assessment.approved
                  ? "Risk approved"
                  : d.risk_assessment.reasons.join("; ") || "Risk blocked"
              }
              compact
            />
          );
        },
      },
      {
        headerName: "Shariah",
        minWidth: 112,
        width: 118,
        valueGetter: (params) =>
          params.data ? (params.data.shariah_assessment.allowed ? "Allowed" : "Blocked") : "",
        cellRenderer: (params: { data?: TradeDecision }) => {
          const d = params.data;
          if (!d) return null;
          return (
            <StatusBadge
              kind="shariah"
              value={
                d.shariah_assessment.status ||
                (d.shariah_assessment.allowed ? "compliant" : "non_compliant")
              }
              label={d.shariah_assessment.allowed ? "Allowed" : "Blocked"}
              title={
                d.shariah_assessment.rationale ||
                (d.shariah_assessment.allowed ? "Shariah compliant" : "Shariah blocked")
              }
              compact
            />
          );
        },
      },
    ],
    [],
  );

  const rows = decisions.data ?? [];

  return (
    <div className="stack">
      <SectionCard
        id="intel-overview"
        title="Intelligence pipeline"
        info="7-stage deterministic decision chain from market regime detection through risk, Shariah governance, execution, and continuous monitoring."
        badge={
          <div className="m3-badge-row">
            {regime ? (
              <Tag minimal round>
                {snapshot?.benchmark} · {regime.dominant_regime}
              </Tag>
            ) : null}
            {isEvaluating ? (
              <Tag minimal round intent="primary" icon="pulse">
                Evaluating
              </Tag>
            ) : null}
          </div>
        }
        actions={
          <Button small outlined icon="shield" onClick={() => setEvaluateOpen(true)}>
            Evaluate decision
          </Button>
        }
      >
        {!compact ? (
          <div className="strip">
            <Figure
              label="Autopilot"
              value={halted ? "Halted" : mode}
              tone={halted ? "loss" : "flat"}
            />
            <Figure
              label="Active breakers"
              value={snapshot ? activeBreakers : "—"}
              tone={activeBreakers > 0 ? "loss" : "flat"}
            />
            <Figure
              label="Recent rejections"
              value={snapshot ? rejections : "—"}
              tone={rejections > 0 ? "loss" : "flat"}
            />
            <Figure
              label="Drift alerts"
              value={snapshot ? drifts : "—"}
              tone={drifts > 0 ? "loss" : "flat"}
            />
            <Figure
              label="Shariah impacts"
              value={impact.data ? impactedHoldings : "—"}
              tone={impactedHoldings > 0 ? "loss" : "flat"}
            />
            <Figure
              label="Feed status"
              value={freshness.data ? (staleFeeds > 0 ? `${staleFeeds} degraded` : "Fresh") : "—"}
              tone={staleFeeds > 0 ? "loss" : "gain"}
            />
          </div>
        ) : null}

        {regime ? (
          <div className="m3-sub-card stack-xs">
            <div className="panel-head">
              <span className="figure-label">
                Market regime ({snapshot?.benchmark}, as of {regime.as_of})
              </span>
              <span className="muted num">
                vol {percent(regime.annual_volatility, 1)} · uncertainty{" "}
                {percent(regime.uncertainty, 0)}
              </span>
            </div>
            <RegimeProbBar regime={regime} />
          </div>
        ) : cc.isError ? (
          <StateView
            state="unavailable"
            message="Intelligence snapshot unavailable — check System health or run backend migrations."
            onRetry={() => cc.refetch()}
          />
        ) : null}

        <nav className="decision-pipeline" aria-label="7-stage autonomous decision pipeline">
          {pipelineStages.map((stage) => (
            <Link
              key={stage.index}
              to={stage.to}
              className={`pipeline-stage${stage.tone ? ` pipeline-stage-${stage.tone}` : ""}${
                stage.evaluating ? " is-evaluating" : ""
              }`}
            >
              <div className="pipeline-stage-head">
                <span className="pipeline-stage-index">{stage.index}</span>
                <span className={`pipeline-stage-status pipeline-stage-status-${stage.statusTone}`}>
                  <span className="pipeline-stage-dot" aria-hidden="true" />
                  <span>{stage.statusLabel}</span>
                </span>
              </div>
              <span className="pipeline-stage-title">{stage.title}</span>
              <span className="pipeline-stage-note num" title={stage.note}>
                {stage.note}
              </span>
            </Link>
          ))}
        </nav>
      </SectionCard>

      <SectionCard
        id="recent-decisions"
        title="Recent trade decisions"
        info="Inspect any persisted decision for full regime, risk, Shariah, and evidence details."
        actions={
          <>
            <Button small minimal icon="play" onClick={() => setEvaluateOpen(true)}>
              Evaluate candidate
            </Button>
            <Link to="/audit" className="chart-link">
              <Icon icon="manual" size={12} aria-hidden="true" /> Audit history
            </Link>
          </>
        }
      >
        <Loadable
          query={decisions}
          rows={3}
          isEmpty={rows.length === 0}
          empty="No persisted decisions yet — run Evaluate decision for a fail-closed check."
          emptyIcon="shield"
          emptyAction={
            <Button small outlined icon="shield" onClick={() => setEvaluateOpen(true)}>
              Evaluate decision
            </Button>
          }
        >
          <Grid
            rows={rows}
            columns={decisionColumns}
            rowId={(row) => row.id}
            onRow={(row) => setSelectedDecision(row)}
            dark={dark}
            empty="No persisted trade decisions yet"
            ariaLabel="Recent trade decisions"
          />
        </Loadable>
      </SectionCard>

      <DecisionDrawer decision={selectedDecision} onClose={() => setSelectedDecision(null)} />
      <EvaluateDecisionDialog isOpen={evaluateOpen} onClose={() => setEvaluateOpen(false)} />
    </div>
  );
}
