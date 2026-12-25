import {
  Button,
  Callout,
  Checkbox,
  FormGroup,
  HTMLSelect,
  HTMLTable,
  InputGroup,
  NumericInput,
  Tag,
} from "@blueprintjs/core";
import { useQueryClient } from "@tanstack/react-query";
import type { ColDef } from "ag-grid-community";
import { useState } from "react";
import { api, detail } from "../../api/client";
import { invalidateCompliance } from "../../api/invalidation";
import { useComplianceImpactQuery } from "../../api/queries";
import type { paths } from "../../api/schema";
import { download } from "../../csv";
import { money, percent, time } from "../../format";
import { normalizeSymbol } from "../../forms/validation";
import { useSymbolDrawer } from "../../shell/symbolDrawer";
import { useDark } from "../../shell/theme";
import { notifySuccess } from "../../toaster";
import { Th } from "../Explained";
import { Figure } from "../Figure";
import { Grid } from "../Grid";
import { Loadable } from "../Loadable";
import { SectionCard } from "../SectionCard";
import { StatusBadge } from "../StatusBadge";
import type { ShariahStandard } from "./DecisionDetail";

type HoldingImpact =
  paths["/compliance/impact"]["get"]["responses"]["200"]["content"]["application/json"][number];
type StoredVerdict =
  paths["/compliance/verdicts/{symbol}"]["get"]["responses"]["200"]["content"]["application/json"][number];

const STANDARD_OPTIONS: { value: ShariahStandard; label: string }[] = [
  { value: "AAOIFI_21", label: "AAOIFI Standard 21" },
  { value: "DJIM", label: "Dow Jones Islamic (DJIM)" },
  { value: "SP_SHARIAH", label: "S&P Shariah" },
  { value: "MSCI_ISLAMIC", label: "MSCI Islamic" },
];

function shariahValue(status: string | undefined, allowed: boolean): string {
  if (status) {
    const norm = status.toLowerCase();
    if (norm === "compliant" || norm === "watch" || norm === "unscreened") return norm;
    if (norm === "breached_freeze_buys" || norm === "non_compliant" || norm === "liquidate") {
      return "non_compliant";
    }
  }
  return allowed ? "compliant" : "non_compliant";
}

function impactActionRisk(action: HoldingImpact["action_required"]): {
  riskValue: string;
  label: string;
} {
  if (action === "liquidate") return { riskValue: "critical", label: "Liquidate" };
  if (action === "freeze_buys") return { riskValue: "warn", label: "Freeze buys" };
  if (action === "monitor") return { riskValue: "warn", label: "Monitor" };
  return { riskValue: "normal", label: "None" };
}

const IMPACT_COLUMNS: ColDef<HoldingImpact>[] = [
  { field: "symbol", headerName: "Symbol", width: 100, filter: true },
  {
    field: "market_value",
    headerName: "Market value",
    width: 125,
    type: "rightAligned",
    valueFormatter: (p) => money(p.value),
    cellClass: "num",
  },
  {
    field: "status",
    headerName: "Shariah",
    width: 145,
    cellRenderer: (p: { data?: HoldingImpact }) =>
      p.data ? (
        <StatusBadge kind="shariah" value={shariahValue(p.data.status, p.data.allowed)} compact />
      ) : null,
  },
  {
    field: "action_required",
    headerName: "Action required",
    width: 145,
    cellRenderer: (p: { data?: HoldingImpact }) => {
      if (!p.data) return null;
      const mapped = impactActionRisk(p.data.action_required);
      return <StatusBadge kind="risk" value={mapped.riskValue} label={mapped.label} compact />;
    },
  },
  { field: "as_of", headerName: "As of", width: 110, valueFormatter: (p) => p.value ?? "—" },
  { field: "rationale", headerName: "Rationale", flex: 2, cellClass: "muted" },
];

const VERDICT_HISTORY_COLUMNS: ColDef<StoredVerdict>[] = [
  { field: "as_of", headerName: "As of", width: 110, cellClass: "num" },
  {
    field: "recorded_at",
    headerName: "Recorded",
    width: 150,
    valueFormatter: (p) => time(p.value),
    cellClass: "num muted",
  },
  { field: "standard", headerName: "Standard", width: 120, filter: true },
  {
    field: "status",
    headerName: "Verdict",
    width: 145,
    cellRenderer: (p: { data?: StoredVerdict }) =>
      p.data ? (
        <StatusBadge kind="shariah" value={shariahValue(p.data.status, p.data.allowed)} compact />
      ) : null,
  },
  {
    field: "allowed",
    headerName: "Trade gate",
    width: 125,
    cellRenderer: (p: { data?: StoredVerdict }) =>
      p.data ? (
        <StatusBadge
          kind="shariah"
          value={p.data.allowed ? "compliant" : "non_compliant"}
          label={p.data.allowed ? "Allowed" : "Blocked"}
          compact
        />
      ) : null,
  },
  { field: "source", headerName: "Source", width: 140 },
  { field: "rationale", headerName: "Rationale", flex: 2, cellClass: "muted" },
];

