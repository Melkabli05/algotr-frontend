import { interpolateRgbBasis, scaleSequential } from "d3";

export type VolRegime = "base" | "stress" | "event" | "calm";
export type OptionSideFilter = "mid" | "calls" | "puts";

export interface TenorSpec {
  id: string;
  label: string;
  days: number;
  years: number;
}

export interface VolSurfacePoint {
  strikeIndex: number;
  tenorIndex: number;
  moneyness: number; // K / S (e.g. 0.80 .. 1.20)
  strike: number;
  tenor: TenorSpec;
  iv: number; // annualized implied volatility as decimal (e.g. 0.245 = 24.5%)
  skewVsAtm: number; // iv - atmIv for this tenor
  delta: number; // approximate Black-Scholes call delta (or put delta when side === 'puts')
}

export interface VolSurfaceSummary {
  atm30d: number;
  riskReversal25d: number; // ~90% put IV - ~110% call IV (positive = put skew)
  butterfly25d: number; // wing convexity: 0.5*(putWing + callWing) - atm
  termSlope: number; // 180D ATM - 30D ATM (positive = contango, negative = backwardation)
  minIv: number;
  maxIv: number;
}

export interface VolSurfaceData {
  symbol: string;
  spot: number;
  regime: VolRegime;
  side: OptionSideFilter;
  assetClass: "etf" | "tech" | "equity" | "crypto";
  moneynessGrid: number[];
  strikes: number[];
  tenors: TenorSpec[];
  grid: VolSurfacePoint[][]; // [tenorIndex][strikeIndex]
  summary: VolSurfaceSummary;
}

export interface Camera3D {
  azimuthDeg: number; // horizontal orbit angle around Z axis
  elevationDeg: number; // vertical tilt angle above XY plane
}

export interface ProjectedPoint {
  x: number;
  y: number;
  depth: number; // larger = closer to camera
}

export interface SurfaceQuad {
  id: string;
  tenorIndex: number;
  strikeIndex: number;
  points: [ProjectedPoint, ProjectedPoint, ProjectedPoint, ProjectedPoint];
  depth: number;
  avgIv: number;
  center: VolSurfacePoint;
}

export const MONEYNESS_GRID = [
  0.8, 0.85, 0.88, 0.91, 0.94, 0.97, 1.0, 1.03, 1.06, 1.09, 1.12, 1.15, 1.2,
] as const;

export const TENOR_SPECS: readonly TenorSpec[] = [
  { id: "7D", label: "7D", days: 7, years: 7 / 365 },
  { id: "14D", label: "14D", days: 14, years: 14 / 365 },
  { id: "30D", label: "30D", days: 30, years: 30 / 365 },
  { id: "60D", label: "60D", days: 60, years: 60 / 365 },
  { id: "90D", label: "90D", days: 90, years: 90 / 365 },
  { id: "180D", label: "180D", days: 180, years: 180 / 365 },
  { id: "365D", label: "1Y", days: 365, years: 1.0 },
] as const;

interface SymbolVolProfile {
  spot: number;
  baseAtm: number; // 30D ATM vol
  skew: number; // negative log-moneyness slope (positive = puts richer than calls)
  curvature: number; // smile convexity
  termSlope: number; // long-term vs short-term slope
  assetClass: "etf" | "tech" | "equity" | "crypto";
}

