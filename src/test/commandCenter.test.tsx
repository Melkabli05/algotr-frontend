import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IntelligenceOverview } from "../components/desk/IntelligenceOverview";
import {
  DecisionDetail,
  decisionLifecycleState,
  type Order,
  type TradeDecision,
} from "../components/intelligence/DecisionDetail";
import { describeNodeHeartbeat } from "../components/NodeHeartbeat";
import { TicketContext, type TicketStart } from "../shell/ticket";
import { CommandCenter } from "../views/CommandCenter";

type FetchHandler = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

const fetchBridge = vi.hoisted(() => {
  const realFetch = globalThis.fetch;
  let activeHandler: FetchHandler | null = null;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (activeHandler) return activeHandler(input, init);
    return realFetch(input, init);
  }) as typeof fetch;
  return {
    set(handler: FetchHandler | null) {
      activeHandler = handler;
    },
  };
});

vi.mock("@blueprintjs/core", async () => {
  const actual = await vi.importActual<typeof import("@blueprintjs/core")>("@blueprintjs/core");
  return {
    ...actual,
    Icon: ({ icon }: { icon?: string }) =>
      icon ? <span className="bp6-icon" data-icon={String(icon)} aria-hidden="true" /> : null,
  };
});

function makeDecision(overrides: Partial<TradeDecision> = {}): TradeDecision {
  return {
    id: "00000000-0000-0000-0000-000000000010",
    as_of: "2026-12-25",
    instrument: "SPUS",
    strategy: "halal-etf-trend",
    market_regime: {
      as_of: "2026-12-25",
      probabilities: { trending: 0.7, ranging: 0.2, volatile: 0.1 },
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

function makeOrder(overrides: Partial<Order> = {}): Order {
  return {
    id: "ord-1",
    symbol: "SPUS",
    side: "buy",
    type: "limit",
    status: "filled",
    qty: 25,
    filled_qty: 25,
    filled_avg_price: 42.5,
    order_class: "simple",
    limit_price: 42.6,
    time_in_force: "day",
    submitted_at: "2026-12-25T14:35:00Z",
    client_order_id: "cid-1",
    ...overrides,
  };
}

interface FetchRequestRecord {
  url: string;
  method: string;
}

function installApiFetchStub(options?: { decisions?: TradeDecision[]; orders?: Order[] }) {
  const requests: FetchRequestRecord[] = [];
  const decisions = options?.decisions ?? [makeDecision()];
  const orders = options?.orders ?? [
    makeOrder({ id: "ord-spus-1", symbol: "SPUS", status: "filled", filled_avg_price: 42.5 }),
    makeOrder({ id: "ord-hlal-1", symbol: "HLAL", status: "new", filled_avg_price: null }),
  ];

  const reply = (body: unknown) =>
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });

  fetchBridge.set(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const method =
      init?.method ?? (typeof input === "object" && "method" in input ? input.method : "GET");
    requests.push({ url, method: method.toUpperCase() });

    const pathname = new URL(url, window.location.origin).pathname;

    if (pathname === "/systematic/readiness") {
      return reply({
        state: "blocked",
        reasons: ["Data missing"],
        authorization_verified: false,
        checked_at: "2026-12-25T14:35:00Z",
        checks: [
          { name: "Market data", state: "unknown", detail: "Missing completed bars" },
          { name: "Reconciliation", state: "blocked", detail: "Ledger mismatch" },
        ],
      });
    }
    if (pathname === "/systematic/execution-trace") {
      return reply([
        {
          id: 7,
          time: "2026-12-25T14:35:00Z",
          target_batch_id: null,
          equity: 1000,
          targets: [],
          weights: {},
          notes: [],
          orders: [],
          detail: "Dry run",
          command_id: null,
          command: null,
          events: [],
          node_orders: [],
          fills: [],
        },
      ]);
    }
    if (pathname.startsWith("/intelligence/decisions/") && pathname.endsWith("/trace")) {
      return reply({
        decision_id: decisions[0]?.id,
        commands: [
          {
            command: { id: "linked-command", status: "done" },
            events: [{ id: 1, time: "2026-12-25T14:35:00Z", status: "pending" }],
            node_orders: [],
            fills: [
              {
                trade_id: "linked-fill",
                instrument_id: "SPUS.ALPACA",
                quantity: 1,
                price: "42.50",
                time: "2026-12-25T14:36:00Z",
              },
            ],
          },
        ],
      });
    }
    if (pathname === "/systematic/automation") {
      return reply({
        config: { mode: "paper", engine: "nautilus", max_drawdown: 0.1, paused: [] },
        halted: null,
        kill_state: "normal",
        book: { drawdown: 0.01 },
        runs: [],
      });
    }
    if (pathname === "/system/freshness") {
      return reply({
        market_open: true,
        feeds: [
          { name: "bars", level: "ok", age_seconds: 4 },
          { name: "quotes", level: "ok", age_seconds: 2 },
        ],
      });
    }
    if (pathname === "/intelligence/command-center") {
      return reply({
        benchmark: "SPUS",
        regime: makeDecision().market_regime,
        active_breaker_count: 1,
        recent_rejection_count: 0,
        recent_drift_count: 0,
        recent_decision_count: decisions.length,
      });
    }
    if (pathname === "/intelligence/decisions") {
      return reply(decisions);
    }
    if (pathname === "/status") {
      return reply({
        checks: [
          { name: "db", level: "ok", detail: "connected" },
          { name: "broker", level: "ok", detail: "paper" },
        ],
      });
    }
    if (pathname === "/system/connection") {
      return reply({
        connected: { trade_updates: true, data: true },
        streams: [{ name: "trade_updates", reconnects: 0, errors: 0 }],
        heartbeat_seconds: 5,
        orders_today: 2,
        ack_ms: 42,
        ack_samples: 2,
        fill_rate: 1.0,
        orders: { canceled: 0, rejected: 0 },
      });
    }
    if (pathname === "/system/node") {
      return reply({
        up: true,
        state: "running",
        mode: "paper",
        heartbeat: "2026-12-25T14:35:00Z",
        open_orders: 0,
        waiting: 0,
      });
    }
    if (pathname === "/breakers") {
      return reply({
        breakers: [{ name: "daily_loss", state: "open" }],
        stopped: null,
      });
    }
    if (pathname === "/compliance/impact") {
      return reply([]);
    }
    if (pathname === "/compliance/holdings") {
      return reply([{ symbol: "SPUS", screening: { allowed: true, reason: "Compliant" } }]);
    }
    if (pathname === "/account") {
      return reply({
        equity: 100_000,
        last_equity: 99_550,
        day_pl: 450,
        day_pl_pct: 0.45,
        cash: 50_000,
        buying_power: 50_000,
      });
    }
    if (pathname === "/positions") {
      return reply([{ symbol: "SPUS", qty: 100, market_value: 4_500 }]);
    }
    if (pathname === "/portfolio/history") {
      return reply([
        { time: "2026-12-25T14:30:00Z", equity: 99_550 },
        { time: "2026-12-25T15:30:00Z", equity: 100_000 },
      ]);
    }
    if (pathname === "/systematic/overview") {
      return reply({
        strategies: [{ spec: { name: "halal-etf-trend" }, active: true, error: null }],
        ensemble_active: true,
      });
    }
    if (pathname === "/systematic/agents") {
      return reply({
        status: {
          busy: false,
          ensemble: { ppo: 0.4, sac: 0.35, a2c: 0.25 },
          agents: [{ algorithm: "ppo", unexplained: 0 }],
        },
      });
    }
    if (pathname.startsWith("/systematic/agents/") && pathname.endsWith("/explanations")) {
      return reply({ algorithm: "ppo", decisions: [] });
    }
    if (pathname === "/orders") {
      return reply(orders);
    }
    if (pathname === "/orders/limits") {
      return reply({ limits: { daily_loss: 0.03 } });
    }
    if (pathname === "/ledger/reconciliation") {
      return reply({ ok: true, differences: [] });
    }
    if (pathname === "/drift/status") {
      return reply({ streams: [] });
    }
    if (
      pathname === "/activity" ||
      pathname === "/models/health" ||
      pathname === "/intelligence/portfolios"
    ) {
      return reply([]);
    }
    return reply({});
  });

  return requests;
}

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

