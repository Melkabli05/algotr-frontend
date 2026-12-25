import {
  Button,
  Callout,
  Collapse,
  Drawer,
  FormGroup,
  InputGroup,
  Position,
  Tag,
} from "@blueprintjs/core";
import { useState } from "react";
import { api, detail } from "../../api/client";
import type { components } from "../../api/schema";
import { normalizeSymbol } from "../../forms/validation";
import { usePhone } from "../../shell/mobile";
import { StatusBadge } from "../StatusBadge";

type CopilotAnswer = components["schemas"]["CopilotAnswer"];

const QUICK_PROMPTS = [
  "Why was the last order rejected?",
  "What is driving portfolio risk?",
  "Which strategies are deteriorating?",
  "Check Shariah compliance status",
  "System summary",
];

/**
 * Read-only Evidence Copilot side sheet grounded solely in persisted Postgres records.
 * Never invents explanations or submits trading actions.
 */
export function CopilotDrawer({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const phone = usePhone();
  const [question, setQuestion] = useState("");
  const [symbol, setSymbol] = useState("");
  const [showRaw, setShowRaw] = useState(false);
  const [answer, setAnswer] = useState<CopilotAnswer | null>(null);

  const ask = api.useMutation("post", "/intelligence/copilot/ask", {
    onSuccess: (data) => {
      setAnswer(data);
      setShowRaw(false);
    },
  });

  const submitQuestion = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    setQuestion(trimmed);
    const cleanSymbol = normalizeSymbol(symbol);
    ask.mutate({
      body: {
        question: trimmed,
        symbol: cleanSymbol || null,
        limit: 10,
      },
    });
  };

  return (
    <Drawer
      className="m3-side-sheet"
      isOpen={isOpen}
      onClose={onClose}
      position={Position.RIGHT}
      size={phone ? "100%" : "480px"}
      title="Evidence Copilot"
      icon="chat"
    >
      <div className="drawer-pad stack">
        <Callout intent="primary" compact icon="shield">
          <div className="panel-head">
            <span>
              Read-only Q&amp;A grounded in persisted decisions, risk breakers, compliance verdicts,
              and drift records. Cannot place orders or bypass authorization gates.
            </span>
            <StatusBadge kind="dataNature" value="historical" label="Read-only" compact />
          </div>
        </Callout>

        <fieldset
          className="m3-copilot-chip-row"
          style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}
          aria-label="Suggested questions"
        >
          {QUICK_PROMPTS.map((prompt) => (
            <Button
              key={prompt}
              small
              outlined
              className="m3-filter-chip"
              disabled={ask.isPending}
              onClick={() => submitQuestion(prompt)}
            >
              {prompt}
            </Button>
          ))}
        </fieldset>

        <form
          className="stack-sm"
          onSubmit={(event) => {
            event.preventDefault();
            submitQuestion(question);
          }}
        >
          <FormGroup label="Question" labelFor="copilot-question" className="m-0">
            <InputGroup
              id="copilot-question"
              placeholder="Ask about a rejection, holding, risk breaker, or verdict…"
              value={question}
              onValueChange={setQuestion}
            />
          </FormGroup>
          <div className="row">
            <InputGroup
              placeholder="Optional symbol (e.g. SPUS)"
              aria-label="Filter symbol"
              value={symbol}
              onValueChange={setSymbol}
              className="grow"
            />
            <Button
              type="submit"
              intent="primary"
              icon="send-message"
              loading={ask.isPending}
              disabled={!question.trim()}
            >
              Ask
            </Button>
          </div>
        </form>

        {ask.isError ? (
          <Callout intent="danger" compact icon="error">
            {detail(ask.error)}
          </Callout>
        ) : null}

        {answer ? (
          <section className="m3-sub-card stack-sm" aria-label="Copilot answer" aria-live="polite">
            <div className="panel-head">
              <Tag minimal round intent="primary">
                {answer.intent.replaceAll("_", " ")}
              </Tag>
              <span className="muted num">
                {answer.citations.length} citation{answer.citations.length === 1 ? "" : "s"}
              </span>
            </div>
            <p className="m-0" style={{ whiteSpace: "pre-wrap" }}>
              {answer.answer}
            </p>
            {answer.citations.length > 0 ? (
              <div className="stack-xs">
                <span className="figure-label">Citations</span>
                <ul className="m3-citation-list">
                  {answer.citations.map((cite) => (
                    <li key={cite} className="m3-citation-chip">
                      {cite}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <div>
              <Button
                small
                minimal
                rightIcon={showRaw ? "chevron-up" : "chevron-down"}
                onClick={() => setShowRaw((v) => !v)}
              >
                {showRaw ? "Hide raw evidence" : "Inspect raw evidence"}
              </Button>
              <Collapse isOpen={showRaw}>
                <pre className="payload mt-2">{JSON.stringify(answer.evidence, null, 2)}</pre>
              </Collapse>
            </div>
          </section>
        ) : null}
      </div>
    </Drawer>
  );
}
