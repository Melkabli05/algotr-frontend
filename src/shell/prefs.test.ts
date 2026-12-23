import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isJargon } from "../components/Explained";
import { time } from "../format";
import { createUndoTimer } from "../toaster";
import { getTimezone, readPref, setTimezone, subscribeTimezone, writePref } from "./prefs";

describe("workspace preferences and reactive timezone", () => {
  beforeEach(() => {
    localStorage.clear();
    setTimezone("UTC");
  });

  afterEach(() => {
    localStorage.clear();
    setTimezone("local");
  });

  it("round-trips typed preferences and falls back on missing or invalid JSON", () => {
    expect(readPref("missing", "1M")).toBe("1M");
    writePref("period", "3M");
    expect(readPref("period", "1M")).toBe("3M");

    writePref("nav-collapsed", true);
    expect(readPref("nav-collapsed", false)).toBe(true);

    localStorage.setItem("algotr-pref:corrupt", "{not valid json");
    expect(readPref("corrupt", 42)).toBe(42);
  });

  it("updates timezone reactively without reloading and formats timestamps accordingly", () => {
    const events: string[] = [];
    const unsubscribe = subscribeTimezone(() => events.push(getTimezone()));

    const sample = "2026-01-15T17:30:00Z";
    setTimezone("UTC");
    const utcFormatted = time(sample);

    setTimezone("America/New_York");
    const nyFormatted = time(sample);

    unsubscribe();
    setTimezone("UTC");

    expect(events).toEqual(["UTC", "America/New_York"]);
    expect(utcFormatted).toContain("17:30");
    expect(nyFormatted).toContain("12:30");
    expect(utcFormatted).not.toBe(nyFormatted);
  });
});

describe("jargon tooltip filter", () => {
  it("treats self-evident labels as plain text", () => {
    expect(isJargon("Dashboard")).toBe(false);
    expect(isJargon("Symbol")).toBe(false);
    expect(isJargon("Price")).toBe(false);
    expect(isJargon("Positions")).toBe(false);
    expect(isJargon("Settings")).toBe(false);
  });

  it("preserves domain glossary terms", () => {
    expect(isJargon("Sharpe")).toBe(true);
    expect(isJargon("Purification")).toBe(true);
    expect(isJargon("Wash sale")).toBe(true);
    expect(isJargon("Deflated")).toBe(true);
  });
});

describe("undoable snackbar timer", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("commits once after the undo window elapses", () => {
    const onCommit = vi.fn();
    const onUndo = vi.fn();
    createUndoTimer(onCommit, onUndo, 5000);

    vi.advanceTimersByTime(4999);
    expect(onCommit).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onUndo).not.toHaveBeenCalled();
  });

  it("cancels cleanly before expiry and invokes onUndo once", () => {
    const onCommit = vi.fn();
    const onUndo = vi.fn();
    const task = createUndoTimer(onCommit, onUndo, 5000);

    vi.advanceTimersByTime(2000);
    expect(task.cancel()).toBe(true);
    expect(task.cancel()).toBe(false);

    vi.advanceTimersByTime(10000);
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("flushes immediately and prevents subsequent undo", () => {
    const onCommit = vi.fn();
    const onUndo = vi.fn();
    const task = createUndoTimer(onCommit, onUndo, 5000);

    task.flush();
    task.flush();
    expect(task.cancel()).toBe(false);
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onUndo).not.toHaveBeenCalled();
  });
});
