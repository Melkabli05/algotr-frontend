import { Button, Callout, Tab, Tabs } from "@blueprintjs/core";
import { useQueryClient } from "@tanstack/react-query";
import type { ColDef } from "ag-grid-community";
import { useMemo } from "react";
import { api, detail } from "../api/client";
import { invalidateScanner } from "../api/invalidation";
import { useScannerVetoesQuery, useSystematicAgentsQuery } from "../api/queries";
import type { components } from "../api/schema";
import { numClass, percentCell, signedPercentCell } from "../components/cells";
import { Figure } from "../components/Figure";
import { Grid } from "../components/Grid";
import {
  DnaCapacityPanel,
  GraveyardPanel,
  LaboratoryPanel,
  ReplayPanel,
  ResearchFactoryPanel,
  ResearchOverviewPanel,
  RoleAgentsPanel,
} from "../components/intelligence/ResearchIntelligencePanels";
import { Loadable } from "../components/Loadable";
import { PageHeader } from "../components/PageHeader";
import { SectionCard } from "../components/SectionCard";
import { StatusBadge } from "../components/StatusBadge";
import { day, percent, signedPercent, time } from "../format";
import { usePhone } from "../shell/mobile";
import { usePref } from "../shell/prefs";
import { useDark } from "../shell/theme";
import { breadcrumbsForPath } from "../shell/workspaces";
import { notifySuccess } from "../toaster";

type Judgement = components["schemas"]["Judgement"];
type Group = { name: string; verdict: Judgement; note?: string };
type RuleCandidate = components["schemas"]["FamilyResult"]["candidates"][number];
type AgentRow = components["schemas"]["AgentsStatus"]["agents"][number];
type ScannerVariant = components["schemas"]["Evaluation"]["variants"][number];
type ShadowRow = components["schemas"]["ShadowSummary"];
type SleeveCriterion = components["schemas"]["Sleeve"]["criteria"][number];
type VetoHorizon = components["schemas"]["Horizon"];
type VetoKind = components["schemas"]["Kind"];

const ratio = (value: number | null | undefined, digits = 2) =>
  value == null || !Number.isFinite(value) ? "—" : value.toFixed(digits);

function Passed({
  value,
  passLabel = "Pass",
  failLabel = "Fail",
}: {
  value: boolean;
  passLabel?: string;
  failLabel?: string;
}) {
  return (
    <StatusBadge
      kind="risk"
      value={value ? "normal" : "critical"}
      label={value ? passLabel : failLabel}
      compact
    />
  );
}

function Groups({
  groups,
  ariaLabel = "Judged candidate groups",
}: {
  groups: Group[];
  ariaLabel?: string;
}) {
  const dark = useDark();
  const cols = useMemo<ColDef<Group>[]>(
    () => [
      { field: "name", headerName: "Candidate", minWidth: 150 },
      {
        headerName: "Median Sharpe",
        valueGetter: (p) => ratio(p.data?.verdict.reliability.median),
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        headerName: "Seeds",
        valueGetter: (p) =>
          p.data
            ? `${ratio(p.data.verdict.reliability.minimum)} to ${ratio(p.data.verdict.reliability.maximum)}`
            : "—",
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        headerName: "Trend",
        valueGetter: (p) => ratio(p.data?.verdict.trend_sharpe),
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        headerName: "Hold",
        valueGetter: (p) => ratio(p.data?.verdict.hold_sharpe),
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        headerName: "Deflated",
        valueGetter: (p) => (p.data ? percent(p.data.verdict.deflated_sharpe, 0) : "—"),
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        headerName: "Overfit",
        valueGetter: (p) => (p.data ? percent(p.data.verdict.probability_of_overfitting, 0) : "—"),
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        headerName: "Reality p",
        valueGetter: (p) => ratio(p.data?.verdict.reality_check_p, 3),
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        headerName: "Gates",
        valueGetter: (p) =>
          p.data
            ? `${p.data.verdict.gates.filter((g) => g.passed).length}/${p.data.verdict.gates.length}`
            : "—",
        cellClass: numClass,
        type: "rightAligned",
        tooltipValueGetter: (p) =>
          p.data?.verdict.gates.map((g) => `${g.passed ? "PASS" : "FAIL"}: ${g.name}`).join("\n"),
      },
      {
        headerName: "Eligible",
        width: 110,
        valueGetter: (p) => (p.data?.verdict.eligible ? "Pass" : "Fail"),
        cellRenderer: (p: { data?: Group }) =>
          p.data ? <Passed value={p.data.verdict.eligible} /> : null,
      },
    ],
    [],
  );

  return (
    <Grid
      rows={groups}
      columns={cols}
      rowId={(row) => row.name}
      dark={dark}
      ariaLabel={ariaLabel}
    />
  );
}

