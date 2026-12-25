import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const api = "http://localhost:8000";

export default defineConfig({
  base: "/ui/",
  optimizeDeps: {
    include: ["d3"],
  },
  plugins: [
    react(),
    {
      name: "redirect-terminal-root",
      configureServer(server) {
        server.middlewares.use((request, response, next) => {
          const url = new URL(request.url ?? "/", "http://localhost");
          if (
            (request.method === "GET" || request.method === "HEAD") &&
            (url.pathname === "/" || url.pathname === "/ui")
          ) {
            response.writeHead(302, { Location: `/ui/${url.search}` });
            response.end();
            return;
          }
          next();
        });
      },
    },
  ],
  server: {
    proxy: {
      "/stream": { target: "ws://localhost:8000", ws: true },
      "^/(?!ui(?:/|$))": api,
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["src/test/setup.ts"],
    css: false,
  },
});
