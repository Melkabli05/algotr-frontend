import { Icon, Menu, MenuItem, Tag } from "@blueprintjs/core";
import type { IconName } from "@blueprintjs/icons";
import { useLocation, useNavigate } from "react-router";
import { page } from "../glossary";
import { usePhone } from "./mobile";
import { useRouteBadges } from "./useRouteBadges";
import {
  ALL_TAB_ROUTES,
  activeTabForPath,
  rollupWorkspaceBadges,
  WORKSPACES,
  workspaceForPath,
} from "./workspaces";

export interface NavItem {
  path: string;
  label: string;
  icon: IconName;
  workspaceLabel: string;
  group: "Desk" | "Operations" | "Settings";
}

/**
 * Flat list of all views preserved for Command Palette search and keyboard shortcuts.
 */
export const VIEWS: NavItem[] = ALL_TAB_ROUTES.map((tab) => ({
  path: tab.path,
  label: tab.label,
  icon: tab.icon,
  workspaceLabel: tab.workspace.label,
  group:
    tab.path === "/settings" ? "Settings" : tab.workspace.id === "desk" ? "Desk" : "Operations",
}));

export function routeTitle(pathname: string): string {
  if (pathname === "/" || pathname === "/dashboard") return "Desk";
  if (pathname === "/command-center") return "Command Center";
  const workspace = workspaceForPath(pathname);
  const tab = activeTabForPath(workspace, pathname);
  return tab.label || workspace.label;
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
  const routeBadges = useRouteBadges();
  const workspaceBadges = rollupWorkspaceBadges(routeBadges);
  const activeWorkspace = workspaceForPath(pathname);
  const phone = usePhone();

  if (phone) {
    return (
      <nav className="m3-bottom-nav" aria-label="Primary navigation">
        {WORKSPACES.map((workspace) => {
          const active = activeWorkspace.id === workspace.id;
          const badge = workspaceBadges[workspace.id];
          const target = workspace.phoneDefaultPath ?? workspace.defaultPath;
          return (
            <button
              key={workspace.id}
              type="button"
              className={`m3-bottom-nav-item${active ? " is-active" : ""}`}
              style={{ minWidth: 44, minHeight: 44 }}
              aria-current={active ? "page" : undefined}
              aria-label={
                badge && badge.intent !== "none"
                  ? `${workspace.label} (${badge.text})`
                  : workspace.label
              }
              onClick={() => navigate(target)}
            >
              <span className="m3-bottom-nav-pill">
                <Icon icon={workspace.icon} size={18} aria-hidden="true" />
                {badge && badge.intent !== "none" ? (
                  <span
                    className={`m3-nav-dot${badge.intent === "danger" ? " is-danger" : " is-warn"}`}
                    aria-hidden="true"
                  />
                ) : null}
              </span>
              <span>{workspace.label}</span>
            </button>
          );
        })}
      </nav>
    );
  }

  const primaryWorkspaces = WORKSPACES.filter((w) => w.id !== "system");
  const systemWorkspace = WORKSPACES.find((w) => w.id === "system");

  const renderWorkspace = (workspace: (typeof WORKSPACES)[number]) => {
    const active = activeWorkspace.id === workspace.id;
    const badge = workspaceBadges[workspace.id];
    const activeTab = active ? activeTabForPath(workspace, pathname) : null;
    const labelText = badge ? `${workspace.label} (${badge.text})` : workspace.label;
    return (
      <MenuItem
        key={workspace.id}
        icon={workspace.icon}
        text={workspace.label}
        aria-label={activeTab ? `${labelText} — ${activeTab.label}` : labelText}
        aria-current={active ? "page" : undefined}
        htmlTitle={page(workspace.label) ?? workspace.label}
        active={active}
        onClick={() => navigate(workspace.defaultPath)}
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

  return (
    <nav className="shell-side" aria-label="Workspaces">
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
          aria-expanded={!collapsed}
          title={collapsed ? "Expand navigation" : "Collapse navigation"}
          onClick={onToggleCollapse}
        >
          <Icon icon={collapsed ? "menu-open" : "menu-closed"} size={16} aria-hidden="true" />
        </button>
      </div>
      <Menu>{primaryWorkspaces.map(renderWorkspace)}</Menu>
      {systemWorkspace ? (
        <div className="m3-nav-footer">
          <Menu>{renderWorkspace(systemWorkspace)}</Menu>
        </div>
      ) : null}
    </nav>
  );
}