function RuleLab() {
  const dark = useDark();
  const phone = usePhone();
  const client = useQueryClient();
  const lab = api.useQuery("get", "/systematic/lab");
  const run = api.useMutation("post", "/systematic/lab", {
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["get", "/systematic/lab"] });
      notifySuccess("Rule lab run completed");
    },
  });

  const candidateCols = useMemo<ColDef<RuleCandidate>[]>(
    () => [
      { field: "label", headerName: "Variant", minWidth: 140 },
      {
        field: "sharpe",
        headerName: "Sharpe",
        valueFormatter: (p) => ratio(p.value),
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "cagr",
        headerName: "CAGR",
        valueFormatter: signedPercentCell,
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "max_drawdown",
        headerName: "Max drawdown",
        valueFormatter: percentCell,
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "t_statistic",
        headerName: "t",
        valueFormatter: (p) => ratio(p.value),
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "deflated_sharpe",
        headerName: "Deflated",
        valueFormatter: (p) => percent(p.value, 0),
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "consistency",
        headerName: "Consistency",
        valueFormatter: (p) => percent(p.value, 0),
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "beats_cash",
        headerName: "Beats cash",
        width: 115,
        cellRenderer: (p: { value?: boolean }) => <Passed value={Boolean(p.value)} />,
      },
      {
        field: "survives",
        headerName: "Survives",
        width: 110,
        cellRenderer: (p: { value?: boolean }) => <Passed value={Boolean(p.value)} />,
      },
    ],
    [],
  );

  return (
    <div className="stack">
      <div className="row">
        <p className="muted grow m-0">
          Every variant of every rule family, judged on the same history. Each run adds its variants
          to the trial count the deflated Sharpe uses.
        </p>
        {!phone ? (
          <Button small icon="play" loading={run.isPending} onClick={() => run.mutate({})}>
            Run lab
          </Button>
        ) : null}
      </div>
      {run.isError ? <Callout intent="danger">{detail(run.error)}</Callout> : null}
      <Loadable
        query={lab}
        isEmpty={(lab.data?.families ?? []).length === 0}
        empty="No rule lab runs yet"
        emptyIcon="lab-test"
        emptyAction={
          !phone ? (
            <Button
              small
              intent="primary"
              icon="play"
              loading={run.isPending}
              onClick={() => run.mutate({})}
            >
              Run lab
            </Button>
          ) : undefined
        }
      >
        {(lab.data?.families ?? []).map((family) => (
          <SectionCard
            key={family.family}
            title={family.title}
            subtitle={`${day(family.start)} to ${day(family.end)} · ${family.trials} variants · ${family.cumulative_trials} tried in all · overfit ${percent(family.probability_of_overfitting, 0)} · reality p ${ratio(family.reality_check_p, 3)}`}
            badge={<StatusBadge kind="dataNature" value="historical" compact />}
          >
            <Grid
              rows={family.candidates}
              columns={candidateCols}
              rowId={(row) => row.label}
              dark={dark}
              ariaLabel={`${family.title} variants`}
            />
          </SectionCard>
        ))}
      </Loadable>
    </div>
  );
}

