import { Button } from "@blueprintjs/core";
import { useLocation } from "react-router";
import { Alerts } from "./Alerts";
import { emit } from "./commands";
import { EnvChip } from "./EnvChip";
import { HealthStatus } from "./Footer";
import { KillSwitch } from "./KillSwitch";
import type { Theme } from "./theme";
import { activeTabForPath, workspaceForPath } from "./workspaces";

interface Props {
  theme: Theme;
  toggleTheme: () => void;
  onOpenCopilot: () => void;
}

export function TopBar({ theme, toggleTheme, onOpenCopilot }: Props) {
  const { pathname } = useLocation();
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
      <span className="top-workspace-title">{contextLabel}</span>
      <div className="top-spacer" />
      <HealthStatus />
      <Button
        minimal
        icon="chat"
        aria-label="Evidence Copilot"
        title="Evidence Copilot (grounded Q&A)"
        onClick={onOpenCopilot}
      />
      <Button
        minimal
        icon="search"
        aria-label="Command palette"
        title="Search & commands (Ctrl+K)"
        onClick={() => emit("palette")}
      />
      <KillSwitch />
      <Alerts />
      <Button
        minimal
        icon={theme === "dark" ? "lightbulb" : "moon"}
        aria-label={theme === "dark" ? "Light theme" : "Dark theme"}
        title={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
        onClick={toggleTheme}
      />
    </header>
  );
}
