# algotr-terminal

The React **Material Design 3** Autonomous Investment Operations Platform for **algotr** — the Shariah-compliant algorithmic trading platform on Alpaca (paper accounts only, long-only, cash-only, no leverage, no derivatives).

The backend lives in a separate repository: **algotr-backend**. This repo is only the terminal. The terminal talks to the API on the same origin (`window.location.origin` — see `src/api/client.ts`), so there is no separate API URL to configure.

## Run it

```bash
pnpm install
pnpm dev      # local dev server (proxies API + /stream to localhost:8000)
pnpm types    # regenerate src/api/schema.d.ts from backend OpenAPI JSON
pnpm check    # Biome lint/format, TypeScript typecheck, and Vitest suite
pnpm build    # production build into dist/
```

Open `http://localhost:5173/ui/`; the development server also redirects `/` and
`/ui` to this address while preserving query parameters.

D3 is prebundled at development startup for the lazy-loaded Risk knowledge graph.
Vite integration tests use a temporary project and a separate dependency cache,
so running tests cannot replace the development server's optimized modules.

Signals shows each active drift hold's size and inclusive expiry date separately
from current agent retraining status. Rule-based strategies have no model to
retrain; agent challengers must complete 30 shared out-of-sample sessions before
promotion, and retraining never releases a safety hold early. The Attention
Center uses the backend's 24-hour rejection window and displays missing
compliance verdicts with their supplied rationale rather than calling them
failed screens.

## Workspaces (5 workspaces, 17 routes)

| Workspace | Routes | Purpose |
| --- | --- | --- |
| **Desk** | `/` (`/dashboard`, `/command-center`) | Autonomous system status, 5-stage decision pipeline, actionable inbox, and inspectable `TradeDecision` history |
| **Trade** | `/positions`, `/orders`, `/blotter`, `/markets`, `/book` | Market regime, reliability scoring, opportunity scanner, cross-market & event studies, charts, execution |
| **Strategies** | `/strategies`, `/automation`, `/signals`, `/backtesting`, `/research` | Research Factory, Digital Market Lab, Strategy DNA & Capacity, Graveyard, Deterministic Replay, AI Roles, Signals & Counterfactuals |
| **Safety** | `/risk`, `/compliance`, `/reconciliation`, `/audit` | Digital Twin, EVT tail risk, Knowledge Graph, Portfolio Mandates (policy profiles), Shariah governance (AAOIFI 21 / DJIM / S&P / MSCI), purification, audit log |
| **System** | `/system`, `/settings` | Operational readiness fault attribution, data quality hash chain, reliability probe, density/theme preferences |

See [docs/INTEGRATION_BLUEPRINT.md](docs/INTEGRATION_BLUEPRINT.md) for the full endpoint mapping, persistence vs on-demand boundaries, and mobile read-only safety matrix.

## Design System & Fonts

Built with an institutional **Material Design 3** tonal palette (light & dark themes, `#0e5a6d` / `#7fd0e3` primary accents, configurable `compact` / `comfortable` / `expanded` density wired to both CSS and AG Grid). `Plus Jakarta Sans`, `IBM Plex Sans`, and `IBM Plex Mono` (`tabular-nums`) are bundled via `@fontsource/*` in `src/main.tsx`.

## How it connects to the backend

This repo ships its own Docker image (`Dockerfile` + `nginx.conf.template`): nginx serves the built terminal at `/ui` (`/` redirects there) and proxies every other path and `/stream` to the backend (`API_UPSTREAM`, default `api:8000`). The backend's `docker-compose.yml` builds this image and serves the terminal on `:8080`.

## Stack

React 19, Vite 8, TypeScript 5.9, React Router 8, TanStack Query 5, BlueprintJS v6 (M3 token bridge), AG Grid 36, ECharts, Lightweight Charts, KLineCharts, Recharts, D3, `openapi-fetch` + `openapi-react-query` strictly typed against `src/api/schema.d.ts` (**159** backend OpenAPI paths), Biome, and Vitest.

## Layout

| Path | What it holds |
| --- | --- |
| `src/api/` | generated OpenAPI schema, client, shared query hooks, and invalidation groups |
| `src/components/intelligence/` | reusable `DecisionDetail`, `DecisionDrawer`, `EvaluateDecisionDialog`, `CopilotDrawer`, Digital Twin, Knowledge Graph, Portfolio Mandates, Shariah Governance, Research, and Market panels |
| `src/components/desk/` | `IntelligenceOverview`, `ActionInbox`, `DeskBrief` |
| `src/components/chart/` | candlestick charts, indicators, overlays, drawing, rule trades |
| `src/components/portfolio/` | live P&L stream, chart, and M3 heatmap |
| `src/components/volatility/` | interactive 3D volatility surface |
| `src/views/` | workspace screens wired to typed backend contracts |
| `src/shell/` | adaptive shell, M3 theme palette, density metrics, Command Palette (`Ctrl+K`), hotkeys, mobile safety guard, badges |
| `src/stream/` | live price streaming store |
