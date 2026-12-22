import { BarChart, HeatmapChart, LineChart } from "echarts/charts";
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

echarts.use([
  LineChart,
  BarChart,
  HeatmapChart,
  GridComponent,
  LegendComponent,
  MarkLineComponent,
  TooltipComponent,
  VisualMapComponent,
  LegacyGridContainLabel,
  SVGRenderer,
]);

import { themePalette } from "../shell/palette";
import { useDark } from "../shell/theme";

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
  const { muted: text, rule, surfaceHigh, ink, accent, gain, loss } = themePalette(dark);
  const seriesPalette = dark
    ? [accent, gain, "#efb8c8", "#f6bd60", "#ccc2dc", loss]
    : [accent, gain, "#7d5260", "#8c5000", "#625b71", loss];
  const baseTooltip = {
    backgroundColor: surfaceHigh,
    borderColor: rule,
    borderWidth: 1,
    textStyle: { fontFamily: "Plus Jakarta Sans, system-ui, sans-serif", fontSize: 12, color: ink },
    extraCssText: "border-radius: 12px; box-shadow: var(--md-sys-elevation-2);",
  };
  const baseGrid = { left: 16, right: 16, top: 16, bottom: 12, containLabel: true };
  const themed: EChartsOption = {
    backgroundColor: "transparent",
    color: seriesPalette,
    textStyle: { fontFamily: "IBM Plex Mono, monospace", fontSize: 11, color: text },
    ...option,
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
    axisLabel: { color: text },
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
