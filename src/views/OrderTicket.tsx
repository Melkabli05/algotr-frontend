import {
  Button,
  Callout,
  ControlGroup,
  Drawer,
  FormGroup,
  HTMLSelect,
  HTMLTable,
  InputGroup,
  NumericInput,
  Position,
  SegmentedControl,
  Tag,
} from "@blueprintjs/core";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { api, detail } from "../api/client";
import { createIdempotencyKey, fingerprintOrder } from "../api/idempotency";
import { invalidateTrading } from "../api/invalidation";
import { classifyOrderRefusal, type RecoveryKind } from "../api/orderErrors";
import {
  useAccountQuery,
  useOrderRulesQuery,
  usePositionsQuery,
  useStreamSymbolsQuery,
} from "../api/queries";
import type { components } from "../api/schema";
import { Th } from "../components/Explained";
import { Figure } from "../components/Figure";
import { StatusBadge } from "../components/StatusBadge";
import { useDebounced } from "../debounce";
import { money, percent, quantity, time } from "../format";
import {
  computeMaxBuySize,
  estimateOrderImpact,
  type SizeMode,
  sharesFromDollars,
  sharesFromEquityPct,
} from "../forms/sizing";
import {
  matchesPhrase,
  normalizeSymbol,
  type OrderFieldInput,
  orderSummaryText,
  validateOrderFields,
} from "../forms/validation";
import { useEnv } from "../shell/env";
import { useJournalStore } from "../shell/journal";
import { usePhone } from "../shell/mobile";
import { usePref } from "../shell/prefs";
import { useSymbolDrawer } from "../shell/symbolDrawer";
import type { TicketStart } from "../shell/ticket";
import { useStream } from "../stream/store";
import { notifySuccess } from "../toaster";

type Request = components["schemas"]["OrderRequest"];
type AlgoRequest = components["schemas"]["AlgoRequest"];
type IcebergRequest = components["schemas"]["IcebergRequest"];
type Kind = "market" | "limit" | "stop" | "stop_limit" | "trailing_stop";
type Tif = "day" | "gtc" | "ioc" | "fok";
type Exits = "simple" | "bracket" | "oto" | "oco";
export type Route = "direct" | "iceberg" | "twap" | "vwap" | "shortfall";

const TIF_LABELS: Record<Tif, string> = {
  day: "Day",
  gtc: "GTC",
  ioc: "IOC",
  fok: "FOK",
};

const KINDS: { value: Kind; label: string }[] = [
  { value: "market", label: "Market" },
  { value: "limit", label: "Limit" },
  { value: "stop", label: "Stop" },
  { value: "stop_limit", label: "Stop-limit" },
  { value: "trailing_stop", label: "Trailing stop" },
];
const ROUTES: { value: Route; label: string }[] = [
  { value: "direct", label: "Direct" },
  { value: "iceberg", label: "Iceberg" },
  { value: "twap", label: "TWAP" },
  { value: "vwap", label: "VWAP" },
  { value: "shortfall", label: "Shortfall" },
];
const EXITS: { value: Exits; label: string }[] = [
  { value: "simple", label: "No exits" },
  { value: "bracket", label: "Bracket" },
  { value: "oto", label: "One triggers other" },
  { value: "oco", label: "One cancels other" },
];

const NOTIONAL_CHIPS = [
  { label: "$1k", dollars: 1_000 },
  { label: "$2.5k", dollars: 2_500 },
  { label: "$5k", dollars: 5_000 },
  { label: "$10k", dollars: 10_000 },
];

const SHARE_CHIPS = [
  { label: "25%", share: 0.25 },
  { label: "50%", share: 0.5 },
  { label: "100%", share: 1 },
];

const EQUITY_PCT_CHIPS = [
  { label: "2%", pct: 2 },
  { label: "5%", pct: 5 },
  { label: "10%", pct: 10 },
];

const DEFAULT_SYMBOLS = ["SPUS", "HLAL", "UMMA", "BTC/USD", "ETH/USD"];

export interface Form {
  symbol: string;
  side: "buy" | "sell";
  kind: Kind;
  qty: number;
  limit: number | null;
  stop: number | null;
  tif: Tif;
  trail?: number | null;
  exits?: Exits;
  takeProfit?: number | null;
  stopLoss?: number | null;
}

export function requestOf(form: Form): Request {
  const cleanSymbol = normalizeSymbol(form.symbol);
  const crypto = cleanSymbol.includes("/");
  const exits = form.exits ?? "simple";
  const priced = (kinds: Kind[], value: number | null | undefined) =>
    kinds.includes(form.kind) ? (value ?? null) : null;
  return {
    symbol: cleanSymbol,
    side: form.side,
    type: form.kind,
    qty: form.qty,
    time_in_force: crypto && form.tif === "day" ? "gtc" : form.tif,
    limit_price: priced(["limit", "stop_limit"], form.limit),
    stop_price: priced(["stop", "stop_limit"], form.stop),
    trail_percent: priced(["trailing_stop"], form.trail),
    order_class: exits,
    take_profit: exits === "simple" ? null : (form.takeProfit ?? null),
    stop_loss: exits === "simple" ? null : (form.stopLoss ?? null),
  };
}

export function algoOf(
  route: Exclude<Route, "direct" | "iceberg">,
  form: Form,
  plan: { duration: number; slices: number; aversion: number },
): AlgoRequest {
  return {
    algo: route,
    symbol: normalizeSymbol(form.symbol),
    side: form.side,
    qty: form.qty,
    duration: plan.duration,
    slices: route === "vwap" ? null : plan.slices,
    limit_price: form.kind === "limit" ? form.limit : null,
    tilt: 0,
    risk_aversion: route === "shortfall" ? plan.aversion : 1,
  };
}

