import { usePref } from "./prefs";

export type Density = "compact" | "comfortable" | "expanded";

export const PRIMARY_DENSITIES: readonly { id: Density; label: string; description: string }[] = [
  {
    id: "comfortable",
    label: "Comfortable",
    description: "Balanced spacing for extended sessions",
  },
  {
    id: "compact",
    label: "Compact",
    description: "Higher information density for multi-panel monitoring",
  },
];

export const DENSITY_METRICS: Record<Density, { rowHeight: number; headerHeight: number }> = {
  compact: { rowHeight: 32, headerHeight: 34 },
  comfortable: { rowHeight: 40, headerHeight: 40 },
  expanded: { rowHeight: 48, headerHeight: 46 },
};

export function useDensity(): [Density, (next: Density) => void] {
  return usePref<Density>("ui-density", "comfortable");
}