const KNOWN_PROFILES: Record<string, SymbolVolProfile> = {
  SPUS: {
    spot: 43.2,
    baseAtm: 0.165,
    skew: 0.34,
    curvature: 0.85,
    termSlope: 0.028,
    assetClass: "etf",
  },
  HLAL: {
    spot: 51.8,
    baseAtm: 0.172,
    skew: 0.32,
    curvature: 0.82,
    termSlope: 0.026,
    assetClass: "etf",
  },
  UMMA: {
    spot: 24.4,
    baseAtm: 0.195,
    skew: 0.28,
    curvature: 0.9,
    termSlope: 0.024,
    assetClass: "etf",
  },
  SPY: {
    spot: 592.0,
    baseAtm: 0.152,
    skew: 0.42,
    curvature: 0.95,
    termSlope: 0.032,
    assetClass: "etf",
  },
  QQQ: {
    spot: 518.0,
    baseAtm: 0.198,
    skew: 0.38,
    curvature: 0.92,
    termSlope: 0.029,
    assetClass: "etf",
  },
  NVDA: {
    spot: 141.0,
    baseAtm: 0.445,
    skew: 0.24,
    curvature: 1.18,
    termSlope: -0.012,
    assetClass: "tech",
  },
  MSFT: {
    spot: 438.0,
    baseAtm: 0.235,
    skew: 0.31,
    curvature: 0.88,
    termSlope: 0.022,
    assetClass: "tech",
  },
  AAPL: {
    spot: 254.0,
    baseAtm: 0.228,
    skew: 0.33,
    curvature: 0.86,
    termSlope: 0.025,
    assetClass: "tech",
  },
  AMZN: {
    spot: 224.0,
    baseAtm: 0.285,
    skew: 0.27,
    curvature: 0.94,
    termSlope: 0.018,
    assetClass: "tech",
  },
  TSLA: {
    spot: 412.0,
    baseAtm: 0.58,
    skew: 0.16,
    curvature: 1.45,
    termSlope: -0.025,
    assetClass: "tech",
  },
  BTCUSD: {
    spot: 96400.0,
    baseAtm: 0.54,
    skew: -0.08,
    curvature: 1.38,
    termSlope: 0.045,
    assetClass: "crypto",
  },
  ETHUSD: {
    spot: 3420.0,
    baseAtm: 0.65,
    skew: -0.05,
    curvature: 1.52,
    termSlope: 0.042,
    assetClass: "crypto",
  },
  SOLUSD: {
    spot: 194.0,
    baseAtm: 0.76,
    skew: -0.1,
    curvature: 1.65,
    termSlope: 0.038,
    assetClass: "crypto",
  },
};

function cleanTicker(symbol: string): string {
  return symbol
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

function deterministicHash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

function getSymbolProfile(symbol: string, spotOverride?: number | null): SymbolVolProfile {
  const clean = cleanTicker(symbol || "SPUS");
  const isCrypto =
    symbol.includes("/") || (clean.endsWith("USD") && clean.length >= 6 && clean !== "SPUS");
  const known = KNOWN_PROFILES[clean];
  if (known) {
    return {
      ...known,
      spot: spotOverride && spotOverride > 0 ? spotOverride : known.spot,
    };
  }

  const seed = deterministicHash(clean);
  if (isCrypto) {
    return {
      spot: spotOverride && spotOverride > 0 ? spotOverride : 120 + seed * 400,
      baseAtm: 0.58 + seed * 0.18,
      skew: -0.06 + (seed - 0.5) * 0.08,
      curvature: 1.35 + seed * 0.3,
      termSlope: 0.035,
      assetClass: "crypto",
    };
  }

  return {
    spot: spotOverride && spotOverride > 0 ? spotOverride : 45 + seed * 180,
    baseAtm: 0.22 + seed * 0.16,
    skew: 0.26 + seed * 0.14,
    curvature: 0.85 + seed * 0.35,
    termSlope: 0.02,
    assetClass: "equity",
  };
}

/** Round raw dollar strike to natural market option increments. */
export function roundStrike(raw: number): number {
  if (raw >= 20000) return Math.round(raw / 1000) * 1000;
  if (raw >= 2000) return Math.round(raw / 100) * 100;
  if (raw >= 500) return Math.round(raw / 10) * 10;
  if (raw >= 100) return Math.round(raw / 5) * 5;
  if (raw >= 25) return Math.round(raw);
  return Math.round(raw * 2) / 2;
}

/** Fast Abramowitz & Stegun approximation for standard normal CDF N(x). */
function normalCdf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const absX = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * absX);
  const erf =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-absX * absX);
  return 0.5 * (1 + sign * erf);
}

