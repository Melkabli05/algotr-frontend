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

export interface JournalBackupPayload {
  version: 1;
  exportedAt: string;
  theses: Record<string, SymbolThesis>;
  entries: JournalEntry[];
}

export interface JournalImportResult {
  ok: boolean;
  thesesImported: number;
  entriesImported: number;
  error?: string;
}

export function serializeJournalBackup(data: JournalStoreData): string {
  const payload: JournalBackupPayload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    theses: data.theses,
    entries: data.entries,
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * Validates and merges a JSON journal backup into the current store without losing existing notes.
 */
export function importJournalBackup(raw: string): JournalImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, thesesImported: 0, entriesImported: 0, error: "File is not valid JSON." };
  }
  if (!parsed || typeof parsed !== "object") {
    return {
      ok: false,
      thesesImported: 0,
      entriesImported: 0,
      error: "Backup payload must be a JSON object.",
    };
  }
  const record = parsed as Record<string, unknown>;
  const rawTheses = record.theses;
  const rawEntries = record.entries;
  if (
    (rawTheses !== undefined &&
      (typeof rawTheses !== "object" || rawTheses === null || Array.isArray(rawTheses))) ||
    (rawEntries !== undefined && !Array.isArray(rawEntries))
  ) {
    return {
      ok: false,
      thesesImported: 0,
      entriesImported: 0,
      error: "Backup file does not match the algotr journal format.",
    };
  }

  const current = readStore();
  const mergedTheses: Record<string, SymbolThesis> = { ...current.theses };
  let thesesImported = 0;

  if (rawTheses && typeof rawTheses === "object") {
    for (const [key, value] of Object.entries(rawTheses as Record<string, unknown>)) {
      if (!value || typeof value !== "object") continue;
      const item = value as Partial<SymbolThesis>;
      const sym = normalizeSymbol(typeof item.symbol === "string" ? item.symbol : key);
      const thesis = typeof item.thesis === "string" ? item.thesis.trim() : "";
      const plan = typeof item.plan === "string" ? item.plan.trim() : "";
      if (!sym || (!thesis && !plan)) continue;
      mergedTheses[sym] = {
        symbol: sym,
        thesis,
        plan: plan || undefined,
        updatedAt: typeof item.updatedAt === "string" ? item.updatedAt : new Date().toISOString(),
      };
      thesesImported += 1;
    }
  }

  const existingIds = new Set(current.entries.map((entry) => entry.id));
  const incomingEntries: JournalEntry[] = [];
  if (Array.isArray(rawEntries)) {
    for (const value of rawEntries) {
      if (!value || typeof value !== "object") continue;
      const item = value as Partial<JournalEntry>;
      const text = typeof item.text === "string" ? item.text.trim() : "";
      if (!text) continue;
      const id =
        typeof item.id === "string" && item.id.trim()
          ? item.id
          : `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      if (existingIds.has(id)) continue;
      existingIds.add(id);
      const normSym = typeof item.symbol === "string" ? normalizeSymbol(item.symbol) : undefined;
      incomingEntries.push({
        id,
        createdAt: typeof item.createdAt === "string" ? item.createdAt : new Date().toISOString(),
        symbol: normSym || undefined,
        text,
      });
    }
  }

  if (thesesImported === 0 && incomingEntries.length === 0) {
    return {
      ok: false,
      thesesImported: 0,
      entriesImported: 0,
      error: "No new theses or journal notes found in this backup.",
    };
  }

  const mergedEntries = [...incomingEntries, ...current.entries]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 100);

  writeStore({ theses: mergedTheses, entries: mergedEntries });
  return {
    ok: true,
    thesesImported,
    entriesImported: incomingEntries.length,
  };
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
