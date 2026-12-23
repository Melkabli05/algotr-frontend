import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getAuthToken, setAuthToken, shouldRetryQuery } from "../api/client";
import { createIdempotencyKey, fingerprintOrder } from "../api/idempotency";
import {
  createCoalescedInvalidator,
  ORDER_LIFECYCLE_PATHS,
  pathsForOrderEvent,
  TRADING_PATHS,
} from "../api/invalidation";
import { classifyOrderRefusal } from "../api/orderErrors";
import { StreamStore } from "../stream/store";

describe("API retry policy & in-memory auth token", () => {
  afterEach(() => {
    setAuthToken(null);
  });

  it("never retries 4xx client, auth, or validation errors", () => {
    for (const status of [400, 401, 403, 404, 409, 422]) {
      expect(shouldRetryQuery(0, { status, detail: "Refused" })).toBe(false);
    }
  });

  it("retries transient 5xx and network errors at most once", () => {
    expect(shouldRetryQuery(0, { status: 502, detail: "Bad gateway" })).toBe(true);
    expect(shouldRetryQuery(0, new Error("Network failure"))).toBe(true);
    expect(shouldRetryQuery(1, { status: 502 })).toBe(false);
    expect(shouldRetryQuery(1, new Error("Network failure"))).toBe(false);
  });

  it("stores bearer token strictly in memory and trims blank values", () => {
    expect(getAuthToken()).toBeNull();
    setAuthToken("  secret-token  ");
    expect(getAuthToken()).toBe("secret-token");
    setAuthToken("   ");
    expect(getAuthToken()).toBeNull();
  });
});

describe("order idempotency utilities", () => {
  it("generates unique UUID-formatted keys", () => {
    const a = createIdempotencyKey();
    const b = createIdempotencyKey();
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThanOrEqual(32);
  });

  it("produces canonical fingerprints independent of key insertion order", () => {
    const left = fingerprintOrder({ symbol: "SPUS", qty: 10, side: "buy", extra: undefined });
    const right = fingerprintOrder({ side: "buy", symbol: "SPUS", qty: 10 });
    expect(left).toBe(right);
    expect(fingerprintOrder({ symbol: "SPUS", qty: 20, side: "buy" })).not.toBe(left);
  });
});

describe("order refusal classification & recovery advisor", () => {
  it("maps structured backend codes directly to recovery actions", () => {
    expect(classifyOrderRefusal({ code: "SPREAD_TOO_WIDE", detail: "Wide" })).toEqual({
      code: "SPREAD_TOO_WIDE",
      recovery: "switch_limit",
      actionLabel: "Switch to Limit order",
    });
    expect(classifyOrderRefusal({ code: "CASH_INSUFFICIENT" }).recovery).toBe("halve_qty");
    expect(classifyOrderRefusal({ code: "SHARIAH_REFUSED" }).recovery).toBe("open_compliance");
    expect(classifyOrderRefusal({ code: "KILL_SWITCH" }).recovery).toBe("open_risk");
  });

  it("classifies current backend English refusal strings accurately", () => {
    expect(
      classifyOrderRefusal({
        reason:
          "The spread of AAPL is 85 bps, over the 50 bps a market buy may cross; use a limit order",
      }),
    ).toMatchObject({ code: "SPREAD_TOO_WIDE", recovery: "switch_limit" });

    expect(
      classifyOrderRefusal({ reason: "AAPL fails the Shariah screen: Not on list" }),
    ).toMatchObject({ code: "SHARIAH_REFUSED", recovery: "open_compliance" });

    expect(
      classifyOrderRefusal({
        detail:
          "A buy costing $12,000.00 is more than the $4,000.00 of cash left after open buy orders; this account does not borrow",
      }),
    ).toMatchObject({ code: "CASH_INSUFFICIENT", recovery: "halve_qty" });

    expect(
      classifyOrderRefusal({
        reason: "The kill switch is at defensive: new buys are stopped until losses recover",
      }),
    ).toMatchObject({ code: "KILL_SWITCH", recovery: "open_risk" });

    expect(classifyOrderRefusal({ reason: "Unknown reason" })).toMatchObject({
      code: "UNKNOWN",
      recovery: "none",
      actionLabel: null,
    });
  });
});

describe("event-scoped & coalesced order invalidation", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("limits non-fill events to order lifecycle paths and uses full trading paths on fills", () => {
    expect(pathsForOrderEvent("accepted")).toEqual(ORDER_LIFECYCLE_PATHS);
    expect(pathsForOrderEvent("canceled")).toEqual(ORDER_LIFECYCLE_PATHS);
    expect(pathsForOrderEvent("rejected")).toEqual(ORDER_LIFECYCLE_PATHS);
    expect(pathsForOrderEvent("fill")).toEqual(TRADING_PATHS);
    expect(pathsForOrderEvent("partial_fill")).toEqual(TRADING_PATHS);
  });

  it("coalesces burst WebSocket updates into a single invalidation pass", async () => {
    vi.useFakeTimers();
    const client = new QueryClient();
    const spy = vi.spyOn(client, "invalidateQueries");
    const invalidator = createCoalescedInvalidator(client, 200);

    invalidator.schedule(pathsForOrderEvent("accepted"));
    invalidator.schedule(pathsForOrderEvent("partial_fill"));
    invalidator.schedule(pathsForOrderEvent("fill"));
    expect(spy).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(250);
    // Deduplicated union of TRADING_PATHS (9 unique paths), not 3 + 9 + 9 = 21 calls.
    expect(spy).toHaveBeenCalledTimes(TRADING_PATHS.length);
  });
});

describe("StreamStore watch coalescing", () => {
  class FakeSocket {
    static instances: FakeSocket[] = [];
    readyState = 1;
    sent: string[] = [];
    onopen: () => void = () => {};
    onmessage: (event: { data: unknown }) => void = () => {};
    onclose: () => void = () => {};
    constructor() {
      FakeSocket.instances.push(this);
    }
    send(text: string) {
      this.sent.push(text);
    }
    close() {}
  }

  afterEach(() => {
    FakeSocket.instances = [];
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("batches simultaneous watch calls into one WebSocket frame and skips duplicates", () => {
    vi.useFakeTimers();
    vi.stubGlobal("WebSocket", Object.assign(FakeSocket, { OPEN: 1 }));
    const store = new StreamStore("ws://test", 50);
    store.start();
    const socket = FakeSocket.instances[0];
    socket?.onopen();
    expect(socket?.sent).toHaveLength(0);

    const u1 = store.watch("MSFT");
    const u2 = store.watch("AAPL");
    const u3 = store.watch("BTC/USD");
    const u4 = store.watch("AAPL");
    expect(socket?.sent).toHaveLength(0);

    vi.advanceTimersByTime(60);
    expect(socket?.sent).toHaveLength(1);
    expect(JSON.parse(socket?.sent[0] ?? "{}")).toEqual({
      action: "watch",
      symbols: ["MSFT", "AAPL", "BTC/USD"],
    });

    // Dropping a duplicate reference keeps the same symbol set -> zero redundant frames.
    u4();
    vi.advanceTimersByTime(60);
    expect(socket?.sent).toHaveLength(1);

    u1();
    u2();
    u3();
    vi.advanceTimersByTime(60);
    expect(socket?.sent).toHaveLength(2);
    expect(JSON.parse(socket?.sent[1] ?? "{}")).toEqual({ action: "watch", symbols: [] });
    store.stop();
  });
});
