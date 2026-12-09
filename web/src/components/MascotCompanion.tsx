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
        ? `${triage.teamsSparedWakeup} teams kept asleep · paged ${triage.rootOwnerTeam}`
        : 'Quarantining drifted runbooks via HNSW pre-filter';
    case 'preflight':
      return 'Uncommitted tx sandbox ready · guarantees clean rollback';
    case 'byo':
      return 'Isolated WASM RelateDb · zero uploads leave browser';
    case 'ingest':
      return 'Scrubbing DSNs & JWTs before graph attribution';
    case 'drift':
      return 'Auditing direct paths & 1..4 hop upstream contracts';
    case 'rehearse':
      return 'Step-by-step edge rewiring inside db.begin()';
    case 'cypher':
      return 'conn.classify() planner gate active on read queries';
  }
}

export const MascotCompanion: React.FC<Props> = (props) => {
  if (props.variant === 'hero') {
    const { triage, bootMs } = props;
    return (
      <div className="surface-card p-4 flex flex-col items-center text-center gap-3 relative overflow-hidden">
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-24 opacity-70"
          style={{
            background:
              'radial-gradient(circle at 50% 20%, rgba(232, 128, 74, 0.14), rgba(10, 10, 10, 0) 72%)',
          }}
        />
        <img
          src="./mascot-sentinel.png"
          alt="OpsVault CRT graph sentinel mascot"
          className="relative h-36 w-auto object-contain select-none drop-shadow-[0_12px_24px_rgba(0,0,0,0.75)]"
        />
        <div className="relative w-full surface-inset px-3 py-2 text-left space-y-1">
          <div className="flex items-center justify-between text-[10px] font-mono">
            <span className="text-[#E8804A] uppercase tracking-[0.12em]">Sentinel status</span>
            <span className="inline-flex items-center gap-1 text-[#00C950] tabular-nums">
              <span className="h-1.5 w-1.5 rounded-full bg-[#00C950]" />
              {bootMs}ms boot
            </span>
          </div>
          <p className="text-[11px] font-mono text-[#BEBEBE] leading-snug tabular-nums">
            {triage
              ? `${triage.teamsSparedWakeup} teams kept asleep · ${triage.rootOwnerTeam} paged on ${triage.commitSha}`
              : 'Indexing 422 nodes and 651 causal edges in WebAssembly'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="surface-inset p-2.5 flex items-center gap-2.5">
      <img
        src="./mascot-sentinel.png"
        alt="OpsVault sentinel"
        className="h-10 w-10 object-contain shrink-0 select-none"
      />
      <div className="min-w-0 flex-1">
        <div className="text-[10px] font-mono uppercase tracking-[0.12em] text-[#E8804A]">
          Vault sentinel
        </div>
        <div className="text-[11px] font-mono text-[#BEBEBE] leading-tight line-clamp-2 tabular-nums">
          {sidebarStatusText(props.activeTab, props.triage)}
        </div>
      </div>
    </div>
  );
};
