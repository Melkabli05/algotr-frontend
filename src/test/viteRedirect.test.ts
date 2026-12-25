// @vitest-environment node
import { mkdtemp, rm } from "node:fs/promises";
import { createServer as createHttpServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";
import { expect, it } from "vitest";
import config from "../../vite.config";

it("redirects terminal root URLs without intercepting application or API paths", async () => {
  const backend = createHttpServer((_request, response) => response.end("backend"));
  await new Promise<void>((resolve) => backend.listen(0, "127.0.0.1", resolve));
  const address = backend.address();
  if (!address || typeof address === "string") throw new Error("Backend did not start");
  const cacheDir = await mkdtemp(join(tmpdir(), "algotr-vite-test-"));
  const server = await createServer({
    cacheDir,
    configFile: false,
    base: config.base,
    plugins: config.plugins,
    logLevel: "silent",
    server: {
      host: "127.0.0.1",
      port: 0,
      proxy: { "^/(?!ui(?:/|$))": `http://127.0.0.1:${address.port}` },
      watch: { ignored: "**/*" },
    },
  });
  try {
    await server.listen();
    const viteAddress = server.httpServer?.address();
    if (!viteAddress || typeof viteAddress === "string") throw new Error("Vite did not start");
    const origin = `http://127.0.0.1:${viteAddress.port}`;
    for (const [path, destination] of [
      ["/", "/ui/"],
      ["/ui", "/ui/"],
      ["/ui?tab=mandates", "/ui/?tab=mandates"],
    ]) {
      const response = await fetch(`${origin}${path}`, { redirect: "manual" });
      expect(response.status).toBe(302);
      expect(response.headers.get("location")).toBe(destination);
    }
    expect((await fetch(`${origin}/ui/system`)).status).toBe(200);
    expect(await (await fetch(`${origin}/health`)).text()).toBe("backend");
  } finally {
    await server.close();
    await new Promise<void>((resolve, reject) =>
      backend.close((error) => (error ? reject(error) : resolve())),
    );
    await rm(cacheDir, { recursive: true, force: true });
  }
});
