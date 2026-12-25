import { Button, HTMLSelect, SegmentedControl } from "@blueprintjs/core";
import type { ColDef } from "ag-grid-community";
import { useMemo } from "react";
import { Link, useNavigate } from "react-router";
import { api } from "../api/client";
import {
  useAccountQuery,
  useAutomationQuery,
  useOpenOrdersQuery,
  usePositionsQuery,
  useSystematicOverviewQuery,
  useSystemStatusQuery,
} from "../api/queries";
import type { components } from "../api/schema";
import {
  moneyCell,
  numClass,
  percentCell,
  quantityCell,
  signedMoneyCell,
  signedPercentCell,
  toneClass,
} from "../components/cells";
import { ActionInbox } from "../components/desk/ActionInbox";
import { DeskBrief } from "../components/desk/DeskBrief";
import { IntelligenceOverview } from "../components/desk/IntelligenceOverview";
import type { Mark, Point } from "../components/EquityChart";
import { PanelTitle } from "../components/Explained";
import { Figure } from "../components/Figure";
import { Grid } from "../components/Grid";
import { Loadable } from "../components/Loadable";
import { PageHeader } from "../components/PageHeader";
import { PortfolioPnlChart } from "../components/portfolio/PortfolioPnlChart";
import { PortfolioPnlHeatmap } from "../components/portfolio/PortfolioPnlHeatmap";
import { computeLiveEquityFromStream, type Period } from "../components/portfolio/portfolioMetrics";
import { StreamingEquityChart } from "../components/portfolio/StreamingEquityChart";
import { usePortfolioPnlStream } from "../components/portfolio/usePortfolioPnlStream";
import { SectionCard } from "../components/SectionCard";
import { StateView } from "../components/StateView";
import { StatusBadge } from "../components/StatusBadge";
import { money, percent, signedMoney, signedPercent, time, tone } from "../format";
import { usePhone } from "../shell/mobile";
import { usePref } from "../shell/prefs";
import { useSymbolDrawer } from "../shell/symbolDrawer";
import { useDark } from "../shell/theme";
import { useTicket } from "../shell/ticket";
import { breadcrumbsForPath } from "../shell/workspaces";
import { useStream } from "../stream/store";
import { Recovery } from "./Recovery";

type Position = components["schemas"]["Position"];
type Event = components["schemas"]["app__activity__Event"];
const BARS: Record<Period, { timeframe: "5Min" | "1Hour" | "1Day"; limit: number; days: number }> =
  {
    "1D": { timeframe: "5Min", limit: 100, days: 1 },
    "1W": { timeframe: "1Hour", limit: 60, days: 7 },
    "1M": { timeframe: "1Day", limit: 25, days: 31 },
    "3M": { timeframe: "1Day", limit: 70, days: 92 },
    "1A": { timeframe: "1Day", limit: 260, days: 366 },
  };
const OPEN = ["new", "accepted", "partially_filled", "held", "pending_new"];

export interface Row extends Position {
  price: number;
  value: number;
  weight: number;
  gain_pct: number | null;
}

export function positionRows(
  positions: Position[],
  equity: number,
  quotes: Record<string, { bid_price: number; ask_price: number }>,
): Row[] {
  return positions
    .filter((position) => Math.abs(position.market_value) >= 0.01)
    .map((position) => {
      const quote = quotes[position.symbol] ?? quotes[position.symbol.replace(/USD$/, "/USD")];
      const live =
        quote && quote.bid_price > 0 && quote.ask_price > 0
          ? (quote.bid_price + quote.ask_price) / 2
          : null;
      const price = live ?? position.current_price;
      const value = position.qty * price;
      const cost = position.qty * position.avg_entry_price;
      return {
        ...position,
        price,
        value,
        unrealized_pl: value - cost,
        weight: equity ? value / equity : 0,
        gain_pct: cost ? (value - cost) / cost : null,
      };
    })
    .sort((a, b) => b.value - a.value);
}

