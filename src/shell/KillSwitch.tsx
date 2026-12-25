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
import { api, detail } from "../api/client";
import { invalidateAutomation, invalidateTrading } from "../api/invalidation";
import { useAutomationQuery } from "../api/queries";
import { matchesPhrase, validateReason } from "../forms/validation";
import { useCommand } from "./commands";
import { HotkeyTip } from "./HotkeyTip";

const WORD = "HALT";

export function KillSwitch() {
  const [step, setStep] = useState<0 | 1 | 2>(0);
  useCommand("halt", () => setStep(1));
  const [reason, setReason] = useState("");
  const [typed, setTyped] = useState("");
  const client = useQueryClient();
  const automation = useAutomationQuery();
  const halt = api.useMutation("post", "/systematic/automation/halt", {
    onSuccess: () => {
      setStep(0);
      void invalidateAutomation(client);
      void invalidateTrading(client);
    },
  });
  const resume = api.useMutation("post", "/systematic/automation/resume", {
    onSuccess: () => {
      void invalidateAutomation(client);
    },
  });
  const close = () => {
    setStep(0);
    setReason("");
    setTyped("");
    halt.reset();
  };
  const reasonError = validateReason(reason, 3);
  const reasonBad = reason.trim().length > 0 && reasonError !== null;
  const wordMatches = matchesPhrase(typed, WORD);
  const wordBad = typed.trim().length > 0 && !wordMatches;

  if (automation.data?.halted) {
    return (
      <Button
        className="kill-btn"
        style={{ minWidth: 44, minHeight: 44 }}
        intent="warning"
        icon="play"
        aria-label="Resume autopilot"
        title="Autopilot halted — resume trading"
        loading={resume.isPending}
        onClick={() => resume.mutate({})}
      >
        Resume autopilot
      </Button>
    );
  }
  const killState = automation.data?.kill_state ?? "normal";
  return (
    <>
      <HotkeyTip combo="esc esc">
        <Button
          className="kill-btn"
          style={{ minWidth: 44, minHeight: 44 }}
          intent="danger"
          icon="stop"
          aria-label="Kill switch"
          title={`Kill switch (state: ${killState})`}
          onClick={() => setStep(1)}
        >
          Kill switch
        </Button>
      </HotkeyTip>
      <Dialog
        className="m3-danger-dialog"
        isOpen={step > 0}
        onClose={close}
        title="Kill switch"
        icon="stop"
        autoFocus
        enforceFocus
        shouldReturnFocusOnClose
      >
        <DialogBody>
          {step === 1 ? (
            <p>
              Engages the global kill switch: open orders are canceled, every position is sold,
              hand-placed ones included, and nothing trades until Resume.
            </p>
          ) : (
            <>
              <FormGroup
                label="Reason"
                labelFor="halt-reason"
                intent={reasonBad ? "danger" : "none"}
                helperText={
                  reasonBad ? reasonError : "Recorded in the audit log (at least 3 characters)."
                }
              >
                <InputGroup
                  id="halt-reason"
                  value={reason}
                  intent={reasonBad ? "danger" : "none"}
                  onValueChange={setReason}
                  placeholder="Why trading stops"
                  inputRef={(el) => {
                    if (el) el.setAttribute("aria-invalid", reasonBad ? "true" : "false");
                  }}
                  autoFocus
                />
              </FormGroup>
              <FormGroup
                label={`Type ${WORD} to confirm`}
                labelFor="halt-word"
                intent={wordBad ? "danger" : wordMatches ? "success" : "none"}
                helperText={
                  wordMatches ? "Confirmation matches." : "Case-insensitive exact word required."
                }
              >
                <InputGroup
                  id="halt-word"
                  value={typed}
                  intent={wordBad ? "danger" : "none"}
                  onValueChange={setTyped}
                  placeholder={WORD}
                  inputRef={(el) => {
                    if (el) el.setAttribute("aria-invalid", wordBad ? "true" : "false");
                  }}
                />
              </FormGroup>
              {halt.error ? <Callout intent="danger">{detail(halt.error)}</Callout> : null}
            </>
          )}
        </DialogBody>
        <DialogFooter
          actions={
            <>
              <Button onClick={close}>Cancel</Button>
              {step === 1 ? (
                <Button intent="danger" onClick={() => setStep(2)}>
                  Continue
                </Button>
              ) : (
                <Button
                  intent="danger"
                  disabled={!wordMatches || reasonError !== null}
                  loading={halt.isPending}
                  onClick={() => halt.mutate({ body: { reason: reason.trim() } })}
                >
                  Sell and halt
                </Button>
              )}
            </>
          }
        />
      </Dialog>
    </>
  );
}
