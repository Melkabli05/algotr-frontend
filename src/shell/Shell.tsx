import { Button, Callout } from "@blueprintjs/core";
import { useCallback, useEffect, useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { OrderTicket } from "../views/OrderTicket";
import { useFocusedSymbol } from "./commands";
import { EnvTint } from "./EnvTint";
import { CriticalStrip, StaleBanner } from "./Freshness";
import { Hotkeys } from "./Hotkeys";
import { HotkeyTip } from "./HotkeyTip";
import { allowedOnPhone, usePhone } from "./mobile";
import { usePref, useTimezone } from "./prefs";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";
import { ThemeActionContext, ThemeContext, useTheme } from "./theme";
import { TicketContext, type TicketStart } from "./ticket";

export function Shell() {
  const [theme, toggleTheme, setTheme] = useTheme();
  const [collapsed, setCollapsed] = usePref("nav-collapsed", false);
  const zone = useTimezone();
  const phone = usePhone();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  useEffect(() => {
    document.body.classList.toggle("is-phone", phone);
  }, [phone]);
  const [ticket, setTicket] = useState(false);
  const [start, setStart] = useState<TicketStart>();
  const focused = useFocusedSymbol();
  const open = useCallback(
    (next?: TicketStart) => {
      setStart(next ?? { symbol: focused });
      setTicket(true);
    },
    [focused],
  );
  return (
    <ThemeContext.Provider value={theme}>
      <ThemeActionContext.Provider value={setTheme}>
        <TicketContext.Provider value={open}>
          <div className={`shell${collapsed ? " shell-collapsed" : ""}`} data-timezone={zone}>
            <a className="skip-link" href="#main-content">
              Skip to main content
            </a>
            <EnvTint />
            <Hotkeys />
            <Sidebar collapsed={collapsed} onToggleCollapse={() => setCollapsed((c) => !c)} />
            <TopBar theme={theme} toggleTheme={toggleTheme} />
            <main id="main-content" tabIndex={-1} className="shell-main">
              <CriticalStrip />
              <StaleBanner />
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
                        Go to Dashboard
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
            <OrderTicket isOpen={ticket} onClose={() => setTicket(false)} initial={start} />
          </div>
        </TicketContext.Provider>
      </ThemeActionContext.Provider>
    </ThemeContext.Provider>
  );
}
