import {
  Button,
  Callout,
  Checkbox,
  Collapse,
  FormGroup,
  HTMLSelect,
  HTMLTable,
  InputGroup,
  NumericInput,
  Tag,
} from "@blueprintjs/core";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api, detail } from "../../api/client";
import { invalidateIntelligence } from "../../api/invalidation";
import { useDecisionsQuery, useGraveyardQuery, useStrategyCatalogQuery } from "../../api/queries";
import type { components } from "../../api/schema";
import { money, percent, signedPercent, time } from "../../format";
import { themePalette } from "../../shell/palette";
import { useDark } from "../../shell/theme";
import { notifySuccess } from "../../toaster";
import { Chart } from "../Chart";
import { Th } from "../Explained";
import { Figure } from "../Figure";
import { Loadable } from "../Loadable";

type AgentRole = components["schemas"]["RoleDispatchRequest"]["role"];
type AgentAction = components["schemas"]["RoleDispatchRequest"]["action"];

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
    <section className="panel stack-sm">
      <div className="panel-head">
        <h2 className="panel-title m-0">Research health</h2>
        <span className="m3-notice-inline">
          Reproducible hypothesis → OOS validation → competition → replay
        </span>
      </div>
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
          Replay & Markets
        </Button>
      </div>
    </section>
  );
}