export function PortfolioImpactPanel() {
  const dark = useDark();
  const openSymbol = useSymbolDrawer();
  const [standard, setStandard] = useState<ShariahStandard>("AAOIFI_21");
  const impact = useComplianceImpactQuery(standard);
  const rows = impact.data ?? [];

  return (
    <SectionCard
      id="portfolio-shariah-impact"
      title="Portfolio Shariah impact"
      subtitle="Assesses live held positions against bi-temporal Shariah verdicts and remediation actions."
      actions={
        <HTMLSelect
          value={standard}
          onChange={(e) => setStandard(e.currentTarget.value as ShariahStandard)}
          options={STANDARD_OPTIONS}
          aria-label="Shariah standard"
        />
      }
    >
      <Loadable
        query={impact}
        rows={3}
        isEmpty={rows.length === 0}
        empty="No held positions to assess under this standard."
      >
        <Grid
          rows={rows}
          columns={IMPACT_COLUMNS}
          rowId={(row) => `${row.symbol}-${row.standard}`}
          onRow={(row) => openSymbol(row.symbol)}
          height="auto"
          dark={dark}
          ariaLabel="Portfolio Shariah impact"
        />
      </Loadable>
    </SectionCard>
  );
}

export function MethodologyComparePanel() {
  const dark = useDark();
  const client = useQueryClient();
  const [symbol, setSymbol] = useState("SPUS");
  const [asOf, setAsOf] = useState(new Date().toISOString().slice(0, 10));
  const [revenue, setRevenue] = useState(10_000);
  const [impure, setImpure] = useState(200);
  const [debt, setDebt] = useState(2_500);
  const [cash, setCash] = useState(2_000);
  const [receivables, setReceivables] = useState(2_000);
  const [denominator, setDenominator] = useState(12_000);
  const [standard, setStandard] = useState<ShariahStandard>("AAOIFI_21");
  const [persist, setPersist] = useState(false);

  const [lookupSym, setLookupSym] = useState("SPUS");

  const compare = api.useMutation("post", "/compliance/compare");
  const evaluate = api.useMutation("post", "/compliance/evaluate", {
    onSuccess: (v) => {
      if (persist) {
        void invalidateCompliance(client);
        void client.invalidateQueries({
          queryKey: ["get", "/compliance/verdicts/{symbol}"],
        });
      }
      void notifySuccess(`${v.symbol} evaluated (${v.standard}): ${v.status}`);
    },
  });
  const history = api.useQuery(
    "get",
    "/compliance/verdicts/{symbol}",
    { params: { path: { symbol: normalizeSymbol(lookupSym) || "SPUS" }, query: { limit: 20 } } },
    { enabled: Boolean(normalizeSymbol(lookupSym)) },
  );

  const snapshot = () => ({
    symbol: normalizeSymbol(symbol) || "SPUS",
    as_of: asOf,
    total_revenue: revenue,
    impure_income: impure,
    interest_bearing_debt: debt,
    cash_and_interest_securities: cash,
    accounts_receivable: receivables,
    denominator_value: denominator,
    activities: [],
  });

  return (
    <div className="stack">
      <SectionCard
        id="shariah-comparator"
        title="Multi-standard Shariah comparator & evaluator"
        subtitle="Standards differ — review with qualified Shariah supervision."
        badge={
          <div className="m3-badge-row">
            <StatusBadge kind="dataNature" value="hypothetical" compact />
            <Tag minimal round icon="info-sign">
              Computed on demand — not persisted
            </Tag>
            <StatusBadge
              kind="dataNature"
              value={persist ? "live" : "hypothetical"}
              label={persist ? "Evaluation: persist=true" : "Evaluation: preview only"}
              compact
            />
          </div>
        }
      >
        <div className="settings-fields">
          <FormGroup label="Symbol" labelFor="sh-sym" className="m-0">
            <InputGroup id="sh-sym" value={symbol} onValueChange={setSymbol} />
          </FormGroup>
          <FormGroup label="As of" labelFor="sh-date" className="m-0">
            <InputGroup
              id="sh-date"
              value={asOf}
              onValueChange={setAsOf}
              placeholder="YYYY-MM-DD"
            />
          </FormGroup>
          <FormGroup label="Total revenue" labelFor="sh-rev" className="m-0">
            <NumericInput
              id="sh-rev"
              fill
              min={0}
              value={revenue}
              onValueChange={(v) => Number.isFinite(v) && setRevenue(v)}
            />
          </FormGroup>
          <FormGroup label="Impure income" labelFor="sh-imp" className="m-0">
            <NumericInput
              id="sh-imp"
              fill
              min={0}
              value={impure}
              onValueChange={(v) => Number.isFinite(v) && setImpure(v)}
            />
          </FormGroup>
          <FormGroup label="Interest debt" labelFor="sh-debt" className="m-0">
            <NumericInput
              id="sh-debt"
              fill
              min={0}
              value={debt}
              onValueChange={(v) => Number.isFinite(v) && setDebt(v)}
            />
          </FormGroup>
          <FormGroup label="Cash & securities" labelFor="sh-cash" className="m-0">
            <NumericInput
              id="sh-cash"
              fill
              min={0}
              value={cash}
              onValueChange={(v) => Number.isFinite(v) && setCash(v)}
            />
          </FormGroup>
          <FormGroup label="Receivables" labelFor="sh-rec" className="m-0">
            <NumericInput
              id="sh-rec"
              fill
              min={0}
              value={receivables}
              onValueChange={(v) => Number.isFinite(v) && setReceivables(v)}
            />
          </FormGroup>
          <FormGroup label="Denominator (Mkt cap / Assets)" labelFor="sh-den" className="m-0">
            <NumericInput
              id="sh-den"
              fill
              min={1}
              value={denominator}
              onValueChange={(v) => Number.isFinite(v) && setDenominator(v)}
            />
          </FormGroup>
        </div>
        <div className="row">
          <Button
            intent="primary"
            icon="comparison"
            loading={compare.isPending}
            onClick={() => compare.mutate({ body: snapshot() })}
          >
            Compare all 4 standards
          </Button>
          <HTMLSelect
            value={standard}
            onChange={(e) => setStandard(e.currentTarget.value as ShariahStandard)}
            options={STANDARD_OPTIONS}
            aria-label="Standard to evaluate"
          />
          <Checkbox
            className="m-0"
            checked={persist}
            onChange={(e) => setPersist(e.currentTarget.checked)}
            label="Persist verdict (persist: true)"
          />
          <Button
            outlined
            icon="endorsed"
            loading={evaluate.isPending}
            onClick={() =>
              evaluate.mutate({
                body: {
                  snapshot: snapshot(),
                  standard,
                  source: "manual-frontend",
                  persist,
                },
              })
            }
          >
            {persist ? `Evaluate & persist ${standard}` : `Preview ${standard}`}
          </Button>
        </div>
        {compare.isError ? (
          <Callout intent="danger" compact>
            {detail(compare.error)}
          </Callout>
        ) : null}
        {evaluate.isError ? (
          <Callout intent="danger" compact>
            {detail(evaluate.error)}
          </Callout>
        ) : null}
        {evaluate.data ? (
          <Callout
            compact
            intent={evaluate.data.allowed ? "success" : "danger"}
            icon={evaluate.data.allowed ? "endorsed" : "ban-circle"}
          >
            <div className="panel-head">
              <div className="m3-badge-row">
                <strong>
                  {evaluate.data.symbol} ({evaluate.data.standard})
                </strong>
                <StatusBadge
                  kind="shariah"
                  value={shariahValue(evaluate.data.status, evaluate.data.allowed)}
                  compact
                />
                <StatusBadge
                  kind="dataNature"
                  value={persist ? "live" : "hypothetical"}
                  label={persist ? "Persisted to verdict log" : "Preview only — not persisted"}
                  compact
                />
              </div>
              <span className="muted caption">{evaluate.data.as_of}</span>
            </div>
            {evaluate.data.reasons.length > 0 ? (
              <p className="m-0 mt-1">{evaluate.data.reasons.join("; ")}</p>
            ) : null}
          </Callout>
        ) : null}
        {compare.data ? (
          <div className="stack-xs">
            <Callout compact intent={compare.data.unanimous_allowed ? "success" : "warning"}>
              {compare.data.unanimous_allowed
                ? `Unanimous compliance across all 4 standards for ${compare.data.symbol}.`
                : `Methodology disagreement: ${compare.data.disagreements.join("; ") || "not unanimously allowed"}.`}
            </Callout>
            <HTMLTable compact striped className="table-full num">
              <thead>
                <tr>
                  <Th>Standard</Th>
                  <Th>Status</Th>
                  <Th>Gate</Th>
                  <Th>Ratio checks</Th>
                  <Th>Min headroom</Th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(compare.data.verdicts).map(([std, verdict]) => (
                  <tr key={std}>
                    <td>
                      <strong>{std}</strong>
                    </td>
                    <td>
                      <StatusBadge
                        kind="shariah"
                        value={shariahValue(verdict.status, verdict.allowed)}
                        compact
                      />
                    </td>
                    <td>
                      <StatusBadge
                        kind="shariah"
                        value={verdict.allowed ? "compliant" : "non_compliant"}
                        label={verdict.allowed ? "Allowed" : "Blocked"}
                        compact
                      />
                    </td>
                    <td>
                      {verdict.ratios
                        .map((r) => `${r.name}: ${percent(r.value, 1)}/${percent(r.limit, 1)}`)
                        .join(" · ")}
                    </td>
                    <td>{verdict.min_headroom == null ? "—" : percent(verdict.min_headroom, 1)}</td>
                  </tr>
                ))}
              </tbody>
            </HTMLTable>
          </div>
        ) : null}
      </SectionCard>

      <SectionCard
        id="verdict-history"
        title="Bi-temporal verdict history"
        subtitle="Immutable persisted Shariah compliance verdicts by symbol."
        badge={<StatusBadge kind="dataNature" value="historical" compact />}
        actions={
          <InputGroup
            leftIcon="search"
            value={lookupSym}
            onValueChange={setLookupSym}
            placeholder="Symbol (e.g. SPUS)"
            aria-label="Lookup symbol verdict history"
          />
        }
      >
        <Loadable
          query={history}
          rows={3}
          isEmpty={(history.data ?? []).length === 0}
          empty="No persisted bi-temporal verdicts recorded for this symbol."
        >
          <Grid
            rows={history.data ?? []}
            columns={VERDICT_HISTORY_COLUMNS}
            rowId={(v) => String(v.id)}
            height="auto"
            dark={dark}
            ariaLabel="Bi-temporal verdict history"
          />
        </Loadable>
      </SectionCard>
    </div>
  );
}

