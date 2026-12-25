import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

export const ZONES = ["local", "UTC", "America/New_York"] as const;
export type Zone = (typeof ZONES)[number];

const PREF_PREFIX = "algotr-pref:";
const ZONE_KEY = "algotr-zone";
const REDUCED_MOTION_KEY = "reduced-motion";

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

function syncReducedMotionDom(enabled: boolean): void {
  if (typeof document === "undefined") return;
  if (enabled) {
    document.documentElement.setAttribute("data-reduced-motion", "true");
  } else {
    document.documentElement.removeAttribute("data-reduced-motion");
  }
}

let currentReducedMotion: boolean = readPref(REDUCED_MOTION_KEY, false);
syncReducedMotionDom(currentReducedMotion);
const reducedMotionListeners = new Set<() => void>();

export function getReducedMotion(): boolean {
  return currentReducedMotion;
}

export function setReducedMotion(enabled: boolean): void {
  currentReducedMotion = Boolean(enabled);
  writePref(REDUCED_MOTION_KEY, currentReducedMotion);
  syncReducedMotionDom(currentReducedMotion);
  for (const listener of reducedMotionListeners) listener();
}

export function subscribeReducedMotion(listener: () => void): () => void {
  reducedMotionListeners.add(listener);
  return () => {
    reducedMotionListeners.delete(listener);
  };
}

export function useReducedMotion(): [
  boolean,
  (next: boolean | ((prev: boolean) => boolean)) => void,
] {
  const value = useSyncExternalStore(subscribeReducedMotion, getReducedMotion, getReducedMotion);
  useEffect(() => {
    syncReducedMotionDom(value);
  }, [value]);
  const update = useCallback((next: boolean | ((prev: boolean) => boolean)) => {
    const resolved = typeof next === "function" ? next(getReducedMotion()) : next;
    setReducedMotion(resolved);
  }, []);
  return [value, update];
}

export function prefersOsReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function isReducedMotionActive(): boolean {
  return getReducedMotion() || prefersOsReducedMotion();
}

export function useEffectiveReducedMotion(): boolean {
  const [userPref] = useReducedMotion();
  const [osPref, setOsPref] = useState<boolean>(prefersOsReducedMotion);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setOsPref(media.matches);
    setOsPref(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  return userPref || osPref;
}