function Agents() {
  const dark = useDark();
  const agents = useSystematicAgentsQuery();
  const status = agents.data?.status;
  const evaluation = agents.data?.evaluation;

  const agentCols = useMemo<ColDef<AgentRow>[]>(
    () => [
      {
        field: "algorithm",
        headerName: "Agent",
        valueFormatter: (p) => String(p.value).toUpperCase(),
        width: 100,
      },
      { field: "days", headerName: "Days followed", cellClass: numClass, type: "rightAligned" },
      {
        field: "first",
        headerName: "Since",
        valueFormatter: (p) => (p.value ? day(String(p.value)) : "—"),
        cellClass: numClass,
      },
      {
        field: "sharpe",
        headerName: "Sharpe",
        valueFormatter: (p) => ratio(p.value),
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        headerName: "Ensemble weight",
        valueGetter: (p) => (p.data ? percent(status?.ensemble?.[p.data.algorithm], 0) : "—"),
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "unexplained",
        headerName: "Unexplained",
        cellClass: numClass,
        type: "rightAligned",
      },
    ],
    [status?.ensemble],
  );

  return (
    <div className="stack">
      <SectionCard
        title="Agents followed"
        badge={<StatusBadge kind="dataNature" value="historical" compact />}
      >
        <Loadable
          query={agents}
          isEmpty={(status?.agents ?? []).length === 0}
          empty="No agents followed yet"
        >
          <Grid
            rows={status?.agents ?? []}
            columns={agentCols}
            rowId={(row) => row.algorithm}
            dark={dark}
            ariaLabel="Tracked RL agents"
          />
        </Loadable>
        <p className="muted caption m-0">
          Ensemble Sharpe {ratio(status?.ensemble_sharpe)}. Agents place paper orders only once they
          pass every gate for ten days running.
        </p>
      </SectionCard>

      <SectionCard
        title="Judged by the gates"
        subtitle={
          evaluation
            ? `${time(evaluation.time)} · ${evaluation.retrains} retrains · ${evaluation.total_trials} trials`
            : undefined
        }
        badge={<StatusBadge kind="dataNature" value="historical" compact />}
      >
        <Loadable
          query={agents}
          isEmpty={!evaluation}
          empty="Not judged yet — evaluation runs once sufficient decision history is collected."
        >
          {evaluation ? (
            <Groups groups={evaluation.groups} ariaLabel="RL agent gate evaluation" />
          ) : null}
        </Loadable>
      </SectionCard>
    </div>
  );
}

function Finrl() {
  const phone = usePhone();
  const client = useQueryClient();
  const finrl = api.useQuery("get", "/systematic/lab/finrl");
  const run = api.useMutation("post", "/systematic/lab/finrl", {
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["get", "/systematic/lab/finrl"] });
      notifySuccess("FinRL evaluation completed");
    },
  });
  const result = finrl.data?.result;
  return (
    <div className="stack">
      <div className="row">
        <p className="muted grow m-0">
          FinRL's agents in their own environment, judged by the same gates. Takes about 15 minutes;
          nothing here changes what the autopilot trades.
        </p>
        {!phone ? (
          <Button
            small
            icon="play"
            disabled={!finrl.data?.available}
            loading={run.isPending}
            onClick={() => run.mutate({})}
          >
            Run FinRL
          </Button>
        ) : null}
      </div>
      {run.isError ? <Callout intent="danger">{detail(run.error)}</Callout> : null}
      <Loadable query={finrl} rows={4}>
        {finrl.data && !finrl.data.available ? (
          <Callout intent="warning">The FinRL environment is not installed on this server.</Callout>
        ) : null}
        {result ? (
          <>
            <section className="panel strip" aria-label="FinRL evaluation summary">
              <Figure label="Trials" value={result.total_trials} />
              <Figure
                label="Tuning, best validation Sharpe"
                value={ratio(Number(result.tuning?.best_validation_sharpe ?? Number.NaN))}
              />
              <Figure label="Run time" value={`${Math.round(result.seconds / 60)} min`} />
              <Figure
                label="Packages"
                value={Object.entries(result.packages)
                  .slice(0, 2)
                  .map(([name, version]) => `${name} ${version}`)
                  .join(", ")}
              />
            </section>
            <SectionCard
              title="Judged by the gates"
              badge={<StatusBadge kind="dataNature" value="simulated" compact />}
            >
              <Groups groups={result.groups} ariaLabel="FinRL gate evaluation" />
            </SectionCard>
          </>
        ) : null}
      </Loadable>
    </div>
  );
}

interface ScannerDisplayRow {
  id: string;
  label: string;
  sharpe: number | null;
  oosSharpe: number | null;
  cagr: number | null;
  maxDrawdown: number | null;
  turnover: number | null;
  deflated: number | null;
  checks: string;
  checksTitle?: string;
}

