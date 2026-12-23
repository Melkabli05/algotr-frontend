/**
 * Idempotency key generation and canonical order payload fingerprinting.
 * Ensures accidental double-clicks or network retries reuse the same key
 * for an unchanged submission intent while minting a new key once edited.
 */

export function createIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const rand = () =>
    Math.floor(Math.random() * 0xffffffff)
      .toString(16)
      .padStart(8, "0");
  return `${rand()}-${rand().slice(0, 4)}-4${rand().slice(0, 3)}-a${rand().slice(0, 3)}-${rand()}${rand().slice(0, 4)}`;
}

function stableNormalize(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(stableNormalize);
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value as Record<string, unknown>).sort()) {
    const v = (value as Record<string, unknown>)[key];
    if (v !== undefined) out[key] = stableNormalize(v);
  }
  return out;
}

export function fingerprintOrder(payload: unknown): string {
  return JSON.stringify(stableNormalize(payload));
}