function renderWithProviders(
  node: React.ReactElement,
  {
    initialEntry = "/command-center",
    onTicket,
  }: { initialEntry?: string; onTicket?: (s?: TicketStart) => void } = {},
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <TicketContext.Provider value={onTicket ?? (() => undefined)}>
        <MemoryRouter initialEntries={[initialEntry]}>{node}</MemoryRouter>
      </TicketContext.Provider>
    </QueryClientProvider>,
  );
}

describe("IntelligenceOverview & CommandCenter", () => {
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    stubMatchMedia(false);
  });

  afterEach(() => {
    cleanup();
    fetchBridge.set(null);
    window.matchMedia = originalMatchMedia;
  });

  it("renders all 7 stages in IntelligenceOverview and navigates cleanly", async () => {
    installApiFetchStub();
    const user = userEvent.setup();

    renderWithProviders(
      <Routes>
        <Route path="/command-center" element={<IntelligenceOverview />} />
        <Route path="/markets" element={<div>Markets Route</div>} />
        <Route path="/signals" element={<div>Signals Route</div>} />
        <Route path="/strategies" element={<div>Strategies Route</div>} />
        <Route path="/positions" element={<div>Positions Route</div>} />
        <Route path="/risk" element={<div>Risk Route</div>} />
        <Route path="/orders" element={<div>Orders Route</div>} />
        <Route path="/system" element={<div>System Route</div>} />
      </Routes>,
    );

    const nav = screen.getByRole("navigation", { name: "7-stage autonomous decision pipeline" });
    const stageTitles = [
      "Market Intelligence",
      "Signal Evaluation",
      "Strategy Selection",
      "Portfolio Construction",
      "Risk & Shariah Governance",
      "Execution Authorization",
      "Monitoring",
    ];

    for (const title of stageTitles) {
      expect(within(nav).getByText(title)).toBeInTheDocument();
    }

    await user.click(within(nav).getByRole("link", { name: /Market Intelligence/i }));
    expect(screen.getByText("Markets Route")).toBeInTheDocument();
  });

  it("renders CommandCenter system overview with actual node health, pipeline, attention, and decisions", async () => {
    const requests = installApiFetchStub();

    renderWithProviders(
      <Routes>
        <Route path="/command-center" element={<CommandCenter />} />
        <Route path="/system" element={<div>System Route</div>} />
      </Routes>,
    );

    const systemOverview = document.querySelector("#cc-system-overview");
    expect(systemOverview).toBeInTheDocument();
    if (!(systemOverview instanceof HTMLElement)) {
      throw new Error("#cc-system-overview not found");
    }

    for (const label of [
      "Trading mode",
      "Market-data freshness",
      "Market regime",
      "Trading-node health",
      "Broker connectivity",
      "Active risk breakers",
      "Shariah governance",
    ]) {
      expect(within(systemOverview).getByText(label)).toBeInTheDocument();
    }

    expect(await within(systemOverview).findAllByText("Node online")).toHaveLength(2);
    expect(
      within(systemOverview).getByText(/running · paper · last heartbeat/i),
    ).toBeInTheDocument();
    const sysHealthLink = within(systemOverview).getByRole("link", { name: "System Health" });
    expect(sysHealthLink).toHaveAttribute("href", "/system");

    // 7-stage pipeline
    const pipelineNav = screen.getByRole("navigation", {
      name: "7-stage autonomous decision pipeline",
    });
    expect(pipelineNav.querySelectorAll(".pipeline-stage")).toHaveLength(7);

    // Prioritized Attention Center
    expect(await screen.findByText("Attention center")).toBeInTheDocument();
    expect(screen.getByText("1 active risk breaker")).toBeInTheDocument();

    // Recent trade decisions section & grid data
    expect(screen.getByText("Recent trade decisions")).toBeInTheDocument();
    expect(await screen.findByText("halal-etf-trend")).toBeInTheDocument();

    expect(await screen.findByText("Ledger mismatch")).toBeInTheDocument();
    expect(screen.getByText("Trading authorization: Not verified")).toBeInTheDocument();
    expect(await screen.findByText(/Decision 7 ·/)).toBeInTheDocument();

    // Verify no order submission occurred automatically
    expect(requests.some((r) => r.method === "POST" && r.url.includes("/orders"))).toBe(false);
  });

  it("renders separate Risk and Shariah columns in Recent trade decisions with block tooltips", async () => {
    installApiFetchStub({
      decisions: [
        makeDecision({
          id: "00000000-0000-0000-0000-000000000099",
          instrument: "AAPL",
          action: "reject",
          authorized: false,
          uncertainty: 0.51,
          risk_assessment: {
            approved: false,
            halted: false,
            active_breakers: ["daily_loss"],
            gross_after: 0.55,
            max_gross: 1.0,
            breaches: ["daily_loss"],
            reasons: ["Daily loss breaker tripped"],
          },
          shariah_assessment: {
            symbol: "AAPL",
            standard: "AAOIFI_21",
            allowed: false,
            status: "non_compliant",
            as_of: "2026-12-20",
            source: "compliance_verdicts:manual",
            rationale: "Debt ratio exceeds 30% threshold.",
          },
        }),
      ],
    });

    renderWithProviders(<IntelligenceOverview />);

    const decisionsSection = document.querySelector("#recent-decisions");
    expect(decisionsSection).toBeInTheDocument();
    if (!(decisionsSection instanceof HTMLElement)) {
      throw new Error("#recent-decisions not found");
    }

    expect(await within(decisionsSection).findByText("AAPL")).toBeInTheDocument();
    expect(within(decisionsSection).getByText("Risk")).toBeInTheDocument();
    expect(within(decisionsSection).getByText("Shariah")).toBeInTheDocument();
    expect(within(decisionsSection).queryByText("Governance")).not.toBeInTheDocument();

    const blockedBadges = within(decisionsSection).getAllByText("Blocked");
    expect(blockedBadges).toHaveLength(2);
    expect(decisionsSection.querySelector('[title="Daily loss breaker tripped"]')).not.toBeNull();
    expect(
      decisionsSection.querySelector('[title="Debt ratio exceeds 30% threshold."]'),
    ).not.toBeNull();
  });
});

