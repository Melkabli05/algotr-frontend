import {
  Button,
  Callout,
  FormGroup,
  HTMLSelect,
  InputGroup,
  NumericInput,
  SegmentedControl,
  Tag,
} from "@blueprintjs/core";
import type { ColDef } from "ag-grid-community";
import * as d3 from "d3";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, detail } from "../../api/client";
import type { components } from "../../api/schema";
import { normalizeSymbol } from "../../forms/validation";
import { themePalette } from "../../shell/palette";
import { useEffectiveReducedMotion } from "../../shell/prefs";
import { useDark } from "../../shell/theme";
import { Grid } from "../Grid";
import { Loadable } from "../Loadable";
import { SectionCard } from "../SectionCard";
import { StateView } from "../StateView";
import { StatusBadge } from "../StatusBadge";

type GraphNode = components["schemas"]["GraphNode"];
type ImpactExposure = components["schemas"]["ImpactExposure"];
type GraphMode = "snapshot" | "what-if";

interface SimNode extends d3.SimulationNodeDatum {
  id: string;
  label: string;
  kind: GraphNode["kind"];
}

interface SimLink extends d3.SimulationLinkDatum<SimNode> {
  kind: string;
  weight: number;
}

function parseStrategyWeightsSpec(raw: string): Record<string, Record<string, number>> {
  const result: Record<string, Record<string, number>> = {};
  for (const entry of raw.split(";")) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const eqIndex = trimmed.indexOf("=");
    if (eqIndex <= 0) continue;
    const strategy = trimmed.slice(0, eqIndex).trim();
    const pairsRaw = trimmed.slice(eqIndex + 1).trim();
    if (!strategy || !pairsRaw) continue;
    const weights: Record<string, number> = {};
    for (const pair of pairsRaw.split(",")) {
      const [symRaw, wRaw] = pair.split(":");
      const sym = normalizeSymbol(symRaw ?? "");
      const w = Number(wRaw?.trim());
      if (sym && Number.isFinite(w) && w > 0) {
        weights[sym] = w;
      }
    }
    if (Object.keys(weights).length > 0) {
      result[strategy] = weights;
    }
  }
  return result;
}

const BLAST_COLUMNS: ColDef<ImpactExposure>[] = [
  { field: "target_id", headerName: "Exposed node", flex: 1.4, filter: true },
  {
    field: "target_kind",
    headerName: "Kind",
    width: 150,
    cellRenderer: (p: { value?: string }) => (
      <Tag minimal round>
        {String(p.value ?? "node").replaceAll("_", " ")}
      </Tag>
    ),
  },
  { field: "hops", headerName: "Hops", width: 90, type: "rightAligned", cellClass: "num" },
  {
    field: "propagated_weight",
    headerName: "Weight",
    width: 110,
    type: "rightAligned",
    valueFormatter: (p) => (typeof p.value === "number" ? p.value.toFixed(3) : "—"),
    cellClass: "num",
  },
  {
    field: "path",
    headerName: "Path",
    flex: 2,
    valueFormatter: (p) => (Array.isArray(p.value) ? p.value.join(" → ") : "—"),
    cellClass: "num muted",
  },
];

/**
 * Financial Knowledge Graph rendered from either the canonical server-derived snapshot
 * (GET /intelligence/knowledge-graph/snapshot) or an on-demand custom-weight what-if graph
 * (POST /intelligence/knowledge-graph).
 * Provides WCAG 2.2 AA keyboard-accessible node selection alongside D3 graph rendering.
 */
