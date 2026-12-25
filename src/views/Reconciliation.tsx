import { Alert, Button, Callout, HTMLSelect } from "@blueprintjs/core";
import { useQueryClient } from "@tanstack/react-query";
import type { ColDef } from "ag-grid-community";
import { useMemo, useState } from "react";
import { api, detail } from "../api/client";
import { invalidateLedger } from "../api/invalidation";
import { useLedgerPositionsQuery } from "../api/queries";
import type { components } from "../api/schema";
import { Grid } from "../components/Grid";
import { Loadable } from "../components/Loadable";
import { PageHeader } from "../components/PageHeader";
import { SectionCard } from "../components/SectionCard";
import { StatusBadge } from "../components/StatusBadge";
import { money, percent, quantity, signedMoney, signedPercent, time } from "../format";
import { usePhone } from "../shell/mobile";
import { useSymbolDrawer } from "../shell/symbolDrawer";
import { useDark } from "../shell/theme";
import { breadcrumbsForPath } from "../shell/workspaces";
import { notifySuccess } from "../toaster";

type Compared = components["schemas"]["Compared"];
type LedgerHolding = components["schemas"]["app__features__ledger__schemas__Holding"];
type CostMethod = "fifo" | "average" | "specific";

const TRIGGER = {
  scheduled: "on the 10-minute schedule",
  fill: "after a fill",
  manual: "by hand",
} as const;

function comparisonBadge(state: Compared["state"]) {
  switch (state) {
    case "match":
      return <StatusBadge kind="connectivity" value="connected" label="In sync" compact />;
    case "pending":
      return <StatusBadge kind="risk" value="warn" label="Fee pending" compact />;
    case "cost":
      return <StatusBadge kind="risk" value="warn" label="Cost differs" compact />;
    case "quantity":
      return <StatusBadge kind="risk" value="critical" label="Qty differs" compact />;
    case "orphan":
      return <StatusBadge kind="risk" value="critical" label="Orphan (ledger)" compact />;
    case "zombie":
      return <StatusBadge kind="risk" value="critical" label="Zombie (Alpaca)" compact />;
  }
}

const LEDGER_POSITION_COLUMNS: ColDef<LedgerHolding>[] = [
  { field: "symbol", headerName: "Symbol", width: 105, filter: true },
  {
    field: "qty",
    headerName: "Qty",
    width: 95,
    type: "rightAligned",
    valueFormatter: (p) => quantity(p.value),
    cellClass: "num",
  },
  {
    field: "average_cost",
    headerName: "Avg cost",
    width: 110,
    type: "rightAligned",
    valueFormatter: (p) => money(p.value),
    cellClass: "num",
  },
  {
    field: "basis",
    headerName: "Cost basis",
    width: 120,
    type: "rightAligned",
    valueFormatter: (p) => money(p.value),
    cellClass: "num",
  },
  {
    field: "price",
    headerName: "Mark",
    width: 105,
    type: "rightAligned",
    valueFormatter: (p) => (p.value == null ? "—" : money(p.value)),
    cellClass: "num",
  },
  {
    field: "value",
    headerName: "Market value",
    width: 125,
    type: "rightAligned",
    valueFormatter: (p) => (p.value == null ? "—" : money(p.value)),
    cellClass: "num",
  },
  {
    field: "unrealized",
    headerName: "Unrealized",
    width: 120,
    type: "rightAligned",
    valueFormatter: (p) => (p.value == null ? "—" : signedMoney(p.value)),
    cellClass: (p) =>
      typeof p.value === "number" ? `num ${p.value >= 0 ? "gain" : "loss"}` : "num muted",
  },
  {
    field: "unrealized_pct",
    headerName: "Unrealized %",
    width: 115,
    type: "rightAligned",
    valueFormatter: (p) => (p.value == null ? "—" : signedPercent(p.value)),
    cellClass: (p) =>
      typeof p.value === "number" ? `num ${p.value >= 0 ? "gain" : "loss"}` : "num muted",
  },
  {
    field: "realized",
    headerName: "Realized",
    width: 115,
    type: "rightAligned",
    valueFormatter: (p) => signedMoney(p.value),
    cellClass: "num",
  },
  { field: "lots", headerName: "Lots", width: 80, type: "rightAligned", cellClass: "num" },
];