/** Approximate Black-Scholes Delta (assuming r ~ 4.25% risk-free rate). */
function approxDelta(moneyness: number, years: number, iv: number, side: OptionSideFilter): number {
  const r = 0.0425;
  const sqrtT = Math.sqrt(Math.max(years, 1 / 365));
  const sigma = Math.max(iv, 0.05);
  const d1 = (Math.log(1 / moneyness) + (r + 0.5 * sigma * sigma) * years) / (sigma * sqrtT);
  const callDelta = normalCdf(d1);
  if (side === "puts") return callDelta - 1;
  return callDelta;
}

/**
 * Generates a realistic SVI-inspired parametric implied volatility surface across
 * moneyness (80%..120%) and tenors (7D..1Y) for any equity, ETF, or crypto symbol.
 */
export function buildVolSurface(
  symbol: string,
  options: {
    spot?: number | null;
    regime?: VolRegime;
    side?: OptionSideFilter;
  } = {},
): VolSurfaceData {
  const regime = options.regime ?? "base";
  const side = options.side ?? "mid";
  const profile = getSymbolProfile(symbol, options.spot);

  const regimeConfig = {
    base: { atmMult: 1.0, skewAdd: 0, curveMult: 1.0, frontBump: 0, slopeAdd: 0 },
    stress: { atmMult: 1.38, skewAdd: 0.24, curveMult: 1.28, frontBump: 0.075, slopeAdd: -0.065 },
    event: { atmMult: 1.08, skewAdd: 0.06, curveMult: 1.12, frontBump: 0.145, slopeAdd: -0.05 },
    calm: { atmMult: 0.78, skewAdd: -0.08, curveMult: 0.76, frontBump: -0.015, slopeAdd: 0.02 },
  }[regime];

  const strikes = MONEYNESS_GRID.map((m) => roundStrike(profile.spot * m));
  const grid: VolSurfacePoint[][] = [];

  for (let ti = 0; ti < TENOR_SPECS.length; ti += 1) {
    const tenor = TENOR_SPECS[ti];
    if (!tenor) continue;
    const termFactor = Math.log(tenor.days / 30) / Math.log(365 / 30); // 0 at 30D, +1 at 1Y, negative <30D

    // Front-end event or stress kink decays exponentially with tenor
    const frontKink = regimeConfig.frontBump * Math.exp(-tenor.days / 26);
    const atmIv = Math.max(
      0.07,
      profile.baseAtm * regimeConfig.atmMult +
        (profile.termSlope + regimeConfig.slopeAdd) * termFactor +
        frontKink,
    );

    // Short-dated options exhibit steeper skew & higher smile convexity (~ 1 / T^0.32)
    const tenorSkewDecay = (30 / tenor.days) ** 0.3;
    const tenorCurveDecay = (30 / tenor.days) ** 0.36;

    const row: VolSurfacePoint[] = [];
    for (let si = 0; si < MONEYNESS_GRID.length; si += 1) {
      const m = MONEYNESS_GRID[si];
      const strike = strikes[si];
      if (m == null || strike == null) continue;
      const logM = Math.log(m); // negative for OTM puts (K < S), positive for OTM calls (K > S)

      // SVI-like skew + wing smile term
      const skewTerm =
        -(profile.skew + regimeConfig.skewAdd) * logM * Math.min(tenorSkewDecay, 1.55);
      const smileTerm =
        profile.curvature * regimeConfig.curveMult * logM * logM * Math.min(tenorCurveDecay, 1.65);

      // Subtle side adjustment (put wing liquidity / call wing spread)
      const sideAdj =
        side === "puts"
          ? logM < 0
            ? 0.008 * Math.abs(logM) * 4
            : -0.004
          : side === "calls"
            ? logM > 0
              ? 0.007 * logM * 4
              : -0.005
            : 0;

      // Smooth wing flattening at extreme strikes so wings remain realistic
      const wingDamp = 1 / (1 + 2.2 * logM * logM);
      const rawIv = atmIv + (skewTerm + smileTerm) * (0.45 + 0.55 * wingDamp) + sideAdj;
      const iv = Math.min(1.65, Math.max(0.06, rawIv));

      row.push({
        strikeIndex: si,
        tenorIndex: ti,
        moneyness: m,
        strike,
        tenor,
        iv,
        skewVsAtm: iv - atmIv,
        delta: approxDelta(m, tenor.years, iv, side),
      });
    }
    grid.push(row);
  }

  // Extract standard 30D summary metrics (tenorIndex 2 = 30D, strikeIndex 6 = 100% ATM)
  const row30d = grid[2];
  const row180d = grid[5];
  const atmIdx = 6; // 1.00
  const putWingIdx = 3; // 0.91 (~25 delta put)
  const callWingIdx = 9; // 1.09 (~25 delta call)

  const atm30d = row30d?.[atmIdx]?.iv ?? profile.baseAtm;
  const putWing = row30d?.[putWingIdx]?.iv ?? atm30d;
  const callWing = row30d?.[callWingIdx]?.iv ?? atm30d;
  const riskReversal25d = putWing - callWing;
  const butterfly25d = 0.5 * (putWing + callWing) - atm30d;
  const termSlope = (row180d?.[atmIdx]?.iv ?? atm30d) - atm30d;

  let minIv = Number.POSITIVE_INFINITY;
  let maxIv = Number.NEGATIVE_INFINITY;
  for (const row of grid) {
    for (const pt of row) {
      if (pt.iv < minIv) minIv = pt.iv;
      if (pt.iv > maxIv) maxIv = pt.iv;
    }
  }

  return {
    symbol: symbol.trim().toUpperCase() || "SPUS",
    spot: profile.spot,
    regime,
    side,
    assetClass: profile.assetClass,
    moneynessGrid: [...MONEYNESS_GRID],
    strikes,
    tenors: [...TENOR_SPECS],
    grid,
    summary: {
      atm30d,
      riskReversal25d,
      butterfly25d,
      termSlope,
      minIv,
      maxIv,
    },
  };
}

