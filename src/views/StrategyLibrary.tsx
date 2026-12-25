import {
  Button,
  Callout,
  Checkbox,
  Collapse,
  Dialog,
  DialogBody,
  DialogFooter,
  FileInput,
  FormGroup,
  HTMLSelect,
  Icon,
  InputGroup,
  NumericInput,
  Switch,
  TagInput,
  TextArea,
} from "@blueprintjs/core";
import { useQueryClient } from "@tanstack/react-query";
import type { ColDef } from "ag-grid-community";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { api, detail, fetchClient } from "../api/client";
import { invalidateStrategies } from "../api/invalidation";
import { useStrategySchemaQuery } from "../api/queries";
import type { components } from "../api/schema";
import { Chart } from "../components/Chart";
import { ChartCard } from "../components/ChartCard";
import { numClass, timeCell } from "../components/cells";
import { Figure } from "../components/Figure";
import { Grid } from "../components/Grid";
import { Loadable } from "../components/Loadable";
import { SectionCard } from "../components/SectionCard";
import { StatusBadge } from "../components/StatusBadge";
import { useDebounced } from "../debounce";
import { day, percent } from "../format";
import { normalizeSymbol, slugifyStrategyName } from "../forms/validation";
import { usePhone } from "../shell/mobile";
import { themePalette } from "../shell/palette";
import { useDark } from "../shell/theme";
import { notifySuccess } from "../toaster";
import {
  changed,
  type Draft,
  described,
  parseStrategyFile,
  rewordedOnly,
  SIGNALS,
  type Signal,
  STRATEGY_LABELS,
  type StrategyFile,
} from "./strategyUtils";

export { changed, type Draft, described, rewordedOnly, SIGNALS };

type Preview = components["schemas"]["StrategyPreview"];
type SymbolCheck = components["schemas"]["SymbolCheck"];
type StrategySummary = components["schemas"]["StrategySummary"];
type VersionEntry = components["schemas"]["StrategyDefinition"]["history"][number];

function SchemaReferenceSection() {
  const [open, setOpen] = useState(false);
  const schema = useStrategySchemaQuery(open);

  return (
    <div className="stack-xs mb-2">
      <button
        type="button"
        className="m3-disclosure-btn"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span>
          <strong>JSON schema reference</strong>{" "}
          <span className="muted caption">· /strategies/schema</span>
        </span>
        <Icon icon={open ? "chevron-up" : "chevron-down"} size={14} />
      </button>
      <Collapse isOpen={open}>
        <div className="m3-sub-card stack-xs mt-2">
          <Loadable query={schema} rows={3} isEmpty={!schema.data} empty="Schema unavailable">
            <div className="panel-head">
              <span className="muted caption">
                Canonical JSON Schema used to validate strategy definitions and imports.
              </span>
              <Button
                small
                minimal
                icon="clipboard"
                onClick={() => {
                  if (!schema.data) return;
                  void navigator.clipboard?.writeText(JSON.stringify(schema.data, null, 2));
                  void notifySuccess("Copied strategy JSON schema");
                }}
              >
                Copy schema
              </Button>
            </div>
            <pre className="payload" style={{ maxHeight: 220, overflow: "auto" }}>
              {JSON.stringify(schema.data, null, 2)}
            </pre>
          </Loadable>
        </div>
      </Collapse>
    </div>
  );
}

function symbolTag(found: SymbolCheck | undefined) {
  if (!found) return {};
  const history = found.days == null ? "no price history" : `${found.days} days of prices`;
  return {
    intent: found.allowed ? ("success" as const) : ("danger" as const),
    title: `${found.reason} · ${history}`,
  };
}

const BLANK: Draft = {
  name: "",
  title: "",
  description: "",
  universe: [],
  signal: "sma",
  window: 200,
  lookbacks: [],
  target_vol: null,
  vol_window: 20,
  band: 0,
  trade_rate: 1,
  top_n: 1,
  fee_bps: 5,
  fills: "next_open",
  proxy: false,
  note: null,
};

export type EditorMode =
  | { kind: "create" }
  | { kind: "edit"; draft: Draft; version: number }
  | { kind: "duplicate"; draft: Draft };

function startingDraft(mode: EditorMode): Draft {
  if (mode.kind === "edit") return mode.draft;
  if (mode.kind === "duplicate")
    return { ...mode.draft, name: `${mode.draft.name}-copy`.slice(0, 48) };
  return BLANK;
}

