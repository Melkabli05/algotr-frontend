import { Button, Callout, HTMLTable, Tab, Tabs, Tag } from "@blueprintjs/core";
import { useQueryClient } from "@tanstack/react-query";
import type { ColDef } from "ag-grid-community";
import { useMemo } from "react";
import { api } from "../api/client";
import { invalidateCompliance } from "../api/invalidation";
import { Th } from "../components/Explained";
import { Figure } from "../components/Figure";
import { Grid } from "../components/Grid";
import {
  AaoifiAndAuditPanel,
  MethodologyComparePanel,
  PortfolioImpactPanel,
} from "../components/intelligence/ShariahGovernancePanels";
import { Loadable } from "../components/Loadable";
import { PageHeader } from "../components/PageHeader";
import { SectionCard } from "../components/SectionCard";
import { StatusBadge } from "../components/StatusBadge";
import { download } from "../csv";
import { money, percent } from "../format";
import { usePref } from "../shell/prefs";
import { useSymbolDrawer } from "../shell/symbolDrawer";
import { useDark } from "../shell/theme";
import { breadcrumbsForPath } from "../shell/workspaces";
import { notifySuccess } from "../toaster";

interface Screened {
  symbol: string;
  held: boolean;
  allowed: boolean;
  status: string;
  authority: string;
  ratio: number | null;
}

const COLUMNS: ColDef<Screened>[] = [
  { field: "symbol", headerName: "Symbol", filter: true },
  {
    field: "held",
    headerName: "Scope",
    width: 115,
    cellRenderer: (p: { value?: boolean }) => (
      <Tag minimal round intent={p.value ? "primary" : "none"}>
        {p.value ? "Held" : "Universe"}
      </Tag>
    ),
    filter: true,
  },
  {
    field: "status",
    headerName: "Status",
    width: 145,
    filter: true,
    cellRenderer: (p: { data?: Screened }) =>
      p.data ? (
        <StatusBadge
          kind="shariah"
          value={p.data.allowed ? "compliant" : "non_compliant"}
          compact
        />
      ) : null,
  },
  { field: "authority", headerName: "Authority", flex: 2 },
  {
    field: "ratio",
    headerName: "Purification",
    valueFormatter: (p) => (p.value == null ? "—" : percent(p.value, 2)),
    cellClass: "num",
  },
];

