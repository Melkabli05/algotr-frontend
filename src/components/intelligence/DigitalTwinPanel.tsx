import {
  Button,
  Callout,
  FormGroup,
  HTMLTable,
  InputGroup,
  NumericInput,
  Tag,
} from "@blueprintjs/core";
import { useEffect, useState } from "react";
import { api, detail } from "../../api/client";
import { usePositionsQuery } from "../../api/queries";
import { money, percent, signedPercent } from "../../format";
import { normalizeSymbol } from "../../forms/validation";
import { themePalette } from "../../shell/palette";
import { useDark } from "../../shell/theme";
import { Chart } from "../Chart";
import { ChartCard } from "../ChartCard";
import { Th } from "../Explained";
import { Figure } from "../Figure";
import { SectionCard } from "../SectionCard";
import { StatusBadge } from "../StatusBadge";

function parseWeights(raw: string): Record<string, number> {
  const weights: Record<string, number> = {};
  for (const part of raw.split(",")) {
    const [symRaw, valRaw] = part.split(":");
    const sym = normalizeSymbol(symRaw ?? "");
    const val = Number(valRaw?.trim());
    if (sym && Number.isFinite(val) && val > 0) {
      weights[sym] = val;
    }
  }
  return weights;
}

/**
 * On-demand Portfolio Digital Twin, correlation-breakdown stress, EVT tail risk,
 * square-root execution cost, and monthly cash-flow projection.
 * None of these computations persist state.
 */
