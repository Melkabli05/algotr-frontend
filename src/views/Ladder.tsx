import {
  Alert,
  Button,
  Callout,
  ContextMenu,
  HTMLTable,
  Menu,
  MenuItem,
  PopoverNext,
  Tag,
} from "@blueprintjs/core";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api, detail } from "../api/client";
import { invalidateTrading } from "../api/invalidation";
import type { components } from "../api/schema";
import { Th } from "../components/Explained";
import { money, quantity } from "../format";
import { useEnv } from "../shell/env";
import { usePhone } from "../shell/mobile";
import { useTicket } from "../shell/ticket";
import { notifySuccess } from "../toaster";
import { QuickOrder } from "./QuickOrder";

type Order = components["schemas"]["Order"];

interface Rung {
  price: number;
  size: number;
  total: number;
}

type Side = "ask" | "bid";

const WORKING = ["new", "accepted", "partially_filled", "held", "pending_new"];

export function nearest(price: number, levels: number[]): number | null {
  let best: number | null = null;
  for (const level of levels)
    if (best == null || Math.abs(level - price) < Math.abs(best - price)) best = level;
  return best;
}

export function dragQuantity(rungs: Rung[], from: number, to: number): number {
  const last = Math.max(from, to);
  const first = Math.min(from, to);
  return rungs.slice(first, last + 1).reduce((sum, rung) => sum + rung.size, 0);
}

const same = (a: string, b: string) => a.replace("/", "") === b.replace("/", "");

function Ticket({
  symbol,
  side,
  price,
  qty,
  mid,
  disabled,
  children,
}: {
  symbol: string;
  side: "buy" | "sell";
  price: number;
  qty?: number;
  mid: number;
  disabled?: boolean;
  children: React.ReactElement;
}) {
  if (disabled) return children;
  return (
    <PopoverNext
      placement="left"
      content={
        <div className="m3-popover-pad">
          <QuickOrder symbol={symbol} mid={mid} initial={{ side, price, qty }} />
        </div>
      }
    >
      {children}
    </PopoverNext>
  );
}

