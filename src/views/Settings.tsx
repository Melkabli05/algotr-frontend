import {
  Button,
  Callout,
  Checkbox,
  Dialog,
  DialogBody,
  DialogFooter,
  FormGroup,
  HTMLSelect,
  HTMLTable,
  InputGroup,
  NumericInput,
  SegmentedControl,
  Switch,
  Tab,
  Tabs,
  Tag,
} from "@blueprintjs/core";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { api, detail } from "../api/client";
import { invalidateSettings } from "../api/invalidation";
import { useAutomationQuery } from "../api/queries";
import type { components } from "../api/schema";
import { PanelTitle, Th } from "../components/Explained";
import { Loadable } from "../components/Loadable";
import { PageHeader } from "../components/PageHeader";
import { StatusBadge } from "../components/StatusBadge";
import { money, saveZone, time, ZONES, type Zone } from "../format";
import { normalizeSymbol, validateRangeNumber, validateWebhookUrl } from "../forms/validation";
import { type Density, PRIMARY_DENSITIES, useDensity } from "../shell/density";
import {
  exportJournalMarkdown,
  importJournalBackup,
  serializeJournalBackup,
  useJournalStore,
} from "../shell/journal";
import { usePhone } from "../shell/mobile";
import {
  prefersOsReducedMotion,
  useEffectiveReducedMotion,
  usePref,
  useReducedMotion,
  useTimezone,
} from "../shell/prefs";
import { type Theme, useThemeControl } from "../shell/theme";
import { breadcrumbsForPath } from "../shell/workspaces";
import { useStream } from "../stream/store";
import { notifyInfo, notifySuccess, scheduleUndoable } from "../toaster";

type Limits = components["schemas"]["RiskLimits"];
type Config = components["schemas"]["AutomationConfig"];
type Sleeve = components["schemas"]["SleeveConfig"];
type AlertSettings = components["schemas"]["AlertSettings"];
type Channel = "in_app" | "email" | "webhook";
type SettingsTab = "trading" | "alerts" | "general";

const DEFAULT_SYMBOLS = ["SPUS", "HLAL", "UMMA", "BTC/USD", "ETH/USD"];

interface Field<T> {
  key: keyof T & string;
  label: string;
  unit: "percent" | "bps" | "ratio";
  min: number;
  max: number;
}

const LIMITS: Field<Limits>[] = [
  { key: "position_share", label: "Largest position", unit: "percent", min: 1, max: 100 },
  { key: "daily_loss", label: "Daily loss stop", unit: "percent", min: 0.1, max: 50 },
  { key: "adv_share", label: "Share of daily volume", unit: "percent", min: 0.1, max: 100 },
  { key: "spread_bps", label: "Widest stock spread", unit: "bps", min: 1, max: 1000 },
  { key: "sector_share", label: "Largest sector", unit: "percent", min: 1, max: 100 },
  { key: "correlation", label: "Correlation warning", unit: "ratio", min: 0.05, max: 1 },
  { key: "book_imbalance", label: "Coin book imbalance", unit: "ratio", min: 0, max: 1 },
];

const AUTOPILOT: Field<Config>[] = [
  { key: "allocation", label: "Allocation", unit: "percent", min: 1, max: 100 },
  { key: "max_drawdown", label: "Drawdown that flattens", unit: "percent", min: 2, max: 50 },
  { key: "reduce_at", label: "Reduce at, share of that", unit: "percent", min: 10, max: 100 },
];

const shown = (unit: Field<unknown>["unit"], value: number) =>
  unit === "percent" ? Number((value * 100).toFixed(4)) : value;
const stored = (unit: Field<unknown>["unit"], value: number) =>
  unit === "percent" ? value / 100 : value;
const written = (unit: Field<unknown>["unit"], value: unknown) =>
  typeof value !== "number"
    ? String(value)
    : unit === "percent"
      ? `${shown(unit, value)}%`
      : unit === "bps"
        ? `${value} bps`
        : String(value);

function unitLabel(unit: Field<unknown>["unit"]): string {
  return unit === "percent" ? "%" : unit === "bps" ? "bps" : "";
}

function fieldError<T extends object>(field: Field<T>, draft: T): string | null {
  const val = shown(field.unit, Number(draft[field.key]));
  return validateRangeNumber(val, field.min, field.max, unitLabel(field.unit));
}

function hasFieldErrors<T extends object>(fields: Field<T>[], draft: T | undefined): boolean {
  if (!draft) return false;
  return fields.some((field) => fieldError(field, draft) !== null);
}

function useUnsavedWarning(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);
}

interface Change {
  label: string;
  before: string;
  after: string;
}

