import { describe, expect, it } from "vitest";
import {
  buildSurfaceMesh,
  buildVolSurface,
  createVolColorScale,
  MONEYNESS_GRID,
  projectPoint3D,
  roundStrike,
  TENOR_SPECS,
} from "./volSurfaceModel";

describe("volSurfaceModel", () => {
  it("generates realistic equity downside put skew for SPUS", () => {
    const surface = buildVolSurface("SPUS");
    expect(surface.grid).toHaveLength(TENOR_SPECS.length);
    expect(surface.grid[0]).toHaveLength(MONEYNESS_GRID.length);

    // 30D tenor (index 2): 85% OTM put IV should exceed 115% OTM call IV for equity ETF
    const row30d = surface.grid[2];
    expect(row30d).toBeDefined();
    const put85 = row30d?.[1]?.iv ?? 0;
    const atm = row30d?.[6]?.iv ?? 0;
    const call115 = row30d?.[11]?.iv ?? 0;

    expect(put85).toBeGreaterThan(atm);
    expect(put85).toBeGreaterThan(call115);
    expect(surface.summary.riskReversal25d).toBeGreaterThan(0);
    expect(surface.summary.butterfly25d).toBeGreaterThan(0);
    expect(surface.summary.termSlope).toBeGreaterThan(0); // contango in base regime
  });

  it("calibrates crypto assets with higher baseline IV and flatter/call-tilted skew", () => {
    const spus = buildVolSurface("SPUS");
    const btc = buildVolSurface("BTC/USD");

    expect(btc.assetClass).toBe("crypto");
    expect(btc.summary.atm30d).toBeGreaterThan(spus.summary.atm30d * 2);
    expect(btc.summary.riskReversal25d).toBeLessThan(spus.summary.riskReversal25d);
  });

  it("responds accurately to market regime stress presets", () => {
    const base = buildVolSurface("NVDA", { regime: "base" });
    const stress = buildVolSurface("NVDA", { regime: "stress" });
    const event = buildVolSurface("NVDA", { regime: "event" });
    const calm = buildVolSurface("NVDA", { regime: "calm" });

    expect(stress.summary.atm30d).toBeGreaterThan(base.summary.atm30d);
    expect(stress.summary.riskReversal25d).toBeGreaterThan(base.summary.riskReversal25d);
    // Event regime induces front-month backwardation (7D ATM > 90D ATM)
    expect(event.grid[0]?.[6]?.iv ?? 0).toBeGreaterThan(event.grid[4]?.[6]?.iv ?? 0);
    expect(calm.summary.atm30d).toBeLessThan(base.summary.atm30d);
  });

  it("builds depth-sorted 3D surface quads and valid D3 colors", () => {
    const surface = buildVolSurface("MSFT", { spot: 440 });
    const mesh = buildSurfaceMesh(
      surface,
      { azimuthDeg: 38, elevationDeg: 28 },
      { width: 640, height: 340 },
    );

    const expectedQuads = (TENOR_SPECS.length - 1) * (MONEYNESS_GRID.length - 1);
    expect(mesh.quads).toHaveLength(expectedQuads);

    // Strictly back-to-front painter's algorithm ordering
    for (let i = 1; i < mesh.quads.length; i += 1) {
      const curr = mesh.quads[i];
      const prev = mesh.quads[i - 1];
      expect(curr && prev && curr.depth >= prev.depth).toBe(true);
    }

    const pt = projectPoint3D(
      0,
      0,
      0.5,
      { azimuthDeg: 38, elevationDeg: 28 },
      { width: 640, height: 340 },
    );
    expect(Number.isFinite(pt.x)).toBe(true);
    expect(Number.isFinite(pt.y)).toBe(true);

    const darkScale = createVolColorScale(mesh.ivMin, mesh.ivMax, true);
    const lightScale = createVolColorScale(mesh.ivMin, mesh.ivMax, false);
    expect(darkScale(surface.summary.atm30d)).toMatch(/^rgb/);
    expect(lightScale(surface.summary.atm30d)).toMatch(/^rgb/);
    expect(roundStrike(96400)).toBe(96000);
    expect(roundStrike(43.2)).toBe(43);
  });
});
