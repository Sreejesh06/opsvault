import React from 'react';
import type { StormTriageResult } from '../lib/relateEngine';

export type StudioTabId = 'warroom' | 'preflight' | 'byo' | 'ingest' | 'drift' | 'rehearse' | 'cypher';

interface SidebarProps {
  variant: 'sidebar';
  activeTab: StudioTabId;
  triage: StormTriageResult | null;
}

function sidebarStatusText(activeTab: StudioTabId, triage: StormTriageResult | null): string {
  switch (activeTab) {
    case 'warroom':
      return triage
        ? `Only ${triage.rootOwnerTeam} paged · ${triage.teamsSparedWakeup} teams muted`
        : 'Stale runbooks excluded before search';
    case 'preflight':
      return 'Dry-run mode · rolls back cleanly';
    case 'byo':
      return 'Runs locally · zero data uploaded';
    case 'ingest':
      return 'Secrets stripped before indexing';
    case 'drift':
      return 'Checking env keys & file paths';
    case 'rehearse':
      return 'Preview patch before writing vault';
    case 'cypher':
      return 'Read-only planner guard active';
  }
}

export const MascotCompanion: React.FC<SidebarProps> = ({ activeTab, triage }) => (
  <div className="rounded-lg border border-white/[0.08] bg-[#1E2026]/85 px-2.5 py-2 flex items-center gap-2.5">
    <img
      src="./mascot-sentinel.png"
      alt="OpsVault assistant"
      className="h-8 w-8 object-contain shrink-0 select-none"
    />
    <div className="min-w-0 flex-1">
      <div className="text-[11.5px] font-semibold text-[#F4F4F6]">Sentinel</div>
      <div className="text-[11px] text-[#A1A1AA] leading-tight line-clamp-2">
        {sidebarStatusText(activeTab, triage)}
      </div>
    </div>
  </div>
);
