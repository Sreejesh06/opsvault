import React from 'react';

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
}

const TIER_LABEL: Record<string, string> = {
  edge: 'EDGE',
  bff: 'BFF',
  commerce: 'COMMERCE',
  risk: 'RISK',
  payments: 'PAYMENTS',
  async: 'ASYNC',
  security: 'AUTH/SEC',
  platform: 'PLATFORM',
  data: 'DATA',
  observability: 'OBS',
};

export const TopologyGraph: React.FC<Props> = ({
  services,
  edges,
  alertedServices,
  rootService,
  selectedService,
  onSelectService,
  waveServices,
  replayPhase = null,
}) => {
  const alertedSet = new Set(alertedServices);
  const inReplay = replayPhase !== null && replayPhase !== undefined && Array.isArray(waveServices);
  const waveSet = inReplay ? new Set(waveServices) : null;
  const byLayer: ServiceNode[][] = [[], [], [], [], []];

  for (const svc of services) {
    if (svc.tier === 'edge') byLayer[0].push(svc);
    else if (svc.tier === 'bff') byLayer[1].push(svc);
    else if (['commerce', 'security', 'platform', 'risk'].includes(svc.tier)) byLayer[2].push(svc);
    else if (['payments', 'async'].includes(svc.tier)) byLayer[3].push(svc);
    else byLayer[4].push(svc);
  }

  const width = 1040;
  const height = 470;
  const colX = [95, 300, 520, 745, 945];
  const positions = new Map<string, { x: number; y: number }>();

  byLayer.forEach((col, cIdx) => {
    const n = col.length || 1;
    const step = (height - 70) / Math.max(1, n);
    col.forEach((svc, rIdx) => {
      positions.set(svc.name, {
        x: colX[cIdx],
        y: 44 + step * rIdx + step / 2,
      });
    });
  });

  const activeSet = waveSet ? new Set([...waveSet, rootService]) : new Set([...alertedServices, rootService]);

  return (
    <div className="w-full overflow-x-auto rounded-lg border border-[#1E2633] bg-[#080B10] p-2">
      <div className="flex items-center justify-between px-2 pb-1 text-[11px] font-mono text-slate-400">
        <span>Click any microservice node to inspect upstream dependencies, downstream blast radius &amp; runbooks</span>
        <span className="flex items-center gap-3">
          <span className="text-emerald-400">● Root Cause</span>
          <span className="text-red-400">● Firing Alert</span>
          <span className="text-sky-400">● Selected</span>
        </span>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full min-w-[780px] h-auto">
        <defs>
          <marker id="arrow-muted" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto">
            <path d="M 0 1 L 8 5 L 0 9 z" fill="#334155" />
          </marker>
          <marker id="arrow-hot" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M 0 1 L 8 5 L 0 9 z" fill="#10B981" />
          </marker>
        </defs>

        {['EDGE', 'BFF / API', 'CORE / AUTH', 'PAYMENTS / ASYNC', 'DATA / OBS'].map((lbl, idx) => (
          <text
            key={lbl}
            x={colX[idx]}
            y={18}
            textAnchor="middle"
            className="fill-slate-500 text-[10px] font-mono tracking-wider"
          >
            {lbl}
          </text>
        ))}

        {edges.map((e, i) => {
          const p1 = positions.get(e.from);
          const p2 = positions.get(e.to);
          if (!p1 || !p2) return null;
          const isHot = activeSet.has(e.from) && activeSet.has(e.to);
          const midX = (p1.x + p2.x) / 2;
          return (
            <path
              key={`${e.from}-${e.to}-${i}`}
              d={`M ${p1.x} ${p1.y} C ${midX} ${p1.y}, ${midX} ${p2.y}, ${p2.x} ${p2.y}`}
              fill="none"
              stroke={isHot ? '#10B981' : '#1E293B'}
              strokeWidth={isHot ? 2 : 1}
              strokeOpacity={isHot ? 0.9 : 0.55}
              markerEnd={isHot ? 'url(#arrow-hot)' : 'url(#arrow-muted)'}
            />
          );
        })}

        {services.map((svc) => {
          const pos = positions.get(svc.name);
          if (!pos) return null;
          const isRoot = svc.name === rootService;
          const isAlerted = alertedSet.has(svc.name);
          const isInWave = !waveSet || waveSet.has(svc.name) || isRoot;
          const isSelected = svc.name === selectedService;
          const fill = isRoot
            ? '#064E3B'
            : isAlerted && isInWave
              ? '#450A0A'
              : isSelected
                ? '#0C2D48'
                : '#111622';
          const stroke = isSelected
            ? '#38BDF8'
            : isRoot
              ? '#10B981'
              : isAlerted && isInWave
                ? inReplay
                  ? '#818CF8'
                  : '#EF4444'
                : '#334155';
          const textFill = isSelected
            ? '#BAE6FD'
            : isRoot
              ? '#6EE7B7'
              : isAlerted && isInWave
                ? '#FCA5A5'
                : '#94A3B8';

          return (
            <g
              key={svc.name}
              transform={`translate(${pos.x}, ${pos.y})`}
              onClick={() => onSelectService?.(svc.name)}
              className="cursor-pointer transition-opacity duration-300"
              style={{ opacity: inReplay && !isInWave ? 0.32 : 1 }}
              role="button"
              aria-label={`Inspect service ${svc.name}`}
            >
              {isRoot && (
                <rect
                  x={-72}
                  y={-15}
                  width={144}
                  height={30}
                  rx={6}
                  fill="none"
                  stroke="#10B981"
                  strokeWidth={1.5}
                  className="pulse-ring"
                />
              )}
              <rect
                x={-68}
                y={-12}
                width={136}
                height={24}
                rx={5}
                fill={fill}
                stroke={stroke}
                strokeWidth={isSelected || isRoot || isAlerted ? 1.8 : 1}
              />
              <text
                x={0}
                y={3}
                textAnchor="middle"
                fill={textFill}
                className="text-[10px] font-mono font-medium select-none"
              >
                {svc.name.length > 20 ? `${svc.name.slice(0, 18)}..` : svc.name}
              </text>
              {isRoot && (
                <text x={0} y={-16} textAnchor="middle" className="fill-emerald-400 text-[9px] font-mono font-bold">
                  ROOT CAUSE ({TIER_LABEL[svc.tier] ?? svc.tier.toUpperCase()})
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
};