export function ResearchFactoryPanel() {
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

  return (
    <div className="stack">
      <section className="panel stack-sm">
        <div className="panel-head">
          <h2 className="panel-title m-0">Strategy Research Factory</h2>
          <Tag minimal round>
            Chronological OOS validation
          </Tag>
        </div>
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
            checked={archiveOnReject}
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
                  archive_on_reject: archiveOnReject,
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
      </section>

      {data ? (
        <section className="panel stack-sm">
          <div className="panel-head">
            <div className="row">
              <h3 className="panel-title m-0">Experiment scorecard · {data.strategy_name}</h3>
              <Tag minimal round intent={data.approved ? "success" : "danger"}>
                {data.verdict.toUpperCase()}
              </Tag>
            </div>
            {data.prior_graveyard_hits > 0 ? (
              <Tag minimal intent="warning">
                {data.prior_graveyard_hits} prior graveyard match
                {data.prior_graveyard_hits === 1 ? "" : "es"}
              </Tag>
            ) : null}
          </div>
          <div className="m3-stat-grid">
            <Figure label="OOS days" value={data.oos_days} />
            <Figure label="Net Sharpe" value={data.net_sharpe.toFixed(2)} />
            <Figure label="Net CAGR" value={signedPercent(data.net_cagr, 1)} />
            <Figure label="Max drawdown" value={percent(data.max_drawdown, 1)} />
            <Figure label="Deflated Sharpe" value={percent(data.deflated_sharpe, 0)} />
            <Figure label="PBO" value={data.pbo == null ? "—" : percent(data.pbo, 0)} />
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
            <HTMLTable compact striped className="table-full num">
              <thead>
                <tr>
                  <Th>Regime</Th>
                  <Th className="right">Days</Th>
                  <Th className="right">Sharpe</Th>
                  <Th className="right">Mean daily</Th>
                </tr>
              </thead>
              <tbody>
                {data.regime_breakdown.map((r) => (
                  <tr key={r.regime}>
                    <td>{r.regime}</td>
                    <td className="right">{r.days}</td>
                    <td className="right">{r.sharpe.toFixed(2)}</td>
                    <td className="right">{signedPercent(r.mean_daily, 3)}</td>
                  </tr>
                ))}
              </tbody>
            </HTMLTable>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

export function LaboratoryPanel() {
  const catalog = useStrategyCatalogQuery();
  const strategies = (catalog.data ?? []).map((s) => s.name);

  const [feeBps, setFeeBps] = useState(10);
  const [selectMethod, setSelectMethod] = useState<"bma" | "thompson">("bma");
  const [marketCapital, setMarketCapital] = useState(100_000);

  const lab = api.useMutation("post", "/intelligence/laboratory");
  const selector = api.useMutation("post", "/intelligence/select-strategies");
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

  return (
    <div className="stack">
      <section className="panel stack-sm">
        <div className="panel-head">
          <div className="row">
            <h2 className="panel-title m-0">Digital Market Laboratory</h2>
            <Tag minimal round>
              Identical costs & dates
            </Tag>
          </div>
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
        </div>
        {lab.isError ? (
          <Callout intent="danger" compact>
            {detail(lab.error)}
          </Callout>
        ) : null}
        {lab.data ? (
          <div className="stack-xs">
            <span className="muted num">
              Window {lab.data.common_start} to {lab.data.common_end} ({lab.data.sessions} sessions
              · {lab.data.fee_bps} bps) · Winner: {lab.data.winner ?? "none"}
            </span>
            <HTMLTable compact striped className="table-full num">
              <thead>
                <tr>
                  <Th>Rank</Th>
                  <Th>Strategy</Th>
                  <Th className="right">Net Sharpe</Th>
                  <Th className="right">CAGR</Th>
                  <Th className="right">Max DD</Th>
                  <Th className="right">DSR</Th>
                  <Th className="right">Final equity</Th>
                  <Th className="right">Orders</Th>
                </tr>
              </thead>
              <tbody>
                {lab.data.competitors.map((c) => (
                  <tr key={c.strategy_name}>
                    <td>#{c.rank}</td>
                    <td>
                      <strong>{c.strategy_name}</strong>
                    </td>
                    <td className="right">{c.net_sharpe.toFixed(2)}</td>
                    <td className="right">{signedPercent(c.net_cagr, 1)}</td>
                    <td className="right">{percent(c.max_drawdown, 1)}</td>
                    <td className="right">{percent(c.deflated_sharpe, 0)}</td>
                    <td className="right">{money(c.final_equity)}</td>
                    <td className="right">{c.total_orders}</td>
                  </tr>
                ))}
              </tbody>
            </HTMLTable>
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
        ) : null}
      </section>

      <div className="grid-2">
        <section className="panel stack-sm">
          <div className="panel-head">
            <h2 className="panel-title m-0">Capital allocation marketplace</h2>
            <NumericInput
              style={{ width: 130 }}
              min={1000}
              stepSize={10000}
              value={marketCapital}
              onValueChange={(v) => Number.isFinite(v) && setMarketCapital(v)}
              aria-label="Total capital USD"
            />
          </div>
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
                </div>
                <HTMLTable compact striped className="table-full num">
                  <thead>
                    <tr>
                      <Th>Strategy</Th>
                      <Th className="right">Award</Th>
                      <Th className="right">Weight</Th>
                      <Th className="right">Utility</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(marketplace.data.allocated_usd).map(([strat, usd]) => (
                      <tr key={strat}>
                        <td>{strat}</td>
                        <td className="right">{money(usd)}</td>
                        <td className="right">{percent(marketplace.data?.weights[strat], 1)}</td>
                        <td className="right">
                          {(marketplace.data?.scores[strat] ?? 0).toFixed(3)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </HTMLTable>
              </div>
            ) : null}
          </Loadable>
        </section>

        <section className="panel stack-sm">
          <div className="panel-head">
            <h2 className="panel-title m-0">Regime-conditioned selector</h2>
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
          </div>
          {selector.data ? (
            <div className="stack-xs">
              <span className="muted num">
                Regime: <strong>{selector.data.current_regime}</strong> ·{" "}
                {selector.data.regime_observations} observations
              </span>
              <HTMLTable compact striped className="table-full num">
                <tbody>
                  {Object.entries(selector.data.weights).map(([k, v]) => (
                    <tr key={k}>
                      <td>{k}</td>
                      <td className="right">{percent(v, 1)}</td>
                    </tr>
                  ))}
                </tbody>
              </HTMLTable>
            </div>
          ) : (
            <p className="muted m-0">
              Compute BMA or Thompson Sampling weights conditioned on the current market regime.
            </p>
          )}
        </section>
      </div>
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

  const dna = api.useMutation("post", "/intelligence/dna");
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

  return (
    <div className="stack">
      <section className="panel stack-sm">
        <div className="panel-head">
          <h2 className="panel-title m-0">Strategy DNA & clone detection</h2>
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
        </div>
        {dna.isError ? (
          <Callout intent="danger" compact>
            {detail(dna.error)}
          </Callout>
        ) : null}
        {dna.data ? (
          <div className="stack-xs">
            <HTMLTable compact striped className="table-full num">
              <thead>
                <tr>
                  <Th>Strategy</Th>
                  <Th className="right">Sharpe</Th>
                  <Th className="right">Ann. ret</Th>
                  <Th className="right">Ann. vol</Th>
                  <Th className="right">Max DD</Th>
                  <Th className="right">Turnover</Th>
                  <Th className="right">Beta</Th>
                </tr>
              </thead>
              <tbody>
                {dna.data.profiles.map((p) => (
                  <tr key={p.name}>
                    <td>
                      <strong>{p.name}</strong>
                    </td>
                    <td className="right">{p.sharpe.toFixed(2)}</td>
                    <td className="right">{signedPercent(p.annual_return, 1)}</td>
                    <td className="right">{percent(p.annual_vol, 1)}</td>
                    <td className="right">{percent(p.max_drawdown, 1)}</td>
                    <td className="right">{p.annual_turnover.toFixed(1)}x</td>
                    <td className="right">{p.benchmark_beta.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </HTMLTable>
            {dna.data.similarities.length > 0 ? (
              <HTMLTable compact className="table-full num">
                <thead>
                  <tr>
                    <Th>Pair</Th>
                    <Th className="right">Return corr</Th>
                    <Th className="right">DD overlap</Th>
                    <Th className="right">Similarity</Th>
                    <Th>Clone?</Th>
                  </tr>
                </thead>
                <tbody>
                  {dna.data.similarities.map((s) => (
                    <tr key={`${s.strategy_a}-${s.strategy_b}`}>
                      <td>
                        {s.strategy_a} vs {s.strategy_b}
                      </td>
                      <td className="right">{s.return_corr.toFixed(2)}</td>
                      <td className="right">{percent(s.drawdown_overlap, 0)}</td>
                      <td className="right">{percent(s.composite_similarity, 0)}</td>
                      <td>
                        <Tag minimal intent={s.is_clone ? "warning" : "none"}>
                          {s.is_clone ? "Clone" : "Distinct"}
                        </Tag>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </HTMLTable>
            ) : null}
          </div>
        ) : (
          <p className="muted m-0">
            Click Profile DNA to compare return signatures, turnover, beta, and behavioral overlap.
          </p>
        )}
      </section>

      <section className="panel stack-sm">
        <div className="panel-head">
          <h2 className="panel-title m-0">Strategy capacity envelope</h2>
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
        </div>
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
      </section>
    </div>
  );
}

export function GraveyardPanel() {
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

  return (
    <div className="stack">
      <section className="panel stack-sm">
        <div className="panel-head">
          <h2 className="panel-title m-0">Strategy Graveyard</h2>
          <InputGroup
            leftIcon="search"
            placeholder="Filter strategy name…"
            value={filter}
            onValueChange={setFilter}
            aria-label="Filter graveyard"
          />
        </div>
        <Loadable
          query={graveyard}
          rows={4}
          isEmpty={rows.length === 0}
          empty="No archived failed or retired hypotheses yet."
        >
          <HTMLTable compact striped className="table-full num">
            <thead>
              <tr>
                <Th>Recorded</Th>
                <Th>Strategy</Th>
                <Th>Hypothesis</Th>
                <Th>Failure reasons</Th>
                <Th>Regime</Th>
                <Th>From</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((entry) => (
                <tr key={entry.id}>
                  <td className="muted">{time(entry.recorded_at)}</td>
                  <td>
                    <strong>{entry.strategy_name}</strong>
                    <div className="muted" style={{ fontSize: 10.5 }}>
                      {entry.spec_hash.slice(0, 10)}
                    </div>
                  </td>
                  <td>{entry.hypothesis}</td>
                  <td className="loss">{entry.failure_reasons.join("; ")}</td>
                  <td>{entry.regime_context}</td>
                  <td>
                    <Tag minimal>{entry.retired_from}</Tag>
                  </td>
                </tr>
              ))}
            </tbody>
          </HTMLTable>
        </Loadable>
      </section>

      <section className="panel stack-sm">
        <h3 className="panel-title m-0">Archive hypothesis manually</h3>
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
      </section>
    </div>
  );
}

export function ReplayPanel() {
  const catalog = useStrategyCatalogQuery();
  const strategies = (catalog.data ?? []).map((s) => s.name);
  const [strategy, setStrategy] = useState("halal-etf-trend");
  const [initialEquity, setInitialEquity] = useState(100_000);

  const replay = api.useMutation("post", "/intelligence/replay");

  return (
    <section className="panel stack-sm">
      <div className="panel-head">
        <div className="row">
          <h2 className="panel-title m-0">Deterministic market replay</h2>
          <Tag minimal round>
            SHA-256 manifest
          </Tag>
        </div>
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
      </div>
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
            <HTMLTable compact striped className="table-full num">
              <thead>
                <tr>
                  <Th>Date</Th>
                  <Th>Symbol</Th>
                  <Th>Side</Th>
                  <Th className="right">Qty</Th>
                  <Th className="right">Price</Th>
                  <Th className="right">Fee</Th>
                </tr>
              </thead>
              <tbody>
                {replay.data.sample_orders.slice(0, 10).map((ord, idx) => (
                  <tr key={`${String(ord.date)}-${String(ord.symbol)}-${String(idx)}`}>
                    <td>{String(ord.date ?? "—")}</td>
                    <td>
                      <strong>{String(ord.symbol ?? "—")}</strong>
                    </td>
                    <td className={ord.side === "buy" ? "gain" : "loss"}>
                      {String(ord.side ?? "—")}
                    </td>
                    <td className="right">{String(ord.qty ?? "—")}</td>
                    <td className="right">
                      {typeof ord.price === "number" ? money(ord.price) : String(ord.price ?? "—")}
                    </td>
                    <td className="right">
                      {typeof ord.fee === "number" ? money(ord.fee) : String(ord.fee ?? "—")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </HTMLTable>
          ) : null}
        </div>
      ) : (
        <p className="muted m-0">
          Replays historical bars causally (cash-only, sells-first) and outputs a reproducible
          SHA-256 manifest. Results are computed on demand.
        </p>
      )}
    </section>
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
    <section className="panel stack-sm">
      <div className="panel-head">
        <h2 className="panel-title m-0">Permission-scoped AI roles</h2>
        <Tag minimal round>
          Least privilege
        </Tag>
      </div>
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
      {dispatch.data ? (
        <div className="m3-sub-card stack-xs">
          <div className="panel-head">
            <Tag minimal round intent={dispatch.data.permitted ? "success" : "danger"}>
              {dispatch.data.permitted ? "Permitted" : "Denied"}
            </Tag>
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
    </section>
  );
}
