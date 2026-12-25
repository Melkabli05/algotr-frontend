import { Button, Icon, PopoverNext } from "@blueprintjs/core";
import { useState } from "react";
import { useNavigate } from "react-router";
import { api } from "../../api/client";
import {
  useAutomationQuery,
  useSystematicOverviewQuery,
  useSystemStatusQuery,
} from "../../api/queries";
import { percent } from "../../format";
import {
  buildRiskMeters,
  type CheckLevel,
  resolveKillBanner,
  summarizeStrategies,
  summarizeSystemChecks,
} from "./riskStatusModel";

interface Props {
  equity: number;
  invested: number;
  dayPl: number;
  lastEquity: number;
}

function checkIcon(level: CheckLevel): "tick-circle" | "warning-sign" | "error" {
  if (level === "ok") return "tick-circle";
  if (level === "warn") return "warning-sign";
  return "error";
}

function checkToneClass(level: CheckLevel): string {
  if (level === "ok") return "gain";
  if (level === "warn") return "warn-text";
  return "loss";
}

export function RiskStatusStrip({ equity, invested, dayPl, lastEquity }: Props) {
  const navigate = useNavigate();
  const [systemOpen, setSystemOpen] = useState(false);
  const [strategiesOpen, setStrategiesOpen] = useState(false);

  const automation = useAutomationQuery();
  const limits = api.useQuery("get", "/orders/limits", undefined, { staleTime: 60_000 });
  const status = useSystemStatusQuery();
  const overview = useSystematicOverviewQuery();

  const meters = buildRiskMeters({
    equity,
    invested,
    dayPl,
    lastEquity,
    dailyLossLimit: limits.data?.limits.daily_loss,
    drawdown: automation.data?.book.drawdown,
    maxDrawdown: automation.data?.config.max_drawdown,
  });

  const killBanner = resolveKillBanner(automation.data?.kill_state, automation.data?.halted);
  const strategies = summarizeStrategies(overview.data?.strategies, overview.data?.ensemble_active);
  const health = summarizeSystemChecks(status.data?.checks, status.isLoading, status.isError);

  const hasActiveStrategies = strategies.runningCount > 0 || strategies.ensembleActive;
  const healthIcon =
    health.intent === "danger"
      ? "error"
      : health.intent === "warning"
        ? "warning-sign"
        : health.intent === "success"
          ? "tick-circle"
          : "pulse";

  return (
    <section
      className={`panel risk-status-strip${killBanner.elevated ? " panel-warn" : ""}`}
      aria-label="Risk and system status"
    >
      {killBanner.elevated ? (
        <div
          className={`risk-strip-kill ${killBanner.intent === "danger" ? "is-danger" : "is-warn"}`}
          role="alert"
        >
          <div className="risk-strip-kill-copy">
            <Icon
              icon={killBanner.intent === "danger" ? "error" : "warning-sign"}
              size={14}
              aria-hidden="true"
            />
            <strong>{killBanner.label}</strong>
            {killBanner.detail ? <span className="muted">· {killBanner.detail}</span> : null}
          </div>
          <Button minimal small rightIcon="arrow-right" onClick={() => navigate("/risk")}>
            Risk controls
          </Button>
        </div>
      ) : null}

      <div className="risk-strip-row">
        <div className="risk-strip-meters">
          {meters.map((item) => (
            <div key={item.id} className="risk-strip-meter-item">
              <div className="risk-strip-meter-head">
                <span className="risk-strip-meter-label">{item.label}</span>
                <span
                  className={`num risk-strip-meter-value${
                    item.tone === "critical" ? " loss" : item.tone === "warn" ? " warn-text" : ""
                  }`}
                >
                  {percent(item.value)}
                  <span className="muted"> / {percent(item.limit, 0)}</span>
                </span>
              </div>
              <meter
                className="meter risk-strip-meter"
                aria-label={`${item.label}: ${percent(item.value)} of ${percent(item.limit, 0)}`}
                min={0}
                max={1}
                low={0.5}
                high={0.9}
                optimum={0}
                value={item.ratio}
              />
            </div>
          ))}
        </div>

        <div className="risk-strip-divider" aria-hidden="true" />

        <div className="risk-strip-actions">
          {hasActiveStrategies ? (
            <PopoverNext
              isOpen={strategiesOpen}
              onInteraction={setStrategiesOpen}
              placement="bottom-end"
              content={
                <div className="risk-strip-popover stack-xs">
                  <div className="panel-head">
                    <strong className="risk-strip-popover-title">Running strategies</strong>
                    <Button
                      minimal
                      small
                      rightIcon="arrow-right"
                      onClick={() => {
                        setStrategiesOpen(false);
                        navigate("/strategies");
                      }}
                    >
                      Manage
                    </Button>
                  </div>
                  <ul className="risk-strip-check-list">
                    {strategies.items.map((item) => (
                      <li key={item.name} className="risk-strip-check-row">
                        <Icon
                          icon={item.passed ? "tick-circle" : "warning-sign"}
                          size={13}
                          className={item.passed ? "gain" : "warn-text"}
                          aria-hidden="true"
                        />
                        <span className="risk-strip-check-name">{item.title}</span>
                        <span className={`caption ${item.passed ? "muted" : "warn-text"}`}>
                          {item.passed ? "Pass" : "Review"}
                        </span>
                      </li>
                    ))}
                    {strategies.ensembleActive ? (
                      <li className="risk-strip-check-row">
                        <Icon icon="tick-circle" size={13} className="gain" aria-hidden="true" />
                        <span className="risk-strip-check-name">Agent ensemble</span>
                        <span className="caption muted">Active</span>
                      </li>
                    ) : null}
                  </ul>
                </div>
              }
            >
              <Button
                minimal
                small
                className="risk-strip-trigger"
                intent={strategies.reviewCount > 0 ? "warning" : "none"}
                icon="layout-auto"
                rightIcon="caret-down"
                aria-label={`Strategies: ${strategies.label}`}
              >
                <span className="risk-strip-trigger-key">Strategies</span>
                <span aria-hidden="true">·</span>
                <span>{strategies.label}</span>
              </Button>
            </PopoverNext>
          ) : (
            <Button
              minimal
              small
              className="risk-strip-trigger"
              icon="layout-auto"
              onClick={() => navigate("/strategies")}
              aria-label={`Strategies: ${strategies.label}. Open strategies`}
            >
              <span className="risk-strip-trigger-key">Strategies</span>
              <span aria-hidden="true">·</span>
              <span className="muted">{strategies.label}</span>
            </Button>
          )}

          <PopoverNext
            isOpen={systemOpen}
            onInteraction={setSystemOpen}
            placement="bottom-end"
            content={
              <div className="risk-strip-popover stack-xs">
                <div className="panel-head">
                  <strong className="risk-strip-popover-title">System diagnostics</strong>
                  <Button
                    minimal
                    small
                    rightIcon="arrow-right"
                    onClick={() => {
                      setSystemOpen(false);
                      navigate("/system");
                    }}
                  >
                    Open System
                  </Button>
                </div>

                {status.isError && health.total === 0 ? (
                  <p className="loss caption m-0">
                    Unable to load system checks while the API is offline.
                  </p>
                ) : health.total === 0 ? (
                  <p className="muted caption m-0">
                    {status.isLoading ? "Checking services…" : "No system checks reported."}
                  </p>
                ) : (
                  <>
                    {health.issues.length > 0 ? (
                      <ul className="risk-strip-check-list" aria-label="System issues">
                        {health.issues.map((check) => (
                          <li key={check.name} className="risk-strip-check-row">
                            <Icon
                              icon={checkIcon(check.level)}
                              size={13}
                              className={checkToneClass(check.level)}
                              aria-hidden="true"
                            />
                            <span className="risk-strip-check-name">{check.name}</span>
                            <span className="muted caption risk-strip-check-detail">
                              {check.detail}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : null}

                    {health.healthy.length > 0 ? (
                      health.issues.length > 0 ? (
                        <details className="risk-strip-healthy-details">
                          <summary className="muted caption">
                            {health.healthy.length} healthy{" "}
                            {health.healthy.length === 1 ? "check" : "checks"}
                          </summary>
                          <ul className="risk-strip-check-list" aria-label="Healthy system checks">
                            {health.healthy.map((check) => (
                              <li key={check.name} className="risk-strip-check-row">
                                <Icon
                                  icon="tick-circle"
                                  size={13}
                                  className="gain"
                                  aria-hidden="true"
                                />
                                <span className="risk-strip-check-name">{check.name}</span>
                                <span className="muted caption risk-strip-check-detail">
                                  {check.detail}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </details>
                      ) : (
                        <ul className="risk-strip-check-list" aria-label="Healthy system checks">
                          {health.healthy.map((check) => (
                            <li key={check.name} className="risk-strip-check-row">
                              <Icon
                                icon="tick-circle"
                                size={13}
                                className="gain"
                                aria-hidden="true"
                              />
                              <span className="risk-strip-check-name">{check.name}</span>
                              <span className="muted caption risk-strip-check-detail">
                                {check.detail}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )
                    ) : null}
                  </>
                )}
              </div>
            }
          >
            <Button
              minimal
              small
              className="risk-strip-trigger"
              intent={health.intent}
              icon={healthIcon}
              rightIcon="caret-down"
              aria-label={`System health: ${health.label}`}
            >
              <span className="risk-strip-trigger-key">System</span>
              <span aria-hidden="true">·</span>
              <span>{health.label}</span>
            </Button>
          </PopoverNext>
        </div>
      </div>
    </section>
  );
}
