import {
  Button,
  Callout,
  FormGroup,
  HTMLSelect,
  HTMLTable,
  InputGroup,
  Tag,
} from "@blueprintjs/core";
import type { ColDef } from "ag-grid-community";
import { useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router";
import { api, detail } from "../api/client";
import { useRegimeQuery, useScannerReviewQuery } from "../api/queries";
import type { components } from "../api/schema";
import { ChartCard } from "../components/ChartCard";
import { RuleLine, TradesLine } from "../components/chart/OverlayLine";
import { RuleTrades } from "../components/chart/RuleTrades";
import { dayMs, fillMarkers, traceCandles, traceMarkers } from "../components/chart/sources";
import { Explained } from "../components/Explained";
import { Figure } from "../components/Figure";
import { Grid } from "../components/Grid";
import { RegimeProbBar } from "../components/intelligence/DecisionDetail";
import {
  CrossMarketAndEventsPanel,
  OpportunityScannerPanel,
  RegimeAndReliabilityStrip,
} from "../components/intelligence/MarketIntelligencePanels";
import { Loadable } from "../components/Loadable";
import { barStart } from "../components/liveBars";
import { PageHeader } from "../components/PageHeader";
import { type Focus, PriceChart } from "../components/PriceChart";
import { SectionCard } from "../components/SectionCard";
import { StateView } from "../components/StateView";
import { StatusBadge } from "../components/StatusBadge";
import { money, percent, signedPercent, time } from "../format";
import { normalizeSymbol } from "../forms/validation";
import { focusSymbol, useFocusedSymbol } from "../shell/commands";
import { usePhone } from "../shell/mobile";
import { usePref } from "../shell/prefs";
import { useSymbolDrawer } from "../shell/symbolDrawer";
import { useDark } from "../shell/theme";
import { useTicket } from "../shell/ticket";
import { useStream } from "../stream/store";

type Candidate = components["schemas"]["Candidate"];
type Coin = components["schemas"]["CryptoRow"];
type Timeframe = "1Min" | "5Min" | "15Min" | "1Hour" | "1Day";

const LIMITS: Record<Timeframe, number> = {
  "1Day": 500,
  "1Hour": 600,
  "15Min": 520,
  "5Min": 780,
  "1Min": 1000,
};

const CANDIDATES: ColDef<Candidate>[] = [
  { field: "rank", headerName: "#", width: 60, cellClass: "num" },
  { field: "symbol", headerName: "Symbol", width: 90, filter: true },
  { field: "name", headerName: "Name", flex: 2 },
  {
    field: "score",
    headerName: "Score",
    valueFormatter: (p) => p.value?.toFixed(2),
    cellClass: "num",
  },
  {
    field: "mom_12_1",
    headerName: "12-1 mo",
    valueFormatter: (p) => signedPercent(p.value, 1),
    cellClass: "num",
  },
  {
    field: "mom_6_1",
    headerName: "6-1 mo",
    valueFormatter: (p) => signedPercent(p.value, 1),
    cellClass: "num",
  },
  { field: "price", headerName: "Price", valueFormatter: (p) => money(p.value), cellClass: "num" },
  {
    field: "picked",
    headerName: "Picked",
    filter: true,
    width: 110,
    cellRenderer: (p: { value?: boolean }) =>
      p.value ? (
        <StatusBadge kind="decision" value="authorized" label="Picked" compact />
      ) : (
        <span className="muted">—</span>
      ),
  },
];

const COINS: ColDef<Coin>[] = [
  { field: "rank", headerName: "#", width: 60, cellClass: "num" },
  { field: "coin", headerName: "Coin", width: 100 },
  { field: "price", headerName: "Price", valueFormatter: (p) => money(p.value), cellClass: "num" },
  {
    field: "week",
    headerName: "Week",
    valueFormatter: (p) => signedPercent(p.value, 1),
    cellClass: "num",
  },
  {
    field: "month",
    headerName: "Month",
    valueFormatter: (p) => signedPercent(p.value, 1),
    cellClass: "num",
  },
  {
    field: "quarter",
    headerName: "Quarter",
    valueFormatter: (p) => signedPercent(p.value, 1),
    cellClass: "num",
  },
  {
    field: "trend",
    headerName: "Vs 200-day",
    valueFormatter: (p) => signedPercent(p.value, 1),
    cellClass: "num",
  },
  {
    field: "above",
    headerName: "Trend",
    width: 130,
    cellRenderer: (p: { value?: boolean; data?: Coin }) =>
      p.value ? (
        <StatusBadge kind="risk" value="normal" label={`${p.data?.days ?? 0}d above`} compact />
      ) : (
        <StatusBadge kind="risk" value="warn" label="Below 200d" compact />
      ),
  },
];

function Watchlist({ chosen, onPick }: { chosen: string; onPick: (symbol: string) => void }) {
  const symbols = api.useQuery("get", "/stream/symbols", undefined, { staleTime: 300_000 });
  const { quotes } = useStream();
  const list = symbols.data ?? [];
  return (
    <section className="watchlist-strip" aria-label="Watchlist">
      <span className="watchlist-strip-label">
        <Explained>Watchlist</Explained>
      </span>
      <div className="watchlist-list">
        {symbols.isLoading ? (
          <span className="muted caption">Loading…</span>
        ) : symbols.isError ? (
          <span className="muted caption">Watchlist unavailable</span>
        ) : list.length === 0 ? (
          <span className="muted caption">No watchlist symbols</span>
        ) : (
          list.map((symbol) => {
            const quote = quotes[symbol];
            const mid = quote ? (quote.bid_price + quote.ask_price) / 2 : null;
            const active = symbol === chosen;
            return (
              <button
                key={symbol}
                type="button"
                className={`watchlist-row-btn num${active ? " chosen" : ""}`}
                aria-pressed={active}
                onClick={() => onPick(symbol)}
              >
                <span className="watchlist-sym">{symbol}</span>
                <span className="watchlist-price">{money(mid)}</span>
              </button>
            );
          })
        )}
      </div>
    </section>
  );
}

function RegimeAndTailRiskPanel({ symbol }: { symbol: string }) {
  const [benchmark, setBenchmark] = useState("SPUS");
  const regime = useRegimeQuery(symbol);
  const tailRisk = api.useMutation("post", "/intelligence/tail-risk");
  const { reset: resetTailRisk } = tailRisk;

  useEffect(() => {
    if (symbol) {
      resetTailRisk();
    }
  }, [symbol, resetTailRisk]);

  const runTailRisk = () => {
    if (!symbol) return;
    tailRisk.mutate({
      body: {
        symbol,
        benchmark: normalizeSymbol(benchmark) || "SPUS",
        threshold_quantile: 0.9,
        tail_quantile: 0.05,
      },
    });
  };

  const regimeVolState = regime.data?.volatility_state;
  const regimeVolBadge =
    regimeVolState === "stressed"
      ? "critical"
      : regimeVolState === "normal" || regimeVolState === "low"
        ? "normal"
        : "warn";

  return (
    <SectionCard
      id="markets-regime-tail-risk"
      title={`Regime & tail risk · ${symbol}`}
      onDemand
      badge={
        <>
          <StatusBadge kind="dataNature" value="forecast" compact />
          <StatusBadge kind="dataNature" value="simulated" label="EVT & Copula" compact />
        </>
      }
      actions={
        <div className="inline-actions">
          <FormGroup label="Benchmark" labelFor="tail-benchmark" inline className="m-0">
            <HTMLSelect
              id="tail-benchmark"
              value={benchmark}
              onChange={(e) => setBenchmark(e.currentTarget.value)}
              options={[
                { value: "SPUS", label: "SPUS" },
                { value: "HLAL", label: "HLAL" },
                { value: "UMMA", label: "UMMA" },
                { value: "SPSK", label: "SPSK" },
              ]}
            />
          </FormGroup>
          <Button
            small
            intent="primary"
            icon="lab-test"
            loading={tailRisk.isPending}
            onClick={runTailRisk}
          >
            Compute tail risk
          </Button>
        </div>
      }
    >
      <div className="grid-2">
        <div className="m3-sub-card stack-xs">
          <div className="panel-head">
            <strong style={{ fontSize: 12.5 }}>HMM / GARCH Regime &amp; Realized Volatility</strong>
            {regime.data ? (
              <StatusBadge
                kind="risk"
                value={regimeVolBadge}
                label={`${regime.data.dominant_regime} · ${regime.data.volatility_state} vol`}
                compact
              />
            ) : null}
          </div>
          {regime.isLoading ? (
            <StateView state="loading" rows={2} title="Loading market regime" />
          ) : regime.isError ? (
            <StateView
              state="unavailable"
              message={`Regime & realized volatility unavailable for ${symbol}.`}
              onRetry={() => regime.refetch()}
            />
          ) : regime.data ? (
            <div className="stack-xs">
              <div className="strip">
                <Figure label="Annualized vol" value={percent(regime.data.annual_volatility, 1)} />
                <Figure
                  label="Vol percentile"
                  value={`${Math.round(regime.data.volatility_percentile * 100)}th`}
                />
                <Figure label="Trend strength" value={regime.data.trend_strength.toFixed(2)} />
                <Figure label="Model uncertainty" value={percent(regime.data.uncertainty, 0)} />
              </div>
              <RegimeProbBar regime={regime.data} />
            </div>
          ) : (
            <StateView
              state="empty"
              icon="predictive-analysis"
              message={`No regime estimate available for ${symbol}.`}
            />
          )}
        </div>

        <div className="m3-sub-card stack-xs">
          <div className="panel-head">
            <strong style={{ fontSize: 12.5 }}>
              Extreme Value (POT/GPD) &amp; Student-t Tail Dependence
            </strong>
          </div>
          {tailRisk.isError ? (
            <Callout intent="danger" compact>
              {detail(tailRisk.error)}
            </Callout>
          ) : null}
          {tailRisk.isPending ? (
            <StateView state="loading" rows={2} title="Estimating EVT tail risk and copula" />
          ) : tailRisk.data ? (
            <div className="stack-xs">
              <div className="m3-stat-grid">
                <Figure
                  label="VaR 99% / 99.5%"
                  value={`${percent(tailRisk.data.evt.var_99, 2)} / ${percent(tailRisk.data.evt.var_995, 2)}`}
                />
                <Figure
                  label="ES 99% / 99.5%"
                  value={
                    tailRisk.data.evt.expected_shortfall_valid
                      ? `${percent(tailRisk.data.evt.expected_shortfall_99, 2)} / ${percent(tailRisk.data.evt.expected_shortfall_995, 2)}`
                      : "Not valid"
                  }
                />
                <Figure
                  label="GPD shape ξ / scale β"
                  value={`${tailRisk.data.evt.shape_xi.toFixed(3)} / ${tailRisk.data.evt.scale_beta.toFixed(4)}`}
                  note={`${tailRisk.data.evt.exceedances} exceedances / ${tailRisk.data.evt.total_observations} obs`}
                />
                <Figure
                  label="Student-t lower tail"
                  value={percent(tailRisk.data.dependence.student_t_lower_tail, 1)}
                  note={`df ${tailRisk.data.dependence.student_t_df.toFixed(1)} · emp ${percent(tailRisk.data.dependence.empirical_lower_tail, 1)}`}
                />
                <Figure
                  label={`Corr vs ${tailRisk.data.benchmark}`}
                  value={tailRisk.data.dependence.linear_corr.toFixed(2)}
                  note={`Spearman ${tailRisk.data.dependence.spearman_rho.toFixed(2)}`}
                />
                <Figure
                  label="Tail index"
                  value={
                    tailRisk.data.evt.tail_index != null
                      ? tailRisk.data.evt.tail_index.toFixed(2)
                      : "—"
                  }
                />
              </div>
            </div>
          ) : (
            <StateView
              state="empty"
              icon="lab-test"
              message={`Run Compute tail risk for ${symbol} vs ${benchmark} (EVT POT/GPD & Student-t).`}
            />
          )}
        </div>
      </div>
    </SectionCard>
  );
}

function SymbolNews({ symbol }: { symbol: string }) {
  const stock = !symbol.includes("/");
  const verdict = api.useQuery(
    "get",
    "/scanner/symbol/{symbol}",
    { params: { path: { symbol } } },
    { enabled: stock, retry: false },
  );
  const news = api.useQuery(
    "get",
    "/scanner/news/{symbol}",
    { params: { path: { symbol } } },
    { enabled: stock, retry: false },
  );
  if (!stock) return null;
  const reasons = verdict.data?.reasons ?? [];
  const headlines = news.data?.headlines ?? [];
  return (
    <div className="settings-grid">
      <SectionCard
        id="markets-scanner-verdict"
        title="Scanner verdict"
        badge={
          verdict.data ? (
            <StatusBadge
              kind="shariah"
              value={verdict.data.verdict === "eligible" ? "compliant" : "watch"}
              label={verdict.data.verdict}
              compact
            />
          ) : null
        }
      >
        <Loadable
          query={verdict}
          rows={3}
          isEmpty={reasons.length === 0}
          empty="No scanner verdict for this symbol"
          emptyIcon="endorsed"
        >
          <HTMLTable compact className="table-full">
            <tbody>
              {reasons.map((reason) => (
                <tr key={reason.check}>
                  <td>{reason.check}</td>
                  <td>
                    <StatusBadge
                      kind="risk"
                      value={reason.passed ? "normal" : "critical"}
                      label={reason.passed ? "Pass" : "Fail"}
                      compact
                    />
                  </td>
                  <td className="muted">{reason.detail}</td>
                </tr>
              ))}
            </tbody>
          </HTMLTable>
        </Loadable>
      </SectionCard>
      <SectionCard id="markets-headlines" title="Headlines">
        <Loadable
          query={news}
          rows={3}
          isEmpty={headlines.length === 0}
          empty="No headlines for this symbol"
          emptyIcon="document"
        >
          <HTMLTable compact className="table-full">
            <tbody>
              {headlines.slice(0, 10).map((item) => {
                const score = item.sentiment?.score;
                return (
                  <tr key={item.id}>
                    <td className="num muted nowrap">{time(item.time)}</td>
                    <td>
                      <a href={item.url ?? undefined} target="_blank" rel="noreferrer">
                        {item.headline}
                      </a>
                    </td>
                    <td
                      className={`num ${score == null ? "muted" : score > 0 ? "gain" : score < 0 ? "loss" : "muted"}`}
                    >
                      {score == null ? "" : score.toFixed(2)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </HTMLTable>
        </Loadable>
      </SectionCard>
    </div>
  );
}

export function Markets() {
  const dark = useDark();
  const phone = usePhone();
  const ticket = useTicket();
  const openSymbol = useSymbolDrawer();
  const stream = useStream();
  const asked = (useLocation().state as { symbol?: string } | null)?.symbol;
  const focused = useFocusedSymbol();
  const [symbol, setSymbol] = useState(asked ?? focused);
  const [typed, setTyped] = useState(asked ?? focused);
  useEffect(() => {
    if (asked) {
      setSymbol(asked);
      setTyped(asked);
    }
  }, [asked]);
  useEffect(() => focusSymbol(symbol), [symbol]);
  const [frame, setFrame] = usePref<Timeframe>("markets-timeframe", "1Day");
  const limit = LIMITS[frame];
  const [source, setSource] = useState("none");
  const [focus, setFocus] = useState<Focus | null>(null);
  const [years, setYears] = useState(3);
  const catalog = api.useQuery("get", "/systematic/strategies", undefined, {
    staleTime: Number.POSITIVE_INFINITY,
  });
  const rules = (catalog.data ?? []).filter((spec) => spec.universe.includes(symbol));
  const ruleName = source.startsWith("rule:") ? source.slice(5) : null;
  const rule = rules.find((spec) => spec.name === ruleName) ?? null;
  useEffect(() => {
    if (source.startsWith("rule:") && catalog.data && !rule) setSource("none");
  }, [source, catalog.data, rule]);
  useEffect(() => {
    if (rule) setFrame("1Day");
  }, [rule, setFrame]);
  const bars = api.useQuery(
    "get",
    "/market/bars",
    { params: { query: { symbol, timeframe: frame, limit } } },
    { retry: false },
  );
  const streamed = api.useQuery("get", "/stream/symbols", undefined, { staleTime: 300_000 });
  const streaming =
    rule == null &&
    stream.connected &&
    ((streamed.data ?? []).includes(symbol) ||
      Boolean(stream.trades[symbol] || stream.quotes[symbol]));
  const recent = api.useQuery(
    "get",
    "/market/bars",
    { params: { query: { symbol, timeframe: frame, limit: 3 } } },
    { retry: false, refetchInterval: streaming ? 15_000 : 5_000 },
  );
  const scan = api.useQuery("get", "/scanner/latest", undefined, { staleTime: 300_000 });
  const review = useScannerReviewQuery();
  const coins = api.useQuery("get", "/scanner/crypto", undefined, { staleTime: 300_000 });
  const trace = api.useQuery(
    "get",
    "/systematic/strategies/{name}/trace",
    {
      params: {
        path: { name: (rule?.name ?? "btc-trend-200") as never },
        query: { symbol, years },
      },
    },
    { enabled: rule != null, retry: false, staleTime: 300_000 },
  );
  const traced = rule ? trace.data : undefined;
  const trading = source === "trades";
  const fills = api.useQuery(
    "get",
    "/ledger/fills",
    { params: { query: { symbol, days: 365, limit: 500 } } },
    { enabled: trading, retry: false, staleTime: 60_000 },
  );
  const closed = api.useQuery(
    "get",
    "/ledger/realized",
    { params: { query: { symbol, days: 365 } } },
    { enabled: trading, retry: false, staleTime: 60_000 },
  );
  const costs = api.useQuery(
    "get",
    "/tca",
    { params: { query: { days: 90 } } },
    { enabled: trading, retry: false, staleTime: 600_000 },
  );
  const ruleView = useMemo(
    () => (traced ? { lines: traced.lines, values: traced.values } : null),
    [traced],
  );
  const series = useMemo(
    () => (traced ? traceCandles(traced) : (bars.data ?? [])),
    [traced, bars.data],
  );
  const markers = useMemo(() => {
    if (traced) return traceMarkers(traced);
    if (!trading) return [];
    const crypto = symbol.includes("/");
    return fillMarkers(fills.data ?? [], closed.data?.rows ?? [], costs.data?.trades ?? [], (ms) =>
      barStart(ms, frame, crypto),
    );
  }, [traced, trading, fills.data, closed.data, costs.data, symbol, frame]);
  const first = series[0]?.close;
  const traded = stream.trades[symbol]?.price;
  const last =
    (streaming ? traded : undefined) ?? recent.data?.at(-1)?.close ?? series.at(-1)?.close;
  const funnel = scan.data?.funnel;
  const pick = (next: string) => {
    setSymbol(next);
    setTyped(next);
  };
  return (
    <div className="stack">
      <PageHeader
        title="Markets"
        glossaryKey="Markets"
        info="Market explorer, opportunity scanner, HMM/GARCH regime & EVT tail risk, cross-market intelligence, and Shariah universe."
        badges={
          <>
            <StatusBadge
              kind="connectivity"
              value={stream.connected ? "connected" : "offline"}
              label={stream.connected ? "Stream live" : "Stream offline"}
              compact
            />
            <StatusBadge
              kind="dataNature"
              value={rule ? "simulated" : streaming ? "live" : "historical"}
              compact
            />
            <Tag minimal round className="num">
              {symbol}
            </Tag>
          </>
        }
        actions={
          <>
            <Button small outlined icon="info-sign" onClick={() => openSymbol(symbol)}>
              Inspect {symbol}
            </Button>
            {!phone ? (
              <>
                <Button
                  small
                  intent="success"
                  icon="arrow-up"
                  onClick={() => ticket({ symbol, side: "buy" })}
                >
                  Buy
                </Button>
                <Button
                  small
                  intent="danger"
                  icon="arrow-down"
                  onClick={() => ticket({ symbol, side: "sell" })}
                >
                  Sell
                </Button>
              </>
            ) : (
              <StatusBadge kind="mode" value="manual" label="Monitoring only on mobile" compact />
            )}
          </>
        }
      />

      {phone ? (
        <Callout intent="primary" icon="mobile-phone" compact>
          Mobile view is monitoring-first. Order submission is restricted to desktop viewports.
        </Callout>
      ) : null}

      <RegimeAndReliabilityStrip symbol={symbol} />
      <OpportunityScannerPanel onPickSymbol={pick} />

      <div className="markets">
        <Watchlist chosen={symbol} onPick={pick} />
        <ChartCard
          id="markets-price-chart"
          title={`${symbol} price & overlays`}
          dataNature={rule ? "simulated" : streaming ? "live" : "historical"}
          controls={
            <div className="row">
              <form
                className="row"
                onSubmit={(event) => {
                  event.preventDefault();
                  const clean = normalizeSymbol(typed);
                  if (clean) {
                    setSymbol(clean);
                    setTyped(clean);
                  }
                }}
              >
                <InputGroup
                  small
                  leftIcon="search"
                  placeholder="Symbol (e.g. SPUS, BTC/USD)"
                  aria-label="Symbol"
                  value={typed}
                  onValueChange={setTyped}
                  className="field-sm"
                />
              </form>
              <Button small outlined icon="info-sign" onClick={() => openSymbol(symbol)}>
                Inspect
              </Button>
              {!phone ? (
                <>
                  <Button small intent="success" onClick={() => ticket({ symbol, side: "buy" })}>
                    Buy
                  </Button>
                  <Button small intent="danger" onClick={() => ticket({ symbol, side: "sell" })}>
                    Sell
                  </Button>
                </>
              ) : null}
            </div>
          }
        >
          <div className="strip">
            <Figure lead label={symbol} value={money(last)} />
            <Figure
              label="Over the chart"
              value={first && last ? signedPercent(last / first - 1) : "—"}
            />
          </div>
          {rule ? (
            <RuleLine
              title={rule.title}
              trace={traced}
              loading={trace.isPending}
              years={years}
              onYears={setYears}
              onExit={() => setSource("none")}
            />
          ) : null}
          {trading ? (
            <TradesLine
              fills={fills.data?.length ?? 0}
              markers={markers.length}
              loading={fills.isPending}
              failed={Boolean(fills.error)}
              onExit={() => setSource("none")}
            />
          ) : null}
          <PriceChart
            bars={series}
            symbol={symbol}
            timeframe={frame}
            onTimeframe={(next) => setFrame(next as Timeframe)}
            loading={rule ? trace.isPending : bars.isPending}
            failed={Boolean(rule ? trace.error : bars.error)}
            dataKey={rule && traced ? `rule:${rule.name}:${years}` : "live"}
            markers={markers}
            rule={ruleView}
            focus={focus}
            source={{
              current: source,
              onChange: setSource,
              options: [
                { value: "none", label: "No overlay", about: "" },
                { value: "trades", label: "My trades", about: "Fills from the ledger" },
                ...rules.map((spec) => ({
                  value: `rule:${spec.name}`,
                  label: spec.title,
                  about: "Backtest",
                })),
              ],
            }}
            dark={dark}
            recent={rule ? undefined : recent.data}
            streaming={streaming}
          />
          {traced ? (
            <RuleTrades
              trace={traced}
              onPick={(trade) =>
                setFocus((now) => ({
                  time: dayMs(trade.entry),
                  until: trade.exit ? dayMs(trade.exit) : null,
                  n: (now?.n ?? 0) + 1,
                }))
              }
            />
          ) : null}
        </ChartCard>
      </div>

      <RegimeAndTailRiskPanel symbol={symbol} />
      <CrossMarketAndEventsPanel activeSymbol={symbol} />
      <SymbolNews symbol={symbol} />

      <SectionCard
        id="markets-scanner"
        title={
          scan.data?.session
            ? `Scanner · ${scan.data.session}${scan.data.variant ? ` (${scan.data.variant})` : ""}`
            : "Scanner"
        }
        badge={
          review.data ? (
            <StatusBadge
              kind="risk"
              value={review.data.cancelled.length > 0 ? "warn" : "normal"}
              label={`Pre-open review: ${review.data.checked} checked · ${review.data.cancelled.length} cancelled`}
              compact
            />
          ) : null
        }
      >
        {funnel ? (
          <div className="strip">
            <Figure label="Liquid" value={funnel.liquid} />
            <Figure label="On a Shariah list" value={funnel.listed} />
            <Figure label="Trending" value={funnel.trending} />
            <Figure label="Eligible and listed" value={funnel.listed_eligible} />
            <Figure label="Picked" value={funnel.picked} />
          </div>
        ) : null}
        <Loadable
          query={scan}
          isEmpty={(scan.data?.candidates ?? []).length === 0}
          empty="No scan yet"
          emptyIcon="search"
        >
          <Grid
            rows={scan.data?.candidates}
            columns={CANDIDATES}
            rowId={(row) => row.symbol}
            onRow={(row) => pick(row.symbol)}
            height={360}
            empty="No scan yet"
            dark={dark}
            ariaLabel="Shariah equity scanner candidates"
          />
        </Loadable>
      </SectionCard>

      <SectionCard
        id="markets-crypto"
        title={coins.data?.as_of ? `Crypto · ${coins.data.as_of}` : "Crypto"}
      >
        <Loadable
          query={coins}
          isEmpty={(coins.data?.rows ?? []).length === 0}
          empty="No crypto scan"
          emptyIcon="trending-up"
        >
          <Grid
            rows={coins.data?.rows}
            columns={COINS}
            rowId={(row) => row.coin}
            onRow={(row) => pick(`${row.coin}/USD`)}
            empty="No crypto scan"
            dark={dark}
            ariaLabel="Crypto trend scanner"
          />
        </Loadable>
      </SectionCard>
    </div>
  );
}
