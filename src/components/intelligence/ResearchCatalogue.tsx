import { Callout, Tag } from "@blueprintjs/core";
import { api } from "../../api/client";
import { Loadable } from "../Loadable";
import { SectionCard } from "../SectionCard";

const statusLabel = (status: string) => status.replaceAll("_", " ");

export function ResearchCatalogue() {
  const benchmarks = api.useQuery("get", "/systematic/ai-benchmarks");
  const models = api.useQuery("get", "/systematic/ai-challengers");
  const strategies = api.useQuery("get", "/systematic/research-catalog");
  return (
    <div className="stack">
      <Callout compact icon="info-sign">
        Research evidence does not authorize trading. Evaluation results may use synthetic data.
      </Callout>
      <SectionCard
        title="Comparative benchmarks"
        subtitle="Matching dataset and evaluation configuration"
      >
        <Loadable
          query={benchmarks}
          isEmpty={benchmarks.data?.length === 0}
          empty="No comparable evaluations recorded."
        >
          {benchmarks.data?.map((group) => (
            <details key={group.comparison_id} className="panel stack-sm">
              <summary>
                {group.results.length} evaluated or attempted candidates ·{" "}
                {group.data_hash.slice(0, 12)}
              </summary>
              <Tag minimal>Research only</Tag>
              <p className="muted">
                {group.matched_samples
                  ? "Scored samples match across successful evaluations."
                  : "Matching scored samples not verified."}{" "}
                No winner or trading authorization inferred.
              </p>
              <div style={{ overflowX: "auto" }}>
                <table className="bp6-html-table bp6-html-table-striped">
                  <thead>
                    <tr>
                      <th>Model</th>
                      <th>Status</th>
                      <th>Rank IC</th>
                      <th>Seconds</th>
                    </tr>
                  </thead>
                  <tbody>
                    {group.results.map((result) => {
                      const metrics = result.latest?.metrics;
                      const ic =
                        metrics && typeof metrics === "object" && "mean_rank_ic" in metrics
                          ? metrics.mean_rank_ic
                          : null;
                      return (
                        <tr key={result.model}>
                          <td>{result.model}</td>
                          <td>{statusLabel(result.status)}</td>
                          <td>
                            {typeof ic === "number" && Number.isFinite(ic)
                              ? ic.toFixed(4)
                              : "Unavailable"}
                          </td>
                          <td>
                            {typeof result.latest?.seconds === "number"
                              ? result.latest.seconds.toFixed(1)
                              : "Unavailable"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <details>
                <summary>Configuration and evidence</summary>
                <pre style={{ overflow: "auto", maxHeight: 320 }}>
                  {JSON.stringify(group, null, 2)}
                </pre>
              </details>
            </details>
          ))}
        </Loadable>
      </SectionCard>
      <SectionCard title="AI challengers" subtitle="Offline model evaluations">
        <Loadable query={models} isEmpty={models.data?.length === 0} empty="No models reported.">
          {models.data?.map((model) => (
            <details key={model.model} className="panel stack-sm">
              <summary>
                {model.model} · {statusLabel(model.status)}
              </summary>
              <p>{model.description}</p>
              <Tag minimal>Research only</Tag>
              {model.latest ? (
                <div className="stack-xs">
                  {typeof model.latest.error === "string" ? (
                    <Callout intent="warning" compact>
                      {model.latest.error}
                    </Callout>
                  ) : null}
                  {typeof model.latest.metrics === "object" && model.latest.metrics !== null ? (
                    <dl>
                      {Object.entries(model.latest.metrics)
                        .filter(
                          ([, value]) =>
                            typeof value === "number" ||
                            typeof value === "string" ||
                            value === null,
                        )
                        .map(([key, value]) => (
                          <div className="row" key={key}>
                            <dt className="grow">{statusLabel(key)}</dt>
                            <dd className="num">
                              {typeof value === "number"
                                ? Number.isFinite(value)
                                  ? value.toPrecision(4)
                                  : "Unavailable"
                                : (value ?? "Unavailable")}
                            </dd>
                          </div>
                        ))}
                    </dl>
                  ) : null}
                  <details>
                    <summary>Evaluation provenance and audit evidence</summary>
                    <pre style={{ overflow: "auto", maxHeight: 320 }}>
                      {JSON.stringify(model.latest, null, 2)}
                    </pre>
                  </details>
                </div>
              ) : (
                <p className="muted">No evaluation evidence reported.</p>
              )}
            </details>
          ))}
        </Loadable>
      </SectionCard>
      <SectionCard title="Strategy research catalogue" subtitle="Data requirements and evidence">
        <Loadable
          query={strategies}
          isEmpty={strategies.data?.length === 0}
          empty="No candidates reported."
        >
          {strategies.data?.map((strategy) => (
            <details key={strategy.id} className="panel stack-sm">
              <summary>
                {strategy.display_name} · {statusLabel(strategy.status)}
              </summary>
              <Tag minimal>{strategy.trading_eligible ? "Trading eligible" : "Research only"}</Tag>
              <p>{strategy.hypothesis}</p>
              <p>{strategy.method}</p>
              <strong>Required data</strong>
              <ul>
                {strategy.required_data.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
              <strong>Data gaps</strong>
              {strategy.current_data_gaps.length ? (
                <ul>
                  {strategy.current_data_gaps.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              ) : (
                <p>No gaps reported.</p>
              )}
              <strong>Evidence</strong>
              <ul>
                {strategy.evidence.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
              <p className="muted">{strategy.notes}</p>
            </details>
          ))}
        </Loadable>
      </SectionCard>
    </div>
  );
}
