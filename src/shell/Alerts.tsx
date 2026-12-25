import { Button, Menu, MenuDivider, MenuItem, PopoverNext } from "@blueprintjs/core";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { api } from "../api/client";
import { useAlertsQuery } from "../api/queries";
import { time } from "../format";
import { notifySuccess, toaster } from "../toaster";

const KEY = "algotr-alerts-seen";
const MENU_LIMIT = 30;
const STREAMED = new Set(["fill", "rejected"]);
const ICONS = {
  critical: "error",
  warning: "warning-sign",
  anomaly: "pulse",
  info: "info-sign",
} as const;
const SEVERITY_LABEL = {
  critical: "Critical",
  warning: "Warning",
  anomaly: "Anomaly",
  info: "Info",
} as const;
const INTENTS = {
  critical: "danger",
  warning: "warning",
  anomaly: "primary",
  info: "none",
} as const;

function seenAt(): number {
  try {
    return Number(localStorage.getItem(KEY) ?? 0);
  } catch {
    return 0;
  }
}

export function Alerts() {
  const navigate = useNavigate();
  const client = useQueryClient();
  const [seen, setSeen] = useState(seenAt);
  const mute = api.useMutation("post", "/alerts/mute", {
    onSuccess: (_data, vars) => {
      void notifySuccess(`Muted ${vars.body.symbol} alerts for 1 hour`);
    },
  });
  const ack = api.useMutation("post", "/alerts/{alert_id}/ack", {
    onSuccess: () => void client.invalidateQueries({ queryKey: ["get", "/alerts"] }),
  });
  const found = useAlertsQuery();
  const allAlerts = found.data ?? [];
  const alerts = allAlerts.slice(0, MENU_LIMIT);
  const toasted = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!found.data) return;
    const newest = Math.max(0, ...found.data.map((alert) => new Date(alert.time).getTime()));
    const after = toasted.current;
    toasted.current = newest;
    const fresh =
      after === undefined
        ? []
        : found.data.filter(
            (alert) =>
              new Date(alert.time).getTime() > after &&
              !STREAMED.has(alert.kind) &&
              !alert.cleared &&
              !alert.acknowledged,
          );
    const resolved = found.data.filter((alert) => alert.cleared || alert.acknowledged);
    if (!fresh.length && !resolved.length) return;
    void toaster().then((shown) => {
      for (const alert of resolved) shown.dismiss(`alert:${alert.id}`);
      for (const alert of fresh)
        shown.show(
          {
            message: `${alert.title}${alert.detail ? `: ${alert.detail}` : ""}`,
            intent: INTENTS[alert.severity ?? "warning"],
            timeout: alert.tier === "P0" ? 0 : 8000,
          },
          `alert:${alert.id}`,
        );
    });
  }, [found.data]);
  const unread = alerts.filter((alert) => new Date(alert.time).getTime() > seen).length;
  const p0Count = allAlerts.filter(
    (alert) => alert.tier === "P0" && !alert.acknowledged && !alert.cleared,
  ).length;
  const markSeen = () => {
    const now = Date.now();
    setSeen(now);
    try {
      localStorage.setItem(KEY, String(now));
    } catch {
      return;
    }
  };
  const badgeText =
    p0Count > 0
      ? unread > 0
        ? `P0·${unread}`
        : `P0`
      : unread > 99
        ? "99+"
        : unread
          ? String(unread)
          : "";

  return (
    <PopoverNext
      placement="bottom-end"
      onClosing={markSeen}
      content={
        <Menu className="m3-menu-wide" aria-label="Attention and alerts">
          <MenuDivider
            title={`Attention & Alerts${p0Count > 0 ? ` (${p0Count} P0 critical)` : ""}`}
          />
          {found.isLoading ? <MenuItem disabled text="Loading alerts…" icon="time" /> : null}
          {found.isError ? (
            <MenuItem
              icon="offline"
              intent="danger"
              text="Alerts feed unavailable — retry"
              onClick={() => void found.refetch()}
            />
          ) : null}
          {!found.isLoading && !found.isError && alerts.length === 0 ? (
            <MenuItem disabled icon="tick-circle" text="No active alerts" />
          ) : null}
          {alerts.map((alert) => {
            const severity = alert.severity ?? "warning";
            const canAckP0 = alert.tier === "P0" && !alert.acknowledged && !alert.cleared;
            const canMute = Boolean(alert.symbol && alert.tier !== "P0");
            return (
              <MenuItem
                key={`${alert.id}-${alert.time}-${alert.kind}`}
                icon={ICONS[severity]}
                intent={alert.cleared ? "none" : INTENTS[severity]}
                text={alert.detail ? `${alert.title}: ${alert.detail}` : alert.title}
                label={`${alert.cleared ? "Cleared · " : ""}${alert.tier ? `${alert.tier} · ` : ""}${SEVERITY_LABEL[severity]} · ${time(alert.time)}`}
                title={Object.entries(alert.channels ?? {})
                  .map(([channel, outcome]) => `${channel} ${outcome}`)
                  .join(", ")}
                multiline
              >
                {canAckP0 ? (
                  <MenuItem
                    icon="tick-circle"
                    text="Acknowledge P0 alert"
                    onClick={() => ack.mutate({ params: { path: { alert_id: alert.id } } })}
                  />
                ) : undefined}
                {canMute ? (
                  <MenuItem
                    icon="notifications-snooze"
                    text={`Mute for ${alert.symbol}, 1 hour`}
                    onClick={() =>
                      mute.mutate({
                        body: { kind: alert.kind, symbol: alert.symbol ?? "", minutes: 60 },
                      })
                    }
                  />
                ) : undefined}
              </MenuItem>
            );
          })}
          <MenuDivider />
          {unread > 0 ? <MenuItem icon="tick" text="Mark all read" onClick={markSeen} /> : null}
          <MenuItem
            icon="cog"
            text="Alert settings"
            onClick={() => navigate("/settings?tab=alerts")}
          />
        </Menu>
      }
    >
      <Button
        minimal
        className="m3-badge-button"
        style={{ minWidth: 44, minHeight: 44 }}
        icon={p0Count > 0 ? "warning-sign" : "notifications"}
        intent={p0Count > 0 ? "danger" : undefined}
        title={
          p0Count > 0
            ? `${p0Count} critical P0 alert${p0Count === 1 ? "" : "s"}, ${unread} unread`
            : `Alerts (${unread} unread)`
        }
        aria-label={`Alerts, ${unread} unread${p0Count > 0 ? `, ${p0Count} critical P0` : ""}`}
      >
        {badgeText ? (
          <span className="m3-badge" aria-hidden="true">
            {badgeText}
          </span>
        ) : null}
      </Button>
    </PopoverNext>
  );
}
