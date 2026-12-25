import { Icon, Tooltip } from "@blueprintjs/core";
import { type ReactNode, useId } from "react";
import { Explained } from "./Explained";

export interface SectionCardProps {
  id?: string;
  title: string;
  subtitle?: string;
  /** Detailed description shown on hover/focus via an info icon instead of cluttering the header. */
  info?: string;
  /** Marks a card as computed on demand (non-persisted) using a compact tooltipped indicator. */
  onDemand?: boolean;
  badge?: ReactNode;
  actions?: ReactNode;
  tone?: "default" | "warn" | "bad";
  className?: string;
  children: ReactNode;
}

export function SectionCard({
  id,
  title,
  subtitle,
  info,
  onDemand = false,
  badge,
  actions,
  tone = "default",
  className,
  children,
}: SectionCardProps) {
  const generatedId = useId();
  const headingId = id ? `${id}-title` : generatedId;
  const toneClass = tone === "warn" ? "panel-warn" : tone === "bad" ? "panel-bad" : "";
  const classes = ["panel", "stack-sm", toneClass, className ?? ""].filter(Boolean).join(" ");

  return (
    <section id={id} className={classes} aria-labelledby={headingId}>
      <div className="panel-head">
        <div className="section-card-heading stack-xs">
          <div className="row section-card-title-row">
            <h2 id={headingId} className="panel-title m-0">
              <Explained>{title}</Explained>
            </h2>
            {info ? (
              <Tooltip
                content={<span className="tip">{info}</span>}
                placement="auto"
                hoverOpenDelay={180}
                compact
                openOnTargetFocus
              >
                <button
                  type="button"
                  className="section-info-btn"
                  aria-label={`About ${title}: ${info}`}
                >
                  <Icon icon="info-sign" size={12} aria-hidden="true" />
                </button>
              </Tooltip>
            ) : null}
            {badge}
            {onDemand ? (
              <Tooltip
                content={<span className="tip">Computed on demand — not persisted</span>}
                placement="auto"
                hoverOpenDelay={180}
                compact
                openOnTargetFocus
              >
                <button
                  type="button"
                  className="section-ondemand-meta"
                  aria-label="On-demand: computed on demand, not persisted"
                >
                  On-demand
                </button>
              </Tooltip>
            ) : null}
          </div>
          {subtitle ? <p className="muted caption m-0">{subtitle}</p> : null}
        </div>
        {actions ? <div className="inline-actions">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}
