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
    <div className="w-full overflow-x-auto surface-inset p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1.5 pb-2 text-[11px] font-mono text-[#737373]">
        <span>Select any service node to inspect upstream callers, commits, and guarded runbooks</span>
        <span className="flex items-center gap-3.5 text-[#BEBEBE]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#00C950]" /> Root cause
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#E40014]" /> Firing alert
          </span>
          {inReplay && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#E8804A]" /> Active wave
            </span>
          )}
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#FAFAFA]" /> Selected
          </span>
        </span>
      </div>

      <svg viewBox={`0 0 ${width} ${height}`} className="w-full min-w-[780px] h-auto rounded-md bg-[#0A0A0A]/70">
        <defs>
          <pattern id="topo-dots" width="18" height="18" patternUnits="userSpaceOnUse">
            <circle cx="1.5" cy="1.5" r="0.8" fill="rgba(255,255,255,0.06)" />
          </pattern>
          <marker id="arrow-muted" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto">
            <path d="M 0 1 L 8 5 L 0 9 z" fill="rgba(255,255,255,0.18)" />
          </marker>
          <marker id="arrow-hot" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M 0 1 L 8 5 L 0 9 z" fill="#00C950" />
          </marker>
          <marker id="arrow-wave" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M 0 1 L 8 5 L 0 9 z" fill="#E8804A" />
          </marker>
        </defs>

        <rect width={width} height={height} fill="url(#topo-dots)" />

        {['EDGE', 'BFF / API', 'CORE / AUTH', 'PAYMENTS / ASYNC', 'DATA / OBS'].map((lbl, idx) => (
          <text
            key={lbl}
            x={colX[idx]}
            y={20}
            textAnchor="middle"
            className="fill-[#737373] text-[10px] font-mono tracking-[0.12em]"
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
          const edgeStroke = isHot ? (inReplay ? '#E8804A' : '#00C950') : 'rgba(255, 255, 255, 0.08)';
          const marker = isHot ? (inReplay ? 'url(#arrow-wave)' : 'url(#arrow-hot)') : 'url(#arrow-muted)';
          return (
            <path
              key={`${e.from}-${e.to}-${i}`}
              d={`M ${p1.x} ${p1.y} C ${midX} ${p1.y}, ${midX} ${p2.y}, ${p2.x} ${p2.y}`}
              fill="none"
              stroke={edgeStroke}
              strokeWidth={isHot ? 1.8 : 1}
              strokeOpacity={isHot ? 0.92 : 0.7}
              markerEnd={marker}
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
            ? 'rgba(0, 201, 80, 0.14)'
            : isAlerted && isInWave
              ? inReplay
                ? 'rgba(210, 86, 17, 0.18)'
                : 'rgba(228, 0, 20, 0.16)'
              : isSelected
                ? 'rgba(250, 250, 250, 0.12)'
                : '#161616';
          const stroke = isSelected
            ? '#FAFAFA'
            : isRoot
              ? '#00C950'
              : isAlerted && isInWave
                ? inReplay
                  ? '#E8804A'
                  : '#E40014'
                : 'rgba(255, 255, 255, 0.13)';
          const textFill = isSelected
            ? '#FAFAFA'
            : isRoot
              ? '#6EE7B7'
              : isAlerted && isInWave
                ? inReplay
                  ? '#FCD3B8'
                  : '#FCA5A5'
                : '#BEBEBE';

          return (
            <g
              key={svc.name}
              transform={`translate(${pos.x}, ${pos.y})`}
              onClick={() => onSelectService?.(svc.name)}
              className="cursor-pointer transition-opacity duration-200"
              style={{ opacity: inReplay && !isInWave ? 0.28 : 1 }}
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
                  stroke="#00C950"
                  strokeWidth={1.3}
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
                strokeWidth={isSelected || isRoot || isAlerted ? 1.5 : 1}
              />
              <text
                x={0}
                y={3.5}
                textAnchor="middle"
                fill={textFill}
                className="text-[10px] font-mono font-normal select-none"
              >
                {svc.name.length > 20 ? `${svc.name.slice(0, 18)}..` : svc.name}
              </text>
              {isRoot && (
                <text x={0} y={-17} textAnchor="middle" className="fill-[#00C950] text-[8.5px] font-mono tracking-[0.08em]">
                  ROOT ({TIER_LABEL[svc.tier] ?? svc.tier.toUpperCase()})
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
};
