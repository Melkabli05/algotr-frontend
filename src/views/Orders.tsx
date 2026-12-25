import {
  Alert,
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
  NumericInput,
  Tab,
  Tabs,
  Tag,
} from "@blueprintjs/core";
import { useQueryClient } from "@tanstack/react-query";
import type { CellKeyDownEvent, ColDef, GridApi } from "ag-grid-community";
import { AgGridReact } from "ag-grid-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, detail } from "../api/client";
import { invalidateTrading } from "../api/invalidation";
import {
  useAutomationQuery,
  useDecisionsQuery,
  useIcebergOrdersQuery,
  useScannerReviewQuery,
} from "../api/queries";
import type { components } from "../api/schema";
import { moneyCell, numClass, quantityCell, timeCell } from "../components/cells";
import { Th } from "../components/Explained";
import { aligned, darkGrid, lightGrid } from "../components/Grid";
import { DecisionDrawer, type TradeDecision } from "../components/intelligence/DecisionDetail";
import { Loadable } from "../components/Loadable";
import { PageHeader } from "../components/PageHeader";
import { SectionCard } from "../components/SectionCard";
import { StateView } from "../components/StateView";
import { StatusBadge } from "../components/StatusBadge";
import { money, quantity, time } from "../format";
import { matchesPhrase } from "../forms/validation";
import { focusSymbol, useCommand } from "../shell/commands";
import { DENSITY_METRICS, useDensity } from "../shell/density";
import { ENV_COLUMN } from "../shell/EnvChip";
import { useEnv } from "../shell/env";
import { HotkeyTip } from "../shell/HotkeyTip";
import { usePhone } from "../shell/mobile";
import { useSymbolDrawer } from "../shell/symbolDrawer";
import { useDark } from "../shell/theme";
import { useTicket } from "../shell/ticket";
import { breadcrumbsForPath } from "../shell/workspaces";
import { useStream } from "../stream/store";
import { notifyInfo, notifySuccess, scheduleUndoable } from "../toaster";
import { LotPicks } from "./Ledger";

type Order = components["schemas"]["Order"];
type Algo = components["schemas"]["Algo"];
type Iceberg = components["schemas"]["Iceberg"];

const WORKING = ["new", "accepted", "partially_filled", "held", "pending_new", "pending_replace"];

function orderStatusBadgeValue(status: string): string {
  const norm = status.toLowerCase();
  if (norm === "filled" || norm === "done") return "filled";
  if (norm === "partially_filled") return "partially_filled";
  if (WORKING.includes(norm) || norm === "working") return "submitted";
  if (norm === "rejected" || norm === "canceled" || norm === "expired" || norm === "failed") {
    return "rejected";
  }
  return norm;
}

export function stages(order: Order): { label: string; at: string }[] {
  const steps: [string, string | null | undefined][] = [
    ["Created", order.created_at],
    ["Submitted", order.submitted_at],
    ["Replaced", order.replaced_at],
    ["Filled", order.filled_at],
    ["Canceled", order.canceled_at],
    ["Expired", order.expired_at],
    ["Failed", order.failed_at],
  ];
  return steps
    .filter((step): step is [string, string] => Boolean(step[1]))
    .map(([label, at]) => ({ label, at }))
    .sort((a, b) => a.at.localeCompare(b.at));
}

const COLUMNS: ColDef<Order>[] = [
  ENV_COLUMN,
  {
    field: "submitted_at",
    headerName: "Submitted",
    valueFormatter: timeCell,
    cellClass: numClass,
    sort: "desc",
  },
  { field: "symbol", headerName: "Symbol" },
  { field: "side", headerName: "Side" },
  { field: "type", headerName: "Type" },
  {
    field: "qty",
    headerName: "Qty",
    valueFormatter: quantityCell,
    cellClass: numClass,
    type: "rightAligned",
  },
  {
    field: "filled_qty",
    headerName: "Filled",
    valueFormatter: quantityCell,
    cellClass: numClass,
    type: "rightAligned",
  },
  {
    field: "limit_price",
    headerName: "Limit",
    valueFormatter: moneyCell,
    cellClass: numClass,
    type: "rightAligned",
  },
  {
    field: "filled_avg_price",
    headerName: "Avg fill",
    valueFormatter: moneyCell,
    cellClass: numClass,
    type: "rightAligned",
  },
  { field: "time_in_force", headerName: "TIF" },
  {
    field: "status",
    headerName: "Status",
    minWidth: 130,
    cellRenderer: (params: { value?: string }) =>
      params.value ? (
        <StatusBadge kind="decision" value={orderStatusBadgeValue(params.value)} compact />
      ) : null,
  },
];

