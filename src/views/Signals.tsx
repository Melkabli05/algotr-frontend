import { Button, Callout, Collapse, HTMLSelect, NumericInput } from "@blueprintjs/core";
import { useQueryClient } from "@tanstack/react-query";
import type { ColDef } from "ag-grid-community";
import { useMemo, useState } from "react";
import { api, detail } from "../api/client";
import {
  useDecisionsQuery,
  useSystematicAgentsQuery,
  useSystematicOverviewQuery,
} from "../api/queries";
import type { components } from "../api/schema";
import { Chart } from "../components/Chart";
import { ChartCard } from "../components/ChartCard";
import { numClass } from "../components/cells";
import { Grid } from "../components/Grid";
import {
  DecisionDrawer,
  decisionLifecycleState,
  type TradeDecision,
} from "../components/intelligence/DecisionDetail";
import { Loadable } from "../components/Loadable";
import { PageHeader } from "../components/PageHeader";
import { SectionCard } from "../components/SectionCard";
import { StatusBadge } from "../components/StatusBadge";
import { percent, signedPercent, time } from "../format";
import { usePhone } from "../shell/mobile";
import { themePalette } from "../shell/palette";
import { usePref } from "../shell/prefs";
import { useSymbolDrawer } from "../shell/symbolDrawer";
import { useDark } from "../shell/theme";
import { useTicket } from "../shell/ticket";
import { notifySuccess } from "../toaster";
import { ConfidenceBadge, confidenceOf, useConfidence } from "./confidence";
import { Outcomes } from "./Outcomes";
import {
  type Explanations,
  nameOf,
  narrative,
  percentile,
  type Signal,
  signalsOf,
  waterfall,
} from "./xai";

const ALGORITHMS = ["ppo", "sac", "a2c"] as const;

type DriftStream = components["schemas"]["DriftStatus"]["streams"][number];
type AgentsStatus = components["schemas"]["AgentsStatus"];
type CounterfactualRow = components["schemas"]["CounterfactualOutcome"];

export function driftRetrainingStatus(
  stream: Pick<DriftStream, "name" | "kind">,
  status: AgentsStatus | undefined,
): string {
  if (stream.kind !== "agent") return "Rule-based strategy; no model to retrain.";
  if (!status) return "Retraining status unavailable.";
  if (!status.enabled) return "AI agents are disabled; no automatic retrain will run.";
  if (status.busy) return `Agent update running (${status.busy}).`;

  const algo = stream.name.replace(/^ai-/, "").toLowerCase();
  const agent = status.agents.find((entry) => entry.algorithm.toLowerCase() === algo);
  if (!agent) return "No matching agent found.";

  const parts: string[] = [];
  if (agent.challenger) {
    const ch = agent.challenger;
    parts.push(
      `v${ch.version} trained ${ch.trained}: ${ch.days}/${ch.needed} out-of-sample sessions.`,
    );
  }
  if (agent.retrain_pending) {
    parts.push(
      agent.challenger
        ? "Retrain queued after challenger evaluation."
        : "Retrain queued for next cycle.",
    );
  }
  return parts.length > 0 ? parts.join(" ") : "No retrain queued.";
}

