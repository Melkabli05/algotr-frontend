import {
  Button,
  Callout,
  Drawer,
  FormGroup,
  HTMLTable,
  InputGroup,
  Position,
  Tag,
  TextArea,
} from "@blueprintjs/core";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { api, detail } from "../api/client";
import { invalidateTrading } from "../api/invalidation";
import { useAccountQuery, useOpenOrdersQuery, usePositionsQuery } from "../api/queries";
import { money, percent, quantity, signedMoney, signedPercent, time, tone } from "../format";
import { normalizeSymbol } from "../forms/validation";
import { useJournalStore } from "../shell/journal";
import { usePhone } from "../shell/mobile";
import { useTicket } from "../shell/ticket";
import { useStream } from "../stream/store";
import { notifySuccess } from "../toaster";
import { Figure } from "./Figure";
import { EvaluateDecisionDialog } from "./intelligence/DecisionDetail";
import { usePortfolioPnlStream } from "./portfolio/usePortfolioPnlStream";

const OPEN_STATUSES = ["new", "accepted", "partially_filled", "held", "pending_new"];

function symbolsMatch(a: string, b: string): boolean {
  const cleanA = a.replace("/", "").toUpperCase();
  const cleanB = b.replace("/", "").toUpperCase();
  return cleanA === cleanB;
}

/**
 * Global slide-over inspector for any ticker clicked anywhere in the app.
 * Combines live quote, held position, Shariah compliance verdict, open orders,
 * personal thesis notes, and 1-click trade actions.
 */
