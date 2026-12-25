import { Icon, type IconName, type Intent, Tag } from "@blueprintjs/core";

export type StatusBadgeKind =
  | "decision"
  | "shariah"
  | "risk"
  | "mode"
  | "dataNature"
  | "connectivity";

export interface StatusBadgeProps {
  kind: StatusBadgeKind;
  value: string;
  label?: string;
  title?: string;
  compact?: boolean;
  className?: string;
}

interface StatusDescriptor {
  icon: IconName;
  label: string;
  intent: Intent;
  toneClass: string;
}

function normalizeStatusValue(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
}

function humanizeStatusValue(value: string): string {
  const clean = value.trim().replace(/[_-]+/g, " ");
  if (!clean) return "Unknown";
  return clean.replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function resolveStatusBadge(kind: StatusBadgeKind, value: string): StatusDescriptor {
  const norm = normalizeStatusValue(value);

  switch (kind) {
    case "decision": {
      if (norm === "proposed" || norm === "draft" || norm === "candidate") {
        return {
          icon: "edit",
          label: "Proposed",
          intent: "none",
          toneClass: "status-badge-decision-proposed",
        };
      }
      if (norm === "evaluated" || norm === "preview" || norm === "do_nothing" || norm === "hold") {
        return {
          icon: "eye-open",
          label: norm === "do_nothing" || norm === "hold" ? "Evaluated (Hold)" : "Evaluated",
          intent: "primary",
          toneClass: "status-badge-decision-evaluated",
        };
      }
      if (norm === "authorized" || norm === "authorize" || norm === "approved") {
        return {
          icon: "tick-circle",
          label: "Authorized",
          intent: "success",
          toneClass: "status-badge-decision-authorized",
        };
      }
      if (norm === "rejected" || norm === "reject" || norm === "refused" || norm === "blocked") {
        return {
          icon: "cross-circle",
          label: "Rejected",
          intent: "danger",
          toneClass: "status-badge-decision-rejected",
        };
      }
      if (
        norm === "submitted" ||
        norm === "working" ||
        norm === "new" ||
        norm === "accepted" ||
        norm === "pending_new" ||
        norm === "open"
      ) {
        return {
          icon: "send-to",
          label: "Submitted",
          intent: "warning",
          toneClass: "status-badge-decision-submitted",
        };
      }
      if (norm === "filled" || norm === "partially_filled" || norm === "partial_fill") {
        return {
          icon: "endorsed",
          label: norm === "partially_filled" || norm === "partial_fill" ? "Partial fill" : "Filled",
          intent: "success",
          toneClass: "status-badge-decision-filled",
        };
      }
      return {
        icon: "info-sign",
        label: humanizeStatusValue(value),
        intent: "none",
        toneClass: "status-badge-neutral",
      };
    }

    case "shariah": {
      if (norm === "compliant" || norm === "pass" || norm === "allowed" || norm === "halal") {
        return {
          icon: "endorsed",
          label: "Compliant",
          intent: "success",
          toneClass: "status-badge-shariah-compliant",
        };
      }
      if (
        norm === "non_compliant" ||
        norm === "noncompliant" ||
        norm === "fail" ||
        norm === "breached" ||
        norm === "breached_freeze_buys" ||
        norm === "liquidate" ||
        norm === "blocked"
      ) {
        return {
          icon: "ban-circle",
          label: "Non-compliant",
          intent: "danger",
          toneClass: "status-badge-shariah-noncompliant",
        };
      }
      return {
        icon: "help",
        label: norm === "watch" ? "Watch" : norm === "unscreened" ? "Unscreened" : "Uncertain",
        intent: "warning",
        toneClass: "status-badge-shariah-uncertain",
      };
    }

    case "risk": {
      if (
        norm === "normal" ||
        norm === "ok" ||
        norm === "clear" ||
        norm === "closed" ||
        norm === "approved" ||
        norm === "low"
      ) {
        return {
          icon: "shield",
          label: norm === "low" ? "Low risk" : "Normal",
          intent: "success",
          toneClass: "status-badge-risk-normal",
        };
      }
      if (
        norm === "warn" ||
        norm === "warning" ||
        norm === "reduce" ||
        norm === "defensive" ||
        norm === "half_open" ||
        norm === "medium" ||
        norm === "elevated"
      ) {
        return {
          icon: "warning-sign",
          label:
            norm === "defensive"
              ? "Defensive"
              : norm === "reduce"
                ? "Reduce"
                : norm === "half_open"
                  ? "Half-open"
                  : "Elevated",
          intent: "warning",
          toneClass: "status-badge-risk-warn",
        };
      }
      if (
        norm === "bad" ||
        norm === "critical" ||
        norm === "halted" ||
        norm === "flatten" ||
        norm === "open" ||
        norm === "tripped" ||
        norm === "breach" ||
        norm === "high" ||
        norm === "stressed"
      ) {
        return {
          icon: "error",
          label:
            norm === "halted"
              ? "Halted"
              : norm === "flatten"
                ? "Flatten"
                : norm === "tripped" || norm === "open"
                  ? "Tripped"
                  : "Critical",
          intent: "danger",
          toneClass: "status-badge-risk-critical",
        };
      }
      return {
        icon: "shield",
        label: humanizeStatusValue(value),
        intent: "none",
        toneClass: "status-badge-neutral",
      };
    }

    case "mode": {
      if (norm === "paper") {
        return {
          icon: "lab-test",
          label: "Paper",
          intent: "warning",
          toneClass: "status-badge-mode-paper",
        };
      }
      if (norm === "live") {
        return {
          icon: "flame",
          label: "Live",
          intent: "danger",
          toneClass: "status-badge-mode-live",
        };
      }
      if (norm === "dry_run") {
        return {
          icon: "play",
          label: "Dry run",
          intent: "primary",
          toneClass: "status-badge-mode-dry-run",
        };
      }
      return {
        icon: "pause",
        label: norm === "off" || norm === "manual" ? "Manual" : humanizeStatusValue(value),
        intent: "none",
        toneClass: "status-badge-neutral",
      };
    }

    case "dataNature": {
      if (norm === "historical") {
        return {
          icon: "history",
          label: "Historical",
          intent: "none",
          toneClass: "status-badge-nature-historical",
        };
      }
      if (norm === "forecast") {
        return {
          icon: "predictive-analysis",
          label: "Forecast",
          intent: "primary",
          toneClass: "status-badge-nature-forecast",
        };
      }
      if (norm === "simulated") {
        return {
          icon: "lab-test",
          label: "Simulated",
          intent: "warning",
          toneClass: "status-badge-nature-simulated",
        };
      }
      if (norm === "hypothetical") {
        return {
          icon: "lightbulb",
          label: "Hypothetical",
          intent: "none",
          toneClass: "status-badge-nature-hypothetical",
        };
      }
      if (norm === "live") {
        return {
          icon: "pulse",
          label: "Live",
          intent: "success",
          toneClass: "status-badge-nature-live",
        };
      }
      return {
        icon: "info-sign",
        label: humanizeStatusValue(value),
        intent: "none",
        toneClass: "status-badge-neutral",
      };
    }

    case "connectivity": {
      if (
        norm === "connected" ||
        norm === "online" ||
        norm === "ok" ||
        norm === "fresh" ||
        norm === "up"
      ) {
        return {
          icon: "tick-circle",
          label: norm === "fresh" ? "Fresh" : "Connected",
          intent: "success",
          toneClass: "status-badge-conn-ok",
        };
      }
      if (norm === "degraded" || norm === "stale" || norm === "reconnecting" || norm === "warn") {
        return {
          icon: "warning-sign",
          label: norm === "stale" ? "Stale" : "Degraded",
          intent: "warning",
          toneClass: "status-badge-conn-warn",
        };
      }
      if (norm === "unavailable") {
        return {
          icon: "disable",
          label: "Unavailable",
          intent: "none",
          toneClass: "status-badge-conn-unavailable",
        };
      }
      return {
        icon: "offline",
        label:
          norm === "disconnected" || norm === "offline" ? "Offline" : humanizeStatusValue(value),
        intent: "danger",
        toneClass: "status-badge-conn-error",
      };
    }
  }
}

/**
 * Standardized Blueprint-backed status pill.
 * Always renders both an icon and a descriptive text label so status never relies on color alone.
 */
export function StatusBadge({
  kind,
  value,
  label,
  title,
  compact = false,
  className,
}: StatusBadgeProps) {
  const descriptor = resolveStatusBadge(kind, value);
  const displayLabel = label ?? descriptor.label;
  const classes = [
    "status-badge",
    descriptor.toneClass,
    compact ? "status-badge-compact" : "",
    className ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <Tag
      minimal
      round
      intent={descriptor.intent}
      className={classes}
      title={title ?? displayLabel}
      data-status-kind={kind}
      data-status-value={normalizeStatusValue(value)}
    >
      <span className="status-badge-inner">
        <Icon icon={descriptor.icon} size={compact ? 11 : 12} aria-hidden="true" />
        <span>{displayLabel}</span>
      </span>
    </Tag>
  );
}
