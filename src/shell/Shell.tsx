import { Button, Callout } from "@blueprintjs/core";
import { useCallback, useEffect, useState } from "react";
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
import { usePref, useTimezone } from "./prefs";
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
  const phone = usePhone();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  useEffect(() => {
    document.body.classList.toggle("is-phone", phone);
  }, [phone]);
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
              <main id="main-content" tabIndex={-1} className="shell-main">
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
