import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { vi } from "vitest";
import { INTELLIGENCE_PATHS } from "../api/invalidation";
import { buildActionItems } from "../components/desk/actionInboxModel";
import { CopilotDrawer } from "../components/intelligence/CopilotDrawer";
import {
  DecisionDetail,
  decisionActionMeta,
  type TradeDecision,
} from "../components/intelligence/DecisionDetail";
import { uncertaintyFromConfidence } from "../components/intelligence/MarketIntelligencePanels";
import { PortfolioMandatesPanel } from "../components/intelligence/PortfolioMandatesPanel";
import { ResearchOverviewPanel } from "../components/intelligence/ResearchIntelligencePanels";
import { heatmapCellStyle } from "../components/portfolio/pnlHeatmap";
import { DENSITY_METRICS } from "../shell/density";
import { THEME_PALETTE } from "../shell/palette";
import { normalizeResearchTab } from "../views/Research";

// Prevent Blueprint6 async SVG icon loader warnings inside jsdom unit tests.
vi.mock("@blueprintjs/core", async () => {
  const actual = await vi.importActual<typeof import("@blueprintjs/core")>("@blueprintjs/core");
  return {
    ...actual,
    Icon: ({ icon }: { icon?: string }) =>
      icon ? <span data-icon={String(icon)} aria-hidden="true" /> : null,
  };
});

function makeDecision(overrides: Partial<TradeDecision> = {}): TradeDecision {
  return {
    id: "00000000-0000-0000-0000-000000000001",
    as_of: "2026-12-25",
    instrument: "SPUS",
    strategy: "halal-etf-trend",
    market_regime: {
      as_of: "2026-12-25",
      probabilities: { trending: 0.65, ranging: 0.25, volatile: 0.1 },
      dominant_regime: "trending",
      volatility_state: "normal",
      annual_volatility: 0.14,
      volatility_percentile: 0.45,
      trend_strength: 0.72,
      uncertainty: 0.22,
      model_version: "regime-hmm-garch-v1",
    },
    supporting_signals: [
      {
        symbol: "SPUS",
        as_of: "2026-12-25",
        name: "sma_200",
        value: 1.0,
        direction: 1,
        horizon_days: 21,
        version: "v1",
        source: "systematic",
      },
    ],
    expected_distribution: {
      horizon_days: 21,
      paths: 2000,
      prob_positive: 0.62,
      expected_return: 0.015,
      median_return: 0.012,
      p05: -0.055,
      p25: -0.015,
      p75: 0.04,
      p95: 0.085,
      var_95: 0.055,
      var_99: 0.08,
      expected_shortfall_95: 0.07,
      expected_shortfall_99: 0.095,
      prob_breach_limit: 0.03,
      loss_limit: 0.1,
      volatility_forecast: 0.14,
    },
    confidence: 0.78,
    uncertainty: 0.22,
    portfolio_impact: {
      instrument: "SPUS",
      current_weight: 0.05,
      proposed_weight: 0.1,
      delta_weight: 0.05,
      gross_before: 0.45,
      gross_after: 0.5,
      vol_before: 0.11,
      vol_after: 0.118,
      delta_vol: 0.008,
      var_99_1d_before: 0.018,
      var_99_1d_after: 0.019,
      single_name_breaches: {},
      sector_breaches: {},
    },
    proposed_weight: 0.1,
    transaction_cost_bps: 6.5,
    transaction_cost_drag: 0.00065,
    risk_assessment: {
      approved: true,
      halted: false,
      active_breakers: [],
      gross_after: 0.5,
      max_gross: 1.0,
      breaches: [],
      reasons: [],
    },
    shariah_assessment: {
      symbol: "SPUS",
      standard: "AAOIFI_21",
      allowed: true,
      status: "compliant",
      as_of: "2026-12-20",
      source: "compliance_verdicts:manual",
      rationale: "Passed AAOIFI Standard 21 thresholds.",
    },
    action: "authorize",
    authorized: true,
    explanation: "All independent risk and Shariah governance gates passed.",
    evidence_refs: ["decision:spus:2026-12-25", "verdict:AAOIFI_21:SPUS"],
    data_reliability: {
      symbol: "SPUS",
      timeframe: "1Day",
      score: 94,
      tradable: true,
      observations: 252,
      duplicate_timestamps: 0,
      missing_sessions: 0,
      stale_sessions: 0,
      anomalies: 0,
      cross_source_mismatches: 0,
      reasons: [],
    },
    ...overrides,
  };
}

