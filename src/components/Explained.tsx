import { Tooltip } from "@blueprintjs/core";
import type { ReactNode, ThHTMLAttributes } from "react";
import { explain } from "../glossary";

const PLAIN_LABELS = new Set([
  "dashboard",
  "command center",
  "markets",
  "positions",
  "orders",
  "trade blotter",
  "order book",
  "strategies",
  "backtesting",
  "research",
  "risk",
  "compliance",
  "reconciliation",
  "audit log",
  "system",
  "settings",
  "automation",
  "symbol",
  "side",
  "qty",
  "price",
  "status",
  "value",
  "time",
  "type",
  "event",
  "kind",
  "source",
  "detail",
  "payload",
  "change",
  "filled",
  "submitted",
  "today",
  "trades",
  "job",
  "part",
  "stream",
  "samples",
  "checks",
  "limits",
  "limit",
  "open",
  "closed",
  "watchlist",
  "headlines",
  "env",
  "version",
  "next run",
  "every order",
  "new backtest",
  "price alerts",
  "recent signals",
  "recent outcomes",
  "open positions",
  "live activity",
  "active strategies",
  "scheduled jobs",
  "p&l",
  "p&l %",
  "avg cost",
  "avg fill",
  "held",
  "days held",
  "account value",
  "risk use",
]);

export function isJargon(label: string): boolean {
  const normalized = label.replace(/&amp;/g, "&").replace(/\s+/g, " ").trim().toLowerCase();
  if (!normalized || PLAIN_LABELS.has(normalized)) return false;
  return Boolean(explain(normalized));
}

function textOf(children: ReactNode): string {
  if (typeof children === "string" || typeof children === "number") return String(children);
  if (Array.isArray(children)) return children.map(textOf).join("");
  return "";
}

export function Explained({ children, text }: { children: ReactNode; text?: string }) {
  const label = textOf(children);
  const normalized = label.replace(/&amp;/g, "&").replace(/\s+/g, " ").trim().toLowerCase();
  if (normalized && PLAIN_LABELS.has(normalized) && !text) return <>{children}</>;
  const tip = text ?? (isJargon(label) ? explain(label) : undefined);
  if (!tip) return <>{children}</>;

  return (
    <Tooltip
      content={<span className="tip">{tip}</span>}
      placement="auto"
      hoverOpenDelay={250}
      compact
      openOnTargetFocus
    >
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: the tooltip opens on keyboard focus */}
      <span className="explained" tabIndex={0} aria-description={tip}>
        {children}
      </span>
    </Tooltip>
  );
}

export function PanelTitle({ children, text }: { children: ReactNode; text?: string }) {
  return (
    <h2 className="panel-title">
      <Explained text={text}>{children}</Explained>
    </h2>
  );
}

export function Th({
  children,
  text,
  ...rest
}: ThHTMLAttributes<HTMLTableCellElement> & { children: ReactNode; text?: string }) {
  return (
    <th {...rest}>
      <Explained text={text}>{children}</Explained>
    </th>
  );
}
