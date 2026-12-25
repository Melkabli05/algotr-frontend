import { QueryClient } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { lazy, Suspense, useState } from "react";
import { invalidateStrategies, invalidateTrading } from "../api/invalidation";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { useDebounced } from "../debounce";
import { THEME_PALETTE, themePalette } from "../shell/palette";
import { parseStreamMessage, retryDelay, StreamStore } from "../stream/store";
import { parseStrategyFile } from "../views/strategyUtils";

function DebounceProbe({
  symbol,
  tick,
  seen,
}: {
  symbol: string;
  tick: number;
  seen: { symbol: string }[];
}) {
  const value = useDebounced({ symbol }, 200);
  seen.push(value);
  return <span>{`${value.symbol}-${tick}`}</span>;
}

function FlakyChild({ shouldExplode }: { shouldExplode: () => boolean }) {
  if (shouldExplode()) throw new Error("Boom in view");
  return <div>Healthy view</div>;
}

function BoundaryHarness({ shouldExplode }: { shouldExplode: () => boolean }) {
  const [route, setRoute] = useState("/a");
  return (
    <div>
      <button type="button" onClick={() => setRoute("/b")}>
        Switch route
      </button>
      <ErrorBoundary resetKey={route}>
        <FlakyChild shouldExplode={shouldExplode} />
      </ErrorBoundary>
    </div>
  );
}

describe("StreamStore hardening", () => {
  class FakeSocket {
    static instances: FakeSocket[] = [];
    readyState = 1;
    closed = false;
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
    close() {
      this.closed = true;
    }
  }

  afterEach(() => {
    FakeSocket.instances = [];
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("parses valid frames and safely rejects malformed JSON or incomplete shapes", () => {
    expect(parseStreamMessage("not json {")).toBeNull();
    expect(parseStreamMessage(JSON.stringify({ type: "quote" }))).toBeNull();
    expect(parseStreamMessage(JSON.stringify({ symbol: "SPUS" }))).toBeNull();
    expect(parseStreamMessage(JSON.stringify({ type: "quote", symbol: "SPUS" }))).toEqual({
      type: "quote",
      symbol: "SPUS",
    });
  });

  it("grows reconnect delay exponentially with jitter and caps at 30s", () => {
    expect(retryDelay(0, 0.5)).toBe(1000);
    expect(retryDelay(1, 0.5)).toBe(2000);
    expect(retryDelay(2, 0.5)).toBe(4000);
    expect(retryDelay(10, 0.5)).toBe(30_000);
    expect(retryDelay(0, 0)).toBe(800);
    expect(retryDelay(0, 1)).toBe(1200);
  });

  it("ignores malformed frames, supersedes old sockets, and cancels timers on stop", () => {
    vi.useFakeTimers();
    vi.stubGlobal("WebSocket", Object.assign(FakeSocket, { OPEN: 1 }));
    const store = new StreamStore("ws://test");
    store.start();
    const first = FakeSocket.instances[0];
    expect(first).toBeDefined();

    expect(() => first?.onmessage({ data: "{bad" })).not.toThrow();

    store.start();
    const second = FakeSocket.instances[1];
    expect(first?.closed).toBe(true);
    first?.onmessage({
      data: JSON.stringify({
        type: "quote",
        symbol: "SPUS",
        bid_price: 1,
        ask_price: 2,
        time: "t",
      }),
    });
    expect(store.snapshot().quotes.SPUS).toBeUndefined();

    second?.onclose();
    store.stop();
    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.instances).toHaveLength(2);
  });
});

describe("useDebounced", () => {
  it("keeps referential stability across re-renders when the debounced value is unchanged", () => {
    vi.useFakeTimers();
    const seen: { symbol: string }[] = [];
    const { rerender } = render(<DebounceProbe symbol="SPUS" tick={0} seen={seen} />);
    rerender(<DebounceProbe symbol="SPUS" tick={1} seen={seen} />);
    expect(seen).toHaveLength(2);
    expect(seen[0]).toBe(seen[1]);

    rerender(<DebounceProbe symbol="HLAL" tick={2} seen={seen} />);
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(seen.at(-1)).toEqual({ symbol: "HLAL" });
    vi.useRealTimers();
  });
});

describe("ErrorBoundary", () => {
  it("offers a full navigation instead of retrying a cached lazy-import failure", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const FailedView = lazy(() =>
      Promise.reject(
        new TypeError("Failed to fetch dynamically imported module: /ui/src/views/Risk.tsx"),
      ),
    );
    try {
      render(
        <ErrorBoundary>
          <Suspense fallback={<span>Loading view</span>}>
            <FailedView />
          </Suspense>
        </ErrorBoundary>,
      );
      expect(await screen.findByRole("alert")).toHaveTextContent("fetch the current version");
      expect(screen.getByRole("button", { name: "Reload view" })).toHaveAttribute(
        "href",
        window.location.href,
      );
      expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
    } finally {
      spy.mockRestore();
    }
  });

  it("isolates view errors and recovers on retry or resetKey change", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const user = userEvent.setup();
    let explode = true;

    render(<BoundaryHarness shouldExplode={() => explode} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Boom in view");

    explode = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.getByText("Healthy view")).toBeInTheDocument();

    explode = true;
    const { rerender } = render(
      <ErrorBoundary resetKey="/one">
        <FlakyChild shouldExplode={() => explode} />
      </ErrorBoundary>,
    );
    expect(screen.getAllByRole("alert").length).toBeGreaterThan(0);
    explode = false;
    rerender(
      <ErrorBoundary resetKey="/two">
        <FlakyChild shouldExplode={() => explode} />
      </ErrorBoundary>,
    );
    expect(screen.getAllByText("Healthy view")).toHaveLength(2);
    spy.mockRestore();
  });
});

describe("parseStrategyFile", () => {
  it("validates strategy export JSON structure cleanly", () => {
    expect(parseStrategyFile("not json").ok).toBe(false);
    expect(parseStrategyFile("{}").ok).toBe(false);
    expect(parseStrategyFile(JSON.stringify({ strategies: [] })).ok).toBe(false);
    expect(parseStrategyFile(JSON.stringify({ strategies: [{ draft: {} }] })).ok).toBe(false);

    const valid = parseStrategyFile(
      JSON.stringify({ strategies: [{ draft: { name: "my-trend" } }] }),
    );
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.file.strategies[0]?.draft.name).toBe("my-trend");
    }
  });
});

describe("scoped query invalidation", () => {
  it("invalidates only the target domain queries without touching unrelated caches", async () => {
    const client = new QueryClient();
    client.setQueryData(["get", "/orders"], []);
    client.setQueryData(["get", "/compliance/universe"], []);
    client.setQueryData(["get", "/strategies"], []);

    await invalidateTrading(client);
    expect(client.getQueryState(["get", "/orders"])?.isInvalidated).toBe(true);
    expect(client.getQueryState(["get", "/compliance/universe"])?.isInvalidated).toBe(false);
    expect(client.getQueryState(["get", "/strategies"])?.isInvalidated).toBe(false);

    await invalidateStrategies(client);
    expect(client.getQueryState(["get", "/strategies"])?.isInvalidated).toBe(true);
    expect(client.getQueryState(["get", "/compliance/universe"])?.isInvalidated).toBe(false);
  });
});

describe("themePalette", () => {
  it("exposes dark and light palette tokens consistently", () => {
    expect(themePalette(true)).toEqual(THEME_PALETTE.dark);
    expect(themePalette(false)).toEqual(THEME_PALETTE.light);
    expect(themePalette(true).panel).not.toBe(themePalette(false).panel);
  });
});