const isCrypto = (draft: Draft) => draft.universe.some((symbol) => symbol.includes("/"));

const DEFAULT_UNIVERSE_SUGGESTIONS = ["SPUS", "HLAL", "UMMA", "BTC/USD", "ETH/USD", "SOL/USD"];

export function StrategyEditor({ mode, onClose }: { mode: EditorMode; onClose: () => void }) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const [draft, setDraft] = useState<Draft>(() => startingDraft(mode));
  const [note, setNote] = useState("");
  const [template, setTemplate] = useState("");
  const [customId, setCustomId] = useState(mode.kind !== "create");
  const [showExecution, setShowExecution] = useState(false);
  const templates = api.useQuery("get", "/strategies/templates", undefined, {
    enabled: mode.kind === "create",
  });
  const symbolsQuery = api.useQuery("get", "/stream/symbols", undefined, { staleTime: 300_000 });
  const symbolSuggestions = useMemo(() => {
    const set = new Set<string>(DEFAULT_UNIVERSE_SUGGESTIONS);
    for (const sym of symbolsQuery.data ?? []) set.add(sym);
    return Array.from(set).sort();
  }, [symbolsQuery.data]);
  const done = (name: string) => {
    void invalidateStrategies(client);
    notifySuccess(`Saved strategy ${name}`);
    onClose();
    navigate(`/strategies/${name}`);
  };
  const create = api.useMutation("post", "/strategies", { onSuccess: (made) => done(made.name) });
  const update = api.useMutation("put", "/strategies/{name}", {
    onSuccess: (made) => done(made.name),
  });
  const preview = api.useMutation("post", "/strategies/preview");
  const [tested, setTested] = useState("");
  const pending = useDebounced(draft);
  const check = api.useQuery(
    "post",
    "/strategies/check",
    {
      body: {
        universe: pending.universe,
        draft: pending as unknown as Record<string, unknown>,
      },
    },
    { retry: false },
  );
  const verdicts = Object.fromEntries(
    (check.data?.symbols ?? []).map((item) => [item.symbol, item]),
  );
  const problems = check.data?.problems ?? [];
  const warnings = check.data?.warnings ?? [];
  const measured = check.data?.measured_cost;
  const ready = check.isSuccess && problems.length === 0;
  const backtest = () => {
    setTested(JSON.stringify(draft));
    preview.mutate({ body: { draft } });
  };
  const saving = create.isPending || update.isPending;
  const error = create.error ?? update.error;
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));
  const save = () => {
    const body = { draft, note: note.trim() || null };
    if (mode.kind === "edit") update.mutate({ params: { path: { name: draft.name } }, body });
    else create.mutate({ body });
  };
  const usesWindow = draft.signal === "sma" || draft.signal === "momentum";
  const usesLookbacks = draft.signal === "donchian" || draft.signal === "multitrend";

  const problemFor = (pattern: RegExp) => problems.find((item) => pattern.test(item));
  const nameProblem = problemFor(/\bname\b|\bslug\b|\bid\b|already exists/i);
  const titleProblem = problemFor(/\btitle\b/i);
  const universeProblem = problemFor(/\buniverse\b|\bsymbol\b|\bshariah\b/i);
  const windowProblem = problemFor(/\bwindow\b/i);
  const lookbackProblem = problemFor(/\blookback/i);
  const mappedProblems = new Set(
    [nameProblem, titleProblem, universeProblem, windowProblem, lookbackProblem].filter(Boolean),
  );
  const remainingProblems = problems.filter((item) => !mappedProblems.has(item));

  const title =
    mode.kind === "edit"
      ? `Edit ${draft.name}`
      : mode.kind === "duplicate"
        ? "Duplicate strategy"
        : "New strategy";
  const executionSummary = `${Math.round(draft.trade_rate * 100)}%/day · ${Math.round(draft.band * 100)}% band · ${draft.fee_bps} bps · ${draft.fills === "next_open" ? "Next open" : "Close"}`;

  return (
    <Dialog isOpen onClose={onClose} title={title} className="m3-wide-dialog">
      <DialogBody>
        {mode.kind === "create" ? (
          <FormGroup label="Start from" labelFor="strategy-template">
            <HTMLSelect
              id="strategy-template"
              fill
              value={template}
              onChange={(event) => {
                setTemplate(event.target.value);
                const found = templates.data?.find((item) => item.name === event.target.value);
                if (found) {
                  setDraft({ ...found, name: `${found.name}-copy`.slice(0, 48) });
                  setCustomId(true);
                } else {
                  setDraft(BLANK);
                  setCustomId(false);
                }
              }}
            >
              <option value="">Blank</option>
              {(templates.data ?? []).map((item) => (
                <option key={item.name} value={item.name}>
                  {item.title}
                </option>
              ))}
            </HTMLSelect>
          </FormGroup>
        ) : null}
        <div className={customId ? "form-pair" : undefined}>
          <FormGroup
            label="Title"
            labelFor="strategy-title"
            intent={titleProblem || (!customId && nameProblem) ? "danger" : "none"}
            helperText={
              titleProblem ??
              (!customId ? (
                <span className="inline-actions">
                  <span>
                    {nameProblem ? (
                      <span className="loss">{nameProblem}</span>
                    ) : (
                      <>
                        ID: <span className="num">{draft.name || "derived-from-title"}</span>
                      </>
                    )}
                  </span>
                  <Button small minimal onClick={() => setCustomId(true)}>
                    Edit ID
                  </Button>
                </span>
              ) : undefined)
            }
          >
            <InputGroup
              id="strategy-title"
              placeholder="e.g. Halal Momentum 20-Day"
              intent={titleProblem ? "danger" : "none"}
              value={draft.title}
              inputRef={(el) => {
                if (el) el.setAttribute("aria-invalid", titleProblem ? "true" : "false");
              }}
              onValueChange={(value) => {
                setDraft((current) => ({
                  ...current,
                  title: value,
                  ...(customId || mode.kind === "edit" ? {} : { name: slugifyStrategyName(value) }),
                }));
              }}
            />
          </FormGroup>
          {customId ? (
            <FormGroup
              label="ID"
              labelFor="strategy-name"
              intent={nameProblem ? "danger" : "none"}
              helperText={nameProblem ?? "Lowercase letters, digits, and dashes"}
            >
              <InputGroup
                id="strategy-name"
                value={draft.name}
                intent={nameProblem ? "danger" : "none"}
                disabled={mode.kind === "edit"}
                inputRef={(el) => {
                  if (el) el.setAttribute("aria-invalid", nameProblem ? "true" : "false");
                }}
                onValueChange={(value) => set("name", value.toLowerCase())}
              />
            </FormGroup>
          ) : null}
        </div>
        <FormGroup label="Description" labelFor="strategy-description">
          <TextArea
            id="strategy-description"
            fill
            rows={2}
            placeholder="Plain-language summary of what the strategy trades and why"
            value={draft.description}
            onChange={(event) => set("description", event.target.value)}
          />
        </FormGroup>
        <FormGroup
          label="Universe"
          labelFor="strategy-universe"
          intent={universeProblem ? "danger" : "none"}
          helperText={
            universeProblem ??
            "Stocks and Shariah funds, or coins such as BTC/USD; press Enter to add each symbol."
          }
        >
          <TagInput
            values={draft.universe}
            intent={universeProblem ? "danger" : "none"}
            inputProps={{
              id: "strategy-universe",
              list: "strategy-universe-symbols",
              "aria-invalid": universeProblem ? "true" : "false",
            }}
            addOnBlur
            tagProps={(value) => symbolTag(verdicts[String(value)])}
            onChange={(values) =>
              set(
                "universe",
                Array.from(
                  new Set(values.map((value) => normalizeSymbol(String(value))).filter(Boolean)),
                ),
              )
            }
          />
          <datalist id="strategy-universe-symbols">
            {symbolSuggestions.map((sym) => (
              <option key={sym} value={sym} />
            ))}
          </datalist>
        </FormGroup>
        <div className="form-pair">
          <FormGroup label="Signal" labelFor="strategy-signal">
            <HTMLSelect
              id="strategy-signal"
              fill
              value={draft.signal}
              onChange={(event) => set("signal", event.target.value as Signal)}
            >
              {Object.entries(SIGNALS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </HTMLSelect>
          </FormGroup>
          {usesWindow ? (
            <FormGroup
              label="Window, days"
              labelFor="strategy-window"
              intent={windowProblem ? "danger" : "none"}
              helperText={windowProblem ?? "5–400 days"}
            >
              <NumericInput
                id="strategy-window"
                fill
                min={5}
                max={400}
                intent={windowProblem ? "danger" : "none"}
                value={draft.window}
                inputRef={(el) => {
                  if (el) el.setAttribute("aria-invalid", windowProblem ? "true" : "false");
                }}
                onValueChange={(value) => Number.isFinite(value) && set("window", value)}
              />
            </FormGroup>
          ) : null}
          {usesLookbacks ? (
            <FormGroup
              label="Lookbacks, days"
              labelFor="strategy-lookbacks"
              intent={lookbackProblem ? "danger" : "none"}
              helperText={lookbackProblem ?? "Each window votes (e.g. 20, 60, 120)"}
            >
              <TagInput
                values={draft.lookbacks.map(String)}
                intent={lookbackProblem ? "danger" : "none"}
                inputProps={{
                  id: "strategy-lookbacks",
                  "aria-invalid": lookbackProblem ? "true" : "false",
                }}
                addOnBlur
                onChange={(values) =>
                  set(
                    "lookbacks",
                    values.map((value) => Number(value)).filter((value) => value >= 2),
                  )
                }
              />
            </FormGroup>
          ) : null}
        </div>
        {draft.signal === "momentum" ? (
          <FormGroup label="Holdings" labelFor="strategy-top" helperText="Best performers held">
            <NumericInput
              id="strategy-top"
              min={1}
              max={Math.max(1, draft.universe.length)}
              value={draft.top_n}
              onValueChange={(value) => Number.isFinite(value) && set("top_n", value)}
            />
          </FormGroup>
        ) : null}
        <Switch
          label="Size to a target volatility, never above 1x"
          checked={draft.target_vol != null}
          onChange={(event) => set("target_vol", event.currentTarget.checked ? 0.15 : null)}
        />
        {draft.target_vol != null ? (
          <div className="form-pair">
            <FormGroup label="Target volatility, % a year" labelFor="strategy-vol">
              <NumericInput
                id="strategy-vol"
                fill
                min={2}
                max={100}
                value={Math.round(draft.target_vol * 100)}
                onValueChange={(value) => Number.isFinite(value) && set("target_vol", value / 100)}
              />
            </FormGroup>
            <FormGroup label="Measured over, days" labelFor="strategy-vol-window">
              <NumericInput
                id="strategy-vol-window"
                fill
                min={5}
                max={250}
                value={draft.vol_window}
                onValueChange={(value) => Number.isFinite(value) && set("vol_window", value)}
              />
            </FormGroup>
          </div>
        ) : null}

        <div className="stack-xs mb-2">
          <button
            type="button"
            className="m3-disclosure-btn"
            aria-expanded={showExecution}
            onClick={() => setShowExecution((open) => !open)}
          >
            <span>
              <strong>Execution defaults</strong>{" "}
              <span className="muted num">· {executionSummary}</span>
            </span>
            <Icon icon={showExecution ? "chevron-up" : "chevron-down"} size={14} />
          </button>
          {showExecution ? (
            <div className="stack-xs mt-2">
              <div className="form-pair">
                <FormGroup
                  label="Traded each day, %"
                  labelFor="strategy-rate"
                  helperText="100 moves straight to the target"
                >
                  <NumericInput
                    id="strategy-rate"
                    fill
                    min={1}
                    max={100}
                    value={Math.round(draft.trade_rate * 100)}
                    onValueChange={(value) =>
                      Number.isFinite(value) && set("trade_rate", value / 100)
                    }
                  />
                </FormGroup>
                <FormGroup
                  label="No-trade band, %"
                  labelFor="strategy-band"
                  helperText="Smaller changes are skipped"
                >
                  <NumericInput
                    id="strategy-band"
                    fill
                    min={0}
                    max={50}
                    value={Math.round(draft.band * 100)}
                    onValueChange={(value) => Number.isFinite(value) && set("band", value / 100)}
                  />
                </FormGroup>
              </div>
              <div className="form-pair">
                <FormGroup
                  label="Cost per trade, bps"
                  labelFor="strategy-fee"
                  helperText={
                    measured ? (
                      <>
                        Your {measured.orders} {measured.asset} fills cost {measured.cost_bps} bps{" "}
                        <Button
                          small
                          minimal
                          intent="primary"
                          onClick={() => set("fee_bps", measured.cost_bps)}
                        >
                          Use it
                        </Button>
                      </>
                    ) : undefined
                  }
                >
                  <NumericInput
                    id="strategy-fee"
                    fill
                    min={0}
                    max={500}
                    value={draft.fee_bps}
                    onValueChange={(value) => Number.isFinite(value) && set("fee_bps", value)}
                  />
                </FormGroup>
                <FormGroup label="Fills" labelFor="strategy-fills">
                  <HTMLSelect
                    id="strategy-fills"
                    fill
                    value={draft.fills}
                    onChange={(event) => set("fills", event.target.value as Draft["fills"])}
                  >
                    <option value="next_open">Next open</option>
                    <option value="close">Close</option>
                  </HTMLSelect>
                </FormGroup>
              </div>
              {isCrypto(draft) ? null : (
                <Checkbox
                  label="Judge significance on the US market's century (US equity funds only)"
                  checked={draft.proxy}
                  onChange={(event) => set("proxy", event.currentTarget.checked)}
                />
              )}
            </div>
          ) : null}
        </div>

        <FormGroup label="Note on this version" labelFor="strategy-note">
          <InputGroup
            id="strategy-note"
            value={note}
            placeholder="Why it changed (optional)"
            onValueChange={setNote}
          />
        </FormGroup>
        <SchemaReferenceSection />
        {warnings.length ? (
          <Callout intent="warning" className="mb-2">
            {warnings.map((warning) => (
              <div key={warning}>{warning}</div>
            ))}
          </Callout>
        ) : null}
        {remainingProblems.length ? (
          <Callout intent="danger" compact className="mb-2" role="alert">
            <strong>Before saving:</strong>
            {remainingProblems.map((problem) => (
              <div key={problem}>· {problem}</div>
            ))}
          </Callout>
        ) : null}
        {mode.kind === "edit" && rewordedOnly(mode.draft, draft) ? (
          <Callout intent="primary">
            Only the wording changes: version {mode.version + 1} keeps its lifecycle stage.
          </Callout>
        ) : mode.kind === "edit" ? (
          <Callout intent="warning">
            Saving makes version {mode.version + 1}. The lifecycle starts it again at research, so
            if this strategy trades now it stops until the new version passes its gates.
          </Callout>
        ) : (
          <Callout>New strategies start in research with no capital.</Callout>
        )}
        {preview.data ? (
          <PreviewPanel found={preview.data} stale={tested !== JSON.stringify(draft)} />
        ) : null}
        {preview.error ? (
          <Callout intent="danger" className="mt-2">
            {detail(preview.error)}
          </Callout>
        ) : null}
        {error ? (
          <Callout intent="danger" className="mt-2">
            {detail(error)}
          </Callout>
        ) : null}
      </DialogBody>
      <DialogFooter
        actions={
          <>
            <span className="muted grow caption">
              A rule backtested for the first time counts as a trial
            </span>
            <Button onClick={onClose}>Cancel</Button>
            <Button icon="play" disabled={!ready} loading={preview.isPending} onClick={backtest}>
              Backtest
            </Button>
            <Button intent="primary" disabled={!ready} loading={saving} onClick={save}>
              Save
            </Button>
          </>
        }
      />
    </Dialog>
  );
}

function PreviewPanel({ found, stale }: { found: Preview; stale: boolean }) {
  const dark = useDark();
  const colors = themePalette(dark);
  const result = found.result;
  return (
    <ChartCard
      className="mt-2"
      title={`Backtest, ${day(result.start)} to ${day(result.end)}${stale ? " · draft changed since" : ""}`}
      subtitle="Computed on demand — backtest counts toward deflated Sharpe trials"
      dataNature="historical"
      asOf={day(result.end)}
      controls={
        <StatusBadge kind="dataNature" value="simulated" label="On-demand preview" compact />
      }
    >
      <div className="strip">
        <Figure
          lead
          label="Sharpe"
          value={result.metrics.sharpe.toFixed(2)}
          note={`buy and hold ${result.benchmark.sharpe.toFixed(2)}`}
        />
        <Figure label="CAGR" value={percent(result.metrics.cagr)} />
        <Figure label="Max drawdown" value={percent(result.metrics.max_drawdown)} />
        <Figure
          label="Deflated Sharpe, own history"
          value={percent(result.deflated_sharpe)}
          note={
            result.evidence
              ? `${percent(result.evidence.deflated_sharpe)} on the market since 1927`
              : undefined
          }
        />
      </div>
      {result.checks.map((item) => (
        <div key={item.name} className="inline-actions">
          <Icon
            icon={item.passed ? "tick" : "cross"}
            size={14}
            className={item.passed ? "status-icon-gain" : "status-icon-loss"}
          />
          <span>{item.name}</span>
        </div>
      ))}
      <p className="muted m-0">
        {found.new_trial
          ? `A new rule: the search now counts ${found.trials} distinct rules.`
          : `Tried before, so no new trial; the search counts ${found.trials} rules.`}
      </p>
      <Chart
        label="Draft against buy and hold"
        height={160}
        option={{
          animation: false,
          tooltip: { trigger: "axis" },
          xAxis: { type: "time" },
          yAxis: { type: "value", scale: true },
          series: [
            {
              type: "line",
              name: "Draft",
              symbol: "none",
              color: colors.accent,
              data: result.growth.map((point) => [point.time, point.strategy]),
            },
            {
              type: "line",
              name: "Buy and hold",
              symbol: "none",
              color: colors.muted,
              data: result.growth.map((point) => [point.time, point.benchmark]),
            },
          ],
        }}
      />
    </ChartCard>
  );
}

export async function downloadExport(name?: string): Promise<void> {
  const found = name
    ? await fetchClient.GET("/strategies/{name}/export", { params: { path: { name } } })
    : await fetchClient.GET("/strategies/export");
  if (!found.data) throw new Error(detail(found.error));
  const blob = new Blob([JSON.stringify(found.data, null, 2)], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `${name ?? "strategies"}.strategy.json`;
  link.click();
  URL.revokeObjectURL(link.href);
}

export function ImportDialog({ onClose }: { onClose: () => void }) {
  const client = useQueryClient();
  const [file, setFile] = useState<StrategyFile | null>(null);
  const [fileName, setFileName] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [copy, setCopy] = useState(false);
  const run = api.useMutation("post", "/strategies/import", {
    onSuccess: () => void invalidateStrategies(client),
  });
  const read = async (chosen: File | undefined) => {
    setProblem(null);
    setFile(null);
    run.reset();
    if (!chosen) return;
    setFileName(chosen.name);
    const result = parseStrategyFile(await chosen.text());
    if (result.ok) setFile(result.file);
    else setProblem(result.error);
  };
  return (
    <Dialog isOpen onClose={onClose} title="Import strategies" className="m3-wide-dialog">
      <DialogBody>
        <FormGroup label="Strategy file" helperText="A .strategy.json exported from this platform">
          <FileInput
            fill
            text={fileName || "Choose a file"}
            inputProps={{ accept: "application/json,.json" }}
            onInputChange={(event) => read(event.currentTarget.files?.[0])}
          />
        </FormGroup>
        {file?.strategies ? (
          <p>
            {file.strategies.length} strateg{file.strategies.length === 1 ? "y" : "ies"}:{" "}
            {file.strategies.map((item) => item.draft.name).join(", ")}
          </p>
        ) : null}
        <Checkbox
          label="Import a name already taken as a numbered copy"
          checked={copy}
          onChange={(event) => setCopy(event.currentTarget.checked)}
        />
        <SchemaReferenceSection />
        <p className="muted">
          Each one is checked and starts in research with no capital. Results in the file are shown
          for reference only; the platform tests every strategy itself.
        </p>
        {problem ? <Callout intent="danger">{problem}</Callout> : null}
        {run.error ? <Callout intent="danger">{detail(run.error)}</Callout> : null}
        {run.data ? (
          <Callout intent="success">
            Imported {run.data.names.join(", ")}
            {Object.keys(run.data.renamed).length
              ? `; renamed ${Object.entries(run.data.renamed)
                  .map(([from, to]) => `${from} to ${to}`)
                  .join(", ")}`
              : ""}
          </Callout>
        ) : null}
      </DialogBody>
      <DialogFooter
        actions={
          <>
            <Button onClick={onClose}>{run.data ? "Close" : "Cancel"}</Button>
            {run.data ? null : (
              <Button
                intent="primary"
                disabled={!file}
                loading={run.isPending}
                onClick={() => file && run.mutate({ body: file, params: { query: { copy } } })}
              >
                Import
              </Button>
            )}
          </>
        }
      />
    </Dialog>
  );
}

export function LibraryBar() {
  const phone = usePhone();
  const [editing, setEditing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  if (phone) {
    return (
      <Button
        small
        icon="export"
        onClick={() => downloadExport().catch((error) => setExportError(detail(error)))}
      >
        Export all
      </Button>
    );
  }
  return (
    <>
      <Button small icon="plus" intent="primary" onClick={() => setEditing(true)}>
        New strategy
      </Button>
      <Button small icon="import" onClick={() => setImporting(true)}>
        Import
      </Button>
      <Button
        small
        icon="export"
        onClick={() => downloadExport().catch((error) => setExportError(detail(error)))}
      >
        Export all
      </Button>
      {exportError ? <span className="loss">{exportError}</span> : null}
      {editing ? (
        <StrategyEditor mode={{ kind: "create" }} onClose={() => setEditing(false)} />
      ) : null}
      {importing ? <ImportDialog onClose={() => setImporting(false)} /> : null}
    </>
  );
}

export function Archived() {
  const client = useQueryClient();
  const dark = useDark();
  const phone = usePhone();
  const [open, setOpen] = useState(false);
  const listed = api.useQuery(
    "get",
    "/strategies",
    { params: { query: { archived: true } } },
    { enabled: open },
  );
  const restore = api.useMutation("post", "/strategies/{name}/restore", {
    onSuccess: (_data, vars) => {
      void invalidateStrategies(client);
      notifySuccess(`Restored ${vars.params.path.name}`);
    },
  });
  const archived = (listed.data ?? []).filter((item) => item.archived);
  const columns = useMemo<ColDef<StrategySummary>[]>(
    () => [
      { field: "title", headerName: "Strategy", minWidth: 200 },
      {
        field: "version",
        headerName: "Version",
        valueFormatter: (p) => `v${p.value}`,
        cellClass: numClass,
        width: 110,
      },
      { field: "updated", headerName: "Archived", valueFormatter: timeCell, cellClass: numClass },
      {
        headerName: "Action",
        sortable: false,
        width: 130,
        cellRenderer: (p: { data?: StrategySummary }) =>
          p.data && !phone ? (
            <Button
              small
              loading={restore.isPending}
              onClick={() => p.data && restore.mutate({ params: { path: { name: p.data.name } } })}
            >
              Restore
            </Button>
          ) : (
            <span className="muted caption">{phone ? "Desktop only" : "—"}</span>
          ),
      },
    ],
    [phone, restore],
  );

  return (
    <SectionCard
      title="Archived strategies"
      actions={
        <Switch
          className="m-0"
          label="Show archived"
          checked={open}
          onChange={() => setOpen(!open)}
        />
      }
    >
      {open ? (
        <Loadable
          query={listed}
          rows={3}
          isEmpty={archived.length === 0}
          empty="Nothing archived"
          emptyIcon="archive"
        >
          <Grid
            rows={archived}
            columns={columns}
            rowId={(row) => row.name}
            dark={dark}
            ariaLabel="Archived strategies"
          />
        </Loadable>
      ) : (
        <p className="muted caption m-0">
          Toggle "Show archived" to inspect or restore retired strategy definitions.
        </p>
      )}
      {restore.error ? <Callout intent="danger">{detail(restore.error)}</Callout> : null}
    </SectionCard>
  );
}

export function DefinitionActions({ name }: { name: string }) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const phone = usePhone();
  const found = api.useQuery("get", "/strategies/{name}", { params: { path: { name } } });
  const [mode, setMode] = useState<EditorMode | null>(null);
  const [archiving, setArchiving] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const archive = api.useMutation("post", "/strategies/{name}/archive", {
    onSuccess: () => {
      void invalidateStrategies(client);
      notifySuccess(`Archived ${name}`);
      navigate("/strategies");
    },
  });
  const current = found.data;
  if (!current) return null;
  if (phone) {
    return (
      <Button
        small
        icon="export"
        onClick={() => downloadExport(name).catch((error) => setExportError(detail(error)))}
      >
        Export
      </Button>
    );
  }
  return (
    <>
      <Button
        icon="edit"
        onClick={() => setMode({ kind: "edit", draft: current.draft, version: current.version })}
      >
        Edit
      </Button>
      <Button icon="duplicate" onClick={() => setMode({ kind: "duplicate", draft: current.draft })}>
        Duplicate
      </Button>
      <Button
        icon="export"
        onClick={() => downloadExport(name).catch((error) => setExportError(detail(error)))}
      >
        Export
      </Button>
      <Button icon="archive" onClick={() => setArchiving(true)}>
        Archive
      </Button>
      {exportError ? <span className="loss">{exportError}</span> : null}
      {mode ? <StrategyEditor mode={mode} onClose={() => setMode(null)} /> : null}
      <Dialog
        className="m3-danger-dialog"
        isOpen={archiving}
        onClose={() => setArchiving(false)}
        title="Archive strategy"
        icon="archive"
      >
        <DialogBody>
          <p>
            It leaves every list, backtest and lifecycle check until restored. Its versions are kept
            and still count as trials.
          </p>
          {archive.error ? <Callout intent="danger">{detail(archive.error)}</Callout> : null}
        </DialogBody>
        <DialogFooter
          actions={
            <>
              <Button onClick={() => setArchiving(false)}>Cancel</Button>
              <Button
                intent="danger"
                loading={archive.isPending}
                onClick={() => archive.mutate({ params: { path: { name } } })}
              >
                Archive
              </Button>
            </>
          }
        />
      </Dialog>
    </>
  );
}

export function VersionHistory({ name }: { name: string }) {
  const dark = useDark();
  const found = api.useQuery("get", "/strategies/{name}", { params: { path: { name } } });
  const [shown, setShown] = useState<number | null>(null);
  const version = api.useQuery(
    "get",
    "/strategies/{name}/versions/{version}",
    { params: { path: { name, version: shown ?? 0 } } },
    { enabled: shown != null },
  );
  const current = found.data;
  const columns = useMemo<ColDef<VersionEntry>[]>(
    () => [
      {
        field: "version",
        headerName: "Version",
        valueFormatter: (p) =>
          `v${p.value}${current && p.value === current.version ? " · current" : ""}`,
        cellClass: numClass,
        width: 140,
      },
      { field: "created", headerName: "Saved", valueFormatter: timeCell, cellClass: numClass },
      {
        headerName: "What changed",
        flex: 2,
        valueGetter: (p) =>
          p.data ? changed(p.data.changes) || (p.data.version === 1 ? "first version" : "") : "",
      },
      { field: "note", headerName: "Note" },
      {
        headerName: "Inspect",
        sortable: false,
        width: 100,
        cellRenderer: (p: { data?: VersionEntry }) =>
          p.data ? (
            <Button small minimal onClick={() => p.data && setShown(p.data.version)}>
              View
            </Button>
          ) : null,
      },
    ],
    [current],
  );

  const versionRows = useMemo(
    () =>
      version.data
        ? STRATEGY_LABELS.map(([key, label]) => ({
            field: label,
            value: described(key, version.data[key]),
          }))
        : [],
    [version.data],
  );

  const versionCols = useMemo<ColDef<{ field: string; value: string }>[]>(
    () => [
      { field: "field", headerName: "Parameter", minWidth: 160 },
      { field: "value", headerName: "Value", cellClass: numClass, flex: 1 },
    ],
    [],
  );

  if (!current) return null;
  return (
    <SectionCard
      title={`Versions · ${current.source === "template" ? "built in" : current.source}`}
    >
      <Grid
        rows={current.history}
        columns={columns}
        rowId={(row) => String(row.version)}
        onRow={(row) => setShown(row.version)}
        dark={dark}
        ariaLabel="Strategy version history"
      />
      <Dialog
        isOpen={shown != null}
        onClose={() => setShown(null)}
        title={`${name} v${shown ?? ""}`}
      >
        <DialogBody>
          {version.data ? (
            <Grid
              rows={versionRows}
              columns={versionCols}
              rowId={(row) => row.field}
              dark={dark}
              ariaLabel="Version parameters"
            />
          ) : (
            <Loadable query={version} rows={4}>
              {null}
            </Loadable>
          )}
        </DialogBody>
        <DialogFooter actions={<Button onClick={() => setShown(null)}>Close</Button>} />
      </Dialog>
    </SectionCard>
  );
}
