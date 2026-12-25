import { Button, Callout, Classes, Icon, type IconName } from "@blueprintjs/core";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { detail } from "../api/client";

export function errorClass(error: unknown): string {
  const text = detail(error).toLowerCase();
  if (/timed? ?out|timeout/.test(text)) return "Timeout";
  if (/unauthori[sz]ed|forbidden|401|403|credential/.test(text)) return "Authentication";
  if (/failed to fetch|network|connection|not answering/.test(text)) return "Network";
  if (/internal server|service unavailable|bad gateway|5\d\d/.test(text)) return "Server error";
  return "Request failed";
}

const SKELETONS = ["s1", "s2", "s3", "s4", "s5", "s6", "s7", "s8"];

export type StateKind = "loading" | "error" | "unavailable" | "empty";

export interface StateViewProps {
  state: StateKind;
  rows?: number;
  error?: unknown;
  onRetry?: () => unknown;
  message?: string;
  title?: string;
  icon?: IconName;
  action?: ReactNode;
  className?: string;
}

export function StateView({
  state,
  rows = 3,
  error,
  onRetry,
  message,
  title,
  icon,
  action,
  className,
}: StateViewProps) {
  if (state === "loading") {
    const count = Math.max(1, Math.min(rows, SKELETONS.length));
    return (
      <div
        className={`stack-sm${className ? ` ${className}` : ""}`}
        aria-busy="true"
        role="status"
        aria-label={title ?? "Loading"}
      >
        {SKELETONS.slice(0, count).map((key) => (
          <div key={key} className={`${Classes.SKELETON} skeleton-row`} />
        ))}
      </div>
    );
  }

  if (state === "error") {
    const errorText = error !== undefined ? `${errorClass(error)}: ${detail(error)}` : message;
    return (
      <Callout
        intent="danger"
        icon={icon ?? "error"}
        title={title}
        compact={!title}
        className={className}
      >
        <div className="state-view-inline">
          <span>{errorText ?? "Request failed"}</span>
          {onRetry ? (
            <Button small minimal icon="refresh" onClick={() => onRetry()}>
              Retry
            </Button>
          ) : null}
          <Link to="/system">System health</Link>
        </div>
      </Callout>
    );
  }

  if (state === "unavailable") {
    return (
      <Callout
        intent="warning"
        icon={icon ?? "offline"}
        title={title}
        compact={!title}
        className={`state-view-unavailable${className ? ` ${className}` : ""}`}
      >
        <div className="state-view-inline">
          <span>{message ?? "Telemetry or endpoint is currently unavailable."}</span>
          {onRetry ? (
            <Button small minimal icon="refresh" onClick={() => onRetry()}>
              Retry
            </Button>
          ) : null}
          {action ?? null}
        </div>
      </Callout>
    );
  }

  return (
    <div className={`m3-empty-state${className ? ` ${className}` : ""}`}>
      <div className="m3-empty-state-row">
        <Icon icon={icon ?? "inbox"} size={16} aria-hidden="true" />
        <span>{message ?? "No data available."}</span>
      </div>
      {action ?? null}
    </div>
  );
}
