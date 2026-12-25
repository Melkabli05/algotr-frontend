import { Button, Callout, FormGroup, HTMLTable, InputGroup, Tag } from "@blueprintjs/core";
import type { ColDef } from "ag-grid-community";
import { useState } from "react";
import { api, detail } from "../../api/client";
import { useRegimeQuery } from "../../api/queries";
import type { components } from "../../api/schema";
import { percent, signedPercent, time } from "../../format";
import { normalizeSymbol } from "../../forms/validation";
import { useDark } from "../../shell/theme";
import { Th } from "../Explained";
import { Figure } from "../Figure";
import { Grid } from "../Grid";
import { Loadable } from "../Loadable";
import { RegimeProbBar } from "./DecisionDetail";

type Opportunity = components["schemas"]["Opportunity"];

const OPP_COLUMNS: ColDef<Opportunity>[] = [
  { field: "symbol", headerName: "Instrument", width: 100, filter: true },
  {
    field: "kind",
    headerName: "Opportunity",
    valueFormatter: (p) => String(p.value ?? "").replaceAll("_", " "),
    minWidth: 160,
  },
  {
    field: "direction",
    headerName: "Bias",
    valueFormatter: (p) => (p.value === 1 ? "Long" : p.value === -1 ? "Avoid" : "Neutral"),
    cellClass: (p) => (p.value === 1 ? "gain" : p.value === -1 ? "loss" : "muted"),
    width: 90,
  },
  {
    field: "score",
    headerName: "Strength",
    valueFormatter: (p) => percent(p.value, 0),
    cellClass: "num",
    width: 95,
  },
  {
    field: "z_score",
    headerName: "Z-score",
    valueFormatter: (p) => (p.value == null ? "—" : Number(p.value).toFixed(2)),
    cellClass: "num",
    width: 90,
  },
  {
    field: "confidence",
    headerName: "Confidence",
    valueFormatter: (p) => percent(p.value, 0),
    cellClass: "num",
    width: 105,
  },
  {
    field: "expected_holding_days",
    headerName: "Horizon",
    valueFormatter: (p) => `${p.value}d`,
    cellClass: "num",
    width: 85,
  },
  {
    field: "evidence",
    headerName: "Evidence",
    valueFormatter: (p) => (Array.isArray(p.value) ? p.value.join(" · ") : ""),
    flex: 2,
    minWidth: 220,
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

export function OpportunityScannerPanel({ onPickSymbol }: { onPickSymbol: (sym: string) => void }) {
  const dark = useDark();
  const snapshot = api.useQuery(
    "get",
    "/intelligence/opportunities/snapshot",
    { params: { query: { benchmark: "SPUS", top_k: 25 } } },
    { staleTime: 60_000, retry: false },
  );

  const data = snapshot.data;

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
        Select an opportunity to inspect its chart, data reliability, Shariah status, and evidence
        before evaluating a trade decision.
      </p>
      <Loadable
        query={snapshot}
        rows={4}
        isEmpty={(data?.opportunities ?? []).length === 0}
        empty="No anomalies detected across the catalog universe."
        emptyIcon="search"
      >
        <Grid
          rows={data?.opportunities ?? []}
          columns={OPP_COLUMNS}
          rowId={(row) => `${row.symbol}-${row.kind}`}
          onRow={(row) => onPickSymbol(row.symbol)}
          height={320}
          empty="No opportunities"
          dark={dark}
        />
      </Loadable>
    </section>
  );
}

export function CrossMarketAndEventsPanel({ activeSymbol }: { activeSymbol: string }) {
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
            <HTMLTable compact striped className="table-full num">
              <thead>
                <tr>
                  <Th>Pair</Th>
                  <Th className="right">20d</Th>
                  <Th className="right">60d</Th>
                  <Th className="right">Shift</Th>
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
