import { Button, Dialog, DialogBody, DialogFooter, NumericInput } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import { INDICATORS } from "./catalog";

export function IndicatorSettings({
  name,
  current,
  onApply,
  onReset,
  onClose,
}: {
  name: string | null;
  current: number[];
  onApply: (name: string, params: number[]) => void;
  onReset: (name: string) => void;
  onClose: () => void;
}) {
  const [values, setValues] = useState<number[]>(current);
  useEffect(() => setValues(current), [current]);
  const info = INDICATORS.find((item) => item.name === name);
  return (
    <Dialog
      isOpen={name != null}
      onClose={onClose}
      title={info ? `${info.label} settings` : "Settings"}
      className="m3-dialog-sm"
    >
      <DialogBody>
        {values.length ? (
          <div className="stack">
            {values
              .map((value, index) => ({
                value,
                id: `value-${index + 1}`,
                index,
                label: info?.paramLabels[index] ?? `Value ${index + 1}`,
              }))
              .map((item) => (
                <div key={item.id} className="row">
                  <span className="grow">{item.label}</span>
                  <NumericInput
                    aria-label={item.label}
                    value={item.value}
                    min={1}
                    stepSize={1}
                    className="field-xs"
                    onValueChange={(next) =>
                      setValues((all) =>
                        all.map((entry, at) =>
                          at === item.index && Number.isFinite(next) ? next : entry,
                        ),
                      )
                    }
                  />
                </div>
              ))}
            <p className="muted">
              Lengths and multipliers, in the order the legend shows them. Defaults come back with
              Reset.
            </p>
          </div>
        ) : (
          <p className="muted">This indicator has no settings.</p>
        )}
      </DialogBody>
      <DialogFooter
        actions={
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button text="Reset" onClick={() => name && onReset(name)} />
            <Button
              intent="primary"
              text="Apply"
              disabled={!values.length}
              onClick={() => name && onApply(name, values)}
            />
          </>
        }
      />
    </Dialog>
  );
}
