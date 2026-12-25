import {
  Button,
  Callout,
  Dialog,
  DialogBody,
  DialogFooter,
  FormGroup,
  InputGroup,
} from "@blueprintjs/core";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import { api, detail } from "../api/client";
import { invalidateAutomation } from "../api/invalidation";
import { useAutomationQuery } from "../api/queries";
import { StatusBadge } from "../components/StatusBadge";
import { percent, time } from "../format";
import { matchesPhrase } from "../forms/validation";
import { notifySuccess } from "../toaster";

const CRITICAL = new Set(["defensive", "flatten"]);

const WHY: Record<string, string> = {
  watch: "the autopilot's drawdown passed a quarter of its limit",
  reduce: "the drawdown passed the reduce point, so new targets are cut to half size",
  defensive: "the drawdown passed three quarters of its limit, so the autopilot only sells",
  flatten: "the drawdown reached its limit, so the autopilot sold what it held",
};

export function Recovery() {
  const navigate = useNavigate();
  const client = useQueryClient();
  const automation = useAutomationQuery();
  const [asked, setAsked] = useState(false);
  const [typed, setTyped] = useState("");
  const resume = api.useMutation("post", "/systematic/automation/resume", {
    onSuccess: () => {
      void invalidateAutomation(client);
      void notifySuccess("Autopilot resumed");
      setAsked(false);
      setTyped("");
    },
  });
  const found = automation.data;
  if (!found) return null;
  const state = found.kill_state ?? "normal";
  const halted = found.halted;
  if (!halted && !CRITICAL.has(state)) return null;
  const last = found.runs?.[0];
  const sold = (last?.executed ?? []).filter((order) => order.side === "sell").length;
  const bought = (last?.executed ?? []).filter((order) => order.side === "buy").length;
  const severe = Boolean(halted) || state === "flatten" || state === "defensive";
  return (
    <section aria-label="Autopilot recovery status" role="alert">
      <Callout
        intent={severe ? "danger" : "warning"}
        icon="warning-sign"
        title={
          halted || state === "flatten"
            ? `KILL — drawdown ${percent(found.book.drawdown)} (threshold ${percent(found.config.max_drawdown, 0)})${last ? ` at ${time(last.time)}` : ""}`
            : `CRITICAL — drawdown ${percent(found.book.drawdown)} (sells only from ${percent(found.config.max_drawdown * 0.75)})`
        }
      >
        <div className="m3-badge-row mb-1">
          <StatusBadge kind="risk" value={halted ? "halted" : state} compact />
          <span className="muted caption">
            Drawdown {percent(found.book.drawdown)} of {percent(found.config.max_drawdown, 0)} limit
          </span>
        </div>
        <p className="my-1">
          <strong>Why:</strong> {halted ?? WHY[state] ?? state}. Drawdown{" "}
          {percent(found.book.drawdown)} of a {percent(found.config.max_drawdown, 0)} limit.
        </p>
        {last ? (
          <p className="my-1">
            <strong>Already done:</strong> last run {time(last.time)} was {last.status}
            {last.executed?.length ? `, ${sold} sells and ${bought} buys sent` : ", no orders sent"}
            {last.detail ? `: ${last.detail}` : ""}.
          </p>
        ) : null}
        <ol className="recovery-list">
          <li>Read the risk events that led here.</li>
          <li>Check positions and the ledger against Alpaca.</li>
          <li>
            {halted
              ? "Resume once the cause is understood; the drawdown restarts from today's value."
              : "The step clears by itself as the drawdown recovers; nothing to switch."}
          </li>
        </ol>
        <div className="row">
          <Button small outlined icon="shield" onClick={() => navigate("/risk")}>
            Risk events
          </Button>
          <Button small outlined icon="comparison" onClick={() => navigate("/reconciliation")}>
            Reconciliation
          </Button>
          {halted ? (
            <Button small intent="primary" icon="play" onClick={() => setAsked(true)}>
              Resume autopilot
            </Button>
          ) : null}
        </div>
        <Dialog
          isOpen={asked}
          onClose={() => {
            setAsked(false);
            setTyped("");
          }}
          title="Resume the autopilot"
        >
          <DialogBody>
            <p>
              The autopilot starts trading again at its next run, with its drawdown measured from
              today.
            </p>
            <FormGroup
              label="Type RESUME to confirm"
              labelFor="recovery-resume-confirm"
              intent={typed.trim() && !matchesPhrase(typed, "RESUME") ? "danger" : "none"}
              helperText={
                typed.trim() && !matchesPhrase(typed, "RESUME")
                  ? "Must match RESUME (case-insensitive)."
                  : "Case-insensitive confirmation."
              }
            >
              <InputGroup
                id="recovery-resume-confirm"
                value={typed}
                onValueChange={setTyped}
                placeholder="RESUME"
                intent={typed.trim() && !matchesPhrase(typed, "RESUME") ? "danger" : "none"}
                aria-invalid={Boolean(typed.trim() && !matchesPhrase(typed, "RESUME"))}
                autoFocus
              />
            </FormGroup>
            {resume.isError ? <Callout intent="danger">{detail(resume.error)}</Callout> : null}
          </DialogBody>
          <DialogFooter
            actions={
              <>
                <Button
                  onClick={() => {
                    setAsked(false);
                    setTyped("");
                  }}
                >
                  Cancel
                </Button>
                <Button
                  intent="primary"
                  disabled={!matchesPhrase(typed, "RESUME")}
                  loading={resume.isPending}
                  onClick={() => resume.mutate({})}
                >
                  Resume
                </Button>
              </>
            }
          />
        </Dialog>
      </Callout>
    </section>
  );
}