export function SymbolDrawer({ symbol, onClose }: { symbol: string | null; onClose: () => void }) {
  const isOpen = Boolean(symbol);
  const phone = usePhone();
  const navigate = useNavigate();
  const openTicket = useTicket();
  const client = useQueryClient();
  const { theses, entries, setThesis } = useJournalStore();

  const norm = symbol ? normalizeSymbol(symbol) : "";
  const stream = useStream();
  const account = useAccountQuery(isOpen);
  const positions = usePositionsQuery(isOpen);
  const orders = useOpenOrdersQuery(isOpen);
  const pnlStream = usePortfolioPnlStream({
    apiPositions: positions.data,
    apiEquity: account.data?.equity,
    quotes: stream.quotes,
    loading: positions.isLoading,
  });

  const holding = useMemo(() => {
    if (!norm) return null;
    const fromRows = pnlStream.rows.find((row) => symbolsMatch(row.symbol, norm));
    if (fromRows) return fromRows;
    return null;
  }, [norm, pnlStream.rows]);

  const pair =
    holding?.asset_class === "crypto" && !norm.includes("/")
      ? `${norm.replace(/USD$/, "")}/USD`
      : norm;

  const savedThesis = pair ? (theses[pair] ?? theses[norm]) : undefined;
  const [thesisDraft, setThesisDraft] = useState("");
  const [planDraft, setPlanDraft] = useState("");
  const [evalOpen, setEvalOpen] = useState(false);

  useEffect(() => {
    if (!pair) {
      setThesisDraft("");
      setPlanDraft("");
      return;
    }
    setThesisDraft(savedThesis?.thesis ?? "");
    setPlanDraft(savedThesis?.plan ?? "");
  }, [savedThesis?.thesis, savedThesis?.plan, pair]);

  const thesisDirty =
    thesisDraft.trim() !== (savedThesis?.thesis ?? "") ||
    planDraft.trim() !== (savedThesis?.plan ?? "");

  const symbolNotes = useMemo(
    () => (pair ? entries.filter((e) => e.symbol && symbolsMatch(e.symbol, pair)).slice(0, 3) : []),
    [entries, pair],
  );

  const quote = pair ? (stream.quotes[pair] ?? stream.quotes[norm]) : undefined;
  const latest = api.useQuery(
    "get",
    "/market/bars",
    { params: { query: { symbol: pair, timeframe: "1Min", limit: 1 } } },
    { enabled: isOpen && !quote && pair.length > 0, retry: false, staleTime: 30_000 },
  );

  const screen = api.useQuery(
    "get",
    "/compliance/screen/{symbol}",
    { params: { path: { symbol: pair } } },
    { enabled: isOpen && pair.length > 0, retry: false, staleTime: 60_000 },
  );

  const reliability = api.useQuery(
    "get",
    "/data-quality/reliability/{symbol}",
    { params: { path: { symbol: pair } } },
    { enabled: isOpen && pair.length > 0, retry: false, staleTime: 60_000 },
  );

  const verdicts = api.useQuery(
    "get",
    "/compliance/verdicts/{symbol}",
    { params: { path: { symbol: pair }, query: { limit: 5 } } },
    { enabled: isOpen && pair.length > 0, retry: false, staleTime: 60_000 },
  );

  const matchingOrders = useMemo(
    () =>
      (orders.data ?? []).filter(
        (order) => OPEN_STATUSES.includes(order.status) && symbolsMatch(order.symbol, pair),
      ),
    [orders.data, pair],
  );

  const cancelOrder = api.useMutation("delete", "/orders/{order_id}", {
    onSuccess: () => {
      void invalidateTrading(client);
      void notifySuccess(`Canceled open order on ${pair}`);
    },
  });

  const midPrice =
    quote && quote.bid_price > 0 && quote.ask_price > 0
      ? (quote.bid_price + quote.ask_price) / 2
      : (latest.data?.at(-1)?.close ?? holding?.price ?? null);

  const spreadBps =
    quote && quote.bid_price > 0 && quote.ask_price > 0 && midPrice
      ? ((quote.ask_price - quote.bid_price) / midPrice) * 10_000
      : null;

  const handleTrade = (side: "buy" | "sell") => {
    const px =
      side === "buy"
        ? (quote?.ask_price ?? midPrice ?? undefined)
        : (quote?.bid_price ?? midPrice ?? undefined);
    onClose();
    openTicket({ symbol: pair, side, price: px });
  };

  const handleOpenChart = () => {
    onClose();
    navigate("/markets", { state: { symbol: pair } });
  };

  const handleSaveThesis = () => {
    if (!pair) return;
    setThesis(pair, thesisDraft, planDraft);
    void notifySuccess(`Saved thesis for ${pair}`);
  };

  return (
    <Drawer
      className="m3-side-sheet"
      isOpen={isOpen}
      onClose={onClose}
      position={Position.RIGHT}
      size={phone ? "100%" : "480px"}
      hasBackdrop={phone}
      enforceFocus={phone}
      title={
        <span className="row">
          <span>{pair || "Symbol"}</span>
          {holding ? (
            <Tag minimal round>
              Held
            </Tag>
          ) : null}
          {pnlStream.simulated && holding ? (
            <Tag minimal round>
              Demo
            </Tag>
          ) : null}
        </span>
      }
      icon="timeline-line-chart"
    >
      {pair ? (
        <div className="drawer-pad stack">
          <div className="symbol-drawer-actions">
            <Button intent="success" icon="arrow-up" onClick={() => handleTrade("buy")}>
              Buy {pair}
            </Button>
            <Button intent="danger" icon="arrow-down" onClick={() => handleTrade("sell")}>
              Sell {pair}
            </Button>
            <Button outlined icon="timeline-line-chart" onClick={handleOpenChart}>
              Full chart
            </Button>
            <Button outlined icon="shield" onClick={() => setEvalOpen(true)}>
              Evaluate
            </Button>
          </div>

          <section className="panel strip" aria-label="Quote summary">
            <Figure label="Mid / Last" value={money(midPrice)} />
            <Figure label="Bid" value={money(quote?.bid_price)} />
            <Figure label="Ask" value={money(quote?.ask_price)} />
            <Figure
              label="Spread"
              value={spreadBps != null ? `${spreadBps.toFixed(1)} bps` : "—"}
            />
          </section>

          {holding ? (
            <section className="panel stack-sm" aria-label="Current holding">
              <h3 className="panel-title m-0">Your position</h3>
              <div className="strip">
                <Figure label="Qty" value={quantity(holding.qty)} />
                <Figure label="Avg cost" value={money(holding.avg_entry_price)} />
                <Figure label="Market value" value={money(holding.value)} />
                <Figure
                  label="Unrealized P&L"
                  value={signedMoney(holding.unrealized_pl)}
                  note={signedPercent(holding.gain_pct)}
                  tone={tone(holding.unrealized_pl)}
                />
                <Figure label="Portfolio weight" value={percent(holding.weight)} />
              </div>
            </section>
          ) : (
            <p className="muted m-0">No active position held in {pair}.</p>
          )}

          <section className="stack-xs" aria-label="Shariah compliance">
            <h3 className="panel-title m-0">Shariah screening</h3>
            {screen.data ? (
              <Callout
                compact
                intent={screen.data.allowed ? "success" : "danger"}
                icon={screen.data.allowed ? "endorsed" : "warning-sign"}
              >
                <strong>{screen.data.allowed ? "Shariah compliant" : "Not compliant"}</strong>
                {screen.data.reason ? <span className="muted"> · {screen.data.reason}</span> : null}
              </Callout>
            ) : screen.isLoading ? (
              <p className="muted m-0">Checking Shariah screening…</p>
            ) : (
              <p className="muted m-0">Shariah screen unavailable while backend is offline.</p>
            )}
            {(verdicts.data ?? []).length > 0 ? (
              <HTMLTable compact className="table-full num mt-1">
                <thead>
                  <tr>
                    <th>As of</th>
                    <th>Standard</th>
                    <th>Status</th>
                    <th>Allowed</th>
                  </tr>
                </thead>
                <tbody>
                  {(verdicts.data ?? []).map((v) => (
                    <tr key={v.id}>
                      <td>{v.as_of}</td>
                      <td>{v.standard}</td>
                      <td>{v.status.replaceAll("_", " ")}</td>
                      <td className={v.allowed ? "gain" : "loss"}>{v.allowed ? "Yes" : "No"}</td>
                    </tr>
                  ))}
                </tbody>
              </HTMLTable>
            ) : null}
          </section>

          <section className="stack-xs" aria-label="Data reliability">
            <h3 className="panel-title m-0">Data reliability</h3>
            {reliability.data ? (
              <div className="m3-sub-card stack-xs">
                <div className="panel-head">
                  <span className="num">
                    <strong>{reliability.data.score.toFixed(0)}/100</strong>{" "}
                    <span className="muted">({reliability.data.observations} obs)</span>
                  </span>
                  <Tag minimal round intent={reliability.data.tradable ? "success" : "danger"}>
                    {reliability.data.tradable ? "Tradable" : "Blocked"}
                  </Tag>
                </div>
                <span className="muted num">
                  Missing {reliability.data.missing_sessions} · Stale{" "}
                  {reliability.data.stale_sessions} · Dups {reliability.data.duplicate_timestamps} ·
                  Anomalies {reliability.data.anomalies}
                </span>
                {reliability.data.reasons.length > 0 ? (
                  <p className="muted m-0">{reliability.data.reasons.join(" · ")}</p>
                ) : null}
              </div>
            ) : reliability.isLoading ? (
              <p className="muted m-0">Scoring data reliability…</p>
            ) : (
              <p className="muted m-0">Data reliability score unavailable for {pair}.</p>
            )}
          </section>

          <section className="stack-xs" aria-label="Open orders for symbol">
            <div className="panel-head">
              <h3 className="panel-title m-0">Open orders ({matchingOrders.length})</h3>
              {matchingOrders.length > 0 ? (
                <Button
                  small
                  minimal
                  onClick={() => {
                    onClose();
                    navigate("/orders");
                  }}
                >
                  All orders
                </Button>
              ) : null}
            </div>
            {cancelOrder.error ? (
              <Callout compact intent="danger">
                {detail(cancelOrder.error)}
              </Callout>
            ) : null}
            {matchingOrders.length === 0 ? (
              <p className="muted m-0">No open orders for {pair}.</p>
            ) : (
              <HTMLTable compact striped className="num table-full">
                <thead>
                  <tr>
                    <th>Side</th>
                    <th className="right">Qty</th>
                    <th className="right">Limit</th>
                    <th>Status</th>
                    <th className="right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {matchingOrders.map((order) => (
                    <tr key={order.id}>
                      <td>{order.side.toUpperCase()}</td>
                      <td className="right">{quantity(order.qty)}</td>
                      <td className="right">{money(order.limit_price)}</td>
                      <td>{order.status}</td>
                      <td className="right">
                        <Button
                          small
                          minimal
                          intent="danger"
                          loading={cancelOrder.isPending}
                          aria-label={`Cancel ${order.side} ${order.symbol} order`}
                          onClick={() =>
                            cancelOrder.mutate({ params: { path: { order_id: order.id } } })
                          }
                        >
                          Cancel
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </HTMLTable>
            )}
          </section>

          <section className="panel stack-sm" aria-label="Personal thesis">
            <div className="panel-head">
              <h3 className="panel-title m-0">Thesis & plan</h3>
              {savedThesis && !thesisDirty ? (
                <span className="muted">Saved {time(savedThesis.updatedAt)}</span>
              ) : null}
            </div>
            <FormGroup label="Why you hold or watch this" labelFor="symbol-thesis" className="m-0">
              <TextArea
                id="symbol-thesis"
                fill
                rows={2}
                placeholder={`Core thesis for ${pair}…`}
                value={thesisDraft}
                onChange={(event) => setThesisDraft(event.currentTarget.value)}
              />
            </FormGroup>
            <FormGroup label="Entry / exit / invalidation" labelFor="symbol-plan" className="m-0">
              <InputGroup
                id="symbol-plan"
                placeholder="e.g. Trim above $48, stop below $39"
                value={planDraft}
                onValueChange={setPlanDraft}
              />
            </FormGroup>
            <div className="inline-actions">
              <Button
                small
                intent="primary"
                icon="floppy-disk"
                disabled={!thesisDirty}
                onClick={handleSaveThesis}
              >
                Save thesis
              </Button>
            </div>
            {symbolNotes.length > 0 ? (
              <ul className="desk-journal-list">
                {symbolNotes.map((entry) => (
                  <li key={entry.id} className="desk-journal-item">
                    <span className="num muted">{time(entry.createdAt)}</span>
                    <span className="grow">{entry.text}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        </div>
      ) : null}
      <EvaluateDecisionDialog
        isOpen={evalOpen}
        onClose={() => setEvalOpen(false)}
        initialSymbol={pair || "SPUS"}
      />
    </Drawer>
  );
}
