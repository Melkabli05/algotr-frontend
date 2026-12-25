import {
  Button,
  Callout,
  Drawer,
  FormGroup,
  HTMLTable,
  InputGroup,
  Position,
  Tag,
} from "@blueprintjs/core";
import type { ColDef } from "ag-grid-community";
import { useMemo, useState } from "react";
import { api, detail } from "../../api/client";
import { useDecisionsQuery, useRegimeQuery } from "../../api/queries";
import type { components } from "../../api/schema";
import { percent, signedPercent, time } from "../../format";
import { normalizeSymbol } from "../../forms/validation";
import { usePhone } from "../../shell/mobile";
import { themePalette } from "../../shell/palette";
import { useDark } from "../../shell/theme";
import { Chart } from "../Chart";
import { Th } from "../Explained";
import { Figure } from "../Figure";
import { Grid } from "../Grid";
import { Loadable } from "../Loadable";
import {
  DecisionDrawer,
  decisionActionMeta,
  EvaluateDecisionDialog,
  RegimeProbBar,
  type TradeDecision,
} from "./DecisionDetail";

type Opportunity = components["schemas"]["Opportunity"];

export interface EnrichedOpportunity extends Opportunity {
  regime: string;
  uncertainty: number;
  shariahStatus: string;
  riskSummary: string;
}

export function uncertaintyFromConfidence(confidence: number): number {
  return Math.max(0, Math.min(1, 1 - confidence));
}

const OPP_COLUMNS: ColDef<EnrichedOpportunity>[] = [
  { field: "symbol", headerName: "Instrument", width: 100, filter: true },
  {
    field: "kind",
    headerName: "Opportunity",
    valueFormatter: (p) => String(p.value ?? "").replaceAll("_", " "),
    minWidth: 150,
  },
  {
    field: "regime",
    headerName: "Regime",
    width: 110,
  },
  {
    field: "score",
    headerName: "Signal strength",
    valueFormatter: (p) => {
      const z = p.data?.z_score;
      return `${percent(p.value, 0)}${z != null ? ` (${z.toFixed(1)}σ)` : ""}`;
    },
    cellClass: (p) =>
      p.data?.direction === 1 ? "num gain" : p.data?.direction === -1 ? "num loss" : "num muted",
    minWidth: 135,
  },
  {
    field: "uncertainty",
    headerName: "Uncertainty",
    valueFormatter: (p) => percent(p.value, 0),
    cellClass: "num",
    width: 105,
  },
  {
    field: "shariahStatus",
    headerName: "Shariah",
    cellClass: (p) =>
      p.value === "Compliant" ? "gain" : p.value === "Not compliant" ? "loss" : "muted",
    width: 115,
  },
  {
    field: "riskSummary",
    headerName: "Risk",
    cellClass: "num",
    width: 115,
  },
  {
    field: "evidence",
    headerName: "Evidence",
    valueFormatter: (p) => (Array.isArray(p.value) ? p.value.join(" · ") : ""),
    flex: 2,
    minWidth: 200,
  },
];

export function RegimeAndReliabilityStrip({ symbol }: { symbol: string }) {
  const regime = useRegimeQuery(symbol);
  const reliability = api.useQuery(
    "get",
    "/data-quality/reliability/{symbol}",
    { params: { path: { symbol } } },
    { enabled: Boolean(symbol), staleTime: 60_000, retry: false },
  );

  return (
    <section className="panel stack-xs" aria-label="Market regime and reliability">
      <div className="panel-head">
        <div className="row">
          <h2 className="panel-title m-0">Regime & data reliability · {symbol}</h2>
          {regime.data ? (
            <Tag minimal round>
              {regime.data.dominant_regime} · {regime.data.volatility_state} vol
            </Tag>
          ) : null}
        </div>
        {reliability.data ? (
          <Tag minimal round intent={reliability.data.tradable ? "success" : "danger"}>
            Data {reliability.data.score.toFixed(0)}/100 ·{" "}
            {reliability.data.tradable ? "Tradable" : "Blocked"}
          </Tag>
        ) : null}
      </div>
      {regime.data ? (
        <div className="stack-xs">
          <div className="strip">
            <Figure label="As of" value={regime.data.as_of} />
            <Figure label="Annual vol" value={percent(regime.data.annual_volatility, 1)} />
            <Figure
              label="Vol percentile"
              value={`${Math.round(regime.data.volatility_percentile * 100)}th`}
            />
            <Figure label="Trend strength" value={regime.data.trend_strength.toFixed(2)} />
            <Figure label="Uncertainty" value={percent(regime.data.uncertainty, 0)} />
          </div>
          <RegimeProbBar regime={regime.data} />
        </div>
      ) : (
        <p className="muted m-0">Regime classification unavailable for {symbol}.</p>
      )}
    </section>
  );
}

