import {
  Button,
  Callout,
  Checkbox,
  Collapse,
  FormGroup,
  HTMLSelect,
  InputGroup,
  NumericInput,
  Tag,
} from "@blueprintjs/core";
import { useQueryClient } from "@tanstack/react-query";
import type { ColDef } from "ag-grid-community";
import { useMemo, useState } from "react";
import { api, detail } from "../../api/client";
import { invalidateIntelligence } from "../../api/invalidation";
import { useDecisionsQuery, useGraveyardQuery, useStrategyCatalogQuery } from "../../api/queries";
import type { components } from "../../api/schema";
import { money, percent, signedPercent } from "../../format";
import { usePhone } from "../../shell/mobile";
import { themePalette } from "../../shell/palette";
import { useDark } from "../../shell/theme";
import { notifySuccess } from "../../toaster";
import { Chart } from "../Chart";
import { ChartCard } from "../ChartCard";
import { numClass, percentCell, signedPercentCell, timeCell } from "../cells";
import { Figure } from "../Figure";
import { Grid } from "../Grid";
import { Loadable } from "../Loadable";
import { SectionCard } from "../SectionCard";
import { StatusBadge } from "../StatusBadge";

type AgentRole = components["schemas"]["RoleDispatchRequest"]["role"];
type AgentAction = components["schemas"]["RoleDispatchRequest"]["action"];
type RegimeBreakdownRow = components["schemas"]["ExperimentVerdict"]["regime_breakdown"][number];
type CompetitorRow = components["schemas"]["LaboratoryReport"]["competitors"][number];
type DnaProfileRow = components["schemas"]["StrategyDNA"];
type DnaSimilarityRow = components["schemas"]["SimilarityPair"];
type GraveyardEntry = components["schemas"]["GraveyardEntry"];
type CapitalProposal = components["schemas"]["CapitalProposal"];

const ROLES: { value: AgentRole; label: string; bounds: string }[] = [
  { value: "research", label: "Research Agent", bounds: "read_evidence, run_research" },
  { value: "market_analyst", label: "Market Analyst", bounds: "read_evidence only" },
  { value: "strategy_analyst", label: "Strategy Analyst", bounds: "read_evidence, run_research" },
  {
    value: "portfolio_analyst",
    label: "Portfolio Analyst",
    bounds: "read_evidence, recommend_allocation",
  },
  { value: "risk_supervisor", label: "Risk Supervisor", bounds: "read_evidence, veto_execution" },
  {
    value: "compliance_analyst",
    label: "Compliance Analyst",
    bounds: "read_evidence, flag_compliance",
  },
  { value: "operations", label: "Operations Agent", bounds: "read_evidence, inspect_operations" },
];

const ACTIONS: { value: AgentAction; label: string }[] = [
  { value: "read_evidence", label: "Read evidence" },
  { value: "run_research", label: "Run research" },
  { value: "recommend_allocation", label: "Recommend allocation" },
  { value: "veto_execution", label: "Veto execution" },
  { value: "flag_compliance", label: "Flag compliance" },
  { value: "inspect_operations", label: "Inspect operations" },
  { value: "place_unrestricted_order", label: "Place unrestricted order (always denied)" },
];

export function ResearchOverviewPanel({
  onSelectTab,
}: {
  onSelectTab: (
    tab: "experiments" | "strategy-lab" | "dna" | "agents" | "graveyard" | "replay",
  ) => void;
}) {
  const catalog = useStrategyCatalogQuery();
  const graveyard = useGraveyardQuery(undefined, 100);
  const decisions = useDecisionsQuery(50);

  return (
    <SectionCard
      title="Research health"
      info="Reproducible hypothesis → OOS validation → competition → replay."
      badge={<StatusBadge kind="dataNature" value="historical" compact />}
    >
      <div className="m3-stat-grid">
        <Figure label="Catalog strategies" value={catalog.data ? catalog.data.length : "—"} />
        <Figure label="Graveyard archives" value={graveyard.data ? graveyard.data.length : "—"} />
        <Figure label="Persisted decisions" value={decisions.data ? decisions.data.length : "—"} />
      </div>
      <div className="m3-badge-row">
        <Button small outlined icon="lab-test" onClick={() => onSelectTab("experiments")}>
          Experiments
        </Button>
        <Button small outlined icon="comparison" onClick={() => onSelectTab("strategy-lab")}>
          Strategy Lab
        </Button>
        <Button small outlined icon="diagram-tree" onClick={() => onSelectTab("dna")}>
          Strategy DNA
        </Button>
        <Button small outlined icon="people" onClick={() => onSelectTab("agents")}>
          Agents
        </Button>
        <Button small outlined icon="archive" onClick={() => onSelectTab("graveyard")}>
          Graveyard
        </Button>
        <Button small outlined icon="history" onClick={() => onSelectTab("replay")}>
          Replay & Vetoes
        </Button>
      </div>
    </SectionCard>
  );
}

