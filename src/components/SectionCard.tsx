import { type ReactNode, useId } from "react";
import { Explained } from "./Explained";

export interface SectionCardProps {
  id?: string;
  title: string;
  subtitle?: string;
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
          <div className="row">
            <h2 id={headingId} className="panel-title m-0">
              <Explained>{title}</Explained>
            </h2>
            {badge}
          </div>
          {subtitle ? <p className="muted caption m-0">{subtitle}</p> : null}
        </div>
        {actions ? <div className="inline-actions">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}
