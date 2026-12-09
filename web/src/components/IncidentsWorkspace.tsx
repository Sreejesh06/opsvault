import React, { useMemo, useState } from 'react';
import {
  IconAlert,
  IconArrowRight,
  IconBellOff,
  IconCheck,
  IconCommit,
  IconCopy,
  IconPlus,
  IconSearch,
} from './StudioIcons';
import { TopologyGraph } from './TopologyGraph';
import { OutageReplayBar } from './OutageReplayBar';
import { ServiceInspector } from './ServiceInspector';
import { parseRunbookSteps, type ServiceDetail } from '../lib/relateEngine';
import type { IncidentTicket, RunbookRow } from '../types/studio';

interface Props {
  incidents: IncidentTicket[];
  selectedTicketId: string;
  onSelectTicket: (ticketId: string) => void;
  services: Array<{ name: string; tier: string; owner: string }>;
  edges: Array<{ from: string; to: string }>;
  runbooks: RunbookRow[];
  selectedService: string | null;
  serviceDetail: ServiceDetail | null;
  onSelectService: (name: string | null) => void;
  onMuteNoise: (ticketId: string) => void;
  onToggleStep: (ticketId: string, stepId: string) => void;
  onToggleResolve: (ticketId: string) => void;
  onSimulateExtraAlert: (ticketId: string) => void;
  onOpenReportModal: () => void;
  onOpenRunbook: (runbookSlug: string) => void;
}

