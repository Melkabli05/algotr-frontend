import { Icon, Tag } from "@blueprintjs/core";
import { useLocation, useNavigate } from "react-router";
import { allowedOnPhone, usePhone } from "../shell/mobile";
import { useRouteBadges } from "../shell/useRouteBadges";
import { activeTabForPath, workspaceForPath } from "../shell/workspaces";

/**
 * M3 Primary Tabs rendered at the top of multi-tab workspaces (Trade, Strategies, Safety, System).
 * Desk has a single Overview view so no redundant tab strip is shown there.
 */
export function WorkspaceTabs() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const phone = usePhone();
  const badges = useRouteBadges();

  const workspace = workspaceForPath(pathname);
  const visibleTabs = phone
    ? workspace.tabs.filter((tab) => allowedOnPhone(tab.path))
    : workspace.tabs;

  if (visibleTabs.length <= 1) return null;

  const active = activeTabForPath(workspace, pathname);

  return (
    <nav className="workspace-tabs-bar" aria-label={`${workspace.label} sections`}>
      <div className="workspace-tabs-list" role="tablist" aria-label={`${workspace.label} tabs`}>
        {visibleTabs.map((tab) => {
          const isSelected = active.path === tab.path;
          const badge = badges[tab.path];
          return (
            <button
              key={tab.path}
              type="button"
              role="tab"
              aria-selected={isSelected}
              className={`workspace-tab${isSelected ? " is-selected" : ""}`}
              onClick={() => navigate(tab.path)}
            >
              <Icon icon={tab.icon} size={14} className="workspace-tab-icon" />
              <span>{tab.label}</span>
              {badge ? (
                <Tag
                  minimal
                  round
                  intent={badge.intent === "none" ? undefined : badge.intent}
                  className="workspace-tab-badge"
                >
                  {badge.text}
                </Tag>
              ) : null}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