function ChangeOrder({ order, onClose }: { order: Order | null; onClose: () => void }) {
  const [qty, setQty] = useState<number | null>(order?.qty ?? null);
  const [price, setPrice] = useState<number | null>(order?.limit_price ?? null);
  const client = useQueryClient();
  useEffect(() => {
    setQty(order?.qty ?? null);
    setPrice(order?.limit_price ?? null);
  }, [order]);
  const change = api.useMutation("patch", "/orders/{order_id}", {
    onSuccess: () => {
      void invalidateTrading(client);
      if (order) void notifySuccess(`Updated ${order.symbol} ${order.side} order`);
      onClose();
    },
  });
  if (!order) return null;
  const dirty =
    (qty != null && qty !== order.qty) ||
    (order.limit_price != null && price != null && price !== order.limit_price);
  return (
    <Dialog isOpen onClose={onClose} title={`Change ${order.symbol} ${order.side}`}>
      <DialogBody>
        <FormGroup label="Quantity" labelFor="change-qty">
          <NumericInput
            id="change-qty"
            fill
            min={0}
            placeholder={quantity(order.qty)}
            value={qty ?? ""}
            onValueChange={(value) => setQty(Number.isFinite(value) ? value : null)}
          />
        </FormGroup>
        {order.limit_price != null ? (
          <FormGroup label="Limit price" labelFor="change-price">
            <NumericInput
              id="change-price"
              fill
              min={0}
              minorStepSize={0.0001}
              placeholder={money(order.limit_price)}
              value={price ?? ""}
              onValueChange={(value) => setPrice(Number.isFinite(value) ? value : null)}
            />
          </FormGroup>
        ) : null}
        {change.error ? <Callout intent="danger">{detail(change.error)}</Callout> : null}
      </DialogBody>
      <DialogFooter
        actions={
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button
              intent="primary"
              disabled={!dirty}
              loading={change.isPending}
              onClick={() =>
                change.mutate({
                  params: { path: { order_id: order.id } },
                  body: {
                    qty: qty != null && qty !== order.qty ? qty : undefined,
                    limit_price: price != null && price !== order.limit_price ? price : undefined,
                  },
                })
              }
            >
              Save changes
            </Button>
          </>
        }
      />
    </Dialog>
  );
}

