import { buildActionItems } from "../components/desk/actionInboxModel";
import { computeMaxBuySize, sharesFromDollars, sharesFromEquityPct } from "../forms/sizing";
import {
  ALL_TAB_ROUTES,
  activeTabForPath,
  rollupWorkspaceBadges,
  WORKSPACES,
  workspaceForPath,
} from "../shell/workspaces";

describe("5-workspace navigation model", () => {
  it("organizes all routes into 5 cohesive workspaces", () => {
    expect(WORKSPACES.map((w) => w.id)).toEqual([
      "desk",
      "trade",
      "strategies",
      "safety",
      "system",
    ]);
    expect(ALL_TAB_ROUTES.length).toBe(17);
  });

  it("resolves workspace and active tab for top-level, nested, and alias routes", () => {
    expect(workspaceForPath("/").id).toBe("desk");
    expect(workspaceForPath("/dashboard").id).toBe("desk");
    expect(workspaceForPath("/command-center").id).toBe("desk");

    const trade = workspaceForPath("/orders");
    expect(trade.id).toBe("trade");
    expect(activeTabForPath(trade, "/orders").label).toBe("Orders");

    const strategies = workspaceForPath("/strategies/momentum-v1");
    expect(strategies.id).toBe("strategies");
    expect(activeTabForPath(strategies, "/strategies/momentum-v1").path).toBe("/strategies");

    const safety = workspaceForPath("/compliance");
    expect(safety.id).toBe("safety");
    expect(activeTabForPath(safety, "/compliance").label).toBe("Compliance");

    const system = workspaceForPath("/settings");
    expect(system.id).toBe("system");
    expect(activeTabForPath(system, "/settings").label).toBe("Settings");
  });

  it("rolls up per-tab badges by highest severity onto their parent workspace", () => {
    const rolled = rollupWorkspaceBadges({
      "/orders": { text: "3", intent: "none" },
      "/risk": { text: "watch", intent: "warning" },
      "/compliance": { text: "2", intent: "danger" },
      "/reconciliation": { text: "1", intent: "danger" },
      "/signals": { text: "1 cut", intent: "warning" },
    });

    expect(rolled.trade).toEqual({ text: "3", intent: "none" });
    expect(rolled.strategies).toEqual({ text: "1 cut", intent: "warning" });
    expect(rolled.safety).toEqual({ text: "3", intent: "danger" });
    expect(rolled.system).toBeUndefined();
  });
});

describe("Desk Action Inbox builder", () => {
  it("returns an empty queue when everything is healthy", () => {
    expect(
      buildActionItems({
        killState: "normal",
        haltedReason: null,
        dayPl: 120,
        lastEquity: 50_000,
        dailyLossLimit: 0.03,
        failingHoldings: [],
        driftCutStreams: [],
        reconciliationDiffs: [{ symbol: "SPUS", kind: "price" }],
        systemErrors: [],
      }),
    ).toEqual([]);
  });

  it("prioritizes critical items ahead of warnings and attaches symbol or route targets", () => {
    const items = buildActionItems({
      killState: "watch",
      dayPl: -1_200,
      lastEquity: 50_000,
      dailyLossLimit: 0.03,
      failingHoldings: [{ symbol: "ABC", reason: "Debt ratio exceeded 33%" }],
      driftCutStreams: [{ name: "momentum", until: "2026-12-25T15:00:00Z" }],
      reconciliationDiffs: [{ symbol: "SPUS", kind: "quantity" }],
      systemErrors: [{ name: "alpaca-feed", detail: "Disconnected" }],
    });

    const severities = items.map((i) => i.severity);
    const firstWarningIdx = severities.indexOf("warning");
    const lastCriticalIdx = severities.lastIndexOf("critical");
    expect(lastCriticalIdx).toBeGreaterThanOrEqual(0);
    expect(firstWarningIdx).toBeGreaterThan(lastCriticalIdx);

    const compliance = items.find((i) => i.id === "compliance-ABC");
    expect(compliance?.symbol).toBe("ABC");
    expect(compliance?.severity).toBe("critical");

    const recon = items.find((i) => i.id === "reconciliation-diff");
    expect(recon?.route).toBe("/reconciliation");
    expect(recon?.severity).toBe("critical");

    const loss = items.find((i) => i.id === "daily-loss-threshold");
    expect(loss?.severity).toBe("warning");
    expect(loss?.title).toBe("Approaching daily loss limit");
  });

  it("escalates halted kill switch and breached daily loss to critical", () => {
    const items = buildActionItems({
      haltedReason: "Manual emergency stop",
      dayPl: -2_000,
      lastEquity: 50_000,
      dailyLossLimit: 0.03,
    });
    expect(items.find((i) => i.id === "kill-switch-halted")?.severity).toBe("critical");
    expect(items.find((i) => i.id === "daily-loss-threshold")?.severity).toBe("critical");
    expect(items.find((i) => i.id === "daily-loss-threshold")?.title).toBe(
      "Daily loss limit reached",
    );
  });
});

describe("Smart Order Ticket sizing", () => {
  it("converts dollars and equity percent into floored share or crypto quantities", () => {
    expect(sharesFromDollars(1_000, 39.5, false)).toBe(25);
    expect(sharesFromDollars(1_000, 60_000, true)).toBe(0.0166);
    expect(sharesFromDollars(0, 50, false)).toBe(0);
    expect(sharesFromDollars(1_000, null, false)).toBe(0);

    expect(sharesFromEquityPct(5, 100_000, 50, false)).toBe(100);
    expect(sharesFromEquityPct(2.5, 50_000, 100_000, true)).toBe(0.0125);
    expect(sharesFromEquityPct(5, null, 50, false)).toBe(0);
  });

  it("computes max allowed buy constrained by position limit vs available cash", () => {
    // Equity $100k, 10% max position ($10k), already hold $3k -> $7k room * 0.995 = $6,965 @ $50 = 139 sh
    const posLimited = computeMaxBuySize({
      cash: 40_000,
      equity: 100_000,
      heldValue: 3_000,
      price: 50,
      maxPositionShare: 0.1,
      isCrypto: false,
    });
    expect(posLimited.limitingFactor).toBe("position_limit");
    expect(posLimited.qty).toBe(139);
    expect(posLimited.dollars).toBe(6_950);

    // Cash $2k * 0.995 = $1,990 @ $50 = 39 sh (tighter than $10k position cap)
    const cashLimited = computeMaxBuySize({
      cash: 2_000,
      equity: 100_000,
      heldValue: 0,
      price: 50,
      maxPositionShare: 0.1,
      isCrypto: false,
    });
    expect(cashLimited.limitingFactor).toBe("cash");
    expect(cashLimited.qty).toBe(39);

    // Already at or above position cap -> 0 shares allowed
    const capped = computeMaxBuySize({
      cash: 50_000,
      equity: 100_000,
      heldValue: 12_000,
      price: 50,
      maxPositionShare: 0.1,
      isCrypto: false,
    });
    expect(capped.qty).toBe(0);
    expect(capped.limitingFactor).toBe("position_limit");
  });
});
