import { Button, Icon, Tooltip } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { useMarketClockQuery } from "../api/queries";
import { useStream } from "../stream/store";

const PROBE_MS = 20_000;

function useLatency(): number | null {
  const [latency, setLatency] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    const probe = async () => {
      if (typeof document !== "undefined" && document.hidden) return;
      const started = performance.now();
      try {
        const res = await fetch("/health", { cache: "no-store" });
        if (alive) setLatency(res.ok ? Math.round(performance.now() - started) : null);
      } catch {
        if (alive) setLatency(null);
      }
    };
    const onVisibility = () => {
      if (!document.hidden) void probe();
    };
    void probe();
    const timer = setInterval(() => void probe(), PROBE_MS);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);
  return latency;
}

export function session(
  clock: { is_open: boolean; next_open: string; next_close: string } | undefined,
  now: Date,
): string {
  if (!clock) return "Session unknown";
  if (clock.is_open) return "Market open";
  const zone = { timeZone: "America/New_York" } as const;
  const day = now.toLocaleDateString("en-US", zone);
  const hour = Number(now.toLocaleString("en-US", { ...zone, hour: "numeric", hour12: false }));
  const opensToday = new Date(clock.next_open).toLocaleDateString("en-US", zone) === day;
  if (opensToday && hour >= 4) return "Pre-market";
  const weekday = now.toLocaleDateString("en-US", { ...zone, weekday: "short" });
  if (!["Sat", "Sun"].includes(weekday) && hour >= 16 && hour < 20) return "After hours";
  return "Market closed";
}

export function HealthStatus() {
  const navigate = useNavigate();
  const latency = useLatency();
  const stream = useStream();
  const clock = useMarketClockQuery();
  const healthy = latency != null && stream.connected;
  const offline = latency == null && !stream.connected;
  const label =
    latency == null
      ? "API unavailable"
      : !stream.connected
        ? "Stream offline"
        : session(clock.data, new Date());
  const detail = [
    latency == null ? "API unavailable" : `API ${latency} ms`,
    stream.connected ? "Stream connected" : "Stream offline",
    session(clock.data, new Date()),
  ].join(" · ");
  const icon = healthy ? "tick-circle" : offline ? "offline" : "warning-sign";
  return (
    <Tooltip content={detail} compact>
      <Button
        minimal
        small
        className="m3-health-btn"
        intent={healthy ? "success" : offline ? "danger" : "warning"}
        onClick={() => navigate("/system")}
        aria-label={`System status: ${label}`}
      >
        <Icon icon={icon} size={13} aria-hidden="true" />
        <span className="m3-health-label">{label}</span>
      </Button>
    </Tooltip>
  );
}
