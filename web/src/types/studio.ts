import type { StormTriageResult } from '../lib/relateEngine';

export type WorkspaceTab = 'incidents' | 'checks' | 'runbooks' | 'services' | 'console';

export type WorkspaceKind = 'demo' | 'custom';

export interface IncidentTicket {
  ticketId: string;
  windowId: string;
  title: string;
  severity: 'SEV-1' | 'SEV-2' | 'SEV-3';
  status: 'open' | 'resolved';
  openedAgo: string;
  mttrLabel?: string;
  noiseMuted: boolean;
  checkedStepIds: string[];
  triage: StormTriageResult;
}

export interface RunbookRow {
  runbook: string;
  title: string;
  service: string;
  drift_status: string;
  body: string;
  broken_symbol: string;
  replacement: string;
  commit_sha: string;
}

export type QuickStartTaskId =
  | 'resolve_incident'
  | 'report_alert'
  | 'fix_runbook'
  | 'connect_stack';

export interface PersistedStudioPrefs {
  onboardingDismissed: boolean;
  welcomeDismissed: boolean;
  completedTasks: QuickStartTaskId[];
  resolvedSeedIds: string[];
  mutedSeedIds: string[];
}
