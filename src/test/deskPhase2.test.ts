import { summarizeAutopilot } from "../components/autopilotSummary";
import { computeDeskBrief } from "../components/desk/deskBriefModel";
import {
  addJournalEntry,
  deleteJournalEntry,
  exportJournalMarkdown,
  parseJournalStore,
  saveSymbolThesis,
} from "../shell/journal";

describe("Desk Session Brief computation", () => {
  it("reports 100% cash headline when there are no open positions", () => {
    const brief = computeDeskBrief({
      positions: [],
      equity: 100_000,
      cash: 100_000,
      openOrdersCount: 0,
      marketOpen: true,
    });

    expect(brief.sessionLabel).toBe("Market open");
    expect(brief.investedPct).toBe(0);
    expect(brief.cashPct).toBe(1);
    expect(brief.topWinner).toBeNull();
    expect(brief.largestDrag).toBeNull();
    expect(brief.overweight).toEqual([]);
    expect(brief.headline).toBe("100% cash — no open positions.");
  });

  it("identifies top winner, largest drag, and invested vs cash split", () => {
    const brief = computeDeskBrief({
      positions: [
        { symbol: "SPUS", value: 12_000, unrealized_pl: 850, weight: 0.12, gain_pct: 7.6 },
        { symbol: "HLAL", value: 10_000, unrealized_pl: 200, weight: 0.1, gain_pct: 2.0 },
        { symbol: "MSFT", value: 8_000, unrealized_pl: -340, weight: 0.08, gain_pct: -4.1 },
      ],
      equity: 100_000,
      cash: 70_000,
      openOrdersCount: 2,
      marketOpen: false,
    });

    expect(brief.sessionLabel).toBe("Market closed");
    expect(brief.investedPct).toBeCloseTo(0.3, 5);
    expect(brief.cashPct).toBeCloseTo(0.7, 5);
    expect(brief.topWinner?.symbol).toBe("SPUS");
    expect(brief.largestDrag?.symbol).toBe("MSFT");
    expect(brief.overweight).toEqual([]);
    expect(brief.openOrdersCount).toBe(2);
    expect(brief.headline).toContain("SPUS leads gains");
    expect(brief.headline).toContain("MSFT is the main drag");
  });

  it("prioritizes overweight concentration alert above threshold", () => {
    const brief = computeDeskBrief({
      positions: [
        { symbol: "SPUS", value: 24_000, unrealized_pl: 1_200, weight: 0.24, gain_pct: 5.2 },
        { symbol: "AAPL", value: 18_000, unrealized_pl: 400, weight: 0.18, gain_pct: 2.3 },
        { symbol: "HLAL", value: 10_000, unrealized_pl: -50, weight: 0.1, gain_pct: -0.5 },
      ],
      equity: 100_000,
      cash: 48_000,
      openOrdersCount: 0,
      marketOpen: null,
    });

    expect(brief.sessionLabel).toBe("Session unknown");
    expect(brief.overweight.map((p) => p.symbol)).toEqual(["SPUS", "AAPL"]);
    expect(brief.headline).toBe("SPUS is 24.0% of portfolio (above 15% guideline).");
  });
});

describe("Autopilot summary computation", () => {
  it("computes active, paused, ensemble, approvals, and stage counts in paper mode", () => {
    const summary = summarizeAutopilot({
      mode: "paper",
      halted: null,
      killState: "normal",
      paused: ["mean_reversion"],
      strategies: [
        { name: "momentum", active: true, streak: 3 },
        { name: "mean_reversion", active: true, streak: -1 },
        { name: "breakout", active: false, streak: 0 },
      ],
      ensembleActive: true,
      lifecycle: [
        { name: "momentum", stage: "live", awaiting_approval: false },
        { name: "breakout", stage: "canary", awaiting_approval: true },
        { name: "mean_reversion", stage: "canary", awaiting_approval: true },
      ],
      openBreakersCount: 0,
    });

    expect(summary.modeLabel).toBe("Paper autopilot");
    expect(summary.tone).toBe("neutral");
    expect(summary.activeCount).toBe(2); // momentum + ensemble
    expect(summary.pausedCount).toBe(1);
    expect(summary.totalStrategies).toBe(4);
    expect(summary.awaitingApprovalCount).toBe(2);
    expect(summary.awaitingApprovalNames).toEqual(["breakout", "mean_reversion"]);
    expect(summary.stageCounts).toEqual({ live: 1, canary: 2 });
  });

  it("escalates halted, kill switch, and open circuit breakers properly", () => {
    expect(
      summarizeAutopilot({
        mode: "paper",
        halted: "Manual stop",
        openBreakersCount: 0,
      }),
    ).toMatchObject({ modeLabel: "Halted", tone: "error" });

    expect(
      summarizeAutopilot({
        mode: "paper",
        killState: "defensive",
      }),
    ).toMatchObject({ modeLabel: "Sells only", tone: "error" });

    expect(
      summarizeAutopilot({
        mode: "paper",
        killState: "flatten",
      }),
    ).toMatchObject({ modeLabel: "Flattening", tone: "error" });

    expect(
      summarizeAutopilot({
        mode: "paper",
        openBreakersCount: 2,
      }),
    ).toMatchObject({ modeLabel: "Paper (guarded)", tone: "warn", openBreakersCount: 2 });

    expect(summarizeAutopilot({ mode: "dry-run" })).toMatchObject({
      modeLabel: "Dry run",
      tone: "neutral",
    });

    expect(summarizeAutopilot({ mode: "off" })).toMatchObject({
      modeLabel: "Manual only",
      tone: "neutral",
    });

    expect(summarizeAutopilot({})).toMatchObject({
      modeLabel: "Offline",
      tone: "neutral",
    });
  });
});

describe("Trading journal and symbol thesis store", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("safely parses invalid or missing JSON", () => {
    expect(parseJournalStore(null)).toEqual({ theses: {}, entries: [] });
    expect(parseJournalStore("{invalid-json")).toEqual({ theses: {}, entries: [] });
    expect(parseJournalStore(JSON.stringify({ theses: null, entries: "bad" }))).toEqual({
      theses: {},
      entries: [],
    });
  });

  it("persists, updates, and deletes symbol theses and journal entries", () => {
    saveSymbolThesis(" spus ", "Core Shariah S&P 500 ETF", "Trim above 20% weight");
    let raw = window.localStorage.getItem("algotr.journal.v1");
    let store = parseJournalStore(raw);
    expect(store.theses.SPUS?.thesis).toBe("Core Shariah S&P 500 ETF");
    expect(store.theses.SPUS?.plan).toBe("Trim above 20% weight");

    const entry = addJournalEntry("Added on pullback", "spus");
    expect(entry?.symbol).toBe("SPUS");
    expect(addJournalEntry("   ")).toBeNull();

    raw = window.localStorage.getItem("algotr.journal.v1");
    store = parseJournalStore(raw);
    expect(store.entries.length).toBe(1);
    expect(store.entries[0]?.text).toBe("Added on pullback");

    const md = exportJournalMarkdown(store);
    expect(md).toContain("# algotr Trading Journal");
    expect(md).toContain("### SPUS");
    expect(md).toContain("Core Shariah S&P 500 ETF");
    expect(md).toContain("[SPUS]: Added on pullback");

    if (entry) {
      deleteJournalEntry(entry.id);
    }
    saveSymbolThesis("SPUS", "   ", "");
    raw = window.localStorage.getItem("algotr.journal.v1");
    store = parseJournalStore(raw);
    expect(store.entries).toEqual([]);
    expect(store.theses.SPUS).toBeUndefined();
  });
});
