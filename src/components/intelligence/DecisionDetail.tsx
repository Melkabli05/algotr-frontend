import {
  Button,
  Callout,
  Checkbox,
  Dialog,
  DialogBody,
  DialogFooter,
  Drawer,
  FormGroup,
  HTMLSelect,
  HTMLTable,
  InputGroup,
  NumericInput,
  Position,
  Tag,
} from "@blueprintjs/core";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { api, detail } from "../../api/client";
import { invalidateIntelligence } from "../../api/invalidation";
import {
  useAccountQuery,
  useOpenOrdersQuery,
  usePortfoliosQuery,
  usePositionsQuery,
  useStrategyCatalogQuery,
} from "../../api/queries";
import type { components } from "../../api/schema";
import { money, percent, signedPercent, time } from "../../format";
import { normalizeSymbol } from "../../forms/validation";
import { usePhone } from "../../shell/mobile";
import { useTicket } from "../../shell/ticket";
import { notifySuccess } from "../../toaster";
import { LinkedCommand } from "../desk/ExecutionTrace";
import { Th } from "../Explained";
import { Figure } from "../Figure";
import { StatusBadge } from "../StatusBadge";

export type TradeDecision = components["schemas"]["TradeDecision"];
export type RegimeSnapshot = components["schemas"]["RegimeSnapshot"];
export type ShariahStandard = components["schemas"]["DecisionRequest"]["standard"];
export type PortfolioPolicyCheck = components["schemas"]["PortfolioPolicyCheck"];
export type Order = components["schemas"]["Order"];

export type DecisionLifecycleState = "proposed" | "evaluated" | "authorized" | "rejected";

export function decisionLifecycleState(
  decision: TradeDecision,
  options?: { isPreview?: boolean },
): DecisionLifecycleState {
  if (options?.isPreview || decision.action === "do_nothing") {
    return "evaluated";
  }
  if (decision.action === "authorize" && decision.authorized) {
    return "authorized";
  }
  if (decision.action === "reject") {
    return "rejected";
  }
  return "proposed";
}

export function decisionActionMeta(action: TradeDecision["action"]): {
  label: string;
  intent: "success" | "warning" | "danger";
  icon: "tick-circle" | "pause" | "ban-circle";
} {
  if (action === "authorize") {
    return { label: "Authorized", intent: "success", icon: "tick-circle" };
  }
  if (action === "do_nothing") {
    return { label: "Hold / Do nothing", intent: "warning", icon: "pause" };
  }
  return { label: "Rejected", intent: "danger", icon: "ban-circle" };
}

const SHARIAH_STANDARDS: { value: ShariahStandard; label: string }[] = [
  { value: "AAOIFI_21", label: "AAOIFI Standard 21" },
  { value: "DJIM", label: "Dow Jones Islamic" },
  { value: "SP_SHARIAH", label: "S&P Shariah" },
  { value: "MSCI_ISLAMIC", label: "MSCI Islamic" },
];

const WORKING_ORDER_STATUSES = new Set([
  "new",
  "accepted",
  "pending_new",
  "partially_filled",
  "held",
  "pending_replace",
]);

function orderLifecycleValue(status: string): string {
  const norm = status.toLowerCase();
  if (norm === "filled") return "filled";
  if (norm === "partially_filled") return "partially_filled";
  if (WORKING_ORDER_STATUSES.has(norm)) return "submitted";
  if (norm === "rejected" || norm === "canceled" || norm === "expired") return "rejected";
  return norm;
}

export function RegimeProbBar({ regime }: { regime: RegimeSnapshot }) {
  const entries = Object.entries(regime.probabilities).sort((a, b) => b[1] - a[1]);
  const colorFor = (key: string) => {
    if (key === "trending") return "var(--gain)";
    if (key === "volatile") return "var(--loss)";
    return "var(--md-sys-color-primary)";
  };
  return (
    <div className="stack-xs">
      <div className="regime-prob-bar" role="img" aria-label="Regime probability breakdown">
        {entries.map(([key, value]) => (
          <span
            key={key}
            className="regime-prob-seg"
            style={{
              flexGrow: Math.max(value, 0.001),
              background: colorFor(key),
            }}
            title={`${key}: ${percent(value, 0)}`}
          />
        ))}
      </div>
      <div className="m3-badge-row num">
        {entries.map(([key, value]) => (
          <span key={key} className="muted" style={{ fontSize: 11.5 }}>
            {key} {percent(value, 0)}
          </span>
        ))}
      </div>
    </div>
  );
}