export function KnowledgeGraphPanel() {
  const dark = useDark();
  const colors = themePalette(dark);
  const reducedMotion = useEffectiveReducedMotion();
  const svgRef = useRef<SVGSVGElement | null>(null);

  const [mode, setMode] = useState<GraphMode>("snapshot");
  const [blastFrom, setBlastFrom] = useState<string | null>(null);
  const [maxHops, setMaxHops] = useState(2);
  const [corrThreshold, setCorrThreshold] = useState(0.7);
  const [weightsSpec, setWeightsSpec] = useState(
    "halal-etf-trend=SPUS:0.50,HLAL:0.30; global-islamic=UMMA:0.20",
  );

  const snapshot = api.useQuery(
    "get",
    "/intelligence/knowledge-graph/snapshot",
    {
      params: {
        query: {
          max_hops: maxHops,
          ...(blastFrom ? { blast_from: blastFrom } : {}),
        },
      },
    },
    { enabled: mode === "snapshot", staleTime: 60_000 },
  );

  const whatIf = api.useMutation("post", "/intelligence/knowledge-graph");

  const runWhatIf = useCallback(
    (targetNode: string | null = blastFrom) => {
      const strategy_weights = parseStrategyWeightsSpec(weightsSpec);
      if (Object.keys(strategy_weights).length === 0) return;
      whatIf.mutate({
        body: {
          strategy_weights,
          corr_threshold: Math.max(0, Math.min(1, corrThreshold)),
          max_hops: Math.max(1, Math.min(5, maxHops)),
          ...(targetNode ? { blast_from: targetNode } : {}),
        },
      });
    },
    [weightsSpec, corrThreshold, maxHops, blastFrom, whatIf.mutate],
  );

  const handleSelectNode = useCallback(
    (nodeId: string | null) => {
      setBlastFrom(nodeId);
      if (mode === "what-if") {
        runWhatIf(nodeId);
      }
    },
    [mode, runWhatIf],
  );

  const data = mode === "snapshot" ? snapshot.data : whatIf.data;
  const sortedNodes = useMemo(() => {
    const nodes = data?.graph.nodes ?? [];
    return [...nodes].sort(
      (a, b) => a.kind.localeCompare(b.kind) || a.label.localeCompare(b.label),
    );
  }, [data]);

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl || !data) return;
    const width = 760;
    const height = 380;
    const svg = d3.select(svgEl);
    svg.selectAll("*").remove();
    svg.attr("viewBox", `0 0 ${width} ${height}`);

    const nodes: SimNode[] = data.graph.nodes.map((n) => ({
      id: n.id,
      label: n.label,
      kind: n.kind,
    }));
    const nodeById = new Set(nodes.map((n) => n.id));
    const links: SimLink[] = data.graph.edges
      .filter((e) => nodeById.has(e.source) && nodeById.has(e.target))
      .map((e) => ({
        source: e.source,
        target: e.target,
        kind: e.kind,
        weight: e.weight,
      }));

    const colorFor = (kind: GraphNode["kind"]) => {
      if (kind === "strategy") return colors.accent;
      if (kind === "instrument") return colors.gain;
      if (kind === "sector") return colors.tertiary;
      if (kind === "compliance_status") return colors.warn;
      return colors.loss;
    };

    const sim = d3
      .forceSimulation(nodes)
      .force(
        "link",
        d3
          .forceLink<SimNode, SimLink>(links)
          .id((d) => d.id)
          .distance(72),
      )
      .force("charge", d3.forceManyBody().strength(-220))
      .force("center", d3.forceCenter(width / 2, height / 2))
      .force("collision", d3.forceCollide(26));

    const linkGroup = svg
      .append("g")
      .attr("stroke", colors.rule)
      .attr("stroke-opacity", 0.7)
      .selectAll("line")
      .data(links)
      .join("line")
      .attr("stroke-width", (d) => Math.max(1, Math.min(3, Math.abs(d.weight) * 2.5)));

    const nodeGroup = svg
      .append("g")
      .selectAll("g")
      .data(nodes)
      .join("g")
      .attr("tabindex", 0)
      .attr("role", "button")
      .attr("aria-label", (d) => `${d.kind.replaceAll("_", " ")}: ${d.label}. Inspect blast radius`)
      .attr("aria-pressed", (d) => (d.id === blastFrom ? "true" : "false"))
      .style("cursor", "pointer")
      .on("click", (_event, d) => handleSelectNode(d.id === blastFrom ? null : d.id))
      .on("keydown", (event: KeyboardEvent, d) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          handleSelectNode(d.id === blastFrom ? null : d.id);
        }
      });

    nodeGroup
      .append("circle")
      .attr("r", (d) => (d.id === blastFrom ? 13 : d.kind === "strategy" ? 11 : 8))
      .attr("fill", (d) => colorFor(d.kind))
      .attr("stroke", (d) => (d.id === blastFrom ? colors.ink : colors.surface))
      .attr("stroke-width", (d) => (d.id === blastFrom ? 2.5 : 1.5));

    nodeGroup
      .append("text")
      .text((d) => d.label)
      .attr("x", 14)
      .attr("y", 4)
      .attr("fill", colors.ink)
      .attr("font-size", 11)
      .attr("font-family", "IBM Plex Mono, monospace");

    const positionNodes = () => {
      linkGroup
        .attr("x1", (d) => (d.source as SimNode).x ?? 0)
        .attr("y1", (d) => (d.source as SimNode).y ?? 0)
        .attr("x2", (d) => (d.target as SimNode).x ?? 0)
        .attr("y2", (d) => (d.target as SimNode).y ?? 0);

      nodeGroup.attr("transform", (d) => {
        const x = Math.max(24, Math.min(width - 24, d.x ?? width / 2));
        const y = Math.max(24, Math.min(height - 24, d.y ?? height / 2));
        return `translate(${x},${y})`;
      });
    };

    if (reducedMotion) {
      sim.stop();
      for (let i = 0; i < 120; i += 1) sim.tick();
      positionNodes();
    } else {
      sim.on("tick", positionNodes);
    }

    return () => {
      sim.stop();
    };
  }, [data, colors, blastFrom, reducedMotion, handleSelectNode]);

  const parsedWhatIf = useMemo(() => parseStrategyWeightsSpec(weightsSpec), [weightsSpec]);

  return (
    <SectionCard
      id="kg"
      title="Exposure knowledge graph"
      subtitle="Links strategies, instruments, sectors, and compliance states for multi-hop blast radius inspection."
      badge={
        <div className="m3-badge-row">
          {mode === "snapshot" ? (
            <StatusBadge kind="dataNature" value="historical" label="Canonical snapshot" compact />
          ) : (
            <>
              <StatusBadge kind="dataNature" value="hypothetical" compact />
              <Tag minimal round icon="info-sign">
                Computed on demand — not persisted
              </Tag>
            </>
          )}
          {data ? (
            <Tag minimal round className="num">
              {data.graph.node_count} nodes · {data.graph.edge_count} edges
            </Tag>
          ) : null}
        </div>
      }
      actions={
        <div className="inline-actions">
          <SegmentedControl
            small
            value={mode}
            onValueChange={(next) => {
              const nextMode = next as GraphMode;
              setMode(nextMode);
              setBlastFrom(null);
              if (nextMode === "what-if" && !whatIf.data) {
                runWhatIf(null);
              }
            }}
            options={[
              { value: "snapshot", label: "Canonical snapshot" },
              { value: "what-if", label: "Custom what-if" },
            ]}
          />
          {data && data.graph.nodes.length > 0 ? (
            <HTMLSelect
              value={blastFrom ?? ""}
              onChange={(e) => handleSelectNode(e.currentTarget.value || null)}
              options={[
                { value: "", label: "Inspect node blast radius…" },
                ...sortedNodes.map((n) => ({
                  value: n.id,
                  label: `${n.kind}: ${n.label}`,
                })),
              ]}
              aria-label="Select node for blast radius"
            />
          ) : null}
          {blastFrom ? (
            <Button small minimal icon="cross" onClick={() => handleSelectNode(null)}>
              Clear
            </Button>
          ) : null}
        </div>
      }
    >
      {mode === "what-if" ? (
        <div className="m3-sub-card stack-sm">
          <div className="settings-fields">
            <FormGroup
              label="Strategy weights (strategy=SYM:W,…; …)"
              labelFor="kg-whatif-weights"
              className="m-0"
              helperText="Example: halal-etf-trend=SPUS:0.50,HLAL:0.30; global=UMMA:0.20"
            >
              <InputGroup
                id="kg-whatif-weights"
                value={weightsSpec}
                onValueChange={setWeightsSpec}
              />
            </FormGroup>
            <FormGroup label="Correlation threshold" labelFor="kg-whatif-corr" className="m-0">
              <NumericInput
                id="kg-whatif-corr"
                fill
                min={0}
                max={1}
                stepSize={0.05}
                value={corrThreshold}
                onValueChange={(v) => Number.isFinite(v) && setCorrThreshold(v)}
              />
            </FormGroup>
            <FormGroup label="Max hops" labelFor="kg-whatif-hops" className="m-0">
              <NumericInput
                id="kg-whatif-hops"
                fill
                min={1}
                max={5}
                value={maxHops}
                onValueChange={(v) => Number.isFinite(v) && setMaxHops(Math.round(v))}
              />
            </FormGroup>
          </div>
          <div className="inline-actions">
            <Button
              small
              intent="primary"
              icon="play"
              disabled={Object.keys(parsedWhatIf).length === 0}
              loading={whatIf.isPending}
              onClick={() => runWhatIf(blastFrom)}
            >
              Compute what-if graph
            </Button>
          </div>
          {whatIf.isError ? (
            <Callout intent="danger" compact>
              {detail(whatIf.error)}
            </Callout>
          ) : null}
        </div>
      ) : null}

      <div className="m3-badge-row">
        <span className="m3-notice-inline">
          <span className="dot" style={{ background: colors.accent }} aria-hidden="true" />
          Strategy
        </span>
        <span className="m3-notice-inline">
          <span className="dot" style={{ background: colors.gain }} aria-hidden="true" />
          Instrument
        </span>
        <span className="m3-notice-inline">
          <span className="dot" style={{ background: colors.tertiary }} aria-hidden="true" />
          Sector
        </span>
        <span className="m3-notice-inline">
          <span className="dot" style={{ background: colors.warn }} aria-hidden="true" />
          Compliance
        </span>
      </div>

      {mode === "snapshot" ? (
        <Loadable
          query={snapshot}
          rows={4}
          isEmpty={!data || data.graph.node_count === 0}
          empty="No graph nodes available"
        >
          <svg
            ref={svgRef}
            className="kg-canvas"
            role="img"
            aria-label="Financial knowledge graph"
          />
        </Loadable>
      ) : whatIf.isPending ? (
        <StateView state="loading" rows={4} title="Computing what-if knowledge graph" />
      ) : !data || data.graph.node_count === 0 ? (
        <StateView
          state="empty"
          icon="graph"
          message="Run Compute what-if graph to inspect custom strategy weight exposures."
        />
      ) : (
        <svg
          ref={svgRef}
          className="kg-canvas"
          role="img"
          aria-label="What-if financial knowledge graph"
        />
      )}

      {sortedNodes.length > 0 ? (
        <fieldset
          className="stack-xs"
          style={{ border: 0, padding: 0, margin: 0 }}
          aria-label="Knowledge graph nodes"
        >
          <legend className="figure-label">
            Keyboard node explorer ({sortedNodes.length} nodes)
          </legend>
          <div className="m3-badge-row">
            {sortedNodes.slice(0, 24).map((node) => {
              const selected = node.id === blastFrom;
              return (
                <Button
                  key={node.id}
                  small
                  className="m3-filter-chip"
                  outlined={!selected}
                  active={selected}
                  aria-pressed={selected}
                  onClick={() => handleSelectNode(selected ? null : node.id)}
                >
                  {node.label}
                </Button>
              );
            })}
          </div>
        </fieldset>
      ) : null}

      {blastFrom && data ? (
        data.blast_radius.length > 0 ? (
          <Grid
            rows={data.blast_radius.slice(0, 25)}
            columns={BLAST_COLUMNS}
            rowId={(item) => `${item.target_id}-${item.hops}`}
            height="auto"
            dark={dark}
            ariaLabel={`Blast radius from ${blastFrom}`}
          />
        ) : (
          <StateView
            state="empty"
            icon="graph"
            message={`No downstream exposures within ${maxHops} hops of ${blastFrom}.`}
          />
        )
      ) : null}
    </SectionCard>
  );
}
