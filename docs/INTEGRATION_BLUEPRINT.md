# Algotr Frontend–Backend Integration Blueprint

## 1. Architecture & Information Architecture
Algotr operates as an **Autonomous Investment Operations Platform** preserving the 5-workspace, 17-route React 19 + TypeScript + BlueprintJS v6 + TanStack Query + OpenAPI terminal (`algotr-frontend`) paired with the FastAPI + PostgreSQL + NautilusTrader backend (`algotr-backend`, **159 OpenAPI paths** synchronized in `src/api/schema.d.ts`).

| Workspace | Routes (17 total) | Core Product Question |
| :--- | :--- | :--- |
| **Desk** | `/` (aliases `/dashboard`, `/command-center`) | What is the autonomous system doing, and why did it decide? |
| **Trade** | `/positions`, `/orders`, `/blotter`, `/markets`, `/book` | What is happening in the market, and what opportunities exist? |
| **Strategies** | `/strategies`, `/automation`, `/signals`, `/backtesting`, `/research` | How strong, distinct, and reproducible are our strategies and models? |
| **Safety** | `/risk`, `/compliance`, `/reconciliation`, `/audit` | Is every decision safe, governed, and Shariah-compliant? |
| **System** | `/system`, `/settings` | Is the platform healthy, fresh, and safe to operate right now? |

## 2. Backend Endpoint Mapping (New Intelligence, Governance & Data Quality Routes)

| Backend Endpoint | Persistence | Frontend Home | Reusable Component / Hook |
| :--- | :--- | :--- | :--- |
| `GET /intelligence/command-center` | Read (Postgres + cache) | Desk, Command Center, ActionInbox | `useCommandCenterQuery`, `IntelligenceOverview` |
| `GET /intelligence/evidence` | Read (Postgres) | System, Copilot | `useEvidenceQuery`, `OperationalReadiness` |
| `GET /intelligence/decisions` | Read (Postgres `platform.decisions`) | Desk, Orders, Positions, Risk, Signals, Audit | `useDecisionsQuery`, `DecisionDrawer` |
| `POST /intelligence/evaluate-decision` | Optional persist (`persist` flag) | Desk, SymbolDrawer, Positions, Opportunities | `EvaluateDecisionDialog`, `DecisionDetail` |
| `GET /intelligence/regime` | Computed (cached closes) | Desk, Markets | `useRegimeQuery`, `RegimeProbBar` |
| `GET /intelligence/opportunities/snapshot` | Computed w/ `generated_at` + `data_as_of` | Markets | `OpportunityScannerPanel` |
| `POST /intelligence/opportunities` | On-demand | API contract available | Typed via `schema.d.ts` |
| `POST /intelligence/cross-market` | On-demand | Markets | `CrossMarketAndEventsPanel` |
| `POST /intelligence/events` | On-demand | Markets | `CrossMarketAndEventsPanel` |
| `POST /intelligence/digital-twin` | On-demand simulation | Risk (`Portfolio risk & Digital Twin`) | `DigitalTwinPanel` |
| `POST /intelligence/stress` | On-demand simulation | Risk (`Portfolio risk & Digital Twin`) | `DigitalTwinPanel` |
| `POST /intelligence/tail-risk` | On-demand simulation | Risk (`Portfolio risk & Digital Twin`) | `DigitalTwinPanel` |
| `POST /intelligence/execution-cost` | On-demand simulation | Risk (`Portfolio risk & Digital Twin`) | `DigitalTwinPanel` |
| `POST /intelligence/cash-flow` | On-demand simulation | Risk (`Portfolio risk & Digital Twin`) | `DigitalTwinPanel` |
| `GET /intelligence/knowledge-graph/snapshot` | Read (catalog + compliance) | Risk (`Portfolio risk & Digital Twin`) | `KnowledgeGraphPanel` |
| `POST /intelligence/knowledge-graph` | On-demand | API contract available | Typed via `schema.d.ts` |
| `GET /intelligence/portfolios` | Read (Postgres `platform.portfolios`) | Risk (`Mandates & allocation`) | `usePortfoliosQuery`, `PortfolioMandatesPanel` |
| `POST /intelligence/portfolios` | Persist (create only) | Risk (`Mandates & allocation`) | `PortfolioMandatesPanel` |
| `POST /intelligence/portfolios/{name}/check-policy` | Read-only check | Risk (`Mandates & allocation`) | `PortfolioMandatesPanel` |
| `POST /intelligence/allocate` | On-demand | Risk (`Mandates & allocation`) | `PortfolioMandatesPanel` |
| `POST /intelligence/uncertainty` | On-demand | Risk (`Mandates & allocation`) | `PortfolioMandatesPanel` |
| `POST /intelligence/research-factory` | Optional Graveyard archive | Research (`Experiments`) | `ResearchFactoryPanel` |
| `POST /intelligence/laboratory` | On-demand competition | Research (`Strategy Lab`) | `LaboratoryPanel` |
| `GET /intelligence/marketplace/snapshot` | Computed (catalog) | Research (`Strategy Lab`) | `LaboratoryPanel` |
| `POST /intelligence/marketplace` | On-demand | API contract available | Typed via `schema.d.ts` |
| `POST /intelligence/select-strategies` | On-demand | Research (`Strategy Lab`) | `LaboratoryPanel` |
| `POST /intelligence/dna` | On-demand | Research (`Strategy DNA`) | `DnaCapacityPanel` |
| `GET /intelligence/capacity/{strategy_name}` | Computed (catalog) | Research (`Strategy DNA`) | `DnaCapacityPanel` |
| `POST /intelligence/capacity` | On-demand | API contract available | Typed via `schema.d.ts` |
| `GET /intelligence/graveyard` | Read (Postgres `platform.strategy_graveyard`) | Research (`Overview`, `Experiments`, `Graveyard`) | `useGraveyardQuery`, `GraveyardPanel` |
| `POST /intelligence/graveyard` | Persist | Research (`Graveyard`) | `GraveyardPanel` |
| `POST /intelligence/replay` | On-demand SHA-256 manifest | Research (`Replay & Markets`) | `ReplayPanel` |
| `POST /intelligence/counterfactual` | On-demand | Signals | `DecisionsAndCounterfactuals` |
| `POST /intelligence/copilot/ask` | Read-only (Postgres evidence) | Global TopBar Drawer | `CopilotDrawer` |
| `POST /intelligence/agents/dispatch` | Read-only / permission-checked | Research (`Agents`) | `RoleAgentsPanel` |
| `GET /compliance/impact` | Read (bi-temporal verdicts) | Desk, ActionInbox, Compliance | `useComplianceImpactQuery`, `PortfolioImpactPanel` |
| `GET /compliance/verdicts/{symbol}` | Read (bi-temporal verdicts) | SymbolDrawer, Compliance | `MethodologyComparePanel` |
| `POST /compliance/evaluate` | Optional persist | Compliance (`Methodology & verdicts`) | `MethodologyComparePanel` |
| `POST /compliance/compare` | On-demand | Compliance (`Methodology & verdicts`) | `MethodologyComparePanel` |
| `GET /compliance/audit-report` | Read (Postgres) | Compliance (`Purification & audit report`) | `AaoifiAndAuditPanel` |
| `POST /ledger/purification/aaoifi-per-share` | On-demand calculation | Compliance (`Purification & audit report`) | `AaoifiAndAuditPanel` |
| `GET /data-quality/reliability/{symbol}` | Computed (cached closes) | SymbolDrawer, Markets, Opportunities, System | `RegimeAndReliabilityStrip`, `OperationalReadiness` |

