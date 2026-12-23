/**
 * Official Material Design 3 (https://m3.material.io/) baseline tonal palette.
 * Synchronizes charts (KlineCharts, ECharts, Lightweight Charts) and AG Grid
 * with the CSS custom properties in src/theme.css.
 */
export const THEME_PALETTE = {
  dark: {
    surface: "#141218",
    surfaceLow: "#1d1b20",
    panel: "#211f26",
    surfaceHigh: "#2b2930",
    rule: "#49454f",
    muted: "#cac4d0",
    ink: "#e6e0e9",
    label: "#36343b",
    onInverse: "#f5eff7",
    gain: "#6dd58c",
    loss: "#f2b8b5",
    warn: "#f6bd60",
    accent: "#d0bcff",
    secondary: "#ccc2dc",
    tertiary: "#efb8c8",
    blueGain: "#4c9aff",
    blueLoss: "#f08a24",
    onPrimary: "#381e72",
    primaryContainer: "#4f378b",
    drawdownTop: "rgba(242, 184, 181, 0.06)",
    drawdownBottom: "rgba(242, 184, 181, 0.30)",
  },
  light: {
    surface: "#fef7ff",
    surfaceLow: "#f7f2fa",
    panel: "#f3edf7",
    surfaceHigh: "#ece6f0",
    rule: "#cac4d0",
    muted: "#49454f",
    ink: "#1d1b20",
    label: "#1d1b20",
    onInverse: "#ffffff",
    gain: "#146c2e",
    loss: "#b3261e",
    warn: "#8c5000",
    accent: "#6750a4",
    secondary: "#625b71",
    tertiary: "#7d5260",
    blueGain: "#1d6fd6",
    blueLoss: "#c25e00",
    onPrimary: "#ffffff",
    primaryContainer: "#eaddff",
    drawdownTop: "rgba(179, 38, 30, 0.06)",
    drawdownBottom: "rgba(179, 38, 30, 0.24)",
  },
} as const;

export function themePalette(dark: boolean) {
  return THEME_PALETTE[dark ? "dark" : "light"];
}