function changes<T extends object>(fields: Field<T>[], before: T, after: T): Change[] {
  return fields
    .filter((field) => before[field.key] !== after[field.key])
    .map((field) => ({
      label: field.label,
      before: written(field.unit, before[field.key]),
      after: written(field.unit, after[field.key]),
    }));
}

function Confirm({
  title,
  found,
  note,
  pending,
  error,
  onClose,
  onConfirm,
}: {
  title: string;
  found: Change[];
  note?: string;
  pending: boolean;
  error: unknown;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog isOpen onClose={onClose} title={title}>
      <DialogBody>
        <HTMLTable compact className="table-full">
          <thead>
            <tr>
              <Th>Setting</Th>
              <Th>Now</Th>
              <Th>New</Th>
            </tr>
          </thead>
          <tbody className="num">
            {found.map((item) => (
              <tr key={item.label}>
                <td>{item.label}</td>
                <td>{item.before}</td>
                <td>{item.after}</td>
              </tr>
            ))}
          </tbody>
        </HTMLTable>
        <p className="muted mt-3">
          {note ?? "The change is written to the audit log with what it replaced."}
        </p>
        {error ? (
          <Callout intent="danger" compact>
            {detail(error)}
          </Callout>
        ) : null}
      </DialogBody>
      <DialogFooter
        actions={
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button intent="primary" loading={pending} onClick={onConfirm}>
              Save
            </Button>
          </>
        }
      />
    </Dialog>
  );
}

function NumberFields<T extends object>({
  fields,
  draft,
  disabled = false,
  onChange,
}: {
  fields: Field<T>[];
  draft: T;
  disabled?: boolean;
  onChange: (next: T) => void;
}) {
  return (
    <div className="settings-fields">
      {fields.map((field) => {
        const err = fieldError(field, draft);
        const errId = `${field.key}-err`;
        return (
          <FormGroup
            key={field.key}
            label={field.label}
            labelFor={field.key}
            labelInfo={unitLabel(field.unit)}
            intent={err ? "danger" : "none"}
            helperText={
              err ? (
                <span id={errId}>{err}</span>
              ) : (
                `${field.min}–${field.max}${unitLabel(field.unit) ? ` ${unitLabel(field.unit)}` : ""}`
              )
            }
          >
            <NumericInput
              id={field.key}
              small
              fill
              disabled={disabled}
              min={field.min}
              max={field.max}
              minorStepSize={0.01}
              stepSize={field.unit === "ratio" ? 0.05 : 1}
              intent={err ? "danger" : "none"}
              value={shown(field.unit, Number(draft[field.key]))}
              inputRef={(el) => {
                if (!el) return;
                el.setAttribute("aria-invalid", err ? "true" : "false");
                if (err) el.setAttribute("aria-describedby", errId);
                else el.removeAttribute("aria-describedby");
              }}
              onValueChange={(value) =>
                Number.isFinite(value) &&
                onChange({ ...draft, [field.key]: stored(field.unit, value) })
              }
            />
          </FormGroup>
        );
      })}
    </div>
  );
}

function RiskLimits() {
  const phone = usePhone();
  const client = useQueryClient();
  const limits = api.useQuery("get", "/settings/limits");
  const [draft, setDraft] = useState<Limits>();
  const [confirming, setConfirming] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  useEffect(() => setDraft(limits.data), [limits.data]);
  const save = api.useMutation("put", "/settings/limits", {
    onSuccess: () => {
      void invalidateSettings(client);
      void notifySuccess("Risk limits saved");
      setConfirming(false);
    },
  });
  const reset = api.useMutation("delete", "/settings/limits", {
    onSuccess: () => {
      void invalidateSettings(client);
      void notifyInfo("Risk limits restored to defaults");
      setConfirmReset(false);
      setConfirming(false);
    },
  });
  const found = limits.data && draft ? changes(LIMITS, limits.data, draft) : [];
  const invalid = hasFieldErrors(LIMITS, draft);
  useUnsavedWarning(!phone && found.length > 0);
  return (
    <section className="panel stack">
      <div className="panel-head">
        <h2 className="panel-title">Risk limits</h2>
        {limits.data && draft && !phone ? (
          <div className="inline-actions">
            <Button small outlined onClick={() => setConfirmReset(true)}>
              Defaults
            </Button>
            <Button
              small
              intent="primary"
              disabled={!found.length || invalid}
              onClick={() => setConfirming(true)}
            >
              Review changes
            </Button>
          </div>
        ) : null}
      </div>
      {phone ? (
        <Callout intent="warning" compact icon="mobile-phone">
          Desktop required to edit or reset risk limits. Current thresholds are read-only on mobile.
        </Callout>
      ) : null}
      <Loadable query={limits} rows={4}>
        {draft ? (
          <>
            <NumberFields fields={LIMITS} draft={draft} disabled={phone} onChange={setDraft} />
            <p className="muted m-0">Every manual and autopilot buy is checked against these.</p>
            {confirming && !phone ? (
              <Confirm
                title="Change risk limits"
                found={found}
                pending={save.isPending}
                error={save.error}
                onClose={() => setConfirming(false)}
                onConfirm={() => save.mutate({ body: draft })}
              />
            ) : null}
            <Dialog
              isOpen={confirmReset && !phone}
              onClose={() => setConfirmReset(false)}
              title="Restore default risk limits"
            >
              <DialogBody>
                <p>
                  This replaces all custom risk thresholds with the platform defaults and logs the
                  change in the audit log.
                </p>
                {reset.isError ? (
                  <Callout intent="danger" compact>
                    {detail(reset.error)}
                  </Callout>
                ) : null}
              </DialogBody>
              <DialogFooter
                actions={
                  <>
                    <Button onClick={() => setConfirmReset(false)}>Cancel</Button>
                    <Button
                      intent="warning"
                      loading={reset.isPending}
                      onClick={() => reset.mutate({})}
                    >
                      Restore defaults
                    </Button>
                  </>
                }
              />
            </Dialog>
          </>
        ) : null}
      </Loadable>
    </section>
  );
}

