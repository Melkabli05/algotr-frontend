import type { IconName } from "@blueprintjs/icons";

export type WorkspaceId = "desk" | "trade" | "strategies" | "safety" | "system";

export interface WorkspaceTab {
  path: string;
  label: string;
  icon: IconName;
  match?: (pathname: string) => boolean;
}

export interface WorkspaceDef {
  id: WorkspaceId;
  label: string;
  icon: IconName;
  defaultPath: string;
  phoneDefaultPath?: string;
  tabs: WorkspaceTab[];
}

export interface BadgeState {
  text: string;
  intent: "warning" | "danger" | "none";
}

export interface BreadcrumbItem {
  label: string;
  to?: string;
}

export const WORKSPACES: WorkspaceDef[] = [
  {
    id: "desk",
    label: "Desk",
    icon: "dashboard",
    defaultPath: "/",
    tabs: [
      {
        path: "/",
        label: "Overview",
        icon: "dashboard",
        match: (p) => p === "/" || p === "/dashboard",
      },
      {
        path: "/command-center",
        label: "Command Center",
        icon: "control",
      },
    ],
  },
  {
    id: "trade",
    label: "Trade",
    icon: "exchange",
    defaultPath: "/positions",
    tabs: [
      { path: "/positions", label: "Positions", icon: "th-list" },
      { path: "/orders", label: "Orders", icon: "exchange" },
      { path: "/blotter", label: "Blotter", icon: "th-derived" },
      { path: "/markets", label: "Markets", icon: "timeline-line-chart" },
      { path: "/book", label: "Order book", icon: "layers" },
    ],
  },
  {
    id: "strategies",
    label: "Strategies",
    icon: "layout-auto",
    defaultPath: "/strategies",
    phoneDefaultPath: "/signals",
    tabs: [
      {
        path: "/strategies",
        label: "Strategies",
        icon: "layout-auto",
        match: (p) => p === "/strategies" || p.startsWith("/strategies/"),
      },
      { path: "/automation", label: "Automation", icon: "automatic-updates" },
      { path: "/signals", label: "Signals & XAI", icon: "predictive-analysis" },
      { path: "/backtesting", label: "Backtesting", icon: "history" },
      { path: "/research", label: "Research", icon: "lab-test" },
    ],
  },
  {
    id: "safety",
    label: "Safety",
    icon: "shield",
    defaultPath: "/risk",
    tabs: [
      { path: "/risk", label: "Risk", icon: "shield" },
      { path: "/compliance", label: "Compliance", icon: "endorsed" },
      { path: "/reconciliation", label: "Reconciliation", icon: "comparison" },
      { path: "/audit", label: "Audit log", icon: "manual" },
    ],
  },
  {
    id: "system",
    label: "System",
    icon: "cog",
    defaultPath: "/system",
    tabs: [
      { path: "/system", label: "Health", icon: "pulse" },
      { path: "/settings", label: "Settings", icon: "cog" },
    ],
  },
];

export const ALL_TAB_ROUTES: (WorkspaceTab & { workspace: WorkspaceDef })[] = WORKSPACES.flatMap(
  (workspace) => workspace.tabs.map((tab) => ({ ...tab, workspace })),
);

export function tabMatches(tab: WorkspaceTab, pathname: string): boolean {
  if (tab.match) return tab.match(pathname);
  return tab.path === "/" ? pathname === "/" : pathname.startsWith(tab.path);
}

export function workspaceForPath(pathname: string): WorkspaceDef {
  for (const workspace of WORKSPACES) {
    if (workspace.tabs.some((tab) => tabMatches(tab, pathname))) {
      return workspace;
    }
  }
  return WORKSPACES[0] as WorkspaceDef;
}

export function activeTabForPath(workspace: WorkspaceDef, pathname: string): WorkspaceTab {
  return (
    workspace.tabs.find((tab) => tabMatches(tab, pathname)) ?? (workspace.tabs[0] as WorkspaceTab)
  );
}

/**
 * Builds structured breadcrumbs (Workspace -> Tab -> optional nested detail)
 * for PageHeader navigation without duplicating identical Workspace/Tab labels.
 */
export function breadcrumbsForPath(pathname: string): BreadcrumbItem[] {
  const cleanPath = pathname.split("?")[0] || "/";
  const workspace = workspaceForPath(cleanPath);
  const tab = activeTabForPath(workspace, cleanPath);

  let detailLabel: string | null = null;
  if (cleanPath.startsWith("/strategies/")) {
    const rawName = cleanPath.slice("/strategies/".length).split("/")[0] ?? "";
    if (rawName) {
      try {
        detailLabel = decodeURIComponent(rawName);
      } catch {
        detailLabel = rawName;
      }
    }
  }

  const crumbs: BreadcrumbItem[] = [
    {
      label: workspace.label,
      to: tab.label !== workspace.label || detailLabel ? workspace.defaultPath : undefined,
    },
  ];

  if (tab.label !== workspace.label) {
    crumbs.push({
      label: tab.label,
      to: detailLabel ? tab.path : undefined,
    });
  }

  if (detailLabel) {
    crumbs.push({ label: detailLabel });
  }

  return crumbs;
}

const INTENT_RANK: Record<BadgeState["intent"], number> = {
  none: 0,
  warning: 1,
  danger: 2,
};

/**
 * Rolls up per-tab badges onto their parent workspace so the 5-item sidebar surfaces
 * the highest-severity signal without cluttering navigation.
 */
export function rollupWorkspaceBadges(
  routeBadges: Record<string, BadgeState>,
): Partial<Record<WorkspaceId, BadgeState>> {
  const result: Partial<Record<WorkspaceId, BadgeState>> = {};
  for (const workspace of WORKSPACES) {
    const matched: BadgeState[] = [];
    for (const tab of workspace.tabs) {
      const badge = routeBadges[tab.path];
      if (badge) matched.push(badge);
    }
    matched.sort((a, b) => INTENT_RANK[b.intent] - INTENT_RANK[a.intent]);
    const top = matched[0];
    if (!top) continue;
    if (matched.length === 1) {
      result[workspace.id] = top;
    } else {
      const alertCount = matched.filter((b) => b.intent !== "none").length;
      result[workspace.id] = {
        text: alertCount > 0 ? String(alertCount) : top.text,
        intent: top.intent,
      };
    }
  }
  return result;
}
