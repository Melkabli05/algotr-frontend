import { Button, FormGroup, HTMLTable, NumericInput } from "@blueprintjs/core";
import { useState } from "react";
import { api } from "../api/client";
import { StatusBadge } from "../components/StatusBadge";
import { money, percent, quantity } from "../format";
import { usePhone } from "../shell/mobile";
import { useTicket } from "../shell/ticket";

export function sharesFor(target: number, value: number, price: number, equity: number): number {
  if (price <= 0 || equity <= 0) return 0;
  return (target * equity - value) / price;
}

export function weightAfter(shares: number, value: number, price: number, equity: number): number {
  return equity > 0 ? (value + shares * price) / equity : 0;
}

function Effect({ symbol, shares, price }: { symbol: string; shares: number; price: number }) {
  const found = api.useQuery(
    "post",
    "/risk/what-if",
    {
      body: {
        symbol:
          symbol.endsWith("USD") && !symbol.includes("/") ? `${symbol.slice(0, -3)}/USD` : symbol,
        side: shares >= 0 ? "buy" : "sell",
        qty: Math.abs(shares),
        price,
      },
    },
    { retry: false },
  );
  if (!found.data)
    return found.isFetching ? <span className="muted">Working out the effect…</span> : null;
  return (
    <div className="stack-xs">
      <div className="m3-badge-row">
        <StatusBadge kind="dataNature" value="hypothetical" compact />
        <span className="muted caption">Computed on demand — not persisted</span>
      </div>
      <HTMLTable compact className="num table-full">
        <tbody>
          {found.data.changes
            .filter((change) => change.unit !== "dollars")
            .map((change) => (
              <tr key={change.name}>
                <td>{change.name}</td>
                <td>
                  {change.before == null ? "—" : percent(change.before, 1)} →{" "}
                  {change.after == null ? "—" : percent(change.after, 1)}
                  {change.cap != null ? (
                    <span className="muted">
                      {" "}
                      ({change.after != null ? percent(change.after / change.cap, 0) : "—"} of the
                      limit)
                    </span>
                  ) : null}
                </td>
              </tr>
            ))}
        </tbody>
      </HTMLTable>
    </div>
  );
}

const TARGET_CHIPS = [0, 5, 10, 15, 20];

export function Sizing({
  symbol,
  value,
  price,
  equity,
  whole,
  onOpenTicket,
}: {
  symbol: string;
  value: number;
  price: number;
  equity: number;
  whole: boolean;
  onOpenTicket?: () => void;
}) {
  const phone = usePhone();
  const openTicket = useTicket();
  const [target, setTarget] = useState<number | null>(null);
  const [shares, setShares] = useState<number | null>(null);

  const currentWeightPct = equity > 0 ? (value / equity) * 100 : 0;

  const applyTarget = (next: number | null) => {
    setTarget(next);
    if (next == null) {
      setShares(null);
      return;
    }
    const raw = sharesFor(next / 100, value, price, equity);
    const synced = whole ? Math.trunc(raw) : Number(raw.toFixed(4));
    setShares(synced);
  };

  const applyShares = (next: number | null) => {
    setShares(next);
    if (next == null) {
      setTarget(null);
      return;
    }
    const nextWeight = Math.max(0, weightAfter(next, value, price, equity) * 100);
    setTarget(Number(nextWeight.toFixed(1)));
  };

  const orderDelta = shares;
  const orderSymbol =
    symbol.endsWith("USD") && !symbol.includes("/") ? `${symbol.slice(0, -3)}/USD` : symbol;
  return (
    <section className="stack-sm">
      <div className="panel-head">
        <h3 className="panel-title m-0">Sizing</h3>
        <span className="muted num">
          Current: {currentWeightPct.toFixed(1)}% ({money(value)})
        </span>
      </div>
      <div className="m3-quick-chips">
        {TARGET_CHIPS.map((pct) => (
          <Button key={pct} small outlined active={target === pct} onClick={() => applyTarget(pct)}>
            {pct === 0 ? "0% Close" : `${pct}%`}
          </Button>
        ))}
      </div>
      <div className="settings-fields">
        <FormGroup
          label="Target weight"
          labelInfo="%"
          labelFor="size-target"
          helperText="Updates shares automatically"
        >
          <NumericInput
            id="size-target"
            small
            fill
            min={0}
            max={100}
            value={target ?? ""}
            onValueChange={(next, raw) => {
              if (!raw.trim()) {
                applyTarget(null);
                return;
              }
              if (Number.isFinite(next)) applyTarget(next);
            }}
          />
        </FormGroup>
        <FormGroup
          label="Shares to trade"
          labelInfo="negative sells"
          labelFor="size-shares"
          helperText="Updates target weight automatically"
        >
          <NumericInput
            id="size-shares"
            small
            fill
            value={shares ?? ""}
            onValueChange={(next, raw) => {
              if (!raw.trim()) {
                applyShares(null);
                return;
              }
              if (Number.isFinite(next)) applyShares(next);
            }}
          />
        </FormGroup>
      </div>
      {orderDelta != null && orderDelta === 0 ? (
        <p className="muted num m-0">
          Already at {target ?? currentWeightPct.toFixed(1)}% of the account — no trade needed.
        </p>
      ) : null}
      {orderDelta != null && orderDelta !== 0 ? (
        <p className="num m-0">
          {orderDelta > 0 ? "Buy" : "Sell"} {quantity(Math.abs(orderDelta))} {symbol} (about{" "}
          {money(Math.abs(orderDelta) * price)}) to reach{" "}
          {percent(weightAfter(orderDelta, value, price, equity), 1)} of the account.
        </p>
      ) : null}
      {orderDelta != null && orderDelta !== 0 ? (
        phone ? (
          <p className="muted caption m-0">
            Order ticket handoff is restricted to desktop viewports.
          </p>
        ) : (
          <div className="inline-actions">
            <Button
              small
              intent="primary"
              icon="exchange"
              onClick={() => {
                onOpenTicket?.();
                openTicket({
                  symbol: orderSymbol,
                  side: orderDelta >= 0 ? "buy" : "sell",
                  qty: Number(Math.abs(orderDelta).toFixed(whole ? 0 : 4)),
                  price: price > 0 ? price : undefined,
                });
              }}
            >
              Open {orderDelta >= 0 ? "buy" : "sell"} ticket ({quantity(Math.abs(orderDelta))})
            </Button>
          </div>
        )
      ) : null}
      {orderDelta != null && orderDelta !== 0 ? (
        <Effect symbol={symbol} shares={orderDelta} price={price} />
      ) : null}
      <span className="muted">
        At {money(price)} and an account of {money(equity)}.
      </span>
    </section>
  );
}
