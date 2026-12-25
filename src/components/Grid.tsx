import {
  AllCommunityModule,
  type CellKeyDownEvent,
  type ColDef,
  colorSchemeDark,
  colorSchemeLight,
  type GetRowIdParams,
  ModuleRegistry,
  type RowClickedEvent,
  themeQuartz,
} from "ag-grid-community";
import { AgGridReact } from "ag-grid-react";
import { useMemo } from "react";
import { explain } from "../glossary";
import { DENSITY_METRICS, useDensity } from "../shell/density";
import { THEME_PALETTE } from "../shell/palette";

ModuleRegistry.registerModules([AllCommunityModule]);

const base = themeQuartz.withParams({
  fontFamily: '"IBM Plex Sans", system-ui, -apple-system, sans-serif',
  fontSize: 13,
  headerFontSize: 12,
  headerFontWeight: 600,
  rowHeight: 40,
  headerHeight: 40,
  spacing: 6,
  wrapperBorder: false,
  wrapperBorderRadius: 0,
});

export const darkGrid = base.withPart(colorSchemeDark).withParams({
  backgroundColor: THEME_PALETTE.dark.panel,
  headerBackgroundColor: THEME_PALETTE.dark.surfaceHigh,
  borderColor: THEME_PALETTE.dark.rule,
  foregroundColor: THEME_PALETTE.dark.ink,
  headerTextColor: THEME_PALETTE.dark.muted,
  accentColor: THEME_PALETTE.dark.accent,
  rowHoverColor: "rgba(227, 232, 236, 0.08)",
});

export const lightGrid = base.withPart(colorSchemeLight).withParams({
  backgroundColor: THEME_PALETTE.light.panel,
  headerBackgroundColor: THEME_PALETTE.light.surfaceHigh,
  borderColor: THEME_PALETTE.light.rule,
  foregroundColor: THEME_PALETTE.light.ink,
  headerTextColor: THEME_PALETTE.light.muted,
  accentColor: THEME_PALETTE.light.accent,
  rowHoverColor: "rgba(23, 28, 31, 0.08)",
});

const RIGHT = "ag-right-aligned-cell";

function tipped<T>(column: ColDef<T>): ColDef<T> {
  if (column.headerTooltip || !column.headerName) return column;
  const tip = explain(column.headerName);
  return tip ? { ...column, headerTooltip: tip } : column;
}

export function aligned<T>(columns: ColDef<T>[]): ColDef<T>[] {
  return columns.map(tipped).map((column) => {
    if (column.type !== "rightAligned" || column.cellClass == null) return column;
    const own = column.cellClass;
    return {
      ...column,
      cellClass:
        typeof own === "function"
          ? (params) => [own(params) ?? []].flat().concat(RIGHT)
          : [own].flat().concat(RIGHT),
    };
  });
}

interface Props<T> {
  rows: T[] | undefined;
  columns: ColDef<T>[];
  rowId?: (row: T) => string;
  onRow?: (row: T) => void;
  height?: number | "auto";
  empty?: string;
  dark?: boolean;
  ariaLabel?: string;
}

export function Grid<T>({
  rows,
  columns,
  rowId,
  onRow,
  height = "auto",
  empty,
  dark = true,
  ariaLabel,
}: Props<T>) {
  const [density] = useDensity();
  const metrics = DENSITY_METRICS[density];
  const columnDefs = useMemo(() => aligned(columns), [columns]);
  const defaults = useMemo<ColDef<T>>(
    () => ({ sortable: true, resizable: true, minWidth: 70, enableCellChangeFlash: true }),
    [],
  );
  const gridNode = (
    <AgGridReact<T>
      theme={dark ? darkGrid : lightGrid}
      rowData={rows ?? []}
      columnDefs={columnDefs}
      defaultColDef={defaults}
      rowHeight={metrics.rowHeight}
      headerHeight={metrics.headerHeight}
      domLayout={height === "auto" ? "autoHeight" : "normal"}
      getRowId={rowId ? (params: GetRowIdParams<T>) => rowId(params.data) : undefined}
      onRowClicked={
        onRow ? (event: RowClickedEvent<T>) => event.data && onRow(event.data) : undefined
      }
      onCellKeyDown={
        onRow
          ? (event: CellKeyDownEvent<T>) => {
              const rawEvent = event.event as KeyboardEvent | undefined;
              if (!rawEvent) return;
              if ((rawEvent.key === "Enter" || rawEvent.key === " ") && event.data) {
                rawEvent.preventDefault();
                onRow(event.data);
              }
            }
          : undefined
      }
      overlayNoRowsTemplate={empty ?? "No rows"}
      suppressCellFocus={!onRow}
      rowStyle={onRow ? { cursor: "pointer" } : undefined}
      autoSizeStrategy={{ type: "fitGridWidth" }}
      tooltipShowDelay={250}
    />
  );

  const wrapperStyle = height === "auto" ? undefined : { height };
  return ariaLabel ? (
    <section style={wrapperStyle} aria-label={ariaLabel}>
      {gridNode}
    </section>
  ) : (
    <div style={wrapperStyle}>{gridNode}</div>
  );
}