function DriftBanner() {
  const dark = useDark();
  const phone = usePhone();
  const [open, setOpen] = useState(false);
  const drift = api.useQuery("get", "/drift/status", undefined, { refetchInterval: 60_000 });
  const agents = useSystematicAgentsQuery();
  const agentsStatus = agents.data?.status;
  const client = useQueryClient();
  const check = api.useMutation("post", "/drift/check", {
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["get", "/drift/status"] });
      notifySuccess("Drift check completed");
    },
  });
  const streams = drift.data?.streams ?? [];
  const cut = streams.filter((stream) => stream.until);
  const month = Date.now() - 30 * 86_400_000;
  const recent = streams.filter((stream) =>
    stream.events.some((event) => event.adverse && new Date(event.time).getTime() > month),
  );
  const state = cut.length ? "danger" : recent.length ? "warning" : "success";
  const line = cut.length
    ? `Sized down: ${cut.map((stream) => stream.name).join(", ")}; retraining asked`
    : recent.length
      ? `Adverse change in the last 30 days: ${recent.map((stream) => stream.name).join(", ")}`
      : "No adverse drift in the last 30 days";

  const driftCols = useMemo<ColDef<DriftStream>[]>(
    () => [
      { field: "name", headerName: "Stream", minWidth: 160 },
      {
        field: "distance",
        headerName: "Distance from baseline",
        valueFormatter: (p) => (p.value == null ? "—" : Number(p.value).toFixed(2)),
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "scale",
        headerName: "Size",
        valueFormatter: (p) => percent(p.value, 0),
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        headerName: "Last change",
        flex: 1.3,
        cellClass: numClass,
        valueGetter: (p) => {
          const last = p.data?.events.at(-1);
          return last ? `${time(last.time)} · ${last.kind}${last.adverse ? ", adverse" : ""}` : "—";
        },
      },
      {
        headerName: "Retraining",
        flex: 1.6,
        minWidth: 220,
        valueGetter: (p) => (p.data ? driftRetrainingStatus(p.data, agentsStatus) : "—"),
      },
    ],
    [agentsStatus],
  );

  return (
    <Callout intent={state} icon={state === "success" ? "tick-circle" : "warning-sign"} compact>
      <div className="panel-head">
        <span className="grow">Drift · {line}</span>
        <div className="row">
          {!phone ? (
            <Button
              small
              minimal
              icon="refresh"
              loading={check.isPending}
              onClick={() => check.mutate({})}
            >
              Check now
            </Button>
          ) : null}
          <Button
            small
            minimal
            onClick={() => setOpen(!open)}
            rightIcon={open ? "chevron-up" : "chevron-down"}
          >
            Streams
          </Button>
        </div>
      </div>
      <Collapse isOpen={open}>
        <div className="mt-2">
          <Grid
            rows={streams}
            columns={driftCols}
            rowId={(row) => row.name}
            empty="No drift streams reported"
            dark={dark}
            ariaLabel="Drift monitoring streams"
          />
        </div>
      </Collapse>
    </Callout>
  );
}

const COLUMNS: ColDef<Signal>[] = [
  { field: "decided", headerName: "Day", sort: "desc", cellClass: numClass, minWidth: 104 },
  { field: "algorithm", headerName: "Model", valueFormatter: (p) => String(p.value).toUpperCase() },
  { field: "symbol", headerName: "Symbol" },
  {
    field: "direction",
    headerName: "Signal",
    cellClass: (p) => (p.value === "Buy" ? "gain" : p.value === "Sell" ? "loss" : "muted"),
  },
  {
    field: "confidence",
    headerName: "Confidence",
    cellRenderer: (p: { value: number | null | undefined }) => (
      <ConfidenceBadge value={p.value ?? null} />
    ),
    type: "rightAligned",
  },
  {
    field: "weight",
    headerName: "Weight",
    valueFormatter: (p) => percent(p.value),
    cellClass: numClass,
    type: "rightAligned",
  },
  {
    field: "change",
    headerName: "Change",
    valueFormatter: (p) => signedPercent(p.value, 1),
    cellClass: numClass,
    type: "rightAligned",
  },
];

interface FeatureRow {
  group: string;
  label: string;
  input: number | null | undefined;
  push: number;
  percentileRank: number | null;
}

