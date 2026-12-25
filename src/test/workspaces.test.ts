import { HotkeysProvider } from "@blueprintjs/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement } from "react";
import { MemoryRouter, Route, Routes } from "react-router";
import { vi } from "vitest";
import { buildActionItems } from "../components/desk/actionInboxModel";
import { WorkspaceTabs } from "../components/WorkspaceTabs";
import { computeMaxBuySize, sharesFromDollars, sharesFromEquityPct } from "../forms/sizing";
import { allowedOnPhone } from "../shell/mobile";
import { setReducedMotion } from "../shell/prefs";
import { Shell } from "../shell/Shell";
import {
  ALL_TAB_ROUTES,
  activeTabForPath,
  breadcrumbsForPath,
  rollupWorkspaceBadges,
  WORKSPACES,
  workspaceForPath,
} from "../shell/workspaces";

vi.mock("@blueprintjs/core", async () => {
  const actual = await vi.importActual<typeof import("@blueprintjs/core")>("@blueprintjs/core");
  return {
    ...actual,
    Icon: ({ icon }: { icon?: string }) =>
      icon ? createElement("span", { "data-icon": String(icon), "aria-hidden": "true" }) : null,
  };
});

describe("5-workspace navigation model", () => {
  it("organizes all routes into 5 cohesive workspaces", () => {
    expect(WORKSPACES.map((w) => w.id)).toEqual([
      "desk",
      "trade",
      "strategies",
      "safety",
      "system",
    ]);
    expect(ALL_TAB_ROUTES.length).toBe(18);
  });

  it("resolves workspace and active tab for top-level, nested, and alias routes", () => {
    const deskRoot = workspaceForPath("/");
    expect(deskRoot.id).toBe("desk");
    expect(activeTabForPath(deskRoot, "/").label).toBe("Overview");
    expect(activeTabForPath(deskRoot, "/dashboard").label).toBe("Overview");

    const commandCenter = workspaceForPath("/command-center");
    expect(commandCenter.id).toBe("desk");
    expect(activeTabForPath(commandCenter, "/command-center").label).toBe("Command Center");
    expect(activeTabForPath(commandCenter, "/command-center").path).toBe("/command-center");
    expect(deskRoot.tabs[0]?.match?.("/command-center")).toBe(false);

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

  it("builds structured breadcrumbs including nested strategy details", () => {
    expect(breadcrumbsForPath("/")).toEqual([{ label: "Desk", to: "/" }, { label: "Overview" }]);
    expect(breadcrumbsForPath("/command-center")).toEqual([
      { label: "Desk", to: "/" },
      { label: "Command Center" },
    ]);
    expect(breadcrumbsForPath("/orders")).toEqual([
      { label: "Trade", to: "/positions" },
      { label: "Orders" },
    ]);
    expect(breadcrumbsForPath("/strategies")).toEqual([{ label: "Strategies" }]);
    expect(breadcrumbsForPath("/strategies/momentum-v1")).toEqual([
      { label: "Strategies", to: "/strategies" },
      { label: "momentum-v1" },
    ]);
    expect(breadcrumbsForPath("/strategies/alpha%20v2")).toEqual([
      { label: "Strategies", to: "/strategies" },
      { label: "alpha v2" },
    ]);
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

describe("WorkspaceTabs roving keyboard navigation & mobile safety", () => {
  const originalMatchMedia = window.matchMedia;
  const originalFetch = globalThis.fetch;

  function stubMatchMedia(phone: boolean) {
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes("max-width: 599px") ? phone : false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }));
  }

  function stubFetch() {
    globalThis.fetch = vi.fn(
      async () =>
        new Response(JSON.stringify([]), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    ) as typeof fetch;
  }

  afterEach(() => {
    cleanup();
    window.matchMedia = originalMatchMedia;
    globalThis.fetch = originalFetch;
    setReducedMotion(false);
    localStorage.clear();
  });

  it("allows monitoring-safe routes including /command-center on phones while gating mutations", () => {
    expect(allowedOnPhone("/")).toBe(true);
    expect(allowedOnPhone("/command-center")).toBe(true);
    expect(allowedOnPhone("/positions")).toBe(true);
    expect(allowedOnPhone("/orders")).toBe(false);
    expect(allowedOnPhone("/settings")).toBe(false);
    expect(allowedOnPhone("/strategies")).toBe(false);
  });

  it("implements WAI-ARIA tablist/tab semantics with ArrowLeft/ArrowRight/Home/End roving", async () => {
    stubMatchMedia(false);
    stubFetch();
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(MemoryRouter, { initialEntries: ["/"] }, createElement(WorkspaceTabs)),
      ),
    );

    const overviewTab = screen.getByRole("tab", { name: "Overview" });
    const ccTab = screen.getByRole("tab", { name: "Command Center" });
    expect(overviewTab).toHaveAttribute("aria-selected", "true");
    expect(overviewTab).toHaveAttribute("tabindex", "0");
    expect(ccTab).toHaveAttribute("aria-selected", "false");
    expect(ccTab).toHaveAttribute("tabindex", "-1");

    overviewTab.focus();
    await user.keyboard("{ArrowRight}");
    expect(ccTab).toHaveAttribute("aria-selected", "true");
    expect(ccTab).toHaveFocus();

    await user.keyboard("{Home}");
    expect(overviewTab).toHaveAttribute("aria-selected", "true");
    expect(overviewTab).toHaveFocus();

    await user.keyboard("{End}");
    expect(ccTab).toHaveAttribute("aria-selected", "true");
    expect(ccTab).toHaveFocus();

    await user.keyboard("{ArrowLeft}");
    expect(overviewTab).toHaveAttribute("aria-selected", "true");
    expect(overviewTab).toHaveFocus();
  });

  it("renders shell landmarks, density/motion attributes, and gates New order FAB on phones", async () => {
    stubMatchMedia(true);
    stubFetch();
    setReducedMotion(true);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    const { container } = render(
      createElement(
        HotkeysProvider,
        null,
        createElement(
          QueryClientProvider,
          { client },
          createElement(
            MemoryRouter,
            { initialEntries: ["/command-center"] },
            createElement(
              Routes,
              null,
              createElement(
                Route,
                { element: createElement(Shell) },
                createElement(Route, {
                  path: "/command-center",
                  element: createElement("div", null, "CC body"),
                }),
              ),
            ),
          ),
        ),
      ),
    );

    const shellEl = container.querySelector(".shell");
    expect(shellEl).toHaveAttribute("data-density", "comfortable");
    expect(shellEl).toHaveAttribute("data-reduced-motion", "true");

    expect(screen.getByRole("link", { name: "Skip to main content" })).toBeInTheDocument();
    expect(screen.getByRole("main")).toBeInTheDocument();
    expect(screen.getByRole("contentinfo")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "New order" })).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Search & command palette (Ctrl+K)" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Kill switch" })).toHaveStyle({
      minWidth: "44px",
      minHeight: "44px",
    });

    const bottomNav = screen.getByRole("navigation", { name: "Primary navigation" });
    expect(bottomNav.querySelectorAll("button")).toHaveLength(5);
  });
});
