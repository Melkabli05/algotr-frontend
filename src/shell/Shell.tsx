import { Button, Callout } from "@blueprintjs/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { CopilotDrawer } from "../components/intelligence/CopilotDrawer";
import { EvaluateDecisionDialog } from "../components/intelligence/DecisionDetail";
import { SymbolDrawer } from "../components/SymbolDrawer";
import { WorkspaceTabs } from "../components/WorkspaceTabs";
import { normalizeSymbol } from "../forms/validation";
import { OrderTicket } from "../views/OrderTicket";
import { useCommand, useFocusedSymbol } from "./commands";
import { useDensity } from "./density";
import { EnvTint } from "./EnvTint";
import { CriticalStrip, StaleBanner } from "./Freshness";
import { Hotkeys } from "./Hotkeys";
import { HotkeyTip } from "./HotkeyTip";
import { allowedOnPhone, usePhone } from "./mobile";
import { useEffectiveReducedMotion, usePref, useTimezone } from "./prefs";
import { Sidebar } from "./Sidebar";
import { SymbolDrawerContext } from "./symbolDrawer";
import { TopBar } from "./TopBar";
import { ThemeActionContext, ThemeContext, useTheme } from "./theme";
import { TicketContext, type TicketStart } from "./ticket";

export function Shell() {
  const [theme, toggleTheme, setTheme] = useTheme();
  const [collapsed, setCollapsed] = usePref("nav-collapsed", false);
  const [density] = useDensity();
  const zone = useTimezone();
  const effectiveReducedMotion = useEffectiveReducedMotion();
  const phone = usePhone();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  const reducedMotionRef = useRef(effectiveReducedMotion);
  reducedMotionRef.current = effectiveReducedMotion;

  useEffect(() => {
    document.body.classList.toggle("is-phone", phone);
  }, [phone]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll main region to top on route change
  useEffect(() => {
    if (typeof mainRef.current?.scrollTo === "function") {
      mainRef.current.scrollTo({
        top: 0,
        behavior: reducedMotionRef.current ? "auto" : "smooth",
      });
    }
  }, [pathname]);

  const [ticket, setTicket] = useState(false);
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [evalOpen, setEvalOpen] = useState(false);
  const [start, setStart] = useState<TicketStart>();
  const [inspectedSymbol, setInspectedSymbol] = useState<string | null>(null);
  const focused = useFocusedSymbol();
  useCommand("copilot", () => setCopilotOpen(true));
  useCommand("evaluate-decision", () => setEvalOpen(true));
  const open = useCallback(
    (next?: TicketStart) => {
      setStart(next ?? { symbol: focused });
      setTicket(true);
    },
    [focused],
  );
  const openSymbol = useCallback((symbol: string) => {
    const clean = normalizeSymbol(symbol);
    if (clean) setInspectedSymbol(clean);
  }, []);
  return (
    <ThemeContext.Provider value={theme}>
      <ThemeActionContext.Provider value={setTheme}>
        <TicketContext.Provider value={open}>
          <SymbolDrawerContext.Provider value={openSymbol}>
            <div
              className={`shell${collapsed ? " shell-collapsed" : ""}`}
              data-timezone={zone}
              data-density={density}
              data-reduced-motion={effectiveReducedMotion ? "true" : undefined}
            >
              <a className="skip-link" href="#main-content">
                Skip to main content
              </a>
              <EnvTint />
              <Hotkeys />
              <Sidebar collapsed={collapsed} onToggleCollapse={() => setCollapsed((c) => !c)} />
              <TopBar
                theme={theme}
                toggleTheme={toggleTheme}
                onOpenCopilot={() => setCopilotOpen(true)}
              />
              <main id="main-content" ref={mainRef} tabIndex={-1} className="shell-main">
                <CriticalStrip />
                <StaleBanner />
                <WorkspaceTabs />
                {phone && !allowedOnPhone(pathname) ? (
                  <Callout intent="primary" icon="mobile-phone" title="Desktop required">
                    <div className="stack-sm">
                      <p className="m-0">
                        This view modifies orders, strategies, or settings. Use a wider viewport to
                        place or edit changes; monitoring views and the kill switch remain available
                        here.
                      </p>
                      <div className="inline-actions">
                        <Button intent="primary" icon="dashboard" onClick={() => navigate("/")}>
                          Go to Desk
                        </Button>
                        <Button outlined icon="th-list" onClick={() => navigate("/positions")}>
                          View Positions
                        </Button>
                      </div>
                    </div>
                  </Callout>
                ) : (
                  <ErrorBoundary resetKey={pathname}>
                    <Outlet />
                  </ErrorBoundary>
                )}
              </main>
              <footer
                className="shell-foot"
                style={phone ? { gridColumn: 1, gridRow: 3, paddingBottom: 84 } : { minHeight: 28 }}
              >
                <span>Algotr Financial Intelligence</span>
                <span>Long-only · Cash account</span>
                <span>Zone: {zone}</span>
                {!phone ? <span>Ctrl+K Command palette · Esc×2 Kill switch</span> : null}
              </footer>
              {!phone && pathname !== "/" && pathname !== "/orders" ? (
                <aside aria-label="Quick order action">
                  <HotkeyTip combo="b">
                    <Button
                      className="ticket-button m3-fab"
                      intent="primary"
                      large
                      icon="plus"
                      text="New order"
                      onClick={() => open()}
                      aria-label="New order"
                    />
                  </HotkeyTip>
                </aside>
              ) : null}
              <SymbolDrawer symbol={inspectedSymbol} onClose={() => setInspectedSymbol(null)} />
              <CopilotDrawer isOpen={copilotOpen} onClose={() => setCopilotOpen(false)} />
              <EvaluateDecisionDialog
                isOpen={evalOpen}
                onClose={() => setEvalOpen(false)}
                initialSymbol={focused}
              />
              <OrderTicket isOpen={ticket} onClose={() => setTicket(false)} initial={start} />
            </div>
          </SymbolDrawerContext.Provider>
        </TicketContext.Provider>
      </ThemeActionContext.Provider>
    </ThemeContext.Provider>
  );
}