function CancelAll({ count }: { count: number }) {
  const [open, setOpen] = useState(false);
  useCommand("cancel-all", () => count > 0 && setOpen(true));
  const [typed, setTyped] = useState("");
  const client = useQueryClient();
  const cancel = api.useMutation("delete", "/orders", {
    onSuccess: () => {
      void invalidateTrading(client);
      void notifySuccess("All open orders canceled");
      setOpen(false);
      setTyped("");
    },
  });
  return (
    <>
      <HotkeyTip combo="shift+del">
        <Button icon="disable" intent="danger" disabled={count === 0} onClick={() => setOpen(true)}>
          Cancel all
        </Button>
      </HotkeyTip>
      <Dialog
        className="m3-danger-dialog"
        isOpen={open}
        onClose={() => setOpen(false)}
        title="Cancel every open order"
        icon="disable"
      >
        <DialogBody>
          <p>Stops every iceberg and algorithm order, then cancels every open order.</p>
          <FormGroup
            label="Type CANCEL ALL to confirm"
            labelFor="cancel-all"
            intent={
              typed.trim().length === 0
                ? "none"
                : matchesPhrase(typed, "CANCEL ALL")
                  ? "success"
                  : "danger"
            }
            helperText={
              matchesPhrase(typed, "CANCEL ALL")
                ? "Confirmation matches."
                : "Case-insensitive exact phrase required."
            }
          >
            <InputGroup
              id="cancel-all"
              placeholder="CANCEL ALL"
              value={typed}
              intent={
                typed.trim().length > 0 && !matchesPhrase(typed, "CANCEL ALL") ? "danger" : "none"
              }
              onValueChange={setTyped}
              inputRef={(el) => {
                if (el)
                  el.setAttribute(
                    "aria-invalid",
                    typed.trim().length > 0 && !matchesPhrase(typed, "CANCEL ALL")
                      ? "true"
                      : "false",
                  );
              }}
              autoFocus
            />
          </FormGroup>
          {cancel.isError ? (
            <Callout intent="danger">The orders could not be canceled</Callout>
          ) : null}
        </DialogBody>
        <DialogFooter
          actions={
            <>
              <Button onClick={() => setOpen(false)}>Cancel</Button>
              <Button
                intent="danger"
                disabled={!matchesPhrase(typed, "CANCEL ALL")}
                loading={cancel.isPending}
                onClick={() => cancel.mutate({})}
              >
                Cancel all
              </Button>
            </>
          }
        />
      </Dialog>
    </>
  );
}

