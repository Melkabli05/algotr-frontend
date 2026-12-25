import {
  Button,
  Callout,
  Collapse,
  HTMLSelect,
  HTMLTable,
  NumericInput,
  Tag,
} from "@blueprintjs/core";
import { useQueryClient } from "@tanstack/react-query";
import type { ColDef } from "ag-grid-community";
import { useMemo, useState } from "react";
import { api, detail } from "../api/client";
import { useDecisionsQuery } from "../api/queries";
import { Chart } from "../components/Chart";
import { numClass } from "../components/cells";
import { Explained, PanelTitle, Th } from "../components/Explained";
import { Grid } from "../components/Grid";
import {
  DecisionDrawer,
  decisionActionMeta,
  type TradeDecision,
} from "../components/intelligence/DecisionDetail";
import { Loadable } from "../components/Loadable";
import { percent, signedPercent, time } from "../format";
import { page } from "../glossary";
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

function DriftBanner() {
  const [open, setOpen] = useState(false);
  const drift = api.useQuery("get", "/drift/status", undefined, { refetchInterval: 60_000 });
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
  return (
    <Callout intent={state} icon={state === "success" ? "tick-circle" : "warning-sign"} compact>
      <div className="panel-head">
        <span className="grow">Drift · {line}</span>
        <div className="row">
          <Button
            small
            minimal
            icon="refresh"
            loading={check.isPending}
            onClick={() => check.mutate({})}
          >
            Check now
          </Button>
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
        <HTMLTable compact className="table-full">
          <thead>
            <tr>
              <Th>Stream</Th>
              <Th>Distance from baseline</Th>
              <Th>Size</Th>
              <Th>Last change</Th>
            </tr>
          </thead>
          <tbody className="num">
            {streams.map((stream) => {
              const last = stream.events.at(-1);
              return (
                <tr key={stream.name}>
                  <td>{stream.name}</td>
                  <td>{stream.distance == null ? "—" : stream.distance.toFixed(2)}</td>
                  <td>{percent(stream.scale, 0)}</td>
                  <td>
                    {last
                      ? `${time(last.time)} · ${last.kind}${last.adverse ? ", adverse" : ""}`
                      : "—"}
                  </td>
                </tr>
              );
            })}
            {streams.length === 0 ? (
              <tr>
                <td colSpan={4} className="muted">
                  No drift streams reported
                </td>
              </tr>
            ) : null}
          </tbody>
        </HTMLTable>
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
  const history = (group: string) =>
    explanations.decisions
      .map((found) => found.inputs[group]?.[symbol])
      .filter((value): value is number => value != null);
  const overall = explanations.overall?.values ?? {};
  const importance = Object.entries(overall)
    .map(([group, values]) => ({ group, value: values[symbol] ?? 0 }))
    .sort((a, b) => a.value - b.value);
  return (
    <div className="stack">
      <section className="panel">
        <div className="view-head">
          <h2 className="status-value m-0">
            {signal.direction} {symbol} · {percent(signal.weight)}
          </h2>
          <span className="muted">
            {explanations.algorithm.toUpperCase()} model {decision.version}, trained{" "}
            {decision.trained}, decided {decision.decided}
          </span>
          <Tag minimal>
            {traded ? "Traded through the ensemble" : "Simulated portfolio (paper)"}
          </Tag>
        </div>
        <p>{narrative(signal, explanations)}</p>
        <div className="inline-actions">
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
          <Button small outlined icon="timeline-line-chart" onClick={() => openSymbol(symbol)}>
            Inspect {symbol}
          </Button>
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
          {verdict ? (
            <span className="muted">
              Recorded: {verdict.verdict === "agree" ? "agreed" : "flagged"}
            </span>
          ) : null}
        </div>
        {give.isError ? (
          <Callout intent="danger" compact>
            {detail(give.error)}
          </Callout>
        ) : null}
      </section>
      <section className="panel">
        <h2 className="panel-title">
          SHAP, from the average weight {percent(decision.base[symbol])} to {percent(signal.weight)}
        </h2>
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
      </section>
      <div className="grid-2-wide">
        <section className="panel">
          <PanelTitle>Features</PanelTitle>
          <HTMLTable compact striped className="table-full">
            <thead>
              <tr>
                <Th>Feature</Th>
                <Th>Value (z)</Th>
                <Th>Push</Th>
                <th>Percentile, last {explanations.decisions.length} days</th>
              </tr>
            </thead>
            <tbody className="num">
              {groups
                .map((group) => ({
                  group,
                  input: decision.inputs[group]?.[symbol],
                  push: decision.values[group]?.[symbol] ?? 0,
                }))
                .sort((a, b) => Math.abs(b.push) - Math.abs(a.push))
                .map(({ group, input, push }) => {
                  const rank = input == null ? null : percentile(history(group), input);
                  return (
                    <tr key={group}>
                      <td>{nameOf(group)}</td>
                      <td>{input == null ? "—" : input.toFixed(2)}</td>
                      <td className={push > 0 ? "gain" : push < 0 ? "loss" : ""}>
                        {signedPercent(push, 1)}
                      </td>
                      <td>{rank == null ? "—" : `${Math.round(rank * 100)}th`}</td>
                    </tr>
                  );
                })}
            </tbody>
          </HTMLTable>
        </section>
        <section className="panel">
          <h2 className="panel-title">
            What the model relies on,{" "}
            {explanations.overall ? `${explanations.overall.days} training days` : "no sample yet"}
          </h2>
          <Chart
            label={`Average SHAP importance for ${symbol}`}
            height={40 + importance.length * 22}
            option={{
              tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
              xAxis: { type: "value", splitNumber: 3 },
              yAxis: { type: "category", data: importance.map((item) => nameOf(item.group)) },
              series: [
                { type: "bar", data: importance.map((item) => item.value), color: colors.accent },
              ],
            }}
          />
        </section>
      </div>
    </div>
  );
}

function DecisionsAndCounterfactuals() {
  const decisions = useDecisionsQuery(25);
  const [selected, setSelected] = useState<TradeDecision | null>(null);
  const [horizonDays, setHorizonDays] = useState(5);
  const [delayDays, setDelayDays] = useState(1);

  const counterfactual = api.useMutation("post", "/intelligence/counterfactual");
  const rows = decisions.data ?? [];

  return (
    <div className="stack">
      <section className="panel stack-sm">
        <PanelTitle>Trade decisions</PanelTitle>
        <Loadable
          query={decisions}
          rows={3}
          isEmpty={rows.length === 0}
          empty="No persisted trade decisions yet."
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
              </tr>
            </thead>
            <tbody>
              {rows.map((d) => {
                const meta = decisionActionMeta(d.action);
                return (
                  <tr key={d.id} onClick={() => setSelected(d)} style={{ cursor: "pointer" }}>
                    <td>{d.as_of}</td>
                    <td>
                      <strong>{d.instrument}</strong>
                    </td>
                    <td>{d.strategy}</td>
                    <td>
                      <Tag minimal round intent={meta.intent} icon={meta.icon}>
                        {meta.label}
                      </Tag>
                    </td>
                    <td className="right">{percent(d.proposed_weight, 1)}</td>
                    <td className="right">{percent(d.confidence, 0)}</td>
                    <td className="right">{percent(d.uncertainty, 0)}</td>
                  </tr>
                );
              })}
            </tbody>
          </HTMLTable>
        </Loadable>
      </section>

      <section className="panel stack-sm">
        <div className="panel-head">
          <div className="row">
            <h2 className="panel-title m-0">Counterfactual analysis</h2>
            <Tag minimal round>
              On-demand
            </Tag>
          </div>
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
        </div>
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
            <HTMLTable compact striped className="table-full num">
              <thead>
                <tr>
                  <Th>As of</Th>
                  <Th>Instrument</Th>
                  <Th>Action</Th>
                  <Th className="right">Actual</Th>
                  <Th className="right">Half size</Th>
                  <Th className="right">Delayed</Th>
                  <Th className="right">Regret vs 0</Th>
                  <Th>Verdict</Th>
                </tr>
              </thead>
              <tbody>
                {counterfactual.data.map((row) => (
                  <tr key={row.decision_id}>
                    <td>{row.as_of}</td>
                    <td>{row.instrument}</td>
                    <td>{row.action}</td>
                    <td className="right">
                      {row.actual_pnl_contribution == null
                        ? "—"
                        : signedPercent(row.actual_pnl_contribution, 2)}
                    </td>
                    <td className="right">
                      {row.half_size_pnl_contribution == null
                        ? "—"
                        : signedPercent(row.half_size_pnl_contribution, 2)}
                    </td>
                    <td className="right">
                      {row.delayed_pnl_contribution == null
                        ? "—"
                        : signedPercent(row.delayed_pnl_contribution, 2)}
                    </td>
                    <td className="right">
                      {row.regret_vs_no_trade == null
                        ? "—"
                        : signedPercent(row.regret_vs_no_trade, 2)}
                    </td>
                    <td className="muted">{row.verdict}</td>
                  </tr>
                ))}
              </tbody>
            </HTMLTable>
          )
        ) : (
          <p className="muted m-0">
            Compares persisted decisions against no-trade, half-size, and delayed-execution
            baselines over {horizonDays} trading days.
          </p>
        )}
      </section>

      <DecisionDrawer decision={selected} onClose={() => setSelected(null)} />
    </div>
  );
}