function Scanner() {
  const dark = useDark();
  const phone = usePhone();
  const client = useQueryClient();
  const evaluation = api.useQuery("get", "/scanner/evaluation");
  const shadow = api.useQuery("get", "/scanner/shadow");
  const sleeve = api.useQuery("get", "/scanner/sleeve");
  const run = api.useMutation("post", "/scanner/evaluate", {
    onSuccess: () => {
      void invalidateScanner(client);
      notifySuccess("Scanner evaluation completed");
    },
  });
  const found = evaluation.data;
  const horizons = shadow.data?.horizons ?? [];

  const variantRows = useMemo<ScannerDisplayRow[]>(() => {
    if (!found) return [];
    const rows: ScannerDisplayRow[] = [
      {
        id: "benchmark",
        label: "Benchmark, every listed name",
        sharpe: found.benchmark.sharpe,
        oosSharpe: null,
        cagr: found.benchmark.cagr,
        maxDrawdown: found.benchmark.max_drawdown,
        turnover: found.benchmark.turnover,
        deflated: null,
        checks: "",
      },
      ...(found.variants as ScannerVariant[]).map((row) => ({
        id: row.label,
        label: row.label,
        sharpe: row.metrics.sharpe,
        oosSharpe: row.out_of_sample?.sharpe ?? null,
        cagr: row.metrics.cagr,
        maxDrawdown: row.metrics.max_drawdown,
        turnover: row.metrics.turnover,
        deflated: row.deflated_sharpe,
        checks: `${row.checks.filter((c) => c.passed).length}/${row.checks.length}`,
        checksTitle: row.checks
          .map((check) => `${check.passed ? "PASS" : "FAIL"}: ${check.name}`)
          .join("\n"),
      })),
    ];
    return rows;
  }, [found]);

  const variantCols = useMemo<ColDef<ScannerDisplayRow>[]>(
    () => [
      { field: "label", headerName: "Variant", minWidth: 190 },
      {
        field: "sharpe",
        headerName: "Sharpe",
        valueFormatter: (p) => ratio(p.value),
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "oosSharpe",
        headerName: "Out of sample",
        valueFormatter: (p) => (p.value == null ? "" : ratio(p.value)),
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "cagr",
        headerName: "CAGR",
        valueFormatter: signedPercentCell,
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "maxDrawdown",
        headerName: "Max drawdown",
        valueFormatter: percentCell,
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "turnover",
        headerName: "Turnover",
        valueFormatter: (p) => ratio(p.value),
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "deflated",
        headerName: "Deflated",
        valueFormatter: (p) => (p.value == null ? "" : percent(p.value, 0)),
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "checks",
        headerName: "Checks",
        cellClass: numClass,
        tooltipField: "checksTitle",
      },
    ],
    [],
  );

  const shadowCols = useMemo<ColDef<ShadowRow>[]>(
    () => [
      { field: "variant", headerName: "Variant", minWidth: 130 },
      { field: "scans", headerName: "Scans", cellClass: numClass, type: "rightAligned" },
      ...horizons.map(
        (days): ColDef<ShadowRow> => ({
          headerName: `${days} day`,
          cellClass: numClass,
          type: "rightAligned",
          valueGetter: (p) =>
            p.data
              ? `${signedPercent(p.data.mean_excess_spus[String(days)] ?? null)} (${p.data.completed[String(days)] ?? 0})`
              : "—",
        }),
      ),
    ],
    [horizons],
  );

  const sleeveCols = useMemo<ColDef<SleeveCriterion>[]>(
    () => [
      { field: "name", headerName: "Criterion", minWidth: 150 },
      {
        field: "passed",
        headerName: "Status",
        width: 110,
        cellRenderer: (p: { value?: boolean }) => <Passed value={Boolean(p.value)} />,
      },
      { field: "detail", headerName: "Detail", flex: 2, cellClass: "muted" },
    ],
    [],
  );

  return (
    <div className="stack">
      <SectionCard
        title="Variants on history"
        subtitle={
          found
            ? `${day(found.start)} to ${day(found.end)} · ${found.symbols} symbols · overfit ${percent(found.probability_of_overfitting, 0)}`
            : undefined
        }
        badge={<StatusBadge kind="dataNature" value="historical" compact />}
        actions={
          !phone ? (
            <Button small icon="play" loading={run.isPending} onClick={() => run.mutate({})}>
              Evaluate
            </Button>
          ) : null
        }
      >
        {run.isError ? <Callout intent="danger">{detail(run.error)}</Callout> : null}
        <Loadable
          query={evaluation}
          isEmpty={!found || found.variants.length === 0}
          empty="No scanner evaluations yet"
          emptyIcon="lab-test"
          emptyAction={
            !phone ? (
              <Button
                small
                intent="primary"
                icon="play"
                loading={run.isPending}
                onClick={() => run.mutate({})}
              >
                Evaluate
              </Button>
            ) : undefined
          }
        >
          <Grid
            rows={variantRows}
            columns={variantCols}
            rowId={(row) => row.id}
            dark={dark}
            ariaLabel="Scanner historical variants"
          />
        </Loadable>
        {(found?.notes ?? []).map((note) => (
          <p key={note} className="muted caption m-0">
            {note}
          </p>
        ))}
      </SectionCard>

      <div className="settings-grid">
        <SectionCard
          title="Shadow picks, mean excess over SPUS"
          badge={<StatusBadge kind="dataNature" value="historical" compact />}
        >
          <Loadable
            query={shadow}
            isEmpty={(shadow.data?.summary ?? []).length === 0}
            empty="No shadow picks yet"
          >
            <Grid
              rows={shadow.data?.summary ?? []}
              columns={shadowCols}
              rowId={(row) => row.variant}
              dark={dark}
              ariaLabel="Shadow picks excess return"
            />
          </Loadable>
        </SectionCard>

        <SectionCard
          title={sleeve.data?.variant ? `Sleeve, ${sleeve.data.variant}` : "Sleeve"}
          badge={sleeve.data ? <Passed value={sleeve.data.passed} /> : null}
        >
          <Loadable
            query={sleeve}
            isEmpty={(sleeve.data?.criteria ?? []).length === 0}
            empty="No sleeve criteria reported"
          >
            <Grid
              rows={sleeve.data?.criteria ?? []}
              columns={sleeveCols}
              rowId={(row) => row.name}
              dark={dark}
              ariaLabel="Sleeve promotion criteria"
            />
          </Loadable>
          <p className="muted num caption m-0">
            {(sleeve.data?.holdings ?? [])
              .map((item) => `${item.symbol} ${percent(item.weight, 0)}`)
              .join(", ")}
          </p>
          <p className="muted caption m-0">Mode and share are set in Settings.</p>
        </SectionCard>
      </div>
    </div>
  );
}

