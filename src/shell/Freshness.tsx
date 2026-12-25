import { Button, Callout, Icon, Tag, Tooltip } from "@blueprintjs/core";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { api } from "../api/client";
import { useAlertsQuery, useFreshnessQuery } from "../api/queries";
import { time } from "../format";
import { stream as streamStore, useStream } from "../stream/store";
import { useEnv } from "./env";

export function useFreshness() {
  return useFreshnessQuery();
}

const SHORT: Record<string, string> = {
  quotes: "",
  news: "News",
  ledger: "Ledger",
  scan: "Scan",
  book: "Books",
  crypto: "Coins",
};

function age(seconds: number | null | undefined): string {
  if (seconds == null) return "—";
  if (seconds < 1) return `${Math.round(seconds * 1000)}ms`;
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
  return `${Math.round(seconds / 3600)}h`;
}

export function StaleBanner() {
  const freshness = useFreshness();
  const stream = useStream();
  const env = useEnv();
  const [dismissed, setDismissed] = useState("");
  const stale = (freshness.data?.feeds ?? []).filter(
    (feed) => feed.level === "warn" || feed.level === "error",
  );
  const quotes = stale.filter((feed) => feed.kind === "quotes");
  const other = stale.filter((feed) => feed.kind !== "quotes");
  if (stream.connected && !stale.length) return null;
  const parts = [
    ...(stream.connected
      ? []
      : [
          "Live stream offline — real-time updates unavailable (prices shown are the last received)",
        ]),
    ...(quotes.length
      ? [
          `Quotes stale for ${quotes.map((feed) => `${feed.symbol} (${feed.detail})`).join(", ")}: ticket and positions show last received price`,
        ]
      : []),
    ...other.map((feed) => `${feed.name}: ${feed.detail}`),
  ];
  const severe = !stream.connected || stale.some((feed) => feed.level === "error");
  const key = parts.join("|");
  if (env === "paper" && dismissed === key) return null;
  return (
    <Callout
      className="stale-banner"
      intent={severe ? "danger" : "warning"}
      icon={!stream.connected ? "offline" : "warning-sign"}
      compact
      role="alert"
    >
      <div className="row">
        <span className="grow">{parts.join(" · ")}</span>
        <div className="inline-actions">
          <Button
            small
            minimal
            icon="refresh"
            onClick={() => {
              streamStore.start();
              void freshness.refetch();
            }}
          >
            Reconnect
          </Button>
          {env === "paper" ? (
            <Button small minimal icon="minimize" onClick={() => setDismissed(key)}>
              Acknowledge
            </Button>
          ) : null}
        </div>
      </div>
    </Callout>
  );
}

const FEED_ICON = {
  ok: "tick-circle",
  warn: "warning-sign",
  error: "error",
  idle: "pause",
} as const;

const FEED_INTENT = {
  ok: "success",
  warn: "warning",
  error: "danger",
  idle: "none",
} as const;

export function FeedDots() {
  const freshness = useFreshness();
  const feeds = freshness.data?.feeds ?? [];
  if (freshness.isError) {
    return (
      <span className="feed-chip muted" role="status">
        <Icon icon="offline" size={11} aria-hidden="true" />
        <span>Feed freshness unavailable</span>
      </span>
    );
  }
  return (
    <span className="feed-dots">
      {feeds.map((feed) => (
        <Tooltip key={feed.name} content={`${feed.name} (${feed.level}): ${feed.detail}`} compact>
          <span className="feed-chip">
            <Icon
              icon={FEED_ICON[feed.level]}
              size={11}
              intent={FEED_INTENT[feed.level]}
              aria-hidden="true"
            />
            <span className="sr-only">{`${feed.name} ${feed.level}: `}</span>
            <span>
              {feed.symbol ?? SHORT[feed.kind]}{" "}
              {feed.level === "idle" ? "closed" : age(feed.age_seconds)}
            </span>
          </span>
        </Tooltip>
      ))}
    </span>
  );
}

const LINKS: Record<string, { to: string; label: string }[]> = {
  anomaly: [
    { to: "/reconciliation", label: "Reconciliation" },
    { to: "/blotter", label: "Trade blotter" },
  ],
  reconcile: [{ to: "/reconciliation", label: "Reconciliation" }],
  kill_switch: [{ to: "/risk", label: "Risk" }],
  rejections: [{ to: "/orders", label: "Orders" }],
  connection: [{ to: "/system", label: "System" }],
  watchdog: [{ to: "/system", label: "System" }],
};

export function CriticalStrip() {
  const client = useQueryClient();
  const alerts = useAlertsQuery();
  const ack = api.useMutation("post", "/alerts/{alert_id}/ack", {
    onSuccess: () => client.invalidateQueries({ queryKey: ["get", "/alerts"] }),
  });
  const open = (alerts.data ?? []).filter(
    (alert) => alert.tier === "P0" && !alert.acknowledged && !alert.cleared,
  );
  if (!open.length) return null;
  return (
    <Callout
      intent="danger"
      icon="error"
      className="stale-banner"
      title={`${open.length} critical alerts to acknowledge`}
    >
      {open.slice(0, 5).map((alert) => (
        <div key={alert.id} className="row mt-2">
          <Tag minimal round intent="danger" icon="error">
            P0
          </Tag>
          <span className="num muted">{time(alert.time)}</span>
          <span className="grow">
            <strong>{alert.title}</strong>
            {alert.detail ? ` · ${alert.detail}` : ""}
          </span>
          {(LINKS[alert.kind] ?? []).map((link) => (
            <Link key={link.to} to={link.to}>
              {link.label}
            </Link>
          ))}
          <Button
            small
            loading={ack.isPending}
            onClick={() => ack.mutate({ params: { path: { alert_id: alert.id } } })}
          >
            Acknowledge
          </Button>
        </div>
      ))}
    </Callout>
  );
}