const MODES = [
  { value: "off", label: "Off" },
  { value: "dry-run", label: "Dry run" },
  { value: "paper", label: "Paper" },
];

const FLAGS: { key: "automatic" | "crypto"; label: string }[] = [
  { key: "automatic", label: "Choose the strategies that pass the gates" },
  { key: "crypto", label: "Trade crypto" },
];

function Autopilot() {
  const phone = usePhone();
  const client = useQueryClient();
  const automation = useAutomationQuery();
  const [draft, setDraft] = useState<Config>();
  const [confirming, setConfirming] = useState(false);
  useEffect(() => setDraft(automation.data?.config), [automation.data]);
  const save = api.useMutation("put", "/systematic/automation", {
    onSuccess: () => {
      void invalidateSettings(client);
      void notifySuccess("Autopilot settings saved");
      setConfirming(false);
    },
  });
  const saved = automation.data?.config;
  const found =
    saved && draft
      ? [
          ...(saved.mode !== draft.mode
            ? [{ label: "Mode", before: saved.mode ?? "off", after: draft.mode ?? "off" }]
            : []),
          ...(saved.engine !== draft.engine
            ? [{ label: "Engine", before: saved.engine ?? "", after: draft.engine ?? "" }]
            : []),
          ...changes(AUTOPILOT, saved, draft),
          ...(JSON.stringify(saved.sleeve) !== JSON.stringify(draft.sleeve)
            ? [
                {
                  label: "Scanner sleeve",
                  before: `${saved.sleeve?.mode ?? "off"}, ${written("percent", saved.sleeve?.share ?? 0)}`,
                  after: `${draft.sleeve?.mode ?? "off"}, ${written("percent", draft.sleeve?.share ?? 0)}`,
                },
              ]
            : []),
          ...FLAGS.filter((flag) => saved[flag.key] !== draft[flag.key]).map((flag) => ({
            label: flag.label,
            before: saved[flag.key] ? "Enabled" : "Disabled",
            after: draft[flag.key] ? "Enabled" : "Disabled",
          })),
        ]
      : [];
  const sleeve: Sleeve = draft?.sleeve ?? {
    mode: "off",
    share: 0,
    variant: "",
    override: false,
  };
  const sleeveSharePct = shown("percent", sleeve.share ?? 0);
  const sleeveError = validateRangeNumber(sleeveSharePct, 0, 25, "%");
  const invalid = hasFieldErrors(AUTOPILOT, draft) || sleeveError !== null;
  useUnsavedWarning(!phone && found.length > 0);
  return (
    <section className="panel stack">
      <div className="panel-head">
        <h2 className="panel-title">Autopilot</h2>
        {saved && draft && !phone ? (
          <Button
            small
            intent="primary"
            disabled={!found.length || invalid}
            onClick={() => setConfirming(true)}
          >
            Review changes
          </Button>
        ) : null}
      </div>
      {phone ? (
        <Callout intent="warning" compact icon="mobile-phone">
          Desktop required to change autopilot mode, engine, or allocation settings.
        </Callout>
      ) : null}
      <Loadable query={automation} rows={4}>
        {saved && draft ? (
          <>
            <div className="settings-fields">
              <FormGroup label="Mode" labelFor="mode">
                <HTMLSelect
                  id="mode"
                  fill
                  disabled={phone}
                  value={draft.mode ?? "off"}
                  options={MODES}
                  onChange={(event) =>
                    setDraft({ ...draft, mode: event.currentTarget.value as Config["mode"] })
                  }
                />
              </FormGroup>
              <FormGroup label="Engine" labelFor="engine">
                <HTMLSelect
                  id="engine"
                  fill
                  disabled={phone}
                  value={draft.engine ?? "nautilus"}
                  options={[
                    { value: "nautilus", label: "Nautilus" },
                    { value: "alpaca", label: "Alpaca orders" },
                  ]}
                  onChange={(event) =>
                    setDraft({ ...draft, engine: event.currentTarget.value as Config["engine"] })
                  }
                />
              </FormGroup>
            </div>
            <NumberFields fields={AUTOPILOT} draft={draft} disabled={phone} onChange={setDraft} />
            {FLAGS.map((flag) => (
              <Switch
                key={flag.key}
                disabled={phone}
                label={flag.label}
                checked={Boolean(draft[flag.key])}
                onChange={() => setDraft({ ...draft, [flag.key]: !draft[flag.key] })}
              />
            ))}
            <div className="settings-fields">
              <FormGroup label="Scanner sleeve" labelFor="sleeve">
                <HTMLSelect
                  id="sleeve"
                  fill
                  disabled={phone}
                  value={sleeve.mode ?? "off"}
                  options={[
                    { value: "off", label: "Off" },
                    { value: "shadow", label: "Shadow, no orders" },
                    { value: "trade", label: "Trade" },
                  ]}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      sleeve: { ...sleeve, mode: event.currentTarget.value as Sleeve["mode"] },
                    })
                  }
                />
              </FormGroup>
              <FormGroup
                label="Sleeve share"
                labelFor="share"
                labelInfo="% of allocation"
                intent={sleeveError ? "danger" : "none"}
                helperText={sleeveError ?? "0–25 %"}
              >
                <NumericInput
                  id="share"
                  small
                  fill
                  disabled={phone}
                  min={0}
                  max={25}
                  intent={sleeveError ? "danger" : "none"}
                  value={sleeveSharePct}
                  inputRef={(el) => {
                    if (el) el.setAttribute("aria-invalid", sleeveError ? "true" : "false");
                  }}
                  onValueChange={(value) =>
                    Number.isFinite(value) &&
                    setDraft({ ...draft, sleeve: { ...sleeve, share: value / 100 } })
                  }
                />
              </FormGroup>
            </div>
            <p className="muted m-0">
              Live trading requires server-side live mode to be enabled by an administrator.
            </p>
            {confirming && !phone ? (
              <Confirm
                title="Change the autopilot"
                found={found}
                note={
                  saved.mode === "off" && draft.mode !== "off"
                    ? "Turning the autopilot on runs it straight away. The change is written to the audit log."
                    : undefined
                }
                pending={save.isPending}
                error={save.error}
                onClose={() => setConfirming(false)}
                onConfirm={() => save.mutate({ body: draft })}
              />
            ) : null}
          </>
        ) : null}
      </Loadable>
    </section>
  );
}