describe("Trading-node heartbeat", () => {
  it("distinguishes a stopped node, a failed request, and a pending request", () => {
    const stopped = describeNodeHeartbeat(
      {
        up: false,
        state: "silent",
        mode: "paper",
        heartbeat: null,
        open_orders: null,
        waiting: null,
      },
      false,
    );
    expect(stopped.label).toBe("Node offline");
    expect(stopped.detail).toContain("silent");
    expect(describeNodeHeartbeat(undefined, true).label).toBe("Node unavailable");
    expect(describeNodeHeartbeat(undefined, false).label).toBe("Checking node");
  });
});

describe("Decision lifecycle & DecisionDetail", () => {
  const originalMatchMedia = window.matchMedia;

  afterEach(() => {
    cleanup();
    fetchBridge.set(null);
    window.matchMedia = originalMatchMedia;
  });

  it("maps decisionLifecycleState across proposed, evaluated, authorized, and rejected", () => {
    expect(decisionLifecycleState(makeDecision({ action: "authorize", authorized: false }))).toBe(
      "proposed",
    );
    expect(decisionLifecycleState(makeDecision({ action: "do_nothing", authorized: false }))).toBe(
      "evaluated",
    );
    expect(
      decisionLifecycleState(makeDecision({ action: "authorize", authorized: true }), {
        isPreview: true,
      }),
    ).toBe("evaluated");
    expect(decisionLifecycleState(makeDecision({ action: "authorize", authorized: true }))).toBe(
      "authorized",
    );
    expect(decisionLifecycleState(makeDecision({ action: "reject", authorized: false }))).toBe(
      "rejected",
    );
  });

  it("renders Mandate context, Simulated Expected Return Distribution, Risk & Shariah, symbol-matched orders with gap note, and opens ticket on desktop without auto-submitting", async () => {
    stubMatchMedia(false);
    const requests = installApiFetchStub({
      orders: [
        makeOrder({
          id: "ord-spus-match",
          symbol: "SPUS",
          side: "buy",
          type: "limit",
          status: "filled",
          qty: 25,
          filled_qty: 25,
          filled_avg_price: 42.5,
        }),
        makeOrder({
          id: "ord-hlal-other",
          symbol: "HLAL",
          side: "buy",
          type: "market",
          status: "new",
          qty: 10,
          filled_qty: 0,
          filled_avg_price: null,
        }),
      ],
    });
    const onTicket = vi.fn();
    const user = userEvent.setup();

    renderWithProviders(
      <DecisionDetail decision={makeDecision()} mandateName="Core Halal Equity" />,
      { onTicket },
    );

    // Mandate context
    expect(screen.getByText("Core Halal Equity")).toBeInTheDocument();

    // Expected Return Distribution explicitly labeled Simulated
    const distSection = screen.getByRole("region", { name: "Expected return distribution" });
    expect(within(distSection).getByText("Simulated")).toBeInTheDocument();
    expect(within(distSection).getByText(/Outcome distribution \(21d/i)).toBeInTheDocument();

    // Risk & Shariah assessments
    const riskSection = screen.getByRole("region", { name: "Risk supervisor assessment" });
    expect(within(riskSection).getByText("Approved")).toBeInTheDocument();
    const shariahSection = screen.getByRole("region", { name: "Shariah compliance assessment" });
    expect(within(shariahSection).getByText("Allowed")).toBeInTheDocument();
    expect(within(shariahSection).getByText("AAOIFI_21")).toBeInTheDocument();

    // Symbol-matched broker orders cross-reference with explicit non-linked API gap note
    const ordersSection = screen.getByRole("region", {
      name: "Evidence and symbol-matched orders",
    });
    expect(
      within(ordersSection).getByText(
        /Recent Broker Orders on SPUS \(symbol-matched; not linked evidence\)/i,
      ),
    ).toBeInTheDocument();
    expect(await within(ordersSection).findByText("$42.50")).toBeInTheDocument();
    expect(await within(ordersSection).findByText("linked-command")).toBeInTheDocument();
    expect(await within(ordersSection).findByText(/Fill SPUS.ALPACA/)).toBeInTheDocument();
    expect(within(ordersSection).queryByText("market")).not.toBeInTheDocument();

    // Desktop ticket handoff opens ticket without posting an order
    const ticketBtn = screen.getByRole("button", { name: "Open in ticket" });
    await user.click(ticketBtn);
    expect(onTicket).toHaveBeenCalledWith({
      symbol: "SPUS",
      side: "buy",
      decisionId: makeDecision().id,
      route: "direct",
    });
    expect(requests.some((r) => r.method === "POST")).toBe(false);
  });

  it("hides Open in ticket on phone viewports and shows fallback mandate notice when mandateName is null", async () => {
    stubMatchMedia(true);
    const requests = installApiFetchStub({ orders: [] });

    renderWithProviders(<DecisionDetail decision={makeDecision()} mandateName={null} />);

    expect(
      screen.getByText(/Default platform limits \(mandate not stored in decision record\)/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open in ticket" })).not.toBeInTheDocument();
    expect(
      screen.getByText(/Order ticket handoff is restricted to desktop viewports/i),
    ).toBeInTheDocument();
    expect(await screen.findByText(/No recent broker orders matched SPUS/i)).toBeInTheDocument();
    expect(requests.some((r) => r.method === "POST")).toBe(false);
  });
});
