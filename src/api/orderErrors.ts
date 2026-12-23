/**
 * Structured order refusal classification and one-click recovery recommendations.
 * Handles both structured backend error codes (future M5 contract) and current
 * backend refusal messages from orders/gate.py and orders/risk.py.
 */

export type RefusalCode =
  | "SPREAD_TOO_WIDE"
  | "NO_QUOTE"
  | "SHARIAH_REFUSED"
  | "CASH_INSUFFICIENT"
  | "POSITION_LIMIT"
  | "SECTOR_LIMIT"
  | "ADV_LIMIT"
  | "KILL_SWITCH"
  | "DAILY_LOSS"
  | "BOOK_IMBALANCE"
  | "UNSUPPORTED_ORDER"
  | "UNKNOWN";

export type RecoveryKind = "switch_limit" | "halve_qty" | "open_compliance" | "open_risk" | "none";

export interface RefusalInfo {
  code: RefusalCode;
  recovery: RecoveryKind;
  actionLabel: string | null;
}

const CODE_RECOVERY: Record<RefusalCode, { recovery: RecoveryKind; actionLabel: string | null }> = {
  SPREAD_TOO_WIDE: { recovery: "switch_limit", actionLabel: "Switch to Limit order" },
  NO_QUOTE: { recovery: "switch_limit", actionLabel: "Switch to Limit order" },
  BOOK_IMBALANCE: { recovery: "switch_limit", actionLabel: "Switch to Limit order" },
  CASH_INSUFFICIENT: { recovery: "halve_qty", actionLabel: "Reduce size by 50%" },
  POSITION_LIMIT: { recovery: "halve_qty", actionLabel: "Reduce size by 50%" },
  SECTOR_LIMIT: { recovery: "halve_qty", actionLabel: "Reduce size by 50%" },
  ADV_LIMIT: { recovery: "halve_qty", actionLabel: "Reduce size by 50%" },
  SHARIAH_REFUSED: { recovery: "open_compliance", actionLabel: "View Compliance" },
  KILL_SWITCH: { recovery: "open_risk", actionLabel: "Open Risk & Recovery" },
  DAILY_LOSS: { recovery: "open_risk", actionLabel: "View Risk limits" },
  UNSUPPORTED_ORDER: { recovery: "none", actionLabel: null },
  UNKNOWN: { recovery: "none", actionLabel: null },
};

const KNOWN_CODES = new Set<string>(Object.keys(CODE_RECOVERY));

function inferCodeFromMessage(message: string): RefusalCode {
  const text = message.toLowerCase();
  if (text.includes("shariah screen")) return "SHARIAH_REFUSED";
  if (text.includes("kill switch")) return "KILL_SWITCH";
  if (text.includes("daily loss limit") || text.includes("today, past the")) return "DAILY_LOSS";
  if (text.includes("does not borrow") || text.includes("cash left after open"))
    return "CASH_INSUFFICIENT";
  if (text.includes("one position may be")) return "POSITION_LIMIT";
  if (text.includes("one sector may be")) return "SECTOR_LIMIT";
  if (text.includes("trades on an average day")) return "ADV_LIMIT";
  if (text.includes("no two-sided quote") || text.includes("price of")) return "NO_QUOTE";
  if (text.includes("use a limit order") || text.includes("market buy may cross"))
    return "SPREAD_TOO_WIDE";
  if (text.includes("leans") || text.includes("order book")) return "BOOK_IMBALANCE";
  if (text.includes("not supported") || text.includes("not built by nautilus"))
    return "UNSUPPORTED_ORDER";
  return "UNKNOWN";
}

export function classifyOrderRefusal(input: unknown): RefusalInfo {
  let code: RefusalCode = "UNKNOWN";
  if (input && typeof input === "object" && "code" in input) {
    const rawCode = String((input as { code: unknown }).code).toUpperCase();
    if (KNOWN_CODES.has(rawCode)) {
      code = rawCode as RefusalCode;
    }
  }
  if (code === "UNKNOWN") {
    const text =
      typeof input === "string"
        ? input
        : input && typeof input === "object" && "detail" in input
          ? String((input as { detail: unknown }).detail ?? "")
          : input && typeof input === "object" && "reason" in input
            ? String((input as { reason: unknown }).reason ?? "")
            : "";
    if (text) code = inferCodeFromMessage(text);
  }
  const plan = CODE_RECOVERY[code];
  return { code, recovery: plan.recovery, actionLabel: plan.actionLabel };
}