export const POSITION_COLUMNS: ColDef<Row>[] = [
  { field: "symbol", headerName: "Symbol", pinned: "left", minWidth: 90 },
  {
    field: "qty",
    headerName: "Qty",
    valueFormatter: quantityCell,
    cellClass: numClass,
    type: "rightAligned",
  },
  {
    field: "avg_entry_price",
    headerName: "Avg cost",
    valueFormatter: moneyCell,
    cellClass: numClass,
    type: "rightAligned",
  },
  {
    field: "price",
    headerName: "Price",
    valueFormatter: moneyCell,
    cellClass: numClass,
    type: "rightAligned",
  },
  {
    field: "value",
    headerName: "Value",
    valueFormatter: moneyCell,
    cellClass: numClass,
    type: "rightAligned",
  },
  {
    field: "unrealized_pl",
    headerName: "P&L",
    valueFormatter: signedMoneyCell,
    cellClass: toneClass,
    type: "rightAligned",
  },
  {
    field: "gain_pct",
    headerName: "P&L %",
    valueFormatter: signedPercentCell,
    cellClass: toneClass,
    type: "rightAligned",
  },
  {
    field: "weight",
    headerName: "Weight",
    valueFormatter: percentCell,
    cellClass: numClass,
    type: "rightAligned",
  },
];

export function dailyMarks(
  fills: { time: string; side: "buy" | "sell"; symbol: string }[],
): Mark[] {
  const days = new Map<string, { time: string; side: "buy" | "sell"; symbols: Set<string> }>();
  for (const fill of fills) {
    const key = `${fill.time.slice(0, 10)}-${fill.side}`;
    const found = days.get(key) ?? { time: fill.time, side: fill.side, symbols: new Set<string>() };
    found.symbols.add(fill.symbol);
    if (fill.time < found.time) found.time = fill.time;
    days.set(key, found);
  }
  return [...days.values()].map((day) => ({
    time: day.time,
    side: day.side,
    text: [...day.symbols].sort().join(" "),
  }));
}

function Equity({
  liveEquity,
  streamConnected,
}: {
  liveEquity: number | null;
  streamConnected: boolean;
}) {
  const dark = useDark();
  const [period, setPeriod] = usePref<Period>("dashboard-period", "1M");
  const bars = BARS[period];
  const history = api.useQuery("get", "/portfolio/history", { params: { query: { period } } });
  const spy = api.useQuery("get", "/market/bars", {
    params: { query: { symbol: "SPY", timeframe: bars.timeframe, limit: bars.limit } },
  });
  const fills = api.useQuery("get", "/ledger/fills", {
    params: { query: { days: bars.days, limit: 500 } },
  });
  const equity = useMemo<Point[]>(
    () => (history.data ?? []).map((point) => ({ time: point.time, value: point.equity })),
    [history.data],
  );
  const first = equity[0]?.time;
  const benchmark = useMemo<Point[]>(
    () =>
      (spy.data ?? [])
        .filter((bar) => !first || bar.time >= first)
        .map((bar) => ({ time: bar.time, value: bar.close })),
    [spy.data, first],
  );
  const marks = useMemo<Mark[]>(
    () => dailyMarks((fills.data ?? []).filter((fill) => !first || fill.time >= first)),
    [fills.data, first],
  );
  return (
    <StreamingEquityChart
      equity={equity}
      benchmark={benchmark}
      marks={marks}
      liveEquity={liveEquity}
      streamConnected={streamConnected}
      period={period}
      onPeriodChange={setPeriod}
      dark={dark}
      loading={history.isLoading}
    />
  );
}

const KINDS = ["all", "order", "fill", "run", "risk", "signal", "research", "system"] as const;