export function AaoifiAndAuditPanel() {
  const [symbol, setSymbol] = useState("SPUS");
  const [impurePerShare, setImpurePerShare] = useState(0.12);
  const [shares, setShares] = useState(100);
  const [auditStandard, setAuditStandard] = useState<ShariahStandard>("AAOIFI_21");

  const aaoifi = api.useMutation("post", "/ledger/purification/aaoifi-per-share");
  const report = api.useQuery(
    "get",
    "/compliance/audit-report",
    { params: { query: { standard: auditStandard, limit: 100 } } },
    { staleTime: 60_000 },
  );

  const downloadJson = () => {
    if (!report.data) return;
    const blob = new Blob([JSON.stringify(report.data, null, 2)], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `shariah-audit-${auditStandard}-${report.data.generated_at.slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="stack">
      <SectionCard
        id="aaoifi-purification"
        title="AAOIFI Standard 21 per-share purification"
        subtitle="On-demand impure income per-share purification estimator."
        badge={
          <div className="m3-badge-row">
            <StatusBadge kind="dataNature" value="hypothetical" compact />
            <Tag minimal round icon="info-sign">
              Computed on demand — not persisted
            </Tag>
          </div>
        }
      >
        <div className="settings-fields">
          <FormGroup label="Symbol" labelFor="aa-sym" className="m-0">
            <InputGroup id="aa-sym" value={symbol} onValueChange={setSymbol} />
          </FormGroup>
          <FormGroup label="Impure income / share ($)" labelFor="aa-ips" className="m-0">
            <NumericInput
              id="aa-ips"
              fill
              min={0}
              minorStepSize={0.01}
              value={impurePerShare}
              onValueChange={(v) => Number.isFinite(v) && setImpurePerShare(v)}
            />
          </FormGroup>
          <FormGroup label="Shares override" labelFor="aa-sh" className="m-0">
            <NumericInput
              id="aa-sh"
              fill
              min={0}
              value={shares}
              onValueChange={(v) => Number.isFinite(v) && setShares(v)}
            />
          </FormGroup>
        </div>
        <div>
          <Button
            small
            icon="calculator"
            loading={aaoifi.isPending}
            onClick={() => {
              const sym = normalizeSymbol(symbol) || "SPUS";
              aaoifi.mutate({
                body: {
                  impure_per_share: { [sym]: impurePerShare },
                  shares_override: shares > 0 ? { [sym]: shares } : null,
                },
              });
            }}
          >
            Calculate purification
          </Button>
        </div>
        {aaoifi.isError ? (
          <Callout intent="danger" compact>
            {detail(aaoifi.error)}
          </Callout>
        ) : null}
        {aaoifi.data ? (
          <div className="stack-sm">
            <div className="panel-head">
              <div className="strip">
                <Figure label="Year" value={aaoifi.data.year} />
                <Figure label="Methodology" value={aaoifi.data.methodology} />
                <Figure label="Total owed" value={money(Number(aaoifi.data.owed))} />
              </div>
              <Button
                small
                icon="download"
                disabled={aaoifi.data.rows.length === 0}
                onClick={() =>
                  aaoifi.data &&
                  download(
                    `aaoifi-purification-${aaoifi.data.year}.csv`,
                    aaoifi.data.rows.map((r) => ({
                      symbol: r.symbol,
                      shares: r.shares,
                      impure_income_per_share: r.impure_income_per_share ?? "",
                      owed: r.owed ?? "",
                    })),
                  )
                }
              >
                Export CSV
              </Button>
            </div>
            {aaoifi.data.missing.length > 0 ? (
              <Callout intent="warning" compact>
                Missing impure-income-per-share data for: {aaoifi.data.missing.join(", ")}
              </Callout>
            ) : null}
            <HTMLTable compact striped className="table-full num">
              <thead>
                <tr>
                  <Th>Symbol</Th>
                  <Th className="right">Shares</Th>
                  <Th className="right">Impure / share</Th>
                  <Th className="right">Owed</Th>
                </tr>
              </thead>
              <tbody>
                {aaoifi.data.rows.map((row) => (
                  <tr key={row.symbol}>
                    <td>
                      <strong>{row.symbol}</strong>
                    </td>
                    <td className="right">{row.shares}</td>
                    <td className="right">
                      {row.impure_income_per_share == null
                        ? "—"
                        : money(Number(row.impure_income_per_share))}
                    </td>
                    <td className="right">{row.owed == null ? "—" : money(Number(row.owed))}</td>
                  </tr>
                ))}
              </tbody>
            </HTMLTable>
          </div>
        ) : null}
      </SectionCard>

      <SectionCard
        id="shariah-audit-report"
        title="Shariah audit report"
        subtitle="Summary of persisted governance verdicts and compliance breakdown."
        badge={<StatusBadge kind="dataNature" value="historical" compact />}
        actions={
          <div className="inline-actions">
            <HTMLSelect
              value={auditStandard}
              onChange={(e) => setAuditStandard(e.currentTarget.value as ShariahStandard)}
              options={STANDARD_OPTIONS}
              aria-label="Audit report standard"
            />
            <Button small icon="download" disabled={!report.data} onClick={downloadJson}>
              JSON
            </Button>
            <Button
              small
              icon="document"
              disabled={!report.data || report.data.recent_verdicts.length === 0}
              onClick={() =>
                report.data &&
                download(
                  `shariah-audit-${auditStandard}.csv`,
                  report.data.recent_verdicts.map((v) => ({
                    as_of: v.as_of,
                    symbol: v.symbol,
                    standard: v.standard,
                    status: v.status,
                    allowed: v.allowed,
                    source: v.source,
                    rationale: v.rationale,
                  })),
                )
              }
            >
              CSV
            </Button>
          </div>
        }
      >
        <Loadable query={report} rows={3}>
          {report.data ? (
            <div className="strip">
              <Figure label="Total verdicts" value={report.data.total_verdicts} />
              <Figure label="Compliant" value={report.data.compliant_count} tone="gain" />
              <Figure label="Watch" value={report.data.watch_count} />
              <Figure
                label="Breached"
                value={report.data.breached_count}
                tone={report.data.breached_count > 0 ? "loss" : "flat"}
              />
              <Figure label="Generated" value={time(report.data.generated_at)} />
            </div>
          ) : null}
        </Loadable>
      </SectionCard>
    </div>
  );
}
