import {
  Button,
  Callout,
  Dialog,
  DialogBody,
  DialogFooter,
  Drawer,
  DrawerSize,
  FormGroup,
  HTMLTable,
  InputGroup,
  SegmentedControl,
  Tag,
} from "@blueprintjs/core";
import { useQueryClient } from "@tanstack/react-query";
import type { CellKeyDownEvent, ColDef } from "ag-grid-community";
import { AgGridReact } from "ag-grid-react";
import { useMemo, useState } from "react";
import { useLocation } from "react-router";
import { api, detail, fetchClient } from "../api/client";
import { invalidateTrading } from "../api/invalidation";
import {
  useAccountQuery,
  useAutomationQuery,
  useDecisionsQuery,
  useMarketClockQuery,
  usePositionsQuery,
} from "../api/queries";
import { numClass } from "../components/cells";
import { Th } from "../components/Explained";
import { Figure } from "../components/Figure";
import { aligned, darkGrid, lightGrid } from "../components/Grid";
import {
  DecisionDrawer,
  EvaluateDecisionDialog,
  type TradeDecision,
} from "../components/intelligence/DecisionDetail";
import { Loadable } from "../components/Loadable";
import { PageHeader } from "../components/PageHeader";
import { PortfolioPnlChart } from "../components/portfolio/PortfolioPnlChart";
import { usePortfolioPnlStream } from "../components/portfolio/usePortfolioPnlStream";
import { SectionCard } from "../components/SectionCard";
import { StateView } from "../components/StateView";
import { StatusBadge } from "../components/StatusBadge";
import { money, quantity, signedMoney, time, tone } from "../format";
import { matchesPhrase } from "../forms/validation";
import { focusSymbol, useCommand } from "../shell/commands";
import { DENSITY_METRICS, useDensity } from "../shell/density";
import { EnvChip } from "../shell/EnvChip";
import { HotkeyTip } from "../shell/HotkeyTip";
import { useJournalStore } from "../shell/journal";
import { usePhone } from "../shell/mobile";
import { usePref } from "../shell/prefs";
import { useSymbolDrawer } from "../shell/symbolDrawer";
import { useDark } from "../shell/theme";
import { breadcrumbsForPath } from "../shell/workspaces";
import { quoteStale } from "../stream/fresh";
import { useStream } from "../stream/store";
import { notifySuccess } from "../toaster";
import { POSITION_COLUMNS, type Row } from "./Dashboard";
import { Reconciliation } from "./Ledger";
import { Sizing } from "./Sizing";

type Method = "fifo" | "average" | "specific";

interface Detailed extends Row {
  shariah: string;
  allowed: boolean | null;
  days: number | null;
}

const COLUMNS: ColDef<Detailed>[] = [
  ...(POSITION_COLUMNS as ColDef<Detailed>[]),
  {
    field: "shariah",
    headerName: "Shariah",
    minWidth: 130,
    cellRenderer: (params: { data?: Detailed }) => {
      if (!params.data) return null;
      const value =
        params.data.allowed == null
          ? "unscreened"
          : params.data.allowed
            ? "compliant"
            : "non_compliant";
      return <StatusBadge kind="shariah" value={value} compact />;
    },
    tooltipField: "shariah",
  },
  { field: "days", headerName: "Days held", cellClass: numClass, type: "rightAligned" },
];

export function closePhrase(count: number): string {
  return `CLOSE ${count} POSITION${count === 1 ? "" : "S"}`;
}