export function Compliance() {
  const dark = useDark();
  const openSymbol = useSymbolDrawer();
  const client = useQueryClient();
  const holdings = api.useQuery("get", "/compliance/holdings");
  const universe = api.useQuery("get", "/compliance/universe", undefined, { staleTime: 300_000 });
  const ratios = api.useQuery("get", "/ledger/purification/ratios");
  const purification = api.useQuery("get", "/ledger/purification");
  const realized = api.useQuery("get", "/ledger/realized", {
    params: { query: { method: "fifo" } },
  });
  const rescan = api.useMutation("post", "/scanner/run", {
    onSuccess: () => {
      void invalidateCompliance(client);
      notifySuccess("Shariah re-screen started");
    },
  });
  const [onlyHeld, setOnlyHeld] = usePref("compliance-only-held", false);
  const [tab, setTab] = usePref<"screening" | "compare" | "purification">(
    "compliance-tab",
    "screening",
  );
  const rows = useMemo<Screened[]>(() => {
    const ratio = (symbol: string) => {
      const found = ratios.data?.[symbol];
      return found == null ? null : Number(found);
    };
    const held = (holdings.data ?? []).map((item) => ({
      symbol: item.symbol,
      held: true,
      allowed: item.screening.allowed,
      status: item.screening.allowed ? "Compliant" : "Non-compliant",
      authority: item.screening.reason,
      ratio: ratio(item.symbol),
    }));
    const known = new Set(held.map((item) => item.symbol));
    const listed = (universe.data ?? [])
      .filter((item) => !known.has(item.symbol))
      .map((item) => ({
        symbol: item.symbol,
        held: false,
        allowed: item.allowed,
        status: item.allowed ? "Compliant" : "Non-compliant",
        authority: item.reason,
        ratio: ratio(item.symbol),
      }));
    return [...held, ...listed];
  }, [holdings.data, universe.data, ratios.data]);
  const value = (holdings.data ?? []).reduce((sum, item) => sum + Math.abs(item.market_value), 0);
  const compliant = (holdings.data ?? [])
    .filter((item) => item.screening.allowed)
    .reduce((sum, item) => sum + Math.abs(item.market_value), 0);
  const nonCompliantHeld = (holdings.data ?? []).filter((item) => !item.screening.allowed).length;
  const month = new Date().toISOString().slice(0, 7);
  const washes = (realized.data?.rows ?? []).filter((row) => (row.disallowed ?? 0) > 0);
  const washesThisMonth = washes.filter((row) => row.closed.startsWith(month));
  const statement = purification.data;

  const overallShariahState = holdings.isError
    ? "uncertain"
    : nonCompliantHeld > 0
      ? "non_compliant"
      : "compliant";

  const screeningTab = (
    <div className="stack">
      <PortfolioImpactPanel />
      <SectionCard
        id="compliance-screening"
        title="Shariah screening"
        subtitle="Active holdings and screened universe eligibility."
        actions={
          <div className="inline-actions">
            <Button
              small
              className="m3-filter-chip"
              outlined={!onlyHeld}
              active={onlyHeld}
              icon={onlyHeld ? "tick" : undefined}
              onClick={() => setOnlyHeld(!onlyHeld)}
            >
              Holdings only
            </Button>
            <Button
              small
              icon="refresh"
              loading={rescan.isPending}
              onClick={() => rescan.mutate({})}
            >
              Re-screen all
            </Button>
          </div>
        }
      >
        <Loadable
          query={holdings}
          isEmpty={rows.filter((row) => !onlyHeld || row.held).length === 0}
          empty="No screened symbols"
          emptyIcon="shield"
        >
          <Grid
            rows={rows.filter((row) => !onlyHeld || row.held)}
            columns={COLUMNS}
            rowId={(row) => row.symbol}
            onRow={(row) => openSymbol(row.symbol)}
            height={420}
            empty="No lists"
            dark={dark}
            ariaLabel="Shariah screening table"
          />
        </Loadable>
      </SectionCard>
    </div>
  );

  const purificationTab = (
    <div className="stack">
      <div className="grid-2">
        <SectionCard
          id="compliance-purification"
          title={statement?.year ? `Purification, ${statement.year}` : "Purification"}
          badge={<StatusBadge kind="dataNature" value="historical" compact />}
          actions={
            <Button
              small
              icon="download"
              disabled={!statement}
              onClick={() =>
                statement &&
                download(`purification-${statement.year}.csv`, [
                  ...statement.dividends.map((row) => ({
                    source: "dividend",
                    symbol: row.symbol,
                    received: row.received,
                    ratio: row.ratio,
                    owed: row.owed,
                  })),
                  {
                    source: "interest received",
                    symbol: "",
                    received: statement.interest_received,
                    ratio: 1,
                    owed: statement.interest_received,
                  },
                ])
              }
            >
              Export CSV
            </Button>
          }
        >
          <Loadable
            query={purification}
            rows={4}
            isEmpty={!statement}
            empty="No purification statement available"
            emptyIcon="calculator"
          >
            <HTMLTable compact striped className="table-full">
              <thead>
                <tr>
                  <Th>Source</Th>
                  <Th>Received</Th>
                  <Th>Impure share</Th>
                  <Th>Owed</Th>
                </tr>
              </thead>
              <tbody className="num">
                {(statement?.dividends ?? []).map((row) => (
                  <tr key={row.symbol}>
                    <td>Dividends, {row.symbol}</td>
                    <td>{money(Number(row.received))}</td>
                    <td>
                      {row.ratio == null ? (
                        <StatusBadge kind="shariah" value="uncertain" label="No ratio" compact />
                      ) : (
                        percent(Number(row.ratio), 2)
                      )}
                    </td>
                    <td>{row.owed == null ? "—" : money(Number(row.owed))}</td>
                  </tr>
                ))}
                <tr>
                  <td>Interest received</td>
                  <td>{money(Number(statement?.interest_received ?? 0))}</td>
                  <td>100%</td>
                  <td>{money(Number(statement?.interest_received ?? 0))}</td>
                </tr>
                <tr>
                  <Th>Total</Th>
                  <td />
                  <td />
                  <th>{money(Number(statement?.owed ?? 0))}</th>
                </tr>
              </tbody>
            </HTMLTable>
            {Number(statement?.interest_paid ?? 0) > 0 ? (
              <Callout intent="warning" compact>
                {money(Number(statement?.interest_paid))} of interest was paid this year
              </Callout>
            ) : null}
          </Loadable>
        </SectionCard>
        <SectionCard
          id="compliance-wash-sales"
          title="Wash sales"
          badge={<StatusBadge kind="dataNature" value="historical" compact />}
          actions={
            <Button
              small
              icon="download"
              disabled={washes.length === 0}
              onClick={() =>
                download(
                  "wash-sales.csv",
                  washes.map((row) => ({
                    symbol: row.symbol,
                    sold: row.closed,
                    qty: row.qty,
                    loss: row.gain,
                    disallowed: row.disallowed,
                    reported: row.reported,
                  })),
                )
              }
            >
              Export CSV
            </Button>
          }
        >
          <Loadable
            query={realized}
            rows={3}
            isEmpty={washes.length === 0}
            empty="No wash sales"
            emptyIcon="endorsed"
          >
            <HTMLTable compact striped className="table-full">
              <thead>
                <tr>
                  <Th>Symbol</Th>
                  <Th>Sold</Th>
                  <Th>Loss</Th>
                  <Th>Disallowed</Th>
                  <Th>Reported</Th>
                </tr>
              </thead>
              <tbody className="num">
                {washes.map((row) => (
                  <tr key={`${row.order}-${row.lot}`}>
                    <td>{row.symbol}</td>
                    <td>{row.closed.slice(0, 10)}</td>
                    <td className="loss">{money(row.gain)}</td>
                    <td>{money(row.disallowed)}</td>
                    <td>{money(row.reported)}</td>
                  </tr>
                ))}
              </tbody>
            </HTMLTable>
          </Loadable>
          <p className="muted m-0">
            The disallowed loss is added to the basis of the shares bought back; their lots show it
            under Wash sale.
          </p>
        </SectionCard>
      </div>
      <AaoifiAndAuditPanel />
    </div>
  );

  return (
    <div className="stack">
      <PageHeader
        title="Compliance"
        glossaryKey="Compliance"
        subtitle="Bi-temporal Shariah screening, multi-standard methodology comparison, purification accounting, and wash-sale audit."
        breadcrumbs={breadcrumbsForPath("/compliance")}
        badges={
          <>
            <StatusBadge
              kind="shariah"
              value={overallShariahState}
              label={nonCompliantHeld > 0 ? `${nonCompliantHeld} non-compliant held` : undefined}
              compact
            />
            <Tag minimal round>
              AAOIFI Std 21
            </Tag>
          </>
        }
      />
      <section className="panel strip">
        <Figure lead label="Holdings compliant" value={value ? percent(compliant / value) : "—"} />
        <Figure label="Wash sales this month" value={washesThisMonth.length} />
        <Figure
          label={statement?.year ? `To purify, ${statement.year}` : "To purify"}
          value={money(statement ? Number(statement.owed) : null)}
        />
        <Figure
          label="Pattern day trading"
          value="Not applicable"
          note="FINRA retired the rule on 4 June 2026"
        />
      </section>
      <Tabs
        id="compliance-tabs"
        selectedTabId={tab}
        onChange={(next) => setTab(next as "screening" | "compare" | "purification")}
        renderActiveTabPanelOnly
      >
        <Tab id="screening" title="Screening & portfolio impact" panel={screeningTab} />
        <Tab id="compare" title="Methodology & verdicts" panel={<MethodologyComparePanel />} />
        <Tab id="purification" title="Purification & audit report" panel={purificationTab} />
      </Tabs>
    </div>
  );
}