const CHANNELS: { key: Channel; label: string }[] = [
  { key: "in_app", label: "In app" },
  { key: "email", label: "Email" },
  { key: "webhook", label: "Webhook" },
];

const TIER_INTENT: Record<string, "danger" | "warning" | "none"> = {
  P0: "danger",
  P1: "warning",
  P2: "none",
};

function PriceAlerts() {
  const phone = usePhone();
  const client = useQueryClient();
  const settings = api.useQuery("get", "/alerts/settings");
  const symbolsQuery = api.useQuery("get", "/stream/symbols", undefined, { staleTime: 300_000 });
  const { quotes } = useStream();
  const [symbol, setSymbol] = useState("BTC/USD");
  const [price, setPrice] = useState<number | null>(null);
  const [above, setAbove] = useState(true);
  const [hiddenIds, setHiddenIds] = useState<string[]>([]);

  const knownSymbols = useMemo(() => {
    const set = new Set<string>(DEFAULT_SYMBOLS);
    for (const s of symbolsQuery.data ?? []) set.add(s);
    return Array.from(set).sort();
  }, [symbolsQuery.data]);

  const cleanSymbol = normalizeSymbol(symbol);
  const quote = quotes[cleanSymbol];
  const currentMid =
    quote && quote.bid_price > 0 && quote.ask_price > 0
      ? Number(((quote.bid_price + quote.ask_price) / 2).toFixed(4))
      : null;

  const add = api.useMutation("post", "/alerts/price", {
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["get", "/alerts/settings"] });
      void notifySuccess(`Added price alert for ${cleanSymbol}`);
      setPrice(null);
    },
  });
  const remove = api.useMutation("delete", "/alerts/price/{alert_id}", {
    onSuccess: () => client.invalidateQueries({ queryKey: ["get", "/alerts/settings"] }),
  });
  const prices = (settings.data?.settings.prices ?? []).filter(
    (item) => !hiddenIds.includes(item.id),
  );
  const muted = Object.entries(settings.data?.settings.muted ?? {}).filter(
    ([, until]) => new Date(until).getTime() > Date.now(),
  );

  return (
    <section className="panel stack">
      <PanelTitle>Price alerts</PanelTitle>
      {phone ? (
        <Callout intent="warning" compact icon="mobile-phone">
          Desktop required to add or remove server-side price alerts.
        </Callout>
      ) : (
        <>
          <div className="m3-quick-grid">
            <div className="m3-quick-field">
              <label htmlFor="alert-symbol" className="m3-sublabel">
                Symbol
              </label>
              <InputGroup
                id="alert-symbol"
                placeholder="e.g. BTC/USD"
                value={symbol}
                onValueChange={setSymbol}
                onBlur={() => setSymbol((prev) => normalizeSymbol(prev))}
                inputRef={(el) => {
                  if (el) el.setAttribute("list", "price-alert-symbols");
                }}
              />
              <datalist id="price-alert-symbols">
                {knownSymbols.map((item) => (
                  <option key={item} value={item} />
                ))}
              </datalist>
            </div>
            <div className="m3-quick-field m3-quick-side">
              <label htmlFor="alert-direction" className="m3-sublabel">
                Condition
              </label>
              <HTMLSelect
                id="alert-direction"
                fill
                value={above ? "above" : "below"}
                options={[
                  { value: "above", label: "Rises to" },
                  { value: "below", label: "Falls to" },
                ]}
                onChange={(event) => setAbove(event.currentTarget.value === "above")}
              />
            </div>
            <div className="m3-quick-field">
              <label htmlFor="alert-price" className="m3-sublabel">
                Target price
              </label>
              <NumericInput
                id="alert-price"
                fill
                placeholder={currentMid ? `Mid ${money(currentMid)}` : "Target price"}
                min={0}
                value={price ?? ""}
                onValueChange={(value) =>
                  setPrice(Number.isFinite(value) && value > 0 ? value : null)
                }
              />
            </div>
            <div className="m3-quick-submit">
              <Button
                intent="primary"
                disabled={!price || !cleanSymbol}
                loading={add.isPending}
                onClick={() => price && add.mutate({ body: { symbol: cleanSymbol, above, price } })}
              >
                Add
              </Button>
            </div>
          </div>
          {currentMid ? (
            <div className="inline-actions">
              <span className="muted">
                Current mid for {cleanSymbol}: {money(currentMid)}
              </span>
              <Button small minimal intent="primary" onClick={() => setPrice(currentMid)}>
                Use mid
              </Button>
            </div>
          ) : null}
          {add.error ? (
            <Callout intent="danger" compact>
              {detail(add.error)}
            </Callout>
          ) : null}
        </>
      )}
      <Loadable query={settings} rows={2}>
        <HTMLTable compact className="num table-full">
          <tbody>
            {prices.map((item) => (
              <tr key={item.id}>
                <td>{item.symbol}</td>
                <td>{item.above ? "rises to" : "falls to"}</td>
                <td>{item.price}</td>
                <td>
                  {!phone ? (
                    <Button
                      small
                      minimal
                      icon="cross"
                      aria-label={`Remove the ${item.symbol} alert`}
                      onClick={() => {
                        setHiddenIds((ids) => [...ids, item.id]);
                        scheduleUndoable({
                          message: `Removed ${item.symbol} price alert`,
                          onCommit: () => {
                            remove.mutate({ params: { path: { alert_id: item.id } } });
                          },
                          onUndo: () => {
                            setHiddenIds((ids) => ids.filter((id) => id !== item.id));
                            void notifyInfo(`Restored ${item.symbol} alert`);
                          },
                        });
                      }}
                    />
                  ) : null}
                </td>
              </tr>
            ))}
            {prices.length === 0 ? (
              <tr>
                <td colSpan={4} className="muted">
                  None set; right-click a level on the order book to add one
                </td>
              </tr>
            ) : null}
          </tbody>
        </HTMLTable>
      </Loadable>
      {muted.length ? (
        <p className="muted m-0">
          Muted:{" "}
          {muted
            .map(([key, until]) => `${key.replace(":", " for ")} until ${time(until)}`)
            .join(", ")}
        </p>
      ) : null}
      <p className="muted m-0">Each fires once when the quote's mid crosses it, then is removed.</p>
    </section>
  );
}

