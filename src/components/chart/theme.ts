import {
  type ChartOptions,
  ColorType,
  CrosshairMode,
  type DeepPartial,
  PriceScaleMode,
} from "lightweight-charts";
import { THEME_PALETTE } from "../../shell/palette";
import type { OhlcBar } from "../liveBars";
import type { Scale } from "./catalog";
import type { Colours } from "./layout";

const FONT = '"IBM Plex Mono", ui-monospace, monospace';

const SURFACES = THEME_PALETTE;

export function palette(dark: boolean, colours: Colours) {
  const surface = SURFACES[dark ? "dark" : "light"];
  const gain = colours === "blue" ? surface.blueGain : surface.gain;
  const loss = colours === "blue" ? surface.blueLoss : surface.loss;
  return { ...surface, gain, loss };
}

function fixed(value: number, digits: number): string {
  return value.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function signed(value: number, digits: number): string {
  return `${value > 0 ? "+" : value < 0 ? "−" : ""}${fixed(Math.abs(value), digits)}`;
}

function compact(value: number): string {
  return value.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 2 });
}

export interface LegendItem {
  title: string;
  value: string;
  color: string;
}

export function legend(digits: number, gain: string, loss: string, muted: string) {
  return (data: { prev: OhlcBar | null; current: OhlcBar | null }): LegendItem[] => {
    const bar = data.current;
    if (!bar) return [];
    const first = data.prev === bar;
    const base = first ? bar.open : (data.prev?.close ?? bar.open);
    const change = bar.close - base;
    const colour = change > 0 ? gain : change < 0 ? loss : muted;
    const rows: LegendItem[] = [
      { title: "O ", value: fixed(bar.open, digits), color: colour },
      { title: "H ", value: fixed(bar.high, digits), color: colour },
      { title: "L ", value: fixed(bar.low, digits), color: colour },
      { title: "C ", value: fixed(bar.close, digits), color: colour },
      {
        title: "",
        value: `${signed(change, digits)} (${base ? signed((change / base) * 100, 2) : "0.00"}%)`,
        color: colour,
      },
    ];
    if (bar.volume != null) {
      rows.push({ title: "Vol ", value: compact(bar.volume), color: muted });
    }
    return rows;
  };
}

export function toPriceScaleMode(scale: Scale): PriceScaleMode {
  if (scale === "logarithm") return PriceScaleMode.Logarithmic;
  if (scale === "percentage") return PriceScaleMode.Percentage;
  return PriceScaleMode.Normal;
}

export function lightweightChartOptions(
  dark: boolean,
  colours: Colours,
  scale: Scale,
  timezone: "UTC" | "America/New_York",
  reducedMotion: boolean,
): DeepPartial<ChartOptions> {
  const { muted, rule, label, accent } = palette(dark, colours);
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

  return {
    autoSize: true,
    layout: {
      background: { type: ColorType.Solid, color: "transparent" },
      textColor: muted,
      fontFamily: FONT,
      fontSize: 11,
      attributionLogo: false,
      panes: {
        separatorColor: rule,
        separatorHoverColor: accent,
        enableResize: true,
      },
    },
    grid: {
      vertLines: { visible: false },
      horzLines: { color: rule },
    },
    crosshair: {
      mode: CrosshairMode.Normal,
      vertLine: { color: muted, labelBackgroundColor: label },
      horzLine: { color: muted, labelBackgroundColor: label },
    },
    rightPriceScale: {
      borderColor: rule,
      mode: toPriceScaleMode(scale),
    },
    timeScale: {
      borderColor: rule,
      timeVisible: true,
      secondsVisible: false,
    },
    localization: {
      timeFormatter: (time: number) => {
        if (typeof time !== "number") return String(time);
        return formatter.format(new Date(time * 1000));
      },
    },
    kineticScroll: {
      mouse: !reducedMotion,
      touch: !reducedMotion,
    },
  };
}
