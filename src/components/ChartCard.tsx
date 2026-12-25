import { Icon, Tooltip } from "@blueprintjs/core";
import { type ReactNode, useId } from "react";
import { Explained } from "./Explained";
import { StatusBadge } from "./StatusBadge";

export type DataNature = "historical" | "forecast" | "simulated" | "hypothetical" | "live";

export interface ChartCardProps {
  id?: string;
  title: string;
  subtitle?: string;
  /** Detailed description shown on hover/focus via an info icon instead of cluttering the header. */
  info?: string;
  /** Marks a chart as computed on demand (non-persisted) using a compact tooltipped indicator. */
  onDemand?: boolean;
  dataNature?: DataNature;
  asOf?: string;
  controls?: ReactNode;
  footer?: ReactNode;
  legend?: ReactNode;
  className?: string;
  children: ReactNode;
}

export function ChartCard({
  id,
  title,
  subtitle,
  info,
  onDemand = false,
  dataNature,
  asOf,
  controls,
  footer,
  legend,
  className,
  children,
}: ChartCardProps) {
  const generatedId = useId();
  const headingId = id ? `${id}-title` : generatedId;
  const classes = ["panel", "stack-sm", className ?? ""].filter(Boolean).join(" ");

  return (
    <section id={id} className={classes} aria-labelledby={headingId}>
      <div className="chart-panel-head">
        <div className="chart-panel-title-block">
          <div className="chart-panel-title-row">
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
            {dataNature ? <StatusBadge kind="dataNature" value={dataNature} compact /> : null}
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
            {asOf ? <span className="muted caption num">As of {asOf}</span> : null}
          </div>
          {subtitle ? <p className="muted caption m-0">{subtitle}</p> : null}
        </div>
        {controls ? <div className="chart-panel-controls">{controls}</div> : null}
      </div>
      {children}
      {legend || footer ? (
        <div className="chart-panel-foot">
          <div className="chart-legend">{legend}</div>
          {footer ? <div>{footer}</div> : null}
        </div>
      ) : null}
    </section>
  );
}