export function ResearchFactoryPanel() {
  const dark = useDark();
  const phone = usePhone();
  const client = useQueryClient();
  const catalog = useStrategyCatalogQuery();
  const strategies = (catalog.data ?? []).map((s) => s.name);

  const [strategy, setStrategy] = useState("halal-etf-trend");
  const priorFailures = useGraveyardQuery(strategy, 5);
  const [hypothesis, setHypothesis] = useState("");
  const [benchmark, setBenchmark] = useState("SPUS");
  const [trainFraction, setTrainFraction] = useState(0.6);
  const [trials, setTrials] = useState(5);
  const [archiveOnReject, setArchiveOnReject] = useState(false);

  const run = api.useMutation("post", "/intelligence/research-factory", {
    onSuccess: (res) => {
      if (res.archived_graveyard_id) void invalidateIntelligence(client);
      void notifySuccess(`Factory verdict for ${res.strategy_name}: ${res.verdict}`);
    },
  });

  const data = run.data;

  const regimeCols = useMemo<ColDef<RegimeBreakdownRow>[]>(
    () => [
      { field: "regime", headerName: "Regime", minWidth: 120 },
      { field: "days", headerName: "Days", cellClass: numClass, type: "rightAligned" },
      {
        field: "sharpe",
        headerName: "Sharpe",
        valueFormatter: (p) => Number(p.value).toFixed(2),
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "mean_daily",
        headerName: "Mean daily",
        valueFormatter: (p) => signedPercent(p.value, 3),
        cellClass: numClass,
        type: "rightAligned",
      },
    ],
    [],
  );

  return (
    <div className="stack">
      <SectionCard
        title="Strategy Research Factory"
        info="Chronological out-of-sample validation with optional archiving of rejected runs to the Graveyard."
        onDemand={!archiveOnReject}
        badge={
          <>
            <StatusBadge kind="dataNature" value="historical" compact />
            {archiveOnReject ? (
              <Tag minimal round>
                Archives rejections
              </Tag>
            ) : null}
          </>
        }
      >
        <div className="settings-fields">
          <FormGroup label="Strategy" labelFor="rf-strat" className="m-0">
            <HTMLSelect
              id="rf-strat"
              fill
              value={strategy}
              onChange={(e) => setStrategy(e.currentTarget.value)}
              options={
                strategies.length > 0
                  ? strategies.map((s) => ({ value: s, label: s }))
                  : [{ value: "halal-etf-trend", label: "halal-etf-trend" }]
              }
            />
          </FormGroup>
          <FormGroup label="Benchmark" labelFor="rf-bench" className="m-0">
            <InputGroup id="rf-bench" value={benchmark} onValueChange={setBenchmark} />
          </FormGroup>
          <FormGroup label="Train fraction" labelFor="rf-train" className="m-0">
            <NumericInput
              id="rf-train"
              fill
              min={0.2}
              max={0.85}
              stepSize={0.05}
              value={trainFraction}
              onValueChange={(v) => Number.isFinite(v) && setTrainFraction(v)}
            />
          </FormGroup>
          <FormGroup label="Trials (DSR)" labelFor="rf-trials" className="m-0">
            <NumericInput
              id="rf-trials"
              fill
              min={1}
              max={1000}
              value={trials}
              onValueChange={(v) => Number.isFinite(v) && setTrials(v)}
            />
          </FormGroup>
        </div>
        {(priorFailures.data ?? []).length > 0 ? (
          <Callout intent="warning" compact icon="archive">
            {(priorFailures.data ?? []).length} prior archived failure
            {(priorFailures.data ?? []).length === 1 ? "" : "s"} found in the Strategy Graveyard for{" "}
            <strong>{strategy}</strong>: {(priorFailures.data ?? [])[0]?.failure_reasons.join("; ")}
          </Callout>
        ) : null}
        <FormGroup label="Hypothesis" labelFor="rf-hyp" className="m-0">
          <InputGroup
            id="rf-hyp"
            value={hypothesis}
            onValueChange={setHypothesis}
            placeholder="e.g. 200-day trend filter reduces drawdown on Shariah equity ETFs"
          />
        </FormGroup>
        <div className="row">
          <Checkbox
            className="m-0"
            disabled={phone}
            checked={!phone && archiveOnReject}
            onChange={(e) => setArchiveOnReject(e.currentTarget.checked)}
            label="Archive to Graveyard if rejected"
          />
          <Button
            intent="primary"
            icon="play"
            loading={run.isPending}
            onClick={() =>
              run.mutate({
                body: {
                  strategy_name: strategy,
                  benchmark: benchmark.trim() || "SPUS",
                  train_fraction: trainFraction,
                  trials,
                  archive_on_reject: !phone && archiveOnReject,
                  hypothesis: hypothesis.trim() || null,
                },
              })
            }
          >
            Run experiment
          </Button>
        </div>
        {run.isError ? (
          <Callout intent="danger" compact>
            {detail(run.error)}
          </Callout>
        ) : null}
      </SectionCard>

      {data ? (
        <SectionCard
          title={`Experiment scorecard · ${data.strategy_name}`}
          badge={
            <>
              <StatusBadge
                kind="risk"
                value={
                  data.verdict === "approved"
                    ? "normal"
                    : data.verdict === "inconclusive"
                      ? "elevated"
                      : "critical"
                }
                label={data.verdict.toUpperCase()}
                compact
              />
              {data.prior_graveyard_hits > 0 ? (
                <StatusBadge
                  kind="risk"
                  value="elevated"
                  label={`${data.prior_graveyard_hits} prior graveyard match${data.prior_graveyard_hits === 1 ? "" : "es"}`}
                  compact
                />
              ) : null}
            </>
          }
        >
          <div className="m3-stat-grid">
            <Figure label="Cumulative trials" value={data.trial_count} />
            <Figure label="OOS days" value={data.oos_days} />
            <Figure label="Net Sharpe" value={data.net_sharpe.toFixed(2)} />
            <Figure label="Net CAGR" value={signedPercent(data.net_cagr, 1)} />
            <Figure label="Max drawdown" value={percent(data.max_drawdown, 1)} />
            <Figure label="Deflated Sharpe" value={percent(data.deflated_sharpe, 0)} />
            <Figure
              label="PBO"
              value={data.pbo == null ? "Insufficient evidence" : percent(data.pbo, 0)}
            />
            <Figure label="Alpha (ann.)" value={signedPercent(data.benchmark_alpha_annual, 2)} />
            <Figure
              label="Beta / IR"
              value={`${data.benchmark_beta.toFixed(2)} / ${data.information_ratio.toFixed(2)}`}
            />
          </div>
          {data.reasons.length > 0 ? (
            <Callout compact intent={data.approved ? "success" : "warning"}>
              {data.reasons.join(" · ")}
            </Callout>
          ) : null}
          {data.archived_graveyard_id ? (
            <p className="muted m-0 num">
              Archived to Strategy Graveyard: {data.archived_graveyard_id}
            </p>
          ) : null}
          {data.regime_breakdown.length > 0 ? (
            <Grid
              rows={data.regime_breakdown}
              columns={regimeCols}
              rowId={(row) => row.regime}
              dark={dark}
              ariaLabel="Experiment regime breakdown"
            />
          ) : null}
        </SectionCard>
      ) : null}
    </div>
  );
}

interface MarketplaceRow {
  strategy: string;
  allocated_usd: number;
  weight: number;
  score: number;
}

interface ProposalDraft extends CapitalProposal {
  _key: string;
}

const DEFAULT_PROPOSALS: ProposalDraft[] = [
  {
    _key: "prop-1",
    strategy: "halal-etf-trend",
    expected_annual_return: 0.12,
    expected_annual_vol: 0.14,
    uncertainty: 0.2,
    cost_bps: 10,
    annual_turnover: 2,
    liquidity_cap_usd: 500_000,
    requested_capital_usd: 60_000,
    correlation_with_book: 0.15,
  },
  {
    _key: "prop-2",
    strategy: "halal-etf-rotation",
    expected_annual_return: 0.15,
    expected_annual_vol: 0.18,
    uncertainty: 0.3,
    cost_bps: 12,
    annual_turnover: 4,
    liquidity_cap_usd: 400_000,
    requested_capital_usd: 60_000,
    correlation_with_book: 0.25,
  },
];

let nextProposalSeq = 3;

