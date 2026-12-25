import { Icon, Tag } from "@blueprintjs/core";
import { type KeyboardEvent, useRef } from "react";
import { useLocation, useNavigate } from "react-router";
import { allowedOnPhone, usePhone } from "../shell/mobile";
import { useRouteBadges } from "../shell/useRouteBadges";
import { activeTabForPath, workspaceForPath } from "../shell/workspaces";

/**
 * M3 Primary Tabs rendered at the top of multi-tab workspaces (Desk, Trade, Strategies, Safety, System).
 * Implements WAI-ARIA tablist/tab semantics with roving arrow-key navigation.
 */
export function WorkspaceTabs() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const phone = usePhone();
  const badges = useRouteBadges();
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const workspace = workspaceForPath(pathname);
  const visibleTabs = phone
    ? workspace.tabs.filter((tab) => allowedOnPhone(tab.path))
    : workspace.tabs;

  if (visibleTabs.length <= 1) return null;

  const active = activeTabForPath(workspace, pathname);

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % visibleTabs.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + visibleTabs.length) % visibleTabs.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = visibleTabs.length - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    const targetTab = visibleTabs[nextIndex];
    if (!targetTab) return;
    tabRefs.current[nextIndex]?.focus();
    navigate(targetTab.path);
  };

  return (
    <nav className="workspace-tabs-bar" aria-label={`${workspace.label} sections`}>
      <div className="workspace-tabs-list" role="tablist" aria-label={`${workspace.label} tabs`}>
        {visibleTabs.map((tab, index) => {
          const isSelected = active.path === tab.path;
          const badge = badges[tab.path];
          return (
            <button
              key={tab.path}
              ref={(el) => {
                tabRefs.current[index] = el;
              }}
              type="button"
              role="tab"
              aria-selected={isSelected}
              tabIndex={isSelected ? 0 : -1}
              className={`workspace-tab${isSelected ? " is-selected" : ""}`}
              onClick={() => navigate(tab.path)}
              onKeyDown={(event) => handleKeyDown(event, index)}
            >
              <Icon icon={tab.icon} size={14} className="workspace-tab-icon" aria-hidden="true" />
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
