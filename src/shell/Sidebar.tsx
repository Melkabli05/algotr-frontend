import { Drawer, Icon, Menu, MenuItem, Position, Tag } from "@blueprintjs/core";
import type { IconName } from "@blueprintjs/icons";
import { useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { api } from "../api/client";
import { useAutomationQuery, useOpenOrdersQuery, useSystemStatusQuery } from "../api/queries";
import { page } from "../glossary";
import { allowedOnPhone, usePhone } from "./mobile";
import { usePref } from "./prefs";

export interface NavItem {
  path: string;
  label: string;
  icon: IconName;
  group: "Desk" | "Operations" | "Settings";
}

export const VIEWS: NavItem[] = [
  { path: "/", label: "Dashboard", icon: "dashboard", group: "Desk" },
  { path: "/markets", label: "Markets", icon: "timeline-line-chart", group: "Desk" },
  { path: "/positions", label: "Positions", icon: "th-list", group: "Desk" },
  { path: "/orders", label: "Orders", icon: "exchange", group: "Desk" },
  { path: "/strategies", label: "Strategies", icon: "layout-auto", group: "Desk" },
  { path: "/risk", label: "Risk", icon: "shield", group: "Desk" },
  { path: "/blotter", label: "Trade blotter", icon: "th-derived", group: "Operations" },
  { path: "/book", label: "Order book", icon: "layers", group: "Operations" },
  {
    path: "/signals",
    label: "Signals and XAI",
    icon: "predictive-analysis",
    group: "Operations",
  },
  { path: "/backtesting", label: "Backtesting", icon: "history", group: "Operations" },
  { path: "/research", label: "Research", icon: "lab-test", group: "Operations" },
  { path: "/compliance", label: "Compliance", icon: "endorsed", group: "Operations" },
  { path: "/automation", label: "Automation", icon: "automatic-updates", group: "Operations" },
  { path: "/reconciliation", label: "Reconciliation", icon: "comparison", group: "Operations" },
  { path: "/audit", label: "Audit log", icon: "manual", group: "Operations" },
  { path: "/system", label: "System", icon: "pulse", group: "Operations" },
  { path: "/settings", label: "Settings", icon: "cog", group: "Settings" },
];

const MOBILE_PRIMARY = ["/", "/positions", "/markets", "/risk"];

export function routeTitle(pathname: string): string {
  if (pathname === "/" || pathname === "/dashboard") return "Dashboard";
  if (pathname === "/command-center") return "Command center";
  const matched = VIEWS.find((item) => item.path !== "/" && pathname.startsWith(item.path));
  return matched?.label ?? "Dashboard";
}

function isActivePath(itemPath: string, pathname: string): boolean {
  if (itemPath === "/") return pathname === "/" || pathname === "/dashboard";
  return pathname.startsWith(itemPath);
}

function useBadges(): Record<string, { text: string; intent: "warning" | "danger" | "none" }> {
  const orders = useOpenOrdersQuery();
  const automation = useAutomationQuery();
  const drift = api.useQuery("get", "/drift/status", undefined, {
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
  const holdings = api.useQuery("get", "/compliance/holdings", undefined, {
    staleTime: 30_000,
  });
  const status = useSystemStatusQuery();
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
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
  const differing = (ledger.data?.differences ?? []).filter((item) => item.kind === "quantity");
  if (differing.length)
    badges["/reconciliation"] = { text: String(differing.length), intent: "danger" };
  return badges;
}

export function Sidebar({
  collapsed,
  onToggleCollapse,
}: {
  collapsed: boolean;
  onToggleCollapse: () => void;
}) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const badges = useBadges();
  const phone = usePhone();
  const [moreOpen, setMoreOpen] = usePref("nav-more-open", false);
  const [sheetOpen, setSheetOpen] = useState(false);

  const primary = VIEWS.filter((item) => item.group === "Desk");
  const secondary = VIEWS.filter((item) => item.group === "Operations");
  const settings = VIEWS.find((item) => item.group === "Settings");

  const activeInSecondary = secondary.some((item) => isActivePath(item.path, pathname));
  const secondaryBadges = secondary.filter((item) => Boolean(badges[item.path])).length;
  const showSecondary = moreOpen || activeInSecondary;

  const renderItem = (item: NavItem) => {
    const badge = badges[item.path];
    const active = isActivePath(item.path, pathname);
    return (
      <MenuItem
        key={item.path}
        icon={item.icon}
        text={item.label}
        aria-label={item.label}
        aria-current={active ? "page" : undefined}
        htmlTitle={page(item.label) ?? item.label}
        active={active}
        onClick={() => {
          navigate(item.path);
          setSheetOpen(false);
        }}
        labelElement={
          badge ? (
            <Tag minimal round intent={badge.intent === "none" ? undefined : badge.intent}>
              {badge.text}
            </Tag>
          ) : undefined
        }
      />
    );
  };

  if (phone) {
    const phoneTabs = VIEWS.filter((item) => MOBILE_PRIMARY.includes(item.path));
    const phoneMore = VIEWS.filter(
      (item) => allowedOnPhone(item.path) && !MOBILE_PRIMARY.includes(item.path),
    );
    const inMore = phoneMore.some((item) => isActivePath(item.path, pathname));
    return (
      <>
        <nav className="m3-bottom-nav" aria-label="Primary navigation">
          {phoneTabs.map((item) => {
            const active = isActivePath(item.path, pathname);
            return (
              <button
                key={item.path}
                type="button"
                className={`m3-bottom-nav-item${active ? " is-active" : ""}`}
                aria-current={active ? "page" : undefined}
                onClick={() => navigate(item.path)}
              >
                <span className="m3-bottom-nav-pill">
                  <Icon icon={item.icon} size={18} />
                </span>
                <span>{item.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            className={`m3-bottom-nav-item${inMore || sheetOpen ? " is-active" : ""}`}
            aria-expanded={sheetOpen}
            onClick={() => setSheetOpen(true)}
          >
            <span className="m3-bottom-nav-pill">
              <Icon icon="more" size={18} />
            </span>
            <span>More</span>
          </button>
        </nav>
        <Drawer
          isOpen={sheetOpen}
          onClose={() => setSheetOpen(false)}
          position={Position.BOTTOM}
          size="65%"
          title="More views"
        >
          <div className="drawer-pad">
            <Menu>{phoneMore.map(renderItem)}</Menu>
          </div>
        </Drawer>
      </>
    );
  }

  return (
    <nav className="shell-side" aria-label="Views">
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
          className="drawer-search-tile drawer-collapse-btn"
          aria-label={collapsed ? "Expand navigation" : "Collapse navigation"}
          title={collapsed ? "Expand navigation" : "Collapse navigation"}
          onClick={onToggleCollapse}
        >
          <Icon icon={collapsed ? "menu-open" : "menu-closed"} size={16} />
        </button>
      </div>
      <Menu>{primary.map(renderItem)}</Menu>
      <button
        type="button"
        className="m3-nav-disclosure"
        aria-expanded={showSecondary}
        aria-label="Operations and controls"
        onClick={() => setMoreOpen((open) => !open)}
      >
        <span className="m3-nav-disclosure-label">
          Operations{secondaryBadges > 0 ? ` (${secondaryBadges})` : ""}
        </span>
        <Icon icon={showSecondary ? "chevron-up" : "chevron-down"} size={14} />
      </button>
      {showSecondary ? <Menu>{secondary.map(renderItem)}</Menu> : null}
      {settings ? (
        <div className="m3-nav-footer">
          <Menu>{renderItem(settings)}</Menu>
        </div>
      ) : null}
    </nav>
  );
}