export function LaboratoryPanel() {
  const dark = useDark();
  const catalog = useStrategyCatalogQuery();
  const strategies = (catalog.data ?? []).map((s) => s.name);

  const [feeBps, setFeeBps] = useState(10);
  const [selectMethod, setSelectMethod] = useState<"bma" | "thompson">("bma");
  const [marketCapital, setMarketCapital] = useState(100_000);

  // Custom Capital Marketplace sensitivity calculator (POST /intelligence/marketplace)
  const [customOpen, setCustomOpen] = useState(false);
  const [customCapital, setCustomCapital] = useState(100_000);
  const [maxStrategyShare, setMaxStrategyShare] = useState(0.4);
  const [maxUncertainty, setMaxUncertainty] = useState(0.8);
  const [minNetSharpe, setMinNetSharpe] = useState(0.2);
  const [proposals, setProposals] = useState<ProposalDraft[]>(DEFAULT_PROPOSALS);

  const lab = api.useMutation("post", "/intelligence/laboratory");
  const selector = api.useMutation("post", "/intelligence/select-strategies");
  const customMarket = api.useMutation("post", "/intelligence/marketplace");
  const marketplace = api.useQuery(
    "get",
    "/intelligence/marketplace/snapshot",
    {
      params: {
        query: {
          total_capital_usd: marketCapital,
          min_net_sharpe: 0.0,
        },
      },
    },
    { staleTime: 60_000, retry: false },
  );

  const competitorCols = useMemo<ColDef<CompetitorRow>[]>(
    () => [
      {
        field: "rank",
        headerName: "Rank",
        valueFormatter: (p) => `#${p.value}`,
        cellClass: numClass,
        width: 80,
      },
      { field: "strategy_name", headerName: "Strategy", minWidth: 160 },
      {
        field: "net_sharpe",
        headerName: "Net Sharpe",
        valueFormatter: (p) => Number(p.value).toFixed(2),
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "net_cagr",
        headerName: "CAGR",
        valueFormatter: signedPercentCell,
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "max_drawdown",
        headerName: "Max DD",
        valueFormatter: percentCell,
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "deflated_sharpe",
        headerName: "DSR",
        valueFormatter: (p) => percent(p.value, 0),
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "final_equity",
        headerName: "Final equity",
        valueFormatter: (p) => money(p.value),
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "total_orders",
        headerName: "Orders",
        cellClass: numClass,
        type: "rightAligned",
      },
    ],
    [],
  );

  const snapshotRows = useMemo<MarketplaceRow[]>(() => {
    const d = marketplace.data;
    if (!d) return [];
    return Object.entries(d.allocated_usd).map(([strategy, allocated_usd]) => ({
      strategy,
      allocated_usd,
      weight: d.weights[strategy] ?? 0,
      score: d.scores[strategy] ?? 0,
    }));
  }, [marketplace.data]);

  const customRows = useMemo<MarketplaceRow[]>(() => {
    const d = customMarket.data;
    if (!d) return [];
    return Object.entries(d.allocated_usd).map(([strategy, allocated_usd]) => ({
      strategy,
      allocated_usd,
      weight: d.weights[strategy] ?? 0,
      score: d.scores[strategy] ?? 0,
    }));
  }, [customMarket.data]);

  const marketplaceCols = useMemo<ColDef<MarketplaceRow>[]>(
    () => [
      { field: "strategy", headerName: "Strategy", minWidth: 140 },
      {
        field: "allocated_usd",
        headerName: "Award",
        valueFormatter: (p) => money(p.value),
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "weight",
        headerName: "Weight",
        valueFormatter: percentCell,
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "score",
        headerName: "Utility",
        valueFormatter: (p) => Number(p.value).toFixed(3),
        cellClass: numClass,
        type: "rightAligned",
      },
    ],
    [],
  );

  const selectorRows = useMemo(
    () =>
      selector.data
        ? Object.entries(selector.data.weights).map(([strategy, weight]) => ({ strategy, weight }))
        : [],
    [selector.data],
  );

  const selectorCols = useMemo<ColDef<{ strategy: string; weight: number }>[]>(
    () => [
      { field: "strategy", headerName: "Strategy", minWidth: 150 },
      {
        field: "weight",
        headerName: "Weight",
        valueFormatter: percentCell,
        cellClass: numClass,
        type: "rightAligned",
      },
    ],
    [],
  );

  const updateProposal = <K extends keyof CapitalProposal>(
    keyId: string,
    key: K,
    value: CapitalProposal[K],
  ) => {
    setProposals((prev) =>
      prev.map((row) => (row._key === keyId ? { ...row, [key]: value } : row)),
    );
  };

  return (
    <div className="stack">
      <SectionCard
        title="Digital Market Laboratory"
        info="Compares candidate strategies under identical fee assumptions and date windows."
        onDemand
        badge={<StatusBadge kind="dataNature" value="simulated" compact />}
        actions={
          <div className="inline-actions">
            <NumericInput
              style={{ width: 96 }}
              min={0}
              max={500}
              value={feeBps}
              onValueChange={(v) => Number.isFinite(v) && setFeeBps(v)}
              aria-label="Fee bps"
            />
            <Button
              intent="primary"
              small
              icon="play"
              disabled={strategies.length === 0}
              loading={lab.isPending}
              onClick={() =>
                lab.mutate({
                  body: {
                    strategies,
                    fee_bps: feeBps,
                    initial_equity: 100_000,
                    clone_threshold: 0.85,
                  },
                })
              }
            >
              Run competition
            </Button>
          </div>
        }
      >
        {lab.isError ? (
          <Callout intent="danger" compact>
            {detail(lab.error)}
          </Callout>
        ) : null}
        {lab.data ? (
          <div className="stack-xs">
            <span className="muted num caption">
              Window {lab.data.common_start} to {lab.data.common_end} ({lab.data.sessions} sessions
              · {lab.data.fee_bps} bps) · Winner: {lab.data.winner ?? "none"}
            </span>
            <div className="strip">
              <Figure label="Cumulative trials" value={lab.data.trial_count} />
              <Figure
                label="PBO"
                value={lab.data.pbo == null ? "Insufficient evidence" : percent(lab.data.pbo, 0)}
              />
            </div>
            <Grid
              rows={lab.data.competitors}
              columns={competitorCols}
              rowId={(row) => row.strategy_name}
              dark={dark}
              ariaLabel="Digital Market Laboratory competitors"
            />
            {lab.data.clone_pairs.length > 0 ? (
              <Callout intent="warning" compact>
                Behavioral clones detected:{" "}
                {lab.data.clone_pairs
                  .map(
                    (p) =>
                      `${p.strategy_a} ≈ ${p.strategy_b} (${percent(p.composite_similarity, 0)})`,
                  )
                  .join(", ")}
              </Callout>
            ) : null}
          </div>
        ) : (
          <p className="muted m-0">
            Pit every catalog strategy head-to-head on identical history and transaction costs.
          </p>
        )}
      </SectionCard>

      <div className="grid-2">
        <SectionCard
          title="Capital marketplace"
          info="Allocation snapshot from stored strategy profiles."
          badge={<StatusBadge kind="dataNature" value="simulated" compact />}
          actions={
            <NumericInput
              style={{ width: 130 }}
              min={1000}
              stepSize={10000}
              value={marketCapital}
              onValueChange={(v) => Number.isFinite(v) && setMarketCapital(v)}
              aria-label="Total capital USD"
            />
          }
        >
          <Loadable
            query={marketplace}
            rows={4}
            isEmpty={!marketplace.data}
            empty="Marketplace snapshot unavailable."
          >
            {marketplace.data ? (
              <div className="stack-xs">
                <div className="strip">
                  <Figure label="Total capital" value={money(marketplace.data.total_capital_usd)} />
                  <Figure label="Cash reserve" value={money(marketplace.data.cash_reserve_usd)} />
                  <Figure
                    label="Allocation method"
                    value={marketplace.data.allocation_method.replaceAll("_", " ")}
                  />
                </div>
                <Grid
                  rows={snapshotRows}
                  columns={marketplaceCols}
                  rowId={(row) => row.strategy}
                  dark={dark}
                  ariaLabel="Capital marketplace snapshot"
                />
              </div>
            ) : null}
          </Loadable>
        </SectionCard>

        <SectionCard
          title="Regime selector"
          onDemand
          badge={<StatusBadge kind="dataNature" value="forecast" compact />}
          actions={
            <div className="inline-actions">
              <HTMLSelect
                value={selectMethod}
                onChange={(e) => setSelectMethod(e.currentTarget.value as "bma" | "thompson")}
                options={[
                  { value: "bma", label: "BMA" },
                  { value: "thompson", label: "Thompson" },
                ]}
                aria-label="Selection method"
              />
              <Button
                small
                icon="play"
                disabled={strategies.length === 0}
                loading={selector.isPending}
                onClick={() =>
                  selector.mutate({
                    body: {
                      strategies,
                      method: selectMethod,
                      benchmark: "SPUS",
                      floor: 0,
                      seed: 42,
                    },
                  })
                }
              >
                Select
              </Button>
            </div>
          }
        >
          {selector.isError ? (
            <Callout intent="danger" compact>
              {detail(selector.error)}
            </Callout>
          ) : null}
          {selector.data ? (
            <div className="stack-xs">
              <span className="muted num caption">
                Regime: <strong>{selector.data.current_regime}</strong> ·{" "}
                {selector.data.regime_observations} observations
              </span>
              <Grid
                rows={selectorRows}
                columns={selectorCols}
                rowId={(row) => row.strategy}
                dark={dark}
                ariaLabel="Regime-conditioned strategy weights"
              />
            </div>
          ) : (
            <p className="muted m-0">
              Compute BMA or Thompson Sampling weights conditioned on the current market regime.
            </p>
          )}
        </SectionCard>
      </div>

      <SectionCard
        title="Marketplace sensitivity"
        info="Test custom strategy bids, uncertainty discounts, and concentration caps."
        onDemand
        badge={<StatusBadge kind="dataNature" value="simulated" compact />}
        actions={
          <Button
            small
            outlined
            rightIcon={customOpen ? "chevron-up" : "chevron-down"}
            onClick={() => setCustomOpen((v) => !v)}
          >
            {customOpen ? "Hide calculator" : "Open calculator"}
          </Button>
        }
      >
        <Collapse isOpen={customOpen}>
          <div className="stack-sm">
            <div className="settings-fields">
              <FormGroup label="Total capital ($)" labelFor="mkt-cap" className="m-0">
                <NumericInput
                  id="mkt-cap"
                  fill
                  min={1000}
                  stepSize={10000}
                  value={customCapital}
                  onValueChange={(v) => Number.isFinite(v) && setCustomCapital(v)}
                />
              </FormGroup>
              <FormGroup label="Max strategy share" labelFor="mkt-share" className="m-0">
                <NumericInput
                  id="mkt-share"
                  fill
                  min={0.05}
                  max={1}
                  stepSize={0.05}
                  value={maxStrategyShare}
                  onValueChange={(v) => Number.isFinite(v) && setMaxStrategyShare(v)}
                />
              </FormGroup>
              <FormGroup label="Max uncertainty" labelFor="mkt-unc" className="m-0">
                <NumericInput
                  id="mkt-unc"
                  fill
                  min={0.05}
                  max={1}
                  stepSize={0.05}
                  value={maxUncertainty}
                  onValueChange={(v) => Number.isFinite(v) && setMaxUncertainty(v)}
                />
              </FormGroup>
              <FormGroup label="Min net Sharpe" labelFor="mkt-sharpe" className="m-0">
                <NumericInput
                  id="mkt-sharpe"
                  fill
                  min={-2}
                  max={5}
                  stepSize={0.1}
                  value={minNetSharpe}
                  onValueChange={(v) => Number.isFinite(v) && setMinNetSharpe(v)}
                />
              </FormGroup>
            </div>

            <div className="stack-xs">
              {proposals.map((prop, idx) => (
                <div key={prop._key} className="m3-sub-card stack-xs">
                  <div className="panel-head">
                    <strong>Proposal #{idx + 1}</strong>
                    {proposals.length > 1 ? (
                      <Button
                        small
                        minimal
                        intent="danger"
                        icon="trash"
                        onClick={() =>
                          setProposals((prev) => prev.filter((row) => row._key !== prop._key))
                        }
                      >
                        Remove
                      </Button>
                    ) : null}
                  </div>
                  <div className="settings-fields">
                    <FormGroup label="Strategy" className="m-0">
                      <InputGroup
                        value={prop.strategy}
                        onValueChange={(v) => updateProposal(prop._key, "strategy", v)}
                      />
                    </FormGroup>
                    <FormGroup label="Exp. return (ann.)" className="m-0">
                      <NumericInput
                        fill
                        stepSize={0.01}
                        value={prop.expected_annual_return}
                        onValueChange={(v) =>
                          Number.isFinite(v) &&
                          updateProposal(prop._key, "expected_annual_return", v)
                        }
                      />
                    </FormGroup>
                    <FormGroup label="Exp. vol (ann.)" className="m-0">
                      <NumericInput
                        fill
                        min={0.01}
                        stepSize={0.01}
                        value={prop.expected_annual_vol}
                        onValueChange={(v) =>
                          Number.isFinite(v) && updateProposal(prop._key, "expected_annual_vol", v)
                        }
                      />
                    </FormGroup>
                    <FormGroup label="Uncertainty" className="m-0">
                      <NumericInput
                        fill
                        min={0}
                        max={1}
                        stepSize={0.05}
                        value={prop.uncertainty}
                        onValueChange={(v) =>
                          Number.isFinite(v) && updateProposal(prop._key, "uncertainty", v)
                        }
                      />
                    </FormGroup>
                    <FormGroup label="Requested ($)" className="m-0">
                      <NumericInput
                        fill
                        min={0}
                        stepSize={5000}
                        value={prop.requested_capital_usd}
                        onValueChange={(v) =>
                          Number.isFinite(v) &&
                          updateProposal(prop._key, "requested_capital_usd", v)
                        }
                      />
                    </FormGroup>
                    <FormGroup label="Corr. w/ book" className="m-0">
                      <NumericInput
                        fill
                        min={-1}
                        max={1}
                        stepSize={0.05}
                        value={prop.correlation_with_book}
                        onValueChange={(v) =>
                          Number.isFinite(v) &&
                          updateProposal(prop._key, "correlation_with_book", v)
                        }
                      />
                    </FormGroup>
                  </div>
                </div>
              ))}
            </div>

            <div className="inline-actions">
              <Button
                small
                outlined
                icon="plus"
                onClick={() => {
                  const seq = nextProposalSeq;
                  nextProposalSeq += 1;
                  setProposals((prev) => [
                    ...prev,
                    {
                      _key: `prop-${seq}`,
                      strategy: `sleeve-${seq}`,
                      expected_annual_return: 0.1,
                      expected_annual_vol: 0.15,
                      uncertainty: 0.25,
                      cost_bps: 10,
                      annual_turnover: 2,
                      liquidity_cap_usd: 300_000,
                      requested_capital_usd: 40_000,
                      correlation_with_book: 0.1,
                    },
                  ]);
                }}
              >
                Add proposal
              </Button>
              <Button
                small
                intent="primary"
                icon="play"
                loading={customMarket.isPending}
                disabled={proposals.length === 0}
                onClick={() =>
                  customMarket.mutate({
                    body: {
                      proposals: proposals.map(({ _key: _, ...rest }) => rest),
                      total_capital_usd: customCapital,
                      max_strategy_share: maxStrategyShare,
                      max_uncertainty: maxUncertainty,
                      min_net_sharpe: minNetSharpe,
                    },
                  })
                }
              >
                Run allocation
              </Button>
            </div>

            {customMarket.isError ? (
              <Callout intent="danger" compact>
                {detail(customMarket.error)}
              </Callout>
            ) : null}

            {customMarket.data ? (
              <div className="stack-xs">
                <div className="strip">
                  <Figure
                    label="Total capital"
                    value={money(customMarket.data.total_capital_usd)}
                  />
                  <Figure label="Cash reserve" value={money(customMarket.data.cash_reserve_usd)} />
                  <Figure
                    label="Allocation method"
                    value={customMarket.data.allocation_method.replaceAll("_", " ")}
                  />
                </div>
                <Grid
                  rows={customRows}
                  columns={marketplaceCols}
                  rowId={(row) => row.strategy}
                  dark={dark}
                  ariaLabel="Custom marketplace allocation results"
                />
                {Object.keys(customMarket.data.rejected).length > 0 ? (
                  <Callout intent="warning" compact>
                    Rejected bids:{" "}
                    {Object.entries(customMarket.data.rejected)
                      .map(([k, v]) => `${k} (${v})`)
                      .join(" · ")}
                  </Callout>
                ) : null}
              </div>
            ) : null}
          </div>
        </Collapse>
        {!customOpen ? (
          <p className="muted caption m-0">
            Expand to simulate custom capital proposals with uncertainty penalties and share caps.
          </p>
        ) : null}
      </SectionCard>
    </div>
  );
}

