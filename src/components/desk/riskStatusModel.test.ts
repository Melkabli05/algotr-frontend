import { describe, expect, it } from "vitest";
import {
  buildRiskMeters,
  resolveKillBanner,
  summarizeStrategies,
  summarizeSystemChecks,
} from "./riskStatusModel";

describe("riskStatusModel", () => {
  it("computes risk meter ratios and warning/critical tones accurately", () => {
    const meters = buildRiskMeters({
      equity: 100_000,
      invested: 51_500,
      dayPl: -1_800,
      lastEquity: 100_000,
      dailyLossLimit: 0.03,
      drawdown: 0.14,
      maxDrawdown: 0.15,
    });

    expect(meters).toHaveLength(3);

    const [dailyLoss, drawdown, gross] = meters;
    expect(dailyLoss?.id).toBe("daily-loss");
    expect(dailyLoss?.value).toBeCloseTo(0.018, 6);
    expect(dailyLoss?.ratio).toBeCloseTo(0.6, 6);
    expect(dailyLoss?.tone).toBe("warn");

    expect(drawdown?.id).toBe("drawdown");
    expect(drawdown?.tone).toBe("critical");

    expect(gross?.id).toBe("gross-exposure");
    expect(gross?.value).toBeCloseTo(0.515, 6);
    expect(gross?.tone).toBe("warn");
  });

  it("handles positive day P&L and zero equity safely", () => {
    const meters = buildRiskMeters({
      equity: 0,
      invested: 0,
      dayPl: 500,
      lastEquity: 50_000,
    });

    expect(meters[0]?.value).toBe(0);
    expect(meters[0]?.tone).toBe("ok");
    expect(meters[2]?.value).toBe(0);
    expect(meters[2]?.tone).toBe("ok");
  });

  it("surfaces errors before warnings and separates healthy system checks", () => {
    const summary = summarizeSystemChecks(
      [
        { name: "Autopilot", level: "ok", detail: "Off" },
        { name: "Scanner", level: "warn", detail: "HLAL: no file" },
        { name: "Ledger", level: "ok", detail: "1389 activities" },
        { name: "Broker", level: "error", detail: "Connection lost" },
        { name: "Drift", level: "warn", detail: "Sized down: ai-a2c" },
      ],
      false,
      false,
    );

    expect(summary.total).toBe(5);
    expect(summary.okCount).toBe(2);
    expect(summary.warnCount).toBe(2);
    expect(summary.errorCount).toBe(1);
    expect(summary.issueCount).toBe(3);
    expect(summary.intent).toBe("danger");
    expect(summary.label).toBe("1 error · 2 warnings");
    expect(summary.issues.map((c) => c.name)).toEqual(["Broker", "Scanner", "Drift"]);
    expect(summary.healthy).toHaveLength(2);
  });

  it("shows concise status labels for healthy, offline, and loading checks", () => {
    const healthy = summarizeSystemChecks(
      [
        { name: "Audit log", level: "ok", detail: "179 entries" },
        { name: "Ledger", level: "ok", detail: "Matches Alpaca" },
      ],
      false,
      false,
    );
    expect(healthy.intent).toBe("success");
    expect(healthy.label).toBe("2 OK");
    expect(healthy.issueCount).toBe(0);

    const offline = summarizeSystemChecks(undefined, false, true);
    expect(offline.intent).toBe("danger");
    expect(offline.label).toBe("Offline");

    const loading = summarizeSystemChecks(undefined, true, false);
    expect(loading.intent).toBe("none");
    expect(loading.label).toBe("Checking…");
  });

  it("summarizes 0 running, active strategies, review counts, and ensemble", () => {
    const empty = summarizeStrategies([], false);
    expect(empty.runningCount).toBe(0);
    expect(empty.label).toBe("0 running");

    const active = summarizeStrategies(
      [
        {
          active: true,
          spec: { name: "halal-rot", title: "Halal Rotation" },
          research: { checks: [{ passed: true }, { passed: true }] },
        },
        {
          active: true,
          spec: { name: "momentum", title: "Momentum" },
          research: { checks: [{ passed: true }, { passed: false }] },
        },
        {
          active: false,
          spec: { name: "idle", title: "Idle" },
        },
      ],
      true,
    );

    expect(active.runningCount).toBe(2);
    expect(active.reviewCount).toBe(1);
    expect(active.ensembleActive).toBe(true);
    expect(active.label).toBe("2 + ensemble");
  });

  it("suppresses kill switch banner on normal state and elevates on reduce or halt", () => {
    expect(resolveKillBanner("normal", null).elevated).toBe(false);
    expect(resolveKillBanner(undefined, null).elevated).toBe(false);

    const reduce = resolveKillBanner("reduce", null);
    expect(reduce.elevated).toBe(true);
    expect(reduce.intent).toBe("warning");
    expect(reduce.label).toBe("Kill switch: Reduce");

    const halted = resolveKillBanner("normal", "Daily loss limit reached");
    expect(halted.elevated).toBe(true);
    expect(halted.intent).toBe("danger");
    expect(halted.detail).toBe("Daily loss limit reached");
  });
});
