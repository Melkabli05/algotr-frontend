import { Button, HTMLTable, Tag } from "@blueprintjs/core";
import { useState } from "react";
import { Link } from "react-router";
import {
  useAutomationQuery,
  useCommandCenterQuery,
  useComplianceImpactQuery,
  useDecisionsQuery,
  useFreshnessQuery,
} from "../../api/queries";
import { percent } from "../../format";
import { Th } from "../Explained";
import { Figure } from "../Figure";
import {
  DecisionDrawer,
  decisionActionMeta,
  EvaluateDecisionDialog,
  RegimeProbBar,
  type TradeDecision,
} from "../intelligence/DecisionDetail";
import { Loadable } from "../Loadable";

/**
 * Autonomous Investment Operations overview rendered on Desk & Command Center:
 * 1) System status & Market Regime snapshot
 * 2) 5-stage autonomous decision pipeline
 * 3) Inspectable persisted TradeDecision history + on-demand evaluator
 */
export function IntelligenceOverview({ compact = false }: { compact?: boolean }) {
  const cc = useCommandCenterQuery("SPUS", 10);
  const decisions = useDecisionsQuery(compact ? 6 : 15);
  const automation = useAutomationQuery();
  const freshness = useFreshnessQuery();
  const impact = useComplianceImpactQuery("AAOIFI_21");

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

  const pipelineStages: {
    index: string;
    title: string;
    note: string;
    to: string;
    tone?: "warn" | "bad";
  }[] = [
    {
      index: "01",
      title: "Market Intelligence",
      note: regime
        ? `${regime.dominant_regime} · ${regime.volatility_state} vol`
        : staleFeeds > 0
          ? `${staleFeeds} feed alert${staleFeeds === 1 ? "" : "s"}`
          : "Regime standby",
      to: "/markets",
      tone: regime?.volatility_state === "stressed" || staleFeeds > 0 ? "warn" : undefined,
    },
    {
      index: "02",
      title: "Strategy Intelligence",
      note: drifts > 0 ? `${drifts} drift event${drifts === 1 ? "" : "s"}` : "Signals & XAI",
      to: "/signals",
      tone: drifts > 0 ? "warn" : undefined,
    },
    {
      index: "03",
      title: "Portfolio Construction",
      note: mode === "off" ? "Manual only" : `${mode} autopilot`,
      to: "/positions",
    },
    {
      index: "04",
      title: "Risk & Shariah",
      note:
        halted || activeBreakers > 0 || impactedHoldings > 0
          ? `${activeBreakers} breaker · ${impactedHoldings} Shariah`
          : "Gates clear",
      to: impactedHoldings > 0 ? "/compliance" : "/risk",
      tone: halted || activeBreakers > 0 || impactedHoldings > 0 ? "bad" : undefined,
    },
    {
      index: "05",
      title: "Execution Auth",
      note:
        rejections > 0
          ? `${rejections} recent rejection${rejections === 1 ? "" : "s"}`
          : `${snapshot?.recent_decision_count ?? 0} recent decisions`,
      to: "/orders",
      tone: rejections > 0 ? "warn" : undefined,
    },
  ];

  const rows = decisions.data ?? [];

  return (
    <div className="stack">
      <section className="panel stack-sm" aria-labelledby="intel-overview-title">
        <div className="panel-head">
          <div className="row">
            <h2 className="panel-title m-0" id="intel-overview-title">
              Autonomous operations
            </h2>
            {regime ? (
              <Tag minimal round>
                {snapshot?.benchmark} · {regime.dominant_regime}
              </Tag>
            ) : null}
          </div>
          <div className="inline-actions">
            <Button small outlined icon="shield" onClick={() => setEvaluateOpen(true)}>
              Evaluate decision
            </Button>
          </div>
        </div>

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
          <p className="muted m-0">
            Intelligence snapshot unavailable — check System health or run backend migrations.
          </p>
        ) : null}

        <nav className="decision-pipeline" aria-label="Autonomous decision pipeline">
          {pipelineStages.map((stage) => (
            <Link
              key={stage.index}
              to={stage.to}
              className={`pipeline-stage${stage.tone ? ` pipeline-stage-${stage.tone}` : ""}`}
            >
              <div className="pipeline-stage-head">
                <span className="pipeline-stage-index">{stage.index}</span>
                <span className="pipeline-stage-title">{stage.title}</span>
              </div>
              <span className="pipeline-stage-note">{stage.note}</span>
            </Link>
          ))}
        </nav>
      </section>

      <section className="panel stack-sm" aria-labelledby="recent-decisions-title">
        <div className="panel-head">
          <h2 className="panel-title m-0" id="recent-decisions-title">
            Recent trade decisions
          </h2>
          <div className="inline-actions">
            <Button small minimal icon="play" onClick={() => setEvaluateOpen(true)}>
              Evaluate candidate
            </Button>
            <Link to="/audit" className="chart-link">
              Audit history
            </Link>
          </div>
        </div>
        <Loadable
          query={decisions}
          rows={3}
          isEmpty={rows.length === 0}
          empty="No persisted trade decisions yet — use Evaluate decision to run a fail-closed check."
          emptyIcon="shield"
        >
          <HTMLTable compact striped interactive className="table-full num">
            <thead>
              <tr>
                <Th>As of</Th>
                <Th>Instrument</Th>
                <Th>Strategy</Th>
                <Th>Action</Th>
                <Th className="right">Weight</Th>
                <Th className="right">Conf.</Th>
                <Th className="right">Uncert.</Th>
                <Th>Governance</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((decision) => {
                const meta = decisionActionMeta(decision.action);
                return (
                  <tr
                    key={decision.id}
                    onClick={() => setSelectedDecision(decision)}
                    style={{ cursor: "pointer" }}
                  >
                    <td>{decision.as_of}</td>
                    <td>
                      <strong>{decision.instrument}</strong>
                    </td>
                    <td>{decision.strategy}</td>
                    <td>
                      <Tag minimal round intent={meta.intent} icon={meta.icon}>
                        {meta.label}
                      </Tag>
                    </td>
                    <td className="right">{percent(decision.proposed_weight, 1)}</td>
                    <td className="right">{percent(decision.confidence, 0)}</td>
                    <td className="right">{percent(decision.uncertainty, 0)}</td>
                    <td>
                      <div className="m3-badge-row">
                        <Tag
                          minimal
                          intent={decision.risk_assessment.approved ? "success" : "danger"}
                        >
                          Risk {decision.risk_assessment.approved ? "OK" : "Block"}
                        </Tag>
                        <Tag
                          minimal
                          intent={decision.shariah_assessment.allowed ? "success" : "danger"}
                        >
                          Shariah {decision.shariah_assessment.allowed ? "OK" : "Block"}
                        </Tag>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </HTMLTable>
        </Loadable>
      </section>

      <DecisionDrawer decision={selectedDecision} onClose={() => setSelectedDecision(null)} />
      <EvaluateDecisionDialog isOpen={evaluateOpen} onClose={() => setEvaluateOpen(false)} />
    </div>
  );
}