function AlertRules() {
  const phone = usePhone();
  const client = useQueryClient();
  const settings = api.useQuery("get", "/alerts/settings");
  const [draft, setDraft] = useState<AlertSettings>();
  useEffect(() => setDraft(settings.data?.settings), [settings.data]);
  const save = api.useMutation("put", "/alerts/settings", {
    onSuccess: () => {
      void invalidateSettings(client);
      void notifySuccess("Alert channels saved");
    },
  });
  const test = api.useMutation("post", "/alerts/test", {
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["get", "/alerts"] });
      void notifyInfo("Test alert sent");
    },
  });
  const view = settings.data;
  const rules = draft?.rules ?? {};
  const toggle = (kind: string, channel: Channel) => {
    if (!draft || phone) return;
    const rule = { in_app: true, email: false, webhook: false, ...rules[kind as never] };
    setDraft({ ...draft, rules: { ...rules, [kind]: { ...rule, [channel]: !rule[channel] } } });
  };
  const webhookError = validateWebhookUrl(draft?.webhook_url ?? "");
  const dirty = Boolean(view && draft && JSON.stringify(draft) !== JSON.stringify(view.settings));
  useUnsavedWarning(!phone && dirty);
  return (
    <section className="panel stack">
      <div className="panel-head">
        <h2 className="panel-title">Alert channels</h2>
        {view && draft && !phone ? (
          <div className="inline-actions">
            <Button small loading={test.isPending} onClick={() => test.mutate({})}>
              Send test
            </Button>
            <Button
              small
              intent="primary"
              disabled={!dirty || webhookError !== null}
              loading={save.isPending}
              onClick={() => save.mutate({ body: draft })}
            >
              Save
            </Button>
          </div>
        ) : null}
      </div>
      {phone ? (
        <Callout intent="warning" compact icon="mobile-phone">
          Desktop required to modify alert channel routing or webhook endpoints.
        </Callout>
      ) : null}
      <Loadable query={settings} rows={4}>
        {view && draft ? (
          <>
            <HTMLTable compact className="table-full">
              <thead>
                <tr>
                  <Th>Event</Th>
                  <Th>Tier</Th>
                  {CHANNELS.map((channel) => (
                    <th key={channel.key}>{channel.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Object.entries(view.kinds).map(([kind, title]) => {
                  const fixed = view.unmutable.includes(kind);
                  const rule = rules[kind as never] as Record<Channel, boolean> | undefined;
                  return (
                    <tr key={kind}>
                      <td>
                        {title}{" "}
                        {fixed ? (
                          <Tag minimal intent="warning">
                            always sent
                          </Tag>
                        ) : null}
                      </td>
                      <td>
                        <Tag minimal intent={TIER_INTENT[view.tiers[kind] ?? "P2"]}>
                          {view.tiers[kind]}
                        </Tag>
                      </td>
                      {CHANNELS.map((channel) => (
                        <td key={channel.key}>
                          <Checkbox
                            aria-label={`${title}, ${channel.label}`}
                            className="m-0"
                            disabled={fixed || phone}
                            checked={
                              fixed || Boolean(rule?.[channel.key] ?? channel.key === "in_app")
                            }
                            onChange={() => toggle(kind, channel.key)}
                          />
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </HTMLTable>
            <FormGroup
              label="Webhook URL"
              labelFor="webhook"
              labelInfo="Slack, Discord or any JSON POST"
              intent={webhookError ? "danger" : "none"}
              helperText={
                webhookError ? (
                  <span id="webhook-err">{webhookError}</span>
                ) : (
                  "Leave blank to disable webhook delivery."
                )
              }
            >
              <InputGroup
                id="webhook"
                small
                disabled={phone}
                intent={webhookError ? "danger" : "none"}
                value={draft.webhook_url ?? ""}
                placeholder="https://hooks.slack.com/services/…"
                inputRef={(el) => {
                  if (!el) return;
                  el.setAttribute("aria-invalid", webhookError ? "true" : "false");
                  if (webhookError) el.setAttribute("aria-describedby", "webhook-err");
                  else el.removeAttribute("aria-describedby");
                }}
                onValueChange={(value) => setDraft({ ...draft, webhook_url: value || null })}
              />
            </FormGroup>
            <p className="muted m-0">
              {view.email_ready
                ? `Email alerts go to ${view.email_to}.`
                : "Email delivery isn't configured on the server yet."}
            </p>
            {test.data ? (
              <Callout compact>
                Test:{" "}
                {Object.entries(test.data.channels ?? {})
                  .map(([channel, outcome]) => `${channel} ${outcome}`)
                  .join(", ") || "no channel configured"}
              </Callout>
            ) : null}
            {save.error ? (
              <Callout intent="danger" compact>
                {detail(save.error)}
              </Callout>
            ) : null}
          </>
        ) : null}
      </Loadable>
    </section>
  );
}

function Universes() {
  const overview = api.useQuery("get", "/systematic/overview", undefined, { staleTime: 60_000 });
  const universe = api.useQuery("get", "/compliance/universe", undefined, { staleTime: 300_000 });
  const allowed = (universe.data ?? []).filter((item) => item.allowed).length;
  return (
    <section className="panel stack">
      <PanelTitle>Universes</PanelTitle>
      <Loadable query={overview} rows={3}>
        <HTMLTable compact className="table-full">
          <thead>
            <tr>
              <Th>Strategy</Th>
              <Th>Symbols</Th>
            </tr>
          </thead>
          <tbody>
            {(overview.data?.strategies ?? []).map((item) => (
              <tr key={item.spec.name}>
                <td>{item.spec.name}</td>
                <td className="num">{item.spec.universe.join(", ")}</td>
              </tr>
            ))}
            <tr>
              <td>Scanner and manual buys</td>
              <td className="num">{allowed} symbols on a Shariah list</td>
            </tr>
          </tbody>
        </HTMLTable>
      </Loadable>
      <p className="muted m-0">
        Fixed in the strategy catalog; variants are tried in the rule lab.
      </p>
    </section>
  );
}

function Display() {
  const zone = useTimezone();
  const [theme, setTheme] = useThemeControl();
  const [density, setDensity] = useDensity();
  const [reducedMotion, setReducedMotion] = useReducedMotion();
  const effectiveReducedMotion = useEffectiveReducedMotion();
  const osReduced = prefersOsReducedMotion();

  const densityOptions = useMemo(() => {
    const base = PRIMARY_DENSITIES.map((d) => ({ value: d.id, label: d.label }));
    if (density === "expanded") {
      return [...base, { value: "expanded" as Density, label: "Expanded (legacy)" }];
    }
    return base;
  }, [density]);

  return (
    <section className="panel stack">
      <PanelTitle>Display</PanelTitle>
      <FormGroup label="Appearance" inline>
        <SegmentedControl
          small
          value={theme}
          onValueChange={(value) => setTheme(value as Theme)}
          options={[
            { value: "light", label: "Light" },
            { value: "dark", label: "Dark" },
          ]}
        />
      </FormGroup>
      <FormGroup
        label="Information density"
        helperText={
          PRIMARY_DENSITIES.find((d) => d.id === density)?.description ??
          "Choose Comfortable or Compact layout spacing and AG Grid row height."
        }
        inline
      >
        <SegmentedControl
          small
          value={density}
          onValueChange={(value) => setDensity(value as Density)}
          options={densityOptions}
        />
      </FormGroup>
      <FormGroup
        label="Motion"
        helperText={
          osReduced
            ? "Operating system prefers-reduced-motion is enabled; animations remain minimized."
            : effectiveReducedMotion
              ? "Reduced motion active: transitions, pulse indicators, and chart animations minimized."
              : "Restrained Material motion communicates active intelligence evaluation."
        }
      >
        <Switch
          checked={reducedMotion}
          label="Reduced motion"
          onChange={(event) => setReducedMotion(event.currentTarget.checked)}
        />
      </FormGroup>
      <FormGroup label="Times shown in" labelFor="zone" inline>
        <HTMLSelect
          id="zone"
          value={zone}
          options={ZONES.map((value) => ({
            value,
            label: value === "local" ? "This computer's zone" : value,
          }))}
          onChange={(event) => {
            const next = event.currentTarget.value as Zone;
            saveZone(next);
            void notifyInfo(`Timezone set to ${next === "local" ? "local time" : next}`);
          }}
        />
      </FormGroup>
    </section>
  );
}

function DeskPlaybook() {
  const [concentrationPct, setConcentrationPct] = usePref<number>(
    "desk-concentration-threshold",
    15,
  );
  const { theses, entries } = useJournalStore();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const thesisCount = Object.keys(theses).length;
  const entryCount = entries.length;
  const thresholdError = validateRangeNumber(concentrationPct, 5, 50, "%");

  const downloadFile = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (file: File) => {
    setImportError(null);
    const text = await file.text();
    const result = importJournalBackup(text);
    if (!result.ok) {
      setImportError(result.error ?? "Backup could not be imported.");
      return;
    }
    void notifySuccess(
      `Imported ${result.thesesImported} thesis${result.thesesImported === 1 ? "" : "es"} and ${result.entriesImported} note${result.entriesImported === 1 ? "" : "s"}`,
    );
  };

  return (
    <section className="panel stack">
      <PanelTitle>Personal desk & journal</PanelTitle>
      <FormGroup
        label="Concentration alert threshold"
        labelFor="desk-concentration-threshold"
        labelInfo="% of portfolio"
        intent={thresholdError ? "danger" : "none"}
        helperText={
          thresholdError ?? "Desk Session Brief highlights any holding above this weight (5–50%)."
        }
      >
        <NumericInput
          id="desk-concentration-threshold"
          small
          min={5}
          max={50}
          stepSize={1}
          value={concentrationPct}
          onValueChange={(value) => {
            if (Number.isFinite(value) && value >= 5 && value <= 50) {
              setConcentrationPct(Math.round(value));
            }
          }}
        />
      </FormGroup>
      <div className="stack-xs">
        <p className="muted m-0 num">
          Local journal: {thesisCount} saved symbol thesis{thesisCount === 1 ? "" : "es"} ·{" "}
          {entryCount} session note{entryCount === 1 ? "" : "s"}.
        </p>
        <div className="inline-actions">
          <Button
            small
            outlined
            icon="download"
            disabled={thesisCount === 0 && entryCount === 0}
            onClick={() =>
              downloadFile(
                serializeJournalBackup({ theses, entries }),
                `algotr-desk-backup-${new Date().toISOString().slice(0, 10)}.json`,
                "application/json;charset=utf-8",
              )
            }
          >
            Export JSON backup
          </Button>
          <Button
            small
            outlined
            icon="document"
            disabled={thesisCount === 0 && entryCount === 0}
            onClick={() =>
              downloadFile(
                exportJournalMarkdown({ theses, entries }),
                `algotr-journal-${new Date().toISOString().slice(0, 10)}.md`,
                "text/markdown;charset=utf-8",
              )
            }
          >
            Export Markdown
          </Button>
          <Button small outlined icon="upload" onClick={() => fileInputRef.current?.click()}>
            Import backup
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            hidden
            aria-label="Import journal backup JSON"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              if (file) {
                void handleImportFile(file);
                event.currentTarget.value = "";
              }
            }}
          />
        </div>
        {importError ? (
          <Callout intent="danger" compact>
            {importError}
          </Callout>
        ) : null}
      </div>
    </section>
  );
}

const SETTINGS_TABS = new Set<SettingsTab>(["trading", "alerts", "general"]);

export function Settings() {
  const phone = usePhone();
  const automation = useAutomationQuery();
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = usePref<SettingsTab>("settings-tab", "trading");
  const requested = searchParams.get("tab") as SettingsTab | null;
  useEffect(() => {
    if (requested && SETTINGS_TABS.has(requested) && requested !== tab) {
      setTab(requested);
    }
  }, [requested, tab, setTab]);
  const activeTab = requested && SETTINGS_TABS.has(requested) ? requested : tab;
  const mode = automation.data?.config.mode ?? "off";

  return (
    <div className="stack">
      <PageHeader
        title="Settings"
        glossaryKey="Settings"
        subtitle="Risk guardrails, autopilot configuration, alert channels, display density, reduced motion, and desk playbook."
        breadcrumbs={breadcrumbsForPath("/settings")}
        badges={
          <>
            <StatusBadge
              kind="mode"
              value={mode}
              label={mode === "off" ? "Manual" : mode}
              compact
            />
            {phone ? (
              <StatusBadge kind="risk" value="warn" label="Mobile read-only" compact />
            ) : null}
          </>
        }
      />
      <Tabs
        id="settings-tabs"
        selectedTabId={activeTab}
        onChange={(next) => {
          const id = next as SettingsTab;
          setTab(id);
          if (searchParams.has("tab")) {
            setSearchParams({ tab: id }, { replace: true });
          }
        }}
        renderActiveTabPanelOnly
      >
        <Tab
          id="trading"
          title="Risk & Autopilot"
          panel={
            <div className="settings-grid">
              <RiskLimits />
              <Autopilot />
            </div>
          }
        />
        <Tab
          id="alerts"
          title="Alerts"
          panel={
            <div className="settings-grid">
              <PriceAlerts />
              <AlertRules />
            </div>
          }
        />
        <Tab
          id="general"
          title="Display & Desk"
          panel={
            <div className="settings-grid">
              <Display />
              <DeskPlaybook />
              <Universes />
            </div>
          }
        />
      </Tabs>
    </div>
  );
}
