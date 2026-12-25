import { Callout, FormGroup, Icon, NumericInput, SegmentedControl, Tag } from "@blueprintjs/core";
import { useState } from "react";
import { api } from "../api/client";
import { useBookImpactQuery } from "../api/queries";
import { Chart } from "../components/Chart";
import { ChartCard } from "../components/ChartCard";
import { Figure } from "../components/Figure";
import { Loadable } from "../components/Loadable";
import { PageHeader } from "../components/PageHeader";
import { SectionCard } from "../components/SectionCard";
import { StateView } from "../components/StateView";
import { StatusBadge } from "../components/StatusBadge";
import { money, quantity, time } from "../format";
import { usePhone } from "../shell/mobile";
import { themePalette } from "../shell/palette";
import { usePref } from "../shell/prefs";
import { useDark } from "../shell/theme";
import { breadcrumbsForPath } from "../shell/workspaces";
import { useStream } from "../stream/store";
import { Ladder } from "./Ladder";
import { QuickOrder } from "./QuickOrder";

const DEPTHS = [5, 10, 25, 50];

export function cumulative(levels: { price: number; size: number }[]): [number, number][] {
  let total = 0;
  return levels.map((level) => {
    total += level.size;
    return [level.price, total];
  });
}

function LeanValue({ value }: { value: number | null | undefined }) {
  if (value == null) return <>—</>;
  const icon = value > 0.3 ? "caret-up" : value < -0.3 ? "caret-down" : "dot";
  const toneClass = value > 0.3 ? "gain" : value < -0.3 ? "loss" : "muted";
  const label = value > 0.3 ? "Bid-heavy" : value < -0.3 ? "Ask-heavy" : "Balanced";
  return (
    <span className="inline-actions">
      <Icon icon={icon} size={14} className={toneClass} aria-hidden />
      <span className="sr-only">{label} </span>
      <span>
        {value >= 0 ? "+" : ""}
        {value.toFixed(2)}
      </span>
    </span>
  );
}

function BookWalkEstimator({ symbol }: { symbol: string }) {
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [qty, setQty] = useState<number>(1);
  const impact = useBookImpactQuery({ symbol, side, qty }, Boolean(symbol) && qty > 0);
  const data = impact.data;

  return (
    <SectionCard
      id="book-walk-impact"
      title={`Book-walk slippage estimator · ${symbol}`}
      subtitle="Walks live order book levels to estimate expected fill, slippage bps, and market-vs-limit execution advice."
      badge={
        data ? (
          <StatusBadge
            kind="risk"
            value={data.advice === "market" ? "normal" : "warn"}
            label={data.advice === "market" ? "Market OK" : "Prefer Limit"}
            compact
          />
        ) : null
      }
      actions={
        <div className="inline-actions">
          <SegmentedControl
            small
            aria-label="Impact side"
            value={side}
            onValueChange={(next) => setSide(next as "buy" | "sell")}
            options={[
              { label: "Buy", value: "buy" },
              { label: "Sell", value: "sell" },
            ]}
          />
          <FormGroup label="Qty" labelFor="book-impact-qty" inline className="m-0">
            <NumericInput
              id="book-impact-qty"
              small
              min={0.0001}
              minorStepSize={0.01}
              stepSize={0.5}
              value={qty}
              onValueChange={(val) => {
                if (Number.isFinite(val) && val > 0) setQty(val);
              }}
              style={{ width: 110 }}
            />
          </FormGroup>
        </div>
      }
    >
      {impact.isLoading ? (
        <StateView state="loading" rows={1} title="Calculating book-walk impact" />
      ) : impact.isError ? (
        <StateView
          state="unavailable"
          message="Book-walk impact estimation is currently unavailable."
          onRetry={() => impact.refetch()}
        />
      ) : !data ? (
        <StateView
          state="empty"
          icon="layers"
          message="Enter a positive quantity to estimate book-walk slippage."
        />
      ) : (
        <div className="stack-xs">
          <div className="strip">
            <Figure label="Mid" value={money(data.mid)} />
            <Figure label="Est. avg fill" value={money(data.average)} />
            <Figure
              label="Slippage"
              value={data.slippage_bps != null ? `${data.slippage_bps.toFixed(2)} bps` : "—"}
              tone={
                data.slippage_bps != null && data.slippage_bps > 15
                  ? "loss"
                  : data.slippage_bps != null && data.slippage_bps > 5
                    ? "flat"
                    : "gain"
              }
            />
            <Figure label="Levels walked" value={data.levels} />
            <Figure
              label="Fillable qty"
              value={`${quantity(data.filled)} / ${quantity(data.qty)}`}
              note={data.complete ? "Complete fill" : "Partial book depth"}
              tone={data.complete ? "gain" : "loss"}
            />
            <Figure
              label="Spread"
              value={`${data.spread_bps.toFixed(2)} bps`}
              note={data.spread_ratio ? `${data.spread_ratio.toFixed(1)}× usual` : undefined}
            />
            {data.max_qty != null ? (
              <Figure label="Book capacity" value={quantity(data.max_qty)} />
            ) : null}
          </div>
          {data.reason ? (
            <Callout intent={data.advice === "limit" ? "warning" : "primary"} compact>
              <strong>Execution guidance ({data.advice.toUpperCase()}):</strong> {data.reason}
            </Callout>
          ) : null}
        </div>
      )}
    </SectionCard>
  );
}