export function DnaCapacityPanel() {
  const dark = useDark();
  const colors = themePalette(dark);
  const catalog = useStrategyCatalogQuery();
  const strategies = (catalog.data ?? []).map((s) => s.name);

  const [capStrategy, setCapStrategy] = useState("halal-etf-trend");
  const [advNotional, setAdvNotional] = useState(10_000_000);

  // Custom Capacity sensitivity calculator (POST /intelligence/capacity)
  const [calcGrossSharpe, setCalcGrossSharpe] = useState(1.2);
  const [calcAnnualVol, setCalcAnnualVol] = useState(0.14);
  const [calcAnnualTurnover, setCalcAnnualTurnover] = useState(2.5);
  const [calcAdvNotional, setCalcAdvNotional] = useState(10_000_000);
  const [calcSpreadBps, setCalcSpreadBps] = useState(5);
  const [calcCommissionBps, setCalcCommissionBps] = useState(0);
  const [calcImpactCoeff, setCalcImpactCoeff] = useState(0.1);
  const [calcMaxPart, setCalcMaxPart] = useState(0.05);

  const dna = api.useMutation("post", "/intelligence/dna");
  const customCap = api.useMutation("post", "/intelligence/capacity");
  const cap = api.useQuery(
    "get",
    "/intelligence/capacity/{strategy_name}",
    {
      params: {
        path: { strategy_name: capStrategy },
        query: { adv_notional: advNotional },
      },
    },
    { enabled: Boolean(capStrategy), staleTime: 60_000, retry: false },
  );

  const profileCols = useMemo<ColDef<DnaProfileRow>[]>(
    () => [
      { field: "name", headerName: "Strategy", minWidth: 150 },
      {
        field: "sharpe",
        headerName: "Sharpe",
        valueFormatter: (p) => Number(p.value).toFixed(2),
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "annual_return",
        headerName: "Ann. ret",
        valueFormatter: signedPercentCell,
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "annual_vol",
        headerName: "Ann. vol",
        valueFormatter: percentCell,
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "max_drawdown",
        headerName: "Max DD",
        valueFormatter: percentCell,
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "annual_turnover",
        headerName: "Turnover",
        valueFormatter: (p) => `${Number(p.value).toFixed(1)}x`,
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "benchmark_beta",
        headerName: "Beta",
        valueFormatter: (p) => Number(p.value).toFixed(2),
        cellClass: numClass,
        type: "rightAligned",
      },
    ],
    [],
  );

  const similarityCols = useMemo<ColDef<DnaSimilarityRow>[]>(
    () => [
      {
        headerName: "Pair",
        valueGetter: (p) => (p.data ? `${p.data.strategy_a} vs ${p.data.strategy_b}` : ""),
        minWidth: 180,
      },
      {
        field: "return_corr",
        headerName: "Return corr",
        valueFormatter: (p) => Number(p.value).toFixed(2),
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "drawdown_overlap",
        headerName: "DD overlap",
        valueFormatter: (p) => percent(p.value, 0),
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "composite_similarity",
        headerName: "Similarity",
        valueFormatter: (p) => percent(p.value, 0),
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "is_clone",
        headerName: "Clone?",
        cellRenderer: (p: { value?: boolean }) => (
          <StatusBadge
            kind="risk"
            value={p.value ? "elevated" : "normal"}
            label={p.value ? "Clone" : "Distinct"}
            compact
          />
        ),
      },
    ],
    [],
  );

  return (
    <div className="stack">
      <SectionCard
        title="Strategy DNA"
        info="Clone detection and correlation fingerprinting across strategies."
        onDemand
        badge={<StatusBadge kind="dataNature" value="historical" compact />}
        actions={
          <Button
            small
            intent="primary"
            icon="play"
            disabled={strategies.length === 0}
            loading={dna.isPending}
            onClick={() => dna.mutate({ body: { strategies, clone_threshold: 0.85 } })}
          >
            Profile DNA
          </Button>
        }
      >
        {dna.isError ? (
          <Callout intent="danger" compact>
            {detail(dna.error)}
          </Callout>
        ) : null}
        {dna.data ? (
          <div className="stack-xs">
            <Grid
              rows={dna.data.profiles}
              columns={profileCols}
              rowId={(row) => row.name}
              dark={dark}
              ariaLabel="Strategy DNA profiles"
            />
            {dna.data.similarities.length > 0 ? (
              <Grid
                rows={dna.data.similarities}
                columns={similarityCols}
                rowId={(row) => `${row.strategy_a}-${row.strategy_b}`}
                dark={dark}
                ariaLabel="Strategy DNA similarity pairs"
              />
            ) : null}
          </div>
        ) : (
          <p className="muted m-0">
            Run Profile DNA to compare return signatures, turnover, beta, and overlap.
          </p>
        )}
      </SectionCard>

      <ChartCard
        title="Strategy capacity envelope"
        subtitle={capStrategy}
        info="Estimated net Sharpe decay versus AUM."
        dataNature="simulated"
        controls={
          <div className="inline-actions">
            <HTMLSelect
              value={capStrategy}
              onChange={(e) => setCapStrategy(e.currentTarget.value)}
              options={
                strategies.length > 0
                  ? strategies.map((s) => ({ value: s, label: s }))
                  : [{ value: "halal-etf-trend", label: "halal-etf-trend" }]
              }
              aria-label="Capacity strategy"
            />
            <NumericInput
              style={{ width: 140 }}
              min={10000}
              stepSize={1000000}
              value={advNotional}
              onValueChange={(v) => Number.isFinite(v) && setAdvNotional(v)}
              aria-label="ADV notional USD"
            />
          </div>
        }
      >
        <Loadable query={cap} rows={4}>
          {cap.data ? (
            <div className="stack-xs">
              <div className="m3-stat-grid">
                <Figure label="Gross Sharpe" value={cap.data.gross_sharpe.toFixed(2)} />
                <Figure label="Annual vol" value={percent(cap.data.annual_vol, 1)} />
                <Figure label="Turnover" value={`${cap.data.annual_turnover.toFixed(1)}x`} />
                <Figure label="Max practical AUM" value={money(cap.data.max_practical_aum_usd)} />
                <Figure
                  label="Breakeven AUM"
                  value={
                    cap.data.breakeven_aum_usd == null ? "—" : money(cap.data.breakeven_aum_usd)
                  }
                />
              </div>
              <Chart
                label="Net Sharpe decay versus AUM"
                height={240}
                option={{
                  tooltip: { trigger: "axis" },
                  xAxis: {
                    type: "category",
                    name: "AUM",
                    data: cap.data.curve.map((pt) => `$${(pt.aum_usd / 1e6).toFixed(2)}M`),
                  },
                  yAxis: { type: "value", name: "Net Sharpe" },
                  series: [
                    {
                      type: "line",
                      name: "Net Sharpe",
                      data: cap.data.curve.map((pt) => Number(pt.net_sharpe.toFixed(3))),
                      color: colors.accent,
                      smooth: true,
                    },
                  ],
                }}
              />
            </div>
          ) : null}
        </Loadable>
      </ChartCard>

      <ChartCard
        title="Capacity sensitivity"
        info="Net Sharpe decay versus turnover, spread, and market impact."
        onDemand
        dataNature="simulated"
        controls={
          <Button
            small
            intent="primary"
            icon="play"
            loading={customCap.isPending}
            onClick={() =>
              customCap.mutate({
                body: {
                  gross_sharpe: calcGrossSharpe,
                  annual_vol: calcAnnualVol,
                  annual_turnover: calcAnnualTurnover,
                  adv_notional: calcAdvNotional,
                  spread_bps: calcSpreadBps,
                  commission_bps: calcCommissionBps,
                  impact_coeff: calcImpactCoeff,
                  max_participation: calcMaxPart,
                },
              })
            }
          >
            Estimate capacity
          </Button>
        }
      >
        <div className="settings-fields">
          <FormGroup label="Gross Sharpe" labelFor="cap-gs" className="m-0">
            <NumericInput
              id="cap-gs"
              fill
              stepSize={0.1}
              value={calcGrossSharpe}
              onValueChange={(v) => Number.isFinite(v) && setCalcGrossSharpe(v)}
            />
          </FormGroup>
          <FormGroup label="Annual vol" labelFor="cap-vol" className="m-0">
            <NumericInput
              id="cap-vol"
              fill
              min={0.01}
              max={2}
              stepSize={0.01}
              value={calcAnnualVol}
              onValueChange={(v) => Number.isFinite(v) && setCalcAnnualVol(v)}
            />
          </FormGroup>
          <FormGroup label="Annual turnover (x)" labelFor="cap-turn" className="m-0">
            <NumericInput
              id="cap-turn"
              fill
              min={0.1}
              stepSize={0.5}
              value={calcAnnualTurnover}
              onValueChange={(v) => Number.isFinite(v) && setCalcAnnualTurnover(v)}
            />
          </FormGroup>
          <FormGroup label="ADV notional ($)" labelFor="cap-adv" className="m-0">
            <NumericInput
              id="cap-adv"
              fill
              min={10000}
              stepSize={1000000}
              value={calcAdvNotional}
              onValueChange={(v) => Number.isFinite(v) && setCalcAdvNotional(v)}
            />
          </FormGroup>
          <FormGroup label="Spread (bps)" labelFor="cap-spread" className="m-0">
            <NumericInput
              id="cap-spread"
              fill
              min={0}
              stepSize={1}
              value={calcSpreadBps}
              onValueChange={(v) => Number.isFinite(v) && setCalcSpreadBps(v)}
            />
          </FormGroup>
          <FormGroup label="Commission (bps)" labelFor="cap-comm" className="m-0">
            <NumericInput
              id="cap-comm"
              fill
              min={0}
              stepSize={1}
              value={calcCommissionBps}
              onValueChange={(v) => Number.isFinite(v) && setCalcCommissionBps(v)}
            />
          </FormGroup>
          <FormGroup label="Impact coeff" labelFor="cap-imp" className="m-0">
            <NumericInput
              id="cap-imp"
              fill
              min={0}
              stepSize={0.05}
              value={calcImpactCoeff}
              onValueChange={(v) => Number.isFinite(v) && setCalcImpactCoeff(v)}
            />
          </FormGroup>
          <FormGroup label="Max participation" labelFor="cap-part" className="m-0">
            <NumericInput
              id="cap-part"
              fill
              min={0.005}
              max={0.5}
              stepSize={0.01}
              value={calcMaxPart}
              onValueChange={(v) => Number.isFinite(v) && setCalcMaxPart(v)}
            />
          </FormGroup>
        </div>
        {customCap.isError ? (
          <Callout intent="danger" compact>
            {detail(customCap.error)}
          </Callout>
        ) : null}
        {customCap.data ? (
          <div className="stack-xs">
            <div className="m3-stat-grid">
              <Figure
                label="Max practical AUM"
                value={money(customCap.data.max_practical_aum_usd)}
              />
              <Figure
                label="Breakeven AUM"
                value={
                  customCap.data.breakeven_aum_usd == null
                    ? "—"
                    : money(customCap.data.breakeven_aum_usd)
                }
              />
              <Figure label="Gross Sharpe" value={customCap.data.gross_sharpe.toFixed(2)} />
              <Figure label="Turnover" value={`${customCap.data.annual_turnover.toFixed(1)}x`} />
            </div>
            <Chart
              label="Custom capacity net Sharpe decay curve"
              height={220}
              option={{
                tooltip: { trigger: "axis" },
                xAxis: {
                  type: "category",
                  name: "AUM",
                  data: customCap.data.curve.map((pt) => `$${(pt.aum_usd / 1e6).toFixed(2)}M`),
                },
                yAxis: { type: "value", name: "Net Sharpe" },
                series: [
                  {
                    type: "line",
                    name: "Net Sharpe",
                    data: customCap.data.curve.map((pt) => Number(pt.net_sharpe.toFixed(3))),
                    color: colors.accent,
                    smooth: true,
                  },
                ],
              }}
            />
          </div>
        ) : null}
      </ChartCard>
    </div>
  );
}

