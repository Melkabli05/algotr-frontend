import { Callout } from "@blueprintjs/core";
import { api } from "../../api/client";
import { useAccountQuery, useAutomationQuery } from "../../api/queries";
import { SectionCard } from "../SectionCard";

export function AutonomousReadiness() {
  const readiness = api.useQuery("get", "/systematic/readiness", undefined, {
    refetchInterval: 60000,
  });
  const account = useAccountQuery();
  const automation = useAutomationQuery();
  const a = account.isError ? undefined : account.data;
  const s = automation.isError ? undefined : automation.data;
  return (
    <SectionCard
      title="Autonomous operations"
      info="Configuration and reported blockers are not proof of trading authorization."
    >
      <Callout compact intent={readiness.data?.state === "blocked" ? "danger" : "warning"}>
        {readiness.isError
          ? "Readiness unavailable"
          : (readiness.data?.state ?? "Checking readiness")}
        {readiness.data?.reasons?.map((reason) => (
          <div key={reason}>{reason}</div>
        ))}
      </Callout>
      <div className="m3-stat-grid">
        <div>
          <span className="muted">Account environment</span>
          <div>{a ? (a.paper ? "Paper" : "Live") : "Unknown"}</div>
        </div>
        <div>
          <span className="muted">Automation mode</span>
          <div>{s?.config.mode ?? "Unknown"}</div>
        </div>
        <div>
          <span className="muted">Broker restriction</span>
          <div>{a ? (a.trading_blocked ? "Blocked" : "No block reported") : "Unknown"}</div>
        </div>
        <div>
          <span className="muted">Automation halt</span>
          <div>{s ? (s.halted ?? "No halt reported") : "Unknown"}</div>
        </div>
        <div>
          <span className="muted">Kill state</span>
          <div>{s?.kill_state ?? "Unknown"}</div>
        </div>
        <div>
          <span className="muted">Trading authorization</span>
          <div>
            {a?.trading_blocked || s?.halted || s?.config.mode === "off"
              ? "Blocked or disabled"
              : "Not verified"}
          </div>
        </div>
      </div>
    </SectionCard>
  );
}
