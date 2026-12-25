import { Icon, type IconName } from "@blueprintjs/core";
import { useEnv } from "./env";

const ENV_META: Record<
  "paper" | "live" | "unknown",
  { icon: IconName; label: string; title: string; className: string }
> = {
  paper: {
    icon: "lab-test",
    label: "PAPER",
    title: "Paper trading environment (simulated broker account)",
    className: "env-paper",
  },
  live: {
    icon: "lock",
    label: "LIVE",
    title: "Live brokerage account — real capital",
    className: "env-live",
  },
  unknown: {
    icon: "help",
    label: "ACCOUNT UNKNOWN",
    title: "Account mode unavailable — verify System health",
    className: "env-live",
  },
};

export function EnvChip({ large = false }: { large?: boolean }) {
  const env = useEnv();
  const meta = ENV_META[env];
  return (
    <span className={`env ${meta.className} ${large ? "" : "env-small"}`} title={meta.title}>
      <Icon icon={meta.icon} size={large ? 12 : 10} className="env-lock-icon" aria-hidden="true" />
      <span className="sr-only">Environment: </span>
      <span>{meta.label}</span>
    </span>
  );
}

export const ENV_COLUMN = {
  headerName: "Env",
  colId: "env",
  width: 90,
  minWidth: 80,
  sortable: false,
  cellRenderer: () => <EnvChip />,
};
