import {
  Button,
  ButtonGroup,
  Menu,
  MenuDivider,
  MenuItem,
  PopoverNext,
  Switch,
  Tag,
} from "@blueprintjs/core";
import { useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { Alerts } from "./Alerts";
import { emit } from "./commands";
import { PRIMARY_DENSITIES, useDensity } from "./density";
import { EnvChip } from "./EnvChip";
import { HealthStatus } from "./Footer";
import { KillSwitch } from "./KillSwitch";
import { usePhone } from "./mobile";
import {
  prefersOsReducedMotion,
  setTimezone,
  useReducedMotion,
  useTimezone,
  ZONES,
  type Zone,
} from "./prefs";
import { type Theme, useThemeControl } from "./theme";
import { useRouteBadges } from "./useRouteBadges";
import {
  activeTabForPath,
  rollupWorkspaceBadges,
  WORKSPACES,
  workspaceForPath,
} from "./workspaces";

interface Props {
  theme?: Theme;
  toggleTheme?: () => void;
  onOpenCopilot: () => void;
}

const ZONE_LABELS: Record<Zone, string> = {
  local: "Local",
  UTC: "UTC",
  "America/New_York": "New York",
};

export function TopBar({ theme: propTheme, onOpenCopilot }: Props) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const phone = usePhone();
  const [ctxTheme, setTheme] = useThemeControl();
  const theme = propTheme ?? ctxTheme;
  const [density, setDensity] = useDensity();
  const [reducedMotion, setReducedMotion] = useReducedMotion();
  const zone = useTimezone();
  const osReducedMotion = prefersOsReducedMotion();
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);

  const routeBadges = useRouteBadges();
  const workspaceBadges = rollupWorkspaceBadges(routeBadges);
  const workspace = workspaceForPath(pathname);
  const tab = activeTabForPath(workspace, pathname);
  const contextLabel =
    workspace.tabs.length > 1 && tab.label !== workspace.label
      ? `${workspace.label} · ${tab.label}`
      : workspace.label;

  return (
    <header className="shell-top">
      <span role="status">
        <EnvChip large />
      </span>
      <PopoverNext
        isOpen={switcherOpen}
        onInteraction={setSwitcherOpen}
        placement="bottom-start"
        content={
          <Menu aria-label="Switch workspace">
            <MenuDivider title="Workspaces" />
            {WORKSPACES.map((ws) => {
              const isCurrent = ws.id === workspace.id;
              const badge = workspaceBadges[ws.id];
              const target = phone ? (ws.phoneDefaultPath ?? ws.defaultPath) : ws.defaultPath;
              return (
                <MenuItem
                  key={ws.id}
                  icon={ws.icon}
                  text={ws.label}
                  active={isCurrent}
                  aria-current={isCurrent ? "page" : undefined}
                  labelElement={
                    badge ? (
                      <Tag
                        minimal
                        round
                        intent={badge.intent === "none" ? undefined : badge.intent}
                      >
                        {badge.text}
                      </Tag>
                    ) : isCurrent ? (
                      <Tag minimal round intent="primary">
                        Active
                      </Tag>
                    ) : undefined
                  }
                  onClick={() => {
                    setSwitcherOpen(false);
                    navigate(target);
                  }}
                />
              );
            })}
          </Menu>
        }
      >
        <Button
          minimal
          icon="grid-view"
          rightIcon={phone ? undefined : "caret-down"}
          text={phone ? undefined : workspace.label}
          style={{ minWidth: 44, minHeight: 44 }}
          aria-label={`Switch workspace (current: ${workspace.label})`}
          title="Switch workspace"
        />
      </PopoverNext>
      <span className="top-workspace-title">{contextLabel}</span>
      <div className="top-spacer" />
      <HealthStatus />
      <Alerts />
      <Button
        minimal
        icon="chat"
        style={{ minWidth: 44, minHeight: 44 }}
        aria-label="Evidence Copilot"
        title="Evidence Copilot (grounded Q&A)"
        onClick={onOpenCopilot}
      />
      <Button
        minimal
        icon="search"
        style={{ minWidth: 44, minHeight: 44 }}
        aria-label="Search & command palette (Ctrl+K)"
        title="Search & command palette (Ctrl+K)"
        onClick={() => emit("palette")}
      />
      <PopoverNext
        isOpen={prefsOpen}
        onInteraction={setPrefsOpen}
        placement="bottom-end"
        content={
          <div className="stack-sm" style={{ padding: 14, width: 292 }}>
            <div className="panel-head">
              <strong style={{ fontSize: 13 }}>Quick preferences</strong>
              <Button
                minimal
                small
                icon="cog"
                rightIcon="arrow-right"
                onClick={() => {
                  setPrefsOpen(false);
                  navigate("/settings?tab=general");
                }}
              >
                Settings
              </Button>
            </div>
            <div className="stack-xs">
              <span className="figure-label">Theme</span>
              <ButtonGroup fill>
                <Button
                  small
                  icon="lightbulb"
                  active={theme === "light"}
                  aria-pressed={theme === "light"}
                  onClick={() => setTheme("light")}
                >
                  Light
                </Button>
                <Button
                  small
                  icon="moon"
                  active={theme === "dark"}
                  aria-pressed={theme === "dark"}
                  onClick={() => setTheme("dark")}
                >
                  Dark
                </Button>
              </ButtonGroup>
            </div>
            <div className="stack-xs">
              <span className="figure-label">Density</span>
              <ButtonGroup fill>
                {PRIMARY_DENSITIES.map((option) => (
                  <Button
                    key={option.id}
                    small
                    active={density === option.id}
                    aria-pressed={density === option.id}
                    title={option.description}
                    onClick={() => setDensity(option.id)}
                  >
                    {option.label}
                  </Button>
                ))}
              </ButtonGroup>
            </div>
            <div className="stack-xs">
              <span className="figure-label">Timezone</span>
              <ButtonGroup fill>
                {ZONES.map((z) => (
                  <Button
                    key={z}
                    small
                    active={zone === z}
                    aria-pressed={zone === z}
                    onClick={() => setTimezone(z)}
                  >
                    {ZONE_LABELS[z]}
                  </Button>
                ))}
              </ButtonGroup>
            </div>
            <Switch
              className="m-0"
              checked={reducedMotion}
              label="Reduce motion"
              onChange={(event) => setReducedMotion(event.currentTarget.checked)}
            />
            {osReducedMotion ? (
              <span className="muted" style={{ fontSize: 11.5 }}>
                OS prefers-reduced-motion is enabled.
              </span>
            ) : null}
          </div>
        }
      >
        <Button
          minimal
          icon="settings"
          style={{ minWidth: 44, minHeight: 44 }}
          aria-label="Quick preferences"
          title="Theme, density, reduced motion & timezone"
        />
      </PopoverNext>
      <KillSwitch />
    </header>
  );
}