export function Feed() {
  const [kind, setKind] = usePref<(typeof KINDS)[number]>("dashboard-feed-kind", "all");
  const activity = api.useQuery(
    "get",
    "/activity",
    { params: { query: { hours: 24 } } },
    { staleTime: 20_000, refetchInterval: 45_000 },
  );
  const events = (activity.data ?? []).filter(
    (event: Event) => kind === "all" || event.kind === kind,
  );
  return (
    <SectionCard
      id="feed"
      title="Activity, last 24 hours"
      actions={
        <HTMLSelect
          value={kind}
          onChange={(event) => setKind(event.currentTarget.value as (typeof KINDS)[number])}
          options={KINDS.map((value) => ({
            value,
            label: value === "all" ? "All" : value[0]?.toUpperCase() + value.slice(1),
          }))}
          aria-label="Event type"
        />
      }
    >
      <Loadable
        query={activity}
        rows={3}
        isEmpty={events.length === 0}
        empty={
          kind === "all"
            ? "No activity in the last 24 hours"
            : `No ${kind} events in the last 24 hours`
        }
        emptyIcon="timeline-events"
      >
        <ul className="feed">
          {events.map((event) => (
            <li key={`${event.time}-${event.title}`}>
              <span className="num muted">{time(event.time)}</span>
              <span
                className={
                  event.level === "info"
                    ? undefined
                    : event.level === "error"
                      ? "loss"
                      : "warn-text"
                }
              >
                {event.title}
                {event.detail ? <span className="muted"> · {event.detail}</span> : null}
              </span>
            </li>
          ))}
        </ul>
      </Loadable>
    </SectionCard>
  );
}

function Meter({ label, value, limit }: { label: string; value: number; limit: number }) {
  const used = limit ? Math.max(0, value) / limit : 0;
  return (
    <div>
      <div className="panel-head">
        <span>{label}</span>
        <span className="num">
          {percent(value)} of {percent(limit, 0)}
        </span>
      </div>
      <meter
        className="meter"
        aria-label={label}
        min={0}
        max={1}
        low={0.5}
        high={0.9}
        optimum={0}
        value={Math.min(used, 1)}
      />
    </div>
  );
}

function Rail({
  equity,
  invested,
  dayPl,
  lastEquity,
}: {
  equity: number;
  invested: number;
  dayPl: number;
  lastEquity: number;
}) {
  const automation = useAutomationQuery();
  const limits = api.useQuery("get", "/orders/limits", undefined, { staleTime: 60_000 });
  const status = useSystemStatusQuery();
  const overview = useSystematicOverviewQuery();
  const state = automation.data?.kill_state;
  const halted = automation.data?.halted;
  const loss = lastEquity ? Math.max(0, -dayPl / lastEquity) : 0;
  const running = (overview.data?.strategies ?? []).filter((item) => item.active);
  const elevated = Boolean(halted) || (state != null && state !== "normal");
  return (
    <aside aria-label="Live status">
      <section className={`panel stack${elevated ? " panel-warn" : ""}`}>
        <div className="stack-xs">
          <PanelTitle>Kill switch</PanelTitle>
          <Loadable query={automation} rows={1}>
            <div className="m3-badge-row">
              <StatusBadge
                kind="risk"
                value={halted ? "halted" : (state ?? "unavailable")}
                label={
                  halted ? "Halted" : state ? state[0]?.toUpperCase() + state.slice(1) : "Offline"
                }
              />
            </div>
            {halted ? <p className="loss m-0">{halted}</p> : null}
          </Loadable>
        </div>

        <div className="m3-rail-divider stack-sm">
          <PanelTitle>Risk use</PanelTitle>
          <Meter label="Daily loss" value={loss} limit={limits.data?.limits.daily_loss ?? 0.03} />
          <Meter
            label="Drawdown"
            value={automation.data?.book.drawdown ?? 0}
            limit={automation.data?.config.max_drawdown ?? 0.15}
          />
          <Meter label="Gross exposure" value={equity ? invested / equity : 0} limit={1} />
        </div>

        <div className="m3-rail-divider stack-xs">
          <PanelTitle>Strategies</PanelTitle>
          <Loadable
            query={overview}
            rows={2}
            isEmpty={running.length === 0 && !overview.data?.ensemble_active}
            empty="None running"
            emptyIcon="layout-auto"
          >
            {running.map((item) => {
              const passed = item.research?.checks.every((check) => check.passed) ?? false;
              return (
                <div key={item.spec.name} className="m3-badge-row">
                  <StatusBadge
                    kind="risk"
                    value={passed ? "ok" : "warn"}
                    label={passed ? "Pass" : "Review"}
                    compact
                  />
                  <span>{item.spec.title}</span>
                </div>
              );
            })}
            {overview.data?.ensemble_active ? (
              <div className="m3-badge-row">
                <StatusBadge kind="connectivity" value="ok" label="Active" compact />
                <span>Agent ensemble</span>
              </div>
            ) : null}
          </Loadable>
        </div>

        <div className="m3-rail-divider stack-xs">
          <PanelTitle>System</PanelTitle>
          <Loadable
            query={status}
            rows={2}
            isEmpty={(status.data?.checks ?? []).length === 0}
            empty="No checks reported"
            emptyIcon="pulse"
          >
            {(status.data?.checks ?? []).map((check) => (
              <div key={check.name} title={check.detail} className="m3-badge-row">
                <StatusBadge
                  kind="connectivity"
                  value={check.level === "ok" ? "ok" : check.level === "warn" ? "warn" : "offline"}
                  label={check.name}
                  compact
                />
                <span className="muted caption">{check.detail}</span>
              </div>
            ))}
          </Loadable>
        </div>
      </section>
    </aside>
  );
}