export function Detail({
  signal,
  explanations,
  traded,
}: {
  signal: Signal;
  explanations: Explanations;
  traded: boolean;
}) {
  const dark = useDark();
  const phone = usePhone();
  const colors = themePalette(dark);
  const openSymbol = useSymbolDrawer();
  const openTicket = useTicket();
  const client = useQueryClient();
  const feedback = api.useQuery("get", "/systematic/signals/feedback");
  const give = api.useMutation("post", "/systematic/signals/feedback", {
    onSuccess: (_data, vars) => {
      void client.invalidateQueries({ queryKey: ["get", "/systematic/signals/feedback"] });
      notifySuccess(
        vars.body.verdict === "agree" ? "Recorded agreement with decision" : "Flagged for review",
      );
    },
  });
  const { decision, symbol } = signal;
  const bars = waterfall(decision, symbol);
  const verdict = (feedback.data ?? []).find(
    (item) => item.algorithm === signal.algorithm && item.decided === signal.decided,
  );
  const groups = Object.keys(decision.values);

  const featureRows = useMemo<FeatureRow[]>(() => {
    const history = (group: string) =>
      explanations.decisions
        .map((found) => found.inputs[group]?.[symbol])
        .filter((value): value is number => value != null);

    return groups
      .map((group) => {
        const input = decision.inputs[group]?.[symbol];
        const push = decision.values[group]?.[symbol] ?? 0;
        const percentileRank = input == null ? null : percentile(history(group), input);
        return { group, label: nameOf(group), input, push, percentileRank };
      })
      .sort((a, b) => Math.abs(b.push) - Math.abs(a.push));
  }, [decision.inputs, decision.values, explanations.decisions, groups, symbol]);

  const featureCols = useMemo<ColDef<FeatureRow>[]>(
    () => [
      { field: "label", headerName: "Feature", minWidth: 160 },
      {
        field: "input",
        headerName: "Value (z)",
        valueFormatter: (p) => (p.value == null ? "—" : Number(p.value).toFixed(2)),
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "push",
        headerName: "Push",
        valueFormatter: (p) => signedPercent(p.value, 1),
        cellClass: (p) => (p.value > 0 ? "num gain" : p.value < 0 ? "num loss" : "num"),
        type: "rightAligned",
      },
      {
        field: "percentileRank",
        headerName: `Percentile (${explanations.decisions.length}d)`,
        valueFormatter: (p) => (p.value == null ? "—" : `${Math.round(Number(p.value) * 100)}th`),
        cellClass: numClass,
        type: "rightAligned",
      },
    ],
    [explanations.decisions.length],
  );

  const overall = explanations.overall?.values ?? {};
  const importance = Object.entries(overall)
    .map(([group, values]) => ({ group, value: values[symbol] ?? 0 }))
    .sort((a, b) => a.value - b.value);

  return (
    <div className="stack">
      <SectionCard
        title={`${signal.direction} ${symbol} · ${percent(signal.weight)}`}
        subtitle={`${explanations.algorithm.toUpperCase()} model ${decision.version}, trained ${decision.trained}, decided ${decision.decided}`}
        badge={
          <>
            <StatusBadge kind="dataNature" value="forecast" label="Model signal" compact />
            <StatusBadge
              kind="mode"
              value={traded ? "paper" : "simulated"}
              label={traded ? "Traded via ensemble" : "Simulated (paper)"}
              compact
            />
          </>
        }
      >
        <p className="m-0">{narrative(signal, explanations)}</p>
        <div className="inline-actions">
          {!phone ? (
            <>
              <Button
                small
                icon="thumbs-up"
                active={verdict?.verdict === "agree"}
                loading={give.isPending}
                onClick={() =>
                  give.mutate({
                    body: {
                      algorithm: signal.algorithm,
                      decided: signal.decided,
                      verdict: "agree",
                      note: symbol,
                    },
                  })
                }
              >
                Agree with decision
              </Button>
              <Button
                small
                icon="flag"
                intent={verdict?.verdict === "flag" ? "warning" : "none"}
                loading={give.isPending}
                onClick={() =>
                  give.mutate({
                    body: {
                      algorithm: signal.algorithm,
                      decided: signal.decided,
                      verdict: "flag",
                      note: symbol,
                    },
                  })
                }
              >
                Flag for review
              </Button>
            </>
          ) : null}
          <Button small outlined icon="timeline-line-chart" onClick={() => openSymbol(symbol)}>
            Inspect {symbol}
          </Button>
          {!phone ? (
            <Button
              small
              outlined
              icon="exchange"
              onClick={() =>
                openTicket({
                  symbol,
                  side: signal.direction.toLowerCase() === "sell" ? "sell" : "buy",
                })
              }
            >
              Trade {symbol}
            </Button>
          ) : null}
          {verdict ? (
            <span className="muted caption">
              Recorded: {verdict.verdict === "agree" ? "agreed" : "flagged"}
            </span>
          ) : null}
        </div>
        {give.isError ? (
          <Callout intent="danger" compact>
            {detail(give.error)}
          </Callout>
        ) : null}
      </SectionCard>

      <ChartCard
        title={`SHAP attribution, ${percent(decision.base[symbol])} baseline to ${percent(signal.weight)}`}
        dataNature="historical"
        asOf={decision.decided}
        info="Feature contributions explaining the selected decision weight."
      >
        <Chart
          label={`SHAP waterfall for ${symbol}`}
          height={40 + bars.length * 28}
          option={{
            tooltip: {
              trigger: "axis",
              axisPointer: { type: "shadow" },
              formatter: (items: unknown) => {
                const [first] = items as { dataIndex: number }[];
                const bar = first ? bars[first.dataIndex] : undefined;
                return bar ? `${bar.label}: ${signedPercent(bar.value, 1)}` : "";
              },
            },
            xAxis: {
              type: "value",
              axisLabel: { formatter: (value: number) => `${(value * 100).toFixed(0)}%` },
            },
            yAxis: { type: "category", inverse: true, data: bars.map((bar) => bar.label) },
            series: [
              {
                type: "bar",
                stack: "w",
                itemStyle: { color: "transparent" },
                data: bars.map((bar) => Math.min(bar.start, bar.end)),
                silent: true,
              },
              {
                type: "bar",
                stack: "w",
                data: bars.map((bar) => ({
                  value: Math.abs(bar.value),
                  itemStyle: { color: bar.value >= 0 ? colors.gain : colors.loss },
                })),
                label: {
                  show: true,
                  position: "right",
                  formatter: (params: { dataIndex: number }) =>
                    signedPercent(bars[params.dataIndex]?.value ?? 0, 1),
                  color: colors.muted,
                },
              },
            ],
          }}
        />
      </ChartCard>

      <div className="grid-2-wide">
        <SectionCard
          title="Features"
          badge={<StatusBadge kind="dataNature" value="historical" compact />}
        >
          <Grid
            rows={featureRows}
            columns={featureCols}
            rowId={(row) => row.group}
            dark={dark}
            ariaLabel={`Features for ${symbol}`}
          />
        </SectionCard>

        <ChartCard
          title={`Model feature reliance (${explanations.overall ? `${explanations.overall.days} training days` : "no sample"})`}
          dataNature="historical"
          info="Average absolute SHAP importance across training sessions."
        >
          <Chart
            label={`Average SHAP importance for ${symbol}`}
            height={40 + importance.length * 22}
            option={{
              tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
              xAxis: { type: "value", splitNumber: 3, name: "Mean |SHAP|" },
              yAxis: { type: "category", data: importance.map((item) => nameOf(item.group)) },
              series: [
                { type: "bar", data: importance.map((item) => item.value), color: colors.accent },
              ],
            }}
          />
        </ChartCard>
      </div>
    </div>
  );
}

