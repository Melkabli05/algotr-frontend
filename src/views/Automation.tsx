import {
  Button,
  Callout,
  Dialog,
  DialogBody,
  DialogFooter,
  FormGroup,
  HTMLSelect,
  InputGroup,
  Switch,
} from "@blueprintjs/core";
import { useQueryClient } from "@tanstack/react-query";
import type { ColDef } from "ag-grid-community";
import { useCallback, useMemo, useState } from "react";
import { api, detail } from "../api/client";
import { invalidateAutomation, invalidateTrading } from "../api/invalidation";
import { useAutomationQuery, useBreakersQuery, useModelsHealthQuery } from "../api/queries";
import type { components } from "../api/schema";
import { AutopilotStrip } from "../components/AutopilotStrip";
import { numClass, percentCell, timeCell } from "../components/cells";
import { Explained } from "../components/Explained";
import { Grid } from "../components/Grid";
import { Loadable } from "../components/Loadable";
import { PageHeader } from "../components/PageHeader";
import { SectionCard } from "../components/SectionCard";
import { StatusBadge } from "../components/StatusBadge";
import { validateReason } from "../forms/validation";
import { explain } from "../glossary";
import { usePhone } from "../shell/mobile";
import { useDark } from "../shell/theme";
import { notifySuccess } from "../toaster";

type StrategyState = components["schemas"]["StrategyState"];
type LifecycleEvent = components["schemas"]["app__features__lifecycle__service__Event"];
type Stage = components["schemas"]["StageChange"]["stage"];
type BreakersOverview = components["schemas"]["app__features__breakers__router__Overview"];
type SwitchState = BreakersOverview["switches"][number];
type Breaker = BreakersOverview["breakers"][number];
type BreakerEvent = BreakersOverview["events"][number];
type RegisteredModel = components["schemas"]["RegisteredModel"];
type StrategyHealth = components["schemas"]["StrategyHealth"];
type DataQualityFinding =
  components["schemas"]["app__features__data_quality__router__Report"]["findings"][number];

const STAGES: { value: Stage; label: string }[] = [
  { value: "research", label: "Research" },
  { value: "validated", label: "Validated" },
  { value: "shadow", label: "Shadow" },
  { value: "canary", label: "Canary" },
  { value: "live", label: "Live" },
  { value: "retired", label: "Retired" },
];

export function allowedManualStages(current: Stage): Stage[] {
  if (current === "retired") return [];
  return STAGES.filter(
    (option, index) =>
      option.value === "retired" || index < STAGES.findIndex((item) => item.value === current),
  ).map((option) => option.value);
}

function modelTypeLabel(value: string): string {
  if (value === "rl_agent") return "RL agent";
  if (value === "classifier") return "Text classifier";
  return value.replace(/_/g, " ");
}

function days(since: string): number {
  return Math.max(0, Math.floor((Date.now() - new Date(since).getTime()) / 86_400_000));
}

function stageBadgeProps(stage: string): { kind: "mode" | "risk"; value: string } {
  if (stage === "live") return { kind: "mode", value: "live" };
  if (stage === "canary") return { kind: "mode", value: "paper" };
  if (stage === "shadow" || stage === "validated") return { kind: "mode", value: "dry_run" };
  if (stage === "retired") return { kind: "risk", value: "elevated" };
  return { kind: "mode", value: "manual" };
}

interface Ask {
  title: string;
  action: string;
  intent: "primary" | "warning" | "danger" | "success";
  note: string;
  run: (reason: string) => Promise<unknown>;
}