export function GraveyardPanel() {
  const dark = useDark();
  const phone = usePhone();
  const client = useQueryClient();
  const [filter, setFilter] = useState("");
  const [stratName, setStratName] = useState("");
  const [hyp, setHyp] = useState("");
  const [reason, setReason] = useState("");

  const graveyard = useGraveyardQuery(filter.trim() || undefined, 100);
  const bury = api.useMutation("post", "/intelligence/graveyard", {
    onSuccess: () => {
      setStratName("");
      setHyp("");
      setReason("");
      void invalidateIntelligence(client);
      void notifySuccess("Hypothesis archived to Strategy Graveyard");
    },
  });

  const rows = graveyard.data ?? [];

  const graveyardCols = useMemo<ColDef<GraveyardEntry>[]>(
    () => [
      {
        field: "recorded_at",
        headerName: "Recorded",
        valueFormatter: timeCell,
        cellClass: numClass,
        minWidth: 150,
      },
      {
        field: "strategy_name",
        headerName: "Strategy",
        minWidth: 150,
        cellRenderer: (p: { data?: GraveyardEntry }) =>
          p.data ? (
            <span>
              <strong>{p.data.strategy_name}</strong>{" "}
              <span className="muted num" style={{ fontSize: 10.5 }}>
                ({p.data.spec_hash.slice(0, 8)})
              </span>
            </span>
          ) : null,
      },
      { field: "hypothesis", headerName: "Hypothesis", flex: 1.5 },
      {
        headerName: "Failure reasons",
        flex: 1.5,
        cellClass: "loss",
        valueGetter: (p) => (p.data ? p.data.failure_reasons.join("; ") : ""),
      },
      { field: "regime_context", headerName: "Regime", width: 110 },
      { field: "retired_from", headerName: "From", width: 110 },
    ],
    [],
  );

  return (
    <div className="stack">
      <SectionCard
        title="Strategy Graveyard"
        badge={<StatusBadge kind="dataNature" value="historical" compact />}
        actions={
          <InputGroup
            leftIcon="search"
            placeholder="Filter strategy name…"
            value={filter}
            onValueChange={setFilter}
            aria-label="Filter graveyard"
          />
        }
      >
        <Loadable
          query={graveyard}
          rows={4}
          isEmpty={rows.length === 0}
          empty="No archived failed or retired hypotheses yet."
        >
          <Grid
            rows={rows}
            columns={graveyardCols}
            rowId={(row) => row.id}
            dark={dark}
            ariaLabel="Strategy Graveyard entries"
          />
        </Loadable>
      </SectionCard>

      <SectionCard title="Archive hypothesis manually">
        {phone ? (
          <p className="muted caption m-0">
            Desktop required to archive new entries to the Strategy Graveyard.
          </p>
        ) : (
          <>
            <div className="settings-fields">
              <FormGroup label="Strategy name" labelFor="gy-name" className="m-0">
                <InputGroup id="gy-name" value={stratName} onValueChange={setStratName} />
              </FormGroup>
              <FormGroup label="Hypothesis" labelFor="gy-hyp" className="m-0">
                <InputGroup id="gy-hyp" value={hyp} onValueChange={setHyp} />
              </FormGroup>
              <FormGroup label="Failure reason" labelFor="gy-reason" className="m-0">
                <InputGroup id="gy-reason" value={reason} onValueChange={setReason} />
              </FormGroup>
            </div>
            <div>
              <Button
                small
                outlined
                icon="archive"
                loading={bury.isPending}
                disabled={!stratName.trim() || !hyp.trim() || !reason.trim()}
                onClick={() =>
                  bury.mutate({
                    body: {
                      strategy_name: stratName.trim(),
                      hypothesis: hyp.trim(),
                      spec: { name: stratName.trim() },
                      failure_reasons: [reason.trim()],
                      regime_context: "unknown",
                      retired_from: "research",
                    },
                  })
                }
              >
                Archive to Graveyard
              </Button>
            </div>
            {bury.isError ? (
              <Callout intent="danger" compact>
                {detail(bury.error)}
              </Callout>
            ) : null}
          </>
        )}
      </SectionCard>
    </div>
  );
}

