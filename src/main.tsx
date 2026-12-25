import "@blueprintjs/core/lib/css/blueprint.css";
import "@blueprintjs/icons/lib/css/blueprint-icons.css";
import "@blueprintjs/select/lib/css/blueprint-select.css";
// IBM Plex Sans provides Material Design 3's calm, institutional sans voice,
// paired with IBM Plex Mono for tabular prices, metrics, and chart axes.
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource/ibm-plex-sans/700.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "@fontsource/ibm-plex-mono/600.css";
import "./theme.css";
import { BlueprintProvider, FocusStyleManager } from "@blueprintjs/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { shouldRetryQuery } from "./api/client";
import { createCoalescedInvalidator, pathsForOrderEvent } from "./api/invalidation";
import { getReducedMotion, setReducedMotion } from "./shell/prefs";
import { stream } from "./stream/store";
import { toaster } from "./toaster";

FocusStyleManager.onlyShowFocusOnTabs();
if (getReducedMotion()) {
  setReducedMotion(true);
}

const client = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      retry: shouldRetryQuery,
      refetchIntervalInBackground: false,
      refetchOnWindowFocus: false,
    },
  },
});

const orderInvalidator = createCoalescedInvalidator(client, 250);

stream.onOrder = async (update) => {
  orderInvalidator.schedule(pathsForOrderEvent(update.event));
  const filled = update.event === "fill" || update.event === "partial_fill";
  const refused = update.event === "rejected" || update.event === "canceled";
  if (filled || refused) {
    (await toaster()).show({
      message: `${update.event.replace("_", " ")}: ${update.symbol}`,
      intent: refused ? "warning" : "success",
      timeout: 5000,
    });
  }
};
stream.start();

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <StrictMode>
      <BlueprintProvider>
        <QueryClientProvider client={client}>
          <App />
        </QueryClientProvider>
      </BlueprintProvider>
    </StrictMode>,
  );
}
