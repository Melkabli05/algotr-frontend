/**
 * Institutional financial Material Design 3 tonal palette.
 * Synchronizes charts (KlineCharts, ECharts, Lightweight Charts, D3) and AG Grid
 * with the CSS custom properties in src/theme.css.
 */
export const THEME_PALETTE = {
  dark: {
    surface: "#101417",
    surfaceLow: "#161b1f",
    panel: "#1b2126",
    surfaceHigh: "#242b31",
    rule: "#3e484f",
    muted: "#bec7ce",
    ink: "#e3e8ec",
    label: "#2d353d",
    onInverse: "#eef2f5",
    gain: "#6dd58c",
    loss: "#f2b8b5",
    warn: "#f6bd60",
    accent: "#7fd0e3",
    secondary: "#b3cbd3",
    tertiary: "#bec6e8",
    blueGain: "#4c9aff",
    blueLoss: "#f08a24",
    onPrimary: "#003642",
    primaryContainer: "#004e5f",
    drawdownTop: "rgba(242, 184, 181, 0.06)",
    drawdownBottom: "rgba(242, 184, 181, 0.30)",
  },
  light: {
    surface: "#f8fafb",
    surfaceLow: "#f2f5f7",
    panel: "#ecf0f3",
    surfaceHigh: "#e5eaee",
    rule: "#c4cdd3",
    muted: "#444d54",
    ink: "#171c1f",
    label: "#171c1f",
    onInverse: "#ffffff",
    gain: "#146c2e",
    loss: "#b3261e",
    warn: "#8c5000",
    accent: "#0e5a6d",
    secondary: "#4a6269",
    tertiary: "#4e5d7d",
    blueGain: "#1d6fd6",
    blueLoss: "#c25e00",
    onPrimary: "#ffffff",
    primaryContainer: "#cbeaf3",
    drawdownTop: "rgba(179, 38, 30, 0.06)",
    drawdownBottom: "rgba(179, 38, 30, 0.24)",
  },
} as const;

export function themePalette(dark: boolean) {
  return THEME_PALETTE[dark ? "dark" : "light"];
}