export function Ladder({
  symbol,
  asks,
  bids,
  mid,
  spread,
}: {
  symbol: string;
  asks: Rung[];
  bids: Rung[];
  mid: number;
  spread: number;
}) {
  const phone = usePhone();
  const env = useEnv();
  const ticket = useTicket();
  const client = useQueryClient();
  const orders = api.useQuery(
    "get",
    "/orders",
    { params: { query: { limit: 100 } } },
    {
      refetchInterval: 5_000,
    },
  );
  const alert = api.useMutation("post", "/alerts/price", {
    onSuccess: (_data, vars) => {
      void client.invalidateQueries({ queryKey: ["get", "/alerts/settings"] });
      void notifySuccess(`Alert set for ${vars.body.symbol} at ${money(vars.body.price)}`);
    },
  });
  const change = api.useMutation("patch", "/orders/{order_id}", {
    onSuccess: () => {
      void invalidateTrading(client);
      void notifySuccess("Order limit price updated");
    },
  });

  const [drag, setDrag] = useState<{ side: Side; from: number; to: number } | null>(null);
  const [moving, setMoving] = useState<{ order: Order; price: number } | null>(null);
  // Keyboard-accessible level selection and order-move target state
  const [kbRange, setKbRange] = useState<{ side: Side; from: number; to: number } | null>(null);
  const [kbFocused, setKbFocused] = useState<{ side: Side; index: number; rung: Rung } | null>(
    null,
  );
  const [orderToMove, setOrderToMove] = useState<Order | null>(null);

  const top = [...asks].reverse();
  const levels = [...top, ...bids].map((rung) => rung.price);
  const deepest = Math.max(
    1e-12,
    ...asks.map((rung) => rung.total),
    ...bids.map((rung) => rung.total),
  );
  const working = (orders.data ?? []).filter(
    (order) => WORKING.includes(order.status) && same(order.symbol, symbol) && order.limit_price,
  );
  const at = new Map<number, Order[]>();
  for (const order of working) {
    const level = nearest(Number(order.limit_price), levels);
    if (level != null) at.set(level, [...(at.get(level) ?? []), order]);
  }

  const move = (order: Order, price: number) => {
    if (phone) return;
    if (env === "paper") {
      change.mutate({ params: { path: { order_id: order.id } }, body: { limit_price: price } });
      setOrderToMove(null);
    } else {
      setMoving({ order, price });
    }
  };

  const finishDrag = () => {
    if (phone || !drag) {
      setDrag(null);
      return;
    }
    const rungs = drag.side === "ask" ? asks : bids;
    const qty = dragQuantity(rungs, drag.from, drag.to);
    setDrag(null);
    if (qty > 0) ticket({ symbol, side: drag.side === "ask" ? "buy" : "sell", qty, route: "twap" });
  };

  const kbSelectedQty = kbRange
    ? dragQuantity(kbRange.side === "ask" ? asks : bids, kbRange.from, kbRange.to)
    : 0;

  const toggleKbLevel = (side: Side, index: number, rung: Rung) => {
    setKbFocused({ side, index, rung });
    if (phone) return;
    setKbRange((prev) => {
      if (!prev || prev.side !== side) {
        return { side, from: index, to: index };
      }
      if (prev.from === index && prev.to === index) {
        return null;
      }
      return { side, from: prev.from, to: index };
    });
  };

  const row = (rung: Rung, side: Side, index: number) => {
    const action = side === "ask" ? "buy" : "sell";
    const activeRange = drag ?? kbRange;
    const selected =
      activeRange?.side === side &&
      index >= Math.min(activeRange.from, activeRange.to) &&
      index <= Math.max(activeRange.from, activeRange.to);
    const isFocused = kbFocused?.side === side && kbFocused.index === index;
    const here = at.get(rung.price) ?? [];
    const rungContent = (
      <>
        <td className={side === "ask" ? "loss" : "gain"}>
          <Ticket symbol={symbol} side={action} price={rung.price} mid={mid} disabled={phone}>
            <button
              type="button"
              className="rung-button"
              aria-label={`${side === "ask" ? "Ask" : "Bid"} price ${money(rung.price)}`}
              onFocus={() => setKbFocused({ side, index, rung })}
            >
              {money(rung.price)}
            </button>
          </Ticket>
        </td>
        <td>
          <Ticket
            symbol={symbol}
            side={action}
            price={rung.price}
            qty={rung.size}
            mid={mid}
            disabled={phone}
          >
            <button
              type="button"
              className="rung-button"
              aria-label={`${side === "ask" ? "Ask" : "Bid"} size ${quantity(rung.size)} at ${money(rung.price)}`}
              onFocus={() => setKbFocused({ side, index, rung })}
            >
              {quantity(rung.size)}
            </button>
          </Ticket>
        </td>
        <td>{quantity(rung.total)}</td>
        <td
          className="depth-cell"
          onMouseDown={() => !phone && setDrag({ side, from: index, to: index })}
          onMouseEnter={() => !phone && drag?.side === side && setDrag({ ...drag, to: index })}
          onMouseUp={finishDrag}
          title={
            phone ? "Depth bar" : "Drag across levels or use Select level button to slice as a TWAP"
          }
        >
          <span
            className={`depth-bar depth-${side}`}
            style={{ width: `${(rung.total / deepest) * 100}%` }}
          />
          <button
            type="button"
            className="rung-button"
            aria-pressed={selected || isFocused}
            aria-label={`Select ${side} level ${money(rung.price)} (${quantity(rung.total)} cumulative)`}
            onClick={() => toggleKbLevel(side, index, rung)}
          >
            {selected ? "Selected" : "Select"}
          </button>
        </td>
        <td>
          <div className="inline-actions">
            {here.map((order) => (
              <Tag
                key={order.id}
                minimal
                interactive={!phone}
                intent={order.side === "buy" ? "success" : "danger"}
                draggable={!phone}
                onDragStart={(event: React.DragEvent) =>
                  !phone && event.dataTransfer.setData("text/order", order.id)
                }
                title={
                  phone
                    ? `${order.side} ${quantity(order.qty ?? 0)}`
                    : "Drag or select Move to reprice this working order"
                }
              >
                {order.side} {quantity(order.qty ?? 0)}
              </Tag>
            ))}
            {!phone &&
              here.map((order) => (
                <Button
                  key={`${order.id}-move`}
                  small
                  minimal
                  icon="move"
                  active={orderToMove?.id === order.id}
                  aria-label={`Select ${order.side} order at ${money(rung.price)} to move`}
                  onClick={() => setOrderToMove((prev) => (prev?.id === order.id ? null : order))}
                >
                  Move
                </Button>
              ))}
            {!phone && orderToMove && Number(orderToMove.limit_price) !== rung.price ? (
              <Button
                small
                outlined
                intent="primary"
                aria-label={`Move ${orderToMove.side} order to ${money(rung.price)}`}
                onClick={() => move(orderToMove, rung.price)}
              >
                Move here
              </Button>
            ) : null}
          </div>
        </td>
      </>
    );

    if (phone) {
      return (
        <tr key={`${side}${rung.price}`} className={`rung ${selected ? "rung-selected" : ""}`}>
          {rungContent}
        </tr>
      );
    }

    return (
      <ContextMenu
        key={`${side}${rung.price}`}
        tagName="tr"
        className={`rung ${selected ? "rung-selected" : ""}`}
        onDragOver={(event: React.DragEvent) => event.preventDefault()}
        onDrop={(event: React.DragEvent) => {
          const id = event.dataTransfer.getData("text/order");
          const order = working.find((item) => item.id === id);
          if (order && Number(order.limit_price) !== rung.price) move(order, rung.price);
        }}
        content={
          <Menu>
            <MenuItem
              icon="arrow-up"
              text={`Buy at ${money(rung.price)}`}
              onClick={() => ticket({ symbol, side: "buy", price: rung.price })}
            />
            <MenuItem
              icon="arrow-down"
              text={`Sell at ${money(rung.price)}`}
              onClick={() => ticket({ symbol, side: "sell", price: rung.price })}
            />
            <MenuItem
              icon="notifications"
              text={`Alert when ${symbol} reaches ${money(rung.price)}`}
              onClick={() =>
                alert.mutate({ body: { symbol, above: rung.price >= mid, price: rung.price } })
              }
            />
            <MenuItem
              icon="clipboard"
              text="Copy price"
              onClick={() => {
                void navigator.clipboard?.writeText(String(rung.price));
                void notifySuccess(`Copied ${money(rung.price)}`);
              }}
            />
          </Menu>
        }
      >
        {rungContent}
      </ContextMenu>
    );
  };

  return (
    <div className="stack-xs">
      {!phone && (kbFocused || kbRange || orderToMove) ? (
        <section className="m3-sub-card panel-head" aria-label="Selected ladder level controls">
          <div className="m3-badge-row num">
            {kbFocused ? (
              <span>
                Focused {kbFocused.side === "ask" ? "Ask" : "Bid"}:{" "}
                <strong>{money(kbFocused.rung.price)}</strong> × {quantity(kbFocused.rung.size)}
              </span>
            ) : null}
            {kbRange && kbSelectedQty > 0 ? (
              <Tag minimal round intent="primary">
                TWAP range: {quantity(kbSelectedQty)} {symbol}
              </Tag>
            ) : null}
            {orderToMove ? (
              <Tag minimal round intent="warning">
                Moving {orderToMove.side} {quantity(orderToMove.qty ?? 0)} — select target row Move
                here
              </Tag>
            ) : null}
          </div>
          <div className="inline-actions">
            {kbFocused ? (
              <>
                <Button
                  small
                  intent="success"
                  onClick={() =>
                    ticket({
                      symbol,
                      side: "buy",
                      price: kbFocused.rung.price,
                      qty: kbFocused.rung.size,
                    })
                  }
                >
                  Buy @ {money(kbFocused.rung.price)}
                </Button>
                <Button
                  small
                  intent="danger"
                  onClick={() =>
                    ticket({
                      symbol,
                      side: "sell",
                      price: kbFocused.rung.price,
                      qty: kbFocused.rung.size,
                    })
                  }
                >
                  Sell @ {money(kbFocused.rung.price)}
                </Button>
              </>
            ) : null}
            {kbRange && kbSelectedQty > 0 ? (
              <Button
                small
                intent="primary"
                onClick={() => {
                  ticket({
                    symbol,
                    side: kbRange.side === "ask" ? "buy" : "sell",
                    qty: kbSelectedQty,
                    route: "twap",
                  });
                  setKbRange(null);
                }}
              >
                Submit TWAP ({quantity(kbSelectedQty)})
              </Button>
            ) : null}
            {kbRange || orderToMove ? (
              <Button
                small
                minimal
                onClick={() => {
                  setKbRange(null);
                  setOrderToMove(null);
                }}
              >
                Clear
              </Button>
            ) : null}
          </div>
        </section>
      ) : null}

      <HTMLTable
        compact
        className="num ladder table-full"
        onMouseLeave={() => setDrag(null)}
        aria-label={`${symbol} order book ladder`}
      >
        <thead>
          <tr>
            <Th>Price</Th>
            <Th>Size</Th>
            <Th>Total</Th>
            <Th>Depth</Th>
            <Th>Mine</Th>
          </tr>
        </thead>
        <tbody>
          {top.map((rung, index) => row(rung, "ask", top.length - 1 - index))}
          <tr>
            <td colSpan={5} className="muted">
              Mid {money(mid)} · spread {spread.toFixed(2)} bps
            </td>
          </tr>
          {bids.map((rung, index) => row(rung, "bid", index))}
        </tbody>
      </HTMLTable>
      {change.isError ? (
        <Callout intent="danger" compact>
          {detail(change.error)}
        </Callout>
      ) : null}
      {alert.isError ? (
        <Callout intent="danger" compact>
          {detail(alert.error)}
        </Callout>
      ) : null}
      <Alert
        isOpen={Boolean(moving)}
        intent="danger"
        icon="lock"
        confirmButtonText="Move the order"
        cancelButtonText="Keep it"
        onCancel={() => setMoving(null)}
        onConfirm={() => {
          if (moving)
            change.mutate({
              params: { path: { order_id: moving.order.id } },
              body: { limit_price: moving.price },
            });
          setMoving(null);
          setOrderToMove(null);
        }}
      >
        <p>
          Move the live {moving?.order.side} order of {quantity(moving?.order.qty ?? 0)} {symbol}{" "}
          from {money(Number(moving?.order.limit_price))} to {money(moving?.price)}?
        </p>
      </Alert>
    </div>
  );
}
