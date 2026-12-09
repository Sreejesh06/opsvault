import React, { useEffect, useMemo, useState } from 'react';
import { IconAlert, IconBook, IconClose, IconGraph, IconLayers, IconPlus, IconRadar, IconRollback, IconSearch, IconTerminal } from './StudioIcons';
import type { IncidentTicket, RunbookRow, WorkspaceTab } from '../types/studio';

interface Props {
  open: boolean;
  onClose: () => void;
  incidents: IncidentTicket[];
  services: Array<{ name: string; tier: string; owner: string }>;
  runbooks: RunbookRow[];
  onSelectIncident: (ticketId: string) => void;
  onSelectService: (serviceName: string) => void;
  onSelectRunbook: (runbookSlug: string) => void;
  onNavigateTab: (tab: WorkspaceTab) => void;
  onOpenReportAlert: () => void;
  onOpenConnectStack: () => void;
  onOpenAbout: () => void;
  onResetDemo: () => void;
}

interface PaletteEntry {
  id: string;
  group: 'Actions' | 'Incidents' | 'Services' | 'Runbooks';
  title: string;
  subtitle: string;
  badge?: string;
  onRun: () => void;
}

export const CommandPaletteModal: React.FC<Props> = ({
  open,
  onClose,
  incidents,
  services,
  runbooks,
  onSelectIncident,
  onSelectService,
  onSelectRunbook,
  onNavigateTab,
  onOpenReportAlert,
  onOpenConnectStack,
  onOpenAbout,
  onResetDemo,
}) => {
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);

  useEffect(() => {
    if (open) {
      setQuery('');
      setCursor(0);
    }
  }, [open]);

  const entries = useMemo<PaletteEntry[]>(() => {
    const actions: PaletteEntry[] = [
      {
        id: 'act-report',
        group: 'Actions',
        title: 'Report or paste webhook alert',
        subtitle: 'Parse Sentry, Alertmanager, PagerDuty, OTLP, or simulate an alert',
        onRun: () => {
          onClose();
          onOpenReportAlert();
        },
      },
      {
        id: 'act-connect',
        group: 'Actions',
        title: 'Connect your Docker Compose stack',
        subtitle: 'Switch the entire Studio to run on your YAML, .env, and runbooks',
        onRun: () => {
          onClose();
          onOpenConnectStack();
        },
      },
      {
        id: 'act-checks',
        group: 'Actions',
        title: 'Go to Deploy Checks',
        subtitle: 'Test PRs for broken runbooks and blast radius inside a dry-run transaction',
        onRun: () => {
          onClose();
          onNavigateTab('checks');
        },
      },
      {
        id: 'act-runbooks',
        group: 'Actions',
        title: 'Go to Runbooks',
        subtitle: 'Review and auto-fix outdated Markdown runbooks',
        onRun: () => {
          onClose();
          onNavigateTab('runbooks');
        },
      },
      {
        id: 'act-services',
        group: 'Actions',
        title: 'Go to Service Map',
        subtitle: 'Browse dependency topology and runbook coverage across services',
        onRun: () => {
          onClose();
          onNavigateTab('services');
        },
      },
      {
        id: 'act-console',
        group: 'Actions',
        title: 'Open Graph Query Console',
        subtitle: 'Run read-only Cypher 25 queries and execution plan profiles',
        onRun: () => {
          onClose();
          onNavigateTab('console');
        },
      },
      {
        id: 'act-about',
        group: 'Actions',
        title: 'View Benchmarks & Product Architecture',
        subtitle: 'See the 120-incident accuracy benchmark and Relate 1.6 engine notes',
        onRun: () => {
          onClose();
          onOpenAbout();
        },
      },
      {
        id: 'act-reset',
        group: 'Actions',
        title: 'Reset demo workspace',
        subtitle: 'Restore Northstar Commerce seed incidents and checklists',
        onRun: () => {
          onClose();
          onResetDemo();
        },
      },
    ];

    const incEntries: PaletteEntry[] = incidents.map((inc) => ({
      id: `inc-${inc.ticketId}`,
      group: 'Incidents',
      title: `${inc.ticketId} · ${inc.title}`,
      subtitle: `Root cause: ${inc.triage.rootService} (${inc.triage.rootOwnerTeam} team) · ${inc.triage.totalAlerts} alerts`,
      badge: inc.status === 'open' ? inc.severity : 'Resolved',
      onRun: () => {
        onClose();
        onSelectIncident(inc.ticketId);
      },
    }));

    const svcEntries: PaletteEntry[] = services.map((svc) => ({
      id: `svc-${svc.name}`,
      group: 'Services',
      title: svc.name,
      subtitle: `${svc.owner} team · ${svc.tier} tier`,
      onRun: () => {
        onClose();
        onSelectService(svc.name);
      },
    }));

    const rbEntries: PaletteEntry[] = runbooks.map((rb) => ({
      id: `rb-${rb.runbook}`,
      group: 'Runbooks',
      title: rb.title,
      subtitle: `${rb.service} · ${rb.runbook}`,
      badge: rb.drift_status === 'DRIFTED' ? 'Outdated' : 'Verified',
      onRun: () => {
        onClose();
        onSelectRunbook(rb.runbook);
      },
    }));

    const all = [...actions, ...incEntries, ...rbEntries, ...svcEntries];
    const q = query.trim().toLowerCase();
    if (!q) {
      return [...actions.slice(0, 4), ...incEntries.slice(0, 4), ...rbEntries.slice(0, 4)];
    }
    return all
      .filter(
        (item) =>
          item.title.toLowerCase().includes(q) ||
          item.subtitle.toLowerCase().includes(q) ||
          (item.badge ?? '').toLowerCase().includes(q),
      )
      .slice(0, 14);
  }, [
    query,
    incidents,
    services,
    runbooks,
    onClose,
    onSelectIncident,
    onSelectService,
    onSelectRunbook,
    onNavigateTab,
    onOpenReportAlert,
    onOpenConnectStack,
    onOpenAbout,
    onResetDemo,
  ]);

  if (!open) return null;

  const renderGroupIcon = (group: PaletteEntry['group']) => {
    switch (group) {
      case 'Actions':
        return <IconPlus size={14} className="text-[#E59A59]" />;
      case 'Incidents':
        return <IconAlert size={14} className="text-[#F06E6E]" />;
      case 'Services':
        return <IconGraph size={14} className="text-[#3ECF8E]" />;
      case 'Runbooks':
        return <IconBook size={14} className="text-[#A1A1AA]" />;
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4 bg-[#0D0E12]/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl surface-window overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-white/[0.08] flex items-center gap-3 bg-[#15161B]">
          <IconSearch size={16} className="text-[#71717A] shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setCursor(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                onClose();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setCursor((c) => Math.min(entries.length - 1, c + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setCursor((c) => Math.max(0, c - 1));
              } else if (e.key === 'Enter' && entries[cursor]) {
                e.preventDefault();
                entries[cursor].onRun();
              }
            }}
            placeholder="Jump to incident, service, runbook, or action..."
            aria-label="Search commands, incidents, services, and runbooks"
            className="flex-1 bg-transparent text-[13.5px] text-[#F4F4F6] placeholder:text-[#71717A] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-white/[0.08] text-[#71717A] hover:text-[#F4F4F6]"
            aria-label="Close command palette"
          >
            <IconClose size={14} />
          </button>
        </div>

        <div className="max-h-[55vh] overflow-y-auto divide-y divide-white/[0.05] p-1.5">
          {entries.length === 0 ? (
            <div className="px-4 py-8 text-center text-[13px] text-[#71717A]">
              No matching incidents, services, or actions found for &ldquo;{query}&rdquo;.
            </div>
          ) : (
            entries.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onClick={item.onRun}
                onMouseEnter={() => setCursor(idx)}
                className={`w-full text-left px-3 py-2.5 rounded-lg flex items-center justify-between gap-3 transition-colors duration-100 ${
                  idx === cursor ? 'bg-[#262932]' : 'hover:bg-white/[0.04]'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="h-7 w-7 rounded-md bg-[#15161B] border border-white/[0.08] flex items-center justify-center shrink-0">
                    {item.id === 'act-connect' ? (
                      <IconLayers size={14} className="text-[#E59A59]" />
                    ) : item.id === 'act-checks' ? (
                      <IconRadar size={14} className="text-[#3ECF8E]" />
                    ) : item.id === 'act-console' ? (
                      <IconTerminal size={14} className="text-[#A1A1AA]" />
                    ) : item.id === 'act-reset' ? (
                      <IconRollback size={14} className="text-[#A1A1AA]" />
                    ) : (
                      renderGroupIcon(item.group)
                    )}
                  </span>
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-[#F4F4F6] truncate">{item.title}</div>
                    <div className="text-[11.5px] text-[#A1A1AA] truncate">{item.subtitle}</div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {item.badge && (
                    <span
                      className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${
                        item.badge === 'Outdated' || item.badge === 'SEV-1'
                          ? 'bg-[#F06E6E]/15 text-[#F06E6E]'
                          : item.badge === 'Resolved' || item.badge === 'Verified'
                            ? 'bg-[#3ECF8E]/12 text-[#3ECF8E]'
                            : 'bg-[#262932] text-[#A1A1AA]'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                  <span className="text-[11px] text-[#71717A]">{item.group}</span>
                </div>
              </button>
            ))
          )}
        </div>

        <div className="px-4 py-2 border-t border-white/[0.07] bg-[#15161B] flex items-center justify-between text-[11px] text-[#71717A]">
          <span>Use ↑↓ to move, Enter to open</span>
          <span className="font-mono">⌘K / Esc</span>
        </div>
      </div>
    </div>
  );
};
