export interface AutopilotStrategyInput {
  name: string;
  active: boolean;
  streak: number;
}

export interface AutopilotLifecycleInput {
  name: string;
  stage: string;
  awaiting_approval?: boolean;
}

export interface AutopilotSummaryInput {
  mode?: string | null;
  halted?: string | null;
  killState?: string | null;
  paused?: string[] | null;
  strategies?: AutopilotStrategyInput[];
  ensembleActive?: boolean;
  lifecycle?: AutopilotLifecycleInput[];
  openBreakersCount?: number;
}

export interface AutopilotSummary {
  modeLabel: string;
  tone: "ok" | "warn" | "error" | "neutral";
  activeCount: number;
  pausedCount: number;
  totalStrategies: number;
  awaitingApprovalCount: number;
  awaitingApprovalNames: string[];
  openBreakersCount: number;
  stageCounts: Record<string, number>;
}

/**
 * Summarizes automation state across rule strategies, RL ensemble, lifecycle approvals,
 * and circuit breakers into one cohesive control strip for Desk and Strategies.
 */
export function summarizeAutopilot(input: AutopilotSummaryInput): AutopilotSummary {
  const pausedSet = new Set(input.paused ?? []);
  const strategies = input.strategies ?? [];

  const activeRuleCount = strategies.filter((s) => s.active && !pausedSet.has(s.name)).length;
  const activeCount = activeRuleCount + (input.ensembleActive ? 1 : 0);
  const pausedCount = strategies.filter((s) => pausedSet.has(s.name)).length;
  const totalStrategies = strategies.length + (input.ensembleActive != null ? 1 : 0);

  const lifecycle = input.lifecycle ?? [];
  const awaiting = lifecycle.filter((item) => Boolean(item.awaiting_approval));
  const stageCounts: Record<string, number> = {};
  for (const item of lifecycle) {
    stageCounts[item.stage] = (stageCounts[item.stage] ?? 0) + 1;
  }

  const openBreakersCount = input.openBreakersCount ?? 0;

  let modeLabel: string;
  let tone: AutopilotSummary["tone"];
  if (input.halted) {
    modeLabel = "Halted";
    tone = "error";
  } else if (input.killState === "defensive" || input.killState === "flatten") {
    modeLabel = input.killState === "flatten" ? "Flattening" : "Sells only";
    tone = "error";
  } else if (openBreakersCount > 0 || input.killState === "watch" || input.killState === "reduce") {
    modeLabel = input.mode === "paper" ? "Paper (guarded)" : "Guarded";
    tone = "warn";
  } else if (input.mode === "paper") {
    modeLabel = "Paper autopilot";
    tone = "neutral";
  } else if (input.mode === "dry-run") {
    modeLabel = "Dry run";
    tone = "neutral";
  } else if (input.mode === "off") {
    modeLabel = "Manual only";
    tone = "neutral";
  } else {
    modeLabel = "Offline";
    tone = "neutral";
  }

  return {
    modeLabel,
    tone,
    activeCount,
    pausedCount,
    totalStrategies,
    awaitingApprovalCount: awaiting.length,
    awaitingApprovalNames: awaiting.map((item) => item.name),
    openBreakersCount,
    stageCounts,
  };
}
