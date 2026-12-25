export type CheckLevel = "ok" | "warn" | "error";

export interface RawSystemCheck {
  name: string;
  level: string;
  detail: string;
}

export interface NormalizedSystemCheck {
  name: string;
  level: CheckLevel;
  detail: string;
}

export interface RiskMeterItem {
  id: "daily-loss" | "drawdown" | "gross-exposure";
  label: string;
  value: number;
  limit: number;
  ratio: number;
  tone: "ok" | "warn" | "critical";
}

export interface SystemHealthSummary {
  total: number;
  okCount: number;
  warnCount: number;
  errorCount: number;
  issueCount: number;
  intent: "none" | "success" | "warning" | "danger";
  label: string;
  issues: NormalizedSystemCheck[];
  healthy: NormalizedSystemCheck[];
}

export interface RunningStrategyItem {
  name: string;
  title: string;
  passed: boolean;
}

export interface StrategiesSummary {
  runningCount: number;
  reviewCount: number;
  ensembleActive: boolean;
  label: string;
  items: RunningStrategyItem[];
}

export interface KillBannerState {
  elevated: boolean;
  label: string;
  detail: string | null;
  intent: "none" | "warning" | "danger";
}

export function normalizeCheckLevel(level: string): CheckLevel {
  const clean = level.trim().toLowerCase();
  if (clean === "ok" || clean === "pass" || clean === "healthy") return "ok";
  if (clean === "warn" || clean === "warning" || clean === "degraded") return "warn";
  return "error";
}

export function buildRiskMeters(input: {
  equity: number;
  invested: number;
  dayPl: number;
  lastEquity: number;
  dailyLossLimit?: number | null;
  drawdown?: number | null;
  maxDrawdown?: number | null;
}): RiskMeterItem[] {
  const dailyLossLimit =
    input.dailyLossLimit && input.dailyLossLimit > 0 ? input.dailyLossLimit : 0.03;
  const maxDrawdown = input.maxDrawdown && input.maxDrawdown > 0 ? input.maxDrawdown : 0.15;
  const dailyLoss = input.lastEquity > 0 ? Math.max(0, -input.dayPl / input.lastEquity) : 0;
  const drawdown = Math.max(0, input.drawdown ?? 0);
  const grossExposure = input.equity > 0 ? Math.max(0, input.invested / input.equity) : 0;

  const toItem = (
    id: RiskMeterItem["id"],
    label: string,
    value: number,
    limit: number,
  ): RiskMeterItem => {
    const rawRatio = limit > 0 ? Math.max(0, value) / limit : 0;
    const ratio = Math.min(rawRatio, 1);
    const tone: RiskMeterItem["tone"] =
      rawRatio >= 0.9 ? "critical" : rawRatio >= 0.5 ? "warn" : "ok";
    return { id, label, value, limit, ratio, tone };
  };

  return [
    toItem("daily-loss", "Daily loss", dailyLoss, dailyLossLimit),
    toItem("drawdown", "Drawdown", drawdown, maxDrawdown),
    toItem("gross-exposure", "Gross exposure", grossExposure, 1),
  ];
}

export function summarizeSystemChecks(
  checks: readonly RawSystemCheck[] | undefined | null,
  loading: boolean,
  isError: boolean,
): SystemHealthSummary {
  if (isError && (!checks || checks.length === 0)) {
    return {
      total: 0,
      okCount: 0,
      warnCount: 0,
      errorCount: 1,
      issueCount: 1,
      intent: "danger",
      label: "Offline",
      issues: [],
      healthy: [],
    };
  }
  if (loading && (!checks || checks.length === 0)) {
    return {
      total: 0,
      okCount: 0,
      warnCount: 0,
      errorCount: 0,
      issueCount: 0,
      intent: "none",
      label: "Checking…",
      issues: [],
      healthy: [],
    };
  }

  const normalized: NormalizedSystemCheck[] = (checks ?? []).map((check) => ({
    name: check.name,
    level: normalizeCheckLevel(check.level),
    detail: check.detail,
  }));

  const errors = normalized.filter((c) => c.level === "error");
  const warnings = normalized.filter((c) => c.level === "warn");
  const healthy = normalized.filter((c) => c.level === "ok");
  const issues = [...errors, ...warnings];
  const issueCount = issues.length;

  let intent: SystemHealthSummary["intent"] = "none";
  let label = "No checks";

  if (normalized.length > 0) {
    if (errors.length > 0) {
      intent = "danger";
      const parts = [`${errors.length} ${errors.length === 1 ? "error" : "errors"}`];
      if (warnings.length > 0) {
        parts.push(`${warnings.length} ${warnings.length === 1 ? "warning" : "warnings"}`);
      }
      label = parts.join(" · ");
    } else if (warnings.length > 0) {
      intent = "warning";
      label = `${warnings.length} ${warnings.length === 1 ? "warning" : "warnings"}`;
    } else {
      intent = "success";
      label = `${healthy.length} OK`;
    }
  }

  return {
    total: normalized.length,
    okCount: healthy.length,
    warnCount: warnings.length,
    errorCount: errors.length,
    issueCount,
    intent,
    label,
    issues,
    healthy,
  };
}

export function summarizeStrategies(
  strategies:
    | readonly {
        active?: boolean;
        spec: { name: string; title: string };
        research?: { checks?: readonly { passed: boolean }[] } | null;
      }[]
    | undefined
    | null,
  ensembleActive: boolean | undefined,
): StrategiesSummary {
  const running = (strategies ?? [])
    .filter((item) => Boolean(item.active))
    .map((item) => ({
      name: item.spec.name,
      title: item.spec.title,
      passed: item.research?.checks ? item.research.checks.every((check) => check.passed) : false,
    }));

  const reviewCount = running.filter((item) => !item.passed).length;
  const ensemble = Boolean(ensembleActive);
  const totalActive = running.length + (ensemble ? 1 : 0);

  let label = "0 running";
  if (totalActive > 0) {
    if (running.length > 0 && ensemble) {
      label = `${running.length} + ensemble`;
    } else if (ensemble) {
      label = "Ensemble active";
    } else {
      label = `${running.length} running`;
    }
  }

  return {
    runningCount: running.length,
    reviewCount,
    ensembleActive: ensemble,
    label,
    items: running,
  };
}

export function resolveKillBanner(
  killState: string | undefined | null,
  halted: string | undefined | null,
): KillBannerState {
  if (halted) {
    return {
      elevated: true,
      label: "Kill switch halted",
      detail: halted,
      intent: "danger",
    };
  }
  const clean = killState?.trim().toLowerCase();
  if (!clean || clean === "normal") {
    return {
      elevated: false,
      label: "Normal",
      detail: null,
      intent: "none",
    };
  }
  const severe = clean === "flatten" || clean === "halted" || clean === "critical";
  const titled = clean.charAt(0).toUpperCase() + clean.slice(1);
  return {
    elevated: true,
    label: `Kill switch: ${titled}`,
    detail: null,
    intent: severe ? "danger" : "warning",
  };
}
