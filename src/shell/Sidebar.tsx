import { Menu, MenuDivider, MenuItem, Tag } from "@blueprintjs/core";
import type { IconName } from "@blueprintjs/icons";
import { Fragment } from "react";
import { useLocation, useNavigate } from "react-router";
import { api } from "../api/client";
import { page } from "../glossary";
import { emit } from "./commands";
import { allowedOnPhone, usePhone } from "./mobile";

interface Item {
  path: string;
  label: string;
  icon: IconName;
  group: "Desk" | "Intelligence" | "Controls";
}

export const VIEWS: Item[] = [
  { path: "/", label: "Command center", icon: "console", group: "Desk" },
  { path: "/dashboard", label: "Dashboard", icon: "dashboard", group: "Desk" },
  { path: "/markets", label: "Markets", icon: "timeline-line-chart", group: "Desk" },
  { path: "/positions", label: "Positions", icon: "th-list", group: "Desk" },
  { path: "/orders", label: "Orders", icon: "exchange", group: "Desk" },
  { path: "/blotter", label: "Trade blotter", icon: "th-derived", group: "Desk" },
  { path: "/book", label: "Order book", icon: "layers", group: "Desk" },
  { path: "/strategies", label: "Strategies", icon: "layout-auto", group: "Intelligence" },
  {
    path: "/signals",
    label: "Signals and XAI",
    icon: "predictive-analysis",
    group: "Intelligence",
  },
  { path: "/backtesting", label: "Backtesting", icon: "history", group: "Intelligence" },
  { path: "/research", label: "Research", icon: "lab-test", group: "Intelligence" },
  { path: "/risk", label: "Risk", icon: "shield", group: "Controls" },
  { path: "/compliance", label: "Compliance", icon: "endorsed", group: "Controls" },
  { path: "/automation", label: "Automation", icon: "automatic-updates", group: "Controls" },
  { path: "/reconciliation", label: "Reconciliation", icon: "comparison", group: "Controls" },
  { path: "/audit", label: "Audit log", icon: "manual", group: "Controls" },
  { path: "/system", label: "System", icon: "pulse", group: "Controls" },
  { path: "/settings", label: "Settings", icon: "cog", group: "Controls" },
];

function useBadges(): Record<string, { text: string; intent: "warning" | "danger" | "none" }> {
  const orders = api.useQuery("get", "/orders", { params: { query: { limit: 100 } } });
  const automation = api.useQuery("get", "/systematic/automation");
  const drift = api.useQuery("get", "/drift/status");
  const holdings = api.useQuery("get", "/compliance/holdings");
  const status = api.useQuery("get", "/status", undefined, { refetchInterval: 60_000 });
  const open = (orders.data ?? []).filter((order) =>
    ["new", "accepted", "partially_filled", "held", "pending_new"].includes(order.status),
  ).length;
  const state = automation.data?.kill_state ?? "normal";
  const badges: Record<string, { text: string; intent: "warning" | "danger" | "none" }> = {};
  if (open) badges["/orders"] = { text: String(open), intent: "none" };
  if (state !== "normal")
    badges["/risk"] = { text: state, intent: state === "watch" ? "warning" : "danger" };
  const failing = (holdings.data ?? []).filter((item) => !item.screening.allowed).length;
  if (failing) badges["/compliance"] = { text: String(failing), intent: "danger" };
  const cut = (drift.data?.streams ?? []).filter((stream) => stream.until).length;
  if (cut) badges["/signals"] = { text: `${cut} cut`, intent: "warning" };
  const errors = (status.data?.checks ?? []).filter((check) => check.level === "error").length;
  if (errors) badges["/system"] = { text: String(errors), intent: "danger" };
  const ledger = api.useQuery("get", "/ledger/reconciliation", undefined, {
    refetchInterval: 60_000,
  });
  const differing = (ledger.data?.differences ?? []).filter((item) => item.kind === "quantity");
  if (differing.length)
    badges["/reconciliation"] = { text: String(differing.length), intent: "danger" };
  return badges;
}

export function Sidebar() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const badges = useBadges();
  const phone = usePhone();
  const visible = VIEWS.filter((item) => !phone || allowedOnPhone(item.path));
  return (
    <nav className="shell-side" aria-label="Views">
      {!phone ? (
        <div className="drawer-brand">
          <div className="drawer-identity">
            <span className="drawer-mark" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
                <path
                  d="M4 16.5L9.5 11L13.5 14.5L20 7.5"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M15.5 7.5H20V12"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
            <span className="drawer-wordmark">algotr</span>
          </div>
          <button
            type="button"
            className="drawer-search-tile"
            aria-label="Quick search"
            title="Quick search (Ctrl+K)"
            onClick={() => emit("palette")}
          >
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
              <circle cx="11" cy="11" r="6.5" stroke="currentColor" strokeWidth="2" />
              <path d="M16 16L20 20" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      ) : null}
      <Menu>
        {visible.map((item, index) => {
          const badge = badges[item.path];
          const prev = visible[index - 1];
          const showGroup = !phone && (!prev || prev.group !== item.group);
          return (
            <Fragment key={item.path}>
              {showGroup ? <MenuDivider className="drawer-section" title={item.group} /> : null}
              <MenuItem
                icon={item.icon}
                text={item.label}
                aria-label={item.label}
                htmlTitle={page(item.label)}
                active={item.path === "/" ? pathname === "/" : pathname.startsWith(item.path)}
                onClick={() => navigate(item.path)}
                labelElement={
                  badge ? (
                    <Tag minimal round intent={badge.intent === "none" ? undefined : badge.intent}>
                      {badge.text}
                    </Tag>
                  ) : undefined
                }
              />
            </Fragment>
          );
        })}
      </Menu>
    </nav>
  );
}
