import { Button, Callout, HTMLSelect, InputGroup } from "@blueprintjs/core";
import { useQueryClient } from "@tanstack/react-query";
import { useId, useRef, useState } from "react";
import { detail, fetchClient } from "../api/client";
import { createIdempotencyKey, fingerprintOrder } from "../api/idempotency";
import { invalidateTrading } from "../api/invalidation";
import { matchesPhrase, normalizeSymbol, parseFlexibleNumber } from "../forms/validation";
import { useEnv } from "../shell/env";
import { usePhone } from "../shell/mobile";
import { notifySuccess } from "../toaster";

export function parseQuick(
  qty: string,
  price: string,
): { qty: number; price: number | null } | null {
  const amount = parseFlexibleNumber(qty);
  if (amount === null || Number.isNaN(amount) || amount <= 0) return null;
  if (!price.trim()) return { qty: amount, price: null };
  const limit = parseFlexibleNumber(price);
  return limit !== null && Number.isFinite(limit) && limit > 0
    ? { qty: amount, price: limit }
    : null;
}

export function confirmedPhrase(typed: string, qty: string): boolean {
  if (matchesPhrase(typed, "CONFIRM")) return true;
  const typedNum = parseFlexibleNumber(typed);
  const qtyNum = parseFlexibleNumber(qty);
  return (
    typedNum !== null &&
    qtyNum !== null &&
    !Number.isNaN(typedNum) &&
    !Number.isNaN(qtyNum) &&
    typedNum === qtyNum
  );
}

