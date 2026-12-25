import { useCallback, useSyncExternalStore } from "react";
import { normalizeSymbol } from "../forms/validation";

export interface SymbolThesis {
  symbol: string;
  thesis: string;
  plan?: string;
  updatedAt: string;
}

export interface JournalEntry {
  id: string;
  createdAt: string;
  symbol?: string;
  text: string;
}

export interface JournalStoreData {
  theses: Record<string, SymbolThesis>;
  entries: JournalEntry[];
}

const STORAGE_KEY = "algotr.journal.v1";
const EMPTY_STORE: JournalStoreData = { theses: {}, entries: [] };
const listeners = new Set<() => void>();
let cachedRaw: string | null | undefined;
let cachedData: JournalStoreData = EMPTY_STORE;

function emitChange() {
  for (const listener of listeners) listener();
}

export function parseJournalStore(raw: string | null): JournalStoreData {
  if (!raw) return EMPTY_STORE;
  try {
    const parsed = JSON.parse(raw) as Partial<JournalStoreData>;
    const theses =
      parsed && typeof parsed.theses === "object" && parsed.theses !== null ? parsed.theses : {};
    const entries = Array.isArray(parsed?.entries) ? parsed.entries : [];
    return { theses, entries };
  } catch {
    return EMPTY_STORE;
  }
}

function readStore(): JournalStoreData {
  if (typeof window === "undefined") return EMPTY_STORE;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === cachedRaw) return cachedData;
    cachedRaw = raw;
    cachedData = parseJournalStore(raw);
    return cachedData;
  } catch {
    return EMPTY_STORE;
  }
}

function writeStore(next: JournalStoreData) {
  if (typeof window === "undefined") return;
  try {
    const serialized = JSON.stringify(next);
    window.localStorage.setItem(STORAGE_KEY, serialized);
    cachedRaw = serialized;
    cachedData = next;
    emitChange();
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function saveSymbolThesis(symbol: string, thesis: string, plan?: string): void {
  const key = normalizeSymbol(symbol);
  if (!key) return;
  const current = readStore();
  const cleanThesis = thesis.trim();
  const cleanPlan = plan?.trim();
  const nextTheses = { ...current.theses };
  if (!cleanThesis && !cleanPlan) {
    delete nextTheses[key];
  } else {
    nextTheses[key] = {
      symbol: key,
      thesis: cleanThesis,
      plan: cleanPlan || undefined,
      updatedAt: new Date().toISOString(),
    };
  }
  writeStore({ ...current, theses: nextTheses });
}

export function addJournalEntry(text: string, symbol?: string): JournalEntry | null {
  const clean = text.trim();
  if (!clean) return null;
  const current = readStore();
  const normSym = symbol ? normalizeSymbol(symbol) : undefined;
  const entry: JournalEntry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: new Date().toISOString(),
    symbol: normSym || undefined,
    text: clean,
  };
  writeStore({
    ...current,
    entries: [entry, ...current.entries].slice(0, 100),
  });
  return entry;
}

export function deleteJournalEntry(id: string): void {
  const current = readStore();
  writeStore({
    ...current,
    entries: current.entries.filter((entry) => entry.id !== id),
  });
}

export function exportJournalMarkdown(data: JournalStoreData): string {
  const lines: string[] = ["# algotr Trading Journal", ""];
  const theses = Object.values(data.theses).sort((a, b) => a.symbol.localeCompare(b.symbol));
  if (theses.length > 0) {
    lines.push("## Symbol Theses", "");
    for (const item of theses) {
      lines.push(`### ${item.symbol}`);
      if (item.thesis) lines.push(item.thesis);
      if (item.plan) lines.push(`- **Plan / Invalidation:** ${item.plan}`);
      lines.push("");
    }
  }
  if (data.entries.length > 0) {
    lines.push("## Session Notes", "");
    for (const entry of data.entries) {
      const date = entry.createdAt.slice(0, 16).replace("T", " ");
      const tag = entry.symbol ? ` [${entry.symbol}]` : "";
      lines.push(`- **${date}**${tag}: ${entry.text}`);
    }
    lines.push("");
  }
  return lines.join("\n");
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) {
      cachedRaw = undefined;
      listener();
    }
  };
  if (typeof window !== "undefined") {
    window.addEventListener("storage", onStorage);
  }
  return () => {
    listeners.delete(listener);
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", onStorage);
    }
  };
}

export function useJournalStore() {
  const data = useSyncExternalStore(subscribe, readStore, () => EMPTY_STORE);

  const setThesis = useCallback((symbol: string, thesis: string, plan?: string) => {
    saveSymbolThesis(symbol, thesis, plan);
  }, []);

  const addEntry = useCallback((text: string, symbol?: string) => {
    return addJournalEntry(text, symbol);
  }, []);

  const removeEntry = useCallback((id: string) => {
    deleteJournalEntry(id);
  }, []);

  return {
    theses: data.theses,
    entries: data.entries,
    setThesis,
    addEntry,
    removeEntry,
  };
}
