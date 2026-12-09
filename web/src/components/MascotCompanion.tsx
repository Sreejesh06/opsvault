import React from 'react';
import type { StormTriageResult } from '../lib/relateEngine';

export type StudioTabId = 'warroom' | 'preflight' | 'byo' | 'ingest' | 'drift' | 'rehearse' | 'cypher';

interface HeroProps {
  variant: 'hero';
  triage: StormTriageResult | null;
  bootMs: number;
}

interface SidebarProps {
  variant: 'sidebar';
  activeTab: StudioTabId;
  triage: StormTriageResult | null;
}

type Props = HeroProps | SidebarProps;

function sidebarStatusText(activeTab: StudioTabId, triage: StormTriageResult | null): string {
  switch (activeTab) {
    case 'warroom':
      return triage
        ? `${triage.teamsSparedWakeup} teams kept asleep · ${triage.rootOwnerTeam}`
        : 'HNSW pre-filter quarantines stale runbooks';
    case 'preflight':
      return 'Uncommitted sandbox · guaranteed rollback';
    case 'byo':
      return 'Isolated WASM RelateDb · zero uploads';
    case 'ingest':
      return 'Pre-WAL credential scrubbing enabled';
    case 'drift':
      return 'Auditing paths and 1..4 hop contracts';
    case 'rehearse':
      return 'Stepwise edge rewiring inside db.begin()';
    case 'cypher':
      return 'conn.classify() read-only planner gate';
  }
}

export const MascotCompanion: React.FC<Props> = (props) => {
  if (props.variant === 'hero') {
    const { triage, bootMs } = props;
    return (
      <div className="surface-card p-4 flex flex-col items-center text-center gap-3 relative overflow-hidden">
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-24 opacity-65"
          style={{
            background:
              'radial-gradient(circle at 50% 20%, rgba(229, 154, 89, 0.14), rgba(19, 20, 23, 0) 72%)',
          }}
        />
        <img
          src="./mascot-sentinel.png"
          alt="OpsVault CRT graph sentinel mascot"
          className="relative h-36 w-auto object-contain select-none drop-shadow-[0_12px_20px_rgba(0,0,0,0.45)]"
        />
        <div className="relative w-full surface-inset px-3 py-2 text-left space-y-1">
          <div className="flex items-center justify-between text-[11px] font-medium">
            <span className="text-[#E59A59]">Sentinel</span>
            <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] text-[#3ECF8E] tabular-nums">
              <span className="h-1.5 w-1.5 rounded-full bg-[#3ECF8E]" />
              {bootMs}ms boot
            </span>
          </div>
          <p className="text-[11px] font-mono text-[#A1A1AA] leading-snug tabular-nums">
            {triage
              ? `${triage.teamsSparedWakeup} teams kept asleep · ${triage.rootOwnerTeam} paged on ${triage.commitSha}`
              : 'Indexing 422 nodes and 651 causal edges in WebAssembly'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-white/[0.07] bg-[#1E2026]/80 px-2.5 py-2 flex items-center gap-2.5">
      <img
        src="./mascot-sentinel.png"
        alt="OpsVault sentinel"
        className="h-8 w-8 object-contain shrink-0 select-none"
      />
      <div className="min-w-0 flex-1">
        <div className="text-[11px] font-medium text-[#F2F3F5]">Sentinel</div>
        <div className="text-[10.5px] font-mono text-[#A1A1AA] leading-tight line-clamp-2 tabular-nums">
          {sidebarStatusText(props.activeTab, props.triage)}
        </div>
      </div>
    </div>
  );
};