export function QuickOrder({
  symbol: fixed,
  mid,
  symbols = [],
  initial,
  onDone,
}: {
  symbol?: string;
  mid: number | null | undefined;
  symbols?: string[];
  initial?: { side?: "buy" | "sell"; qty?: number; price?: number };
  onDone?: () => void;
}) {
  const phone = usePhone();
  const env = useEnv();
  const live = env !== "paper";
  const client = useQueryClient();
  const baseId = useId();
  const listId = `${baseId}-list`;
  const [symbol, setSymbol] = useState(fixed ?? symbols[0] ?? "");
  const [side, setSide] = useState<"buy" | "sell">(initial?.side ?? "buy");
  const [qty, setQty] = useState(initial?.qty != null ? String(initial.qty) : "");
  const [price, setPrice] = useState(initial?.price != null ? String(initial.price) : "");
  const [typed, setTyped] = useState("");
  const [attempted, setAttempted] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const submittingRef = useRef(false);
  const keyRef = useRef<{ fingerprint: string; key: string } | null>(null);

  if (phone) {
    return (
      <Callout intent="primary" icon="mobile-phone" compact>
        Quick order entry is restricted to desktop viewports.
      </Callout>
    );
  }

  const target = normalizeSymbol(fixed ?? symbol);
  const qtyNum = parseFlexibleNumber(qty);
  const priceNum = parseFlexibleNumber(price);

  const symbolErr = attempted && !target ? "Enter a symbol." : null;
  const qtyErr =
    attempted && (qtyNum === null || Number.isNaN(qtyNum) || qtyNum <= 0)
      ? "Enter a positive quantity."
      : null;
  const priceErr =
    price.trim() && (priceNum === null || Number.isNaN(priceNum) || priceNum <= 0)
      ? "Enter a positive limit price or leave blank."
      : null;
  const confirmErr =
    attempted && live && !confirmedPhrase(typed, qty) ? "Type quantity or CONFIRM." : null;

  const submit = async () => {
    if (submittingRef.current) return;
    setAttempted(true);
    const parsed = parseQuick(qty, price);
    if (!parsed || !target) {
      setMessage({
        ok: false,
        text: "Fix the highlighted fields before sending.",
      });
      return;
    }
    if (live && !confirmedPhrase(typed, qty)) {
      setMessage({ ok: false, text: "Type the quantity or CONFIRM to send on a live account." });
      return;
    }
    const body = {
      symbol: target,
      side,
      qty: parsed.qty,
      type: parsed.price == null ? ("market" as const) : ("limit" as const),
      time_in_force: target.includes("/") ? ("gtc" as const) : ("day" as const),
      limit_price: parsed.price,
      order_class: "simple" as const,
    };
    const fp = fingerprintOrder(body);
    if (keyRef.current?.fingerprint !== fp) {
      keyRef.current = { fingerprint: fp, key: createIdempotencyKey() };
    }
    submittingRef.current = true;
    setBusy(true);
    try {
      const placed = await fetchClient.POST("/orders", {
        body,
        headers: { "Idempotency-Key": keyRef.current.key },
      });
      if (placed.error) {
        setMessage({ ok: false, text: detail(placed.error) });
      } else {
        keyRef.current = null;
        const text = `Sent: ${side} ${parsed.qty} ${target}`;
        setMessage({ ok: true, text });
        setQty("");
        setTyped("");
        setAttempted(false);
        void invalidateTrading(client);
        void notifySuccess(text);
        onDone?.();
      }
    } finally {
      submittingRef.current = false;
      setBusy(false);
    }
  };

  return (
    <form
      className="stack-xs"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div className="m3-quick-grid">
        {fixed ? null : (
          <div className="m3-quick-field">
            <label htmlFor={`${baseId}-sym`} className="m3-sublabel">
              Symbol
            </label>
            <InputGroup
              id={`${baseId}-sym`}
              placeholder="e.g. SPUS"
              value={symbol}
              intent={symbolErr ? "danger" : "none"}
              onValueChange={setSymbol}
              onBlur={() => setSymbol((prev) => normalizeSymbol(prev))}
              inputRef={(el) => {
                if (!el) return;
                el.setAttribute("list", listId);
                el.setAttribute("aria-invalid", symbolErr ? "true" : "false");
                if (symbolErr) el.setAttribute("aria-describedby", `${baseId}-sym-err`);
                else el.removeAttribute("aria-describedby");
              }}
            />
            <datalist id={listId}>
              {symbols.map((item) => (
                <option key={item} value={item} />
              ))}
            </datalist>
            {symbolErr ? (
              <span id={`${baseId}-sym-err`} className="loss">
                {symbolErr}
              </span>
            ) : null}
          </div>
        )}

        <div className="m3-quick-field m3-quick-side">
          <label htmlFor={`${baseId}-side`} className="m3-sublabel">
            Side
          </label>
          <HTMLSelect
            id={`${baseId}-side`}
            fill
            value={side}
            options={[
              { value: "buy", label: "Buy" },
              { value: "sell", label: "Sell" },
            ]}
            onChange={(event) => setSide(event.currentTarget.value as "buy" | "sell")}
          />
        </div>

        <div className="m3-quick-field">
          <label htmlFor={`${baseId}-qty`} className="m3-sublabel">
            Quantity
          </label>
          <InputGroup
            id={`${baseId}-qty`}
            placeholder="e.g. 10"
            value={qty}
            intent={qtyErr ? "danger" : "none"}
            onValueChange={setQty}
            inputRef={(el) => {
              if (!el) return;
              el.setAttribute("aria-invalid", qtyErr ? "true" : "false");
              if (qtyErr) el.setAttribute("aria-describedby", `${baseId}-qty-err`);
              else el.removeAttribute("aria-describedby");
            }}
          />
          {qtyErr ? (
            <span id={`${baseId}-qty-err`} className="loss">
              {qtyErr}
            </span>
          ) : null}
        </div>

        <div className="m3-quick-field">
          <label htmlFor={`${baseId}-price`} className="m3-sublabel">
            Limit (blank = market)
          </label>
          <InputGroup
            id={`${baseId}-price`}
            placeholder={mid ? `Market (~${mid.toFixed(2)})` : "Market"}
            value={price}
            intent={priceErr ? "danger" : "none"}
            onValueChange={setPrice}
            inputRef={(el) => {
              if (!el) return;
              el.setAttribute("aria-invalid", priceErr ? "true" : "false");
              if (priceErr) el.setAttribute("aria-describedby", `${baseId}-price-err`);
              else el.removeAttribute("aria-describedby");
            }}
          />
          {priceErr ? (
            <span id={`${baseId}-price-err`} className="loss">
              {priceErr}
            </span>
          ) : null}
        </div>

        {live ? (
          <div className="m3-quick-field">
            <label htmlFor={`${baseId}-confirm`} className="m3-sublabel">
              Confirm (qty or CONFIRM)
            </label>
            <InputGroup
              id={`${baseId}-confirm`}
              placeholder="Qty or CONFIRM"
              value={typed}
              intent={confirmErr ? "danger" : "none"}
              onValueChange={setTyped}
              inputRef={(el) => {
                if (!el) return;
                el.setAttribute("aria-invalid", confirmErr ? "true" : "false");
                if (confirmErr) el.setAttribute("aria-describedby", `${baseId}-confirm-err`);
                else el.removeAttribute("aria-describedby");
              }}
            />
            {confirmErr ? (
              <span id={`${baseId}-confirm-err`} className="loss">
                {confirmErr}
              </span>
            ) : null}
          </div>
        ) : null}

        <div className="m3-quick-submit">
          <Button type="submit" loading={busy} intent={side === "buy" ? "success" : "danger"}>
            {side === "buy" ? "Buy" : "Sell"}
          </Button>
        </div>
      </div>
      {live ? <span className="env env-live env-small">REAL CAPITAL</span> : null}
      {message ? (
        <span role="status" className={message.ok ? "gain" : "loss"}>
          {message.text}
        </span>
      ) : null}
    </form>
  );
}