function NewsVetoStudyPanel() {
  const dark = useDark();
  const phone = usePhone();
  const client = useQueryClient();
  const vetoes = useScannerVetoesQuery();
  const run = api.useMutation("post", "/scanner/vetoes", {
    onSuccess: () => {
      void invalidateScanner(client);
      notifySuccess("News veto efficacy study completed");
    },
  });

  const study = run.data ?? vetoes.data;
  const horizonDays = useMemo(() => (study ? study.horizons.map((h) => h.days) : []), [study]);

  const horizonCols = useMemo<ColDef<VetoHorizon>[]>(
    () => [
      {
        field: "days",
        headerName: "Horizon",
        valueFormatter: (p) => `${p.value}d`,
        cellClass: numClass,
        width: 95,
      },
      { field: "sessions", headerName: "Sessions", cellClass: numClass, type: "rightAligned" },
      { field: "events", headerName: "Events", cellClass: numClass, type: "rightAligned" },
      {
        field: "vetoed_return",
        headerName: "Vetoed return",
        valueFormatter: signedPercentCell,
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "others_return",
        headerName: "Others return",
        valueFormatter: signedPercentCell,
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "mean_excess",
        headerName: "Mean excess",
        valueFormatter: signedPercentCell,
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "t_statistic",
        headerName: "t-stat",
        valueFormatter: (p) => ratio(p.value),
        cellClass: numClass,
        type: "rightAligned",
      },
      {
        field: "share_below",
        headerName: "Share worse",
        valueFormatter: (p) => percent(p.value, 0),
        cellClass: numClass,
        type: "rightAligned",
      },
    ],
    [],
  );

  const kindCols = useMemo<ColDef<VetoKind>[]>(
    () => [
      { field: "kind", headerName: "Veto reason", minWidth: 150 },
      {
        field: "events",
        headerName: "Events",
        cellClass: numClass,
        type: "rightAligned",
        width: 100,
      },
      ...horizonDays.map(
        (d): ColDef<VetoKind> => ({
          headerName: `${d}d excess`,
          cellClass: numClass,
          type: "rightAligned",
          valueGetter: (p) => {
            const val = p.data?.excess[String(d)];
            return val == null ? "—" : signedPercent(val, 2);
          },
        }),
      ),
    ],
    [horizonDays],
  );

  return (
    <SectionCard
      title="News veto efficacy study"
      subtitle={
        study
          ? `${day(study.start)} to ${day(study.end)} · ${study.events} veto events across ${study.names} names (persisted study)`
          : "Tests whether names blocked by the news veto underperformed names it let through"
      }
      badge={<StatusBadge kind="dataNature" value="historical" compact />}
      actions={
        !phone ? (
          <Button small icon="play" loading={run.isPending} onClick={() => run.mutate({})}>
            Run veto study
          </Button>
        ) : null
      }
    >
      {run.isError ? (
        <Callout intent="danger" compact>
          {detail(run.error)}
        </Callout>
      ) : null}
      <Loadable
        query={vetoes}
        rows={3}
        isEmpty={!study}
        empty="No veto efficacy study has been run yet."
        emptyIcon="shield"
        emptyAction={
          !phone ? (
            <Button
              small
              intent="primary"
              icon="play"
              loading={run.isPending}
              onClick={() => run.mutate({})}
            >
              Run veto study
            </Button>
          ) : undefined
        }
      >
        {study ? (
          <div className="stack-sm">
            <Grid
              rows={study.horizons}
              columns={horizonCols}
              rowId={(row) => String(row.days)}
              dark={dark}
              ariaLabel="News veto efficacy by horizon"
            />
            {study.kinds.length > 0 ? (
              <Grid
                rows={study.kinds}
                columns={kindCols}
                rowId={(row) => row.kind}
                dark={dark}
                ariaLabel="News veto efficacy by veto reason"
              />
            ) : null}
            {study.notes.map((note) => (
              <p key={note} className="muted caption m-0">
                {note}
              </p>
            ))}
          </div>
        ) : null}
      </Loadable>
    </SectionCard>
  );
}