export function Signals() {
  const dark = useDark();
  const ppo = api.useQuery("get", "/systematic/agents/{algorithm}/explanations", {
    params: { path: { algorithm: "ppo" }, query: { limit: 60 } },
  });
  const sac = api.useQuery("get", "/systematic/agents/{algorithm}/explanations", {
    params: { path: { algorithm: "sac" }, query: { limit: 60 } },
  });
  const a2c = api.useQuery("get", "/systematic/agents/{algorithm}/explanations", {
    params: { path: { algorithm: "a2c" }, query: { limit: 60 } },
  });
  const overview = api.useQuery("get", "/systematic/overview", undefined, { staleTime: 60_000 });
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
      <h1 className="panel-title m-0">
        <Explained text={page("Signals and explanations")}>Signals and explanations</Explained>
      </h1>
      <DriftBanner />
      <div className="signals-grid">
        <section className="panel stack">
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
            />
          </Loadable>
        </section>
        {current && explanations ? (
          <Detail
            signal={current}
            explanations={explanations}
            traded={overview.data?.ensemble_active ?? false}
          />
        ) : (
          <section className="panel">
            <PanelTitle>Decision detail</PanelTitle>
            <p className="muted m-0">
              Select a decision to inspect its SHAP attribution and features.
            </p>
          </section>
        )}
      </div>
      <h2 className="panel-title mt-2">Prediction outcomes</h2>
      <Outcomes />
      <DecisionsAndCounterfactuals />
    </div>
  );
}