function OrderDrawer({
  order,
  parent,
  onClose,
}: {
  order: Order | null;
  parent: Algo | undefined;
  onClose: () => void;
}) {
  const phone = usePhone();
  const openSymbol = useSymbolDrawer();
  const openTicket = useTicket();
  const decisions = useDecisionsQuery(100, Boolean(order));
  const [decisionOpen, setDecisionOpen] = useState<TradeDecision | null>(null);
  const matchingDecision = useMemo(() => {
    if (!order) return null;
    const clean = order.symbol.replace("/", "").toUpperCase();
    return (
      (decisions.data ?? []).find((d) => d.instrument.replace("/", "").toUpperCase() === clean) ??
      null
    );
  }, [decisions.data, order]);
  return (
    <Drawer
      className="m3-side-sheet"
      isOpen={Boolean(order)}
      onClose={onClose}
      size={phone ? "100%" : DrawerSize.STANDARD}
      enforceFocus={true}
      title={order ? `${order.side} ${quantity(order.qty)} ${order.symbol}` : ""}
      icon="exchange"
    >
      {order ? (
        <div className="drawer-pad stack">
          <div className="inline-actions">
            <Button
              small
              outlined
              icon="timeline-line-chart"
              onClick={() => {
                onClose();
                openSymbol(order.symbol);
              }}
            >
              Inspect {order.symbol}
            </Button>
            {!phone ? (
              <Button
                small
                outlined
                icon="exchange"
                onClick={() => {
                  onClose();
                  openTicket({
                    symbol: order.symbol,
                    side: order.side === "sell" ? "sell" : "buy",
                  });
                }}
              >
                Trade {order.symbol}
              </Button>
            ) : null}
          </div>
          {matchingDecision ? (
            <section className="m3-sub-card stack-xs" aria-label="Governance decision summary">
              <div className="panel-head">
                <div className="row">
                  <strong style={{ fontSize: 12.5 }}>Latest symbol decision</strong>
                  <StatusBadge kind="decision" value={matchingDecision.action} compact />
                </div>
                <Button
                  small
                  minimal
                  icon="shield"
                  onClick={() => setDecisionOpen(matchingDecision)}
                >
                  Inspect decision
                </Button>
              </div>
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
                Matched by symbol from recent decisions (limit 100; backend does not link order IDs
                to decision IDs).
              </span>
            </section>
          ) : decisions.isLoading ? (
            <StateView state="loading" rows={1} title="Checking governance decisions" />
          ) : (
            <p className="muted caption m-0">
              No recent decision matched {order.symbol} in the last 100 records (order IDs are not
              linked to decision IDs in the backend contract).
            </p>
          )}
          <section>
            <h3 className="panel-title">Lifecycle</h3>
            <HTMLTable compact className="table-full">
              <tbody>
                {stages(order).map((stage) => (
                  <tr key={stage.label}>
                    <td>{stage.label}</td>
                    <td className="num">{time(stage.at)}</td>
                  </tr>
                ))}
                <tr>
                  <td>Status</td>
                  <td>
                    <StatusBadge
                      kind="decision"
                      value={orderStatusBadgeValue(order.status)}
                      label={order.status}
                      compact
                    />
                  </td>
                </tr>
              </tbody>
            </HTMLTable>
          </section>
          {parent ? (
            <section>
              <h3 className="panel-title">
                {parent.algo.toUpperCase()} parent · {quantity(parent.qty)} {parent.symbol}
              </h3>
              <p className="num">
                Arrival {money(parent.arrival_price)} · Average {money(parent.average_price)} ·
                Slippage{" "}
                {parent.slippage_bps == null ? "—" : `${parent.slippage_bps.toFixed(1)} bps`}
              </p>
              <HTMLTable compact striped className="num table-full">
                <thead>
                  <tr>
                    <Th>Slice</Th>
                    <Th>Qty</Th>
                    <Th>Filled</Th>
                    <Th>Average</Th>
                    <Th>Status</Th>
                  </tr>
                </thead>
                <tbody>
                  {parent.children.map((child) => (
                    <tr key={child.order}>
                      <td>{child.interval + 1}</td>
                      <td>{quantity(child.qty)}</td>
                      <td>{quantity(child.filled_qty)}</td>
                      <td>{money(child.average_price)}</td>
                      <td>
                        <StatusBadge
                          kind="decision"
                          value={orderStatusBadgeValue(child.status)}
                          label={child.status}
                          compact
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </HTMLTable>
            </section>
          ) : null}
          {order.side === "sell" ? <LotPicks orderId={order.id} symbol={order.symbol} /> : null}
        </div>
      ) : null}
      <DecisionDrawer decision={decisionOpen} onClose={() => setDecisionOpen(null)} />
    </Drawer>
  );
}

type ParentCancelTarget = { kind: "algo"; item: Algo } | { kind: "iceberg"; item: Iceberg };

export function Orders() {
  const dark = useDark();
  const phone = usePhone();
  const [density] = useDensity();
  const metrics = DENSITY_METRICS[density];
  const env = useEnv();
  const stream = useStream();
  const automation = useAutomationQuery();
  const openTicket = useTicket();
  const orders = api.useQuery(
    "get",
    "/orders",
    { params: { query: { limit: 500 } } },
    { refetchInterval: 15_000 },
  );
  const algos = api.useQuery("get", "/orders/algo", undefined, { refetchInterval: 20_000 });
  const icebergs = useIcebergOrdersQuery();
  const review = useScannerReviewQuery();
  const client = useQueryClient();
  const [pendingCancels, setPendingCancels] = useState<string[]>([]);
  const [parentToCancel, setParentToCancel] = useState<ParentCancelTarget | null>(null);

  const cancel = api.useMutation("delete", "/orders/{order_id}", {
    onSuccess: () => {
      void invalidateTrading(client);
    },
  });
  const cancelAlgo = api.useMutation("delete", "/orders/algo/{algo_id}", {
    onSuccess: (data) => {
      void invalidateTrading(client);
      void notifySuccess(`Canceled ${data.algo.toUpperCase()} algo order for ${data.symbol}`);
      setParentToCancel(null);
    },
  });
  const cancelIceberg = api.useMutation("delete", "/orders/iceberg/{iceberg_id}", {
    onSuccess: (data) => {
      void invalidateTrading(client);
      void notifySuccess(`Canceled iceberg order for ${data.symbol}`);
      setParentToCancel(null);
    },
  });

  const requestCancel = (order: Order) => {
    if (phone) return;
    if (env === "paper") {
      if (pendingCancels.includes(order.id)) return;
      setPendingCancels((list) => [...list, order.id]);
      scheduleUndoable({
        message: `Canceling ${order.side} ${quantity(order.qty)} ${order.symbol}…`,
        onCommit: () => {
          setPendingCancels((list) => list.filter((id) => id !== order.id));
          cancel.mutate({ params: { path: { order_id: order.id } } });
        },
        onUndo: () => {
          setPendingCancels((list) => list.filter((id) => id !== order.id));
          void notifyInfo(`Kept ${order.symbol} order open`);
        },
      });
    } else {
      cancel.mutate(
        { params: { path: { order_id: order.id } } },
        { onSuccess: () => void notifySuccess(`Canceled ${order.symbol} order`) },
      );
    }
  };

  const [open, setOpen] = useState<Order | null>(null);
  const [changing, setChanging] = useState<Order | null>(null);
  const [selected, setSelected] = useState<Order | null>(null);
  useCommand("cancel-selected", () => {
    if (!phone && selected && WORKING.includes(selected.status)) requestCancel(selected);
  });
  const grid = useRef<GridApi<Order> | null>(null);
  const all = orders.data ?? [];
  const working = all.filter((order) => WORKING.includes(order.status));
  const algoList = algos.data ?? [];
  const icebergList = icebergs.data ?? [];
  const activeParentsCount =
    algoList.filter((a) => a.status === "working").length +
    icebergList.filter((i) => i.status === "working").length;
  const parentOf = useMemo(() => {
    const found = new Map<string, Algo>();
    for (const algo of algoList) for (const child of algo.children) found.set(child.order, algo);
    return found;
  }, [algoList]);

  const requestCancelRef = useRef(requestCancel);
  requestCancelRef.current = requestCancel;

  const theme = dark ? darkGrid : lightGrid;
  const mode = automation.data?.config.mode ?? "off";
  const openColumns = useMemo(() => {
    if (phone) return aligned(COLUMNS);
    const actions: ColDef<Order> = {
      headerName: "",
      minWidth: 120,
      sortable: false,
      cellRenderer: (params: { data?: Order }) =>
        params.data ? (
          <span className="inline-actions">
            <Button
              small
              minimal
              icon="edit"
              aria-label={`Change ${params.data.symbol} order`}
              disabled={pendingCancels.includes(params.data.id)}
              onClick={(event) => {
                event.stopPropagation();
                setChanging(params.data ?? null);
              }}
            />
            <Button
              small
              minimal
              intent="danger"
              icon="cross"
              aria-label={`Cancel ${params.data.symbol} order`}
              disabled={pendingCancels.includes(params.data.id)}
              onClick={(event) => {
                event.stopPropagation();
                if (params.data) requestCancelRef.current(params.data);
              }}
            />
          </span>
        ) : null,
    };
    return aligned([...COLUMNS, actions]);
  }, [phone, pendingCancels]);

  const handleRowActivate = (data: Order | undefined) => {
    if (!data) return;
    setSelected(data);
    setOpen(data);
    focusSymbol(data.symbol);
  };

  return (
    <div className="stack">
      <PageHeader
        title="Orders"
        glossaryKey="Orders"
        subtitle="Open orders, execution history, parent algo & iceberg schedules, and pre-open queued buy review."
        breadcrumbs={breadcrumbsForPath("/orders")}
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
              {working.length} working
            </Tag>
          </>
        }
        actions={
          !phone ? (
            <>
              <Button small intent="primary" icon="plus" onClick={() => openTicket()}>
                New order
              </Button>
              <CancelAll count={working.length} />
            </>
          ) : (
            <StatusBadge kind="mode" value="manual" label="Monitoring only on mobile" compact />
          )
        }
      />

      {phone ? (
        <Callout intent="primary" icon="mobile-phone" compact>
          Mobile view is monitoring-first. Order submission, modification, and cancellation are
          restricted to desktop viewports.
        </Callout>
      ) : null}

      {cancel.error ? <Callout intent="danger">{detail(cancel.error)}</Callout> : null}
      {cancelAlgo.error || cancelIceberg.error ? (
        <Callout intent="danger">{detail(cancelAlgo.error ?? cancelIceberg.error)}</Callout>
      ) : null}

      <Tabs id="orders" renderActiveTabPanelOnly>
        <Tab
          id="open"
          title={`Open (${working.length})`}
          panel={
            <SectionCard
              id="orders-open"
              title="Working orders"
              subtitle="Click or press Enter/Space on a row to inspect order lifecycle, parent slices, and symbol decision."
            >
              <Loadable
                query={orders}
                isEmpty={working.length === 0}
                empty="No open orders"
                emptyIcon="exchange"
                emptyAction={
                  !phone ? (
                    <Button small outlined icon="plus" onClick={() => openTicket()}>
                      New order
                    </Button>
                  ) : undefined
                }
              >
                <AgGridReact<Order>
                  theme={theme}
                  rowData={working}
                  columnDefs={openColumns}
                  rowHeight={metrics.rowHeight}
                  headerHeight={metrics.headerHeight}
                  domLayout="autoHeight"
                  getRowId={(params) => params.data.id}
                  getRowClass={(params) =>
                    params.data && pendingCancels.includes(params.data.id)
                      ? "pending-cancel"
                      : undefined
                  }
                  onRowClicked={(event) => handleRowActivate(event.data)}
                  onCellKeyDown={(event: CellKeyDownEvent<Order>) => {
                    const rawEvent = event.event as KeyboardEvent | undefined;
                    if (!rawEvent || !event.data) return;
                    if (rawEvent.key === "Enter" || rawEvent.key === " ") {
                      rawEvent.preventDefault();
                      handleRowActivate(event.data);
                    }
                  }}
                  overlayNoRowsTemplate="No open orders"
                  autoSizeStrategy={{ type: "fitGridWidth" }}
                />
              </Loadable>
            </SectionCard>
          }
        />

        <Tab
          id="parents"
          title={`Parent Algo & Iceberg (${activeParentsCount})`}
          panel={
            <div className="stack">
              <SectionCard
                id="orders-algo-parents"
                title="Algorithm orders (TWAP / VWAP / Shortfall)"
                subtitle="Native scheduled execution parents and child slice progress."
              >
                <Loadable
                  query={algos}
                  rows={3}
                  isEmpty={algoList.length === 0}
                  empty="No algorithm parent orders recorded."
                  emptyIcon="automatic-updates"
                >
                  <HTMLTable compact striped className="num table-full">
                    <thead>
                      <tr>
                        <Th>Created</Th>
                        <Th>Algo</Th>
                        <Th>Symbol</Th>
                        <Th>Side</Th>
                        <Th className="right">Qty</Th>
                        <Th className="right">Duration</Th>
                        <Th className="right">Arrival</Th>
                        <Th className="right">Avg fill</Th>
                        <Th className="right">Slippage</Th>
                        <Th>Slices</Th>
                        <Th>Status</Th>
                        {!phone ? <th /> : null}
                      </tr>
                    </thead>
                    <tbody>
                      {algoList.map((algo) => (
                        <tr key={algo.id}>
                          <td>{time(algo.created)}</td>
                          <td>{algo.algo.toUpperCase()}</td>
                          <td>{algo.symbol}</td>
                          <td>{algo.side.toUpperCase()}</td>
                          <td className="right">{quantity(algo.qty)}</td>
                          <td className="right">{algo.duration}m</td>
                          <td className="right">{money(algo.arrival_price)}</td>
                          <td className="right">{money(algo.average_price)}</td>
                          <td className="right">
                            {algo.slippage_bps == null
                              ? "—"
                              : `${algo.slippage_bps.toFixed(1)} bps`}
                          </td>
                          <td>
                            {algo.children.length} / {algo.intervals.length}
                          </td>
                          <td>
                            <StatusBadge
                              kind="decision"
                              value={orderStatusBadgeValue(algo.status)}
                              label={algo.status}
                              compact
                            />
                          </td>
                          {!phone ? (
                            <td className="right">
                              {algo.status === "working" ? (
                                <Button
                                  small
                                  minimal
                                  intent="danger"
                                  icon="cross"
                                  onClick={() => setParentToCancel({ kind: "algo", item: algo })}
                                >
                                  Cancel
                                </Button>
                              ) : null}
                            </td>
                          ) : null}
                        </tr>
                      ))}
                    </tbody>
                  </HTMLTable>
                </Loadable>
              </SectionCard>

              <SectionCard
                id="orders-icebergs"
                title="Iceberg orders"
                subtitle="Reserve-size staged limit orders managed by the execution desk."
              >
                <Loadable
                  query={icebergs}
                  rows={3}
                  isEmpty={icebergList.length === 0}
                  empty="No iceberg orders recorded."
                  emptyIcon="layers"
                >
                  <HTMLTable compact striped className="num table-full">
                    <thead>
                      <tr>
                        <Th>Created</Th>
                        <Th>Symbol</Th>
                        <Th>Side</Th>
                        <Th className="right">Total qty</Th>
                        <Th className="right">Display qty</Th>
                        <Th className="right">Filled</Th>
                        <Th className="right">Limit</Th>
                        <Th className="right">Avg fill</Th>
                        <Th>TIF</Th>
                        <Th>Slices</Th>
                        <Th>Status</Th>
                        {!phone ? <th /> : null}
                      </tr>
                    </thead>
                    <tbody>
                      {icebergList.map((ice) => (
                        <tr key={ice.id}>
                          <td>{time(ice.created)}</td>
                          <td>{ice.symbol}</td>
                          <td>{ice.side.toUpperCase()}</td>
                          <td className="right">{quantity(ice.qty)}</td>
                          <td className="right">{quantity(ice.display_qty)}</td>
                          <td className="right">{quantity(ice.filled_qty)}</td>
                          <td className="right">{money(ice.limit_price)}</td>
                          <td className="right">{money(ice.average_price)}</td>
                          <td>{ice.time_in_force.toUpperCase()}</td>
                          <td>{ice.slices.length}</td>
                          <td>
                            <StatusBadge
                              kind="decision"
                              value={orderStatusBadgeValue(ice.status)}
                              label={ice.status}
                              compact
                            />
                          </td>
                          {!phone ? (
                            <td className="right">
                              {ice.status === "working" ? (
                                <Button
                                  small
                                  minimal
                                  intent="danger"
                                  icon="cross"
                                  onClick={() => setParentToCancel({ kind: "iceberg", item: ice })}
                                >
                                  Cancel
                                </Button>
                              ) : null}
                            </td>
                          ) : null}
                        </tr>
                      ))}
                    </tbody>
                  </HTMLTable>
                </Loadable>
              </SectionCard>
            </div>
          }
        />

        <Tab
          id="review"
          title="Pre-open review"
          panel={
            <SectionCard
              id="orders-preopen-review"
              title="Pre-open queued buy review"
              subtitle="Overnight news & Shariah re-check on queued buys prior to market open."
              badge={
                review.data ? (
                  <Tag minimal round className="num">
                    Checked {review.data.checked} · Cancelled {review.data.cancelled.length}
                  </Tag>
                ) : null
              }
            >
              {review.isLoading ? (
                <StateView state="loading" rows={3} title="Loading pre-open review" />
              ) : review.isError ? (
                <StateView
                  state="unavailable"
                  message="Pre-open review unavailable while backend is offline."
                  onRetry={() => review.refetch()}
                />
              ) : !review.data ? (
                <StateView
                  state="empty"
                  icon="history"
                  message="No pre-open queued buy review has run yet."
                />
              ) : (
                <div className="stack-sm">
                  <div className="m3-badge-row num">
                    <span className="muted">Reviewed at {time(review.data.time)}</span>
                    {review.data.opens ? (
                      <span className="muted">Market opens {review.data.opens}</span>
                    ) : null}
                    <StatusBadge
                      kind="risk"
                      value={review.data.cancelled.length > 0 ? "warn" : "normal"}
                      label={
                        review.data.cancelled.length > 0
                          ? `${review.data.cancelled.length} cancelled`
                          : "All queued buys clear"
                      }
                      compact
                    />
                  </div>
                  {review.data.cancelled.length === 0 ? (
                    <StateView
                      state="empty"
                      icon="tick-circle"
                      message={`Reviewed ${review.data.checked} queued buys; none required cancellation.`}
                    />
                  ) : (
                    <HTMLTable compact striped className="table-full">
                      <thead>
                        <tr>
                          <Th>Symbol</Th>
                          <Th>Order ID</Th>
                          <Th>Trigger</Th>
                          <Th>Headline</Th>
                        </tr>
                      </thead>
                      <tbody>
                        {review.data.cancelled.map((item) => (
                          <tr key={item.order_id}>
                            <td>
                              <strong>{item.symbol}</strong>
                            </td>
                            <td className="num muted">{item.order_id}</td>
                            <td>
                              <StatusBadge
                                kind="risk"
                                value="critical"
                                label={item.label}
                                compact
                              />
                            </td>
                            <td>{item.headline}</td>
                          </tr>
                        ))}
                      </tbody>
                    </HTMLTable>
                  )}
                </div>
              )}
            </SectionCard>
          }
        />

        <Tab
          id="history"
          title="History"
          panel={
            <SectionCard
              id="orders-history"
              title="Order history"
              actions={
                all.length > 0 ? (
                  <Button
                    small
                    icon="download"
                    onClick={() => grid.current?.exportDataAsCsv({ fileName: "orders.csv" })}
                  >
                    Export CSV
                  </Button>
                ) : null
              }
            >
              <Loadable
                query={orders}
                isEmpty={all.length === 0}
                empty="No orders recorded yet"
                emptyIcon="history"
              >
                <AgGridReact<Order>
                  theme={theme}
                  rowData={all}
                  columnDefs={aligned(COLUMNS).map((column) => ({
                    ...column,
                    filter: true,
                    floatingFilter: true,
                  }))}
                  rowHeight={metrics.rowHeight}
                  headerHeight={metrics.headerHeight}
                  domLayout="normal"
                  getRowId={(params) => params.data.id}
                  onGridReady={(event) => {
                    grid.current = event.api;
                  }}
                  onRowClicked={(event) => handleRowActivate(event.data)}
                  onCellKeyDown={(event: CellKeyDownEvent<Order>) => {
                    const rawEvent = event.event as KeyboardEvent | undefined;
                    if (!rawEvent || !event.data) return;
                    if (rawEvent.key === "Enter" || rawEvent.key === " ") {
                      rawEvent.preventDefault();
                      handleRowActivate(event.data);
                    }
                  }}
                  overlayNoRowsTemplate="No orders yet"
                  autoSizeStrategy={{ type: "fitGridWidth" }}
                  containerStyle={{ height: 520 }}
                />
              </Loadable>
            </SectionCard>
          }
        />
      </Tabs>

      <OrderDrawer
        order={open}
        parent={open ? parentOf.get(open.id) : undefined}
        onClose={() => setOpen(null)}
      />
      <ChangeOrder order={changing} onClose={() => setChanging(null)} />

      <Alert
        isOpen={Boolean(parentToCancel)}
        intent="danger"
        icon="warning-sign"
        confirmButtonText="Stop parent & cancel open slice"
        cancelButtonText="Keep running"
        loading={cancelAlgo.isPending || cancelIceberg.isPending}
        onCancel={() => setParentToCancel(null)}
        onConfirm={() => {
          if (!parentToCancel) return;
          if (parentToCancel.kind === "algo") {
            cancelAlgo.mutate({ params: { path: { algo_id: parentToCancel.item.id } } });
          } else {
            cancelIceberg.mutate({ params: { path: { iceberg_id: parentToCancel.item.id } } });
          }
        }}
      >
        {parentToCancel ? (
          <p>
            Stop the{" "}
            {parentToCancel.kind === "algo"
              ? `${parentToCancel.item.algo.toUpperCase()} algo`
              : "iceberg"}{" "}
            parent order ({parentToCancel.item.side.toUpperCase()}{" "}
            {quantity(parentToCancel.item.qty)} {parentToCancel.item.symbol}) and cancel any working
            child slice? Already filled shares remain filled.
          </p>
        ) : null}
      </Alert>
    </div>
  );
}
