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
  rootOwnerTeam?: string;
  selectedService?: string | null;
  onSelectService?: (serviceName: string) => void;
  waveServices?: string[];
  replayPhase?: number | null;
  cascadeWave?: CascadeWaveHop[];
  initialViewMode?: 'focused' | 'full';
  hideModeToggle?: boolean;
}

const FULL_COL_HEADERS = [
  'Data & storage',
  'Payments & queues',
  'Core services',
  'API & BFF',
  'Edge & ingress',
];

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
  rootOwnerTeam,
  selectedService,
  onSelectService,
  waveServices,
  replayPhase = null,
  cascadeWave = [],
  initialViewMode = 'focused',
  hideModeToggle = false,
}) => {
  const [viewMode, setViewMode] = useState<'focused' | 'full'>(initialViewMode);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  const serviceByName = useMemo(() => new Map(services.map((s) => [s.name, s])), [services]);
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

    if (viewMode === 'full') {
      const cardW = 192;
      const cardH = 54;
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
      const padX = 36;
      const padTop = 74;
      const padBottom = 36;
      const colStep = 232;
      const rowStep = 72;
      const width = padX * 2 + (cols.length - 1) * colStep + cardW;
      const height = Math.max(580, padTop + padBottom + (maxRows - 1) * rowStep + cardH);
      const positions = new Map<string, { x: number; y: number; wave: number }>();

      cols.forEach((col, cIdx) => {
        const colTotalH = (col.length - 1) * rowStep + cardH;
        const startY = padTop + Math.max(0, (height - padTop - padBottom - colTotalH) / 2) + cardH / 2;
        col.forEach((svc, rIdx) => {
          positions.set(svc.name, {
            x: padX + cardW / 2 + cIdx * colStep,
            y: startY + rIdx * rowStep,
            wave: cIdx,
          });
        });
      });

      const laneHeaders = FULL_COL_HEADERS.map((label, idx) => ({
        label,
        x: padX + cardW / 2 + idx * colStep,
        y: 48,
      }));

      return {
        mode: 'full' as const,
        visibleServices,
        visibleEdges,
        positions,
        width,
        height,
        cardW,
        cardH,
        laneHeaders,
      };
    }

    // Top-to-bottom DAG layout for "Impact path" (1:1 readable scale inside center canvas)
    const rank = new Map<string, number>();
    if (visibleSet.has(rootService)) rank.set(rootService, 0);

    const maxRankCap = Math.max(1, visibleServices.length);
    for (let iter = 0; iter < maxRankCap; iter++) {
      let changed = false;
      for (const e of visibleEdges) {
        // e.from depends on e.to -> e.from cascades strictly downstream (below e.to)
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

    const distinctRanks = Array.from(new Set(rank.values())).sort((a, b) => a - b);
    const rankToRow = new Map(distinctRanks.map((r, i) => [r, i]));
    const rows: ServiceNode[][] = distinctRanks.map(() => []);
    for (const svc of visibleServices) {
      const rIdx = rankToRow.get(rank.get(svc.name) ?? 0) ?? 0;
      rows[rIdx].push(svc);
    }

    // Horizontal barycenter ordering within each wave row to keep vertical connectors straight
    const upstreamDeps = new Map<string, string[]>();
    for (const e of visibleEdges) {
      if (!upstreamDeps.has(e.from)) upstreamDeps.set(e.from, []);
      upstreamDeps.get(e.from)!.push(e.to);
    }
    const colOrder = new Map<string, number>();
    rows[0]?.sort((a, b) => a.name.localeCompare(b.name));
    rows[0]?.forEach((s, idx) => colOrder.set(s.name, idx));

    for (let r = 1; r < rows.length; r++) {
      rows[r].sort((a, b) => {
        const aUps = (upstreamDeps.get(a.name) ?? []).filter((u) => colOrder.has(u));
        const bUps = (upstreamDeps.get(b.name) ?? []).filter((u) => colOrder.has(u));
        const aMean = aUps.length
          ? aUps.reduce((sum, u) => sum + (colOrder.get(u) ?? 0), 0) / aUps.length
          : 99;
        const bMean = bUps.length
          ? bUps.reduce((sum, u) => sum + (colOrder.get(u) ?? 0), 0) / bUps.length
          : 99;
        if (Math.abs(aMean - bMean) > 0.01) return aMean - bMean;
        return a.name.localeCompare(b.name);
      });
      rows[r].forEach((s, idx) => colOrder.set(s.name, idx));
    }

    const cardW = 228;
    const cardH = 58;
    const maxColsInRow = Math.max(1, ...rows.map((r) => r.length));
    const xStep = 246;
    const yStep = 84;
    const padX = 28;
    const padTop = 64; // Leaves clear breathing room below floating top controls
    const padBottom = 26;

    const width = Math.max(520, padX * 2 + Math.max(0, maxColsInRow - 1) * xStep + cardW);
    const height = Math.max(460, padTop + padBottom + Math.max(0, rows.length - 1) * yStep + cardH);

    const positions = new Map<string, { x: number; y: number; wave: number }>();
    rows.forEach((row, rIdx) => {
      const rowSpan = (row.length - 1) * xStep + cardW;
      const startX = (width - rowSpan) / 2 + cardW / 2;
      const y = padTop + cardH / 2 + rIdx * yStep;
      row.forEach((svc, cIdx) => {
        positions.set(svc.name, {
          x: startX + cIdx * xStep,
          y,
          wave: rIdx,
        });
      });
    });

    const laneHeaders = rows.map((_, rIdx) => ({
      label: rIdx === 0 ? 'Origin' : `${rIdx} hop${rIdx > 1 ? 's' : ''}`,
      x: 22,
      y: padTop + cardH / 2 + rIdx * yStep + 4,
    }));

    return {
      mode: 'focused' as const,
      visibleServices,
      visibleEdges,
      positions,
      width,
      height,
      cardW,
      cardH,
      laneHeaders,
    };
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
    <div className="relative flex-1 flex flex-col bg-[#14151A] min-h-[470px] overflow-hidden">
      {/* Floating Canvas Mode Pill (Top-Left) */}
      {!hideModeToggle && (
        <div className="absolute top-3 left-3 z-10 flex items-center gap-2 pointer-events-auto">
          <div className="inline-flex rounded-lg border border-white/[0.11] bg-[#18191E]/95 backdrop-blur-md p-0.5 text-[12px] font-medium shadow-lg">
            <button
              type="button"
              onClick={() => {
                setViewMode('focused');
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
              className={`btn-press px-2.5 py-1 rounded-[6px] ${
                viewMode === 'focused'
                  ? 'bg-[#262932] text-[#F4F4F6]'
                  : 'text-[#A1A1AA] hover:text-[#F4F4F6]'
              }`}
            >
              Impact path ({alertedServices.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode('full');
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
              className={`btn-press px-2.5 py-1 rounded-[6px] ${
                viewMode === 'full'
                  ? 'bg-[#262932] text-[#F4F4F6]'
                  : 'text-[#A1A1AA] hover:text-[#F4F4F6]'
              }`}
            >
              All {services.length} services
            </button>
          </div>
        </div>
      )}

      {/* Floating Legend & Zoom Pill (Top-Right) */}
      <div className="absolute top-3 right-3 z-10 flex items-center gap-2.5 rounded-lg border border-white/[0.11] bg-[#18191E]/95 backdrop-blur-md px-2.5 py-1 text-[11.5px] text-[#A1A1AA] shadow-lg">
        <span className="hidden sm:inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[#3ECF8E]" /> Origin
        </span>
        <span className="hidden sm:inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[#F06E6E]" /> Affected
        </span>
        {inReplay && (
          <span className="hidden sm:inline-flex items-center gap-1.5 text-[#E59A59]">
            <span className="h-2 w-2 rounded-full bg-[#E59A59]" /> Active wave
          </span>
        )}
        <div className="hidden sm:block h-3.5 w-px bg-white/[0.1]" />
        <div className="inline-flex items-center font-mono text-[11px] tabular-nums">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.7, Number((z - 0.15).toFixed(2))))}
            aria-label="Zoom out topology graph"
            className="btn-press px-1.5 py-0.5 text-[#A1A1AA] hover:text-[#F4F4F6]"
          >
            −
          </button>
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
            className="px-1.5 py-0.5 text-[#F4F4F6]"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(1.5, Number((z + 0.15).toFixed(2))))}
            aria-label="Zoom in topology graph"
            className="btn-press px-1.5 py-0.5 text-[#A1A1AA] hover:text-[#F4F4F6]"
          >
            +
          </button>
        </div>
      </div>

      {/* Main Scrollable & Pannable Graph Viewport */}
      <div className="relative flex-1 overflow-auto">
        <svg
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          className={`block mx-auto cursor-grab active:cursor-grabbing select-none ${
            layout.mode === 'focused' ? 'w-full h-auto min-h-[440px]' : 'min-w-[1160px]'
          }`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
        >
          <defs>
            <pattern id="dag-dots" width="22" height="22" patternUnits="userSpaceOnUse">
              <circle cx="1.5" cy="1.5" r="0.85" fill="rgba(255,255,255,0.065)" />
            </pattern>
            <marker id="dag-arrow-muted" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="5" markerHeight="5" orient="auto">
              <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="rgba(255,255,255,0.22)" />
            </marker>
            <marker id="dag-arrow-sage" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6" markerHeight="6" orient="auto">
              <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#3ECF8E" />
            </marker>
            <marker id="dag-arrow-amber" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6" markerHeight="6" orient="auto">
              <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#E59A59" />
            </marker>
          </defs>

          <rect width={layout.width} height={layout.height} fill="url(#dag-dots)" />

          <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
            {/* Subtle Wave / Tier Labels */}
            {layout.laneHeaders.map((lh) => (
              <text
                key={`${lh.label}-${lh.y}-${lh.x}`}
                x={lh.x}
                y={lh.y}
                textAnchor={layout.mode === 'full' ? 'middle' : 'start'}
                style={{ fontFamily: 'var(--font-sans)' }}
                className="fill-[#71717A] text-[10.5px] font-medium"
              >
                {lh.label}
              </text>
            ))}

            {/* Port-to-port Connectors */}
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
              let d: string;

              if (layout.mode === 'full') {
                const colDiff = pCaller.wave - pUp.wave;
                if (colDiff === 0) {
                  const upperIsUp = pUp.y < pCaller.y;
                  const x1 = pUp.x + halfW;
                  const x2 = pCaller.x + halfW;
                  const arcX = Math.max(x1, x2) + 32;
                  d = `M ${x1} ${pUp.y} C ${arcX} ${upperIsUp ? pUp.y + 4 : pUp.y - 4}, ${arcX} ${upperIsUp ? pCaller.y - 4 : pCaller.y + 4}, ${x2} ${pCaller.y}`;
                } else {
                  const forward = pCaller.x >= pUp.x;
                  const x1 = forward ? pUp.x + halfW : pUp.x - halfW;
                  const x2 = forward ? pCaller.x - halfW : pCaller.x + halfW;
                  const dx = Math.abs(x2 - x1);
                  if (Math.abs(colDiff) > 1) {
                    const arcDir = i % 2 === 0 ? -1 : 1;
                    const midY = (pUp.y + pCaller.y) / 2 + arcDir * 56;
                    d = `M ${x1} ${pUp.y} C ${x1 + (forward ? dx * 0.35 : -dx * 0.35)} ${midY}, ${x2 - (forward ? dx * 0.35 : -dx * 0.35)} ${midY}, ${x2} ${pCaller.y}`;
                  } else {
                    const cp = Math.max(32, dx * 0.45);
                    d = `M ${x1} ${pUp.y} C ${x1 + (forward ? cp : -cp)} ${pUp.y}, ${x2 - (forward ? cp : -cp)} ${pCaller.y}, ${x2} ${pCaller.y}`;
                  }
                }
              } else {
                // Top-to-bottom connectors (upstream bottom port -> downstream top port)
                const rowDiff = pCaller.wave - pUp.wave;
                if (rowDiff === 0) {
                  const rightWard = pCaller.x >= pUp.x;
                  const x1 = pUp.x + (rightWard ? halfW : -halfW);
                  const x2 = pCaller.x + (rightWard ? -halfW : halfW);
                  const midY = pUp.y - halfH - 22;
                  d = `M ${x1} ${pUp.y} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${pCaller.y}`;
                } else if (Math.abs(rowDiff) > 1) {
                  // Route skip-wave edges laterally around intermediate cards
                  const forward = pCaller.y >= pUp.y;
                  const x1 = pUp.x;
                  const y1 = pUp.y + (forward ? halfH : -halfH);
                  const x2 = pCaller.x;
                  const y2 = pCaller.y + (forward ? -halfH : halfH);
                  const centerBias = (x1 + x2) / 2 >= layout.width / 2 ? 1 : -1;
                  const swingX = (x1 + x2) / 2 + centerBias * (112 + Math.abs(rowDiff) * 26);
                  const dy = Math.abs(y2 - y1);
                  d = `M ${x1} ${y1} C ${swingX} ${y1 + (forward ? dy * 0.28 : -dy * 0.28)}, ${swingX} ${y2 - (forward ? dy * 0.28 : -dy * 0.28)}, ${x2} ${y2}`;
                } else {
                  const forward = pCaller.y >= pUp.y;
                  const x1 = pUp.x;
                  const y1 = pUp.y + (forward ? halfH : -halfH);
                  const x2 = pCaller.x;
                  const y2 = pCaller.y + (forward ? -halfH : halfH);
                  const cy = Math.max(26, Math.abs(y2 - y1) * 0.52);
                  d = `M ${x1} ${y1} C ${x1} ${y1 + (forward ? cy : -cy)}, ${x2} ${y2 - (forward ? cy : -cy)}, ${x2} ${y2}`;
                }
              }

              return (
                <path
                  key={`${e.from}-${e.to}-${i}`}
                  d={d}
                  fill="none"
                  stroke={edgeStroke}
                  strokeWidth={isHot ? 1.85 : 1.05}
                  strokeOpacity={isHot ? 0.92 : layout.mode === 'full' ? 0.45 : 0.78}
                  markerEnd={marker}
                />
              );
            })}

            {/* True-Scale Service Node Cards */}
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
                ? '#F4F4F6'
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

              const cardFill = isSelected ? '#272B35' : '#1E2026';
              const roleBadge = isRoot
                ? 'ROOT CAUSE'
                : hop !== undefined
                  ? `WAVE ${hop} · +${hop * 18}s`
                  : null;
              const pagingStatus = isRoot
                ? rootOwnerTeam
                  ? 'Paged'
                  : 'Paged'
                : isAlerted
                  ? 'Muted'
                  : null;

              return (
                <g
                  key={svc.name}
                  data-service-node="true"
                  transform={`translate(${pos.x}, ${pos.y})`}
                  onClick={() => onSelectService?.(svc.name)}
                  className="cursor-pointer transition-opacity duration-150"
                  style={{ opacity: inReplay && !isInWave ? 0.26 : 1 }}
                  role="button"
                  aria-label={`Inspect service ${svc.name}`}
                >
                  {isRoot && (
                    <rect
                      x={-w / 2 - 4}
                      y={-h / 2 - 4}
                      width={w + 8}
                      height={h + 8}
                      rx={12}
                      fill="none"
                      stroke="rgba(62, 207, 142, 0.42)"
                      strokeWidth={1.2}
                      className="pulse-ring"
                    />
                  )}

                  {/* Main Card Surface */}
                  <rect
                    x={-w / 2}
                    y={-h / 2}
                    width={w}
                    height={h}
                    rx={9}
                    fill={cardFill}
                    stroke={borderColor}
                    strokeWidth={isSelected || isRoot ? 1.5 : 1}
                  />

                  {/* Connection Ports */}
                  {layout.mode === 'focused' ? (
                    <>
                      <circle cx={0} cy={-h / 2} r={3.2} fill="#14151A" stroke={borderColor} strokeWidth={1.25} />
                      <circle cx={0} cy={h / 2} r={3.2} fill="#14151A" stroke={borderColor} strokeWidth={1.25} />
                    </>
                  ) : (
                    <>
                      <circle cx={-w / 2} cy={0} r={3} fill="#14151A" stroke={borderColor} strokeWidth={1.2} />
                      <circle cx={w / 2} cy={0} r={3} fill="#14151A" stroke={borderColor} strokeWidth={1.2} />
                    </>
                  )}

                  {layout.mode === 'focused' ? (
                    <>
                      {/* Row 1: Role Badge & Paging Status */}
                      <circle cx={-w / 2 + 13} cy={-15} r={3.2} fill={dotColor} />
                      {roleBadge && (
                        <text
                          x={-w / 2 + 22}
                          y={-11.5}
                          style={{ fontFamily: 'var(--font-sans)' }}
                          className={`text-[9.5px] font-semibold tracking-[0.04em] ${
                            isRoot ? 'fill-[#3ECF8E]' : inReplay ? 'fill-[#E59A59]' : 'fill-[#F06E6E]'
                          }`}
                        >
                          {roleBadge}
                        </text>
                      )}
                      {pagingStatus && (
                        <text
                          x={w / 2 - 12}
                          y={-11.5}
                          textAnchor="end"
                          style={{ fontFamily: 'var(--font-sans)' }}
                          className={`text-[10px] font-medium ${
                            isRoot ? 'fill-[#3ECF8E]' : 'fill-[#71717A]'
                          }`}
                        >
                          {pagingStatus}
                        </text>
                      )}

                      {/* Row 2: Crisp Human-Sized Service Name */}
                      <text
                        x={-w / 2 + 12}
                        y={4}
                        style={{ fontFamily: 'var(--font-sans)' }}
                        className="fill-[#F4F4F6] text-[13px] font-semibold tracking-[-0.015em]"
                      >
                        {svc.name}
                      </text>

                      {/* Row 3: Team + Tier */}
                      <text
                        x={-w / 2 + 12}
                        y={19.5}
                        style={{ fontFamily: 'var(--font-sans)' }}
                        className="fill-[#A1A1AA] text-[11px]"
                      >
                        {meta.owner} team · {meta.tier}
                      </text>
                    </>
                  ) : (
                    <>
                      <circle cx={-w / 2 + 13} cy={-8} r={3.3} fill={dotColor} />
                      <text
                        x={-w / 2 + 22}
                        y={-4.5}
                        style={{ fontFamily: 'var(--font-sans)' }}
                        className="fill-[#F4F4F6] text-[12px] font-medium"
                      >
                        {svc.name}
                      </text>
                      <text
                        x={-w / 2 + 13}
                        y={13}
                        style={{ fontFamily: 'var(--font-sans)' }}
                        className="fill-[#A1A1AA] text-[10.5px]"
                      >
                        {meta.owner} · {meta.tier}
                      </text>
                    </>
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
