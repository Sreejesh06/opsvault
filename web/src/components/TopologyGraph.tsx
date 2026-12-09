import React, { useMemo, useRef, useState } from 'react';
import type { CascadeWaveHop } from '../lib/relateEngine';

interface ServiceNode {
  name: string;
  tier: string;
  owner: string;
}

interface Props {
  services: ServiceNode[];
  edges: Array<{ from: string; to: string }>;
  alertedServices: string[];
  rootService: string;
  selectedService?: string | null;
  onSelectService?: (serviceName: string) => void;
  waveServices?: string[];
  replayPhase?: number | null;
  cascadeWave?: CascadeWaveHop[];
}

const FULL_COL_HEADERS = ['Data & obs', 'Payments & async', 'Core & auth', 'BFF & API', 'Edge'];

function fullMeshColumnIndex(tier: string): number {
  if (tier === 'data' || tier === 'observability') return 0;
  if (tier === 'payments' || tier === 'async') return 1;
  if (['commerce', 'security', 'platform', 'risk'].includes(tier)) return 2;
  if (tier === 'bff') return 3;
  return 4;
}

export const TopologyGraph: React.FC<Props> = ({
  services,
  edges,
  alertedServices,
  rootService,
  selectedService,
  onSelectService,
  waveServices,
  replayPhase = null,
  cascadeWave = [],
}) => {
  const [viewMode, setViewMode] = useState<'focused' | 'full'>('focused');
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  const serviceByName = useMemo(
    () => new Map(services.map((s) => [s.name, s])),
    [services],
  );
  const alertedSet = useMemo(() => new Set(alertedServices), [alertedServices]);
  const inReplay = replayPhase !== null && replayPhase !== undefined && Array.isArray(waveServices);
  const waveSet = useMemo(() => (inReplay ? new Set(waveServices) : null), [inReplay, waveServices]);
  const activeSet = useMemo(
    () => (waveSet ? new Set([...waveSet, rootService]) : new Set([...alertedServices, rootService])),
    [waveSet, alertedServices, rootService],
  );

  const hopByService = useMemo(() => {
    const map = new Map<string, number>();
    for (const w of cascadeWave) {
      for (const s of w.services) {
        if (!map.has(s)) map.set(s, w.hop);
      }
    }
    if (rootService && !map.has(rootService)) map.set(rootService, 0);
    return map;
  }, [cascadeWave, rootService]);

  const layout = useMemo(() => {
    // 1. Choose visible node set: keep Causal subgraph strictly to root + alerted nodes
    // (only include a 1-hop bridge if an alerted node has zero direct connections inside the core set)
    const focusedNames = new Set<string>([rootService, ...alertedServices].filter(Boolean));
    if (viewMode === 'focused') {
      const hasCoreNeighbor = (name: string) =>
        edges.some(
          (e) =>
            (e.from === name && focusedNames.has(e.to)) ||
            (e.to === name && focusedNames.has(e.from)),
        );
      for (const alerted of alertedServices) {
        if (hasCoreNeighbor(alerted)) continue;
        const bridge = services.find(
          (s) =>
            !focusedNames.has(s.name) &&
            edges.some((e) => e.from === alerted && e.to === s.name) &&
            edges.some((e) => e.from === s.name && focusedNames.has(e.to)),
        );
        if (bridge) focusedNames.add(bridge.name);
      }
    }

    const visibleServices =
      viewMode === 'focused' && focusedNames.size > 0
        ? services.filter((s) => focusedNames.has(s.name))
        : services;
    const visibleSet = new Set(visibleServices.map((s) => s.name));
    const visibleEdges = edges.filter((e) => visibleSet.has(e.from) && visibleSet.has(e.to));

    const cardW = viewMode === 'focused' ? 196 : 176;
    const cardH = viewMode === 'focused' ? 56 : 44;

    if (viewMode === 'full') {
      const cols: ServiceNode[][] = [[], [], [], [], []];
      for (const svc of visibleServices) {
        cols[fullMeshColumnIndex(svc.tier)].push(svc);
      }
      cols.forEach((col) =>
        col.sort((a, b) => {
          const aAct = Number(a.name === rootService || alertedSet.has(a.name));
          const bAct = Number(b.name === rootService || alertedSet.has(b.name));
          if (aAct !== bAct) return bAct - aAct;
          return a.name.localeCompare(b.name);
        }),
      );

      const maxRows = Math.max(1, ...cols.map((c) => c.length));
      const padX = 44;
      const padY = 50;
      const colStep = 236;
      const rowStep = 64;
      const width = padX * 2 + (cols.length - 1) * colStep + cardW;
      const height = Math.max(540, padY * 2 + (maxRows - 1) * rowStep + cardH);
      const positions = new Map<string, { x: number; y: number; col: number }>();

      cols.forEach((col, cIdx) => {
        const colTotalH = (col.length - 1) * rowStep + cardH;
        const startY = (height - colTotalH) / 2 + cardH / 2;
        col.forEach((svc, rIdx) => {
          positions.set(svc.name, {
            x: padX + cardW / 2 + cIdx * colStep,
            y: startY + rIdx * rowStep,
            col: cIdx,
          });
        });
      });

      const colHeaders = FULL_COL_HEADERS.map((label, idx) => ({
        label,
        x: padX + cardW / 2 + idx * colStep,
      }));

      return { visibleServices, visibleEdges, positions, width, height, cardW, cardH, colHeaders };
    }

    // Longest-path DAG layout for Focused Causal Subgraph (root on left -> callers downstream right)
    const rank = new Map<string, number>();
    if (visibleSet.has(rootService)) rank.set(rootService, 0);

    const maxRankCap = Math.max(1, visibleServices.length);
    for (let iter = 0; iter < maxRankCap; iter++) {
      let changed = false;
      for (const e of visibleEdges) {
        // e.from depends on e.to -> when e.to degrades, e.from sits strictly downstream (to the right)
        const depRank = rank.get(e.to);
        if (depRank === undefined) continue;
        const candidate = Math.min(maxRankCap, depRank + 1);
        if ((rank.get(e.from) ?? -1) < candidate) {
          rank.set(e.from, candidate);
          changed = true;
        }
      }
      if (!changed) break;
    }

    for (const svc of visibleServices) {
      if (!rank.has(svc.name)) rank.set(svc.name, 1);
    }

    // Compress ranks tightly (0, 1, 2, ...) without empty intermediate columns
    const distinctRanks = Array.from(new Set(rank.values())).sort((a, b) => a - b);
    const rankToCol = new Map(distinctRanks.map((r, i) => [r, i]));
    const cols: ServiceNode[][] = distinctRanks.map(() => []);
    for (const svc of visibleServices) {
      const cIdx = rankToCol.get(rank.get(svc.name) ?? 0) ?? 0;
      cols[cIdx].push(svc);
    }

    // Barycenter ordering to minimize edge crossings column-by-column
    const upstreamDeps = new Map<string, string[]>();
    for (const e of visibleEdges) {
      if (!upstreamDeps.has(e.from)) upstreamDeps.set(e.from, []);
      upstreamDeps.get(e.from)!.push(e.to);
    }
    const rowOrder = new Map<string, number>();
    cols[0]?.sort((a, b) => a.name.localeCompare(b.name));
    cols[0]?.forEach((s, idx) => rowOrder.set(s.name, idx));

    for (let c = 1; c < cols.length; c++) {
      cols[c].sort((a, b) => {
        const aUps = (upstreamDeps.get(a.name) ?? []).filter((u) => rowOrder.has(u));
        const bUps = (upstreamDeps.get(b.name) ?? []).filter((u) => rowOrder.has(u));
        const aMean = aUps.length
          ? aUps.reduce((sum, u) => sum + (rowOrder.get(u) ?? 0), 0) / aUps.length
          : 99;
        const bMean = bUps.length
          ? bUps.reduce((sum, u) => sum + (rowOrder.get(u) ?? 0), 0) / bUps.length
          : 99;
        if (Math.abs(aMean - bMean) > 0.01) return aMean - bMean;
        return a.name.localeCompare(b.name);
      });
      cols[c].forEach((s, idx) => rowOrder.set(s.name, idx));
    }

    const colStep = cols.length <= 3 ? 290 : 254;
    const rowStep = 86;
    const padX = 48;
    const padY = 58;
    const maxColRows = Math.max(1, ...cols.map((c) => c.length));
    const width = Math.max(880, padX * 2 + Math.max(0, cols.length - 1) * colStep + cardW);
    const height = Math.max(430, padY * 2 + Math.max(0, maxColRows - 1) * rowStep + cardH);

    const positions = new Map<string, { x: number; y: number; col: number }>();
    cols.forEach((col, cIdx) => {
      const colTotalH = (col.length - 1) * rowStep + cardH;
      const startY = (height - colTotalH) / 2 + cardH / 2;
      col.forEach((svc, rIdx) => {
        positions.set(svc.name, {
          x: padX + cardW / 2 + cIdx * colStep,
          y: startY + rIdx * rowStep,
          col: cIdx,
        });
      });
    });

    const colHeaders = cols.map((_, idx) => ({
      label: idx === 0 ? 'Origin' : `Wave ${idx}`,
      x: padX + cardW / 2 + idx * colStep,
    }));

    return { visibleServices, visibleEdges, positions, width, height, cardW, cardH, colHeaders };
  }, [viewMode, services, edges, rootService, alertedServices, alertedSet]);

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if ((e.target as Element).closest('[data-service-node="true"]')) return;
    dragRef.current = { startX: e.clientX, startY: e.clientY, origX: pan.x, origY: pan.y };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragRef.current) return;
    setPan({
      x: dragRef.current.origX + (e.clientX - dragRef.current.startX),
      y: dragRef.current.origY + (e.clientY - dragRef.current.startY),
    });
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  return (
    <div className="flex flex-col h-full bg-[#15161B]">
      {/* Canvas Control Bar */}
      <div className="px-4 py-2 border-b border-white/[0.07] flex flex-wrap items-center justify-between gap-2 bg-[#18191E]">
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-md border border-white/[0.08] bg-[#15161B] p-0.5 text-[11px] font-medium">
            <button
              type="button"
              onClick={() => {
                setViewMode('focused');
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
              className={`px-2.5 py-1 rounded-[4px] transition-colors duration-150 ${
                viewMode === 'focused'
                  ? 'bg-[#262932] text-[#F2F3F5]'
                  : 'text-[#71717A] hover:text-[#A1A1AA]'
              }`}
            >
              Causal subgraph ({alertedServices.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode('full');
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
              className={`px-2.5 py-1 rounded-[4px] transition-colors duration-150 ${
                viewMode === 'full'
                  ? 'bg-[#262932] text-[#F2F3F5]'
                  : 'text-[#71717A] hover:text-[#A1A1AA]'
              }`}
            >
              Full mesh ({services.length})
            </button>
          </div>
          <span className="hidden sm:inline text-[11px] text-[#71717A]">
            Blast propagation flows left → right
          </span>
        </div>

        <div className="flex items-center gap-3 text-[11px] text-[#A1A1AA]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#3ECF8E]" /> Origin
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#F06E6E]" /> Impacted
          </span>
          {inReplay && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#E59A59]" /> Active hop
            </span>
          )}
          <div className="inline-flex items-center rounded-md border border-white/[0.08] bg-[#15161B] font-mono text-[11px] tabular-nums">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.65, Number((z - 0.15).toFixed(2))))}
              aria-label="Zoom out topology graph"
              className="px-2 py-0.5 text-[#A1A1AA] hover:text-[#F2F3F5]"
            >
              −
            </button>
            <button
              type="button"
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
              className="px-2 py-0.5 border-x border-white/[0.07] text-[#A1A1AA] hover:text-[#F2F3F5]"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.6, Number((z + 0.15).toFixed(2))))}
              aria-label="Zoom in topology graph"
              className="px-2 py-0.5 text-[#A1A1AA] hover:text-[#F2F3F5]"
            >
              +
            </button>
          </div>
        </div>
      </div>

      {/* Main DAG SVG Viewport */}
      <div className="relative flex-1 overflow-auto min-h-[450px]">
        <svg
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          className="w-full h-full min-h-[450px] cursor-grab active:cursor-grabbing select-none"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
        >
          <defs>
            <pattern id="dag-dots" width="22" height="22" patternUnits="userSpaceOnUse">
              <circle cx="1.5" cy="1.5" r="0.8" fill="rgba(255,255,255,0.065)" />
            </pattern>
            <marker id="dag-arrow-muted" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto">
              <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="rgba(255,255,255,0.22)" />
            </marker>
            <marker id="dag-arrow-sage" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto">
              <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#3ECF8E" />
            </marker>
            <marker id="dag-arrow-amber" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto">
              <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#E59A59" />
            </marker>
          </defs>

          <rect width={layout.width} height={layout.height} fill="url(#dag-dots)" />

          <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
            {layout.colHeaders.map((ch) => (
              <text
                key={`${ch.label}-${ch.x}`}
                x={ch.x}
                y={26}
                textAnchor="middle"
                className="fill-[#71717A] text-[10.5px] font-mono"
              >
                {ch.label}
              </text>
            ))}

            {/* Port-to-port edges (upstream right port -> downstream caller left port) */}
            {layout.visibleEdges.map((e, i) => {
              const pCaller = layout.positions.get(e.from);
              const pUp = layout.positions.get(e.to);
              if (!pCaller || !pUp) return null;

              const isHot = activeSet.has(e.from) && activeSet.has(e.to);
              const edgeStroke = isHot
                ? inReplay
                  ? '#E59A59'
                  : '#3ECF8E'
                : 'rgba(255, 255, 255, 0.14)';
              const marker = isHot
                ? inReplay
                  ? 'url(#dag-arrow-amber)'
                  : 'url(#dag-arrow-sage)'
                : 'url(#dag-arrow-muted)';

              const halfW = layout.cardW / 2;
              const halfH = layout.cardH / 2;
              const colDiff = pCaller.col - pUp.col;

              let d: string;
              if (colDiff === 0) {
                // Same-column vertical/side arc so connectors never run across text
                const upperIsUp = pUp.y < pCaller.y;
                const x1 = pUp.x + halfW;
                const y1 = pUp.y;
                const x2 = pCaller.x + halfW;
                const y2 = pCaller.y;
                const arcX = Math.max(x1, x2) + 34;
                d = `M ${x1} ${y1} C ${arcX} ${upperIsUp ? y1 + 4 : y1 - 4}, ${arcX} ${upperIsUp ? y2 - 4 : y2 + 4}, ${x2} ${y2}`;
              } else {
                const forward = pCaller.x >= pUp.x;
                const x1 = forward ? pUp.x + halfW : pUp.x - halfW;
                const y1 = pUp.y;
                const x2 = forward ? pCaller.x - halfW : pCaller.x + halfW;
                const y2 = pCaller.y;
                const dx = Math.abs(x2 - x1);
                if (Math.abs(colDiff) > 1) {
                  // Route skip-column edges smoothly above/below intermediate column centers
                  const arcDir = i % 2 === 0 ? -1 : 1;
                  const arcOffset = arcDir * Math.min(82, 42 + Math.abs(colDiff) * 14);
                  const midY = (y1 + y2) / 2 + arcOffset;
                  d = `M ${x1} ${y1} C ${x1 + (forward ? dx * 0.35 : -dx * 0.35)} ${midY}, ${x2 - (forward ? dx * 0.35 : -dx * 0.35)} ${midY}, ${x2} ${y2}`;
                } else {
                  const cp = Math.max(36, dx * 0.45);
                  d = `M ${x1} ${y1} C ${x1 + (forward ? cp : -cp)} ${y1}, ${x2 - (forward ? cp : -cp)} ${y2}, ${x2} ${y2}`;
                }
              }

              // suppress unused var check cleanly
              void halfH;

              return (
                <path
                  key={`${e.from}-${e.to}-${i}`}
                  d={d}
                  fill="none"
                  stroke={edgeStroke}
                  strokeWidth={isHot ? 1.75 : 1.05}
                  strokeOpacity={isHot ? 0.92 : viewMode === 'full' ? 0.5 : 0.8}
                  markerEnd={marker}
                />
              );
            })}

            {/* Rich SaaS Service Node Cards */}
            {layout.visibleServices.map((svc) => {
              const pos = layout.positions.get(svc.name);
              if (!pos) return null;
              const isRoot = svc.name === rootService;
              const isAlerted = alertedSet.has(svc.name);
              const isInWave = !waveSet || waveSet.has(svc.name) || isRoot;
              const isSelected = svc.name === selectedService;
              const hop = hopByService.get(svc.name);
              const meta = serviceByName.get(svc.name) ?? svc;

              const w = layout.cardW;
              const h = layout.cardH;
              const borderColor = isSelected
                ? '#F2F3F5'
                : isRoot
                  ? '#3ECF8E'
                  : isAlerted && isInWave
                    ? inReplay
                      ? '#E59A59'
                      : '#F06E6E'
                    : 'rgba(255, 255, 255, 0.11)';

              const dotColor = isRoot
                ? '#3ECF8E'
                : isAlerted && isInWave
                  ? inReplay
                    ? '#E59A59'
                    : '#F06E6E'
                  : '#71717A';

              const cardFill = isSelected ? '#282C37' : '#21242D';
              const tagLabel = isRoot ? 'ROOT' : hop !== undefined ? `H${hop}` : null;

              return (
                <g
                  key={svc.name}
                  data-service-node="true"
                  transform={`translate(${pos.x}, ${pos.y})`}
                  onClick={() => onSelectService?.(svc.name)}
                  className="cursor-pointer transition-opacity duration-200"
                  style={{ opacity: inReplay && !isInWave ? 0.28 : 1 }}
                  role="button"
                  aria-label={`Inspect service ${svc.name}`}
                >
                  {isRoot && (
                    <rect
                      x={-w / 2 - 4}
                      y={-h / 2 - 4}
                      width={w + 8}
                      height={h + 8}
                      rx={10}
                      fill="none"
                      stroke="rgba(62, 207, 142, 0.45)"
                      strokeWidth={1.2}
                      className="pulse-ring"
                    />
                  )}

                  {/* Card Surface */}
                  <rect
                    x={-w / 2}
                    y={-h / 2}
                    width={w}
                    height={h}
                    rx={8}
                    fill={cardFill}
                    stroke={borderColor}
                    strokeWidth={isSelected || isRoot ? 1.5 : 1}
                  />

                  {/* Subtle top accent tint bar for root or selected */}
                  {isRoot && (
                    <rect
                      x={-w / 2 + 1}
                      y={-h / 2 + 1}
                      width={w - 2}
                      height={3}
                      rx={2}
                      fill="rgba(62, 207, 142, 0.55)"
                    />
                  )}

                  {/* Left Input & Right Output Ports */}
                  <circle cx={-w / 2} cy={0} r={3} fill="#18191E" stroke={borderColor} strokeWidth={1.2} />
                  <circle cx={w / 2} cy={0} r={3} fill="#18191E" stroke={borderColor} strokeWidth={1.2} />

                  {/* Line 1: Status dot + full service name */}
                  <circle cx={-w / 2 + 14} cy={viewMode === 'focused' ? -9 : -6} r={3.5} fill={dotColor} />
                  <text
                    x={-w / 2 + 24}
                    y={viewMode === 'focused' ? -5.5 : -2.5}
                    className="fill-[#F2F3F5] text-[11px] font-mono font-medium"
                  >
                    {svc.name}
                  </text>

                  {/* Line 2: Team owner + tier metadata & optional hop pill */}
                  <text
                    x={-w / 2 + 14}
                    y={viewMode === 'focused' ? 14 : 13}
                    className="fill-[#A1A1AA] text-[10px] font-sans"
                  >
                    {meta.owner} · {meta.tier}
                  </text>

                  {tagLabel && (
                    <g transform={`translate(${w / 2 - 26}, ${viewMode === 'focused' ? 10 : 9})`}>
                      <rect
                        x={-16}
                        y={-8}
                        width={32}
                        height={15}
                        rx={4}
                        fill={isRoot ? 'rgba(62, 207, 142, 0.14)' : 'rgba(255, 255, 255, 0.06)'}
                      />
                      <text
                        x={0}
                        y={2.5}
                        textAnchor="middle"
                        className={`text-[9px] font-mono tabular-nums ${
                          isRoot ? 'fill-[#3ECF8E]' : 'fill-[#A1A1AA]'
                        }`}
                      >
                        {tagLabel}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}
          </g>
        </svg>
      </div>
    </div>
  );
};
