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
  NumericInput,
  Tab,
  Tabs,
  Tag,
} from "@blueprintjs/core";
import { useQueryClient } from "@tanstack/react-query";
import type { ColDef, GridApi } from "ag-grid-community";
import { AgGridReact } from "ag-grid-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, detail } from "../api/client";
import { invalidateTrading } from "../api/invalidation";
import { useDecisionsQuery } from "../api/queries";
import type { components } from "../api/schema";
import { moneyCell, numClass, quantityCell, timeCell } from "../components/cells";
import { Explained, Th } from "../components/Explained";
import { aligned, darkGrid, lightGrid } from "../components/Grid";
import {
  DecisionDrawer,
  decisionActionMeta,
  type TradeDecision,
} from "../components/intelligence/DecisionDetail";
import { Loadable } from "../components/Loadable";
import { money, quantity, time } from "../format";
import { matchesPhrase } from "../forms/validation";
import { page } from "../glossary";
import { focusSymbol, useCommand } from "../shell/commands";
import { ENV_COLUMN } from "../shell/EnvChip";
import { useEnv } from "../shell/env";
import { HotkeyTip } from "../shell/HotkeyTip";
import { useSymbolDrawer } from "../shell/symbolDrawer";
import { useDark } from "../shell/theme";
import { useTicket } from "../shell/ticket";
import { notifyInfo, notifySuccess, scheduleUndoable } from "../toaster";
import { LotPicks } from "./Ledger";

type Order = components["schemas"]["Order"];
type Algo = components["schemas"]["Algo"];