export function DigitalTwinPanel() {
  const dark = useDark();
  const colors = themePalette(dark);
  const positions = usePositionsQuery();

  const [weightsText, setWeightsText] = useState("SPUS:0.50, HLAL:0.30, UMMA:0.20");
  const [seededFromPositions, setSeededFromPositions] = useState(false);
  const [horizonDays, setHorizonDays] = useState(21);
  const [lossLimitPct, setLossLimitPct] = useState(10);
  const [corrShock, setCorrShock] = useState(0.9);

  const [tailSymbol, setTailSymbol] = useState("SPUS");
  const [tailBench, setTailBench] = useState("HLAL");

  const [costSymbol, setCostSymbol] = useState("SPUS");
  const [orderNotional, setOrderNotional] = useState(25_000);
  const [advNotional, setAdvNotional] = useState(10_000_000);

  const [cfCapital, setCfCapital] = useState(100_000);
  const [cfReturnPct, setCfReturnPct] = useState(7);
  const [cfVolPct, setCfVolPct] = useState(15);
  const [cfContrib, setCfContrib] = useState(1_000);
  const [cfWithdraw, setCfWithdraw] = useState(0);
  const [cfMonths, setCfMonths] = useState(36);

  useEffect(() => {
    if (seededFromPositions) return;
    const held = positions.data ?? [];
    const total = held.reduce((sum, p) => sum + Math.abs(p.market_value), 0);
    if (held.length > 0 && total > 0) {
      const text = held
        .slice(0, 8)
        .map((p) => `${p.symbol}:${(Math.abs(p.market_value) / total).toFixed(2)}`)
        .join(", ");
      setWeightsText(text);
      setSeededFromPositions(true);
    }
  }, [positions.data, seededFromPositions]);

  const twin = api.useMutation("post", "/intelligence/digital-twin");
  const stress = api.useMutation("post", "/intelligence/stress");
  const tail = api.useMutation("post", "/intelligence/tail-risk");
  const cost = api.useMutation("post", "/intelligence/execution-cost");
  const cashFlow = api.useMutation("post", "/intelligence/cash-flow");

  const handleRunTwin = () => {
    const weights = parseWeights(weightsText);
    if (Object.keys(weights).length === 0) return;
    twin.mutate({
      body: {
        weights,
        horizon_days: horizonDays,
        paths: 2000,
        loss_limit: Math.max(0.01, Math.min(1, lossLimitPct / 100)),
        max_single_name: 0.15,
        max_sector: 0.4,
        seed: 42,
      },
    });
    stress.mutate({
      body: {
        weights,
        correlation_shock: corrShock,
      },
    });
  };

  const twinData = twin.data;
  const stressData = stress.data;

  return (
    <div className="stack">
      <SectionCard
        id="digital-twin"
        title="Portfolio Digital Twin & stress"
        subtitle="Monte Carlo forward quantiles, PCA factor concentration, and correlation-breakdown shocks."
        badge={
          <div className="m3-badge-row">
            <StatusBadge kind="dataNature" value="simulated" compact />
            <Tag minimal round icon="info-sign">
              Computed on demand — not persisted
            </Tag>
          </div>
        }
      >
        <div className="settings-fields">
          <FormGroup
            label="Weights (SYMBOL:WEIGHT)"
            labelFor="twin-weights"
            className="m-0"
            helperText="Pre-filled from live holdings when available."
          >
            <InputGroup
              id="twin-weights"
              value={weightsText}
              onValueChange={setWeightsText}
              placeholder="SPUS:0.5, HLAL:0.3, UMMA:0.2"
            />
          </FormGroup>
          <FormGroup label="Horizon (days)" labelFor="twin-horizon" className="m-0">
            <NumericInput
              id="twin-horizon"
              fill
              min={1}
              max={252}
              value={horizonDays}
              onValueChange={(v) => Number.isFinite(v) && setHorizonDays(v)}
            />
          </FormGroup>
          <FormGroup label="Loss limit (%)" labelFor="twin-loss" className="m-0">
            <NumericInput
              id="twin-loss"
              fill
              min={1}
              max={100}
              value={lossLimitPct}
              onValueChange={(v) => Number.isFinite(v) && setLossLimitPct(v)}
            />
          </FormGroup>
          <FormGroup label="Correlation shock" labelFor="twin-corr" className="m-0">
            <NumericInput
              id="twin-corr"
              fill
              min={-1}
              max={1}
              stepSize={0.1}
              value={corrShock}
              onValueChange={(v) => Number.isFinite(v) && setCorrShock(v)}
            />
          </FormGroup>
        </div>
        <div className="inline-actions">
          <Button
            intent="primary"
            icon="play"
            loading={twin.isPending || stress.isPending}
            onClick={handleRunTwin}
          >
            Simulate Digital Twin
          </Button>
        </div>
        {twin.isError ? (
          <Callout intent="danger" compact>
            {detail(twin.error)}
          </Callout>
        ) : null}
        {stress.isError ? (
          <Callout intent="danger" compact>
            {detail(stress.error)}
          </Callout>
        ) : null}

        {twinData ? (
          <div className="stack-sm mt-2">
            <div className="strip">
              <Figure label="Gross exposure" value={percent(twinData.gross_exposure, 1)} />
              <Figure label="Annual vol" value={percent(twinData.base_annual_vol, 1)} />
              <Figure label="1d VaR 99%" value={percent(twinData.base_var_99_1d, 2)} />
              <Figure label="Effective factors" value={twinData.effective_num_factors.toFixed(2)} />
              <Figure
                label="P(return > 0)"
                value={percent(twinData.distribution.prob_positive, 0)}
              />
              {twinData.distribution.prob_breach_limit != null ? (
                <Figure
                  label={`P(breach ${lossLimitPct}%)`}
                  value={percent(twinData.distribution.prob_breach_limit, 1)}
                  tone={twinData.distribution.prob_breach_limit > 0.15 ? "loss" : "flat"}
                />
              ) : null}
            </div>

            <div className="grid-2">
              <ChartCard
                title="Digital Twin forward return quantiles"
                subtitle={`${horizonDays}-day horizon · 2,000 simulated paths`}
                dataNature="simulated"
              >
                <Chart
                  label="Digital Twin forward return quantiles"
                  height={220}
                  option={{
                    tooltip: { trigger: "axis" },
                    xAxis: {
                      type: "category",
                      data: ["p05", "p25", "Median", "p75", "p95"],
                    },
                    yAxis: {
                      type: "value",
                      axisLabel: { formatter: (v: number) => `${(v * 100).toFixed(1)}%` },
                    },
                    series: [
                      {
                        type: "bar",
                        data: [
                          {
                            value: twinData.distribution.p05,
                            itemStyle: { color: colors.loss },
                          },
                          {
                            value: twinData.distribution.p25,
                            itemStyle: { color: colors.warn },
                          },
                          {
                            value: twinData.distribution.median_return,
                            itemStyle: { color: colors.accent },
                          },
                          {
                            value: twinData.distribution.p75,
                            itemStyle: { color: colors.secondary },
                          },
                          {
                            value: twinData.distribution.p95,
                            itemStyle: { color: colors.gain },
                          },
                        ],
                      },
                    ],
                  }}
                />
              </ChartCard>
              <div className="stack-xs">
                <div className="panel-head">
                  <h3 className="panel-title m-0">What-if stress scenarios</h3>
                  <StatusBadge kind="dataNature" value="hypothetical" compact />
                </div>
                <HTMLTable compact striped className="table-full num">
                  <thead>
                    <tr>
                      <Th>Scenario</Th>
                      <Th className="right">Return</Th>
                      <Th className="right">Vol</Th>
                      <Th className="right">1d VaR 99%</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {twinData.what_ifs.map((w) => (
                      <tr key={w.name}>
                        <td title={w.description}>{w.name}</td>
                        <td className="right">
                          {w.portfolio_return == null ? "—" : signedPercent(w.portfolio_return, 2)}
                        </td>
                        <td className="right">
                          {w.annual_vol == null ? "—" : percent(w.annual_vol, 1)}
                        </td>
                        <td className="right">
                          {w.var_99_1d == null ? "—" : percent(w.var_99_1d, 2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </HTMLTable>
              </div>
            </div>

            {twinData.factor_variance_shares.length > 0 ? (
              <ChartCard
                title="PCA factor variance shares"
                subtitle="Principal-component variance decomposition"
                dataNature="simulated"
              >
                <Chart
                  label="PCA factor variance shares"
                  height={180}
                  option={{
                    tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
                    xAxis: {
                      type: "category",
                      data: twinData.factor_variance_shares.map((_, i) => `PC${i + 1}`),
                    },
                    yAxis: {
                      type: "value",
                      max: 1,
                      axisLabel: { formatter: (v: number) => `${(v * 100).toFixed(0)}%` },
                    },
                    series: [
                      {
                        type: "bar",
                        name: "Variance share",
                        data: twinData.factor_variance_shares,
                        color: colors.tertiary,
                      },
                    ],
                  }}
                />
              </ChartCard>
            ) : null}

            {stressData ? (
              <div className="m3-sub-card stack-xs">
                <div className="panel-head">
                  <h3 className="panel-title m-0">Correlation-breakdown stress</h3>
                  <StatusBadge kind="dataNature" value="simulated" compact />
                </div>
                <div className="strip">
                  <Figure label="Base vol" value={percent(stressData.base_annual_vol, 1)} />
                  <Figure
                    label={`Stressed vol (ρ=${stressData.correlation_shock.toFixed(2)})`}
                    value={percent(stressData.stressed_annual_vol, 1)}
                    tone="loss"
                  />
                  <Figure
                    label="Stressed 1d VaR 99%"
                    value={percent(stressData.stressed_var_99_1d, 2)}
                    tone="loss"
                  />
                </div>
                <HTMLTable compact className="table-full num">
                  <tbody>
                    {stressData.scenarios.map((s) => (
                      <tr key={s.name}>
                        <td>{s.name}</td>
                        <td className="right loss">{signedPercent(s.portfolio_return, 2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </HTMLTable>
              </div>
            ) : null}
          </div>
        ) : null}
      </SectionCard>

      <div className="grid-2">
        <SectionCard
          id="evt-tail-risk"
          title="EVT tail risk & copula"
          subtitle="Peaks-Over-Threshold Generalized Pareto & Student-t tail dependence."
          badge={
            <div className="m3-badge-row">
              <StatusBadge kind="dataNature" value="forecast" compact />
              <Tag minimal round icon="info-sign">
                Computed on demand — not persisted
              </Tag>
            </div>
          }
        >
          <div className="settings-fields">
            <FormGroup label="Symbol" labelFor="tail-sym" className="m-0">
              <InputGroup id="tail-sym" value={tailSymbol} onValueChange={setTailSymbol} />
            </FormGroup>
            <FormGroup label="Benchmark" labelFor="tail-bench" className="m-0">
              <InputGroup id="tail-bench" value={tailBench} onValueChange={setTailBench} />
            </FormGroup>
          </div>
          <div>
            <Button
              small
              icon="play"
              loading={tail.isPending}
              onClick={() =>
                tail.mutate({
                  body: {
                    symbol: normalizeSymbol(tailSymbol) || "SPUS",
                    benchmark: normalizeSymbol(tailBench) || "HLAL",
                    threshold_quantile: 0.9,
                    tail_quantile: 0.05,
                  },
                })
              }
            >
              Estimate tail risk
            </Button>
          </div>
          {tail.isError ? (
            <Callout intent="danger" compact>
              {detail(tail.error)}
            </Callout>
          ) : null}
          {tail.data ? (
            <div className="m3-stat-grid">
              <Figure label="GPD shape ξ" value={tail.data.evt.shape_xi.toFixed(3)} />
              <Figure
                label="VaR 99% / 99.5%"
                value={`${percent(tail.data.evt.var_99, 2)} / ${percent(tail.data.evt.var_995, 2)}`}
              />
              <Figure
                label="ES 99% / 99.5%"
                value={`${percent(tail.data.evt.expected_shortfall_99, 2)} / ${percent(tail.data.evt.expected_shortfall_995, 2)}`}
              />
              <Figure
                label="Lower-tail dep."
                value={tail.data.dependence.student_t_lower_tail.toFixed(3)}
              />
              <Figure label="Spearman ρ" value={tail.data.dependence.spearman_rho.toFixed(3)} />
              <Figure label="Student-t df" value={tail.data.dependence.student_t_df.toFixed(1)} />
            </div>
          ) : null}
        </SectionCard>

        <SectionCard
          id="execution-cost-model"
          title="Execution cost model"
          subtitle="Square-root market impact and half-spread slippage estimator."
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
            <FormGroup label="Symbol" labelFor="cost-sym" className="m-0">
              <InputGroup id="cost-sym" value={costSymbol} onValueChange={setCostSymbol} />
            </FormGroup>
            <FormGroup label="Order ($)" labelFor="cost-notional" className="m-0">
              <NumericInput
                id="cost-notional"
                fill
                min={0}
                value={orderNotional}
                onValueChange={(v) => Number.isFinite(v) && setOrderNotional(v)}
              />
            </FormGroup>
            <FormGroup label="ADV ($)" labelFor="cost-adv" className="m-0">
              <NumericInput
                id="cost-adv"
                fill
                min={1000}
                value={advNotional}
                onValueChange={(v) => Number.isFinite(v) && setAdvNotional(v)}
              />
            </FormGroup>
          </div>
          <div>
            <Button
              small
              icon="calculator"
              loading={cost.isPending}
              onClick={() =>
                cost.mutate({
                  body: {
                    symbol: normalizeSymbol(costSymbol) || "SPUS",
                    order_notional: orderNotional,
                    adv_notional: advNotional,
                    spread_bps: 5,
                    commission_bps: 0,
                    impact_coeff: 0.1,
                  },
                })
              }
            >
              Estimate cost
            </Button>
          </div>
          {cost.isError ? (
            <Callout intent="danger" compact>
              {detail(cost.error)}
            </Callout>
          ) : null}
          {cost.data ? (
            <div className="m3-stat-grid">
              <Figure
                label="Total cost"
                value={`${cost.data.total_cost_bps.toFixed(1)} bps`}
                note={money(cost.data.total_cost_usd)}
              />
              <Figure label="Half spread" value={`${cost.data.spread_bps.toFixed(1)} bps`} />
              <Figure
                label="Market impact"
                value={`${cost.data.market_impact_bps.toFixed(1)} bps`}
              />
              <Figure label="Participation" value={percent(cost.data.participation_rate, 3)} />
            </div>
          ) : null}
        </SectionCard>
      </div>

      <SectionCard
        id="cash-flow-projection"
        title="Cash-flow & reserve projection"
        subtitle="Monte Carlo terminal wealth & depletion simulation."
        badge={
          <div className="m3-badge-row">
            <StatusBadge kind="dataNature" value="forecast" compact />
            <StatusBadge kind="dataNature" value="simulated" compact />
            <Tag minimal round icon="info-sign">
              Computed on demand — not persisted
            </Tag>
          </div>
        }
      >
        <div className="settings-fields">
          <FormGroup label="Initial capital ($)" labelFor="cf-cap" className="m-0">
            <NumericInput
              id="cf-cap"
              fill
              min={0}
              value={cfCapital}
              onValueChange={(v) => Number.isFinite(v) && setCfCapital(v)}
            />
          </FormGroup>
          <FormGroup label="Annual return (%)" labelFor="cf-ret" className="m-0">
            <NumericInput
              id="cf-ret"
              fill
              value={cfReturnPct}
              onValueChange={(v) => Number.isFinite(v) && setCfReturnPct(v)}
            />
          </FormGroup>
          <FormGroup label="Annual vol (%)" labelFor="cf-vol" className="m-0">
            <NumericInput
              id="cf-vol"
              fill
              min={0}
              value={cfVolPct}
              onValueChange={(v) => Number.isFinite(v) && setCfVolPct(v)}
            />
          </FormGroup>
          <FormGroup label="Monthly add ($)" labelFor="cf-add" className="m-0">
            <NumericInput
              id="cf-add"
              fill
              min={0}
              value={cfContrib}
              onValueChange={(v) => Number.isFinite(v) && setCfContrib(v)}
            />
          </FormGroup>
          <FormGroup label="Monthly draw ($)" labelFor="cf-wd" className="m-0">
            <NumericInput
              id="cf-wd"
              fill
              min={0}
              value={cfWithdraw}
              onValueChange={(v) => Number.isFinite(v) && setCfWithdraw(v)}
            />
          </FormGroup>
          <FormGroup label="Months" labelFor="cf-months" className="m-0">
            <NumericInput
              id="cf-months"
              fill
              min={1}
              max={600}
              value={cfMonths}
              onValueChange={(v) => Number.isFinite(v) && setCfMonths(v)}
            />
          </FormGroup>
        </div>
        <div>
          <Button
            small
            icon="play"
            loading={cashFlow.isPending}
            onClick={() =>
              cashFlow.mutate({
                body: {
                  initial_capital: cfCapital,
                  annual_return: cfReturnPct / 100,
                  annual_vol: cfVolPct / 100,
                  monthly_contribution: cfContrib,
                  monthly_withdrawal: cfWithdraw,
                  reserve_ratio: 0.1,
                  months: cfMonths,
                  paths: 1000,
                  seed: 42,
                },
              })
            }
          >
            Project cash flows
          </Button>
        </div>
        {cashFlow.isError ? (
          <Callout intent="danger" compact>
            {detail(cashFlow.error)}
          </Callout>
        ) : null}
        {cashFlow.data ? (
          <div className="stack-sm">
            <div className="m3-stat-grid">
              <Figure label="Required reserve" value={money(cashFlow.data.required_reserve_usd)} />
              <Figure
                label="Investable capital"
                value={money(cashFlow.data.investable_capital_usd)}
              />
              <Figure label="p10 terminal" value={money(cashFlow.data.p10_terminal)} />
              <Figure label="Median terminal" value={money(cashFlow.data.median_terminal)} />
              <Figure label="p90 terminal" value={money(cashFlow.data.p90_terminal)} />
              <Figure
                label="Depletion prob."
                value={percent(cashFlow.data.prob_depletion, 1)}
                tone={cashFlow.data.prob_depletion > 0.05 ? "loss" : "gain"}
              />
            </div>
            <ChartCard
              title="Cash-flow terminal distribution"
              subtitle={`${cfMonths}-month horizon · 1,000 paths`}
              dataNature="forecast"
            >
              <Chart
                label="Cash-flow terminal distribution"
                height={190}
                option={{
                  tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
                  xAxis: {
                    type: "category",
                    data: ["Reserve", "p10", "Median", "p90"],
                  },
                  yAxis: {
                    type: "value",
                    axisLabel: { formatter: (v: number) => `$${(v / 1000).toFixed(0)}k` },
                  },
                  series: [
                    {
                      type: "bar",
                      data: [
                        {
                          value: cashFlow.data.required_reserve_usd,
                          itemStyle: { color: colors.warn },
                        },
                        { value: cashFlow.data.p10_terminal, itemStyle: { color: colors.loss } },
                        {
                          value: cashFlow.data.median_terminal,
                          itemStyle: { color: colors.accent },
                        },
                        { value: cashFlow.data.p90_terminal, itemStyle: { color: colors.gain } },
                      ],
                    },
                  ],
                }}
              />
            </ChartCard>
          </div>
        ) : null}
      </SectionCard>
    </div>
  );
}
