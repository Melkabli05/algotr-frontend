import { estimateOrderImpact } from "../forms/sizing";
import {
  addJournalEntry,
  importJournalBackup,
  parseJournalStore,
  saveSymbolThesis,
  serializeJournalBackup,
} from "../shell/journal";

describe("Order ticket local impact preview", () => {
  it("computes buy notional, position after, and post-trade portfolio share", () => {
    const impact = estimateOrderImpact({
      side: "buy",
      qty: 50,
      price: 40,
      heldValue: 10_000,
      equity: 100_000,
    });
    expect(impact.estimatedCost).toBe(2_000);
    expect(impact.positionAfter).toBe(12_000);
    expect(impact.shareAfter).toBeCloseTo(0.12, 5);
  });

  it("floors sell position-after at zero and handles missing equity or price", () => {
    const fullExit = estimateOrderImpact({
      side: "sell",
      qty: 300,
      price: 40,
      heldValue: 10_000,
      equity: 100_000,
    });
    expect(fullExit.estimatedCost).toBe(12_000);
    expect(fullExit.positionAfter).toBe(0);
    expect(fullExit.shareAfter).toBe(0);

    const noPrice = estimateOrderImpact({
      side: "buy",
      qty: 10,
      price: null,
      heldValue: 5_000,
      equity: 100_000,
    });
    expect(noPrice).toEqual({
      estimatedCost: null,
      positionAfter: null,
      shareAfter: null,
    });

    const noEquity = estimateOrderImpact({
      side: "buy",
      qty: 10,
      price: 50,
      heldValue: 0,
      equity: null,
    });
    expect(noEquity).toEqual({
      estimatedCost: 500,
      positionAfter: 500,
      shareAfter: null,
    });
  });
});

describe("Journal JSON backup export and validated merge import", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("rejects malformed or empty backups cleanly without mutating existing notes", () => {
    saveSymbolThesis("SPUS", "Core holding", "Hold long term");
    expect(importJournalBackup("not-json").ok).toBe(false);
    expect(importJournalBackup(JSON.stringify({ theses: [] })).ok).toBe(false);
    expect(importJournalBackup(JSON.stringify({ theses: {}, entries: [] })).ok).toBe(false);

    const after = parseJournalStore(window.localStorage.getItem("algotr.journal.v1"));
    expect(after.theses.SPUS?.thesis).toBe("Core holding");
  });

  it("round-trips serialized backups and merges without duplicating existing entries", () => {
    saveSymbolThesis("SPUS", "Core halal ETF", "Add under $42");
    const first = addJournalEntry("Initial entry", "SPUS");
    const backup = serializeJournalBackup(
      parseJournalStore(window.localStorage.getItem("algotr.journal.v1")),
    );

    // Clear and restore into a fresh device with one existing local note
    window.localStorage.clear();
    addJournalEntry("Existing local note", "HLAL");

    const res = importJournalBackup(backup);
    expect(res.ok).toBe(true);
    expect(res.thesesImported).toBe(1);
    expect(res.entriesImported).toBe(1);

    // Re-importing the exact same backup should deduplicate entries
    const secondRes = importJournalBackup(backup);
    expect(secondRes.ok).toBe(true);
    expect(secondRes.entriesImported).toBe(0);

    const merged = parseJournalStore(window.localStorage.getItem("algotr.journal.v1"));
    expect(merged.theses.SPUS?.plan).toBe("Add under $42");
    expect(merged.entries.length).toBe(2);
    expect(merged.entries.some((e) => e.id === first?.id)).toBe(true);
  });
});