function DecisionsAndCounterfactuals() {
  const dark = useDark();
  const decisions = useDecisionsQuery(25);
  const [selected, setSelected] = useState<TradeDecision | null>(null);
  const [horizonDays, setHorizonDays] = useState(5);
  const [delayDays, setDelayDays] = useState(1);

  const counterfactual = api.useMutation("post", "/intelligence/counterfactual");
  const rows = decisions.data ?? [];

  const decisionCols = useMemo<ColDef<TradeDecision>[]>(
    () => [
      { field: "as_of", headerName: "As of", cellClass: numClass, minWidth: 108 },
      { field: "instrument", headerName: "Instrument", minWidth: 100 },
      { field: "strategy", headerName: "Strategy", minWidth: 130 },
      {
        headerName: "State",
        minWidth: 130,
        valueGetter: (p) => (p.data ? decisionLifecycleState(p.data) : ""),
        cellRenderer: (p: { data?: TradeDecision }) =>
          p.data ? (
            <StatusBadge kind="decision" value={decisionLifecycleState(p.data)} compact />
          ) : null,
      },
      {
        field: "proposed_weight",
        headerName: "Weight",
        valueFormatter: (p) => percent(p.value, 1),
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "confidence",
        headerName: "Conf.",
        valueFormatter: (p) => percent(p.value, 0),
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "uncertainty",
        headerName: "Uncert.",
        valueFormatter: (p) => percent(p.value, 0),
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        headerName: "Inspect",
        sortable: false,
        width: 104,
        cellRenderer: (p: { data?: TradeDecision }) =>
          p.data ? (
            <Button small minimal icon="eye-open" onClick={() => p.data && setSelected(p.data)}>
              Inspect
            </Button>
          ) : null,
      },
    ],
    [],
  );

  const counterfactualCols = useMemo<ColDef<CounterfactualRow>[]>(
    () => [
      { field: "as_of", headerName: "As of", cellClass: numClass, width: 110 },
      { field: "instrument", headerName: "Instrument", width: 100 },
      { field: "action", headerName: "Action", width: 110 },
      {
        field: "actual_pnl_contribution",
        headerName: "Actual",
        valueFormatter: (p) => (p.value == null ? "—" : signedPercent(p.value, 2)),
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "half_size_pnl_contribution",
        headerName: "Half size",
        valueFormatter: (p) => (p.value == null ? "—" : signedPercent(p.value, 2)),
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "delayed_pnl_contribution",
        headerName: "Delayed",
        valueFormatter: (p) => (p.value == null ? "—" : signedPercent(p.value, 2)),
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "regret_vs_no_trade",
        headerName: "Regret vs 0",
        valueFormatter: (p) => (p.value == null ? "—" : signedPercent(p.value, 2)),
        cellClass: numClass,
        type: "rightAligned",
      },
      { field: "verdict", headerName: "Verdict", flex: 1.5, cellClass: "muted" },
    ],
    [],
  );

  return (
    <div className="stack">
      <SectionCard
        title="Trade decisions"
        badge={<StatusBadge kind="dataNature" value="historical" compact />}
      >
        <Loadable
          query={decisions}
          rows={3}
          isEmpty={rows.length === 0}
          empty="No persisted trade decisions yet."
        >
          <Grid
            rows={rows}
            columns={decisionCols}
            rowId={(row) => row.id}
            onRow={(d) => setSelected(d)}
            dark={dark}
            ariaLabel="Persisted trade decisions"
          />
        </Loadable>
      </SectionCard>

      <SectionCard
        title="Counterfactual analysis"
        onDemand
        badge={<StatusBadge kind="dataNature" value="hypothetical" compact />}
        actions={
          <div className="inline-actions">
            <NumericInput
              style={{ width: 76 }}
              min={1}
              max={60}
              value={horizonDays}
              onValueChange={(v) => Number.isFinite(v) && setHorizonDays(v)}
              aria-label="Horizon days"
            />
            <NumericInput
              style={{ width: 68 }}
              min={1}
              max={10}
              value={delayDays}
              onValueChange={(v) => Number.isFinite(v) && setDelayDays(v)}
              aria-label="Delay days"
            />
            <Button
              small
              intent="primary"
              icon="play"
              loading={counterfactual.isPending}
              onClick={() =>
                counterfactual.mutate({
                  body: { horizon_days: horizonDays, delay_days: delayDays, limit: 20 },
                })
              }
            >
              Compare baselines
            </Button>
          </div>
        }
      >
        {counterfactual.isError ? (
          <Callout intent="danger" compact>
            {detail(counterfactual.error)}
          </Callout>
        ) : null}
        {counterfactual.data ? (
          counterfactual.data.length === 0 ? (
            <p className="muted m-0">
              No persisted decisions available for counterfactual analysis.
            </p>
          ) : (
            <Grid
              rows={counterfactual.data}
              columns={counterfactualCols}
              rowId={(row) => row.decision_id}
              dark={dark}
              ariaLabel="Counterfactual decision baselines"
            />
          )
        ) : (
          <p className="muted m-0">
            Run Compare baselines over {horizonDays} trading days (no-trade, half-size, delayed).
          </p>
        )}
      </SectionCard>

      <DecisionDrawer decision={selected} onClose={() => setSelected(null)} />
    </div>
  );
}

