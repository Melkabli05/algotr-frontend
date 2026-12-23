import { useCallback, useState, useSyncExternalStore } from "react";

export const ZONES = ["local", "UTC", "America/New_York"] as const;
export type Zone = (typeof ZONES)[number];

const PREF_PREFIX = "algotr-pref:";
const ZONE_KEY = "algotr-zone";

export function readPref<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(`${PREF_PREFIX}${key}`);
    if (raw == null) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writePref<T>(key: string, value: T): void {
  try {
    localStorage.setItem(`${PREF_PREFIX}${key}`, JSON.stringify(value));
  } catch {
    return;
  }
}

export function usePref<T>(key: string, fallback: T): [T, (next: T | ((prev: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => readPref(key, fallback));
  const update = useCallback(
    (next: T | ((prev: T) => T)) => {
      setValue((prev) => {
        const resolved = typeof next === "function" ? (next as (prev: T) => T)(prev) : next;
        writePref(key, resolved);
        return resolved;
      });
    },
    [key],
  );
  return [value, update];
}

function readZoneFromStorage(): Zone {
  try {
    const found = localStorage.getItem(ZONE_KEY);
    return ZONES.find((zone) => zone === found) ?? "local";
  } catch {
    return "local";
  }
}

let currentZone: Zone = readZoneFromStorage();
const zoneListeners = new Set<() => void>();

export function getTimezone(): Zone {
  return currentZone;
}

export function setTimezone(zone: Zone): void {
  if (!ZONES.includes(zone)) return;
  currentZone = zone;
  try {
    localStorage.setItem(ZONE_KEY, zone);
  } catch {
    // Ignore storage errors in restricted environments.
  }
  for (const listener of zoneListeners) listener();
}

export function subscribeTimezone(listener: () => void): () => void {
  zoneListeners.add(listener);
  return () => {
    zoneListeners.delete(listener);
  };
}

export function useTimezone(): Zone {
  return useSyncExternalStore(subscribeTimezone, getTimezone, getTimezone);
}