function Price({
  id,
  label,
  value,
  error,
  onChange,
  onBlur,
}: {
  id: string;
  label: string;
  value: number | null;
  error?: string;
  onChange: (value: number | null) => void;
  onBlur?: () => void;
}) {
  const errId = `${id}-err`;
  return (
    <FormGroup
      label={label}
      labelFor={id}
      intent={error ? "danger" : "none"}
      helperText={error ? <span id={errId}>{error}</span> : undefined}
    >
      <NumericInput
        id={id}
        fill
        min={0}
        minorStepSize={0.0001}
        placeholder={label}
        intent={error ? "danger" : "none"}
        value={value ?? ""}
        inputRef={(el) => {
          if (!el) return;
          el.setAttribute("aria-invalid", error ? "true" : "false");
          if (error) el.setAttribute("aria-describedby", errId);
          else el.removeAttribute("aria-describedby");
        }}
        onBlur={onBlur}
        onValueChange={(next) => onChange(Number.isFinite(next) ? next : null)}
      />
    </FormGroup>
  );
}

const bps = (value: number | null | undefined) => (value == null ? "—" : `${value.toFixed(1)} bps`);

const span = (pair: number[] | null | undefined, show: (value: number) => string) =>
  pair?.[0] != null && pair[1] != null ? `${show(pair[0])}–${show(pair[1])}` : "—";

function CostPanel({ body, enabled }: { body: Request; enabled: boolean }) {
  const found = api.useQuery(
    "post",
    "/orders/estimate",
    { body },
    { enabled, retry: false, staleTime: 10_000 },
  );
  const data = found.data;
  if (!data) return null;
  if (!data.marketable)
    return (
      <div className="stack-xs mt-2">
        <div className="m3-badge-row">
          <StatusBadge kind="dataNature" value="hypothetical" compact />
          <span className="muted caption">Computed on demand — not persisted</span>
        </div>
        <p className="muted num m-0">
          Chance the price touches the limit, {data.horizon}:{" "}
          {data.fill_probability == null ? "—" : percent(data.fill_probability, 0)} · random-walk
          estimate from 20 sessions
        </p>
      </div>
    );
  return (
    <div className="stack-xs mt-2">
      <div className="m3-badge-row">
        <StatusBadge kind="dataNature" value="hypothetical" compact />
        <span className="muted caption">Computed on demand — not persisted</span>
      </div>
      <div className="strip">
        <Figure
          label="Expected cost"
          value={`${span(data.total_bps, (value) => value.toFixed(1))} bps`}
          note={span(data.total_dollars, money)}
        />
        <Figure label="Half spread" value={bps(data.spread_bps)} />
        <Figure
          label="Temporary impact"
          value={`${span(data.impact_bps, (value) => value.toFixed(1))} bps`}
        />
        <Figure label="Permanent impact" value={bps(data.permanent_bps)} />
        <Figure
          label="Of daily volume"
          value={data.participation == null ? "—" : percent(data.participation, 2)}
        />
      </div>
      <span className="muted">{data.note}</span>
    </div>
  );
}

