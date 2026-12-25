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
import { invalidateIntelligence } from "../../api/invalidation";
import { usePortfoliosQuery, useStrategyCatalogQuery } from "../../api/queries";
import { money, percent } from "../../format";
import { notifySuccess } from "../../toaster";
import { Th } from "../Explained";
import { Figure } from "../Figure";
import { Loadable } from "../Loadable";
import type { ShariahStandard } from "./DecisionDetail";

/**
 * Portfolio Mandates (policy profiles), Sleeve Allocation Optimizer, and
 * Model Uncertainty Evaluator. Clearly labeled as policy profiles, not separate accounts.
 */
export function PortfolioMandatesPanel() {
  const client = useQueryClient();
  const mandates = usePortfoliosQuery();
  const catalog = useStrategyCatalogQuery();

  const [name, setName] = useState("");
  const [standard, setStandard] = useState<ShariahStandard>("AAOIFI_21");
  const [capital, setCapital] = useState(100_000);
  const [maxGrossPct, setMaxGrossPct] = useState(100);
  const [maxDrawdownPct, setMaxDrawdownPct] = useState(15);
  const [maxSinglePct, setMaxSinglePct] = useState(15);
  const [reservePct, setReservePct] = useState(10);
  const [allowedRaw, setAllowedRaw] = useState("");

  const [checkName, setCheckName] = useState("");
  const [checkStrategy, setCheckStrategy] = useState("halal-etf-trend");
  const [checkWeightPct, setCheckWeightPct] = useState(10);
  const [checkCurrentPct, setCheckCurrentPct] = useState(40);

  const [allocMethod, setAllocMethod] = useState<"hrp" | "erc" | "inverse_vol">("hrp");
  const [allocUseRegime, setAllocUseRegime] = useState(true);

  const [predRaw, setPredRaw] = useState("0.012, 0.010, 0.015, 0.008");

  const create = api.useMutation("post", "/intelligence/portfolios", {
    onSuccess: (created) => {
      setName("");
      setCheckName(created.name);
      void invalidateIntelligence(client);
      void notifySuccess(`Created portfolio mandate "${created.name}"`);
    },
  });
  const checkPolicy = api.useMutation("post", "/intelligence/portfolios/{name}/check-policy");
  const allocate = api.useMutation("post", "/intelligence/allocate");
  const evalUncert = api.useMutation("post", "/intelligence/uncertainty");

  const strategyNames = (catalog.data ?? []).map((s) => s.name);
  const list = mandates.data ?? [];

  const handleCreate = () => {
    const clean = name.trim();
    if (!clean) return;
    const allowed_strategies = allowedRaw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    create.mutate({
      body: {
        name: clean,
        shariah_standard: standard,
        capital_usd: capital,
        max_gross: Math.max(0.05, Math.min(1, maxGrossPct / 100)),
        max_drawdown: Math.max(0.01, Math.min(1, maxDrawdownPct / 100)),
        max_single_name: Math.max(0.01, Math.min(1, maxSinglePct / 100)),
        cash_reserve_ratio: Math.max(0, Math.min(0.95, reservePct / 100)),
        allowed_strategies,
        active: true,
      },
    });
  };

  return (
    <div className="stack">
      <section className="panel stack-sm">
        <div className="panel-head">
          <div className="row">
            <h2 className="panel-title m-0">Portfolio mandates</h2>
            <Tag minimal round>
              Policy profiles
            </Tag>
          </div>
          <span className="m3-notice-inline">Create / list / policy-check only</span>
        </div>
        <Callout intent="primary" compact icon="info-sign">
          Mandates define isolated risk, cash-reserve, strategy allow-list, and Shariah policies.
          They do not create separate brokerage accounts or ledgers.
        </Callout>

        <Loadable
          query={mandates}
          rows={3}
          isEmpty={list.length === 0}
          empty="No portfolio mandates configured yet."
        >
          <HTMLTable compact striped className="table-full num">
            <thead>
              <tr>
                <Th>Name</Th>
                <Th>Standard</Th>
                <Th className="right">Capital</Th>
                <Th className="right">Max gross</Th>
                <Th className="right">Max DD</Th>
                <Th className="right">Reserve</Th>
                <Th>Allowed strategies</Th>
              </tr>
            </thead>
            <tbody>
              {list.map((m) => (
                <tr key={m.id}>
                  <td>
                    <strong>{m.name}</strong>
                  </td>
                  <td>{m.shariah_standard}</td>
                  <td className="right">{money(m.capital_usd)}</td>
                  <td className="right">{percent(m.max_gross, 0)}</td>
                  <td className="right">{percent(m.max_drawdown, 0)}</td>
                  <td className="right">{percent(m.cash_reserve_ratio, 0)}</td>
                  <td className="muted">
                    {m.allowed_strategies.length > 0 ? m.allowed_strategies.join(", ") : "Any"}
                  </td>
                </tr>
              ))}
            </tbody>
          </HTMLTable>
        </Loadable>

        <div className="grid-2">
          <div className="m3-sub-card stack-sm">
            <h3 className="panel-title m-0">Create mandate</h3>
            <div className="settings-fields">
              <FormGroup label="Mandate name" labelFor="pm-name" className="m-0">
                <InputGroup
                  id="pm-name"
                  value={name}
                  onValueChange={setName}
                  placeholder="core-growth"
                />
              </FormGroup>
              <FormGroup label="Shariah standard" labelFor="pm-std" className="m-0">
                <HTMLSelect
                  id="pm-std"
                  fill
                  value={standard}
                  onChange={(e) => setStandard(e.currentTarget.value as ShariahStandard)}
                  options={[
                    { value: "AAOIFI_21", label: "AAOIFI 21" },
                    { value: "DJIM", label: "DJIM" },
                    { value: "SP_SHARIAH", label: "S&P Shariah" },
                    { value: "MSCI_ISLAMIC", label: "MSCI Islamic" },
                  ]}
                />
              </FormGroup>
              <FormGroup label="Capital ($)" labelFor="pm-cap" className="m-0">
                <NumericInput
                  id="pm-cap"
                  fill
                  min={1000}
                  value={capital}
                  onValueChange={(v) => Number.isFinite(v) && setCapital(v)}
                />
              </FormGroup>
              <FormGroup label="Max gross (%)" labelFor="pm-gross" className="m-0">
                <NumericInput
                  id="pm-gross"
                  fill
                  min={5}
                  max={100}
                  value={maxGrossPct}
                  onValueChange={(v) => Number.isFinite(v) && setMaxGrossPct(v)}
                />
              </FormGroup>
              <FormGroup label="Max DD (%)" labelFor="pm-dd" className="m-0">
                <NumericInput
                  id="pm-dd"
                  fill
                  min={1}
                  max={100}
                  value={maxDrawdownPct}
                  onValueChange={(v) => Number.isFinite(v) && setMaxDrawdownPct(v)}
                />
              </FormGroup>
              <FormGroup label="Single name (%)" labelFor="pm-sn" className="m-0">
                <NumericInput
                  id="pm-sn"
                  fill
                  min={1}
                  max={100}
                  value={maxSinglePct}
                  onValueChange={(v) => Number.isFinite(v) && setMaxSinglePct(v)}
                />
              </FormGroup>
              <FormGroup label="Cash reserve (%)" labelFor="pm-res" className="m-0">
                <NumericInput
                  id="pm-res"
                  fill
                  min={0}
                  max={95}
                  value={reservePct}
                  onValueChange={(v) => Number.isFinite(v) && setReservePct(v)}
                />
              </FormGroup>
              <FormGroup label="Allowed strategies" labelFor="pm-strats" className="m-0">
                <InputGroup
                  id="pm-strats"
                  value={allowedRaw}
                  onValueChange={setAllowedRaw}
                  placeholder="comma-separated (blank = any)"
                />
              </FormGroup>
            </div>
            <div>
              <Button
                intent="primary"
                small
                icon="plus"
                loading={create.isPending}
                disabled={!name.trim()}
                onClick={handleCreate}
              >
                Create mandate
              </Button>
            </div>
            {create.isError ? (
              <Callout intent="danger" compact>
                {detail(create.error)}
              </Callout>
            ) : null}
          </div>

          <div className="m3-sub-card stack-sm">
            <h3 className="panel-title m-0">Validate against mandate</h3>
            <div className="settings-fields">
              <FormGroup label="Mandate" labelFor="pc-name" className="m-0">
                <HTMLSelect
                  id="pc-name"
                  fill
                  value={checkName || list[0]?.name || ""}
                  onChange={(e) => setCheckName(e.currentTarget.value)}
                  options={
                    list.length > 0
                      ? list.map((m) => ({ value: m.name, label: m.name }))
                      : [{ value: "", label: "No mandates" }]
                  }
                />
              </FormGroup>
              <FormGroup label="Strategy" labelFor="pc-strat" className="m-0">
                <InputGroup id="pc-strat" value={checkStrategy} onValueChange={setCheckStrategy} />
              </FormGroup>
              <FormGroup label="Proposed weight (%)" labelFor="pc-w" className="m-0">
                <NumericInput
                  id="pc-w"
                  fill
                  min={0}
                  max={100}
                  value={checkWeightPct}
                  onValueChange={(v) => Number.isFinite(v) && setCheckWeightPct(v)}
                />
              </FormGroup>
              <FormGroup label="Current gross (%)" labelFor="pc-g" className="m-0">
                <NumericInput
                  id="pc-g"
                  fill
                  min={0}
                  max={100}
                  value={checkCurrentPct}
                  onValueChange={(v) => Number.isFinite(v) && setCheckCurrentPct(v)}
                />
              </FormGroup>
            </div>
            <div>
              <Button
                small
                icon="shield"
                loading={checkPolicy.isPending}
                disabled={!(checkName || list[0]?.name)}
                onClick={() =>
                  checkPolicy.mutate({
                    params: { path: { name: checkName || list[0]?.name || "" } },
                    body: {
                      strategy: checkStrategy.trim() || "manual",
                      proposed_weight: Math.max(0, Math.min(1, checkWeightPct / 100)),
                      current_gross: Math.max(0, Math.min(1, checkCurrentPct / 100)),
                    },
                  })
                }
              >
                Check policy
              </Button>
            </div>
            {checkPolicy.data ? (
              <Callout compact intent={checkPolicy.data.allowed ? "success" : "danger"}>
                <strong>{checkPolicy.data.allowed ? "Allowed" : "Blocked"}</strong> · projected{" "}
                {percent(checkPolicy.data.projected_gross, 1)} / cap{" "}
                {percent(checkPolicy.data.effective_gross_cap, 1)}
                {checkPolicy.data.reasons.length > 0
                  ? ` — ${checkPolicy.data.reasons.join("; ")}`
                  : ""}
              </Callout>
            ) : null}
          </div>
        </div>
      </section>

      <div className="grid-2">
        <section className="panel stack-sm">
          <div className="panel-head">
            <h2 className="panel-title m-0">Sleeve allocation optimizer</h2>
            <Tag minimal round>
              On-demand
            </Tag>
          </div>
          <div className="row">
            <HTMLSelect
              value={allocMethod}
              onChange={(e) =>
                setAllocMethod(e.currentTarget.value as "hrp" | "erc" | "inverse_vol")
              }
              options={[
                { value: "hrp", label: "HRP" },
                { value: "erc", label: "Equal Risk (ERC)" },
                { value: "inverse_vol", label: "Inverse Vol" },
              ]}
              aria-label="Allocation method"
            />
            <Checkbox
              className="m-0"
              checked={allocUseRegime}
              onChange={(e) => setAllocUseRegime(e.currentTarget.checked)}
              label="Regime scaling"
            />
            <Button
              small
              icon="play"
              loading={allocate.isPending}
              disabled={strategyNames.length === 0}
              onClick={() =>
                allocate.mutate({
                  body: {
                    strategies: strategyNames,
                    method: allocMethod,
                    max_sleeve_weight: 0.6,
                    use_regime: allocUseRegime,
                    benchmark: "SPUS",
                  },
                })
              }
            >
              Optimize
            </Button>
          </div>
          {allocate.isError ? (
            <Callout intent="danger" compact>
              {detail(allocate.error)}
            </Callout>
          ) : null}
          {allocate.data ? (
            <div className="stack-xs">
              <div className="strip">
                <Figure label="Method" value={allocate.data.method.toUpperCase()} />
                <Figure label="Gross exposure" value={percent(allocate.data.gross_exposure, 1)} />
                <Figure label="Regime scale" value={allocate.data.regime_scale.toFixed(2)} />
              </div>
              <HTMLTable compact striped className="table-full num">
                <tbody>
                  {Object.entries(allocate.data.weights).map(([k, v]) => (
                    <tr key={k}>
                      <td>{k}</td>
                      <td className="right">{percent(v, 1)}</td>
                    </tr>
                  ))}
                </tbody>
              </HTMLTable>
            </div>
          ) : null}
        </section>

        <section className="panel stack-sm">
          <div className="panel-head">
            <h2 className="panel-title m-0">Model uncertainty evaluator</h2>
            <Tag minimal round>
              Disagreement / OOD
            </Tag>
          </div>
          <FormGroup
            label="Ensemble predictions (comma-separated)"
            labelFor="uncert-preds"
            className="m-0"
          >
            <InputGroup id="uncert-preds" value={predRaw} onValueChange={setPredRaw} />
          </FormGroup>
          <div>
            <Button
              small
              icon="play"
              loading={evalUncert.isPending}
              onClick={() => {
                const predictions = predRaw
                  .split(",")
                  .map((s) => Number(s.trim()))
                  .filter((n) => Number.isFinite(n));
                if (predictions.length === 0) return;
                evalUncert.mutate({
                  body: { predictions, scale: 0.02, max_uncertainty: 0.75 },
                });
              }}
            >
              Evaluate uncertainty
            </Button>
          </div>
          {evalUncert.data ? (
            <div className="m3-stat-grid">
              <Figure label="Ensemble mean" value={evalUncert.data.ensemble_mean.toFixed(4)} />
              <Figure label="Ensemble std" value={evalUncert.data.ensemble_std.toFixed(4)} />
              <Figure label="Disagreement" value={percent(evalUncert.data.disagreement_score, 0)} />
              <Figure
                label="Combined"
                value={percent(evalUncert.data.combined_uncertainty, 0)}
                tone={evalUncert.data.reliable ? "gain" : "loss"}
                note={evalUncert.data.reliable ? "reliable" : "unreliable"}
              />
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}
