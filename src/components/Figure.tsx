import type { ReactNode } from "react";
import { Explained } from "./Explained";

interface Props {
  label: string;
  value: ReactNode;
  tone?: "gain" | "loss" | "flat";
  lead?: boolean;
  note?: ReactNode;
  className?: string;
}

export function Figure({ label, value, tone, lead, note, className }: Props) {
  const classes = [lead ? "figure figure-lead" : "figure", className ?? ""]
    .filter(Boolean)
    .join(" ");
  const valueTone = tone && tone !== "flat" ? tone : "";
  return (
    <div className={classes}>
      <span className="figure-label">
        <Explained>{label}</Explained>
      </span>
      <span className={`figure-value num${valueTone ? ` ${valueTone}` : ""}`}>{value}</span>
      {note ? <span className="figure-label">{note}</span> : null}
    </div>
  );
}