function RiskDelta({
  body,
  enabled,
}: {
  body: { symbol: string; side: "buy" | "sell"; qty: number; price: number | null };
  enabled: boolean;
}) {
  const found = api.useQuery(
    "post",
    "/risk/what-if",
    { body },
    { enabled, retry: false, staleTime: 10_000 },
  );
  if (!found.data) return null;
  const show = (value: number | null | undefined, unit: string) =>
    value == null
      ? "—"
      : unit === "dollars"
        ? money(value)
        : unit === "share"
          ? percent(value)
          : value.toFixed(2);
  return (
    <div className="stack-xs mt-2">
      <div className="m3-badge-row">
        <StatusBadge kind="dataNature" value="hypothetical" compact />
        <span className="muted caption">What-if risk delta — computed on demand</span>
      </div>
      <HTMLTable compact className="num table-full">
        <thead>
          <tr>
            <Th>After this order</Th>
            <Th className="right">Now</Th>
            <Th className="right">After</Th>
          </tr>
        </thead>
        <tbody>
          {found.data.changes.map((change) => {
            const delta =
              change.before != null && change.after != null ? change.after - change.before : null;
            const near =
              change.cap != null && change.after != null && change.after >= change.cap * 0.9;
            return (
              <tr key={change.name}>
                <td>{change.name}</td>
                <td className="right">{show(change.before, change.unit)}</td>
                <td className={`right ${near ? "loss" : delta && delta > 0 ? "warn-text" : ""}`}>
                  {delta != null && change.unit !== "dollars"
                    ? `${delta >= 0 ? "+" : "−"}${show(Math.abs(delta), change.unit)} → `
                    : ""}
                  {show(change.after, change.unit)}
                  {change.cap != null ? (
                    <span className="muted"> (cap {show(change.cap, change.unit)})</span>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </HTMLTable>
    </div>
  );
}

function AlgoPreview({ body, enabled }: { body: AlgoRequest; enabled: boolean }) {
  const preview = api.useQuery(
    "post",
    "/orders/algo/preview",
    { body },
    { enabled, retry: false, staleTime: 10_000 },
  );
  if (preview.error)
    return (
      <Callout intent="danger" compact>
        {detail(preview.error)}
      </Callout>
    );
  const plan = preview.data;
  if (!plan) return null;
  const first = plan.slices.slice(0, 4);
  return (
    <div className="stack-sm">
      <div className="m3-badge-row">
        <StatusBadge kind="dataNature" value="simulated" label="Schedule preview" compact />
        <span className="muted caption">Computed on demand — not persisted</span>
      </div>
      <div className="strip">
        <Figure label="Slices" value={plan.slices.length} />
        <Figure label="From" value={time(plan.start)} />
        <Figure label="To" value={time(plan.end)} />
        <Figure label="Arrival price" value={money(plan.arrival_price)} />
      </div>
      <HTMLTable compact className="num table-full">
        <tbody>
          {first.map((item) => (
            <tr key={item.due}>
              <td>{time(item.due)}</td>
              <td>{quantity(item.qty)}</td>
            </tr>
          ))}
          {plan.slices.length > first.length ? (
            <tr>
              <td colSpan={2} className="muted">
                and {plan.slices.length - first.length} more
              </td>
            </tr>
          ) : null}
        </tbody>
      </HTMLTable>
    </div>
  );
}

export function OrderTicket({
  isOpen,
  onClose,
  initial,
}: {
  isOpen: boolean;
  onClose: () => void;
  initial?: TicketStart;
}) {
  const phone = usePhone();
  const navigate = useNavigate();
  const [savedSymbol, setSavedSymbol] = usePref<string>("ticket-symbol", "SPUS");
  const [symbol, setSymbol] = useState(initial?.symbol ?? savedSymbol);
  const [side, setSide] = useState<"buy" | "sell">(initial?.side ?? "buy");
  const [route, setRoute] = usePref<Route>("ticket-route", "direct");
  const [kind, setKind] = usePref<Kind>("ticket-kind", "limit");
  const [tif, setTif] = usePref<Tif>("ticket-tif", "day");
  const [qty, setQty] = useState(1);
  const [sizeMode, setSizeMode] = useState<SizeMode>("shares");
  const [dollarTarget, setDollarTarget] = useState<number>(1_000);
  const [pctTarget, setPctTarget] = useState<number>(5);
  const [limit, setLimit] = useState<number | null>(null);
  const [stop, setStop] = useState<number | null>(null);
  const [trail, setTrail] = useState<number | null>(1);
  const [exits, setExits] = useState<Exits>("simple");
  const [takeProfit, setTakeProfit] = useState<number | null>(null);
  const [stopLoss, setStopLoss] = useState<number | null>(null);
  const [display, setDisplay] = useState(1);
  const [duration, setDuration] = useState(30);
  const [slices, setSlices] = useState(6);
  const [aversion, setAversion] = useState(1);
  const [typed, setTyped] = useState("");
  const [tradeNote, setTradeNote] = useState("");
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const keyRef = useRef<{ fingerprint: string; key: string } | null>(null);
  const env = useEnv();
  const live = env !== "paper";
  const openSymbol = useSymbolDrawer();
  const { theses, addEntry } = useJournalStore();

  const markTouched = (field: string) =>
    setTouched((prev) => (prev[field] ? prev : { ...prev, [field]: true }));

  const accountQuery = useAccountQuery(isOpen);
  const limitsQuery = api.useQuery("get", "/orders/limits", undefined, {
    enabled: isOpen,
    staleTime: 60_000,
  });
  const symbolsQuery = useStreamSymbolsQuery(isOpen);
  const positionsQuery = usePositionsQuery(isOpen);

  const knownSymbols = useMemo(() => {
    const set = new Set<string>(DEFAULT_SYMBOLS);
    for (const s of symbolsQuery.data ?? []) set.add(s);
    for (const p of positionsQuery.data ?? []) set.add(p.symbol);
    return Array.from(set).sort();
  }, [symbolsQuery.data, positionsQuery.data]);

  const normalizedSymbol = normalizeSymbol(symbol);
  const debouncedSymbol = useDebounced(normalizedSymbol, 250);
  const debouncedQty = useDebounced(qty > 0 ? qty : 1, 250);
  const rulesQuery = useOrderRulesQuery(
    { symbol: debouncedSymbol, qty: debouncedQty },
    isOpen && debouncedSymbol.length > 0,
  );
  const orderRules = rulesQuery.data;
  const minTrail = orderRules?.trail_percent?.[0] ?? 0.1;
  const maxTrail = orderRules?.trail_percent?.[1] ?? 25;

  const heldPosition = useMemo(
    () =>
      (positionsQuery.data ?? []).find(
        (p) => p.symbol === normalizedSymbol || p.symbol === normalizedSymbol.replace("/", ""),
      ),
    [positionsQuery.data, normalizedSymbol],
  );

  useEffect(() => {
    if (!initial) return;
    if (initial.symbol) setSymbol(normalizeSymbol(initial.symbol));
    if (initial.side) setSide(initial.side);
    if (initial.price != null) {
      setRoute("direct");
      setKind("limit");
      setLimit(initial.price);
    } else setLimit(null);
    if (initial.qty != null) setQty(initial.qty);
    if (initial.route) setRoute(initial.route);
    setTouched({});
  }, [initial, setKind, setRoute]);

  const client = useQueryClient();
  const quote = useStream().quotes[normalizedSymbol];
  const latest = api.useQuery(
    "get",
    "/market/bars",
    { params: { query: { symbol: normalizedSymbol, timeframe: "1Min", limit: 1 } } },
    { enabled: isOpen && !quote && normalizedSymbol.length > 0, retry: false },
  );
  const touch = quote
    ? side === "buy"
      ? quote.ask_price
      : quote.bid_price
    : (latest.data?.at(-1)?.close ?? heldPosition?.current_price ?? null);
  useEffect(() => {
    if (limit == null && touch) setLimit(touch);
  }, [limit, touch]);

  const direct = route === "direct";
  const shownKind: Kind = direct
    ? kind
    : route === "iceberg"
      ? "limit"
      : kind === "market"
        ? "market"
        : "limit";

  const allowedKindOptions = useMemo(() => {
    if (!orderRules) return KINDS;
    const allowed = KINDS.filter((opt) => (orderRules.time_in_force[opt.value] ?? []).length > 0);
    return allowed.length > 0 ? allowed : KINDS;
  }, [orderRules]);

  const allowedExitOptions = useMemo(() => {
    if (!orderRules) return EXITS;
    return EXITS.filter(
      (opt) => opt.value === "simple" || (orderRules.time_in_force[opt.value] ?? []).length > 0,
    );
  }, [orderRules]);

  const allowedTifOptions = useMemo(() => {
    if (route === "iceberg") {
      const icebergAllowed = orderRules?.time_in_force.limit ?? ["day", "gtc"];
      const filtered = (["day", "gtc"] as Tif[]).filter((t) => icebergAllowed.includes(t));
      const list = filtered.length > 0 ? filtered : (["day", "gtc"] as Tif[]);
      return list.map((t) => ({ value: t, label: TIF_LABELS[t] }));
    }
    const ruleKey = direct && exits !== "simple" ? exits : shownKind;
    const fromRules = orderRules?.time_in_force[ruleKey];
    const fallback: Tif[] = normalizedSymbol.includes("/") ? ["gtc", "ioc"] : ["day", "gtc"];
    const valid = (fromRules?.length ? fromRules : fallback).filter(
      (v): v is Tif => v === "day" || v === "gtc" || v === "ioc" || v === "fok",
    );
    return valid.map((t) => ({ value: t, label: TIF_LABELS[t] }));
  }, [orderRules, route, direct, exits, shownKind, normalizedSymbol]);

  useEffect(() => {
    if (!orderRules) return;
    if (!allowedKindOptions.some((opt) => opt.value === kind)) {
      const preferred =
        allowedKindOptions.find((opt) => opt.value === "limit") ?? allowedKindOptions[0];
      if (preferred) setKind(preferred.value);
    }
  }, [orderRules, allowedKindOptions, kind, setKind]);

  useEffect(() => {
    if (!orderRules) return;
    if (!allowedExitOptions.some((opt) => opt.value === exits)) {
      setExits("simple");
    }
  }, [orderRules, allowedExitOptions, exits]);

  useEffect(() => {
    const firstTif = allowedTifOptions[0];
    if (!firstTif) return;
    if (!allowedTifOptions.some((opt) => opt.value === tif)) {
      setTif(firstTif.value);
    }
  }, [allowedTifOptions, tif, setTif]);

  const fieldInput = useMemo<OrderFieldInput>(
    () => ({
      symbol,
      side,
      type: shownKind,
      kind:
        route === "iceberg"
          ? "iceberg"
          : route === "twap"
            ? "twap"
            : route === "vwap"
              ? "vwap"
              : direct && exits === "bracket"
                ? "bracket"
                : "standard",
      qty: Number.isFinite(qty) ? String(qty) : "",
      limit: limit == null ? "" : String(limit),
      stop: stop == null ? "" : String(stop),
      trail: trail == null ? "" : String(trail),
      trailUnit: "pct",
      takeProfit: takeProfit == null ? "" : String(takeProfit),
      stopLoss: stopLoss == null ? "" : String(stopLoss),
      display: Number.isFinite(display) ? String(display) : "",
      live,
      typedConfirm: typed,
      referencePrice: touch,
    }),
    [
      symbol,
      side,
      shownKind,
      route,
      direct,
      exits,
      qty,
      limit,
      stop,
      trail,
      takeProfit,
      stopLoss,
      display,
      live,
      typed,
      touch,
    ],
  );

  const errors = useMemo(() => validateOrderFields(fieldInput), [fieldInput]);
  const summary = useMemo(() => orderSummaryText(fieldInput), [fieldInput]);

  const symbolError = touched.symbol || !symbol.trim() ? errors.symbol : undefined;
  const qtyError = touched.qty || qty <= 0 ? errors.qty : undefined;
  const limitError = touched.limit ? errors.limit : undefined;
  const stopError = touched.stop ? errors.stop : undefined;
  const trailBoundsError =
    shownKind === "trailing_stop" && trail != null && (trail < minTrail || trail > maxTrail)
      ? `Trail % must be between ${minTrail}% and ${maxTrail}% for ${orderRules?.asset ?? "this asset"}.`
      : undefined;
  const trailError = (touched.trail ? errors.trail : undefined) ?? trailBoundsError;
  const displayError =
    touched.display || (route === "iceberg" && display > qty) ? errors.display : undefined;
  const tpError = touched.takeProfit ? errors.takeProfit : undefined;
  const slError = touched.stopLoss ? errors.stopLoss : undefined;
  const hasFieldErrors =
    Object.keys(errors).filter((key) => key !== "confirm").length > 0 || Boolean(trailBoundsError);

  const form: Form = {
    symbol: normalizedSymbol,
    side,
    kind: shownKind,
    qty,
    limit,
    stop,
    tif,
    trail,
    exits: direct ? exits : "simple",
    takeProfit,
    stopLoss,
  };
  const decisionId =
    initial?.decisionId &&
    route === "direct" &&
    side === "buy" &&
    normalizeSymbol(initial.symbol) === normalizedSymbol
      ? initial.decisionId
      : undefined;
  const request = { ...requestOf(form), ...(decisionId ? { decision_id: decisionId } : {}) };
  const pending = useDebounced(request, 550);
  const ready = isOpen && pending.symbol.length > 0 && pending.qty > 0 && !hasFieldErrors;
  const check = api.useQuery(
    "post",
    "/orders/check",
    { body: { ...pending, order_class: "simple", take_profit: null, stop_loss: null } },
    { enabled: ready, retry: false, staleTime: 10_000 },
  );
  const algo =
    route === "twap" || route === "vwap" || route === "shortfall"
      ? algoOf(route, form, { duration, slices, aversion })
      : null;
  const pendingAlgo = useDebounced(algo, 550);
  const iceberg: IcebergRequest = {
    symbol: request.symbol,
    side,
    qty,
    display_qty: display,
    limit_price: limit ?? 0,
    time_in_force: tif === "day" ? "day" : "gtc",
  };
  const done = {
    onSuccess: () => {
      keyRef.current = null;
      if (request.symbol) setSavedSymbol(request.symbol);
      if (tradeNote.trim()) {
        addEntry(
          `${side === "buy" ? "Buy" : "Sell"} ${quantity(qty)}: ${tradeNote.trim()}`,
          request.symbol || undefined,
        );
      }
      void invalidateTrading(client);
      void notifySuccess(
        `${side === "buy" ? "Buy" : "Sell"} ${quantity(qty)} ${request.symbol} submitted`,
      );
      setTyped("");
      setTradeNote("");
      onClose();
    },
  };
  const confirmed = !live || matchesPhrase(typed, "CONFIRM") || matchesPhrase(typed, String(qty));
  const place = api.useMutation("post", "/orders", done);
  const placeIceberg = api.useMutation("post", "/orders/iceberg", done);
  const placeAlgo = api.useMutation("post", "/orders/algo", done);
  const placing = place.isPending || placeIceberg.isPending || placeAlgo.isPending;
  const failed = place.error ?? placeIceberg.error ?? placeAlgo.error;
  const submit = () => {
    if (placing) return;
    const payload = route === "iceberg" ? iceberg : (algo ?? request);
    const fp = fingerprintOrder({ route, payload });
    if (keyRef.current?.fingerprint !== fp) {
      keyRef.current = { fingerprint: fp, key: createIdempotencyKey() };
    }
    const headers = { "Idempotency-Key": keyRef.current.key };
    if (request.symbol) setSavedSymbol(request.symbol);
    if (route === "iceberg") placeIceberg.mutate({ body: iceberg, headers });
    else if (algo) placeAlgo.mutate({ body: algo, headers });
    else place.mutate({ body: request, headers });
  };
  const verdict = check.data;
  const isCrypto = normalizedSymbol.includes("/");
  const refusal = useMemo(() => {
    if (failed) return classifyOrderRefusal(failed);
    if (verdict && !verdict.allowed) return classifyOrderRefusal(verdict);
    return null;
  }, [failed, verdict]);
  const applyRecovery = (recovery: RecoveryKind) => {
    if (recovery === "switch_limit") {
      setKind("limit");
      if (limit == null && touch) setLimit(touch);
      markTouched("limit");
    } else if (recovery === "halve_qty") {
      const next = isCrypto ? Number((qty / 2).toFixed(4)) : Math.max(1, Math.floor(qty / 2));
      setQty(next);
      markTouched("qty");
    } else if (recovery === "open_compliance") {
      onClose();
      navigate("/compliance");
    } else if (recovery === "open_risk") {
      onClose();
      navigate("/risk");
    }
  };
  const sizingPrice = limit ?? touch;
  const accountEquity = accountQuery.data?.equity ?? null;
  const accountCash = accountQuery.data?.cash ?? null;
  const heldValue = heldPosition
    ? heldPosition.qty * (sizingPrice ?? heldPosition.current_price)
    : 0;
  const maxBuy = useMemo(
    () =>
      computeMaxBuySize({
        cash: accountCash,
        equity: accountEquity,
        heldValue,
        price: sizingPrice,
        maxPositionShare: limitsQuery.data?.limits.position_share ?? null,
        isCrypto,
      }),
    [
      accountCash,
      accountEquity,
      heldValue,
      sizingPrice,
      limitsQuery.data?.limits.position_share,
      isCrypto,
    ],
  );
  const localImpact = useMemo(
    () =>
      estimateOrderImpact({
        side,
        qty,
        price: sizingPrice,
        heldValue,
        equity: accountEquity,
      }),
    [side, qty, sizingPrice, heldValue, accountEquity],
  );
  const savedThesis = normalizedSymbol
    ? (theses[normalizedSymbol] ?? theses[normalizedSymbol.replace("/", "")])
    : undefined;

  useEffect(() => {
    if (sizeMode === "dollars" && sizingPrice && sizingPrice > 0) {
      const computed = sharesFromDollars(dollarTarget, sizingPrice, isCrypto);
      if (computed > 0) setQty(computed);
    } else if (sizeMode === "pct" && sizingPrice && sizingPrice > 0 && accountEquity) {
      const computed = sharesFromEquityPct(pctTarget, accountEquity, sizingPrice, isCrypto);
      if (computed > 0) setQty(computed);
    }
  }, [sizeMode, dollarTarget, pctTarget, sizingPrice, accountEquity, isCrypto]);

  const handleSizeModeChange = (nextMode: SizeMode) => {
    setSizeMode(nextMode);
    if (nextMode === "dollars" && sizingPrice && sizingPrice > 0 && qty > 0) {
      setDollarTarget(Math.round(qty * sizingPrice));
    } else if (nextMode === "pct" && sizingPrice && sizingPrice > 0 && accountEquity && qty > 0) {
      setPctTarget(Number((((qty * sizingPrice) / accountEquity) * 100).toFixed(1)));
    }
  };

  const applyDollars = (dollars: number) => {
    setDollarTarget(dollars);
    const computed = sharesFromDollars(dollars, sizingPrice, isCrypto);
    if (computed > 0) {
      setQty(computed);
      markTouched("qty");
    }
  };

  const applyEquityPct = (pct: number) => {
    setPctTarget(pct);
    const computed = sharesFromEquityPct(pct, accountEquity, sizingPrice, isCrypto);
    if (computed > 0) {
      setQty(computed);
      markTouched("qty");
    }
  };

  const applyMaxAllowed = () => {
    if (maxBuy.qty <= 0) return;
    setQty(maxBuy.qty);
    if (sizingPrice && sizingPrice > 0) {
      setDollarTarget(Math.round(maxBuy.dollars));
      if (accountEquity && accountEquity > 0) {
        setPctTarget(Number(((maxBuy.dollars / accountEquity) * 100).toFixed(1)));
      }
    }
    markTouched("qty");
  };

  const applyHeldShare = (share: number) => {
    if (!heldPosition || heldPosition.qty <= 0) return;
    const raw = heldPosition.qty * share;
    const nextQty = isCrypto ? Number(raw.toFixed(4)) : Math.max(1, Math.floor(raw));
    setSizeMode("shares");
    setQty(nextQty);
    markTouched("qty");
  };

  const disabledReason = (() => {
    if (phone) return "Order submission is restricted to desktop viewports.";
    if (errors.symbol) return errors.symbol;
    if (errors.qty) return errors.qty;
    if (errors.limit) return errors.limit;
    if (errors.stop) return errors.stop;
    if (trailError) return trailError;
    if (errors.display) return errors.display;
    if (errors.takeProfit) return errors.takeProfit;
    if (errors.stopLoss) return errors.stopLoss;
    if (check.isFetching) return "Running pre-trade risk checks...";
    if (check.error) return "Pre-trade risk check could not be reached.";
    if (verdict && !verdict.allowed) return verdict.reason ?? "Order blocked by risk checks.";
    if (!verdict) return "Waiting for pre-trade check.";
    if (!confirmed) return errors.confirm ?? `Type ${qty} or CONFIRM to send on live capital.`;
    return null;
  })();

  const quickChipsDisabled =
    !(side === "sell" && heldPosition && heldPosition.qty > 0) && !sizingPrice;

  return (
    <Drawer
      className="m3-side-sheet"
      isOpen={isOpen}
      onClose={onClose}
      position={Position.RIGHT}
      size={phone ? "100%" : "480px"}
      hasBackdrop={true}
      enforceFocus={true}
      title={
        <span className="row">
          New order
          <span className={`env ${env === "paper" ? "env-paper" : "env-live"}`}>
            {env === "paper" ? "PAPER" : env === "live" ? "LIVE" : "ACCOUNT UNKNOWN"}
          </span>
        </span>
      }
      icon="exchange"
    >
      <div className="drawer-pad stack ticket-body">
        {phone ? (
          <Callout intent="primary" icon="mobile-phone" compact>
            Mobile view is monitoring-first. Order submission is restricted to desktop viewports.
          </Callout>
        ) : null}

        <section
          className="m3-sub-card stack-xs"
          aria-label="Order routing and account constraints"
        >
          <div className="panel-head">
            <span className="m3-sublabel">Cash account · Long-only · No leverage/derivatives</span>
            {orderRules ? (
              <Tag minimal round className="num">
                {orderRules.asset}
              </Tag>
            ) : null}
          </div>
          {orderRules ? (
            <span className="muted caption num">
              Allowed TIF for {shownKind.replace("_", " ")}:{" "}
              {allowedTifOptions.map((o) => o.label).join(", ")} · Trail bounds: {minTrail}%–
              {maxTrail}%
            </span>
          ) : null}
        </section>
        <FormGroup
          label="Symbol"
          labelFor="ticket-symbol"
          className="m-0"
          intent={symbolError ? "danger" : "none"}
          helperText={
            symbolError ? (
              <span id="ticket-symbol-err">{symbolError}</span>
            ) : quote ? (
              `Bid ${money(quote.bid_price)} · Ask ${money(quote.ask_price)}`
            ) : heldPosition ? (
              `Held ${quantity(heldPosition.qty)} · Last ${money(heldPosition.current_price)}`
            ) : (
              "Stock ticker (SPUS) or crypto pair (BTC/USD)"
            )
          }
        >
          <InputGroup
            id="ticket-symbol"
            value={symbol}
            intent={symbolError ? "danger" : "none"}
            onValueChange={(next) => {
              setSymbol(next);
              markTouched("symbol");
            }}
            onBlur={() => {
              markTouched("symbol");
              const clean = normalizeSymbol(symbol);
              if (clean !== symbol) setSymbol(clean);
              if (clean) setSavedSymbol(clean);
            }}
            inputRef={(el) => {
              if (!el) return;
              el.setAttribute("list", "ticket-symbols");
              el.setAttribute("aria-invalid", symbolError ? "true" : "false");
              if (symbolError) el.setAttribute("aria-describedby", "ticket-symbol-err");
              else el.removeAttribute("aria-describedby");
            }}
            placeholder="e.g. SPUS or BTC/USD"
            autoFocus
          />
          <datalist id="ticket-symbols">
            {knownSymbols.map((item) => (
              <option key={item} value={item} />
            ))}
          </datalist>
        </FormGroup>

        {savedThesis ? (
          <div
            className="ticket-thesis-hint"
            role="note"
            aria-label={`Saved thesis for ${normalizedSymbol}`}
          >
            <div className="row">
              <strong className="ticket-thesis-title">Saved thesis</strong>
              <Button small minimal icon="edit" onClick={() => openSymbol(normalizedSymbol)}>
                Edit
              </Button>
            </div>
            {savedThesis.thesis ? <p className="m-0">{savedThesis.thesis}</p> : null}
            {savedThesis.plan ? <p className="muted m-0">Plan: {savedThesis.plan}</p> : null}
          </div>
        ) : null}

        <ControlGroup fill>
          <SegmentedControl
            value={side}
            onValueChange={(value) => setSide(value as "buy" | "sell")}
            options={[
              { label: "Buy", value: "buy" },
              { label: "Sell", value: "sell" },
            ]}
          />
          <HTMLSelect
            value={route}
            onChange={(event) => setRoute(event.currentTarget.value as Route)}
            options={ROUTES}
            aria-label="Execution"
          />
          {direct ? (
            <HTMLSelect
              value={kind}
              onChange={(event) => setKind(event.currentTarget.value as Kind)}
              options={allowedKindOptions}
              aria-label="Order type"
            />
          ) : route !== "iceberg" ? (
            <HTMLSelect
              value={shownKind}
              onChange={(event) => setKind(event.currentTarget.value as Kind)}
              options={allowedKindOptions.filter(
                (opt) => opt.value === "market" || opt.value === "limit",
              )}
              aria-label="Slice type"
            />
          ) : null}
          {route === "direct" || route === "iceberg" ? (
            <HTMLSelect
              value={tif}
              onChange={(event) => setTif(event.currentTarget.value as Tif)}
              options={allowedTifOptions}
              aria-label="Time in force"
            />
          ) : null}
        </ControlGroup>

        <div className="m3-sizing-header">
          <span className="m3-sublabel">Size by</span>
          <SegmentedControl
            small
            aria-label="Size mode"
            value={sizeMode}
            onValueChange={(value) => handleSizeModeChange(value as SizeMode)}
            options={[
              { label: "Shares", value: "shares" },
              { label: "Dollars ($)", value: "dollars" },
              { label: "% Equity", value: "pct" },
            ]}
          />
        </div>

        <div className="settings-fields">
          {sizeMode === "shares" ? (
            <FormGroup
              label="Quantity"
              labelFor="ticket-qty"
              intent={qtyError ? "danger" : "none"}
              helperText={qtyError ? <span id="ticket-qty-err">{qtyError}</span> : undefined}
            >
              <NumericInput
                id="ticket-qty"
                fill
                min={0}
                minorStepSize={0.000001}
                intent={qtyError ? "danger" : "none"}
                value={qty}
                inputRef={(el) => {
                  if (!el) return;
                  el.setAttribute("aria-invalid", qtyError ? "true" : "false");
                  if (qtyError) el.setAttribute("aria-describedby", "ticket-qty-err");
                  else el.removeAttribute("aria-describedby");
                }}
                onBlur={() => markTouched("qty")}
                onValueChange={(value) => {
                  markTouched("qty");
                  setQty(Number.isFinite(value) ? value : 0);
                }}
              />
            </FormGroup>
          ) : sizeMode === "dollars" ? (
            <FormGroup
              label="Amount ($)"
              labelFor="ticket-dollars"
              intent={qtyError ? "danger" : "none"}
              helperText={
                qtyError ? (
                  <span id="ticket-qty-err">{qtyError}</span>
                ) : sizingPrice && sizingPrice > 0 ? (
                  <span className="num">
                    = {quantity(qty)} {isCrypto ? "units" : "sh"} @ {money(sizingPrice)}
                  </span>
                ) : (
                  "Enter a limit price or wait for quote"
                )
              }
            >
              <NumericInput
                id="ticket-dollars"
                fill
                min={0}
                stepSize={250}
                majorStepSize={1000}
                value={dollarTarget}
                onBlur={() => markTouched("qty")}
                onValueChange={(value) => {
                  const next = Number.isFinite(value) ? Math.max(0, value) : 0;
                  setDollarTarget(next);
                  const computed = sharesFromDollars(next, sizingPrice, isCrypto);
                  setQty(computed);
                  markTouched("qty");
                }}
              />
            </FormGroup>
          ) : (
            <FormGroup
              label="% of equity"
              labelFor="ticket-pct"
              intent={qtyError ? "danger" : "none"}
              helperText={
                qtyError ? (
                  <span id="ticket-qty-err">{qtyError}</span>
                ) : accountEquity && sizingPrice && sizingPrice > 0 ? (
                  <span className="num">
                    = {quantity(qty)} {isCrypto ? "units" : "sh"} (
                    {money((pctTarget / 100) * accountEquity)})
                  </span>
                ) : !accountEquity ? (
                  "Connect backend for account equity sizing"
                ) : (
                  "Enter a limit price or wait for quote"
                )
              }
            >
              <NumericInput
                id="ticket-pct"
                fill
                min={0}
                max={100}
                stepSize={1}
                minorStepSize={0.5}
                value={pctTarget}
                onBlur={() => markTouched("qty")}
                onValueChange={(value) => {
                  const next = Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0;
                  setPctTarget(next);
                  const computed = sharesFromEquityPct(next, accountEquity, sizingPrice, isCrypto);
                  setQty(computed);
                  markTouched("qty");
                }}
              />
            </FormGroup>
          )}
          {shownKind === "limit" || shownKind === "stop_limit" ? (
            <Price
              id="ticket-limit"
              label="Limit price"
              value={limit}
              error={limitError}
              onBlur={() => markTouched("limit")}
              onChange={(value) => {
                markTouched("limit");
                setLimit(value);
              }}
            />
          ) : null}
          {shownKind === "stop" || shownKind === "stop_limit" ? (
            <Price
              id="ticket-stop"
              label="Stop price"
              value={stop}
              error={stopError}
              onBlur={() => markTouched("stop")}
              onChange={(value) => {
                markTouched("stop");
                setStop(value);
              }}
            />
          ) : null}
          {shownKind === "trailing_stop" ? (
            <FormGroup
              label={`Trail, % (${minTrail}%–${maxTrail}%)`}
              labelFor="ticket-trail"
              intent={trailError ? "danger" : "none"}
              helperText={trailError ? <span id="ticket-trail-err">{trailError}</span> : undefined}
            >
              <NumericInput
                id="ticket-trail"
                fill
                min={minTrail}
                max={maxTrail}
                minorStepSize={0.1}
                stepSize={0.5}
                placeholder="Trail, %"
                intent={trailError ? "danger" : "none"}
                value={trail ?? ""}
                inputRef={(el) => {
                  if (!el) return;
                  el.setAttribute("aria-invalid", trailError ? "true" : "false");
                  if (trailError) el.setAttribute("aria-describedby", "ticket-trail-err");
                  else el.removeAttribute("aria-describedby");
                }}
                onBlur={() => markTouched("trail")}
                onValueChange={(next) => {
                  markTouched("trail");
                  setTrail(Number.isFinite(next) ? next : null);
                }}
              />
            </FormGroup>
          ) : null}
          {route === "iceberg" ? (
            <FormGroup
              label="Shown at a time"
              labelFor="ticket-display"
              intent={displayError ? "danger" : "none"}
              helperText={
                displayError ? <span id="ticket-display-err">{displayError}</span> : undefined
              }
            >
              <NumericInput
                id="ticket-display"
                fill
                min={0}
                intent={displayError ? "danger" : "none"}
                value={display}
                inputRef={(el) => {
                  if (!el) return;
                  el.setAttribute("aria-invalid", displayError ? "true" : "false");
                  if (displayError) el.setAttribute("aria-describedby", "ticket-display-err");
                  else el.removeAttribute("aria-describedby");
                }}
                onBlur={() => markTouched("display")}
                onValueChange={(value) => {
                  markTouched("display");
                  setDisplay(Number.isFinite(value) ? value : 0);
                }}
              />
            </FormGroup>
          ) : null}
          {algo ? (
            <FormGroup label="Over, minutes" labelFor="ticket-duration">
              <NumericInput
                id="ticket-duration"
                fill
                min={1}
                max={390}
                value={duration}
                onValueChange={(value) => setDuration(Number.isFinite(value) ? value : 1)}
              />
            </FormGroup>
          ) : null}
          {algo && route !== "vwap" ? (
            <FormGroup label="Slices" labelFor="ticket-slices">
              <NumericInput
                id="ticket-slices"
                fill
                min={2}
                max={100}
                value={slices}
                onValueChange={(value) => setSlices(Number.isFinite(value) ? value : 2)}
              />
            </FormGroup>
          ) : null}
          {route === "shortfall" ? (
            <FormGroup label="Urgency" labelFor="ticket-aversion" labelInfo="0 to 100">
              <NumericInput
                id="ticket-aversion"
                fill
                min={0}
                max={100}
                value={aversion}
                onValueChange={(value) => setAversion(Number.isFinite(value) ? value : 0)}
              />
            </FormGroup>
          ) : null}
        </div>

        <div className="stack-xs">
          <div className="m3-quick-chips">
            <span className="muted">Quick size:</span>
            {side === "sell" && heldPosition && heldPosition.qty > 0 ? (
              SHARE_CHIPS.map((chip) => (
                <Button key={chip.label} small outlined onClick={() => applyHeldShare(chip.share)}>
                  {chip.label}
                </Button>
              ))
            ) : sizeMode === "pct" ? (
              <>
                {EQUITY_PCT_CHIPS.map((chip) => (
                  <Button
                    key={chip.label}
                    small
                    outlined
                    disabled={!accountEquity || !sizingPrice}
                    onClick={() => applyEquityPct(chip.pct)}
                  >
                    {chip.label}
                  </Button>
                ))}
                {side === "buy" ? (
                  <Button
                    small
                    outlined
                    intent="primary"
                    disabled={maxBuy.qty <= 0}
                    onClick={applyMaxAllowed}
                  >
                    Max allowed
                  </Button>
                ) : null}
              </>
            ) : (
              <>
                {NOTIONAL_CHIPS.map((chip) => (
                  <Button
                    key={chip.label}
                    small
                    outlined
                    disabled={!sizingPrice}
                    onClick={() => applyDollars(chip.dollars)}
                  >
                    {chip.label}
                  </Button>
                ))}
                {side === "buy" ? (
                  <Button
                    small
                    outlined
                    intent="primary"
                    disabled={maxBuy.qty <= 0}
                    onClick={applyMaxAllowed}
                  >
                    Max allowed
                  </Button>
                ) : null}
              </>
            )}
          </div>
          {side === "buy" && maxBuy.qty > 0 ? (
            <span className="muted num">
              Max allowed: {quantity(maxBuy.qty)} {isCrypto ? "units" : "sh"} (
              {money(maxBuy.dollars)} ·{" "}
              {maxBuy.limitingFactor === "position_limit" ? "position cap" : "available cash"})
            </span>
          ) : quickChipsDisabled ? (
            <span className="muted">
              Enter a limit price or wait for a live quote to size by dollars.
            </span>
          ) : null}
        </div>

        {direct ? (
          <FormGroup label="Exits" labelFor="ticket-exits" inline className="m-0">
            <HTMLSelect
              id="ticket-exits"
              value={exits}
              onChange={(event) => setExits(event.currentTarget.value as Exits)}
              options={allowedExitOptions}
            />
          </FormGroup>
        ) : null}
        {direct && exits !== "simple" ? (
          <div className="settings-fields">
            <Price
              id="ticket-take"
              label="Take profit"
              value={takeProfit}
              error={tpError}
              onBlur={() => markTouched("takeProfit")}
              onChange={(value) => {
                markTouched("takeProfit");
                setTakeProfit(value);
              }}
            />
            <Price
              id="ticket-loss"
              label="Stop loss"
              value={stopLoss}
              error={slError}
              onBlur={() => markTouched("stopLoss")}
              onChange={(value) => {
                markTouched("stopLoss");
                setStopLoss(value);
              }}
            />
          </div>
        ) : null}

        <div className="strip">
          <Figure
            label="Estimated cost"
            value={money(verdict?.cost ?? localImpact.estimatedCost)}
          />
          <Figure
            label="Position after"
            value={money(verdict?.position_value ?? localImpact.positionAfter)}
          />
          <Figure
            label="Share of account"
            value={percent(verdict?.position_share ?? localImpact.shareAfter)}
          />
        </div>

        <CostPanel
          body={
            direct
              ? pending
              : {
                  ...pending,
                  type: shownKind === "limit" ? "limit" : "market",
                  order_class: "simple",
                }
          }
          enabled={ready && Boolean(verdict?.allowed)}
        />
        <RiskDelta
          body={{
            symbol: pending.symbol,
            side: pending.side,
            qty: pending.qty,
            price: pending.limit_price ?? null,
          }}
          enabled={ready && Boolean(verdict?.allowed)}
        />
        {pendingAlgo ? (
          <AlgoPreview body={pendingAlgo} enabled={isOpen && pendingAlgo.qty > 0} />
        ) : null}

        <div aria-live="polite" className="stack-sm">
          {check.error ? <Callout intent="danger">{detail(check.error)}</Callout> : null}
          {verdict ? (
            <Callout
              intent={verdict.allowed ? "success" : "danger"}
              icon={verdict.allowed ? "tick" : "cross"}
            >
              <div className="row">
                <span className="grow">
                  {verdict.allowed ? "Passes every check" : verdict.reason}
                </span>
                {!verdict.allowed && refusal?.actionLabel ? (
                  <Button small outlined onClick={() => applyRecovery(refusal.recovery)}>
                    {refusal.actionLabel}
                  </Button>
                ) : null}
              </div>
            </Callout>
          ) : null}
          {failed ? (
            <Callout intent="danger">
              <div className="row">
                <span className="grow">{detail(failed)}</span>
                {refusal?.actionLabel ? (
                  <Button small outlined onClick={() => applyRecovery(refusal.recovery)}>
                    {refusal.actionLabel}
                  </Button>
                ) : null}
              </div>
            </Callout>
          ) : null}
        </div>

        {live ? (
          <FormGroup
            label="Live capital confirmation"
            labelFor="ticket-confirm"
            className="m-0"
            intent={typed && !confirmed ? "danger" : confirmed ? "success" : "none"}
            helperText={
              confirmed
                ? "Confirmed for live submission."
                : `Type ${qty} or CONFIRM (case-insensitive) to unlock live order.`
            }
          >
            <InputGroup
              id="ticket-confirm"
              value={typed}
              intent={typed && !confirmed ? "danger" : "none"}
              onValueChange={setTyped}
              placeholder={`${qty} or CONFIRM`}
              inputRef={(el) => {
                if (el) el.setAttribute("aria-invalid", typed && !confirmed ? "true" : "false");
              }}
            />
          </FormGroup>
        ) : null}

        <FormGroup label="Trade note" labelFor="ticket-note" labelInfo="(optional)" className="m-0">
          <InputGroup
            id="ticket-note"
            leftIcon="annotation"
            value={tradeNote}
            onValueChange={setTradeNote}
            placeholder="Why this trade? Logged to journal on submit"
          />
        </FormGroup>

        <div className="m3-order-summary" aria-live="polite">
          <span className="m3-order-summary-label">Order preview</span>
          <strong className="num">{summary}</strong>
        </div>

        <div className="stack-xs">
          {disabledReason ? (
            <span className="muted" role="status">
              {disabledReason}
            </span>
          ) : null}
          <div className="view-head">
            <div>{live ? <span className="env env-live env-small">REAL CAPITAL</span> : null}</div>
            <div className="inline-actions">
              <Button outlined onClick={onClose}>
                Cancel
              </Button>
              <Button
                intent={side === "buy" ? "success" : "danger"}
                disabled={phone || hasFieldErrors || !verdict?.allowed || !confirmed}
                loading={placing}
                title={
                  decisionId
                    ? "Submit with explicit decision provenance; independent checks still apply"
                    : undefined
                }
                onClick={submit}
              >
                {side === "buy" ? "Buy" : "Sell"} {request.symbol || "order"}
                {direct ? "" : ` by ${ROUTES.find((item) => item.value === route)?.label}`}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </Drawer>
  );
}
