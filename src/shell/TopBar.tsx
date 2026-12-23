import { Button } from "@blueprintjs/core";
import { Alerts } from "./Alerts";
import { emit } from "./commands";
import { EnvChip } from "./EnvChip";
import { HealthStatus } from "./Footer";
import { KillSwitch } from "./KillSwitch";
import type { Theme } from "./theme";

interface Props {
  theme: Theme;
  toggleTheme: () => void;
}

export function TopBar({ theme, toggleTheme }: Props) {
  return (
    <header className="shell-top">
      <span role="status">
        <EnvChip large />
      </span>
      <div className="top-spacer" />
      <HealthStatus />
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