export function ReplayPanel() {
  const dark = useDark();
  const catalog = useStrategyCatalogQuery();
  const strategies = (catalog.data ?? []).map((s) => s.name);
  const [strategy, setStrategy] = useState("halal-etf-trend");
  const [initialEquity, setInitialEquity] = useState(100_000);

  const replay = api.useMutation("post", "/intelligence/replay");

  type SampleOrder = Record<string, unknown>;
  const orderCols = useMemo<ColDef<SampleOrder>[]>(
    () => [
      { field: "date", headerName: "Date", cellClass: numClass, width: 120 },
      { field: "symbol", headerName: "Symbol", width: 100 },
      {
        field: "side",
        headerName: "Side",
        width: 90,
        cellClass: (p) => (p.value === "buy" ? "gain" : "loss"),
      },
      { field: "qty", headerName: "Qty", cellClass: numClass, type: "rightAligned", width: 100 },
      {
        field: "price",
        headerName: "Price",
        valueFormatter: (p) =>
          typeof p.value === "number" ? money(p.value) : String(p.value ?? "—"),
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "fee",
        headerName: "Fee",
        valueFormatter: (p) =>
          typeof p.value === "number" ? money(p.value) : String(p.value ?? "—"),
        cellClass: numClass,
        type: "rightAligned",
      },
    ],
    [],
  );

  return (
    <SectionCard
      title="Deterministic replay"
      info="Verifiable market replay backed by a SHA-256 manifest."
      onDemand
      badge={<StatusBadge kind="dataNature" value="simulated" compact />}
      actions={
        <div className="inline-actions">
          <HTMLSelect
            value={strategy}
            onChange={(e) => setStrategy(e.currentTarget.value)}
            options={
              strategies.length > 0
                ? strategies.map((s) => ({ value: s, label: s }))
                : [{ value: "halal-etf-trend", label: "halal-etf-trend" }]
            }
            aria-label="Replay strategy"
          />
          <NumericInput
            style={{ width: 130 }}
            min={1000}
            stepSize={10000}
            value={initialEquity}
            onValueChange={(v) => Number.isFinite(v) && setInitialEquity(v)}
            aria-label="Initial equity"
          />
          <Button
            small
            intent="primary"
            icon="play"
            loading={replay.isPending}
            onClick={() =>
              replay.mutate({
                body: { strategy_name: strategy, initial_equity: initialEquity },
              })
            }
          >
            Replay
          </Button>
        </div>
      }
    >
      {replay.isError ? (
        <Callout intent="danger" compact>
          {detail(replay.error)}
        </Callout>
      ) : null}
      {replay.data ? (
        <div className="stack-sm">
          <div className="m3-stat-grid">
            <Figure label="Sessions" value={replay.data.sessions} />
            <Figure
              label="Initial → Final"
              value={`${money(replay.data.initial_equity)} → ${money(replay.data.final_equity)}`}
            />
            <Figure label="Total orders" value={replay.data.total_orders} />
            <Figure
              label="Manifest SHA-256"
              value={
                <span className="inline-actions">
                  <span>{replay.data.manifest_sha256.slice(0, 14)}</span>
                  <Button
                    small
                    minimal
                    icon="clipboard"
                    aria-label="Copy manifest SHA-256"
                    onClick={() => {
                      if (!replay.data) return;
                      void navigator.clipboard?.writeText(replay.data.manifest_sha256);
                      void notifySuccess("Copied manifest SHA-256");
                    }}
                  />
                </span>
              }
            />
            <Figure label="Spec hash" value={replay.data.spec_hash.slice(0, 14)} />
          </div>
          {Object.keys(replay.data.data_fingerprint).length > 0 ? (
            <div className="m3-sub-card">
              <div className="m3-badge-row num">
                {Object.entries(replay.data.data_fingerprint).map(([k, v]) => (
                  <span key={k} className="muted" style={{ fontSize: 11.5 }}>
                    <strong>{k}:</strong> {String(v)}
                  </span>
                ))}
              </div>
            </div>
          ) : null}
          {replay.data.sample_orders.length > 0 ? (
            <Grid
              rows={replay.data.sample_orders.slice(0, 10)}
              columns={orderCols}
              rowId={(row) =>
                `${String(row.date)}-${String(row.symbol)}-${String(row.side)}-${String(row.qty)}`
              }
              dark={dark}
              ariaLabel="Deterministic replay sample orders"
            />
          ) : null}
        </div>
      ) : (
        <p className="muted m-0">
          Replays historical bars causally (cash-only, sells-first) and outputs a reproducible
          SHA-256 manifest. Results are computed on demand.
        </p>
      )}
    </SectionCard>
  );
}

