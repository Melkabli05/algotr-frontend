import { BarChart, HeatmapChart, LineChart } from "echarts/charts";
import {
  GridComponent,
  LegendComponent,
  MarkLineComponent,
  TooltipComponent,
  VisualMapComponent,
} from "echarts/components";
import * as echarts from "echarts/core";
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
  SVGRenderer,
]);

import { GRAY as NEUTRAL_GRAY, THEME_PALETTE, themePalette } from "../shell/palette";
import { useDark } from "../shell/theme";

export const GAIN = THEME_PALETTE.dark.gain;
export const LOSS = THEME_PALETTE.dark.loss;
export const ACCENT_DARK = THEME_PALETTE.dark.accent;
export const ACCENT_LIGHT = THEME_PALETTE.light.accent;
export const GRAY = NEUTRAL_GRAY;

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
  const { muted: text, rule } = themePalette(dark);
  const themed: EChartsOption = {
    backgroundColor: "transparent",
    textStyle: { fontFamily: "IBM Plex Mono, monospace", fontSize: 11, color: text },
    grid: { left: 8, right: 16, top: 16, bottom: 8, containLabel: true },
    ...option,
  };
  for (const axis of ["xAxis", "yAxis"] as const) {
    const found = themed[axis];
    if (found && !Array.isArray(found)) {
      themed[axis] = {
        axisLine: { lineStyle: { color: rule } },
        splitLine: { lineStyle: { color: rule } },
        axisLabel: { color: text },
        ...found,
      } as never;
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