/**
 * Projects a normalized 3D point (x in [-1,1], y in [-1,1], z in [0,1]) into 2D SVG screen coordinates
 * using yaw (azimuth) + pitch (elevation) rotation and subtle perspective foreshortening.
 */
export function projectPoint3D(
  x: number,
  y: number,
  z: number,
  camera: Camera3D,
  viewport: { width: number; height: number },
): ProjectedPoint {
  const az = (camera.azimuthDeg * Math.PI) / 180;
  const el = (camera.elevationDeg * Math.PI) / 180;
  const cosAz = Math.cos(az);
  const sinAz = Math.sin(az);
  const cosEl = Math.cos(el);
  const sinEl = Math.sin(el);

  // Center z around 0.45 so the 3D surface and all floor/axis ticks sit comfortably inside the viewport
  const zc = (z - 0.45) * 1.05;

  // Rotate around Z (azimuth)
  const xr = x * cosAz - y * sinAz;
  const yr = x * sinAz + y * cosAz;

  // Tilt around X (elevation)
  const yScreen = yr * sinEl - zc * cosEl;
  const depth = yr * cosEl + zc * sinEl;

  // Gentle perspective projection
  const cameraDist = 4.6;
  const perspective = cameraDist / (cameraDist - depth * 0.6);
  const scale = Math.min(viewport.width * 0.27, viewport.height * 0.35);

  return {
    x: viewport.width * 0.51 + xr * scale * perspective,
    y: viewport.height * 0.5 + yScreen * scale * perspective,
    depth,
  };
}

/** Maps a grid coordinate (strikeIndex, tenorIndex, iv) to normalized 3D space. */
export function normalizeSurfaceCoord(
  strikeIndex: number,
  strikeCount: number,
  tenorIndex: number,
  tenorCount: number,
  iv: number,
  ivMin: number,
  ivMax: number,
): [number, number, number] {
  const x = (strikeIndex / Math.max(1, strikeCount - 1)) * 2 - 1;
  const y = (tenorIndex / Math.max(1, tenorCount - 1)) * 2 - 1;
  const span = Math.max(0.06, ivMax - ivMin);
  const z = (iv - ivMin) / span;
  return [x, y, z];
}