function renderWithProviders(node: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{node}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Intelligence Core UI contracts", () => {
  it("maps decision actions to non-color-only metadata", () => {
    expect(decisionActionMeta("authorize")).toMatchObject({
      label: "Authorized",
      intent: "success",
    });
    expect(decisionActionMeta("do_nothing")).toMatchObject({
      label: "Hold / Do nothing",
      intent: "warning",
    });
    expect(decisionActionMeta("reject")).toMatchObject({
      label: "Rejected",
      intent: "danger",
    });
  });

  it("renders authorized TradeDecision with risk, Shariah, reliability, and ticket action", () => {
    renderWithProviders(<DecisionDetail decision={makeDecision()} />);
    expect(screen.getByText(/Authorized: SPUS/)).toBeInTheDocument();
    expect(screen.getByText("94/100")).toBeInTheDocument();
    expect(screen.getByText("Open in ticket")).toBeInTheDocument();
    expect(screen.getByText("verdict:AAOIFI_21:SPUS")).toBeInTheDocument();
  });

  it("hides ticket handoff and surfaces failure reasons on rejected TradeDecision", () => {
    renderWithProviders(
      <DecisionDetail
        decision={makeDecision({
          action: "reject",
          authorized: false,
          risk_assessment: {
            approved: false,
            halted: false,
            active_breakers: ["daily_loss"],
            gross_after: 0.9,
            max_gross: 1.0,
            breaches: ["single_name"],
            reasons: ["Single-name limit exceeded"],
          },
          shariah_assessment: {
            symbol: "SPUS",
            standard: "AAOIFI_21",
            allowed: false,
            status: "breached_freeze_buys",
            as_of: "2026-12-20",
            source: "compliance_verdicts:test",
            rationale: "Debt ratio breached 30% threshold",
          },
        })}
      />,
    );
    expect(screen.getByText(/Rejected: SPUS/)).toBeInTheDocument();
    expect(screen.queryByText("Open in ticket")).not.toBeInTheDocument();
    expect(screen.getByText(/Active breakers: daily_loss/)).toBeInTheDocument();
    expect(screen.getByText("Debt ratio breached 30% threshold")).toBeInTheDocument();
  });

  it("escalates active breakers, rejections, and non-compliant impacts in ActionInbox", () => {
    const items = buildActionItems({
      activeBreakers: 2,
      recentRejections: 3,
      nonCompliantImpacts: [{ symbol: "XYZ", action_required: "liquidate" }],
    });
    expect(items.find((i) => i.id === "active-breakers")?.severity).toBe("critical");
    expect(items.find((i) => i.id === "shariah-impact-XYZ")?.severity).toBe("critical");
    expect(items.find((i) => i.id === "recent-rejections")?.severity).toBe("warning");
  });

  it("preserves compliance evidence and drift hold expiries instead of implying recovery", () => {
    const items = buildActionItems({
      nonCompliantImpacts: [
        {
          symbol: "AAPL",
          action_required: "freeze_buys",
          status: "unscreened",
          rationale: "No AAOIFI_21 verdict on record as of 2026-12-25",
        },
      ],
      driftCutStreams: [
        { name: "halal-etf-rotation", until: "2027-01-23" },
        { name: "ai-a2c", until: "2027-01-13" },
      ],
    });
    expect(items.find((item) => item.id === "shariah-impact-AAPL")).toMatchObject({
      severity: "warning",
      title: "AAPL missing Shariah verdict: freeze buys",
      detail: "No AAOIFI_21 verdict on record as of 2026-12-25",
    });
    expect(items.find((item) => item.id === "drift-cut")?.detail).toContain(
      "halal-etf-rotation through 2027-01-23, ai-a2c through 2027-01-13",
    );
    expect(items.find((item) => item.id === "drift-cut")?.detail).toContain(
      "Retraining does not release holds early",
    );
  });

  it("normalizes Research tab IDs gracefully and clamps opportunity uncertainty", () => {
    expect(normalizeResearchTab("experiments")).toBe("experiments");
    expect(normalizeResearchTab("strategy-lab")).toBe("strategy-lab");
    expect(normalizeResearchTab("dna")).toBe("dna");
    expect(normalizeResearchTab("factory")).toBe("overview");
    expect(normalizeResearchTab("finrl")).toBe("overview");
    expect(normalizeResearchTab(undefined)).toBe("overview");

    expect(uncertaintyFromConfidence(0.8)).toBeCloseTo(0.2, 5);
    expect(uncertaintyFromConfidence(1.5)).toBe(0);
    expect(uncertaintyFromConfidence(-0.2)).toBe(1);
  });

  it("keeps institutional M3 palette aligned across dark and light themes and registers invalidation paths", () => {
    expect(THEME_PALETTE.light.accent).toBe("#0e5a6d");
    expect(THEME_PALETTE.dark.accent).toBe("#7fd0e3");
    expect(THEME_PALETTE.light.surface).toBe("#f8fafb");
    expect(THEME_PALETTE.dark.surface).toBe("#101417");
    expect(heatmapCellStyle(0, 100, true).stroke).toBe(THEME_PALETTE.dark.surface);
    expect(heatmapCellStyle(0, 100, false).stroke).toBe(THEME_PALETTE.light.surface);
    expect(heatmapCellStyle(0, 100, true).fill).toBe(THEME_PALETTE.dark.surfaceHigh);
    expect(INTELLIGENCE_PATHS).toContain("/intelligence/command-center");
    expect(INTELLIGENCE_PATHS).toContain("/intelligence/decisions");
    expect(INTELLIGENCE_PATHS).toContain("/intelligence/graveyard");
    expect(INTELLIGENCE_PATHS).toContain("/intelligence/portfolios");
  });

  it("defines distinct M3 AG Grid density row and header metrics", () => {
    expect(DENSITY_METRICS.compact.rowHeight).toBeLessThan(DENSITY_METRICS.comfortable.rowHeight);
    expect(DENSITY_METRICS.comfortable.rowHeight).toBeLessThan(DENSITY_METRICS.expanded.rowHeight);
    expect(DENSITY_METRICS.compact.headerHeight).toBeLessThan(
      DENSITY_METRICS.expanded.headerHeight,
    );
  });

  it("renders CopilotDrawer read-only boundary and quick prompts", () => {
    const origMatchMedia = window.matchMedia;
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });
    try {
      renderWithProviders(<CopilotDrawer isOpen onClose={() => {}} />);
      expect(screen.getByText(/Cannot place orders/i)).toBeInTheDocument();
      expect(screen.getByText("Why was the last order rejected?")).toBeInTheDocument();
      expect(screen.getByText("Check Shariah compliance status")).toBeInTheDocument();
    } finally {
      Object.defineProperty(window, "matchMedia", { writable: true, value: origMatchMedia });
    }
  });

  it("labels PortfolioMandatesPanel honestly as policy profiles, not separate accounts", () => {
    renderWithProviders(<PortfolioMandatesPanel />);
    expect(screen.getByText("Policy profiles")).toBeInTheDocument();
    expect(screen.getByText(/do not create separate brokerage accounts/i)).toBeInTheDocument();
  });

  it("renders ResearchOverviewPanel and triggers tab selection on quick-jump click", async () => {
    const user = userEvent.setup();
    const onSelectTab = vi.fn();
    renderWithProviders(<ResearchOverviewPanel onSelectTab={onSelectTab} />);
    expect(screen.getByText("Research health")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Strategy Lab" }));
    expect(onSelectTab).toHaveBeenCalledWith("strategy-lab");
    await user.click(screen.getByRole("button", { name: "Graveyard" }));
    expect(onSelectTab).toHaveBeenCalledWith("graveyard");
  });
});