const WORKING = ["new", "accepted", "partially_filled", "held", "pending_new", "pending_replace"];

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
  { field: "status", headerName: "Status" },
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
  const openSymbol = useSymbolDrawer();
  const openTicket = useTicket();
  const decisions = useDecisionsQuery(50, Boolean(order));
  const [decisionOpen, setDecisionOpen] = useState<TradeDecision | null>(null);
  const matchingDecision = useMemo(() => {
    if (!order) return null;
    const clean = order.symbol.replace("/", "").toUpperCase();
    return (
      (decisions.data ?? []).find((d) => d.instrument.replace("/", "").toUpperCase() === clean) ??
      null
    );
  }, [decisions.data, order]);
  const meta = matchingDecision ? decisionActionMeta(matchingDecision.action) : null;
  return (
    <Drawer
      className="m3-side-sheet"
      isOpen={Boolean(order)}
      onClose={onClose}
      size={DrawerSize.STANDARD}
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
          </div>
          {matchingDecision && meta ? (
            <section className="m3-sub-card stack-xs" aria-label="Governance decision summary">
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
                  Inspect decision
                </Button>
              </div>
              <div className="m3-badge-row num">
                <span className="muted">{matchingDecision.strategy}</span>
                <span className="muted">{matchingDecision.as_of}</span>
                <Tag
                  minimal
                  intent={matchingDecision.risk_assessment.approved ? "success" : "danger"}
                >
                  Risk {matchingDecision.risk_assessment.approved ? "OK" : "Block"}
                </Tag>
                <Tag
                  minimal
                  intent={matchingDecision.shariah_assessment.allowed ? "success" : "danger"}
                >
                  Shariah {matchingDecision.shariah_assessment.allowed ? "OK" : "Block"}
                </Tag>
              </div>
            </section>
          ) : null}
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
                    <Tag minimal>{order.status}</Tag>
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
                      <td>{child.status}</td>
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

export function Orders() {
  const dark = useDark();
  const env = useEnv();
  const openTicket = useTicket();
  const orders = api.useQuery(
    "get",
    "/orders",
    { params: { query: { limit: 500 } } },
    { refetchInterval: 15_000 },
  );
  const algos = api.useQuery("get", "/orders/algo");
  const client = useQueryClient();
  const [pendingCancels, setPendingCancels] = useState<string[]>([]);
  const cancel = api.useMutation("delete", "/orders/{order_id}", {
    onSuccess: () => {
      void invalidateTrading(client);
    },
  });

  const requestCancel = (order: Order) => {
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
    if (selected && WORKING.includes(selected.status)) requestCancel(selected);
  });
  const grid = useRef<GridApi<Order> | null>(null);
  const all = orders.data ?? [];
  const working = all.filter((order) => WORKING.includes(order.status));
  const parentOf = useMemo(() => {
    const found = new Map<string, Algo>();
    for (const algo of algos.data ?? [])
      for (const child of algo.children) found.set(child.order, algo);
    return found;
  }, [algos.data]);
  const actions: ColDef<Order> = {
    headerName: "",
    minWidth: 150,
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
              if (params.data) requestCancel(params.data);
            }}
          />
        </span>
      ) : null,
  };
  const theme = dark ? darkGrid : lightGrid;
  return (
    <div className="stack">
      <div className="view-head">
        <h1 className="panel-title m-0">
          <Explained text={page("Orders")}>Orders</Explained>
        </h1>
        <CancelAll count={working.length} />
      </div>
      {cancel.error ? <Callout intent="danger">{detail(cancel.error)}</Callout> : null}
      <Tabs id="orders" renderActiveTabPanelOnly>
        <Tab
          id="open"
          title={`Open (${working.length})`}
          panel={
            <div className="panel">
              <Loadable
                query={orders}
                isEmpty={working.length === 0}
                empty="No open orders"
                emptyIcon="exchange"
                emptyAction={
                  <Button small outlined icon="plus" onClick={() => openTicket()}>
                    New order
                  </Button>
                }
              >
                <AgGridReact<Order>
                  theme={theme}
                  rowData={working}
                  columnDefs={aligned([...COLUMNS, actions])}
                  domLayout="autoHeight"
                  getRowId={(params) => params.data.id}
                  getRowClass={(params) =>
                    params.data && pendingCancels.includes(params.data.id)
                      ? "pending-cancel"
                      : undefined
                  }
                  onRowClicked={(event) => {
                    setSelected(event.data ?? null);
                    setOpen(event.data ?? null);
                    if (event.data) focusSymbol(event.data.symbol);
                  }}
                  overlayNoRowsTemplate="No open orders"
                  autoSizeStrategy={{ type: "fitGridWidth" }}
                />
              </Loadable>
            </div>
          }
        />
        <Tab
          id="history"
          title="History"
          panel={
            <div className="panel stack">
              <Loadable
                query={orders}
                isEmpty={all.length === 0}
                empty="No orders recorded yet"
                emptyIcon="history"
              >
                <div className="inline-actions">
                  <Button
                    small
                    icon="download"
                    onClick={() => grid.current?.exportDataAsCsv({ fileName: "orders.csv" })}
                  >
                    Export CSV
                  </Button>
                </div>
                <AgGridReact<Order>
                  theme={theme}
                  rowData={all}
                  columnDefs={aligned(COLUMNS).map((column) => ({
                    ...column,
                    filter: true,
                    floatingFilter: true,
                  }))}
                  domLayout="normal"
                  getRowId={(params) => params.data.id}
                  onGridReady={(event) => {
                    grid.current = event.api;
                  }}
                  onRowClicked={(event) => {
                    setSelected(event.data ?? null);
                    setOpen(event.data ?? null);
                    if (event.data) focusSymbol(event.data.symbol);
                  }}
                  overlayNoRowsTemplate="No orders yet"
                  autoSizeStrategy={{ type: "fitGridWidth" }}
                  containerStyle={{ height: 520 }}
                />
              </Loadable>
            </div>
          }
        />
      </Tabs>
      <OrderDrawer
        order={open}
        parent={open ? parentOf.get(open.id) : undefined}
        onClose={() => setOpen(null)}
      />
      <ChangeOrder order={changing} onClose={() => setChanging(null)} />
    </div>
  );
}
