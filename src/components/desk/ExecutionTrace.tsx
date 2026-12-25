import { Callout, Tag } from "@blueprintjs/core";
import { api } from "../../api/client";
import type { components } from "../../api/schema";
import { SectionCard } from "../SectionCard";

type CommandTrace = components["schemas"]["CommandTrace"];

export function LinkedCommand({ evidence }: { evidence: CommandTrace }) {
  return (
    <div className="stack-xs">
      <div className="row">
        <Tag minimal>{evidence.command?.status ?? "Command evidence missing"}</Tag>
        <span className="num muted">{evidence.command?.id}</span>
      </div>
      {evidence.command?.error ? (
        <Callout compact intent="danger">
          {evidence.command.error}
        </Callout>
      ) : null}
      {evidence.events.map((event) => (
        <div key={event.id} className="caption">
          {new Date(event.time).toLocaleString()} · {event.status}
        </div>
      ))}
      {evidence.node_orders.map((order) => (
        <div key={order.client_order_id} className="m3-sub-card">
          {order.instrument_id} · {order.side} · {order.status} · {order.filled_qty}/
          {order.quantity}
          <div className="caption num muted">{order.client_order_id}</div>
        </div>
      ))}
      {evidence.fills.map((fill) => (
        <div key={fill.trade_id} className="caption num">
          Fill {fill.instrument_id} · {fill.quantity} @ {fill.price} ·{" "}
          {new Date(fill.time).toLocaleString()}
        </div>
      ))}
      {evidence.fills.length === 0 ? (
        <span className="muted caption">No linked fills recorded.</span>
      ) : null}
    </div>
  );
}

export function ExecutionTrace() {
  const query = api.useQuery(
    "get",
    "/systematic/execution-trace",
    { params: { query: { limit: 10 } } },
    { refetchInterval: 60000 },
  );
  return (
    <SectionCard
      title="Decision-to-execution trace"
      info="Recorded portfolio arbitration, commands, node orders and fills joined by persisted IDs."
    >
      {query.isError ? (
        <Callout compact intent="warning">
          Execution evidence unavailable.
        </Callout>
      ) : query.isLoading ? (
        <span className="muted">Loading execution evidence…</span>
      ) : !Array.isArray(query.data) || query.data.length === 0 ? (
        <span className="muted">No arbitration decisions recorded.</span>
      ) : (
        query.data.map((trace) => (
          <details className="m3-sub-card" key={trace.id}>
            <summary>
              Decision {trace.id} · {new Date(trace.time).toLocaleString()} ·{" "}
              {trace.command?.status ?? (trace.command_id ? "Command unavailable" : "No command")}
            </summary>
            <div className="stack-xs">
              <span className="caption num muted">
                Batch {trace.target_batch_id ?? "Not recorded (legacy)"}
              </span>
              {trace.detail ? <span>{trace.detail}</span> : null}
              <span>
                {trace.orders.length} proposed orders · {trace.node_orders.length} linked orders ·{" "}
                {trace.fills.length} recorded fills
              </span>
              {trace.notes.map((note) => (
                <div key={note} className="caption">
                  {note}
                </div>
              ))}
              {trace.command_id ? (
                <LinkedCommand
                  evidence={{
                    command: trace.command ?? null,
                    events: trace.events,
                    node_orders: trace.node_orders,
                    fills: trace.fills,
                  }}
                />
              ) : null}
            </div>
          </details>
        ))
      )}
    </SectionCard>
  );
}