export function Signals() {
  const dark = useDark();
  const phone = usePhone();
  const ppo = api.useQuery("get", "/systematic/agents/{algorithm}/explanations", {
    params: { path: { algorithm: "ppo" }, query: { limit: 60 } },
  });
  const sac = api.useQuery("get", "/systematic/agents/{algorithm}/explanations", {
    params: { path: { algorithm: "sac" }, query: { limit: 60 } },
  });
  const a2c = api.useQuery("get", "/systematic/agents/{algorithm}/explanations", {
    params: { path: { algorithm: "a2c" }, query: { limit: 60 } },
  });
  const overview = useSystematicOverviewQuery();
  const [model, setModel] = useState<string>("all");
  const [symbol, setSymbol] = useState<string>("all");
  const [moves, setMoves] = usePref("signals-moves-only", false);
  const [chosen, setChosen] = useState<string | null>(null);
  const found = useMemo(
    () => [ppo.data, sac.data, a2c.data].filter((item): item is Explanations => Boolean(item)),
    [ppo.data, sac.data, a2c.data],
  );
  const sure = useConfidence();
  const all = useMemo(
    () =>
      found
        .flatMap(signalsOf)
        .map((signal) => ({ ...signal, confidence: confidenceOf(sure, signal) })),
    [found, sure],
  );
  const shown = all.filter(
    (signal) =>
      (model === "all" || signal.algorithm === model) &&
      (symbol === "all" || signal.symbol === symbol) &&
      (!moves || signal.direction !== "Hold"),
  );
  const current = all.find((signal) => signal.key === chosen) ?? shown[0];
  const explanations = found.find((item) => item.algorithm === current?.algorithm);
  const symbols = [...new Set(all.map((signal) => signal.symbol))];

  return (
    <div className="stack">
      <PageHeader
        title="Signals"
        glossaryKey="Signals and explanations"
        info="Inspect RL agent target weights, SHAP feature attributions, realized next-day outcomes, and audited trade decisions."
        badges={
          <>
            <StatusBadge kind="dataNature" value="forecast" label="Model signals" compact />
            <StatusBadge kind="dataNature" value="historical" label="Realized outcomes" compact />
          </>
        }
      />
      {phone ? (
        <Callout intent="primary" icon="mobile-phone" compact>
          Mobile view is monitoring-first. Signal feedback submission, drift checks, and order
          ticket actions require a desktop viewport.
        </Callout>
      ) : null}
      <DriftBanner />
      <div className="signals-grid">
        <SectionCard
          title="Agent signals"
          badge={<StatusBadge kind="dataNature" value="forecast" compact />}
          actions={
            <div className="form-row">
              <HTMLSelect
                value={model}
                onChange={(event) => setModel(event.currentTarget.value)}
                options={[
                  { value: "all", label: "All models" },
                  ...ALGORITHMS.map((value) => ({ value, label: value.toUpperCase() })),
                ]}
                aria-label="Model"
              />
              <HTMLSelect
                value={symbol}
                onChange={(event) => setSymbol(event.currentTarget.value)}
                options={[
                  { value: "all", label: "All symbols" },
                  ...symbols.map((value) => ({ value, label: value })),
                ]}
                aria-label="Symbol"
              />
              <Button
                small
                className="m3-filter-chip"
                outlined={!moves}
                active={moves}
                icon={moves ? "tick" : undefined}
                onClick={() => setMoves(!moves)}
              >
                Moves only
              </Button>
            </div>
          }
        >
          <Loadable
            query={{
              isLoading: ppo.isLoading && sac.isLoading && a2c.isLoading,
              isError: ppo.isError && sac.isError && a2c.isError,
              error: ppo.error ?? sac.error ?? a2c.error,
              refetch: () => {
                void ppo.refetch();
                void sac.refetch();
                void a2c.refetch();
              },
            }}
            isEmpty={shown.length === 0}
            empty="No decisions explained yet"
            emptyIcon="predictive-analysis"
          >
            <Grid
              rows={shown}
              columns={COLUMNS}
              rowId={(row) => row.key}
              onRow={(row) => setChosen(row.key)}
              height={560}
              empty="No decisions explained yet"
              dark={dark}
              ariaLabel="Agent signals"
            />
          </Loadable>
        </SectionCard>
        {current && explanations ? (
          <Detail
            signal={current}
            explanations={explanations}
            traded={overview.data?.ensemble_active ?? false}
          />
        ) : (
          <SectionCard title="Decision detail">
            <p className="muted m-0">No decision selected.</p>
          </SectionCard>
        )}
      </div>
      <Outcomes />
      <DecisionsAndCounterfactuals />
    </div>
  );
}
