import type { SeriesMarker, Time, UTCTimestamp } from "lightweight-charts";

export interface Marker {
  id: string;
  time: number;
  price: number;
  side: "buy" | "sell";
  title: string;
  lines: string[];
}

export interface MarkerColours {
  buy: string;
  sell: string;
  edge: string;
}

export interface Hover {
  marker: Marker;
  x: number;
  y: number;
}

export function toSeriesMarkers(markers: Marker[], colours: MarkerColours): SeriesMarker<Time>[] {
  return [...markers]
    .sort((a, b) => a.time - b.time)
    .map((marker) => ({
      time: Math.floor(marker.time / 1000) as UTCTimestamp,
      position: marker.side === "buy" ? ("belowBar" as const) : ("aboveBar" as const),
      shape: marker.side === "buy" ? ("arrowUp" as const) : ("arrowDown" as const),
      color: colours[marker.side],
      text: marker.side === "buy" ? "B" : "S",
      size: 1,
    }));
}

export function findMarkerAtTime(markers: Marker[], timeSec: number): Marker | null {
  let matched: Marker | null = null;
  for (const marker of markers) {
    if (Math.floor(marker.time / 1000) === timeSec) {
      matched = marker;
      break;
    }
  }
  return matched;
}
