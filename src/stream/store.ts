import { useSyncExternalStore } from "react";

export interface Quote {
  symbol: string;
  bid_price: number;
  ask_price: number;
  time: string;
}

export interface Trade {
  symbol: string;
  price: number;
  size: number;
  time: string;
}

export interface OrderUpdate {
  symbol: string;
  event: string;
  order_id?: string;
  time?: string;
  [key: string]: unknown;
}

export interface StreamState {
  connected: boolean;
  quotes: Record<string, Quote>;
  trades: Record<string, Trade>;
  updates: OrderUpdate[];
  last: number | null;
}

type Listener = () => void;
type Handler = (update: OrderUpdate) => void;

const KEPT = 100;
const RETRY_BASE_MS = 1000;
const RETRY_MAX_MS = 30_000;
const NOTIFY_MS = 200;
const WATCH_DEBOUNCE_MS = 50;

export function retryDelay(attempt: number, random = Math.random()): number {
  const base = Math.min(RETRY_BASE_MS * 2 ** attempt, RETRY_MAX_MS);
  const jitter = 0.8 + random * 0.4;
  return Math.round(base * jitter);
}

export function parseStreamMessage(
  raw: unknown,
): ({ type: string; symbol: string } & Record<string, unknown>) | null {
  try {
    const parsed: unknown = JSON.parse(String(raw));
    if (
      parsed &&
      typeof parsed === "object" &&
      "type" in parsed &&
      typeof (parsed as { type: unknown }).type === "string" &&
      "symbol" in parsed &&
      typeof (parsed as { symbol: unknown }).symbol === "string"
    ) {
      return parsed as { type: string; symbol: string } & Record<string, unknown>;
    }
  } catch {
    // Ignore malformed frames rather than crashing the stream loop.
  }
  return null;
}

export class StreamStore {
  private state: StreamState = {
    connected: false,
    quotes: {},
    trades: {},
    updates: [],
    last: null,
  };
  private listeners = new Set<Listener>();
  private tradeListeners = new Map<string, Set<(trade: Trade) => void>>();
  private watched = new Map<string, number>();
  private socket: WebSocket | null = null;
  private stopped = false;
  private attempt = 0;
  private pending: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private watchTimer: ReturnType<typeof setTimeout> | null = null;
  private lastWatchKey: string | null = null;
  onOrder: Handler = () => {};

  constructor(
    private readonly url: string,
    private readonly watchDebounceMs = 0,
  ) {}

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  snapshot = (): StreamState => this.state;

  watch = (symbol: string): (() => void) => {
    this.watched.set(symbol, (this.watched.get(symbol) ?? 0) + 1);
    this.scheduleWatch();
    return () => {
      const left = (this.watched.get(symbol) ?? 1) - 1;
      if (left > 0) this.watched.set(symbol, left);
      else this.watched.delete(symbol);
      this.scheduleWatch();
    };
  };

  private scheduleWatch(): void {
    if (this.watchDebounceMs <= 0) {
      this.sendWatch();
      return;
    }
    if (this.watchTimer != null) return;
    this.watchTimer = setTimeout(() => {
      this.watchTimer = null;
      this.sendWatch();
    }, this.watchDebounceMs);
  }

  private sendWatch(force = false): void {
    if (this.socket?.readyState !== WebSocket.OPEN) return;
    const symbols = [...this.watched.keys()];
    const key = [...symbols].sort().join(",");
    if (!force && key === this.lastWatchKey) return;
    this.lastWatchKey = key;
    this.socket.send(JSON.stringify({ action: "watch", symbols }));
  }

  onTrade = (symbol: string, listener: (trade: Trade) => void): (() => void) => {
    const found = this.tradeListeners.get(symbol) ?? new Set();
    found.add(listener);
    this.tradeListeners.set(symbol, found);
    return () => {
      found.delete(listener);
      if (found.size === 0) this.tradeListeners.delete(symbol);
    };
  };

  start(): void {
    this.stopped = false;
    if (this.retryTimer != null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    const previous = this.socket;
    const socket = new WebSocket(this.url);
    this.socket = socket;
    previous?.close();
    socket.onopen = () => {
      if (this.socket !== socket) return;
      this.attempt = 0;
      this.lastWatchKey = null;
      this.set({ connected: true });
      if (this.watched.size > 0) this.sendWatch(true);
    };
    socket.onmessage = (message) => {
      if (this.socket !== socket) return;
      const parsed = parseStreamMessage(message.data);
      if (parsed) this.handle(parsed);
    };
    socket.onclose = () => {
      if (this.socket !== socket) return;
      this.set({ connected: false });
      if (!this.stopped) {
        const wait = retryDelay(this.attempt);
        this.attempt += 1;
        this.retryTimer = setTimeout(() => {
          this.retryTimer = null;
          this.start();
        }, wait);
      }
    };
  }

  stop(): void {
    this.stopped = true;
    this.attempt = 0;
    this.lastWatchKey = null;
    if (this.retryTimer != null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.watchTimer != null) {
      clearTimeout(this.watchTimer);
      this.watchTimer = null;
    }
    if (this.pending != null) {
      clearTimeout(this.pending);
      this.pending = null;
    }
    const current = this.socket;
    this.socket = null;
    current?.close();
  }

  handle(event: { type: string; symbol: string } & Record<string, unknown>): void {
    const last = Date.now();
    if (event.type === "quote") {
      this.set({
        quotes: { ...this.state.quotes, [event.symbol]: event as unknown as Quote },
        last,
      });
    } else if (event.type === "trade") {
      this.set({
        trades: { ...this.state.trades, [event.symbol]: event as unknown as Trade },
        last,
      });
      for (const listener of this.tradeListeners.get(event.symbol) ?? []) {
        listener(event as unknown as Trade);
      }
    } else if (event.type === "order_update") {
      const update = event as unknown as OrderUpdate;
      this.set({ updates: [update, ...this.state.updates].slice(0, KEPT), last });
      this.onOrder(update);
    }
  }

  private set(change: Partial<StreamState>): void {
    this.state = { ...this.state, ...change };
    if (this.pending == null) {
      this.pending = setTimeout(() => {
        this.pending = null;
        for (const listener of this.listeners) listener();
      }, NOTIFY_MS);
    }
  }
}

const scheme = window.location.protocol === "https:" ? "wss" : "ws";
export const stream = new StreamStore(
  `${scheme}://${window.location.host}/stream`,
  WATCH_DEBOUNCE_MS,
);

export function useStream(): StreamState {
  return useSyncExternalStore(stream.subscribe, stream.snapshot);
}