export function Reconciliation() {
  const dark = useDark();
  const phone = usePhone();
  const client = useQueryClient();
  const openSymbol = useSymbolDrawer();
  const [method, setMethod] = useState<CostMethod>("fifo");

  const found = api.useQuery("get", "/ledger/comparison", undefined, { refetchInterval: 30_000 });
  const ledgerPositions = useLedgerPositionsQuery(method);

  const sync = api.useMutation("post", "/ledger/sync", {
    onSuccess: () => {
      void invalidateLedger(client);
      notifySuccess("Ledger reconciled with Alpaca");
    },
  });
  const [pendingAdopt, setPendingAdopt] = useState<{
    symbol: string;
    ledger_qty: number;
    broker_qty: number;
  } | null>(null);
  const adopt = api.useMutation("post", "/ledger/adopt/{symbol}", {
    onSuccess: (_data, vars) => {
      void invalidateLedger(client);
      void notifySuccess(`Updated ${vars.params.path.symbol} to match Alpaca`);
      setPendingAdopt(null);
    },
  });
  const adoptingSymbol = adopt.isPending ? adopt.variables?.params.path.symbol : null;
  const data = found.data;
  const rows = [...(data?.rows ?? [])].sort(
    (a, b) =>
      Number(b.state !== "match") - Number(a.state !== "match") ||
      Math.abs(b.delta) - Math.abs(a.delta),
  );
  const broken = rows.filter((row) => ["quantity", "orphan", "zombie"].includes(row.state));
  const healing = rows.filter((row) => ["pending", "cost"].includes(row.state));
  const orphans = rows.filter((row) => row.state === "orphan");
  const zombies = rows.filter((row) => row.state === "zombie");
  const status = !data ? "none" : broken.length ? "danger" : healing.length ? "warning" : "success";
  const headline = !data
    ? found.isError
      ? "Could not compare with Alpaca"
      : "Comparing with Alpaca"
    : broken.length
      ? `Manual intervention required: ${broken.map((row) => row.symbol).join(", ")}`
      : healing.length
        ? `Drift detected, settling by itself: ${healing.map((row) => row.symbol).join(", ")}`
        : "In sync";
  const check = data?.reconciliation;

  const comparisonColumns = useMemo<ColDef<Compared>[]>(
    () => [
      { field: "symbol", headerName: "Symbol", width: 100, filter: true },
      {
        field: "state",
        headerName: "State",
        width: 155,
        filter: true,
        tooltipField: "note",
        cellRenderer: (p: { data?: Compared }) => (p.data ? comparisonBadge(p.data.state) : null),
      },
      {
        field: "ledger_qty",
        headerName: "Ledger qty",
        width: 110,
        type: "rightAligned",
        valueFormatter: (p) => quantity(p.value),
        cellClass: "num",
      },
      {
        field: "broker_qty",
        headerName: "Alpaca qty",
        width: 110,
        type: "rightAligned",
        valueFormatter: (p) => quantity(p.value),
        cellClass: "num",
      },
      {
        field: "delta",
        headerName: "Delta",
        width: 100,
        type: "rightAligned",
        valueFormatter: (p) => quantity(p.value),
        cellClass: (p) => (p.value ? "num loss" : "num muted"),
      },
      {
        field: "ledger_cost",
        headerName: "Ledger cost",
        width: 115,
        type: "rightAligned",
        valueFormatter: (p) => money(p.value),
        cellClass: "num",
      },
      {
        field: "broker_cost",
        headerName: "Alpaca cost",
        width: 115,
        type: "rightAligned",
        valueFormatter: (p) => money(p.value),
        cellClass: "num",
      },
      {
        field: "ledger_pnl",
        headerName: "Ledger P&L",
        width: 115,
        type: "rightAligned",
        valueFormatter: (p) => signedMoney(p.value),
        cellClass: "num",
      },
      {
        field: "broker_pnl",
        headerName: "Alpaca P&L",
        width: 115,
        type: "rightAligned",
        valueFormatter: (p) => signedMoney(p.value),
        cellClass: "num",
      },
      {
        headerName: "Action",
        width: 130,
        sortable: false,
        cellRenderer: (p: { data?: Compared }) => {
          const row = p.data;
          if (!row || !["quantity", "orphan", "zombie"].includes(row.state)) return null;
          if (phone) {
            return <span className="muted caption">Desktop required</span>;
          }
          return (
            <Button
              small
              intent="primary"
              loading={adoptingSymbol === row.symbol}
              onClick={(event) => {
                event.stopPropagation();
                setPendingAdopt({
                  symbol: row.symbol,
                  ledger_qty: row.ledger_qty,
                  broker_qty: row.broker_qty,
                });
              }}
            >
              Correct now
            </Button>
          );
        },
      },
    ],
    [adoptingSymbol, phone],
  );

  const badgeStatus = found.isError
    ? { kind: "connectivity" as const, value: "offline", label: "Offline" }
    : broken.length > 0
      ? { kind: "risk" as const, value: "critical", label: `${broken.length} mismatch` }
      : healing.length > 0
        ? { kind: "risk" as const, value: "warn", label: `${healing.length} settling` }
        : { kind: "connectivity" as const, value: "connected", label: "In sync" };

  return (
    <div className="stack">
      <PageHeader
        title="Reconciliation"
        glossaryKey="Reconciliation"
        subtitle="Broker vs internal lot ledger comparison and cost-basis holdings."
        breadcrumbs={breadcrumbsForPath("/reconciliation")}
        badges={
          <StatusBadge
            kind={badgeStatus.kind}
            value={badgeStatus.value}
            label={badgeStatus.label}
            compact
          />
        }
        actions={
          !phone ? (
            <Button small icon="refresh" loading={sync.isPending} onClick={() => sync.mutate({})}>
              Reconcile now
            </Button>
          ) : undefined
        }
      />
      {phone ? (
        <Callout intent="warning" compact icon="mobile-phone">
          Desktop required to trigger manual ledger reconciliation or position adoption.
        </Callout>
      ) : null}
      <Callout intent={status} title={headline}>
        {check ? (
          <span className="num">
            Last check {time(check.checked)}
            {check.trigger ? ` ${TRIGGER[check.trigger]}` : ""} · {check.activities} activities
          </span>
        ) : (
          "No check yet"
        )}
        {data?.cursor ? (
          <span className="num muted">
            {" "}
            · newest activity {data.cursor.id}
            {data.cursor.time ? ` at ${time(data.cursor.time)}` : ""}
            {check?.synced
              ? ` · ${Math.round((Date.now() - new Date(check.synced).getTime()) / 1000)}s since the last fetch`
              : ""}
          </span>
        ) : null}
        {data?.error ? <div>Last sync failed: {data.error}</div> : null}
      </Callout>
      <SectionCard
        id="reconciliation-comparison"
        title="Broker vs internal ledger comparison"
        subtitle="Select any row to inspect symbol details. Automatic checks run every 10 minutes and after each fill."
        badge={<StatusBadge kind="dataNature" value="historical" compact />}
      >
        <Loadable
          query={found}
          rows={5}
          isEmpty={rows.length === 0}
          empty="Nothing held in the ledger or at Alpaca"
          emptyIcon="comparison"
        >
          <Grid
            rows={rows}
            columns={comparisonColumns}
            rowId={(row) => row.symbol}
            onRow={(row) => openSymbol(row.symbol)}
            height="auto"
            dark={dark}
            ariaLabel="Broker vs internal ledger comparison"
          />
        </Loadable>
        <p className="muted m-0">
          Correct now aligns the ledger to Alpaca with an adjusting lot or write-off recorded in the
          audit log.
        </p>
      </SectionCard>

      <SectionCard
        id="ledger-positions"
        title="Internal ledger positions"
        subtitle="Lot-level open positions with cost basis, unrealized P&L, and realized P&L from GET /ledger/positions."
        badge={<StatusBadge kind="dataNature" value="historical" compact />}
        actions={
          <HTMLSelect
            value={method}
            onChange={(e) => setMethod(e.currentTarget.value as CostMethod)}
            options={[
              { value: "fifo", label: "FIFO" },
              { value: "average", label: "Average cost" },
              { value: "specific", label: "Specific ID" },
            ]}
            aria-label="Cost basis accounting method"
          />
        }
      >
        <Loadable
          query={ledgerPositions}
          rows={4}
          isEmpty={(ledgerPositions.data ?? []).length === 0}
          empty="No open positions recorded in the internal ledger."
          emptyIcon="th-list"
        >
          <Grid
            rows={ledgerPositions.data ?? []}
            columns={LEDGER_POSITION_COLUMNS}
            rowId={(row) => row.symbol}
            onRow={(row) => openSymbol(row.symbol)}
            height="auto"
            dark={dark}
            ariaLabel="Internal ledger positions"
          />
        </Loadable>
      </SectionCard>

      {orphans.length > 0 || zombies.length > 0 ? (
        <div className="settings-grid">
          {[
            { title: "Orphans: held by the ledger, not at Alpaca", items: orphans },
            { title: "Zombies: held at Alpaca, not in the ledger", items: zombies },
          ]
            .filter((group) => group.items.length > 0)
            .map((group) => (
              <section key={group.title} className="panel stack">
                <h2 className="panel-title">{group.title}</h2>
                {group.items.map((row) => (
                  <div key={row.symbol} className="row">
                    <span className="grow num">
                      <button
                        type="button"
                        className="desk-journal-symbol"
                        onClick={() => openSymbol(row.symbol)}
                      >
                        {row.symbol}
                      </button>{" "}
                      · ledger {quantity(row.ledger_qty)} · Alpaca {quantity(row.broker_qty)} ·{" "}
                      {percent(row.broker_qty ? row.delta / row.broker_qty : 0, 1)}
                    </span>
                    {!phone ? (
                      <Button
                        small
                        intent="primary"
                        loading={adoptingSymbol === row.symbol}
                        onClick={() =>
                          setPendingAdopt({
                            symbol: row.symbol,
                            ledger_qty: row.ledger_qty,
                            broker_qty: row.broker_qty,
                          })
                        }
                      >
                        Correct now
                      </Button>
                    ) : null}
                  </div>
                ))}
              </section>
            ))}
        </div>
      ) : null}
      <Alert
        isOpen={Boolean(pendingAdopt)}
        intent="warning"
        icon="comparison"
        confirmButtonText="Update ledger"
        cancelButtonText="Cancel"
        loading={adopt.isPending}
        onCancel={() => setPendingAdopt(null)}
        onConfirm={() => {
          if (pendingAdopt) {
            adopt.mutate({ params: { path: { symbol: pendingAdopt.symbol } } });
          }
        }}
      >
        <p>
          Update ledger quantity for <strong>{pendingAdopt?.symbol}</strong> from{" "}
          {quantity(pendingAdopt?.ledger_qty ?? 0)} to match Alpaca (
          {quantity(pendingAdopt?.broker_qty ?? 0)})? An adjusting lot or write-off will be recorded
          in the audit log.
        </p>
      </Alert>
      {sync.error || adopt.error ? (
        <Callout intent="danger">{detail(sync.error ?? adopt.error)}</Callout>
      ) : null}
    </div>
  );
}