export function RoleAgentsPanel() {
  const [role, setRole] = useState<AgentRole>("research");
  const [action, setAction] = useState<AgentAction>("read_evidence");
  const [question, setQuestion] = useState("Summarize recent rejections and risk breakers");
  const [symbol, setSymbol] = useState("");
  const [showRaw, setShowRaw] = useState(false);

  const dispatch = api.useMutation("post", "/intelligence/agents/dispatch");
  const currentRole = ROLES.find((r) => r.value === role);

  return (
    <SectionCard
      title="AI role boundaries"
      info="Permission-scoped roles with least-privilege boundary enforcement."
      onDemand
      badge={
        <Tag minimal round>
          Least privilege
        </Tag>
      }
    >
      <Callout intent="primary" compact icon="shield">
        No AI agent role may place unrestricted orders. Deterministic governance enforces every
        action boundary server-side.
      </Callout>
      <div className="settings-fields">
        <FormGroup
          label="Role"
          labelFor="ag-role"
          className="m-0"
          helperText={currentRole ? `Allowed: ${currentRole.bounds}` : undefined}
        >
          <HTMLSelect
            id="ag-role"
            fill
            value={role}
            onChange={(e) => setRole(e.currentTarget.value as AgentRole)}
            options={ROLES.map((r) => ({ value: r.value, label: r.label }))}
          />
        </FormGroup>
        <FormGroup label="Requested action" labelFor="ag-act" className="m-0">
          <HTMLSelect
            id="ag-act"
            fill
            value={action}
            onChange={(e) => setAction(e.currentTarget.value as AgentAction)}
            options={ACTIONS}
          />
        </FormGroup>
        <FormGroup label="Optional symbol" labelFor="ag-sym" className="m-0">
          <InputGroup
            id="ag-sym"
            value={symbol}
            onValueChange={setSymbol}
            placeholder="e.g. SPUS"
          />
        </FormGroup>
      </div>
      <FormGroup label="Question" labelFor="ag-q" className="m-0">
        <InputGroup id="ag-q" value={question} onValueChange={setQuestion} />
      </FormGroup>
      <div>
        <Button
          intent="primary"
          small
          icon="send-message"
          loading={dispatch.isPending}
          disabled={!question.trim()}
          onClick={() =>
            dispatch.mutate({
              body: {
                role,
                action,
                question: question.trim(),
                symbol: symbol.trim() || null,
                limit: 10,
              },
            })
          }
        >
          Dispatch role agent
        </Button>
      </div>
      {dispatch.isError ? (
        <Callout intent="danger" compact>
          {detail(dispatch.error)}
        </Callout>
      ) : null}
      {dispatch.data ? (
        <div className="m3-sub-card stack-xs">
          <div className="panel-head">
            <StatusBadge
              kind="risk"
              value={dispatch.data.permitted ? "normal" : "critical"}
              label={dispatch.data.permitted ? "Permitted" : "Denied"}
              compact
            />
            <span className="muted">{dispatch.data.reason}</span>
          </div>
          {dispatch.data.answer ? (
            <p className="m-0" style={{ whiteSpace: "pre-wrap" }}>
              {dispatch.data.answer}
            </p>
          ) : null}
          {(dispatch.data.citations ?? []).length > 0 ? (
            <ul className="m3-citation-list">
              {(dispatch.data.citations ?? []).map((c) => (
                <li key={c} className="m3-citation-chip">
                  {c}
                </li>
              ))}
            </ul>
          ) : null}
          {dispatch.data.permitted ? (
            <div>
              <Button
                small
                minimal
                rightIcon={showRaw ? "chevron-up" : "chevron-down"}
                onClick={() => setShowRaw((v) => !v)}
              >
                {showRaw ? "Hide evidence" : "Inspect evidence"}
              </Button>
              <Collapse isOpen={showRaw}>
                <pre className="payload mt-2">
                  {JSON.stringify(dispatch.data.evidence, null, 2)}
                </pre>
              </Collapse>
            </div>
          ) : null}
        </div>
      ) : null}
    </SectionCard>
  );
}