export function OrderBook() {
  const dark = useDark();
  const phone = usePhone();
  const colors = themePalette(dark);
  const stream = useStream();
  const status = api.useQuery("get", "/book/status", undefined, { refetchInterval: 10_000 });
  const symbols = (status.data?.books ?? []).map((book) => book.symbol);
  const [chosen, setChosen] = useState<string | null>(null);
  const [levels, setLevels] = usePref("orderbook-levels", 10);
  const symbol = chosen ?? symbols[0] ?? "";
  const view = api.useQuery(
    "get",
    "/book/view",
    { params: { query: { symbol, levels } } },
    { enabled: Boolean(symbol), refetchInterval: 1_000 },
  );
  const history = api.useQuery(
    "get",
    "/book/history",
    { params: { query: { symbol, minutes: 30 } } },
    { enabled: Boolean(symbol), refetchInterval: 15_000 },
  );
  const flows = api.useQuery(
    "get",
    "/book/flow",
    { params: { query: { symbol, minutes: 5 } } },
    { enabled: Boolean(symbol), refetchInterval: 5_000 },
  );
  const trade = stream.trades[symbol];
  const book = view.data;
  const points = history.data ?? [];
  const spark = (pick: (point: (typeof points)[number]) => number | null | undefined) =>
    points.map((point) => [new Date(point.time).getTime(), pick(point) ?? null]);
  const ofi5 = (flows.data ?? []).reduce((sum, point) => sum + point.ofi, 0);

  return (
    <div className="stack">
      <PageHeader
        title="Order book"
        glossaryKey="Order book"
        subtitle="Live Level 2 depth, imbalance, order-flow pressure, interactive book-walk slippage, and keyboard-accessible ladder."
        breadcrumbs={breadcrumbsForPath("/book")}
        badges={
          <>
            <StatusBadge
              kind="connectivity"
              value={stream.connected ? "connected" : "offline"}
              label={stream.connected ? "Stream live" : "Stream offline"}
              compact
            />
            <StatusBadge kind="dataNature" value="live" compact />
            {symbol ? (
              <Tag minimal round className="num">
                {symbol}
              </Tag>
            ) : null}
          </>
        }
        actions={
          <>
            {symbols.length > 0 ? (
              <SegmentedControl
                small
                aria-label="Order book symbol"
                value={symbol}
                onValueChange={setChosen}
                options={symbols.map((value) => ({ label: value, value }))}
              />
            ) : null}
            <SegmentedControl
              small
              aria-label="Order book depth levels"
              value={String(levels)}
              onValueChange={(value) => setLevels(Number(value))}
              options={DEPTHS.map((value) => ({ label: `${value} levels`, value: String(value) }))}
            />
          </>
        }
      />

      {phone ? (
        <Callout intent="primary" icon="mobile-phone" compact>
          Mobile view is monitoring-first. Quick order placement and order moves are restricted to
          desktop viewports.
        </Callout>
      ) : null}

      <Loadable
        query={status}
        rows={4}
        isEmpty={symbols.length === 0}
        empty="No order books followed — Alpaca publishes books for crypto pairs; stocks have a single best bid and ask."
        emptyIcon="layers"
      >
        <Loadable
          query={view}
          rows={5}
          isEmpty={!book}
          empty="No depth data yet"
          emptyIcon="layers"
        >
          {book ? (
            <div className="stack">
              <div className="book-grid">
                <ChartCard id="book-depth-chart" title="Cumulative depth" dataNature="live">
                  <Chart
                    label={`Cumulative depth of ${symbol}`}
                    height={360}
                    option={{
                      tooltip: { trigger: "axis" },
                      xAxis: {
                        type: "value",
                        scale: true,
                        axisLabel: { formatter: (value: number) => value.toFixed(0) },
                      },
                      yAxis: { type: "value" },
                      series: [
                        {
                          type: "line",
                          step: "end",
                          data: cumulative(book.bids),
                          areaStyle: { opacity: 0.2 },
                          color: colors.gain,
                          symbol: "none",
                          name: "Bids",
                        },
                        {
                          type: "line",
                          step: "start",
                          data: cumulative(book.asks),
                          areaStyle: { opacity: 0.2 },
                          color: colors.loss,
                          symbol: "none",
                          name: "Asks",
                        },
                      ],
                    }}
                  />
                </ChartCard>

                <SectionCard
                  id="book-ladder"
                  title="Ladder"
                  subtitle={
                    phone
                      ? "Live bids and asks around mid."
                      : "Click a price/size, drag depth bars, or use keyboard Select buttons to build a ticket or TWAP; use Move to reprice working orders."
                  }
                >
                  <QuickOrder symbols={symbols} mid={book.mid} key={symbol} />
                  <Ladder
                    symbol={symbol}
                    asks={book.asks}
                    bids={book.bids}
                    mid={book.mid}
                    spread={book.spread_bps}
                  />
                </SectionCard>

                <SectionCard id="book-metrics" title="Metrics">
                  {book.imbalance_levels.map((item) => (
                    <Figure
                      key={item.depth}
                      label={`Imbalance, ${item.depth} levels`}
                      value={<LeanValue value={item.value} />}
                    />
                  ))}
                  <Figure
                    label="Order flow, 1 minute"
                    value={book.flow ? book.flow.ofi_60.toFixed(3) : "—"}
                  />
                  <Figure label="Order flow, 5 minutes" value={ofi5.toFixed(3)} />
                  <Figure
                    label="Spread"
                    value={`${money(book.spread)} · ${book.spread_bps.toFixed(2)} bps`}
                    note={book.spread_ratio ? `${book.spread_ratio.toFixed(1)}× usual` : undefined}
                  />
                  <Figure
                    label="Depth within 10 bps"
                    value={
                      book.depth[0]
                        ? `${quantity(book.depth[0].bid)} / ${quantity(book.depth[0].ask)}`
                        : "—"
                    }
                  />
                  {trade ? (
                    <Figure
                      label="Last trade"
                      value={`${money(trade.price)} × ${quantity(trade.size)}`}
                      note={time(trade.time)}
                    />
                  ) : null}
                </SectionCard>
              </div>

              <BookWalkEstimator symbol={symbol} />
            </div>
          ) : null}
        </Loadable>
      </Loadable>

      {points.length ? (
        <ChartCard
          id="book-history-chart"
          title="Last 30 minutes · imbalance & spread"
          dataNature="historical"
        >
          <Chart
            label="Imbalance and spread over the last 30 minutes"
            height={180}
            option={{
              tooltip: { trigger: "axis" },
              legend: { top: 0, right: 0, textStyle: { color: colors.muted } },
              grid: { left: 8, right: 16, top: 32, bottom: 8, containLabel: true },
              xAxis: { type: "time" },
              yAxis: [
                { type: "value", min: -1, max: 1 },
                { type: "value", splitLine: { show: false } },
              ],
              series: [
                {
                  type: "line",
                  name: "Imbalance, 10 levels",
                  symbol: "none",
                  color: colors.accent,
                  data: spark((p) => p.imbalance[1]?.value),
                },
                {
                  type: "line",
                  name: "Spread, bps",
                  symbol: "none",
                  yAxisIndex: 1,
                  data: spark((p) => p.spread_bps),
                  color: colors.muted,
                },
              ],
            }}
          />
        </ChartCard>
      ) : null}
    </div>
  );
}
