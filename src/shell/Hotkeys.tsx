import { type HotkeyConfig, MenuItem, useHotkeys } from "@blueprintjs/core";
import { type ItemRenderer, Omnibar } from "@blueprintjs/select";
import { useCallback, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { normalizeSymbol } from "../forms/validation";
import { emit, focusSymbol, useCommand, useFocusedSymbol } from "./commands";
import { usePhone } from "./mobile";
import { VIEWS } from "./Sidebar";
import { useSymbolDrawer } from "./symbolDrawer";
import { useTicket } from "./ticket";

interface Action {
  key: string;
  label: string;
  hint?: string;
  matchText?: string;
  run: () => void;
}

const SYMBOL = /^[A-Za-z0-9]{1,8}([\s\-_/.][A-Za-z0-9]{1,5})?$/;
const GO_KEYS: Record<string, string> = {
  d: "/",
  c: "/command-center",
  t: "/book",
  m: "/markets",
  p: "/positions",
  o: "/orders",
  r: "/risk",
  s: "/settings",
};
const ARMED_MS = 1500;
const DOUBLE_MS = 800;

function overlayOpen(): boolean {
  return Boolean(document.querySelector(".bp6-overlay-open"));
}

const INPUT = {
  placeholder: "Search symbols, 18 views, or actions…",
  "aria-label": "Command palette search",
};
const OVERLAY = {
  autoFocus: true,
  enforceFocus: true,
  shouldReturnFocusOnClose: true,
};
const NO_RESULTS = <MenuItem disabled text="Nothing matches" />;
const matches = (text: string, action: Action) => {
  const raw = text.trim().toLowerCase();
  if (!raw) return true;
  const hay = `${action.label} ${action.hint ?? ""} ${action.matchText ?? ""}`.toLowerCase();
  if (hay.includes(raw)) return true;
  const norm = normalizeSymbol(text).toLowerCase();
  return Boolean(norm) && hay.includes(norm);
};

const renderAction: ItemRenderer<Action> = (action, { handleClick, modifiers }) =>
  modifiers.matchesPredicate ? (
    <MenuItem
      key={action.key}
      text={action.label}
      label={action.hint}
      active={modifiers.active}
      onClick={handleClick}
    />
  ) : null;

export function Hotkeys() {
  const navigate = useNavigate();
  const ticket = useTicket();
  const openSymbol = useSymbolDrawer();
  const symbol = useFocusedSymbol();
  const phone = usePhone();
  const [palette, setPalette] = useState(false);
  const [query, setQuery] = useState("");
  const [armed, setArmed] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const escaped = useRef(0);
  useCommand("palette", () => setPalette(true));
  const arm = useCallback(() => {
    setArmed(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setArmed(false), ARMED_MS);
  }, []);
  const go = useCallback(
    (path: string) => {
      setArmed(false);
      navigate(path);
    },
    [navigate],
  );
  const hotkeys = useMemo<HotkeyConfig[]>(
    () => [
      {
        combo: "mod+k",
        global: true,
        label: "Command palette",
        preventDefault: true,
        onKeyDown: () => setPalette(true),
      },
      {
        combo: "/",
        global: true,
        label: "Search a symbol",
        preventDefault: true,
        onKeyDown: () => setPalette(true),
      },
      {
        combo: "b",
        global: true,
        disabled: phone,
        label: "Buy the focused symbol",
        onKeyDown: () => ticket({ symbol, side: "buy" }),
      },
      {
        combo: "s",
        global: true,
        label: "Sell the focused symbol",
        disabled: armed || phone,
        onKeyDown: () => ticket({ symbol, side: "sell" }),
      },
      {
        combo: "del",
        global: true,
        label: "Cancel the selected order (Orders)",
        onKeyDown: () => emit("cancel-selected"),
      },
      {
        combo: "shift+del",
        global: true,
        label: "Cancel every order, after confirming",
        onKeyDown: () => emit("cancel-all"),
      },
      {
        combo: "f",
        global: true,
        label: "Close the selected position (Positions), after confirming",
        onKeyDown: () => emit("flatten-selected"),
      },
      {
        combo: "esc",
        global: true,
        label: "Twice: kill switch, after confirming",
        onKeyDown: () => {
          if (overlayOpen()) {
            escaped.current = 0;
            return;
          }
          const now = Date.now();
          if (now - escaped.current < DOUBLE_MS) {
            escaped.current = 0;
            emit("halt");
          } else escaped.current = now;
        },
      },
      {
        combo: "g",
        global: true,
        label: "Go to: then d, c, m, p, o, r, t or s",
        onKeyDown: arm,
      },
      ...Object.entries(GO_KEYS).map(([key, path]) => ({
        combo: key,
        global: true,
        group: "After g",
        label: `Go to ${VIEWS.find((view) => view.path === path)?.label ?? path}`,
        disabled: !armed,
        onKeyDown: () => go(path),
      })),
    ],
    [armed, phone, symbol, ticket, arm, go],
  );
  useHotkeys(hotkeys);
  const rawTyped = query.trim();
  const normalized = SYMBOL.test(rawTyped) ? normalizeSymbol(rawTyped) : "";
  const actions = useMemo<Action[]>(
    () => [
      ...(normalized
        ? [
            {
              key: `focus-${normalized}`,
              label: `Focus symbol ${normalized}`,
              hint: "focus",
              matchText: rawTyped,
              run: () => focusSymbol(normalized),
            },
            {
              key: `inspect-${normalized}`,
              label: `Inspect ${normalized}`,
              hint: "drawer",
              matchText: rawTyped,
              run: () => {
                focusSymbol(normalized);
                openSymbol(normalized);
              },
            },
            {
              key: `chart-${normalized}`,
              label: `Chart ${normalized}`,
              hint: "Markets",
              matchText: rawTyped,
              run: () => {
                focusSymbol(normalized);
                navigate("/markets", { state: { symbol: normalized } });
              },
            },
            {
              key: `evaluate-${normalized}`,
              label: `Evaluate decision for ${normalized}`,
              hint: "governance",
              matchText: `${rawTyped} shariah risk check decision intelligence`,
              run: () => {
                focusSymbol(normalized);
                emit("evaluate-decision");
              },
            },
            ...(!phone
              ? [
                  {
                    key: `buy-${normalized}`,
                    label: `Buy ${normalized}`,
                    hint: "ticket",
                    matchText: rawTyped,
                    run: () => ticket({ symbol: normalized, side: "buy" }),
                  },
                  {
                    key: `sell-${normalized}`,
                    label: `Sell ${normalized}`,
                    hint: "ticket",
                    matchText: rawTyped,
                    run: () => ticket({ symbol: normalized, side: "sell" }),
                  },
                ]
              : []),
          ]
        : []),
      ...VIEWS.map((view) => ({
        key: `view-${view.path}`,
        label: view.label,
        hint: view.workspaceLabel,
        matchText: `${view.path} ${view.workspaceLabel} ${view.path === "/" ? "Dashboard" : ""}`,
        run: () => navigate(view.path),
      })),
      {
        key: "copilot",
        label: "Open Evidence Copilot",
        hint: "Q&A",
        matchText: "copilot ask evidence ai assistant",
        run: () => emit("copilot"),
      },
      {
        key: "evaluate-focused",
        label: `Evaluate decision for ${symbol}`,
        hint: "governance",
        matchText: "evaluate trade decision shariah risk check decision intelligence",
        run: () => emit("evaluate-decision"),
      },
      {
        key: "jump-digital-twin",
        label: "Digital Twin & Stress Testing",
        hint: "Risk",
        matchText: "digital twin tail risk evt copula execution cost cash flow",
        run: () => navigate("/risk"),
      },
      {
        key: "jump-knowledge-graph",
        label: "Exposure Knowledge Graph",
        hint: "Risk",
        matchText: "knowledge graph blast radius exposure",
        run: () => navigate("/risk"),
      },
      {
        key: "jump-mandates",
        label: "Portfolio Mandates & Allocation",
        hint: "Risk",
        matchText: "portfolio mandates policy profile hrp erc uncertainty",
        run: () => navigate("/risk"),
      },
      {
        key: "jump-research-factory",
        label: "Strategy Research Factory",
        hint: "Research",
        matchText: "research factory experiment laboratory marketplace",
        run: () => navigate("/research"),
      },
      {
        key: "jump-graveyard",
        label: "Strategy Graveyard",
        hint: "Research",
        matchText: "strategy graveyard archived failed hypotheses",
        run: () => navigate("/research"),
      },
      {
        key: "jump-replay",
        label: "Deterministic Market Replay",
        hint: "Research",
        matchText: "deterministic replay sha256 manifest dna capacity",
        run: () => navigate("/research"),
      },
      {
        key: "jump-opportunities",
        label: "Market Opportunity Scanner",
        hint: "Markets",
        matchText: "opportunity scanner regime cross market event study",
        run: () => navigate("/markets"),
      },
      {
        key: "jump-shariah-compare",
        label: "Shariah Methodology Compare & Audit",
        hint: "Compliance",
        matchText: "aaoifi djim msci purification shariah verdict audit report",
        run: () => navigate("/compliance"),
      },
      {
        key: "inspect-focused",
        label: `Inspect ${symbol}`,
        hint: "drawer",
        run: () => openSymbol(symbol),
      },
      ...(!phone
        ? [
            { key: "order", label: "New order", hint: "B / S", run: () => ticket({ symbol }) },
            {
              key: "cancel-all",
              label: "Cancel every order",
              hint: "Shift+Del",
              run: () => emit("cancel-all"),
            },
            {
              key: "cancel-one",
              label: "Cancel the selected order",
              hint: "Del",
              run: () => emit("cancel-selected"),
            },
            {
              key: "flatten",
              label: "Flatten the selected positions",
              hint: "F",
              run: () => emit("flatten-selected"),
            },
            {
              key: "buy",
              label: `Buy ${symbol}`,
              hint: "B",
              run: () => ticket({ symbol, side: "buy" }),
            },
            {
              key: "sell",
              label: `Sell ${symbol}`,
              hint: "S",
              run: () => ticket({ symbol, side: "sell" }),
            },
          ]
        : []),
      { key: "halt", label: "Kill switch", hint: "Esc Esc", run: () => emit("halt") },
    ],
    [normalized, rawTyped, phone, symbol, navigate, ticket, openSymbol],
  );
  return (
    <>
      <Omnibar<Action>
        isOpen={palette}
        items={actions}
        onQueryChange={setQuery}
        itemRenderer={renderAction}
        itemPredicate={matches}
        onItemSelect={(action) => {
          setPalette(false);
          setQuery("");
          action.run();
        }}
        onClose={() => setPalette(false)}
        inputProps={INPUT}
        overlayProps={OVERLAY}
        resetOnSelect
        noResults={NO_RESULTS}
      />
      {armed ? (
        <div className="m3-chord-hint" role="status" aria-live="polite">
          <strong>Go to:</strong> d Overview · c Command Center · m Markets · p Positions · o Orders
          · r Risk · t Book · s Settings
        </div>
      ) : null}
    </>
  );
}
