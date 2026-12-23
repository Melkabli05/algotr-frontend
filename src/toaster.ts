import { type ActionProps, Intent, OverlayToaster, type Toaster } from "@blueprintjs/core";

let found: Promise<Toaster> | undefined;

export function toaster(): Promise<Toaster> {
  found ??= OverlayToaster.create({ position: "bottom-right" });
  return found;
}

export async function notifySuccess(message: string, action?: ActionProps): Promise<void> {
  const host = await toaster();
  host.show({
    message,
    intent: Intent.SUCCESS,
    icon: "tick-circle",
    timeout: action ? 5000 : 3500,
    action,
  });
}

export async function notifyInfo(message: string, action?: ActionProps): Promise<void> {
  const host = await toaster();
  host.show({
    message,
    intent: Intent.NONE,
    icon: "info-sign",
    timeout: action ? 5000 : 3500,
    action,
  });
}

export async function notifyError(message: string): Promise<void> {
  const host = await toaster();
  host.show({
    message,
    intent: Intent.DANGER,
    icon: "error",
    timeout: 5500,
  });
}

export interface UndoTask {
  cancel: () => boolean;
  flush: () => void;
}

export function createUndoTimer(
  onCommit: () => void,
  onUndo?: () => void,
  delayMs = 5000,
): UndoTask {
  let settled = false;
  const timer = setTimeout(() => {
    if (settled) return;
    settled = true;
    onCommit();
  }, delayMs);

  return {
    cancel: () => {
      if (settled) return false;
      settled = true;
      clearTimeout(timer);
      onUndo?.();
      return true;
    },
    flush: () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      onCommit();
    },
  };
}

export function scheduleUndoable({
  message,
  delayMs = 5000,
  onCommit,
  onUndo,
}: {
  message: string;
  delayMs?: number;
  onCommit: () => void;
  onUndo?: () => void;
}): UndoTask {
  const task = createUndoTimer(onCommit, onUndo, delayMs);
  void toaster().then((host) => {
    host.show({
      message,
      intent: Intent.NONE,
      icon: "undo",
      timeout: delayMs,
      action: {
        text: "Undo",
        onClick: () => {
          task.cancel();
        },
      },
    });
  });
  return task;
}