/**
 * Reusable inspector for any persisted or on-demand `TradeDecision` record.
 * Surfaces lifecycle state, mandate context, regime, supporting signals, outcome distribution,
 * marginal portfolio impact, independent risk supervisor verdict, point-in-time Shariah verdict,
 * evidence citations, and unlinked symbol-matched broker orders.
 */
export function DecisionDetail({
  decision,
  showTicketAction = true,
  onAfterTicket,
  isPreview = false,
  mandateName = null,
}: {
  decision: TradeDecision;
  showTicketAction?: boolean;
  onAfterTicket?: () => void;
  isPreview?: boolean;
  mandateName?: string | null;
}) {
  const openTicket = useTicket();
  const phone = usePhone();
  const account = useAccountQuery();
  const orders = useOpenOrdersQuery();
  const trace = api.useQuery(
    "get",
    "/intelligence/decisions/{decision_id}/trace",
    { params: { path: { decision_id: decision.id } } },
    { enabled: !isPreview, refetchInterval: 30000 },
  );

  const meta = decisionActionMeta(decision.action);
  const lifecycle = decisionLifecycleState(decision, { isPreview });
  const dist = decision.expected_distribution;
  const impact = decision.portfolio_impact;
  const risk = decision.risk_assessment;
  const shariah = decision.shariah_assessment;
  const rel = decision.data_reliability;
  const singleBreaches = Object.entries(impact.single_name_breaches);
  const sectorBreaches = Object.entries(impact.sector_breaches);

  const accountEquity = account.data?.equity;
  const estimatedSizeUsd =
    accountEquity != null && Number.isFinite(accountEquity) && accountEquity > 0
      ? accountEquity * decision.proposed_weight
      : null;

  const matchedOrders = useMemo(
    () =>
      (orders.data ?? [])
        .filter((order) => order.symbol.toUpperCase() === decision.instrument.toUpperCase())
        .slice(0, 6),
    [orders.data, decision.instrument],
  );

  return (
    <div className="stack">
      <Callout intent={meta.intent} icon={meta.icon} compact>
        <div className="panel-head">
          <div className="row">
            <strong>
              {meta.label}: {decision.instrument}
            </strong>
            <StatusBadge kind="decision" value={lifecycle} compact />
            {isPreview ? <StatusBadge kind="dataNature" value="hypothetical" compact /> : null}
            <Tag minimal round>
              {decision.strategy}
            </Tag>
            <Tag minimal round className="num">
              {decision.as_of}
            </Tag>
          </div>
          {!phone && showTicketAction && decision.authorized && decision.proposed_weight > 0 ? (
            <Button
              small
              outlined
              icon="exchange"
              title="Opens the manual Order Ticket for review; does not auto-submit."
              onClick={() => {
                onAfterTicket?.();
                openTicket({
                  symbol: decision.instrument,
                  side: "buy",
                  ...(isPreview ? {} : { decisionId: decision.id, route: "direct" as const }),
                });
              }}
            >
              Open in ticket
            </Button>
          ) : null}
        </div>
        <p className="m-0 mt-1">{decision.explanation}</p>
        {phone && showTicketAction && decision.authorized && decision.proposed_weight > 0 ? (
          <p className="muted caption m-0 mt-1">
            Order ticket handoff is restricted to desktop viewports.
          </p>
        ) : null}
      </Callout>

      <section className="m3-sub-card stack-xs" aria-label="Context and sizing summary">
        <div className="panel-head">
          <h3 className="panel-title m-0">Decision context &amp; sizing</h3>
          <span className="muted caption">
            Mandate:{" "}
            {mandateName ? (
              <strong>{mandateName}</strong>
            ) : (
              "Default platform limits (mandate not stored in decision record)"
            )}
          </span>
        </div>
        <div className="strip">
          <Figure label="Proposed weight" value={percent(decision.proposed_weight, 1)} />
          <Figure
            label="Estimated size ($)"
            value={estimatedSizeUsd != null ? money(estimatedSizeUsd) : "—"}
            note={
              estimatedSizeUsd != null
                ? "Estimated from current equity"
                : "Account equity unavailable"
            }
          />
          <Figure label="Confidence" value={percent(decision.confidence, 0)} />
          <Figure label="Uncertainty" value={percent(decision.uncertainty, 0)} />
          <Figure label="Est. cost" value={`${decision.transaction_cost_bps.toFixed(1)} bps`} />
          <Figure label="Cost drag" value={percent(decision.transaction_cost_drag, 3)} />
          {rel ? (
            <Figure
              label="Data reliability"
              value={`${rel.score.toFixed(0)}/100`}
              tone={rel.tradable ? "gain" : "loss"}
              note={rel.tradable ? "tradable" : "below threshold"}
            />
          ) : null}
        </div>
      </section>

      <section className="m3-sub-card stack-xs" aria-label="Market regime context">
        <div className="panel-head">
          <h3 className="panel-title m-0">Market regime</h3>
          <div className="m3-badge-row">
            <Tag minimal round>
              {decision.market_regime.dominant_regime}
            </Tag>
            <StatusBadge
              kind="risk"
              value={
                decision.market_regime.volatility_state === "stressed"
                  ? "critical"
                  : decision.market_regime.volatility_state === "normal"
                    ? "normal"
                    : "elevated"
              }
              label={`Vol: ${decision.market_regime.volatility_state}`}
              compact
            />
          </div>
        </div>
        <div className="strip">
          <Figure label="Annual vol" value={percent(decision.market_regime.annual_volatility, 1)} />
          <Figure
            label="Vol percentile"
            value={`${Math.round(decision.market_regime.volatility_percentile * 100)}th`}
          />
          <Figure label="Trend strength" value={decision.market_regime.trend_strength.toFixed(2)} />
          <Figure
            label="Regime uncertainty"
            value={percent(decision.market_regime.uncertainty, 0)}
          />
        </div>
        <RegimeProbBar regime={decision.market_regime} />
      </section>

      <div className="grid-2">
        <section className="m3-sub-card stack-xs" aria-label="Risk supervisor assessment">
          <div className="panel-head">
            <h3 className="panel-title m-0">Risk supervisor</h3>
            <StatusBadge
              kind="risk"
              value={risk.approved ? "approved" : "critical"}
              label={risk.approved ? "Approved" : "Blocked"}
              compact
            />
          </div>
          <div className="strip">
            <Figure
              label="Gross after"
              value={percent(risk.gross_after, 1)}
              note={`max ${percent(risk.max_gross, 0)}`}
            />
            <Figure
              label="Halted"
              value={risk.halted ? "Yes" : "No"}
              tone={risk.halted ? "loss" : "flat"}
            />
          </div>
          {risk.active_breakers.length > 0 ? (
            <p className="loss m-0">Active breakers: {risk.active_breakers.join(", ")}</p>
          ) : null}
          {risk.breaches.length > 0 ? (
            <p className="loss m-0">Breaches: {risk.breaches.join(", ")}</p>
          ) : null}
          {risk.reasons.length > 0 ? (
            <ul className="m-0 pl-4">
              {risk.reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          ) : (
            <p className="muted m-0">All pre-trade risk limits satisfied.</p>
          )}
        </section>

        <section className="m3-sub-card stack-xs" aria-label="Shariah compliance assessment">
          <div className="panel-head">
            <h3 className="panel-title m-0">Shariah governance</h3>
            <StatusBadge
              kind="shariah"
              value={shariah.status || (shariah.allowed ? "compliant" : "non_compliant")}
              label={shariah.allowed ? "Allowed" : "Blocked"}
              compact
            />
          </div>
          <div className="strip">
            <Figure label="Standard" value={shariah.standard} />
            <Figure label="Status" value={shariah.status.replaceAll("_", " ")} />
            <Figure label="As of" value={shariah.as_of ?? "none"} />
          </div>
          <p className="muted m-0">
            Source: <span className="num">{shariah.source}</span>
          </p>
          <p className="m-0">{shariah.rationale}</p>
        </section>
      </div>

      <section className="m3-sub-card stack-xs" aria-label="Expected return distribution">
        <div className="panel-head">
          <div className="row">
            <h3 className="panel-title m-0">
              Outcome distribution ({dist.horizon_days}d · {dist.paths.toLocaleString()} paths)
            </h3>
            <StatusBadge kind="dataNature" value="simulated" compact />
          </div>
          <span className="muted num">P(return &gt; 0) = {percent(dist.prob_positive, 0)}</span>
        </div>
        <div className="m3-stat-grid">
          <Figure label="Expected" value={signedPercent(dist.expected_return, 2)} />
          <Figure label="Median (p50)" value={signedPercent(dist.median_return, 2)} />
          <Figure
            label="p05 / p95"
            value={`${signedPercent(dist.p05, 1)} / ${signedPercent(dist.p95, 1)}`}
          />
          <Figure
            label="VaR 95% / ES 95%"
            value={`${percent(dist.var_95, 2)} / ${percent(dist.expected_shortfall_95, 2)}`}
          />
          <Figure
            label="VaR 99% / ES 99%"
            value={`${percent(dist.var_99, 2)} / ${percent(dist.expected_shortfall_99, 2)}`}
          />
          {dist.prob_breach_limit != null ? (
            <Figure
              label={`P(loss > ${percent(dist.loss_limit ?? 0.1, 0)})`}
              value={percent(dist.prob_breach_limit, 1)}
              tone={dist.prob_breach_limit > 0.15 ? "loss" : "flat"}
            />
          ) : null}
        </div>
      </section>

      <section className="m3-sub-card stack-xs" aria-label="Marginal portfolio impact">
        <h3 className="panel-title m-0">Marginal portfolio impact</h3>
        <div className="m3-stat-grid">
          <Figure
            label="Position weight"
            value={`${percent(impact.current_weight, 1)} → ${percent(impact.proposed_weight, 1)}`}
            note={`Δ ${signedPercent(impact.delta_weight, 1)}`}
          />
          <Figure
            label="Gross exposure"
            value={`${percent(impact.gross_before, 1)} → ${percent(impact.gross_after, 1)}`}
          />
          <Figure
            label="Portfolio vol"
            value={`${percent(impact.vol_before, 1)} → ${percent(impact.vol_after, 1)}`}
            note={`Δ ${signedPercent(impact.delta_vol, 2)}`}
          />
          <Figure
            label="1d VaR 99%"
            value={`${percent(impact.var_99_1d_before, 2)} → ${percent(impact.var_99_1d_after, 2)}`}
          />
        </div>
        {singleBreaches.length > 0 || sectorBreaches.length > 0 ? (
          <p className="loss m-0">
            Concentration breaches:{" "}
            {[
              ...singleBreaches.map(([k, v]) => `${k} ${percent(v, 1)}`),
              ...sectorBreaches.map(([k, v]) => `${k} sector ${percent(v, 1)}`),
            ].join(", ")}
          </p>
        ) : null}
      </section>

      <section className="m3-sub-card stack-xs" aria-label="Supporting signals and strategy">
        <div className="panel-head">
          <h3 className="panel-title m-0">Supporting signals</h3>
          <span className="muted caption">
            Selected strategy: <strong>{decision.strategy}</strong>
          </span>
        </div>
        {decision.supporting_signals.length > 0 ? (
          <HTMLTable compact striped className="table-full num">
            <thead>
              <tr>
                <Th>Name</Th>
                <Th>Source</Th>
                <Th>Direction</Th>
                <Th className="right">Value</Th>
                <Th className="right">Horizon</Th>
              </tr>
            </thead>
            <tbody>
              {decision.supporting_signals.map((sig) => (
                <tr key={`${sig.source}-${sig.name}-${sig.as_of}`}>
                  <td>{sig.name}</td>
                  <td>{sig.source}</td>
                  <td>{sig.direction > 0 ? "Long" : sig.direction < 0 ? "Avoid" : "Flat"}</td>
                  <td className="right">{sig.value.toFixed(3)}</td>
                  <td className="right">{sig.horizon_days}d</td>
                </tr>
              ))}
            </tbody>
          </HTMLTable>
        ) : (
          <p className="muted m-0">
            No individual supporting signals attached to this decision record.
          </p>
        )}
      </section>

      <section className="m3-sub-card stack-xs" aria-label="Evidence and symbol-matched orders">
        {decision.evidence_refs.length > 0 ? (
          <div className="stack-xs">
            <span className="figure-label">Evidence references</span>
            <ul className="m3-citation-list">
              {decision.evidence_refs.map((ref) => (
                <li key={ref} className="m3-citation-chip">
                  {ref}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {!isPreview ? (
          <div className="m3-rail-divider stack-xs">
            <h3 className="panel-title m-0">Linked execution evidence</h3>
            {trace.isError ? (
              <span className="muted">Linked evidence unavailable.</span>
            ) : trace.isLoading ? (
              <span className="muted">Loading linked execution…</span>
            ) : !trace.data?.commands?.length ? (
              <span className="muted">No explicitly linked commands recorded.</span>
            ) : (
              trace.data.commands.map((item) => (
                <LinkedCommand key={item.command?.id ?? item.events[0]?.time} evidence={item} />
              ))
            )}
          </div>
        ) : null}
        <div className="m3-rail-divider stack-xs">
          <div className="panel-head">
            <h3 className="panel-title m-0">
              Recent Broker Orders on {decision.instrument} (symbol-matched; not linked evidence)
            </h3>
          </div>
          {orders.isLoading ? (
            <p className="muted caption m-0">Loading broker orders for {decision.instrument}…</p>
          ) : orders.isError ? (
            <p className="muted caption m-0">
              Broker order cross-reference unavailable while offline.
            </p>
          ) : matchedOrders.length === 0 ? (
            <p className="muted caption m-0">
              No recent broker orders matched {decision.instrument}. Decision evaluation never
              submits orders automatically.
            </p>
          ) : (
            <HTMLTable compact striped className="table-full num">
              <thead>
                <tr>
                  <Th>Time</Th>
                  <Th>Side</Th>
                  <Th>Type</Th>
                  <Th>Status</Th>
                  <Th className="right">Qty</Th>
                  <Th className="right">Filled</Th>
                  <Th className="right">Avg price</Th>
                </tr>
              </thead>
              <tbody>
                {matchedOrders.map((order) => (
                  <tr key={order.id}>
                    <td>{order.submitted_at ? time(order.submitted_at) : "—"}</td>
                    <td>{order.side.toUpperCase()}</td>
                    <td>{order.type}</td>
                    <td>
                      <StatusBadge
                        kind="decision"
                        value={orderLifecycleValue(order.status)}
                        compact
                      />
                    </td>
                    <td className="right">{order.qty ?? "—"}</td>
                    <td className="right">{order.filled_qty}</td>
                    <td className="right">
                      {order.filled_avg_price != null ? money(order.filled_avg_price) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </HTMLTable>
          )}
        </div>
      </section>
    </div>
  );
}

export function DecisionDrawer({
  decision,
  onClose,
}: {
  decision: TradeDecision | null;
  onClose: () => void;
}) {
  const phone = usePhone();
  return (
    <Drawer
      className="m3-side-sheet"
      isOpen={Boolean(decision)}
      onClose={onClose}
      position={Position.RIGHT}
      size={phone ? "100%" : "680px"}
      title={
        decision ? `Decision · ${decision.instrument} (${decision.strategy})` : "Decision detail"
      }
      icon="shield"
    >
      <div className="drawer-pad scroll-y">
        {decision ? <DecisionDetail decision={decision} onAfterTicket={onClose} /> : null}
      </div>
    </Drawer>
  );
}

/**
 * Evaluates a candidate TradeDecision against the backend Intelligence Core.
 * Optionally checks an isolated Portfolio Mandate profile via POST /intelligence/portfolios/{name}/check-policy.
 * Explicit boundary: evaluating a decision does NOT submit any broker order.
 */
export function EvaluateDecisionDialog({
  isOpen,
  onClose,
  initialSymbol = "SPUS",
}: {
  isOpen: boolean;
  onClose: () => void;
  initialSymbol?: string;
}) {
  const client = useQueryClient();
  const catalog = useStrategyCatalogQuery(isOpen);
  const portfolios = usePortfoliosQuery(isOpen);
  const account = useAccountQuery(isOpen);
  const positions = usePositionsQuery(isOpen);

  const [instrument, setInstrument] = useState(initialSymbol);
  const [strategy, setStrategy] = useState("halal-etf-trend");
  const [mandateName, setMandateName] = useState("");
  const [weightPct, setWeightPct] = useState(10);
  const [standard, setStandard] = useState<ShariahStandard>("AAOIFI_21");
  const [maxUncertaintyPct, setMaxUncertaintyPct] = useState(85);
  const [persist, setPersist] = useState(true);
  const [result, setResult] = useState<TradeDecision | null>(null);
  const [policyCheck, setPolicyCheck] = useState<PortfolioPolicyCheck | null>(null);

  useEffect(() => {
    if (isOpen) {
      setInstrument(initialSymbol || "SPUS");
      setResult(null);
      setPolicyCheck(null);
    }
  }, [isOpen, initialSymbol]);

  const currentGross = useMemo(() => {
    const equity = account.data?.equity;
    if (!equity || equity <= 0) return 0;
    const invested = (positions.data ?? []).reduce(
      (sum, pos) => sum + Math.abs(pos.market_value),
      0,
    );
    return Number((invested / equity).toFixed(4));
  }, [account.data?.equity, positions.data]);

  const strategies = (catalog.data ?? []).map((spec) => spec.name);
  const mandates = (portfolios.data ?? []).filter((p) => p.active);

  const checkPolicy = api.useMutation("post", "/intelligence/portfolios/{name}/check-policy", {
    onSuccess: (data) => {
      setPolicyCheck(data);
    },
  });

  const evaluate = api.useMutation("post", "/intelligence/evaluate-decision", {
    onSuccess: (data) => {
      setResult(data);
      if (persist) {
        void invalidateIntelligence(client);
      }
      void notifySuccess(`Decision evaluated for ${data.instrument}: ${data.action}`);
    },
  });

  const handleRun = () => {
    const clean = normalizeSymbol(instrument);
    if (!clean) return;
    const chosenStrategy = strategy.trim() || "manual";
    const proposedWeight = Math.max(0, Math.min(1, weightPct / 100));
    setPolicyCheck(null);

    if (mandateName) {
      checkPolicy.mutate({
        params: { path: { name: mandateName } },
        body: {
          strategy: chosenStrategy,
          proposed_weight: proposedWeight,
          current_gross: currentGross,
        },
      });
    }

    evaluate.mutate({
      body: {
        instrument: clean,
        strategy: chosenStrategy,
        proposed_weight: proposedWeight,
        current_weights: {},
        cost_bps: 10,
        standard,
        max_uncertainty: Math.max(0.05, Math.min(1, maxUncertaintyPct / 100)),
        max_single_name: 0.15,
        max_sector: 0.4,
        horizon_days: 21,
        loss_limit: 0.1,
        min_data_reliability: 70,
        persist,
      },
    });
  };

  return (
    <Dialog
      className="m3-wide-dialog"
      isOpen={isOpen}
      onClose={onClose}
      title="Evaluate trade decision"
      icon="shield"
    >
      <DialogBody>
        <div className="stack">
          <Callout intent="primary" compact icon="info-sign">
            <div className="panel-head">
              <span>
                Evaluation runs fail-closed Shariah, risk, data-reliability, and uncertainty checks.
                It does not submit a broker order.
              </span>
              <StatusBadge
                kind="dataNature"
                value={persist ? "live" : "hypothetical"}
                label={persist ? "Persisted audit" : "Preview only"}
                compact
              />
            </div>
          </Callout>
          <div className="settings-fields">
            <FormGroup label="Instrument" labelFor="eval-instrument" className="m-0">
              <InputGroup
                id="eval-instrument"
                value={instrument}
                onValueChange={setInstrument}
                placeholder="e.g. SPUS"
              />
            </FormGroup>
            <FormGroup label="Strategy" labelFor="eval-strategy" className="m-0">
              <HTMLSelect
                id="eval-strategy"
                fill
                value={strategy}
                onChange={(e) => setStrategy(e.currentTarget.value)}
                options={
                  strategies.length > 0
                    ? [
                        ...strategies.map((s) => ({ value: s, label: s })),
                        { value: "manual", label: "manual" },
                      ]
                    : [
                        { value: "halal-etf-trend", label: "halal-etf-trend" },
                        { value: "manual", label: "manual" },
                      ]
                }
              />
            </FormGroup>
            <FormGroup label="Portfolio mandate (optional)" labelFor="eval-mandate" className="m-0">
              <HTMLSelect
                id="eval-mandate"
                fill
                value={mandateName}
                onChange={(e) => {
                  const next = e.currentTarget.value;
                  setMandateName(next);
                  const found = mandates.find((m) => m.name === next);
                  if (found) {
                    setStandard(found.shariah_standard as ShariahStandard);
                  }
                }}
                options={[
                  { value: "", label: "Default platform limits" },
                  ...mandates.map((m) => ({
                    value: m.name,
                    label: `${m.name} (${m.shariah_standard})`,
                  })),
                ]}
              />
            </FormGroup>
            <FormGroup label="Proposed weight (%)" labelFor="eval-weight" className="m-0">
              <NumericInput
                id="eval-weight"
                fill
                min={0}
                max={100}
                value={weightPct}
                onValueChange={(v) => Number.isFinite(v) && setWeightPct(v)}
              />
            </FormGroup>
            <FormGroup label="Shariah standard" labelFor="eval-standard" className="m-0">
              <HTMLSelect
                id="eval-standard"
                fill
                value={standard}
                onChange={(e) => setStandard(e.currentTarget.value as ShariahStandard)}
                options={SHARIAH_STANDARDS}
              />
            </FormGroup>
            <FormGroup label="Max uncertainty (%)" labelFor="eval-uncert" className="m-0">
              <NumericInput
                id="eval-uncert"
                fill
                min={5}
                max={100}
                value={maxUncertaintyPct}
                onValueChange={(v) => Number.isFinite(v) && setMaxUncertaintyPct(v)}
              />
            </FormGroup>
          </div>
          <Checkbox
            checked={persist}
            onChange={(e) => setPersist(e.currentTarget.checked)}
            label="Persist decision record to platform audit history (uncheck for non-persisted preview)"
          />
          {evaluate.isError ? (
            <Callout intent="danger" compact>
              {detail(evaluate.error)}
            </Callout>
          ) : null}
          {checkPolicy.isError ? (
            <Callout intent="warning" compact>
              Mandate policy check error: {detail(checkPolicy.error)}
            </Callout>
          ) : null}
          {policyCheck ? (
            <Callout
              intent={policyCheck.allowed ? "success" : "danger"}
              icon={policyCheck.allowed ? "tick-circle" : "ban-circle"}
              compact
            >
              <div className="panel-head">
                <strong>
                  Mandate policy ({policyCheck.portfolio}):{" "}
                  {policyCheck.allowed ? "Compliant" : "Blocked"}
                </strong>
                <span className="num caption">
                  Projected gross {percent(policyCheck.projected_gross, 1)} / cap{" "}
                  {percent(policyCheck.effective_gross_cap, 1)}
                </span>
              </div>
              {policyCheck.reasons.length > 0 ? (
                <p className="m-0 mt-1">{policyCheck.reasons.join(" · ")}</p>
              ) : null}
            </Callout>
          ) : null}
          {result ? (
            <DecisionDetail
              decision={result}
              isPreview={!persist}
              mandateName={mandateName || null}
              onAfterTicket={onClose}
            />
          ) : null}
        </div>
      </DialogBody>
      <DialogFooter
        actions={
          <>
            <Button onClick={onClose}>Close</Button>
            <Button
              intent="primary"
              icon="play"
              loading={evaluate.isPending || checkPolicy.isPending}
              disabled={!normalizeSymbol(instrument)}
              onClick={handleRun}
            >
              Evaluate decision
            </Button>
          </>
        }
      />
    </Dialog>
  );
}