/**
 * Builds painter's-algorithm depth-sorted quad facets for the 3D volatility surface.
 * Sorted back-to-front (ascending camera depth) so SVG renders near facets cleanly over far facets.
 */
export function buildSurfaceMesh(
  surface: VolSurfaceData,
  camera: Camera3D,
  viewport: { width: number; height: number },
): {
  quads: SurfaceQuad[];
  projectedGrid: ProjectedPoint[][];
  ivMin: number;
  ivMax: number;
} {
  const tenorCount = surface.tenors.length;
  const strikeCount = surface.moneynessGrid.length;
  const ivPad = Math.max(0.015, (surface.summary.maxIv - surface.summary.minIv) * 0.08);
  const ivMin = Math.max(0.04, surface.summary.minIv - ivPad);
  const ivMax = surface.summary.maxIv + ivPad;

  const projectedGrid: ProjectedPoint[][] = [];
  for (let ti = 0; ti < tenorCount; ti += 1) {
    const row: ProjectedPoint[] = [];
    const surfaceRow = surface.grid[ti];
    for (let si = 0; si < strikeCount; si += 1) {
      const pt = surfaceRow?.[si];
      if (!pt) continue;
      const [nx, ny, nz] = normalizeSurfaceCoord(
        si,
        strikeCount,
        ti,
        tenorCount,
        pt.iv,
        ivMin,
        ivMax,
      );
      row.push(projectPoint3D(nx, ny, nz, camera, viewport));
    }
    projectedGrid.push(row);
  }

  const quads: SurfaceQuad[] = [];
  for (let ti = 0; ti < tenorCount - 1; ti += 1) {
    const pRow0 = projectedGrid[ti];
    const pRow1 = projectedGrid[ti + 1];
    const gRow0 = surface.grid[ti];
    const gRow1 = surface.grid[ti + 1];
    if (!pRow0 || !pRow1 || !gRow0 || !gRow1) continue;

    for (let si = 0; si < strikeCount - 1; si += 1) {
      const p00 = pRow0[si];
      const p10 = pRow0[si + 1];
      const p11 = pRow1[si + 1];
      const p01 = pRow1[si];

      const g00 = gRow0[si];
      const g10 = gRow0[si + 1];
      const g11 = gRow1[si + 1];
      const g01 = gRow1[si];
      if (!p00 || !p10 || !p11 || !p01 || !g00 || !g10 || !g11 || !g01) continue;

      const avgIv = (g00.iv + g10.iv + g11.iv + g01.iv) / 4;
      const depth = (p00.depth + p10.depth + p11.depth + p01.depth) / 4;

      quads.push({
        id: `${ti}-${si}`,
        tenorIndex: ti,
        strikeIndex: si,
        points: [p00, p10, p11, p01],
        depth,
        avgIv,
        center: g00,
      });
    }
  }

  // Painter's algorithm: draw farthest quads (lowest depth) first
  quads.sort((a, b) => a.depth - b.depth);

  return { quads, projectedGrid, ivMin, ivMax };
}

/**
 * D3 perceptual Material Design 3 sequential color scale for Implied Volatility.
 * Cool slate-indigo/teal (low IV) -> emerald-sage -> warm amber -> terracotta-crimson (high IV wings).
 */
export function createVolColorScale(ivMin: number, ivMax: number, dark: boolean) {
  const stops = dark
    ? ["#2c4a7c", "#266f7a", "#2e8b6a", "#b88a38", "#c8554b"]
    : ["#3866a8", "#2d898b", "#3c9d74", "#d2922e", "#c2444a"];

  return scaleSequential<string>(interpolateRgbBasis(stops)).domain([
    ivMin,
    Math.max(ivMin + 0.01, ivMax),
  ]);
}