function BulkClose({ symbols, onDone }: { symbols: string[]; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  useCommand("flatten-selected", () => symbols.length > 0 && setOpen(true));
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const client = useQueryClient();
  const phrase = closePhrase(symbols.length);
  const submit = async () => {
    setBusy(true);
    setError(null);
    const failed: string[] = [];
    for (const symbol of symbols) {
      const { error: found } = await fetchClient.DELETE("/positions/{symbol}", {
        params: { path: { symbol } },
      });
      if (found) failed.push(`${symbol}: ${detail(found)}`);
    }
    setBusy(false);
    void invalidateTrading(client);
    if (failed.length) setError(failed.join("; "));
    else {
      void notifySuccess(
        `Submitted close orders for ${symbols.length} position${symbols.length === 1 ? "" : "s"}`,
      );
      setOpen(false);
      setTyped("");
      onDone();
    }
  };
  return (
    <>
      <HotkeyTip combo="f">
        <Button
          intent="danger"
          icon="cross"
          disabled={symbols.length === 0}
          onClick={() => setOpen(true)}
        >
          Close selected
        </Button>
      </HotkeyTip>
      <Dialog
        className="m3-danger-dialog"
        isOpen={open}
        onClose={() => setOpen(false)}
        title="Close positions"
        icon="warning-sign"
      >
        <DialogBody>
          <p>Market orders sell all of {symbols.join(", ")}.</p>
          <FormGroup
            label={`Type ${phrase} to confirm`}
            labelFor="close-phrase"
            intent={
              typed.trim().length === 0
                ? "none"
                : matchesPhrase(typed, phrase)
                  ? "success"
                  : "danger"
            }
            helperText={
              matchesPhrase(typed, phrase)
                ? "Confirmation matches."
                : "Case-insensitive exact phrase required."
            }
          >
            <InputGroup
              id="close-phrase"
              placeholder={phrase}
              value={typed}
              intent={typed.trim().length > 0 && !matchesPhrase(typed, phrase) ? "danger" : "none"}
              onValueChange={setTyped}
              inputRef={(el) => {
                if (el)
                  el.setAttribute(
                    "aria-invalid",
                    typed.trim().length > 0 && !matchesPhrase(typed, phrase) ? "true" : "false",
                  );
              }}
              autoFocus
            />
          </FormGroup>
          {error ? <Callout intent="danger">{error}</Callout> : null}
        </DialogBody>
        <DialogFooter
          actions={
            <>
              <Button onClick={() => setOpen(false)}>Cancel</Button>
              <Button
                intent="danger"
                disabled={!matchesPhrase(typed, phrase)}
                loading={busy}
                onClick={submit}
              >
                Close
              </Button>
            </>
          }
        />
      </Dialog>
    </>
  );
}

function PositionDrawer({ row, onClose }: { row: Detailed | null; onClose: () => void }) {
  const phone = usePhone();
  const [method, setMethod] = usePref<Method>("cost-basis-method", "fifo");
  const openSymbol = useSymbolDrawer();
  const { theses } = useJournalStore();
  const [decisionOpen, setDecisionOpen] = useState<TradeDecision | null>(null);
  const [evalOpen, setEvalOpen] = useState(false);
  const symbol = row?.symbol ?? "";
  const enabled = { enabled: Boolean(row) };
  const decisions = useDecisionsQuery(100, Boolean(row));
  const matchingDecision = useMemo(() => {
    if (!symbol) return null;
    const clean = symbol.replace("/", "").toUpperCase();
    return (
      (decisions.data ?? []).find((d) => d.instrument.replace("/", "").toUpperCase() === clean) ??
      null
    );
  }, [decisions.data, symbol]);
  const fills = api.useQuery(
    "get",
    "/ledger/fills",
    { params: { query: { symbol, limit: 200 } } },
    enabled,
  );
  const lots = api.useQuery(
    "get",
    "/ledger/lots",
    { params: { query: { symbol, method } } },
    enabled,
  );
  const realized = api.useQuery(
    "get",
    "/ledger/realized",
    { params: { query: { symbol, method } } },
    enabled,
  );
  const pair = row?.asset_class === "crypto" ? `${symbol.replace(/USD$/, "")}/USD` : symbol;
  const screen = api.useQuery(
    "get",
    "/compliance/screen/{symbol}",
    { params: { path: { symbol: pair } } },
    enabled,
  );
  const news = api.useQuery(
    "get",
    "/scanner/news/{symbol}",
    { params: { path: { symbol } } },
    {
      enabled: Boolean(row) && row?.asset_class !== "crypto",
    },
  );
  const book = api.useQuery(
    "get",
    "/book/view",
    { params: { query: { symbol: pair, levels: 5 } } },
    {
      enabled: Boolean(row) && row?.asset_class === "crypto",
    },
  );
  return (
    <Drawer
      className="m3-side-sheet"
      isOpen={Boolean(row)}
      onClose={onClose}
      size={phone ? "100%" : DrawerSize.LARGE}
      enforceFocus={true}
      title={symbol}
      icon="th-list"
    >
      {row ? (
        <div className="drawer-pad stack">
          <section className="m3-sub-card stack-xs" aria-label="Governance decision">
            <div className="panel-head">
              <div className="row">
                <strong style={{ fontSize: 12.5 }}>Trade governance</strong>
                {matchingDecision ? (
                  <StatusBadge kind="decision" value={matchingDecision.action} compact />
                ) : (
                  <Tag minimal round>
                    No persisted decision
                  </Tag>
                )}
              </div>
              <div className="inline-actions">
                {matchingDecision ? (
                  <Button
                    small
                    minimal
                    icon="shield"
                    onClick={() => setDecisionOpen(matchingDecision)}
                  >
                    Inspect decision
                  </Button>
                ) : null}
                {!phone ? (
                  <Button small outlined icon="play" onClick={() => setEvalOpen(true)}>
                    Evaluate decision
                  </Button>
                ) : null}
              </div>
            </div>
            {matchingDecision ? (
              <div className="stack-xs">
                <div className="m3-badge-row num">
                  <span className="muted">{matchingDecision.strategy}</span>
                  <span className="muted">{matchingDecision.as_of}</span>
                  <StatusBadge
                    kind="risk"
                    value={matchingDecision.risk_assessment.approved ? "approved" : "critical"}
                    label={matchingDecision.risk_assessment.approved ? "Risk OK" : "Risk Block"}
                    compact
                  />
                  <StatusBadge
                    kind="shariah"
                    value={
                      matchingDecision.shariah_assessment.allowed ? "compliant" : "non_compliant"
                    }
                    label={
                      matchingDecision.shariah_assessment.allowed ? "Shariah OK" : "Shariah Block"
                    }
                    compact
                  />
                </div>
                <span className="muted caption">
                  Matched by symbol from recent decisions (backend does not link positions to
                  decision IDs).
                </span>
              </div>
            ) : null}
          </section>
          {(() => {
            const saved = theses[pair] ?? theses[symbol];
            return (
              <div className="ticket-thesis-hint">
                <div className="row">
                  <strong className="ticket-thesis-title">
                    {saved ? "Saved thesis" : "Symbol notes"}
                  </strong>
                  <Button
                    small
                    minimal
                    icon="timeline-line-chart"
                    onClick={() => {
                      onClose();
                      openSymbol(row.symbol);
                    }}
                  >
                    Inspect {row.symbol}
                  </Button>
                </div>
                {saved?.thesis ? (
                  <p className="m-0">{saved.thesis}</p>
                ) : (
                  <p className="muted m-0">No thesis saved yet for {row.symbol}.</p>
                )}
                {saved?.plan ? <p className="muted m-0">Plan: {saved.plan}</p> : null}
              </div>
            );
          })()}
          <Sizing
            symbol={row.symbol}
            value={row.value}
            price={row.price}
            equity={row.weight ? row.value / row.weight : 0}
            whole={row.asset_class !== "crypto"}
            onOpenTicket={onClose}
          />
          <div className="strip">
            <Figure label="Value" value={money(row.value)} />
            <Figure
              label="Unrealized"
              value={signedMoney(row.unrealized_pl)}
              tone={tone(row.unrealized_pl)}
            />
            <Figure
              label="Realized"
              value={signedMoney(realized.data?.summary.gain)}
              tone={tone(realized.data?.summary.gain)}
            />
            <Figure
              label="Shariah"
              value={
                screen.data ? (
                  <StatusBadge
                    kind="shariah"
                    value={screen.data.allowed ? "compliant" : "non_compliant"}
                    compact
                  />
                ) : (
                  "—"
                )
              }
              note={screen.data?.reason}
            />
          </div>
          <div className="inline-actions">
            <span className="panel-title m-0">Cost basis</span>
            <SegmentedControl
              small
              value={method}
              onValueChange={(value) => setMethod(value as Method)}
              options={[
                { label: "FIFO", value: "fifo" },
                { label: "Average", value: "average" },
                { label: "Specific lot", value: "specific" },
              ]}
            />
          </div>
          <section>
            <h3 className="panel-title">Open lots</h3>
            <Loadable
              query={lots}
              rows={3}
              isEmpty={(lots.data ?? []).length === 0}
              empty="No open lots"
              emptyIcon="layers"
            >
              <HTMLTable compact striped className="table-full">
                <thead>
                  <tr>
                    <Th>Opened</Th>
                    <Th>Qty</Th>
                    <Th>Unit cost</Th>
                    <Th>Basis</Th>
                    <Th>Wash sale</Th>
                    <Th>P&L</Th>
                  </tr>
                </thead>
                <tbody className="num">
                  {(lots.data ?? []).map((lot) => (
                    <tr key={lot.id}>
                      <td>{time(lot.opened)}</td>
                      <td>{quantity(lot.qty)}</td>
                      <td>{money(lot.unit_cost)}</td>
                      <td>{money(lot.basis)}</td>
                      <td>{lot.wash ? money(lot.wash) : "—"}</td>
                      <td className={tone(lot.unrealized)}>{signedMoney(lot.unrealized)}</td>
                    </tr>
                  ))}
                </tbody>
              </HTMLTable>
            </Loadable>
          </section>
          <section>
            <h3 className="panel-title">Trades</h3>
            <Loadable
              query={fills}
              rows={3}
              isEmpty={(fills.data ?? []).length === 0}
              empty="No trades recorded"
              emptyIcon="exchange"
            >
              <HTMLTable compact striped className="table-full">
                <thead>
                  <tr>
                    <Th>Time</Th>
                    <Th>Side</Th>
                    <Th>Qty</Th>
                    <Th>Price</Th>
                    <Th>Value</Th>
                    <Th>Fee (coin)</Th>
                    <Th>Env</Th>
                  </tr>
                </thead>
                <tbody className="num">
                  {(fills.data ?? []).map((fill) => (
                    <tr key={fill.id}>
                      <td>{time(fill.time)}</td>
                      <td>{fill.side}</td>
                      <td>{quantity(fill.qty)}</td>
                      <td>{money(fill.price)}</td>
                      <td>{money(fill.value)}</td>
                      <td>{fill.fee_qty == null ? "—" : quantity(fill.fee_qty)}</td>
                      <td>
                        <EnvChip />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </HTMLTable>
            </Loadable>
          </section>
          {book.data ? (
            <section>
              <h3 className="panel-title">Order book</h3>
              <HTMLTable compact className="num">
                <thead>
                  <tr>
                    <Th>Bid size</Th>
                    <Th>Bid</Th>
                    <Th>Ask</Th>
                    <Th>Ask size</Th>
                  </tr>
                </thead>
                <tbody>
                  {book.data.bids.map((bid, index) => {
                    const ask = book.data?.asks[index];
                    return (
                      <tr key={bid.price}>
                        <td>{quantity(bid.size)}</td>
                        <td className="gain">{money(bid.price)}</td>
                        <td className="loss">{ask ? money(ask.price) : ""}</td>
                        <td>{ask ? quantity(ask.size) : ""}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </HTMLTable>
            </section>
          ) : null}
          {news.data ? (
            <section>
              <h3 className="panel-title">Headlines</h3>
              {news.data.headlines.length === 0 ? <p className="muted">No headlines</p> : null}
              {news.data.headlines.slice(0, 10).map((item) => (
                <p key={item.id} className="mt-2 m-0">
                  <span className="num muted">{time(item.time)} </span>
                  {item.headline}{" "}
                  {item.sentiment ? (
                    <Tag
                      minimal
                      intent={
                        item.sentiment.score > 0.2
                          ? "success"
                          : item.sentiment.score < -0.2
                            ? "danger"
                            : "none"
                      }
                    >
                      {item.sentiment.score.toFixed(2)}
                    </Tag>
                  ) : null}
                </p>
              ))}
            </section>
          ) : null}
        </div>
      ) : null}
      <DecisionDrawer decision={decisionOpen} onClose={() => setDecisionOpen(null)} />
      <EvaluateDecisionDialog
        isOpen={evalOpen}
        onClose={() => setEvalOpen(false)}
        initialSymbol={pair || symbol || "SPUS"}
      />
    </Drawer>
  );
}

const ALIGNED = aligned(COLUMNS);

export function Positions() {
  const dark = useDark();
  const phone = usePhone();
  const [density] = useDensity();
  const metrics = DENSITY_METRICS[density];
  const account = useAccountQuery();
  const positions = usePositionsQuery();
  const automation = useAutomationQuery();
  const holdings = api.useQuery("get", "/compliance/holdings", undefined, { staleTime: 30_000 });
  const ledger = api.useQuery("get", "/ledger/lots", { params: { query: { method: "fifo" } } });
  const stream = useStream();
  const clock = useMarketClockQuery();
  const [selected, setSelected] = useState<string[]>([]);
  const asked = (useLocation().state as { symbol?: string } | null)?.symbol;
  const [chosen, setChosen] = useState<string | null>(asked ?? null);
  const pnlStream = usePortfolioPnlStream({
    apiPositions: positions.data,
    apiEquity: account.data?.equity,
    quotes: stream.quotes,
    loading: positions.isLoading,
  });
  const rows = useMemo<Detailed[]>(() => {
    const verdicts = new Map((holdings.data ?? []).map((item) => [item.symbol, item.screening]));
    const opened = new Map<string, number>();
    for (const lot of ledger.data ?? []) {
      const days = lot.days;
      opened.set(lot.symbol, Math.max(opened.get(lot.symbol) ?? 0, days));
    }
    return pnlStream.rows.map((row) => {
      const verdict = verdicts.get(row.symbol);
      return {
        ...row,
        shariah: verdict?.reason ?? "",
        allowed: verdict ? verdict.allowed : null,
        days: opened.get(row.symbol) ?? null,
      };
    });
  }, [pnlStream.rows, holdings.data, ledger.data]);
  const open = rows.find((row) => row.symbol === chosen) ?? null;
  const mode = automation.data?.config.mode ?? "off";

  return (
    <div className="stack">
      <PageHeader
        title="Positions"
        glossaryKey="Positions"
        subtitle="Open holdings, live mark-to-market P&L, Shariah compliance posture, and lot-level cost basis."
        breadcrumbs={breadcrumbsForPath("/positions")}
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
            <Tag minimal round className="num">
              {rows.length} held
            </Tag>
          </>
        }
        actions={
          !phone ? (
            <BulkClose
              symbols={selected.length ? selected : chosen ? [chosen] : []}
              onDone={() => setSelected([])}
            />
          ) : (
            <StatusBadge kind="mode" value="manual" label="Monitoring only on mobile" compact />
          )
        }
      />

      {phone ? (
        <Callout intent="primary" icon="mobile-phone" compact>
          Mobile view is monitoring-first. Bulk position closing and order entry are restricted to
          desktop viewports.
        </Callout>
      ) : null}

      {positions.isLoading && rows.length === 0 ? (
        <StateView state="loading" rows={3} title="Loading positions" />
      ) : positions.isError && rows.length === 0 ? (
        <StateView
          state="unavailable"
          title="Positions unavailable"
          message="Open positions cannot be loaded while the trading API or broker connection is offline."
          onRetry={() => positions.refetch()}
        />
      ) : (
        <PortfolioPnlChart
          items={pnlStream.items}
          summary={pnlStream.summary}
          intradayPnl={pnlStream.intradayPnl}
          dark={dark}
          paused={pnlStream.paused}
          onTogglePause={pnlStream.togglePause}
          selectedSymbol={chosen}
          onSelectSymbol={(symbol) => {
            setChosen(symbol);
            focusSymbol(symbol);
          }}
        />
      )}

      <SectionCard
        id="positions-table"
        title="Open positions"
        subtitle="Select a row (Enter/Space or click) to inspect tax lots, fills, Shariah verdict, and decision context."
      >
        {positions.isLoading && rows.length === 0 ? (
          <StateView state="loading" rows={4} title="Loading holdings table" />
        ) : positions.isError && rows.length === 0 ? (
          <StateView
            state="unavailable"
            message="Holdings table unavailable while broker connection is offline."
            onRetry={() => positions.refetch()}
          />
        ) : rows.length === 0 ? (
          <StateView
            state="empty"
            icon="th-list"
            message="No open positions held in this account."
          />
        ) : (
          <>
            <AgGridReact<Detailed>
              theme={dark ? darkGrid : lightGrid}
              rowData={rows}
              columnDefs={ALIGNED}
              defaultColDef={{
                sortable: true,
                resizable: true,
                minWidth: 70,
                enableCellChangeFlash: true,
              }}
              rowHeight={metrics.rowHeight}
              headerHeight={metrics.headerHeight}
              domLayout="autoHeight"
              getRowId={(params) => params.data.symbol}
              rowSelection={phone ? undefined : { mode: "multiRow" }}
              onSelectionChanged={(event) =>
                setSelected(event.api.getSelectedRows().map((row) => row.symbol))
              }
              onRowClicked={(event) => {
                if (
                  event.data &&
                  !(event.event?.target as HTMLElement | null)?.closest(".ag-selection-checkbox")
                ) {
                  setChosen(event.data.symbol);
                  focusSymbol(event.data.symbol);
                }
              }}
              onCellKeyDown={(event: CellKeyDownEvent<Detailed>) => {
                const rawEvent = event.event as KeyboardEvent | undefined;
                if (!rawEvent || !event.data) return;
                if (rawEvent.key === "Enter" || rawEvent.key === " ") {
                  rawEvent.preventDefault();
                  setChosen(event.data.symbol);
                  focusSymbol(event.data.symbol);
                }
              }}
              overlayNoRowsTemplate="No positions"
              autoSizeStrategy={{ type: "fitGridWidth" }}
              getRowClass={(params) => {
                const symbol = params.data?.symbol ?? "";
                const quote =
                  stream.quotes[symbol] ?? stream.quotes[symbol.replace(/USD$/, "/USD")];
                return quoteStale(symbol, quote?.time, clock.data?.is_open ?? false, Date.now())
                  ? "stale-row"
                  : undefined;
              }}
            />
            <p className="muted mt-2 m-0">
              Faded rows have no quote for 30 seconds (coins) or a minute (stocks while the market
              is open): their prices are the last received.
            </p>
          </>
        )}
      </SectionCard>

      <Reconciliation />
      <PositionDrawer row={open} onClose={() => setChosen(null)} />
    </div>
  );
}
