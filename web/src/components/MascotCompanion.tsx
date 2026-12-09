import React from 'react';
import type { StormTriageResult } from '../lib/relateEngine';
import type { WorkspaceTab } from '../types/studio';

interface SidebarProps {
  activeTab: WorkspaceTab;
  triage: StormTriageResult | null;
}

function sidebarStatusText(activeTab: WorkspaceTab, triage: StormTriageResult | null): string {
  switch (activeTab) {
    case 'incidents':
      return triage
        ? `Only ${triage.rootOwnerTeam} paged · ${triage.teamsSparedWakeup} teams spared`
        : 'Stale runbooks excluded automatically';
    case 'checks':
      return 'Dry-run mode · rolls back cleanly';
    case 'runbooks':
      return 'Inline patch preview inside db.begin()';
    case 'services':
      return 'Dependency blast & runbook coverage';
    case 'console':
      return 'Read-only planner guard active';
  }
}

export const MascotCompanion: React.FC<SidebarProps> = ({ activeTab, triage }) => (
  <div className="rounded-lg border border-white/[0.08] bg-[#1E2026]/85 px-2.5 py-2 flex items-center gap-2.5">
    <img
      src="./mascot-sentinel.png"
      alt="OpsVault assistant"
      className="h-7 w-7 object-contain shrink-0 select-none"
    />
    <div className="min-w-0 flex-1">
      <div className="text-[11.5px] font-semibold text-[#F4F4F6]">Sentinel</div>
      <div className="text-[11px] text-[#A1A1AA] leading-tight line-clamp-2">
        {sidebarStatusText(activeTab, triage)}
      </div>
    </div>
  </div>
);
