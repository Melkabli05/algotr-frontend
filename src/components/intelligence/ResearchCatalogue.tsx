import { Callout, Tag } from "@blueprintjs/core";
import { api } from "../../api/client";
import { Loadable } from "../Loadable";
import { SectionCard } from "../SectionCard";

const statusLabel = (status: string) => status.replaceAll("_", " ");

export function ResearchCatalogue() {
  const models = api.useQuery("get", "/systematic/ai-challengers");
  const strategies = api.useQuery("get", "/systematic/research-catalog");
  return (
    <div className="stack">
      <Callout compact icon="info-sign">
        Research evidence does not authorize trading. Evaluation results may use synthetic data.
      </Callout>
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
                <pre style={{ overflow: "auto", maxHeight: 320 }}>
                  {JSON.stringify(model.latest, null, 2)}
                </pre>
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
