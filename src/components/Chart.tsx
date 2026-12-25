import { BarChart, HeatmapChart, LineChart, TreemapChart } from "echarts/charts";
import {
  GridComponent,
  LegendComponent,
  MarkLineComponent,
  TooltipComponent,
  VisualMapComponent,
} from "echarts/components";
import * as echarts from "echarts/core";
import { LegacyGridContainLabel } from "echarts/features";
import { SVGRenderer } from "echarts/renderers";
import type { EChartsOption } from "echarts/types/dist/shared";
import ReactEChartsCore from "echarts-for-react/esm/core";
import { themePalette } from "../shell/palette";
import { useEffectiveReducedMotion } from "../shell/prefs";
import { useDark } from "../shell/theme";

echarts.use([
  LineChart,
  BarChart,
  HeatmapChart,
  TreemapChart,
  GridComponent,
  LegendComponent,
  MarkLineComponent,
  TooltipComponent,
  VisualMapComponent,
  LegacyGridContainLabel,
  SVGRenderer,
]);

export function Chart({
  option,
  height = 240,
  label,
}: {
  option: EChartsOption;
  height?: number;
  label: string;
}) {
  const dark = useDark();
  const reducedMotion = useEffectiveReducedMotion();
  const {
    muted: text,
    rule,
    surfaceHigh,
    ink,
    accent,
    gain,
    loss,
    tertiary,
    warn,
    secondary,
  } = themePalette(dark);
  const seriesPalette = [accent, gain, tertiary, warn, secondary, loss];
  const baseTooltip = {
    backgroundColor: surfaceHigh,
    borderColor: rule,
    borderWidth: 1,
    textStyle: {
      fontFamily: '"IBM Plex Sans", system-ui, -apple-system, sans-serif',
      fontSize: 12,
      color: ink,
    },
    extraCssText: "border-radius: 12px; box-shadow: var(--md-sys-elevation-2);",
  };
  const baseGrid = { left: 16, right: 16, top: 16, bottom: 12, containLabel: true };
  const themed: EChartsOption = {
    backgroundColor: "transparent",
    color: seriesPalette,
    textStyle: {
      fontFamily: '"IBM Plex Mono", ui-monospace, monospace',
      fontSize: 11,
      color: text,
    },
    ...(reducedMotion ? { animation: false, animationDuration: 0 } : {}),
    ...option,
    ...(reducedMotion ? { animation: false, animationDuration: 0 } : {}),
    grid: Array.isArray(option.grid)
      ? option.grid
      : option.grid
        ? { ...baseGrid, ...option.grid }
        : baseGrid,
    tooltip: Array.isArray(option.tooltip)
      ? option.tooltip
      : option.tooltip
        ? { ...baseTooltip, ...option.tooltip }
        : baseTooltip,
  };
  const styleAxis = (axis: Record<string, unknown>) => ({
    axisLine: { lineStyle: { color: rule } },
    splitLine: { lineStyle: { color: rule } },
    axisLabel: { color: text, fontFamily: '"IBM Plex Mono", ui-monospace, monospace' },
    nameTextStyle: { color: text, fontFamily: '"IBM Plex Sans", system-ui, sans-serif' },
    ...axis,
  });
  for (const axis of ["xAxis", "yAxis"] as const) {
    const found = themed[axis];
    if (found) {
      themed[axis] = (
        Array.isArray(found)
          ? found.map((item) => styleAxis(item as Record<string, unknown>))
          : styleAxis(found as Record<string, unknown>)
      ) as never;
    }
  }
  return (
    <div role="img" aria-label={label}>
      <ReactEChartsCore
        echarts={echarts}
        option={themed}
        style={{ height }}
        notMerge
        lazyUpdate
        opts={{ renderer: "svg" }}
      />
    </div>
  );
}