const TABS = [
  "overview",
  "experiments",
  "strategy-lab",
  "dna",
  "agents",
  "graveyard",
  "replay",
] as const;

export type ResearchTab = (typeof TABS)[number];

export function normalizeResearchTab(raw: string | undefined): ResearchTab {
  return TABS.includes(raw as ResearchTab) ? (raw as ResearchTab) : "overview";
}

export function Research() {
  const phone = usePhone();
  const [storedTab, setTab] = usePref<string>("research-tab", "overview");
  const tab = normalizeResearchTab(storedTab);
  return (
    <div className="stack">
      <PageHeader
        title="Research"
        glossaryKey="Research"
        subtitle="Research Factory OOS validation, Digital Market Laboratory, Strategy DNA, capacity envelopes, Graveyard, deterministic replay, role agents, and news veto efficacy."
        breadcrumbs={breadcrumbsForPath("/research")}
        badges={
          <>
            <StatusBadge kind="dataNature" value="historical" label="OOS & vetoes" compact />
            <StatusBadge kind="dataNature" value="simulated" label="Lab & replay" compact />
          </>
        }
      />
      {phone ? (
        <Callout intent="primary" icon="mobile-phone" compact>
          Mobile view is monitoring-first. Heavy lab evaluations, graveyard archiving, and veto
          study recomputation require a desktop viewport.
        </Callout>
      ) : null}
      <Tabs
        id="research"
        selectedTabId={tab}
        onChange={(next) => setTab(next as ResearchTab)}
        renderActiveTabPanelOnly
      >
        <Tab
          id="overview"
          title="Overview"
          panel={<ResearchOverviewPanel onSelectTab={(next) => setTab(next)} />}
        />
        <Tab
          id="experiments"
          title="Experiments"
          panel={
            <div className="stack">
              <ResearchFactoryPanel />
              <RuleLab />
            </div>
          }
        />
        <Tab
          id="strategy-lab"
          title="Strategy Lab"
          panel={
            <div className="stack">
              <LaboratoryPanel />
              <Finrl />
            </div>
          }
        />
        <Tab id="dna" title="Strategy DNA" panel={<DnaCapacityPanel />} />
        <Tab
          id="agents"
          title="Agents"
          panel={
            <div className="stack">
              <RoleAgentsPanel />
              <Agents />
            </div>
          }
        />
        <Tab id="graveyard" title="Graveyard" panel={<GraveyardPanel />} />
        <Tab
          id="replay"
          title="Replay & Vetoes"
          panel={
            <div className="stack">
              <ReplayPanel />
              <NewsVetoStudyPanel />
              <Scanner />
            </div>
          }
        />
      </Tabs>
    </div>
  );
}
