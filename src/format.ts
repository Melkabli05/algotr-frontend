const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const plain = new Intl.NumberFormat("en-US", { maximumFractionDigits: 6 });

export const money = (value: number | null | undefined): string =>
  value == null ? "—" : usd.format(value);

export const signedMoney = (value: number | null | undefined): string =>
  value == null ? "—" : `${value >= 0 ? "+" : "−"}${usd.format(Math.abs(value))}`;

export const percent = (value: number | null | undefined, digits = 1): string =>
  value == null ? "—" : `${(value * 100).toFixed(digits)}%`;

export const signedPercent = (value: number | null | undefined, digits = 2): string =>
  value == null ? "—" : `${value >= 0 ? "+" : "−"}${Math.abs(value * 100).toFixed(digits)}%`;

export const quantity = (value: number | null | undefined): string =>
  value == null ? "—" : plain.format(value);

import { getTimezone, setTimezone, ZONES, type Zone } from "./shell/prefs";

export { ZONES, type Zone };

export function savedZone(): Zone {
  return getTimezone();
}

export function saveZone(zone: Zone): void {
  setTimezone(zone);
}

function activeTimeZone(): string | undefined {
  const zone = getTimezone();
  return zone === "local" ? undefined : zone;
}

export const time = (value: string | Date): string =>
  new Date(value).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: activeTimeZone(),
  });

export const tone = (value: number | null | undefined): "gain" | "loss" | "flat" =>
  value == null || value === 0 ? "flat" : value > 0 ? "gain" : "loss";

export const day = (value: string | Date): string =>
  new Date(value).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: activeTimeZone(),
  });
