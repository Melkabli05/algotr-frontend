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
import { useState } from "react";
import { api, detail } from "../../api/client";
import { invalidateCompliance } from "../../api/invalidation";
import { useComplianceImpactQuery } from "../../api/queries";
import { download } from "../../csv";
import { money, percent, time } from "../../format";
import { normalizeSymbol } from "../../forms/validation";
import { notifySuccess } from "../../toaster";
import { Th } from "../Explained";
import { Figure } from "../Figure";
import { Loadable } from "../Loadable";
import type { ShariahStandard } from "./DecisionDetail";

const STANDARD_OPTIONS: { value: ShariahStandard; label: string }[] = [
  { value: "AAOIFI_21", label: "AAOIFI Standard 21" },
  { value: "DJIM", label: "Dow Jones Islamic (DJIM)" },
  { value: "SP_SHARIAH", label: "S&P Shariah" },
  { value: "MSCI_ISLAMIC", label: "MSCI Islamic" },
];

export function PortfolioImpactPanel() {
  const [standard, setStandard] = useState<ShariahStandard>("AAOIFI_21");
  const impact = useComplianceImpactQuery(standard);
  const rows = impact.data ?? [];

  return (
    <section className="panel stack-sm">
      <div className="panel-head">
        <h2 className="panel-title m-0">Portfolio Shariah impact</h2>
        <HTMLSelect
          value={standard}
          onChange={(e) => setStandard(e.currentTarget.value as ShariahStandard)}
          options={STANDARD_OPTIONS}
          aria-label="Shariah standard"
        />
      </div>
      <Loadable
        query={impact}
        rows={3}
        isEmpty={rows.length === 0}
        empty="No held positions to assess under this standard."
      >
        <HTMLTable compact striped className="table-full num">
          <thead>
            <tr>
              <Th>Symbol</Th>
              <Th className="right">Market value</Th>
              <Th>Status</Th>
              <Th>Action required</Th>
              <Th>As of</Th>
              <Th>Rationale</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={`${row.symbol}-${row.standard}`}>
                <td>
                  <strong>{row.symbol}</strong>
                </td>
                <td className="right">{money(row.market_value)}</td>
                <td>
                  <Tag minimal round intent={row.allowed ? "success" : "danger"}>
                    {row.status.replaceAll("_", " ")}
                  </Tag>
                </td>
                <td>
                  <Tag
                    minimal
                    intent={
                      row.action_required === "liquidate"
                        ? "danger"
                        : row.action_required === "freeze_buys" || row.action_required === "monitor"
                          ? "warning"
                          : "success"
                    }
                  >
                    {row.action_required.replaceAll("_", " ")}
                  </Tag>
                </td>
                <td>{row.as_of ?? "—"}</td>
                <td className="muted">{row.rationale}</td>
              </tr>
            ))}
          </tbody>
        </HTMLTable>
      </Loadable>
    </section>
  );
}

export function MethodologyComparePanel() {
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
      if (persist) void invalidateCompliance(client);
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
      <section className="panel stack-sm">
        <div className="panel-head">
          <h2 className="panel-title m-0">Multi-standard Shariah comparator & evaluator</h2>
          <span className="m3-notice-inline">
            Standards differ — review with qualified Shariah supervision
          </span>
        </div>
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
            label="Persist verdict"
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
            Evaluate {standard}
          </Button>
        </div>
        {compare.isError ? (
          <Callout intent="danger" compact>
            {detail(compare.error)}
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
                  <Th>Allowed</Th>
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
                    <td>{verdict.status.replaceAll("_", " ")}</td>
                    <td className={verdict.allowed ? "gain" : "loss"}>
                      {verdict.allowed ? "Yes" : "No"}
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
      </section>

      <section className="panel stack-sm">
        <div className="panel-head">
          <h2 className="panel-title m-0">Bi-temporal verdict history</h2>
          <InputGroup
            leftIcon="search"
            value={lookupSym}
            onValueChange={setLookupSym}
            placeholder="Symbol (e.g. SPUS)"
            aria-label="Lookup symbol verdict history"
          />
        </div>
        <Loadable
          query={history}
          rows={3}
          isEmpty={(history.data ?? []).length === 0}
          empty="No persisted bi-temporal verdicts recorded for this symbol."
        >
          <HTMLTable compact striped className="table-full num">
            <thead>
              <tr>
                <Th>As of</Th>
                <Th>Recorded</Th>
                <Th>Standard</Th>
                <Th>Status</Th>
                <Th>Allowed</Th>
                <Th>Source</Th>
                <Th>Rationale</Th>
              </tr>
            </thead>
            <tbody>
              {(history.data ?? []).map((v) => (
                <tr key={v.id}>
                  <td>{v.as_of}</td>
                  <td className="muted">{time(v.recorded_at)}</td>
                  <td>{v.standard}</td>
                  <td>{v.status.replaceAll("_", " ")}</td>
                  <td className={v.allowed ? "gain" : "loss"}>{v.allowed ? "Yes" : "No"}</td>
                  <td>{v.source}</td>
                  <td className="muted">{v.rationale}</td>
                </tr>
              ))}
            </tbody>
          </HTMLTable>
        </Loadable>
      </section>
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
      <section className="panel stack-sm">
        <div className="panel-head">
          <h2 className="panel-title m-0">AAOIFI Standard 21 per-share purification</h2>
          <Tag minimal round>
            On-demand calculator
          </Tag>
        </div>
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
      </section>

      <section className="panel stack-sm">
        <div className="panel-head">
          <h2 className="panel-title m-0">Shariah audit report</h2>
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
        </div>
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
      </section>
    </div>
  );
}