export const IncidentsWorkspace: React.FC<Props> = ({
  incidents,
  selectedTicketId,
  onSelectTicket,
  services,
  edges,
  runbooks,
  selectedService,
  serviceDetail,
  onSelectService,
  onMuteNoise,
  onToggleStep,
  onToggleResolve,
  onSimulateExtraAlert,
  onOpenReportModal,
  onOpenRunbook,
}) => {
  const [filterStatus, setFilterStatus] = useState<'open' | 'resolved' | 'all'>('open');
  const [search, setSearch] = useState('');
  const [activeWaveStep, setActiveWaveStep] = useState<number | null>(null);
  const [showCypher, setShowCypher] = useState(false);
  const [copiedStepId, setCopiedStepId] = useState<string | null>(null);

  const openCount = incidents.filter((i) => i.status === 'open').length;
  const resolvedCount = incidents.filter((i) => i.status === 'resolved').length;

  const filteredIncidents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return incidents.filter((inc) => {
      if (filterStatus !== 'all' && inc.status !== filterStatus) return false;
      if (!q) return true;
      return (
        inc.ticketId.toLowerCase().includes(q) ||
        inc.title.toLowerCase().includes(q) ||
        inc.triage.rootService.toLowerCase().includes(q) ||
        inc.triage.rootOwnerTeam.toLowerCase().includes(q)
      );
    });
  }, [incidents, filterStatus, search]);

  const activeIncident =
    incidents.find((i) => i.ticketId === selectedTicketId) ??
    filteredIncidents[0] ??
    incidents[0] ??
    null;

  const activeRunbookRow = useMemo(() => {
    if (!activeIncident?.triage.recommendedRunbook) return null;
    const slug = activeIncident.triage.recommendedRunbook.runbook;
    return runbooks.find((r) => r.runbook === slug) ?? null;
  }, [activeIncident, runbooks]);

  const playbookSteps = useMemo(() => {
    if (!activeRunbookRow) return [];
    return parseRunbookSteps(activeRunbookRow.body);
  }, [activeRunbookRow]);

  const activeWaveServices = useMemo(() => {
    if (!activeIncident || activeWaveStep === null) return undefined;
    return activeIncident.triage.orderedCascadeWave
      .slice(0, activeWaveStep + 1)
      .flatMap((w) => w.services);
  }, [activeIncident, activeWaveStep]);

  const nextOpenIncident = useMemo(() => {
    if (!activeIncident) return null;
    return incidents.find((i) => i.status === 'open' && i.ticketId !== activeIncident.ticketId) ?? null;
  }, [incidents, activeIncident]);

  function handleCopyCommand(stepId: string, command: string) {
    navigator.clipboard?.writeText(command);
    setCopiedStepId(stepId);
    window.setTimeout(() => setCopiedStepId(null), 1500);
  }

  return (
    <div className="panel-fade flex-1 flex flex-col lg:grid lg:grid-cols-[296px_1fr] min-h-0">
      {/* Column 1: Prioritized Incident Inbox */}
      <aside className="bg-[#15161B] border-b lg:border-b-0 lg:border-r border-white/[0.075] flex flex-col min-h-0">
        <div className="p-3 border-b border-white/[0.075] space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[13.5px] font-semibold text-[#F4F4F6]">Incident queue</h2>
            <button
              type="button"
              onClick={onOpenReportModal}
              className="btn-press inline-flex items-center gap-1 rounded-md bg-[#E59A59]/15 hover:bg-[#E59A59]/25 border border-[#E59A59]/35 px-2.5 py-1 text-[11.5px] font-medium text-[#E59A59]"
            >
              <IconPlus size={12} /> Report alert
            </button>
          </div>

          <div className="relative">
            <IconSearch size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#71717A]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter incidents or services..."
              aria-label="Filter incidents"
              className="w-full rounded-md border border-white/[0.08] bg-[#18191E] pl-8 pr-2.5 py-1.5 text-[12px] text-[#F4F4F6] placeholder:text-[#71717A] focus:outline-none focus:border-[#E59A59]"
            />
          </div>

          <div className="grid grid-cols-3 rounded-lg border border-white/[0.08] bg-[#18191E] p-0.5 text-[11.5px] font-medium">
            <button
              type="button"
              onClick={() => setFilterStatus('open')}
              className={`btn-press py-1 rounded-[6px] tabular-nums ${
                filterStatus === 'open' ? 'bg-[#262932] text-[#F4F4F6]' : 'text-[#A1A1AA] hover:text-[#F4F4F6]'
              }`}
            >
              Open ({openCount})
            </button>
            <button
              type="button"
              onClick={() => setFilterStatus('resolved')}
              className={`btn-press py-1 rounded-[6px] tabular-nums ${
                filterStatus === 'resolved' ? 'bg-[#262932] text-[#F4F4F6]' : 'text-[#A1A1AA] hover:text-[#F4F4F6]'
              }`}
            >
              Resolved ({resolvedCount})
            </button>
            <button
              type="button"
              onClick={() => setFilterStatus('all')}
              className={`btn-press py-1 rounded-[6px] tabular-nums ${
                filterStatus === 'all' ? 'bg-[#262932] text-[#F4F4F6]' : 'text-[#A1A1AA] hover:text-[#F4F4F6]'
              }`}
            >
              All ({incidents.length})
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-white/[0.06] max-h-[300px] lg:max-h-none">
          {filteredIncidents.length === 0 ? (
            <div className="p-5 text-center space-y-2">
              <div className="text-[13px] font-medium text-[#F4F4F6]">
                {filterStatus === 'open' ? 'All active incidents resolved' : 'No matching incidents'}
              </div>
              <p className="text-[12px] text-[#71717A]">
                {filterStatus === 'open'
                  ? 'Zero open alert storms in queue. Paste a live webhook or inspect resolved postmortems.'
                  : 'Try clearing the filter or reporting a simulated alert.'}
              </p>
              {filterStatus === 'open' && (
                <button
                  type="button"
                  onClick={() => setFilterStatus('all')}
                  className="btn-press inline-flex items-center gap-1 text-[12px] font-medium text-[#E59A59]"
                >
                  View resolved incidents →
                </button>
              )}
            </div>
          ) : (
            filteredIncidents.map((inc) => {
              const isSelected = activeIncident?.ticketId === inc.ticketId;
              const isOpen = inc.status === 'open';
              return (
                <button
                  key={inc.ticketId}
                  type="button"
                  onClick={() => {
                    onSelectTicket(inc.ticketId);
                    onSelectService(null);
                  }}
                  className={`btn-press w-full text-left px-3.5 py-3 space-y-1.5 transition-colors ${
                    isSelected ? 'bg-[#262932]' : 'hover:bg-white/[0.03]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[11px] font-medium text-[#A1A1AA]">{inc.ticketId}</span>
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                          isOpen
                            ? inc.severity === 'SEV-1'
                              ? 'bg-[#F06E6E]/15 text-[#F06E6E]'
                              : 'bg-[#E59A59]/15 text-[#E59A59]'
                            : 'bg-[#3ECF8E]/12 text-[#3ECF8E]'
                        }`}
                      >
                        {isOpen ? inc.severity : 'Resolved'}
                      </span>
                      {inc.noiseMuted && isOpen && (
                        <span className="rounded-full bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-[#A1A1AA]">
                          Muted
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] text-[#71717A] tabular-nums">{inc.openedAgo}</span>
                  </div>

                  <div className="text-[13px] font-medium text-[#F4F4F6] leading-snug line-clamp-2">
                    {inc.title}
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[11.5px] text-[#A1A1AA] tabular-nums">
                    <span className="truncate font-mono text-[11px] text-[#3ECF8E]">
                      {inc.triage.rootService}
                    </span>
                    <span className="shrink-0 text-[#71717A]">
                      {inc.triage.totalAlerts} alerts → 1
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* Column 2 & 3: Active Incident Decision Spine */}
      {activeIncident && (
        <div className="flex-1 flex flex-col min-w-0 bg-[#18191E]">
          {/* Active Incident Top Action Header */}
          <div className="px-4 py-3 border-b border-white/[0.075] bg-[#18191E] flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[12px] text-[#A1A1AA]">{activeIncident.ticketId}</span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                    activeIncident.status === 'resolved'
                      ? 'bg-[#3ECF8E]/12 text-[#3ECF8E]'
                      : activeIncident.noiseMuted
                        ? 'bg-[#E59A59]/15 text-[#E59A59]'
                        : 'bg-[#F06E6E]/15 text-[#F06E6E]'
                  }`}
                >
                  {activeIncident.status === 'resolved'
                    ? activeIncident.mttrLabel ?? 'Resolved'
                    : activeIncident.noiseMuted
                      ? 'Downstream alerts muted'
                      : `${activeIncident.severity} · Needs triage`}
                </span>
                <span className="text-[11.5px] text-[#71717A] tabular-nums">
                  {activeIncident.openedAgo}
                </span>
              </div>
              <h1 className="studio-view-title truncate">{activeIncident.title}</h1>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {activeIncident.status === 'open' && (
                <button
                  type="button"
                  onClick={() => onSimulateExtraAlert(activeIncident.ticketId)}
                  className="btn-press px-2.5 py-1.5 rounded-md border border-white/[0.1] bg-[#15161B] hover:border-white/25 text-[12px] font-medium text-[#D4D4D8]"
                >
                  + Add edge alert
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowCypher((v) => !v)}
                className="btn-press px-2.5 py-1.5 rounded-md border border-white/[0.1] bg-[#15161B] hover:border-white/25 text-[12px] font-medium text-[#A1A1AA] hover:text-[#F4F4F6]"
              >
                {showCypher ? 'Hide query' : 'Inspect Cypher'}
              </button>
              <button
                type="button"
                onClick={() => onToggleResolve(activeIncident.ticketId)}
                className={`btn-press inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-[12.5px] font-medium ${
                  activeIncident.status === 'resolved'
                    ? 'border border-white/[0.12] bg-[#15161B] text-[#F4F4F6] hover:border-white/25'
                    : 'bg-[#3ECF8E] hover:bg-[#4ad89a] text-[#131417]'
                }`}
              >
                <IconCheck size={13} />
                {activeIncident.status === 'resolved' ? 'Reopen incident' : 'Mark resolved'}
              </button>
            </div>
          </div>

          {/* 3-Column Scannable KPI Strip */}
          <div className="border-b border-white/[0.075] bg-[#16171C] grid sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.075]">
            <div className="px-4 py-2.5">
              <div className="text-[11px] font-medium text-[#71717A]">Root cause deploy</div>
              <div className="text-[16px] font-semibold text-[#3ECF8E] mt-0.5 truncate">
                {activeIncident.triage.rootService}
              </div>
              <div className="text-[11.5px] text-[#A1A1AA] truncate">
                Deploy <span className="font-mono text-[#D4D4D8]">{activeIncident.triage.commitSha}</span> by{' '}
                {activeIncident.triage.commitAuthor}
              </div>
            </div>

            <div className="px-4 py-2.5">
              <div className="text-[11px] font-medium text-[#71717A]">Alert storm collapsed</div>
              <div className="text-[16px] font-semibold text-[#F4F4F6] mt-0.5 tabular-nums">
                {activeIncident.triage.totalAlerts} → 1
              </div>
              <div className="text-[11.5px] text-[#A1A1AA] tabular-nums">
                {activeIncident.triage.explainedServices.length} firing services traced in{' '}
                {activeIncident.triage.elapsedMs} ms
              </div>
            </div>

            <div className="px-4 py-2.5">
              <div className="text-[11px] font-medium text-[#71717A]">Teams protected</div>
              <div className="text-[16px] font-semibold text-[#E59A59] mt-0.5 tabular-nums">
                {activeIncident.triage.teamsSparedWakeup} team(s) spared
              </div>
              <div className="text-[11.5px] text-[#A1A1AA]">
                Only <span className="text-[#F4F4F6] font-medium">{activeIncident.triage.rootOwnerTeam}</span> on call
              </div>
            </div>
          </div>

          {showCypher && (
            <div className="grid md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-white/[0.075] border-b border-white/[0.075] bg-[#15161B]">
              <div className="p-3.5">
                <div className="text-[11.5px] font-medium text-[#3ECF8E] mb-1">1. Dependency collapse query</div>
                <pre className="text-[11px] font-mono text-[#A1A1AA] overflow-x-auto whitespace-pre-wrap">
                  {activeIncident.triage.causalCypher}
                </pre>
              </div>
              <div className="p-3.5">
                <div className="text-[11.5px] font-medium text-[#3ECF8E] mb-1">2. Filtered runbook search</div>
                <pre className="text-[11px] font-mono text-[#A1A1AA] overflow-x-auto whitespace-pre-wrap">
                  {activeIncident.triage.searchCypher}
                </pre>
              </div>
            </div>
          )}

          {/* Split Body: Causal Graph + Interactive Resolution Playbook */}
          <div className="grid xl:grid-cols-[1fr_360px] flex-1 min-h-0">
            <div className="min-w-0 flex flex-col">
              <TopologyGraph
                services={services}
                edges={edges}
                alertedServices={activeIncident.triage.alertedServices}
                rootService={activeIncident.triage.rootService}
                rootOwnerTeam={activeIncident.triage.rootOwnerTeam}
                selectedService={selectedService}
                onSelectService={(svc) => onSelectService(svc)}
                waveServices={activeWaveServices}
                replayPhase={activeWaveStep}
                cascadeWave={activeIncident.triage.orderedCascadeWave}
              />
              <OutageReplayBar
                triage={activeIncident.triage}
                activeWaveStep={activeWaveStep}
                onChangeWaveStep={setActiveWaveStep}
              />
            </div>

            {/* Right Rail: Interactive Guided Resolution Playbook or Node Inspector */}
            <aside className="border-t xl:border-t-0 xl:border-l border-white/[0.075] bg-[#1B1D23] p-4 overflow-y-auto space-y-3.5">
              {serviceDetail ? (
                <ServiceInspector
                  detail={serviceDetail}
                  backLabel="Back to playbook"
                  onClose={() => onSelectService(null)}
                  onSelectService={(svc) => onSelectService(svc)}
                />
              ) : (
                <>
                  {/* Step 1: Notify Root Team & Mute Noise */}
                  <div className="surface-card p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11.5px] font-semibold text-[#E59A59]">
                        1. Route page &amp; mute symptom noise
                      </span>
                      {activeIncident.noiseMuted && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#3ECF8E]/12 px-2 py-0.5 text-[10.5px] font-medium text-[#3ECF8E]">
                          <IconCheck size={10} /> Noise muted
                        </span>
                      )}
                    </div>

                    <div className="text-[12.5px] text-[#D4D4D8] leading-snug">
                      Deploy <span className="font-mono text-[#E59A59]">{activeIncident.triage.commitSha}</span> on{' '}
                      <strong className="text-[#F4F4F6]">{activeIncident.triage.rootService}</strong> matches{' '}
                      {activeIncident.triage.explainedServices.length} downstream alerts.
                    </div>
                    <div className="surface-inset px-2.5 py-2 text-[11.5px] font-mono text-[#A1A1AA] leading-snug flex items-start gap-1.5">
                      <IconCommit size={12} className="text-[#E59A59] shrink-0 mt-0.5" />
                      <span>{activeIncident.triage.commitMessage}</span>
                    </div>

                    <button
                      type="button"
                      onClick={() => onMuteNoise(activeIncident.ticketId)}
                      disabled={activeIncident.noiseMuted}
                      className={`btn-press w-full inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-[12px] font-medium ${
                        activeIncident.noiseMuted
                          ? 'bg-[#3ECF8E]/12 text-[#3ECF8E] border border-[#3ECF8E]/25'
                          : 'bg-[#262932] hover:bg-[#2F333E] text-[#F4F4F6] border border-white/[0.12]'
                      }`}
                    >
                      {activeIncident.noiseMuted ? (
                        <>
                          <IconCheck size={12} /> Paged {activeIncident.triage.rootOwnerTeam} · Muted{' '}
                          {activeIncident.triage.teamsSparedWakeup} teams
                        </>
                      ) : (
                        <>
                          <IconBellOff size={12} /> Page {activeIncident.triage.rootOwnerTeam} &amp; mute{' '}
                          {activeIncident.triage.teamsSparedWakeup} teams
                        </>
                      )}
                    </button>
                  </div>

                  {/* Step 2: Execute Verified Runbook Commands */}
                  <div className="surface-card p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11.5px] font-semibold text-[#3ECF8E]">
                        2. Execute verified runbook
                      </span>
                      {activeIncident.triage.recommendedRunbook && (
                        <button
                          type="button"
                          onClick={() => onOpenRunbook(activeIncident.triage.recommendedRunbook!.runbook)}
                          className="btn-press inline-flex items-center gap-1 text-[11.5px] font-medium text-[#E59A59] hover:text-[#F4F4F6]"
                        >
                          Full doc <IconArrowRight size={11} />
                        </button>
                      )}
                    </div>

                    {activeIncident.triage.recommendedRunbook ? (
                      <>
                        <div className="text-[13px] font-semibold text-[#F4F4F6] leading-snug">
                          {activeIncident.triage.recommendedRunbook.title}
                        </div>

                        <div className="space-y-2">
                          {playbookSteps.map((step) => {
                            const checked = activeIncident.checkedStepIds.includes(step.id);
                            return (
                              <div
                                key={step.id}
                                className={`rounded-lg border p-2.5 space-y-1.5 transition-colors ${
                                  checked
                                    ? 'bg-[#3ECF8E]/[0.06] border-[#3ECF8E]/25'
                                    : 'bg-[#15161B] border-white/[0.07]'
                                }`}
                              >
                                <label className="flex items-start gap-2 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => onToggleStep(activeIncident.ticketId, step.id)}
                                    className="mt-0.5 accent-[#3ECF8E] shrink-0"
                                  />
                                  <span
                                    className={`text-[12px] leading-snug ${
                                      checked ? 'line-through text-[#71717A]' : 'text-[#D4D4D8]'
                                    }`}
                                  >
                                    {step.label}
                                  </span>
                                </label>
                                {step.command && (
                                  <div className="flex items-start justify-between gap-2 rounded bg-[#18191E] border border-white/[0.06] px-2 py-1.5">
                                    <code className="text-[11px] font-mono text-[#3ECF8E] break-all">
                                      {step.command}
                                    </code>
                                    <button
                                      type="button"
                                      onClick={() => handleCopyCommand(step.id, step.command!)}
                                      aria-label={`Copy command for ${step.id}`}
                                      className="btn-press shrink-0 p-1 rounded hover:bg-white/[0.08] text-[#71717A] hover:text-[#F4F4F6]"
                                    >
                                      {copiedStepId === step.id ? (
                                        <IconCheck size={12} className="text-[#3ECF8E]" />
                                      ) : (
                                        <IconCopy size={12} />
                                      )}
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>

                        {activeIncident.triage.naiveRagTrap && (
                          <div className="rounded-md bg-[#F06E6E]/[0.07] border border-[#F06E6E]/20 px-2.5 py-2 flex items-start gap-2">
                            <IconAlert size={13} className="text-[#F06E6E] shrink-0 mt-0.5" />
                            <div className="text-[11px] text-[#A1A1AA] leading-snug">
                              Blocked stale runbook{' '}
                              <span className="font-mono text-[#F4F4F6]">
                                {activeIncident.triage.naiveRagTrap.runbook}
                              </span>{' '}
                              (outdated config refs).
                            </div>
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="text-[12px] text-[#71717A]">
                        No verified runbook matches this service yet. Write one in Runbooks.
                      </div>
                    )}
                  </div>

                  {/* Step 3: Verify & Close Incident */}
                  <div className="surface-card p-3.5 space-y-2.5">
                    <div className="text-[11.5px] font-semibold text-[#F4F4F6]">
                      3. Confirm recovery &amp; resolve
                    </div>
                    {activeIncident.status === 'open' ? (
                      <button
                        type="button"
                        onClick={() => onToggleResolve(activeIncident.ticketId)}
                        className="btn-press w-full inline-flex items-center justify-center gap-1.5 rounded-md bg-[#F4F4F6] hover:bg-white px-3 py-2 text-[12.5px] font-medium text-[#131417]"
                      >
                        <IconCheck size={13} /> Mark incident resolved
                      </button>
                    ) : (
                      <div className="space-y-2">
                        <div className="text-[12px] text-[#3ECF8E]">
                          Incident resolved cleanly and logged to timeline.
                        </div>
                        {nextOpenIncident && (
                          <button
                            type="button"
                            onClick={() => {
                              onSelectTicket(nextOpenIncident.ticketId);
                              onSelectService(null);
                            }}
                            className="btn-press w-full inline-flex items-center justify-center gap-1.5 rounded-md border border-white/[0.12] bg-[#15161B] hover:border-white/25 px-3 py-1.5 text-[12px] font-medium text-[#F4F4F6]"
                          >
                            Next open incident ({nextOpenIncident.ticketId}) <IconArrowRight size={12} />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </>
              )}
            </aside>
          </div>
        </div>
      )}
    </div>
  );
};
