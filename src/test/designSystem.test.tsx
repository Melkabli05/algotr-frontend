import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChartCard, type DataNature } from "../components/ChartCard";
import { Loadable } from "../components/Loadable";
import { PageHeader } from "../components/PageHeader";
import { SectionCard } from "../components/SectionCard";
import { StateView } from "../components/StateView";
import { StatusBadge, type StatusBadgeKind } from "../components/StatusBadge";
import { DENSITY_METRICS, PRIMARY_DENSITIES } from "../shell/density";
import { getReducedMotion, setReducedMotion, useReducedMotion } from "../shell/prefs";

vi.mock("@blueprintjs/core", async () => {
  const actual = await vi.importActual<typeof import("@blueprintjs/core")>("@blueprintjs/core");
  return {
    ...actual,
    Icon: ({ icon }: { icon?: string }) =>
      icon ? <span className="bp6-icon" data-icon={String(icon)} aria-hidden="true" /> : null,
  };
});

function ReducedMotionProbe() {
  const [reduced, setReduced] = useReducedMotion();
  return (
    <button type="button" onClick={() => setReduced((prev) => !prev)}>
      {reduced ? "motion-reduced" : "motion-standard"}
    </button>
  );
}

describe("Design system primitives", () => {
  beforeEach(() => {
    localStorage.clear();
    setReducedMotion(false);
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    setReducedMotion(false);
  });

  it("renders PageHeader with breadcrumbs, title, subtitle, badges, and actions", () => {
    render(
      <MemoryRouter>
        <PageHeader
          title="Command Center"
          subtitle="Autonomous intelligence pipeline and governance."
          breadcrumbs={[{ label: "Desk", to: "/" }, { label: "Command Center" }]}
          badges={<StatusBadge kind="mode" value="paper" compact />}
          actions={<button type="button">Evaluate decision</button>}
        />
      </MemoryRouter>,
    );

    expect(screen.getByRole("navigation", { name: "Breadcrumb" })).toBeInTheDocument();
    const deskLink = screen.getByRole("link", { name: "Desk" });
    expect(deskLink).toHaveAttribute("href", "/");

    const currentCrumb = screen.getByText("Command Center", { selector: "[aria-current='page']" });
    expect(currentCrumb).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Command Center" })).toBeInTheDocument();
    expect(
      screen.getByText("Autonomous intelligence pipeline and governance."),
    ).toBeInTheDocument();
    expect(screen.getByText("Paper")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Evaluate decision" })).toBeInTheDocument();
  });

  it.each<{ kind: StatusBadgeKind; value: string; expectedText: string }>([
    // Decision lifecycle states
    { kind: "decision", value: "proposed", expectedText: "Proposed" },
    { kind: "decision", value: "evaluated", expectedText: "Evaluated" },
    { kind: "decision", value: "authorized", expectedText: "Authorized" },
    { kind: "decision", value: "rejected", expectedText: "Rejected" },
    { kind: "decision", value: "submitted", expectedText: "Submitted" },
    { kind: "decision", value: "filled", expectedText: "Filled" },
    // Shariah verdicts
    { kind: "shariah", value: "compliant", expectedText: "Compliant" },
    { kind: "shariah", value: "non_compliant", expectedText: "Non-compliant" },
    { kind: "shariah", value: "uncertain", expectedText: "Uncertain" },
    // Data nature distinctions
    { kind: "dataNature", value: "historical", expectedText: "Historical" },
    { kind: "dataNature", value: "forecast", expectedText: "Forecast" },
    { kind: "dataNature", value: "simulated", expectedText: "Simulated" },
    { kind: "dataNature", value: "hypothetical", expectedText: "Hypothetical" },
    { kind: "dataNature", value: "live", expectedText: "Live" },
    // Connectivity, risk, and mode
    { kind: "connectivity", value: "unavailable", expectedText: "Unavailable" },
    { kind: "connectivity", value: "connected", expectedText: "Connected" },
    { kind: "risk", value: "normal", expectedText: "Normal" },
    { kind: "risk", value: "elevated", expectedText: "Elevated" },
    { kind: "risk", value: "critical", expectedText: "Critical" },
    { kind: "mode", value: "paper", expectedText: "Paper" },
    { kind: "mode", value: "live", expectedText: "Live" },
    { kind: "mode", value: "dry_run", expectedText: "Dry run" },
  ])(
    "renders StatusBadge ($kind=$value) with both icon and non-empty text",
    ({ kind, value, expectedText }) => {
      const { container } = render(<StatusBadge kind={kind} value={value} />);
      const badge = container.querySelector(".status-badge");
      expect(badge).toBeInTheDocument();
      expect(badge).toHaveAttribute("data-status-kind", kind);

      const iconEl = badge?.querySelector("[data-icon], .bp6-icon");
      expect(iconEl).toBeTruthy();

      const labelText = badge?.textContent?.trim() ?? "";
      expect(labelText.length).toBeGreaterThan(0);
      expect(labelText).toBe(expectedText);
    },
  );

  it("renders SectionCard with heading linkage, tone classes, badge, and actions", () => {
    const { container } = render(
      <SectionCard
        id="risk-gate"
        title="Risk Gate"
        subtitle="Deterministic pre-trade supervision"
        tone="warn"
        badge={<StatusBadge kind="risk" value="elevated" compact />}
        actions={<button type="button">Inspect</button>}
      >
        <p>Breakers armed</p>
      </SectionCard>,
    );

    const section = container.querySelector("section#risk-gate");
    expect(section).toHaveClass("panel", "panel-warn");
    expect(section).toHaveAttribute("aria-labelledby", "risk-gate-title");
    expect(screen.getByRole("heading", { level: 2, name: "Risk Gate" })).toHaveAttribute(
      "id",
      "risk-gate-title",
    );
    expect(screen.getByText("Deterministic pre-trade supervision")).toBeInTheDocument();
    expect(screen.getByText("Elevated")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Inspect" })).toBeInTheDocument();
    expect(screen.getByText("Breakers armed")).toBeInTheDocument();
  });

  it("renders SectionCard info button and compact onDemand indicator without verbose subtitles", () => {
    render(
      <SectionCard
        id="sim-card"
        title="Stress test"
        info="Runs Monte Carlo shocks on current weights."
        onDemand
      >
        <p>Simulation output</p>
      </SectionCard>,
    );

    expect(
      screen.getByRole("button", {
        name: "About Stress test: Runs Monte Carlo shocks on current weights.",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "On-demand: computed on demand, not persisted" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Runs Monte Carlo shocks on current weights."),
    ).not.toBeInTheDocument();
  });

  it("renders ChartCard info button and onDemand indicator without static subtitles", () => {
    render(
      <ChartCard
        id="cap-chart"
        title="Capacity sensitivity"
        info="Net Sharpe decay versus turnover, spread, and impact."
        onDemand
        dataNature="simulated"
      >
        <div>Chart canvas</div>
      </ChartCard>,
    );

    expect(
      screen.getByRole("button", {
        name: "About Capacity sensitivity: Net Sharpe decay versus turnover, spread, and impact.",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "On-demand: computed on demand, not persisted" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Simulated")).toBeInTheDocument();
  });

  it.each<{ nature: DataNature; label: string }>([
    { nature: "historical", label: "Historical" },
    { nature: "forecast", label: "Forecast" },
    { nature: "simulated", label: "Simulated" },
    { nature: "hypothetical", label: "Hypothetical" },
    { nature: "live", label: "Live" },
  ])("renders ChartCard with $nature badge, metadata, legend, and footer", ({ nature, label }) => {
    render(
      <ChartCard
        title="Return Trajectory"
        subtitle="21-day horizon"
        dataNature={nature}
        asOf="2026-12-25"
        controls={<button type="button">1M</button>}
        legend={<span>Benchmark SPUS</span>}
        footer={<span>2,000 paths</span>}
      >
        <div>Chart canvas</div>
      </ChartCard>,
    );

    expect(
      screen.getByRole("heading", { level: 2, name: "Return Trajectory" }),
    ).toBeInTheDocument();
    expect(screen.getByText(label)).toBeInTheDocument();
    expect(screen.getByText("As of 2026-12-25")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "1M" })).toBeInTheDocument();
    expect(screen.getByText("Benchmark SPUS")).toBeInTheDocument();
    expect(screen.getByText("2,000 paths")).toBeInTheDocument();
    expect(screen.getByText("Chart canvas")).toBeInTheDocument();
  });

  it("renders StateView loading, empty, error (with Retry + /system link), and unavailable states", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();

    const { rerender, container } = render(
      <StateView state="loading" rows={4} title="Positions" />,
    );
    const loadingStatus = screen.getByRole("status", { name: "Positions" });
    expect(loadingStatus).toHaveAttribute("aria-busy", "true");
    expect(container.querySelectorAll(".skeleton-row")).toHaveLength(4);

    rerender(<StateView state="empty" message="No open positions" />);
    expect(screen.getByText("No open positions")).toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <Routes>
          <Route
            path="/"
            element={
              <StateView state="error" error={new Error("Request timed out")} onRetry={onRetry} />
            }
          />
          <Route path="/system" element={<div>System Health Route</div>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText(/Timeout: Request timed out/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    const systemLink = screen.getByRole("link", { name: "System health" });
    expect(systemLink).toHaveAttribute("href", "/system");

    rerender(
      <MemoryRouter>
        <StateView
          state="unavailable"
          message="Node heartbeat unavailable via REST"
          onRetry={onRetry}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText("Node heartbeat unavailable via REST")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledTimes(2);
  });

  it("delegates Loadable states including isUnavailable cleanly", async () => {
    const user = userEvent.setup();
    const refetch = vi.fn();
    const baseQuery = { isLoading: false, isError: false, error: null, refetch };

    const { rerender } = render(
      <MemoryRouter>
        <Loadable query={{ ...baseQuery, isLoading: true }} rows={2}>
          <div>Loaded content</div>
        </Loadable>
      </MemoryRouter>,
    );
    expect(screen.getByRole("status")).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByText("Loaded content")).not.toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <Loadable query={{ ...baseQuery, isError: true, error: { detail: "503 bad gateway" } }}>
          <div>Loaded content</div>
        </Loadable>
      </MemoryRouter>,
    );
    expect(screen.getByText(/503 bad gateway/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(refetch).toHaveBeenCalledTimes(1);

    rerender(
      <MemoryRouter>
        <Loadable query={baseQuery} isUnavailable unavailable="Trading-node telemetry unavailable">
          <div>Loaded content</div>
        </Loadable>
      </MemoryRouter>,
    );
    expect(screen.getByText("Trading-node telemetry unavailable")).toBeInTheDocument();
    expect(screen.queryByText("Loaded content")).not.toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <Loadable query={baseQuery} isEmpty empty="No records found">
          <div>Loaded content</div>
        </Loadable>
      </MemoryRouter>,
    );
    expect(screen.getByText("No records found")).toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <Loadable query={baseQuery}>
          <div>Loaded content</div>
        </Loadable>
      </MemoryRouter>,
    );
    expect(screen.getByText("Loaded content")).toBeInTheDocument();
  });
});

describe("Motion and density preferences", () => {
  beforeEach(() => {
    localStorage.clear();
    setReducedMotion(false);
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    setReducedMotion(false);
  });

  it("persists reducedMotion preference and syncs data-reduced-motion on documentElement", async () => {
    const user = userEvent.setup();
    expect(getReducedMotion()).toBe(false);
    expect(document.documentElement.hasAttribute("data-reduced-motion")).toBe(false);

    setReducedMotion(true);
    expect(getReducedMotion()).toBe(true);
    expect(localStorage.getItem("algotr-pref:reduced-motion")).toBe("true");
    expect(document.documentElement).toHaveAttribute("data-reduced-motion", "true");

    render(<ReducedMotionProbe />);
    const toggle = screen.getByRole("button", { name: "motion-reduced" });
    await user.click(toggle);

    expect(getReducedMotion()).toBe(false);
    expect(localStorage.getItem("algotr-pref:reduced-motion")).toBe("false");
    expect(document.documentElement.hasAttribute("data-reduced-motion")).toBe(false);
    expect(screen.getByRole("button", { name: "motion-standard" })).toBeInTheDocument();
  });

  it("exposes comfortable and compact PRIMARY_DENSITIES with consistent metrics", () => {
    expect(PRIMARY_DENSITIES.map((d) => d.id)).toEqual(["comfortable", "compact"]);
    expect(PRIMARY_DENSITIES.every((d) => d.label.length > 0 && d.description.length > 0)).toBe(
      true,
    );
    expect(DENSITY_METRICS.compact.rowHeight).toBeLessThan(DENSITY_METRICS.comfortable.rowHeight);
  });
});
