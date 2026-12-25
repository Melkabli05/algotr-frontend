import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import type { components } from "../api/schema";
import { Alerts } from "../shell/Alerts";

type Alert = components["schemas"]["Alert"];

const mocks = vi.hoisted(() => ({
  alerts: [] as Alert[],
  show: vi.fn(),
  dismiss: vi.fn(),
}));

vi.mock("../api/queries", () => ({
  useAlertsQuery: () => ({ data: mocks.alerts, isLoading: false, isError: false }),
}));

vi.mock("../api/client", () => ({
  api: { useMutation: () => ({ mutate: vi.fn() }) },
}));

vi.mock("../toaster", () => ({
  toaster: () => Promise.resolve({ show: mocks.show, dismiss: mocks.dismiss }),
  notifySuccess: vi.fn(),
}));

afterEach(() => {
  mocks.alerts = [];
  vi.clearAllMocks();
});

it("dismisses a critical connection toast when the alert clears", async () => {
  const alert: Alert = {
    id: "connection-1",
    time: "2026-12-25T08:00:00Z",
    kind: "connection",
    title: "Connection to Alpaca lost",
    detail: "The account stream is disconnected",
    symbol: null,
    tier: "P0",
    severity: "critical",
    channels: {},
    acknowledged: null,
    cleared: null,
  };
  const client = new QueryClient();
  const ui = () => (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Alerts />
      </MemoryRouter>
    </QueryClientProvider>
  );
  const { rerender } = render(ui());
  mocks.alerts = [alert];
  rerender(ui());
  await waitFor(() =>
    expect(mocks.show).toHaveBeenCalledWith(expect.anything(), "alert:connection-1"),
  );

  mocks.alerts = [{ ...alert, cleared: "2026-12-25T08:01:00Z" }];
  rerender(ui());
  await waitFor(() => expect(mocks.dismiss).toHaveBeenCalledWith("alert:connection-1"));
  expect(mocks.show).toHaveBeenCalledTimes(1);
});