function ReasonDialog({ ask, onClose }: { ask: Ask | null; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const reasonError = validateReason(reason, 3);
  const showError = touched && Boolean(reasonError);
  const close = () => {
    setReason("");
    setTouched(false);
    setError(null);
    onClose();
  };
  return (
    <Dialog isOpen={ask != null} onClose={close} title={ask?.title}>
      <DialogBody>
        <p>{ask?.note}</p>
        <FormGroup
          label="Reason"
          labelFor="automation-reason"
          helperText={
            showError ? reasonError : "Recorded in the audit log (at least 3 characters)."
          }
          intent={showError ? "danger" : "none"}
        >
          <InputGroup
            id="automation-reason"
            placeholder="Why this change is made"
            value={reason}
            intent={showError ? "danger" : "none"}
            aria-invalid={showError}
            onValueChange={(next) => {
              setReason(next);
              if (!touched && next.trim().length > 0) setTouched(true);
            }}
            onBlur={() => setTouched(true)}
            autoFocus
          />
        </FormGroup>
        {error ? <Callout intent="danger">{detail(error)}</Callout> : null}
      </DialogBody>
      <DialogFooter
        actions={
          <>
            <Button onClick={close}>Cancel</Button>
            <Button
              intent={ask?.intent}
              disabled={Boolean(reasonError)}
              loading={busy}
              onClick={async () => {
                if (!ask) return;
                setBusy(true);
                try {
                  await ask.run(reason.trim());
                  notifySuccess(`${ask.title} completed`);
                  close();
                } catch (found) {
                  setError(found);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {ask?.action}
            </Button>
          </>
        }
      />
    </Dialog>
  );
}

function StageTransitionDialog({
  target,
  onClose,
}: {
  target: StrategyState | null;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const [stage, setStage] = useState<Stage>("research");
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);

  const change = api.useMutation("put", "/lifecycle/{name}", {
    onSuccess: (updated) => {
      void invalidateAutomation(client);
      notifySuccess(`Moved ${updated.title} to ${updated.stage}`);
      close();
    },
  });

  const close = () => {
    setReason("");
    setTouched(false);
    change.reset();
    onClose();
  };

  const reasonError = validateReason(reason, 3);
  const showError = touched && Boolean(reasonError);
  const allowed = target ? allowedManualStages(target.stage) : [];
  const selected = allowed.includes(stage) ? stage : allowed[0];

  return (
    <Dialog
      isOpen={target != null}
      onClose={close}
      title={target ? `Change stage · ${target.title}` : "Change stage"}
      icon="exchange"
    >
      <DialogBody>
        {target ? (
          <div className="stack-sm">
            <Callout intent="warning" compact>
              Manual changes only demote or retire strategies. Promotions require backend gates and
              explicit approval. Changes are recorded in the lifecycle audit log. Current stage:{" "}
              <strong>{target.stage}</strong>.
            </Callout>
            <FormGroup label="Target stage" labelFor="lifecycle-target-stage" className="m-0">
              <HTMLSelect
                id="lifecycle-target-stage"
                fill
                value={selected ?? ""}
                onChange={(e) => setStage(e.currentTarget.value as Stage)}
                options={STAGES.filter((opt) => allowed.includes(opt.value)).map((opt) => ({
                  value: opt.value,
                  label: opt.value === target.stage ? `${opt.label} (current)` : opt.label,
                }))}
              />
            </FormGroup>
            <FormGroup
              label="Audit reason"
              labelFor="lifecycle-stage-reason"
              helperText={
                showError ? reasonError : "Recorded in the audit log (at least 3 characters)."
              }
              intent={showError ? "danger" : "none"}
              className="m-0"
            >
              <InputGroup
                id="lifecycle-stage-reason"
                placeholder="Reason for demotion or retirement"
                value={reason}
                intent={showError ? "danger" : "none"}
                aria-invalid={showError}
                onValueChange={(next) => {
                  setReason(next);
                  if (!touched && next.trim().length > 0) setTouched(true);
                }}
                onBlur={() => setTouched(true)}
              />
            </FormGroup>
            {change.isError ? <Callout intent="danger">{detail(change.error)}</Callout> : null}
          </div>
        ) : null}
      </DialogBody>
      <DialogFooter
        actions={
          <>
            <Button onClick={close}>Cancel</Button>
            <Button
              intent="warning"
              disabled={!target || !selected || Boolean(reasonError) || change.isPending}
              loading={change.isPending}
              onClick={() =>
                target &&
                selected &&
                change.mutate({
                  params: { path: { name: target.name } },
                  body: { stage: selected, reason: reason.trim() },
                })
              }
            >
              Confirm stage change
            </Button>
          </>
        }
      />
    </Dialog>
  );
}

function Lifecycle({ setAsk }: { setAsk: (ask: Ask) => void }) {
  const dark = useDark();
  const phone = usePhone();
  const client = useQueryClient();
  const strategies = api.useQuery("get", "/lifecycle", undefined, { refetchInterval: 60_000 });
  const events = api.useQuery("get", "/lifecycle/events", { params: { query: { limit: 30 } } });
  const approve = api.useMutation("post", "/lifecycle/{name}/approve");
  const evaluate = api.useMutation("post", "/lifecycle/evaluate", {
    onSuccess: (moved) => {
      void invalidateAutomation(client);
      notifySuccess(
        moved.length > 0
          ? `Gate evaluation complete: ${moved.length} stage transition${moved.length === 1 ? "" : "s"}`
          : "Gate evaluation complete: all stages unchanged",
      );
    },
  });
  const [transitionTarget, setTransitionTarget] = useState<StrategyState | null>(null);

  const strategyCols = useMemo<ColDef<StrategyState>[]>(
    () => [
      { field: "title", headerName: "Strategy", minWidth: 180 },
      {
        field: "stage",
        headerName: "Stage",
        minWidth: 120,
        cellRenderer: (p: { value?: string }) => {
          const val = String(p.value ?? "research");
          const props = stageBadgeProps(val);
          return <StatusBadge kind={props.kind} value={props.value} label={val} compact />;
        },
      },
      {
        field: "capital",
        headerName: "Capital",
        valueFormatter: percentCell,
        cellClass: numClass,
        type: "rightAligned",
        width: 100,
      },
      {
        headerName: "Days in stage",
        valueGetter: (p) => (p.data ? days(p.data.stage_since) : 0),
        cellClass: numClass,
        type: "rightAligned",
        width: 120,
      },
      {
        headerName: "Version",
        cellClass: numClass,
        width: 120,
        cellRenderer: (p: { data?: StrategyState }) => {
          const v = p.data?.version;
          if (!v) return "—";
          return (
            <Explained
              text={`Code ${v.code_hash.slice(0, 12)}, git ${v.git_sha?.slice(0, 7) ?? "unknown"}, ${v.engine}`}
            >
              {v.code_hash.slice(0, 8)}
            </Explained>
          );
        },
      },
      {
        headerName: "Gates",
        minWidth: 180,
        flex: 1,
        valueGetter: (p) =>
          p.data?.gates.length
            ? p.data.gates.map((g) => `${g.passed ? "pass" : "fail"} · ${g.name}`).join(", ")
            : p.data?.stage === "live"
              ? "monitored"
              : "not judged yet",
        cellRenderer: (p: { data?: StrategyState }) => {
          const item = p.data;
          if (!item) return null;
          if (item.gates.length === 0) {
            return (
              <span className="muted">
                {item.stage === "live" ? "monitored" : "not judged yet"}
              </span>
            );
          }
          return (
            <div className="inline-actions" style={{ flexWrap: "wrap" }}>
              {item.gates.map((gate) => (
                <span key={gate.name} className={gate.passed ? "gain" : "loss"}>
                  <Explained text={gate.detail}>
                    {gate.passed ? "pass" : "fail"} · {gate.name}
                  </Explained>
                </span>
              ))}
            </div>
          );
        },
      },
      {
        headerName: "Actions",
        sortable: false,
        minWidth: 210,
        cellRenderer: (p: { data?: StrategyState }) => {
          const item = p.data;
          if (!item) return null;
          if (phone) return <span className="muted caption">Desktop only</span>;
          return (
            <div className="inline-actions">
              {item.awaiting_approval ? (
                <Button
                  small
                  intent="success"
                  onClick={() =>
                    setAsk({
                      title: `Approve ${item.title} for production stage`,
                      action: "Approve",
                      intent: "success",
                      note: "The backend rechecks canary evidence and authorization. Production stage does not change the brokerage account environment.",
                      run: async (reason) => {
                        await approve.mutateAsync({
                          params: { path: { name: item.name } },
                          body: { reason },
                        });
                        await invalidateAutomation(client);
                      },
                    })
                  }
                >
                  Approve production
                </Button>
              ) : null}
              <Button
                small
                outlined
                disabled={item.stage === "retired"}
                onClick={() => setTransitionTarget(item)}
              >
                Demote or retire
              </Button>
            </div>
          );
        },
      },
    ],
    [approve, client, phone, setAsk],
  );

  const eventCols = useMemo<ColDef<LifecycleEvent>[]>(
    () => [
      {
        field: "time",
        headerName: "Time",
        valueFormatter: timeCell,
        cellClass: numClass,
        minWidth: 150,
      },
      { field: "strategy", headerName: "Strategy", minWidth: 140 },
      {
        headerName: "Move",
        valueGetter: (p) => (p.data ? `${p.data.from_stage ?? "—"} → ${p.data.to_stage}` : ""),
        minWidth: 160,
      },
      { field: "actor", headerName: "By", width: 110 },
      { field: "reason", headerName: "Detail", flex: 2 },
    ],
    [],
  );

  return (
    <SectionCard
      title="Lifecycle"
      info="Persisted promotion stages and audited stage transitions."
      actions={
        !phone ? (
          <Button
            small
            intent="primary"
            icon="play"
            loading={evaluate.isPending}
            onClick={() => evaluate.mutate({})}
          >
            Evaluate gates now
          </Button>
        ) : null
      }
    >
      {evaluate.isError ? <Callout intent="danger">{detail(evaluate.error)}</Callout> : null}
      <Loadable query={strategies} isEmpty={!strategies.data?.length} empty="No strategies yet">
        <Grid
          rows={strategies.data ?? []}
          columns={strategyCols}
          rowId={(row) => row.name}
          dark={dark}
          ariaLabel="Strategy lifecycle"
        />
      </Loadable>
      <div className="stack-xs">
        <h3 className="panel-title m-0">
          <Explained text="Every move between stages, with the gates passed and who made it.">
            Moves
          </Explained>
        </h3>
        <Loadable query={events} isEmpty={!events.data?.length} empty="No moves yet">
          <Grid
            rows={events.data ?? []}
            columns={eventCols}
            rowId={(row) => String(row.id)}
            dark={dark}
            ariaLabel="Lifecycle stage moves"
          />
        </Loadable>
      </div>
      <StageTransitionDialog target={transitionTarget} onClose={() => setTransitionTarget(null)} />
    </SectionCard>
  );
}

function Safety({ setAsk }: { setAsk: (ask: Ask) => void }) {
  const dark = useDark();
  const phone = usePhone();
  const overview = useBreakersQuery(50);
  const reset = api.useMutation("post", "/breakers/{name}/reset");
  const toggle = api.useMutation("put", "/breakers/switches/{name}");
  const client = useQueryClient();
  const switches = overview.data?.switches ?? [];
  const engaged = (name: string) => switches.find((item) => item.name === name)?.engaged ?? false;
  const flip = useCallback(
    (name: string, on: boolean) =>
      setAsk({
        title: `${on ? "Engage" : "Release"} the ${name} kill switch`,
        action: on ? "Engage" : "Release",
        intent: on ? "danger" : "primary",
        note: on
          ? name.startsWith("strategy:")
            ? "The strategy stops sending targets; the arbiter sells what it held at the next rebalance."
            : "Open orders are canceled, every position is sold and nothing trades until released."
          : "Trading may resume once no other switch or breaker stops it.",
        run: async (reason) => {
          await toggle.mutateAsync({ params: { path: { name } }, body: { engaged: on, reason } });
          await Promise.all([invalidateAutomation(client), invalidateTrading(client)]);
        },
      }),
    [client, setAsk, toggle],
  );

  const strategySwitches = useMemo(
    () => switches.filter((item) => item.scope === "strategy"),
    [switches],
  );

  const switchCols = useMemo<ColDef<SwitchState>[]>(
    () => [
      {
        headerName: "Strategy switch",
        valueGetter: (p) => (p.data ? p.data.name.replace("strategy:", "") : ""),
        minWidth: 160,
      },
      {
        field: "engaged",
        headerName: "State",
        minWidth: 130,
        cellRenderer: (p: { value?: boolean }) => (
          <StatusBadge
            kind="risk"
            value={p.value ? "critical" : "normal"}
            label={p.value ? "Engaged" : "Released"}
            compact
          />
        ),
      },
      { field: "reason", headerName: "Detail", valueFormatter: (p) => p.value ?? "—", flex: 2 },
      {
        headerName: "Action",
        sortable: false,
        width: 120,
        cellRenderer: (p: { data?: SwitchState }) => {
          const item = p.data;
          if (!item) return null;
          if (phone) return <span className="muted caption">Desktop only</span>;
          return (
            <Button small onClick={() => flip(item.name, !item.engaged)}>
              {item.engaged ? "Release" : "Engage"}
            </Button>
          );
        },
      },
    ],
    [flip, phone],
  );

  const breakerCols = useMemo<ColDef<Breaker>[]>(
    () => [
      { field: "name", headerName: "Breaker", minWidth: 150 },
      { field: "level", headerName: "Level", width: 110 },
      {
        field: "state",
        headerName: "State",
        minWidth: 130,
        cellRenderer: (p: { value?: string }) => {
          const s = String(p.value ?? "closed");
          return (
            <StatusBadge
              kind="risk"
              value={s === "closed" ? "normal" : s === "half_open" ? "elevated" : "tripped"}
              label={s.replace("_", "-")}
              compact
            />
          );
        },
      },
      { field: "reason", headerName: "Detail", valueFormatter: (p) => p.value ?? "—", flex: 1.5 },
      {
        headerName: "Retry",
        cellClass: numClass,
        valueGetter: (p) => {
          const item = p.data;
          if (!item) return "—";
          if (item.retry_at) return timeCell({ value: item.retry_at });
          return item.state === "closed" ? "—" : "by hand";
        },
      },
      { field: "trips", headerName: "Trips", cellClass: numClass, type: "rightAligned", width: 90 },
      {
        headerName: "Action",
        sortable: false,
        width: 110,
        cellRenderer: (p: { data?: Breaker }) => {
          const item = p.data;
          if (!item || item.state === "closed") return null;
          if (phone) return <span className="muted caption">Desktop only</span>;
          return (
            <Button
              small
              onClick={() =>
                setAsk({
                  title: `Reset the ${item.name} breaker`,
                  action: "Reset",
                  intent: "warning",
                  note: "Closing it lets trading through again at this level.",
                  run: async (reason) => {
                    await reset.mutateAsync({
                      params: { path: { name: item.name } },
                      body: { reason },
                    });
                    await invalidateAutomation(client);
                  },
                })
              }
            >
              Reset
            </Button>
          );
        },
      },
    ],
    [client, phone, reset, setAsk],
  );

  const eventCols = useMemo<ColDef<BreakerEvent>[]>(
    () => [
      {
        field: "time",
        headerName: "Time",
        valueFormatter: timeCell,
        cellClass: numClass,
        minWidth: 150,
      },
      { field: "name", headerName: "Breaker", minWidth: 140 },
      {
        headerName: "Change",
        valueGetter: (p) => (p.data ? `${p.data.from_state} → ${p.data.to_state}` : ""),
        minWidth: 150,
      },
      { field: "reason", headerName: "Detail", flex: 2 },
    ],
    [],
  );

  return (
    <SectionCard
      title="Circuit breakers and kill switches"
      info={explain("circuit breakers")}
      tone={overview.data?.stopped ? "bad" : "default"}
    >
      <Loadable query={overview}>
        {overview.data?.stopped ? (
          <Callout intent="danger" title="Trading is stopped">
            {overview.data.stopped}
          </Callout>
        ) : null}
        <div className="row row-wide">
          {["global", "account"].map((name) => (
            <Switch
              key={name}
              large
              disabled={phone}
              checked={engaged(name)}
              onChange={() => flip(name, !engaged(name))}
              labelElement={
                <Explained text={explain("kill switches")}>{`${name} kill switch`}</Explained>
              }
            />
          ))}
        </div>
        {strategySwitches.length > 0 ? (
          <Grid
            rows={strategySwitches}
            columns={switchCols}
            rowId={(row) => row.name}
            dark={dark}
            ariaLabel="Strategy kill switches"
          />
        ) : null}
        <Grid
          rows={overview.data?.breakers ?? []}
          columns={breakerCols}
          rowId={(row) => row.name}
          empty="No breaker has opened yet: every level is closed."
          dark={dark}
          ariaLabel="Circuit breakers"
        />
        {overview.data?.events.length ? (
          <Grid
            rows={overview.data.events.slice(0, 20)}
            columns={eventCols}
            rowId={(row) => String(row.id)}
            dark={dark}
            ariaLabel="Circuit breaker events"
          />
        ) : null}
      </Loadable>
    </SectionCard>
  );
}

function Models({ setAsk }: { setAsk: (ask: Ask) => void }) {
  const dark = useDark();
  const phone = usePhone();
  const client = useQueryClient();
  const models = api.useQuery("get", "/models", undefined, { refetchInterval: 300_000 });
  const health = useModelsHealthQuery();
  const promote = api.useMutation("post", "/models/{model_id}/promote");
  const rollback = api.useMutation("post", "/models/{name}/rollback");

  const modelCols = useMemo<ColDef<RegisteredModel>[]>(
    () => [
      { field: "model_id", headerName: "Model", minWidth: 180 },
      {
        field: "model_type",
        headerName: "Type",
        valueFormatter: (p) => modelTypeLabel(String(p.value ?? "")),
      },
      {
        field: "deployment_stage",
        headerName: "Stage",
        minWidth: 130,
        cellRenderer: (p: { value?: string }) => {
          const s = String(p.value ?? "staging");
          return (
            <StatusBadge
              kind={s === "production" ? "mode" : "risk"}
              value={s === "production" ? "live" : s === "rolled_back" ? "elevated" : "normal"}
              label={s.replace("_", " ")}
              compact
            />
          );
        },
      },
      { field: "training_data_version", headerName: "Trained on", cellClass: numClass },
      {
        headerName: "In-sample Sharpe",
        cellClass: numClass,
        type: "rightAligned",
        valueGetter: (p) => {
          const val = p.data?.metrics.in_sample_sharpe;
          return typeof val === "number" ? val.toFixed(2) : "—";
        },
      },
      {
        field: "promoted_at",
        headerName: "Promoted",
        valueFormatter: timeCell,
        cellClass: numClass,
      },
      {
        field: "promoted_by",
        headerName: "Promotion actor",
        minWidth: 160,
      },
      {
        field: "promotion_reason",
        headerName: "Promotion evidence",
        minWidth: 230,
      },
      {
        headerName: "Action",
        sortable: false,
        minWidth: 170,
        cellRenderer: (p: { data?: RegisteredModel }) => {
          const item = p.data;
          if (!item) return null;
          if (phone) return <span className="muted caption">Desktop only</span>;
          if (item.deployment_stage === "production") {
            return (
              <Button
                small
                intent="warning"
                onClick={() =>
                  setAsk({
                    title: `Roll back production model ${item.name}`,
                    action: "Roll back",
                    intent: "warning",
                    note: "Restores the previous production model for this name and marks the current version rolled back.",
                    run: async (reason) => {
                      await rollback.mutateAsync({
                        params: { path: { name: item.name } },
                        body: { reason },
                      });
                      await invalidateAutomation(client);
                    },
                  })
                }
              >
                Roll back
              </Button>
            );
          }
          if (item.model_type === "rl_agent" && !item.promoted_at) {
            return <span className="muted caption">Automated forward gate</span>;
          }
          return (
            <Button
              small
              onClick={() =>
                setAsk({
                  title: `Make ${item.model_id} the production model`,
                  action: item.deployment_stage === "archived" ? "Restore" : "Promote",
                  intent: "warning",
                  note: "The current production version is archived; the agents use this one from their next decision.",
                  run: async (reason) => {
                    await promote.mutateAsync({
                      params: { path: { model_id: item.model_id } },
                      body: { reason },
                    });
                    await invalidateAutomation(client);
                  },
                })
              }
            >
              {item.deployment_stage === "archived" ? "Restore" : "Promote"}
            </Button>
          );
        },
      },
    ],
    [client, phone, promote, rollback, setAsk],
  );

  const healthCols = useMemo<ColDef<StrategyHealth>[]>(
    () => [
      { field: "subject", headerName: "Subject", minWidth: 160 },
      {
        field: "failure_type",
        headerName: "Health status",
        minWidth: 150,
        cellRenderer: (p: { value?: string }) => {
          const ft = String(p.value ?? "none");
          return (
            <StatusBadge
              kind="risk"
              value={ft === "technical" ? "critical" : ft === "statistical" ? "elevated" : "normal"}
              label={
                ft === "technical"
                  ? "Technical (blocked)"
                  : ft === "statistical"
                    ? "Statistical (degraded)"
                    : "Healthy"
              }
              compact
            />
          );
        },
      },
      {
        field: "factor",
        headerName: "Degradation factor",
        valueFormatter: percentCell,
        cellClass: numClass,
        type: "rightAligned",
        width: 150,
      },
      { field: "reason", headerName: "Reason", flex: 2 },
      { field: "since", headerName: "Since", valueFormatter: timeCell, cellClass: numClass },
      { field: "updated", headerName: "Updated", valueFormatter: timeCell, cellClass: numClass },
    ],
    [],
  );

  return (
    <div className="stack">
      <SectionCard title="Model registry" info={explain("model registry")}>
        <Loadable query={models} isEmpty={!models.data?.length} empty="No models registered yet">
          <Grid
            rows={models.data ?? []}
            columns={modelCols}
            rowId={(row) => row.model_id}
            dark={dark}
            ariaLabel="Model registry"
          />
        </Loadable>
      </SectionCard>

      <SectionCard
        title="Model & strategy health"
        info="Nightly technical (blocked) vs statistical (degradation-factored) failure checks."
      >
        <Loadable
          query={health}
          isEmpty={!health.data?.length}
          empty="No nightly health diagnostics recorded yet"
        >
          <Grid
            rows={health.data ?? []}
            columns={healthCols}
            rowId={(row) => row.subject}
            dark={dark}
            ariaLabel="Model and strategy health"
          />
        </Loadable>
      </SectionCard>
    </div>
  );
}

function DataQuality() {
  const dark = useDark();
  const report = api.useQuery(
    "get",
    "/data-quality",
    { params: { query: { limit: 100 } } },
    {
      refetchInterval: 300_000,
    },
  );

  const cols = useMemo<ColDef<DataQualityFinding>[]>(
    () => [
      {
        field: "time",
        headerName: "Found",
        valueFormatter: timeCell,
        cellClass: numClass,
        minWidth: 150,
      },
      { field: "symbol", headerName: "Symbol", width: 100 },
      { field: "session", headerName: "Session", cellClass: numClass, width: 120 },
      {
        field: "reason_code",
        headerName: "Problem",
        valueFormatter: (p) => String(p.value ?? "").replace("_", " "),
      },
      { field: "detail", headerName: "Detail", flex: 2 },
      { field: "source", headerName: "Source", width: 100 },
    ],
    [],
  );

  return (
    <SectionCard
      title="Data quality"
      info={explain("data quality")}
      badge={
        report.data ? (
          <StatusBadge
            kind="risk"
            value={report.data.verified ? "normal" : "critical"}
            label={report.data.verified ? "Hash chain intact" : "Record altered"}
            compact
          />
        ) : null
      }
    >
      <Loadable
        query={report}
        isEmpty={!report.data?.findings.length}
        empty="No problem found in the market data"
      >
        <Grid
          rows={report.data?.findings ?? []}
          columns={cols}
          rowId={(row) => String(row.id)}
          dark={dark}
          ariaLabel="Data quality findings"
        />
      </Loadable>
    </SectionCard>
  );
}

export function Automation() {
  const [ask, setAsk] = useState<Ask | null>(null);
  const phone = usePhone();
  const automation = useAutomationQuery();
  const breakers = useBreakersQuery(50);
  const health = useModelsHealthQuery();

  const mode = automation.data?.config.mode ?? "off";
  const openBreakers = (breakers.data?.breakers ?? []).filter((b) => b.state !== "closed").length;
  const degradedCount = (health.data ?? []).filter((h) => h.failure_type !== "none").length;

  return (
    <div className="stack">
      <PageHeader
        title="Automation"
        glossaryKey="automation"
        info="Manage lifecycle promotion gates, kill switches, circuit breakers, model rollbacks, and data quality integrity."
        badges={
          <>
            <StatusBadge kind="mode" value={mode} compact />
            <StatusBadge
              kind="risk"
              value={openBreakers > 0 ? "tripped" : "normal"}
              label={openBreakers > 0 ? `${openBreakers} breaker open` : "Breakers clear"}
              compact
            />
            {degradedCount > 0 ? (
              <StatusBadge
                kind="risk"
                value="elevated"
                label={`${degradedCount} model health alert${degradedCount === 1 ? "" : "s"}`}
                compact
              />
            ) : null}
          </>
        }
      />
      {phone ? (
        <Callout intent="primary" icon="mobile-phone" compact>
          Mobile view is monitoring-first. Lifecycle gate evaluations, manual stage overrides,
          kill-switch toggles, breaker resets, and model promotions/rollbacks require desktop.
        </Callout>
      ) : null}
      <AutopilotStrip showAutomationLink={false} />
      <Lifecycle setAsk={setAsk} />
      <Safety setAsk={setAsk} />
      <Models setAsk={setAsk} />
      <DataQuality />
      <ReasonDialog ask={ask} onClose={() => setAsk(null)} />
    </div>
  );
}