function OpportunityDrawer({
  opportunity,
  onClose,
  onFocusChart,
}: {
  opportunity: EnrichedOpportunity | null;
  onClose: () => void;
  onFocusChart: (sym: string) => void;
}) {
  const phone = usePhone();
  const sym = opportunity?.symbol ?? "";
  const enabled = Boolean(opportunity);
  const [evalOpen, setEvalOpen] = useState(false);
  const [decisionOpen, setDecisionOpen] = useState<TradeDecision | null>(null);

  const reliability = api.useQuery(
    "get",
    "/data-quality/reliability/{symbol}",
    { params: { path: { symbol: sym } } },
    { enabled, staleTime: 60_000, retry: false },
  );
  const screen = api.useQuery(
    "get",
    "/compliance/screen/{symbol}",
    { params: { path: { symbol: sym } } },
    { enabled, staleTime: 60_000, retry: false },
  );
  const decisions = useDecisionsQuery(50, enabled);
  const matchingDecision = useMemo(() => {
    if (!sym) return null;
    const clean = sym.replace("/", "").toUpperCase();
    return (
      (decisions.data ?? []).find((d) => d.instrument.replace("/", "").toUpperCase() === clean) ??
      null
    );
  }, [decisions.data, sym]);
  const meta = matchingDecision ? decisionActionMeta(matchingDecision.action) : null;

  return (
    <Drawer
      className="m3-side-sheet"
      isOpen={enabled}
      onClose={onClose}
      position={Position.RIGHT}
      size={phone ? "100%" : "480px"}
      title={opportunity ? `Opportunity · ${opportunity.symbol}` : "Opportunity"}
      icon="search-template"
    >
      {opportunity ? (
        <div className="drawer-pad stack">
          <div className="inline-actions">
            <Button
              small
              outlined
              icon="timeline-line-chart"
              onClick={() => {
                onFocusChart(opportunity.symbol);
                onClose();
              }}
            >
              Focus in chart
            </Button>
            <Button small intent="primary" icon="shield" onClick={() => setEvalOpen(true)}>
              Evaluate decision
            </Button>
          </div>
          <p className="muted m-0">
            Discovery, decision approval, and order execution remain separate steps. Use Evaluate
            decision to run risk, data-reliability, and Shariah checks before any ticket action.
          </p>

          <section className="m3-sub-card stack-xs">
            <div className="strip">
              <Figure label="Kind" value={opportunity.kind.replaceAll("_", " ")} />
              <Figure
                label="Bias"
                value={
                  opportunity.direction === 1
                    ? "Long"
                    : opportunity.direction === -1
                      ? "Avoid"
                      : "Neutral"
                }
              />
              <Figure label="Strength" value={percent(opportunity.score, 0)} />
              <Figure label="Uncertainty" value={percent(opportunity.uncertainty, 0)} />
              <Figure label="Horizon" value={`${opportunity.expected_holding_days}d`} />
              <Figure label="Ann. vol" value={percent(opportunity.annual_volatility, 1)} />
            </div>
            <ul className="m-0 pl-4">
              {opportunity.evidence.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </section>

          <section className="m3-sub-card stack-xs">
            <div className="panel-head">
              <h3 className="panel-title m-0">Data reliability</h3>
              {reliability.data ? (
                <Tag minimal round intent={reliability.data.tradable ? "success" : "danger"}>
                  {reliability.data.score.toFixed(0)}/100 ·{" "}
                  {reliability.data.tradable ? "Tradable" : "Blocked"}
                </Tag>
              ) : null}
            </div>
            {reliability.data ? (
              <span className="muted num">
                Missing {reliability.data.missing_sessions} · Stale{" "}
                {reliability.data.stale_sessions} · Dups {reliability.data.duplicate_timestamps} ·
                Anomalies {reliability.data.anomalies}
              </span>
            ) : (
              <span className="muted">Reliability score unavailable.</span>
            )}
          </section>

          <section className="m3-sub-card stack-xs">
            <div className="panel-head">
              <h3 className="panel-title m-0">Shariah screening</h3>
              {screen.data ? (
                <Tag minimal round intent={screen.data.allowed ? "success" : "danger"}>
                  {screen.data.allowed ? "Compliant" : "Not compliant"}
                </Tag>
              ) : null}
            </div>
            <span className="muted">{screen.data?.reason ?? "Screening status unavailable."}</span>
          </section>

          {matchingDecision && meta ? (
            <section className="m3-sub-card stack-xs">
              <div className="panel-head">
                <div className="row">
                  <strong style={{ fontSize: 12.5 }}>Latest decision</strong>
                  <Tag minimal round intent={meta.intent} icon={meta.icon}>
                    {meta.label}
                  </Tag>
                </div>
                <Button
                  small
                  minimal
                  icon="shield"
                  onClick={() => setDecisionOpen(matchingDecision)}
                >
                  Inspect
                </Button>
              </div>
              <span className="muted num">
                {matchingDecision.strategy} · {matchingDecision.as_of}
              </span>
            </section>
          ) : null}
        </div>
      ) : null}
      <EvaluateDecisionDialog
        isOpen={evalOpen}
        onClose={() => setEvalOpen(false)}
        initialSymbol={sym || "SPUS"}
      />
      <DecisionDrawer decision={decisionOpen} onClose={() => setDecisionOpen(null)} />
    </Drawer>
  );
}

export function OpportunityScannerPanel({ onPickSymbol }: { onPickSymbol: (sym: string) => void }) {
  const dark = useDark();
  const [selected, setSelected] = useState<EnrichedOpportunity | null>(null);
  const snapshot = api.useQuery(
    "get",
    "/intelligence/opportunities/snapshot",
    { params: { query: { benchmark: "SPUS", top_k: 25 } } },
    { staleTime: 60_000, retry: false },
  );
  const universe = api.useQuery("get", "/compliance/universe", undefined, { staleTime: 300_000 });
  const benchRegime = useRegimeQuery("SPUS");

  const data = snapshot.data;
  const rows = useMemo<EnrichedOpportunity[]>(() => {
    const compMap = new Map(
      (universe.data ?? []).map((item) => [
        item.symbol.replace("/", "").toUpperCase(),
        item.allowed ? "Compliant" : "Not compliant",
      ]),
    );
    const regimeLabel = benchRegime.data ? `${benchRegime.data.dominant_regime}` : "—";
    return (data?.opportunities ?? []).map((opp) => {
      const key = opp.symbol.replace("/", "").toUpperCase();
      return {
        ...opp,
        regime: regimeLabel,
        uncertainty: uncertaintyFromConfidence(opp.confidence),
        shariahStatus: compMap.get(key) ?? "Unscreened",
        riskSummary: `${percent(opp.annual_volatility, 0)} vol · ${opp.expected_holding_days}d`,
      };
    });
  }, [data?.opportunities, universe.data, benchRegime.data]);

  return (
    <section className="panel stack-sm">
      <div className="panel-head">
        <div className="row">
          <h2 className="panel-title m-0">Market opportunity scanner</h2>
          {data?.data_as_of ? (
            <Tag minimal round className="num">
              as of {data.data_as_of}
            </Tag>
          ) : null}
        </div>
        <div className="inline-actions">
          {data?.generated_at ? (
            <span className="muted num">scanned {time(data.generated_at)}</span>
          ) : null}
          <Button
            small
            icon="refresh"
            loading={snapshot.isFetching}
            onClick={() => void snapshot.refetch()}
          >
            Rescan
          </Button>
        </div>
      </div>
      <p className="muted m-0">
        Select an opportunity to open contextual evidence, data reliability, Shariah status, and
        decision evaluation.
      </p>
      <Loadable
        query={snapshot}
        rows={4}
        isEmpty={rows.length === 0}
        empty="No anomalies detected across the catalog universe."
        emptyIcon="search"
      >
        <Grid
          rows={rows}
          columns={OPP_COLUMNS}
          rowId={(row) => `${row.symbol}-${row.kind}`}
          onRow={(row) => setSelected(row)}
          height={320}
          empty="No opportunities"
          dark={dark}
        />
      </Loadable>
      <OpportunityDrawer
        opportunity={selected}
        onClose={() => setSelected(null)}
        onFocusChart={onPickSymbol}
      />
    </section>
  );
}

export function CrossMarketAndEventsPanel({ activeSymbol }: { activeSymbol: string }) {
  const dark = useDark();
  const colors = themePalette(dark);
  const [symbolsRaw, setSymbolsRaw] = useState("SPUS, HLAL, UMMA, SPSK, BTC/USD");
  const [eventDatesRaw, setEventDatesRaw] = useState("2025-01-15, 2025-04-15, 2025-07-15");

  const cross = api.useMutation("post", "/intelligence/cross-market");
  const eventStudy = api.useMutation("post", "/intelligence/events");

  const runCross = () => {
    const symbols = symbolsRaw
      .split(",")
      .map((s) => normalizeSymbol(s))
      .filter(Boolean);
    if (symbols.length < 2) return;
    cross.mutate({ body: { symbols } });
  };

  const runEvents = () => {
    const event_dates = eventDatesRaw
      .split(",")
      .map((s) => s.trim())
      .filter((s) => /^\d{4}-\d{2}-\d{2}$/.test(s));
    if (event_dates.length === 0) return;
    eventStudy.mutate({
      body: {
        symbol: activeSymbol,
        benchmark: "SPUS",
        event_dates,
        estimation_window: 60,
        pre_window: 1,
        post_window: 5,
      },
    });
  };

  const momentumEntries = cross.data ? Object.entries(cross.data.momentum_20d) : [];

  return (
    <div className="grid-2">
      <section className="panel stack-sm">
        <div className="panel-head">
          <h2 className="panel-title m-0">Cross-market intelligence</h2>
          <Tag minimal round>
            On-demand
          </Tag>
        </div>
        <div className="row">
          <InputGroup
            className="grow"
            value={symbolsRaw}
            onValueChange={setSymbolsRaw}
            aria-label="Cross-market symbols"
          />
          <Button small intent="primary" icon="play" loading={cross.isPending} onClick={runCross}>
            Analyze
          </Button>
        </div>
        {cross.isError ? (
          <Callout intent="danger" compact>
            {detail(cross.error)}
          </Callout>
        ) : null}
        {cross.data ? (
          <div className="stack-xs">
            <div className="strip">
              <Figure label="Risk regime" value={cross.data.risk_regime.replaceAll("_", " ")} />
              <Figure label="20d avg corr" value={cross.data.avg_corr_20d.toFixed(2)} />
              <Figure label="60d avg corr" value={cross.data.avg_corr_60d.toFixed(2)} />
              <Figure
                label="Stress"
                value={cross.data.correlation_stress ? "Elevated" : "Normal"}
                tone={cross.data.correlation_stress ? "loss" : "flat"}
              />
            </div>
            {momentumEntries.length > 0 ? (
              <Chart
                label="20-day cross-market momentum"
                height={Math.max(140, 36 + momentumEntries.length * 28)}
                option={{
                  tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
                  xAxis: {
                    type: "value",
                    axisLabel: { formatter: (v: number) => `${(v * 100).toFixed(0)}%` },
                  },
                  yAxis: {
                    type: "category",
                    data: momentumEntries.map(([sym]) => sym),
                  },
                  series: [
                    {
                      type: "bar",
                      data: momentumEntries.map(([, val]) => ({
                        value: val,
                        itemStyle: { color: val >= 0 ? colors.gain : colors.loss },
                      })),
                    },
                  ],
                }}
              />
            ) : null}
            <HTMLTable compact striped className="table-full num">
              <thead>
                <tr>
                  <Th>Pair</Th>
                  <Th className="right">20d</Th>
                  <Th className="right">60d</Th>
                  <Th className="right">Shift</Th>
                  <Th className="right">1d lead-lag</Th>
                </tr>
              </thead>
              <tbody>
                {cross.data.pairs.slice(0, 6).map((p) => (
                  <tr key={`${p.asset_a}-${p.asset_b}`}>
                    <td>
                      {p.asset_a} / {p.asset_b}
                    </td>
                    <td className="right">{p.corr_20d.toFixed(2)}</td>
                    <td className="right">{p.corr_60d.toFixed(2)}</td>
                    <td className="right">{(p.corr_20d - p.corr_60d).toFixed(2)}</td>
                    <td className="right">{p.lead_lag_1d_corr.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </HTMLTable>
          </div>
        ) : null}
      </section>

      <section className="panel stack-sm">
        <div className="panel-head">
          <h2 className="panel-title m-0">Event study · {activeSymbol}</h2>
          <Tag minimal round>
            MacKinlay (1997)
          </Tag>
        </div>
        <FormGroup
          label="Event dates (YYYY-MM-DD, comma-separated)"
          labelFor="ev-dates"
          className="m-0"
        >
          <div className="row">
            <InputGroup
              id="ev-dates"
              className="grow"
              value={eventDatesRaw}
              onValueChange={setEventDatesRaw}
            />
            <Button
              small
              intent="primary"
              icon="play"
              loading={eventStudy.isPending}
              onClick={runEvents}
            >
              Study
            </Button>
          </div>
        </FormGroup>
        {eventStudy.isError ? (
          <Callout intent="danger" compact>
            {detail(eventStudy.error)}
          </Callout>
        ) : null}
        {eventStudy.data ? (
          <div className="m3-stat-grid">
            <Figure label="Events" value={eventStudy.data.event_count} />
            <Figure label="Mean CAR" value={signedPercent(eventStudy.data.mean_car, 2)} />
            <Figure label="t-stat" value={eventStudy.data.t_stat.toFixed(2)} />
            <Figure label="p-value" value={eventStudy.data.p_value.toFixed(3)} />
            <Figure label="Hit rate" value={percent(eventStudy.data.hit_rate, 0)} />
            <Figure
              label="Predictive?"
              value={eventStudy.data.predictive ? "Yes" : "No"}
              tone={eventStudy.data.predictive ? "gain" : "flat"}
            />
          </div>
        ) : null}
      </section>
    </div>
  );
}