## 3. Shared Intelligence Components
- **`DecisionDetail` / `DecisionDrawer`**: Single reusable explanation contract for every `TradeDecision` across Desk, Command Center, Orders, Positions, Opportunities, Signals, Risk, and Audit.
- **`EvaluateDecisionDialog`**: Runs fail-closed evaluation without submitting broker orders; ticket handoff requires an explicit user click on authorized decisions.
- **`CopilotDrawer`**: Read-only Q&A grounded strictly in persisted Postgres records with explicit citation chips.
- **`RegimeProbBar`**: Accessible segmented probability breakdown for trending / ranging / volatile states.

## 4. Product & Safety Boundaries
- **Paper, long-only, cash-only, no leverage, no derivatives**: Preserved throughout all forms, simulations, and labels.
- **Portfolio Mandates (not separate accounts)**: `/intelligence/portfolios` supports create, list, and policy validation only — no fabricated edit/delete actions or claims of separate broker ledgers.
- **Evaluation != Order Execution**: `POST /intelligence/evaluate-decision` never submits orders. Only `OrderTicket.tsx` submits broker orders.
- **Mobile safety (`src/shell/mobile.ts`)**: Full monitoring, risk, compliance, signals, and emergency kill switch remain accessible on mobile; mutating order/strategy/settings views require desktop viewport.
- **Generated types only**: All API calls use `openapi-fetch` / `openapi-react-query` against `src/api/schema.d.ts`, enforced by `.github/workflows/check.yml` (`api-contract`).

## 5. Acceptance Verification
- Backend: `ruff check`, `ruff format --check`, `mypy`, `deptry`, `alembic heads` (`e1a7c4d5f632`), `pytest`.
- Frontend: `biome check src`, `tsc --noEmit`, `vitest run` (`workspaces.test.ts`, `intelligence.test.tsx`, `refactor.test.tsx`, `killswitch.test.tsx`, etc.), `vite build`, and live OpenAPI diff verification.
- Visual QA: Desktop dark + light themes and 390px mobile viewport across all 5 workspaces in Chrome.