export function Dashboard() {
  const dark = useDark();
  const phone = usePhone();
  const navigate = useNavigate();
  const openTicket = useTicket();
  const openSymbol = useSymbolDrawer();
  const [holdingsView, setHoldingsView] = usePref<"pnl" | "positions">(
    "dashboard-holdings-view",
    "pnl",
  );
  const account = useAccountQuery();
  const positions = usePositionsQuery();
  const orders = useOpenOrdersQuery();
  const automation = useAutomationQuery();
  const stream = useStream();
  const data = account.data;
  const pnlStream = usePortfolioPnlStream({
    apiPositions: positions.data,
    apiEquity: data?.equity,
    quotes: stream.quotes,
    loading: positions.isLoading,
  });

  const liveEquity = useMemo(() => {
    if (data?.equity == null) return null;
    return computeLiveEquityFromStream(data.equity, positions.data ?? [], stream.quotes);
  }, [data?.equity, positions.data, stream.quotes]);

  const rows = pnlStream.rows;
  const topRows = useMemo(() => rows.slice(0, 6), [rows]);
  const invested = rows.reduce((sum, row) => sum + Math.abs(row.value), 0);
  const open = (orders.data ?? []).filter((order) => OPEN.includes(order.status)).length;

  const displayEquity = liveEquity ?? data?.equity ?? null;
  const displayDayPl = data?.day_pl ?? null;
  const displayDayPct = data != null ? data.day_pl_pct / 100 : null;
  const displayCash = data?.cash ?? null;
  const displayBuyingPower = data?.buying_power ?? null;

  const mode = automation.data?.config.mode ?? "off";

  return (
    <div className="stack">
      <PageHeader
        title="Desk"
        glossaryKey="Dashboard"
        subtitle="Portfolio posture, prioritized attention items, and live mark-to-market telemetry."
        breadcrumbs={breadcrumbsForPath("/")}
        badges={
          <>
            <StatusBadge
              kind="mode"
              value={mode}
              label={mode === "off" ? "Manual" : mode}
              compact
            />
            <StatusBadge
              kind="connectivity"
              value={stream.connected ? "connected" : "offline"}
              label={stream.connected ? "Stream live" : "Stream offline"}
              compact
            />
          </>
        }
        actions={
          <>
            <Button small outlined icon="control" onClick={() => navigate("/command-center")}>
              Command Center
            </Button>
            {!phone ? (
              <Button small intent="primary" icon="plus" onClick={() => openTicket()}>
                New order
              </Button>
            ) : null}
          </>
        }
      />
      <div className="dashboard">
        <Recovery />
        <div className="stack">
          <ActionInbox dayPl={displayDayPl} lastEquity={data?.last_equity ?? displayEquity} />
          <IntelligenceOverview compact />
          {account.isLoading && !data ? (
            <StateView state="loading" rows={1} title="Loading account summary" />
          ) : account.isError && !data ? (
            <StateView
              state="unavailable"
              title="Portfolio summary unavailable"
              message="Broker account balances are unavailable while offline."
              onRetry={() => account.refetch()}
            />
          ) : (
            <section className="panel strip" aria-label="Portfolio summary">
              <Figure
                lead
                label="Account value"
                value={money(displayEquity)}
                note={signedPercent(displayDayPct)}
              />
              <Figure label="Today" value={signedMoney(displayDayPl)} tone={tone(displayDayPl)} />
              <Figure label="Autopilot drawdown" value={percent(automation.data?.book.drawdown)} />
              <Figure label="Cash" value={money(displayCash)} />
              <Figure label="Buying power" value={money(displayBuyingPower)} />
              <Figure label="Positions" value={positions.isError ? "—" : rows.length} />
              <Figure label="Open orders" value={orders.isError ? "—" : open} />
            </section>
          )}
          <Equity liveEquity={liveEquity} streamConnected={stream.connected} />
          <SectionCard
            id="holdings-overview"
            title={holdingsView === "pnl" ? "Portfolio P&L breakdown" : "Top positions"}
            actions={
              <>
                <SegmentedControl
                  small
                  aria-label="Holdings view"
                  value={holdingsView}
                  onValueChange={(value) => setHoldingsView(value as "pnl" | "positions")}
                  options={[
                    { label: "P&L breakdown", value: "pnl" },
                    { label: `Top positions (${rows.length})`, value: "positions" },
                  ]}
                />
                <Link to="/positions" className="chart-link">
                  All positions
                </Link>
              </>
            }
          >
            {positions.isLoading && rows.length === 0 ? (
              <StateView state="loading" rows={3} title="Loading positions" />
            ) : positions.isError && rows.length === 0 ? (
              <StateView
                state="unavailable"
                message="Positions unavailable while broker connection is offline."
                onRetry={() => positions.refetch()}
              />
            ) : holdingsView === "pnl" ? (
              rows.length === 0 ? (
                <StateView
                  state="empty"
                  icon="th-list"
                  message="No open positions in this account."
                  action={
                    !phone ? (
                      <Button small outlined icon="plus" onClick={() => openTicket()}>
                        New order
                      </Button>
                    ) : undefined
                  }
                />
              ) : (
                <PortfolioPnlChart
                  compact
                  embedded
                  items={pnlStream.items}
                  summary={pnlStream.summary}
                  dark={dark}
                  simulated={false}
                  paused={pnlStream.paused}
                  onSelectSymbol={(symbol) => openSymbol(symbol)}
                />
              )
            ) : rows.length === 0 ? (
              <StateView
                state="empty"
                icon="th-list"
                message="No open positions in this account."
                action={
                  !phone ? (
                    <Button small outlined icon="plus" onClick={() => openTicket()}>
                      New order
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <>
                <Grid
                  rows={topRows}
                  columns={POSITION_COLUMNS}
                  rowId={(row) => row.symbol}
                  onRow={(row) => openSymbol(row.symbol)}
                  empty="No positions"
                  dark={dark}
                  ariaLabel="Top positions"
                />
                {rows.length > topRows.length ? (
                  <p className="muted m-0">
                    Showing top {topRows.length} of {rows.length} positions.{" "}
                    <Link to="/positions">View all positions</Link>
                  </p>
                ) : null}
              </>
            )}
          </SectionCard>
          <PortfolioPnlHeatmap
            items={pnlStream.items}
            summary={pnlStream.summary}
            dark={dark}
            simulated={false}
            paused={pnlStream.paused}
            onTogglePause={pnlStream.togglePause}
            onSelectSymbol={(symbol) => openSymbol(symbol)}
          />
          <DeskBrief
            positions={rows}
            equity={displayEquity}
            cash={displayCash}
            openOrdersCount={open}
          />
          <Feed />
        </div>
        <Rail
          equity={displayEquity ?? 0}
          invested={invested}
          dayPl={displayDayPl ?? 0}
          lastEquity={data?.last_equity ?? displayEquity ?? 0}
        />
      </div>
    </div>
  );
}
