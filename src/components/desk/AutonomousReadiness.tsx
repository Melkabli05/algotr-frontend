import { Callout, Tag } from "@blueprintjs/core";
import { api } from "../../api/client";
import { SectionCard } from "../SectionCard";

export function AutonomousReadiness() {
  const readiness = api.useQuery("get", "/systematic/readiness", undefined, {
    refetchInterval: 60000,
  });
  const data = readiness.isError ? undefined : readiness.data;
  return (
    <SectionCard
      title="Autonomous operations"
      info="A consolidated evidence check, not trading authorization."
    >
      <Callout compact intent={data?.state === "blocked" ? "danger" : "warning"}>
        <strong>
          {readiness.isError ? "Readiness unavailable" : (data?.state ?? "Checking readiness")}
        </strong>
        <div>Trading authorization: Not verified</div>
      </Callout>
      {data?.checked_at ? (
        <span className="muted caption">Checked {new Date(data.checked_at).toLocaleString()}</span>
      ) : null}
      {data?.checks?.length ? (
        <div className="stack-xs">
          {data.checks.map((check) => (
            <div className="m3-sub-card stack-xs" key={check.name}>
              <div className="panel-head">
                <strong>{check.name}</strong>
                <Tag
                  minimal
                  intent={
                    check.state === "blocked"
                      ? "danger"
                      : check.state === "degraded"
                        ? "warning"
                        : check.state === "clear"
                          ? "success"
                          : "none"
                  }
                >
                  {check.state}
                </Tag>
              </div>
              <span className="muted">{check.detail}</span>
            </div>
          ))}
        </div>
      ) : (
        data?.reasons?.map((reason) => <div key={reason}>{reason}</div>)
      )}
    </SectionCard>
  );
}
