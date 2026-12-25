// @vitest-environment node
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer as createHttpServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";
import { expect, it } from "vitest";
import config from "../../vite.config";

it("redirects terminal URLs without intercepting API paths or replacing a dev server's dependency cache", async () => {
  const workspace = await mkdtemp(join(tmpdir(), "algotr-vite-test-"));
  const root = join(workspace, "project");
  const cacheDir = join(workspace, "test-cache");
  const liveCache = join(root, "node_modules/.vite/deps");
  const dependency = join(root, "node_modules/cache-probe");
  await mkdir(liveCache, { recursive: true });
  await mkdir(dependency, { recursive: true });
  await writeFile(join(root, "package.json"), '{"type":"module"}');
  await writeFile(join(root, "index.html"), '<div id="root">Terminal fixture</div>');
  await writeFile(
    join(dependency, "package.json"),
    '{"name":"cache-probe","type":"module","main":"index.js"}',
  );
  await writeFile(join(dependency, "index.js"), "export const healthy = true;");
  const liveModule = join(liveCache, "live-module.js");
  const liveModuleSource = "export const version = 'live';";
  await writeFile(liveModule, liveModuleSource);

  const backend = createHttpServer((_request, response) => response.end("backend"));
  await new Promise<void>((resolve) => backend.listen(0, "127.0.0.1", resolve));
  const address = backend.address();
  if (!address || typeof address === "string") throw new Error("Backend did not start");
  const server = await createServer({
    root,
    cacheDir,
    configFile: false,
    base: config.base,
    plugins: config.plugins,
    optimizeDeps: { include: ["cache-probe"], noDiscovery: true },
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
    const optimizedDependency = await fetch(
      `${origin}/ui/@fs/${server.config.cacheDir}/deps/cache-probe.js`,
    );
    expect(optimizedDependency.status).toBe(200);
    expect(await optimizedDependency.text()).toContain("healthy");
    expect(await readFile(liveModule, "utf8")).toBe(liveModuleSource);
  } finally {
    await server.close();
    await new Promise<void>((resolve, reject) =>
      backend.close((error) => (error ? reject(error) : resolve())),
    );
    await rm(workspace, { recursive: true, force: true });
  }
});
