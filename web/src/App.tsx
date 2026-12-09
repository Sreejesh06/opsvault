import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  IconAlert,
  IconBook,
  IconCheck,
  IconChevronDown,
  IconClose,
  IconGitHub,
  IconGraph,
  IconLayers,
  IconMenu,
  IconPlay,
  IconPlus,
  IconRadar,
  IconRollback,
  IconSearch,
  IconTerminal,
  OpsVaultWordmark,
} from './components/StudioIcons';
import {
  BrowserOpsVault,
  type QueryResponse,
  type SeedBundle,
  type ServiceDetail,
  type StormTriageResult,
} from './lib/relateEngine';
import { AtmosphericBackdrop } from './components/AtmosphericBackdrop';
import { MascotCompanion } from './components/MascotCompanion';
import { IncidentsWorkspace } from './components/IncidentsWorkspace';
import { PreflightSimulatorView } from './components/PreflightSimulatorView';
import { RunbooksWorkspace } from './components/RunbooksWorkspace';
import { ServiceMapWorkspace } from './components/ServiceMapWorkspace';
import { PlanTreeView } from './components/PlanTreeView';
import { CommandPaletteModal } from './components/CommandPaletteModal';
import { ReportAlertModal } from './components/ReportAlertModal';
import { ConnectStackModal } from './components/ConnectStackModal';
import { AboutOverviewModal } from './components/AboutOverviewModal';
import { LandingPageView } from './components/LandingPageView';
import type {
  IncidentTicket,
  PersistedStudioPrefs,
  QuickStartTaskId,
  RunbookRow,
  WorkspaceKind,
  WorkspaceTab,
} from './types/studio';

const PREFS_STORAGE_KEY = 'opsvault_studio_prefs_v1';

const DEFAULT_PREFS: PersistedStudioPrefs = {
  onboardingDismissed: false,
  welcomeDismissed: false,
  completedTasks: [],
  resolvedSeedIds: [],
  mutedSeedIds: [],
};

function loadPrefs(): PersistedStudioPrefs {
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<PersistedStudioPrefs>;
    return {
      onboardingDismissed: Boolean(parsed.onboardingDismissed),
      welcomeDismissed: Boolean(parsed.welcomeDismissed),
      completedTasks: Array.isArray(parsed.completedTasks) ? parsed.completedTasks : [],
      resolvedSeedIds: Array.isArray(parsed.resolvedSeedIds) ? parsed.resolvedSeedIds : [],
      mutedSeedIds: Array.isArray(parsed.mutedSeedIds) ? parsed.mutedSeedIds : [],
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

const PRESET_QUERIES: Array<{ label: string; cypher: string }> = [
  {
    label: 'Storm-01 root cause',
    cypher: `MATCH (a:Alert {window_id: 'storm-01'})-[:FIRED_ON]->(sym:Service)
MATCH (c:Commit)-[:DEPLOYED_TO]->(root:Service)
WHERE EXISTS { MATCH (sym)-[:DEPENDS_ON]->*(root) }
  AND c.epoch >= 1796736000 AND c.epoch <= 1796741000
RETURN root.name AS root_service, c.sha AS commit, count(DISTINCT sym) AS alerted_services
ORDER BY alerted_services DESC LIMIT 5`,
  },
  {
    label: 'Query execution plan',
    cypher: `PROFILE MATCH (r:Runbook)
SEARCH r IN (FULLTEXT INDEX runbook_fts FOR 'pg_stat_activity' LIMIT 5)
SCORE AS score
RETURN r.name AS runbook, r.drift_status AS status, round(score, 4) AS fts_score`,
  },
  {
    label: 'Broken runbooks',
    cypher: `MATCH (r:Runbook {drift_status: 'DRIFTED'})-[:GUARDS]->(s:Service)
MATCH (r)-[:REFERENCES_VAR]->(v:ConfigVar)<-[:CHANGED_VAR]-(c:Commit)
RETURN r.name AS runbook, s.name AS service, v.name AS broken_var, v.replaced_by AS use_instead, c.sha AS commit
ORDER BY runbook`,
  },
  {
    label: 'Node inventory',
    cypher: `MATCH (n) RETURN labels(n)[0] AS label, count(*) AS cnt ORDER BY cnt DESC`,
  },
  {
    label: 'Test write-block guard',
    cypher: `MATCH (n:Runbook) DETACH DELETE n`,
  },
];

const DEMO_AGES = ['4m ago', '19m ago', '41m ago', '3h ago', '6h ago', '1d ago', '2d ago', '3d ago', '4d ago', '5d ago'];
const DEMO_MTTRS = ['', '', '', 'Resolved in 14m', 'Resolved in 22m', 'Resolved in 11m', 'Resolved in 18m', 'Resolved in 27m', 'Resolved in 16m', 'Resolved in 19m'];

function buildInitialIncidents(
  instance: BrowserOpsVault,
  kind: WorkspaceKind,
  prefs: PersistedStudioPrefs,
): IncidentTicket[] {
  return instance.seed.storms.map((storm, idx) => {
    const ticketId = `INC-${101 + idx}`;
    const triage = instance.triageStorm(storm.window_id);
    const defaultOpen = kind === 'custom' ? idx === 0 : idx < 3;
    const isResolvedInPrefs = kind === 'demo' && prefs.resolvedSeedIds.includes(ticketId);
    const status: 'open' | 'resolved' = defaultOpen && !isResolvedInPrefs ? 'open' : 'resolved';
    const noiseMuted =
      status === 'resolved' || (kind === 'demo' && prefs.mutedSeedIds.includes(ticketId));

    return {
      ticketId,
      windowId: storm.window_id,
      title: storm.title,
      severity: idx < 2 ? 'SEV-1' : idx < 6 ? 'SEV-2' : 'SEV-3',
      status,
      openedAgo: DEMO_AGES[idx] ?? 'Just now',
      mttrLabel: status === 'resolved' ? DEMO_MTTRS[idx] || 'Resolved just now' : undefined,
      noiseMuted,
      checkedStepIds: [],
      triage,
    };
  });
}

export function App() {
  const [vault, setVault] = useState<BrowserOpsVault | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [fullScreenStudio, setFullScreenStudio] = useState(false);

  const [workspaceKind, setWorkspaceKind] = useState<WorkspaceKind>('demo');
  const [workspaceName, setWorkspaceName] = useState('Northstar Commerce');
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);

  const [tab, setTab] = useState<WorkspaceTab>('incidents');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [prefs, setPrefs] = useState<PersistedStudioPrefs>(() => loadPrefs());

  const [incidents, setIncidents] = useState<IncidentTicket[]>([]);
  const [selectedTicketId, setSelectedTicketId] = useState<string>('INC-101');
  const [selectedService, setSelectedService] = useState<string | null>(null);
  const [serviceDetail, setServiceDetail] = useState<ServiceDetail | null>(null);

  const [runbookTick, setRunbookTick] = useState(0);
  const [selectedRunbookSlug, setSelectedRunbookSlug] = useState<string | null>(null);
  const [defaultCreateService, setDefaultCreateService] = useState<string | null>(null);

  const [cypherInput, setCypherInput] = useState(PRESET_QUERIES[0].cypher);
  const [readOnlyGate, setReadOnlyGate] = useState(true);
  const [consoleResult, setConsoleResult] = useState<QueryResponse | null>(null);

  const [cmdOpen, setCmdOpen] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [connectModalOpen, setConnectModalOpen] = useState(false);
  const [aboutModalOpen, setAboutModalOpen] = useState(false);

  const customSeedRef = useRef<{ name: string; seed: SeedBundle } | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // ignore storage quota restrictions
    }
  }, [prefs]);

  const markTaskDone = useCallback((taskId: QuickStartTaskId) => {
    setPrefs((prev) =>
      prev.completedTasks.includes(taskId)
        ? prev
        : { ...prev, completedTasks: [...prev.completedTasks, taskId] },
    );
  }, []);

  const hydrateFromVault = useCallback(
    (
      nextVault: BrowserOpsVault,
      kind: WorkspaceKind,
      name: string,
      activePrefs: PersistedStudioPrefs,
    ) => {
      const prevVault = vault;
      setVault(nextVault);
      setWorkspaceKind(kind);
      setWorkspaceName(name);
      const list = buildInitialIncidents(nextVault, kind, activePrefs);
      setIncidents(list);
      setSelectedTicketId(list[0]?.ticketId ?? 'INC-101');
      setSelectedService(null);
      setServiceDetail(null);
      setSelectedRunbookSlug(null);
      setDefaultCreateService(null);
      setRunbookTick((t) => t + 1);
      setConsoleResult(
        nextVault.runQuery('MATCH (n) RETURN labels(n)[0] AS label, count(*) AS cnt ORDER BY cnt DESC', undefined, true),
      );
      if (prevVault && prevVault !== nextVault) {
        window.setTimeout(() => {
          try {
            prevVault.db.free();
          } catch {
            // ignore already-freed handle
          }
        }, 120);
      }
    },
    [vault],
  );

  useEffect(() => {
    BrowserOpsVault.create()
      .then((instance) => {
        setVault(instance);
        const initialPrefs = loadPrefs();
        const list = buildInitialIncidents(instance, 'demo', initialPrefs);
        setIncidents(list);
        setSelectedTicketId(list[0]?.ticketId ?? 'INC-101');
        setConsoleResult(instance.runQuery(PRESET_QUERIES[0].cypher, undefined, true));
      })
      .catch((err) => setBootError(String(err)));
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!vault || !selectedService) {
      setServiceDetail(null);
      return;
    }
    try {
      setServiceDetail(vault.inspectService(selectedService));
    } catch {
      setServiceDetail(null);
    }
  }, [vault, selectedService, runbookTick]);

  const serviceNodes = useMemo(() => {
    if (!vault) return [];
    return (vault.seed.nodes.Service ?? []).map((s) => ({
      name: String(s.name),
      tier: String(s.tier),
      owner: String(s.owner),
    }));
  }, [vault]);

  const serviceEdges = useMemo(() => {
    if (!vault) return [];
    return vault.seed.edges
      .filter((e) => e.rel_type === 'DEPENDS_ON')
      .map((e) => ({ from: e.from_name, to: e.to_name }));
  }, [vault]);

  const runbooks = useMemo<RunbookRow[]>(() => {
    if (!vault) return [];
    const res = vault.runQuery(
      `MATCH (r:Runbook)-[:GUARDS]->(s:Service)
       OPTIONAL MATCH (r)-[:REFERENCES_VAR]->(v:ConfigVar) WHERE v.active_at_head = false
       OPTIONAL MATCH (c:Commit)-[:CHANGED_VAR]->(v)
       OPTIONAL MATCH (r)-[:REFERENCES_PATH]->(p:CodePath) WHERE p.exists_at_head = false
       OPTIONAL MATCH (cp_c:Commit)-[:TOUCHED_PATH]->(p)
       RETURN r.name AS runbook, r.title AS title, s.name AS service,
              r.drift_status AS drift_status, r.body AS body,
              coalesce(v.name, p.path, '') AS broken_symbol,
              coalesce(v.replaced_by, p.replaced_by, '') AS replacement,
              coalesce(c.sha, cp_c.sha, 'HEAD') AS commit_sha
       ORDER BY r.drift_status ASC, r.name ASC`,
    );
    const bySlug = new Map<string, RunbookRow>();
    for (const r of res.rows) {
      const slug = String(r.runbook);
      if (bySlug.has(slug)) continue;
      bySlug.set(slug, {
        runbook: slug,
        title: String(r.title),
        service: String(r.service),
        drift_status: String(r.drift_status),
        body: String(r.body),
        broken_symbol: String(r.broken_symbol),
        replacement: String(r.replacement),
        commit_sha: String(r.commit_sha),
      });
    }
    return Array.from(bySlug.values());
  }, [vault, runbookTick]);

  const openIncidentsCount = incidents.filter((i) => i.status === 'open').length;
  const staleRunbooksCount = runbooks.filter((r) => r.drift_status === 'DRIFTED').length;

  const activeIncident =
    incidents.find((i) => i.ticketId === selectedTicketId) ?? incidents[0] ?? null;

  function handleMuteNoise(ticketId: string) {
    setIncidents((prev) =>
      prev.map((inc) => (inc.ticketId === ticketId ? { ...inc, noiseMuted: true } : inc)),
    );
    if (workspaceKind === 'demo') {
      setPrefs((prev) => ({
        ...prev,
        mutedSeedIds: prev.mutedSeedIds.includes(ticketId)
          ? prev.mutedSeedIds
          : [...prev.mutedSeedIds, ticketId],
      }));
    }
  }

  function handleToggleStep(ticketId: string, stepId: string) {
    setIncidents((prev) =>
      prev.map((inc) => {
        if (inc.ticketId !== ticketId) return inc;
        const exists = inc.checkedStepIds.includes(stepId);
        return {
          ...inc,
          checkedStepIds: exists
            ? inc.checkedStepIds.filter((s) => s !== stepId)
            : [...inc.checkedStepIds, stepId],
        };
      }),
    );
  }

  function handleToggleResolve(ticketId: string) {
    setIncidents((prev) =>
      prev.map((inc) => {
        if (inc.ticketId !== ticketId) return inc;
        const nextStatus = inc.status === 'open' ? 'resolved' : 'open';
        return {
          ...inc,
          status: nextStatus,
          noiseMuted: nextStatus === 'resolved' ? true : inc.noiseMuted,
          mttrLabel: nextStatus === 'resolved' ? 'Resolved just now' : undefined,
        };
      }),
    );
    const target = incidents.find((i) => i.ticketId === ticketId);
    if (target?.status === 'open') {
      markTaskDone('resolve_incident');
      if (workspaceKind === 'demo') {
        setPrefs((prev) => ({
          ...prev,
          resolvedSeedIds: prev.resolvedSeedIds.includes(ticketId)
            ? prev.resolvedSeedIds
            : [...prev.resolvedSeedIds, ticketId],
        }));
      }
    } else if (workspaceKind === 'demo') {
      setPrefs((prev) => ({
        ...prev,
        resolvedSeedIds: prev.resolvedSeedIds.filter((id) => id !== ticketId),
      }));
    }
  }

  function handleSimulateExtraAlert(ticketId: string) {
    if (!vault) return;
    const target = incidents.find((i) => i.ticketId === ticketId);
    if (!target) return;
    const leafSvc = serviceNodes[serviceNodes.length - 1]?.name ?? target.triage.rootService;
    vault.injectAlert(target.windowId, leafSvc, 'Synthetic downstream 504 surge');
    const updatedTriage = vault.triageStorm(target.windowId);
    setIncidents((prev) =>
      prev.map((inc) => (inc.ticketId === ticketId ? { ...inc, triage: updatedTriage } : inc)),
    );
  }

  function handleIncidentCreated(created: {
    windowId: string;
    title: string;
    format: string;
    scrubbedRedactions: number;
    triage: StormTriageResult;
  }) {
    const nextNum = 101 + incidents.length;
    const ticketId = `INC-${nextNum}`;
    const newTicket: IncidentTicket = {
      ticketId,
      windowId: created.windowId,
      title: created.title,
      severity: 'SEV-1',
      status: 'open',
      openedAgo: 'Just now',
      noiseMuted: false,
      checkedStepIds: [],
      triage: created.triage,
    };
    setIncidents((prev) => [newTicket, ...prev]);
    setSelectedTicketId(ticketId);
    setSelectedService(null);
    setTab('incidents');
    markTaskDone('report_alert');
  }

  function handleConnectCustomWorkspace(name: string, seed: SeedBundle) {
    const nextVault = BrowserOpsVault.fromCustomSeed(seed);
    customSeedRef.current = { name, seed };
    setWorkspaceMenuOpen(false);
    markTaskDone('connect_stack');
    hydrateFromVault(nextVault, 'custom', name, prefs);
    setTab('incidents');
  }

  async function handleSwitchToDemo() {
    setWorkspaceMenuOpen(false);
    const freshVault = await BrowserOpsVault.create();
    hydrateFromVault(freshVault, 'demo', 'Northstar Commerce', prefs);
  }

  async function handleResetDemo() {
    setWorkspaceMenuOpen(false);
    setPrefs(DEFAULT_PREFS);
    const freshVault = await BrowserOpsVault.create();
    hydrateFromVault(freshVault, 'demo', 'Northstar Commerce', DEFAULT_PREFS);
    setTab('incidents');
  }

  function openRunbook(slug: string) {
    setDefaultCreateService(null);
    setSelectedRunbookSlug(slug);
    setTab('runbooks');
  }

  function openWriteRunbookForService(svcName: string) {
    setSelectedRunbookSlug(null);
    setDefaultCreateService(svcName);
    setTab('runbooks');
  }

  function enterFullStudio(targetTab?: WorkspaceTab) {
    if (targetTab) setTab(targetTab);
    setFullScreenStudio(true);
    setMobileNavOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  const navItems: Array<{
    id: WorkspaceTab;
    label: string;
    badge?: string;
    badgeTone?: 'amber' | 'neutral';
    icon: React.ReactNode;
  }> = [
    {
      id: 'incidents',
      label: 'Incidents',
      badge: openIncidentsCount > 0 ? String(openIncidentsCount) : undefined,
      badgeTone: openIncidentsCount > 0 ? 'amber' : 'neutral',
      icon: <IconGraph size={15} />,
    },
    {
      id: 'checks',
      label: 'Deploy Checks',
      icon: <IconRadar size={15} />,
    },
    {
      id: 'runbooks',
      label: 'Runbooks',
      badge: staleRunbooksCount > 0 ? `${staleRunbooksCount} stale` : undefined,
      badgeTone: 'amber',
      icon: <IconBook size={15} />,
    },
    {
      id: 'services',
      label: 'Service Map',
      badge: String(serviceNodes.length),
      badgeTone: 'neutral',
      icon: <IconLayers size={15} />,
    },
    {
      id: 'console',
      label: 'Query Console',
      icon: <IconTerminal size={15} />,
    },
  ];

  const onboardingTasks: Array<{
    id: QuickStartTaskId;
    label: string;
    onClick: () => void;
  }> = [
    {
      id: 'resolve_incident',
      label: 'Resolve an active incident',
      onClick: () => setTab('incidents'),
    },
    {
      id: 'report_alert',
      label: 'Paste or report an alert',
      onClick: () => setReportModalOpen(true),
    },
    {
      id: 'fix_runbook',
      label: 'Fix an outdated runbook',
      onClick: () => setTab('runbooks'),
    },
    {
      id: 'connect_stack',
      label: 'Connect your Compose stack',
      onClick: () => setConnectModalOpen(true),
    },
  ];

  const completedCount = prefs.completedTasks.length;

  function renderStudioWorkspace(isEmbedded: boolean) {
    if (!vault) return null;
    return (
      <div className="flex-1 flex flex-col lg:flex-row min-h-0">
        {/* Left Navigation Sidebar */}
        <aside
          className={`${
            isEmbedded ? 'flex' : mobileNavOpen ? 'flex' : 'hidden lg:flex'
          } lg:w-[244px] shrink-0 flex-col justify-between bg-[#15161B] border-b lg:border-b-0 lg:border-r border-white/[0.075] p-3 gap-4 overflow-y-auto`}
        >
          <div className="space-y-4">
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="w-full lg:hidden flex items-center justify-between rounded-md border border-white/[0.09] bg-[#18191E] px-2.5 py-1.5 text-[12px] text-[#A1A1AA]"
            >
              <span className="inline-flex items-center gap-2">
                <IconSearch size={13} /> Search workspace...
              </span>
              <span className="font-mono text-[10px]">⌘K</span>
            </button>

            <nav aria-label="Primary studio navigation" className="space-y-1">
              {navItems.map((item) => {
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setTab(item.id);
                      setMobileNavOpen(false);
                    }}
                    aria-current={active ? 'page' : undefined}
                    className={`btn-press w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-[13px] ${
                      active
                        ? 'bg-[#262932] text-[#F4F4F6] font-medium'
                        : 'text-[#A1A1AA] hover:bg-white/[0.04] hover:text-[#F4F4F6]'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <span className={active ? 'text-[#E59A59]' : 'text-[#71717A]'}>{item.icon}</span>
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.badge && (
                      <span
                        className={`text-[11px] font-medium tabular-nums shrink-0 px-1.5 py-0.5 rounded ${
                          item.badgeTone === 'amber'
                            ? 'bg-[#E59A59]/12 text-[#E59A59]'
                            : 'text-[#71717A]'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            {!prefs.onboardingDismissed && (
              <div className="rounded-lg border border-white/[0.08] bg-[#18191E] p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11.5px] font-semibold text-[#F4F4F6]">Quick start</span>
                  <span className="text-[11px] font-mono text-[#E59A59] tabular-nums">
                    {completedCount}/4
                  </span>
                </div>

                <div className="h-1 w-full rounded-full bg-white/[0.08] overflow-hidden">
                  <div
                    className="h-full bg-[#3ECF8E] transition-all duration-300"
                    style={{ width: `${(completedCount / 4) * 100}%` }}
                  />
                </div>

                <div className="space-y-1">
                  {onboardingTasks.map((t) => {
                    const done = prefs.completedTasks.includes(t.id);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={t.onClick}
                        className="w-full text-left flex items-center gap-2 py-1 text-[11.5px] hover:text-[#F4F4F6] transition-colors"
                      >
                        <span
                          className={`h-4 w-4 rounded-full border flex items-center justify-center shrink-0 ${
                            done
                              ? 'bg-[#3ECF8E]/20 border-[#3ECF8E] text-[#3ECF8E]'
                              : 'border-white/[0.18] text-transparent'
                          }`}
                        >
                          <IconCheck size={10} />
                        </span>
                        <span className={done ? 'line-through text-[#71717A]' : 'text-[#D4D4D8]'}>
                          {t.label}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="pt-1 border-t border-white/[0.06] flex items-center justify-between text-[11px] text-[#71717A]">
                  <button type="button" onClick={handleResetDemo} className="hover:text-[#F4F4F6]">
                    Reset demo
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrefs((p) => ({ ...p, onboardingDismissed: true }))}
                    className="hover:text-[#F4F4F6]"
                  >
                    Hide
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="space-y-2">
            <button
              type="button"
              onClick={() => setConnectModalOpen(true)}
              className="btn-press w-full inline-flex items-center justify-center gap-1.5 rounded-md border border-[#E59A59]/35 bg-[#E59A59]/10 hover:bg-[#E59A59]/20 px-2.5 py-1.5 text-[12px] font-medium text-[#E59A59]"
            >
              <IconLayers size={13} /> Connect your stack
            </button>
            <MascotCompanion activeTab={tab} triage={activeIncident?.triage ?? null} />
          </div>
        </aside>

        {/* Primary Operational Workspace */}
        <main className="flex-1 flex flex-col min-w-0 min-h-0 bg-[#18191E] overflow-y-auto lg:overflow-hidden">
          {tab === 'incidents' && (
            <IncidentsWorkspace
              incidents={incidents}
              selectedTicketId={selectedTicketId}
              onSelectTicket={(id) => setSelectedTicketId(id)}
              services={serviceNodes}
              edges={serviceEdges}
              runbooks={runbooks}
              selectedService={selectedService}
              serviceDetail={serviceDetail}
              onSelectService={(svc) => setSelectedService(svc)}
              onMuteNoise={handleMuteNoise}
              onToggleStep={handleToggleStep}
              onToggleResolve={handleToggleResolve}
              onSimulateExtraAlert={handleSimulateExtraAlert}
              onOpenReportModal={() => setReportModalOpen(true)}
              onOpenRunbook={openRunbook}
            />
          )}

          {tab === 'checks' && (
            <PreflightSimulatorView
              vault={vault}
              services={serviceNodes}
              workspaceKind={workspaceKind}
              onOpenRunbook={openRunbook}
            />
          )}

          {tab === 'runbooks' && (
            <RunbooksWorkspace
              vault={vault}
              runbooks={runbooks}
              services={serviceNodes}
              selectedSlug={selectedRunbookSlug}
              onSelectSlug={(slug) => setSelectedRunbookSlug(slug)}
              defaultCreateService={defaultCreateService}
              onRunbookMutated={() => {
                setRunbookTick((t) => t + 1);
                markTaskDone('fix_runbook');
              }}
            />
          )}

          {tab === 'services' && (
            <ServiceMapWorkspace
              vault={vault}
              services={serviceNodes}
              edges={serviceEdges}
              runbooks={runbooks}
              rootService={activeIncident?.triage.rootService ?? serviceNodes[0]?.name ?? ''}
              alertedServices={activeIncident?.triage.alertedServices ?? []}
              onWriteRunbookForService={openWriteRunbookForService}
            />
          )}

          {tab === 'console' && (
            <div className="panel-fade flex flex-col flex-1 min-h-0">
              <div className="px-4 py-3 border-b border-white/[0.075] bg-[#18191E] flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <h2 className="studio-view-title mr-2">Query Console</h2>
                  {PRESET_QUERIES.map((p) => (
                    <button
                      type="button"
                      key={p.label}
                      onClick={() => {
                        setCypherInput(p.cypher);
                        setConsoleResult(vault.runQuery(p.cypher, undefined, readOnlyGate));
                      }}
                      className="btn-press px-2.5 py-1 rounded-md border border-white/[0.09] bg-[#15161B] hover:border-white/25 text-[12px] font-medium text-[#A1A1AA] hover:text-[#F4F4F6]"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <label
                  htmlFor="readonly-gate-checkbox"
                  className="flex items-center gap-2 text-[12px] font-medium text-[#A1A1AA] cursor-pointer"
                >
                  <input
                    id="readonly-gate-checkbox"
                    type="checkbox"
                    checked={readOnlyGate}
                    onChange={(e) => setReadOnlyGate(e.target.checked)}
                    className="accent-[#3ECF8E]"
                  />
                  Read-only safety gate (blocks writes)
                </label>
              </div>

              <div className="p-4 border-b border-white/[0.075] bg-[#15161B] space-y-3">
                <textarea
                  id="cypher-console-input"
                  aria-label="Cypher query input"
                  value={cypherInput}
                  onChange={(e) => setCypherInput(e.target.value)}
                  rows={5}
                  spellCheck={false}
                  className="w-full rounded-lg border border-white/[0.09] bg-[#18191E] p-3 font-mono text-[12px] text-[#3ECF8E] focus:outline-none focus:border-[#E59A59]"
                />

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setConsoleResult(vault.runQuery(cypherInput, undefined, readOnlyGate))}
                    className="btn-press px-3.5 py-1.5 rounded-md bg-[#F4F4F6] hover:bg-white text-[12.5px] font-medium text-[#131417] inline-flex items-center gap-1.5"
                  >
                    <IconPlay size={12} /> Run query
                  </button>
                  {consoleResult && (
                    <div className="flex items-center gap-3 text-[12px] font-mono text-[#71717A] tabular-nums">
                      <span>
                        type: <strong className="text-[#F4F4F6]">{consoleResult.queryType}</strong>
                      </span>
                      <span>parse: {consoleResult.parseMs.toFixed(2)}ms</span>
                      <span>plan: {consoleResult.planMs.toFixed(2)}ms</span>
                      <span>exec: {consoleResult.executeMs.toFixed(2)}ms</span>
                    </div>
                  )}
                </div>
              </div>

              {consoleResult?.plan && <PlanTreeView plan={consoleResult.plan} />}

              <div className="flex-1 overflow-auto bg-[#18191E]">
                {consoleResult?.error ? (
                  <div className="p-4 bg-[#F06E6E]/10 flex items-start gap-2.5 text-[12.5px] font-mono text-[#F06E6E]">
                    <IconAlert size={15} className="shrink-0 mt-0.5" />
                    <span>{consoleResult.error}</span>
                  </div>
                ) : (
                  consoleResult && (
                    <table className="w-full text-left text-[12.5px]">
                      <thead className="border-b border-white/[0.075] bg-[#15161B] text-[#A1A1AA]">
                        <tr>
                          {consoleResult.columns.map((col) => (
                            <th key={col} className="px-3.5 py-2 font-medium">
                              {col}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.05] font-mono text-[12px]">
                        {consoleResult.rows.map((row, idx) => (
                          <tr key={idx} className="hover:bg-white/[0.025]">
                            {consoleResult.columns.map((col) => (
                              <td key={col} className="px-3.5 py-2 text-[#D4D4D8] whitespace-nowrap tabular-nums">
                                {typeof row[col] === 'object' ? JSON.stringify(row[col]) : String(row[col] ?? '')}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )
                )}
              </div>
            </div>
          )}
        </main>
      </div>
    );
  }

  if (bootError) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-[#131417] text-[#F4F4F6]">
        <div className="max-w-lg surface-card border-[#F06E6E]/45 p-6">
          <h1 className="text-lg font-semibold text-[#F06E6E]">WebAssembly engine failed to boot</h1>
          <p className="mt-2 text-xs text-[#A1A1AA] font-mono">{bootError}</p>
        </div>
      </div>
    );
  }

  if (!vault) {
    return (
      <div className="min-h-screen relative flex flex-col items-center justify-center gap-4 bg-[#131417] text-[#F4F4F6] px-6">
        <AtmosphericBackdrop />
        <img
          src="./mascot-sentinel.png"
          alt="OpsVault loading"
          className="relative z-10 h-16 w-16 object-contain animate-pulse"
        />
        <p className="relative z-10 text-[13px] font-medium text-[#A1A1AA] tabular-nums">
          Booting Northstar Commerce workspace in Relate WebAssembly...
        </p>
      </div>
    );
  }

  return (
    <>
      {!fullScreenStudio ? (
        <LandingPageView
          workspaceName={workspaceName}
          bootMs={vault.bootMs}
          serviceCount={serviceNodes.length}
          openCount={openIncidentsCount}
          staleRunbooksCount={staleRunbooksCount}
          leadIncident={activeIncident}
          onEnterFullStudio={enterFullStudio}
          onOpenConnectStack={() => setConnectModalOpen(true)}
          onOpenReportAlert={() => setReportModalOpen(true)}
        >
          {renderStudioWorkspace(true)}
        </LandingPageView>
      ) : (
        <div className="min-h-screen lg:h-screen lg:overflow-hidden flex flex-col bg-[#131417] text-[#F4F4F6] relative">
          {/* Full-Screen Studio App Header */}
          <header className="h-12 border-b border-white/[0.075] bg-[#15161B] px-3 sm:px-4 flex items-center justify-between gap-2 shrink-0 z-30">
            <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setMobileNavOpen((v) => !v)}
                aria-label="Toggle navigation sidebar"
                aria-expanded={mobileNavOpen}
                className="lg:hidden p-1.5 rounded-md hover:bg-white/[0.08] text-[#A1A1AA] shrink-0"
              >
                <IconMenu size={16} />
              </button>

              <button
                type="button"
                onClick={() => setFullScreenStudio(false)}
                className="flex items-center focus:outline-none shrink-0"
                aria-label="Back to landing overview"
              >
                <OpsVaultWordmark />
              </button>

              <span className="hidden sm:inline text-[#52525B]">/</span>

              {/* Workspace Switcher */}
              <div className="relative min-w-0">
                <button
                  type="button"
                  onClick={() => setWorkspaceMenuOpen((v) => !v)}
                  aria-expanded={workspaceMenuOpen}
                  className="btn-press inline-flex items-center gap-1.5 rounded-md border border-white/[0.09] bg-[#18191E] hover:border-white/25 px-2 sm:px-2.5 py-1 text-[12px] sm:text-[12.5px] font-medium text-[#F4F4F6] min-w-0"
                >
                  <span
                    className={`h-2 w-2 rounded-full shrink-0 ${
                      workspaceKind === 'custom' ? 'bg-[#E59A59]' : 'bg-[#3ECF8E]'
                    }`}
                  />
                  <span className="hidden sm:inline truncate max-w-[200px]">{workspaceName}</span>
                  <span className="text-[11px] text-[#71717A] sm:ml-0">
                    {workspaceKind === 'demo' ? 'Demo' : 'Custom'}
                  </span>
                  <IconChevronDown size={13} className="text-[#71717A] shrink-0" />
                </button>

                {workspaceMenuOpen && (
                  <div className="absolute left-0 mt-1.5 w-72 surface-window p-1.5 shadow-2xl z-50 space-y-1">
                    <div className="px-2.5 py-1 text-[11px] font-semibold text-[#71717A]">Workspaces</div>
                    <button
                      type="button"
                      onClick={handleSwitchToDemo}
                      className={`w-full text-left px-2.5 py-2 rounded-md flex items-center justify-between text-[12.5px] ${
                        workspaceKind === 'demo' ? 'bg-[#262932] text-[#F4F4F6] font-medium' : 'text-[#A1A1AA] hover:bg-white/[0.05]'
                      }`}
                    >
                      <div>
                        <div>Northstar Commerce</div>
                        <div className="text-[11px] text-[#71717A]">36 services · 10 seeded incidents</div>
                      </div>
                      {workspaceKind === 'demo' && <IconCheck size={13} className="text-[#3ECF8E]" />}
                    </button>

                    {customSeedRef.current && (
                      <button
                        type="button"
                        onClick={() => {
                          const saved = customSeedRef.current!;
                          setWorkspaceMenuOpen(false);
                          hydrateFromVault(
                            BrowserOpsVault.fromCustomSeed(saved.seed),
                            'custom',
                            saved.name,
                            prefs,
                          );
                        }}
                        className={`w-full text-left px-2.5 py-2 rounded-md flex items-center justify-between text-[12.5px] ${
                          workspaceKind === 'custom' ? 'bg-[#262932] text-[#F4F4F6] font-medium' : 'text-[#A1A1AA] hover:bg-white/[0.05]'
                        }`}
                      >
                        <div>
                          <div>{customSeedRef.current.name}</div>
                          <div className="text-[11px] text-[#71717A]">Connected Docker Compose stack</div>
                        </div>
                        {workspaceKind === 'custom' && <IconCheck size={13} className="text-[#E59A59]" />}
                      </button>
                    )}

                    <div className="border-t border-white/[0.08] my-1" />
                    <button
                      type="button"
                      onClick={() => {
                        setWorkspaceMenuOpen(false);
                        setConnectModalOpen(true);
                      }}
                      className="w-full text-left px-2.5 py-2 rounded-md flex items-center gap-2 text-[12.5px] font-medium text-[#E59A59] hover:bg-white/[0.05]"
                    >
                      <IconPlus size={13} /> Connect your Docker Compose stack
                    </button>
                    <button
                      type="button"
                      onClick={handleResetDemo}
                      className="w-full text-left px-2.5 py-1.5 rounded-md flex items-center gap-2 text-[12px] text-[#A1A1AA] hover:text-[#F4F4F6] hover:bg-white/[0.05]"
                    >
                      <IconRollback size={13} /> Reset demo workspace
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setCmdOpen(true)}
                className="btn-press hidden md:inline-flex items-center gap-2 rounded-md border border-white/[0.09] bg-[#18191E] hover:border-white/25 px-2.5 py-1 text-[12px] text-[#A1A1AA] hover:text-[#F4F4F6]"
              >
                <IconSearch size={13} />
                <span>Search...</span>
                <kbd className="rounded bg-[#131417] border border-white/[0.08] px-1.5 py-0.5 text-[10px] font-mono text-[#71717A]">
                  ⌘K
                </kbd>
              </button>

              <button
                type="button"
                onClick={() => setFullScreenStudio(false)}
                className="btn-press rounded-md border border-white/[0.09] bg-[#18191E] hover:border-white/25 px-2 sm:px-2.5 py-1 text-[12px] font-medium text-[#A1A1AA] hover:text-[#F4F4F6] whitespace-nowrap"
              >
                Overview
              </button>

              <a
                href="https://github.com/Sreejesh06/opsvault"
                target="_blank"
                rel="noreferrer"
                aria-label="OpsVault GitHub repository"
                className="btn-press hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-white/[0.09] bg-[#18191E] hover:border-white/25 text-[12px] font-medium text-[#A1A1AA] hover:text-[#F4F4F6]"
              >
                <IconGitHub size={14} />
              </a>

              <button
                type="button"
                onClick={() => setReportModalOpen(true)}
                className="btn-press inline-flex items-center gap-1 rounded-md bg-[#F4F4F6] hover:bg-white px-2.5 sm:px-3 py-1 text-[12px] font-medium text-[#131417] whitespace-nowrap shrink-0"
              >
                <IconPlus size={12} />
                <span className="sm:hidden">Alert</span>
                <span className="hidden sm:inline">Report alert</span>
              </button>
            </div>
          </header>

          {!prefs.welcomeDismissed && (
            <div className="border-b border-white/[0.07] bg-[#18191E] px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[12px] shrink-0">
              <div className="flex flex-wrap items-center gap-2 text-[#A1A1AA]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#3ECF8E]" />
                <span>
                  Exploring <strong className="text-[#F4F4F6] font-medium">{workspaceName}</strong> ({serviceNodes.length} services running locally in Relate WASM · {vault.bootMs} ms boot).
                </span>
                <button
                  type="button"
                  onClick={() => setConnectModalOpen(true)}
                  className="font-medium text-[#E59A59] hover:text-[#F4F4F6]"
                >
                  Connect your own Docker Compose →
                </button>
              </div>
              <button
                type="button"
                onClick={() => setPrefs((p) => ({ ...p, welcomeDismissed: true }))}
                className="text-[#71717A] hover:text-[#F4F4F6] p-0.5"
                aria-label="Dismiss welcome banner"
              >
                <IconClose size={13} />
              </button>
            </div>
          )}

          {renderStudioWorkspace(false)}
        </div>
      )}

      {/* Shared Modals across both Landing & Full-Screen Studio */}
      <CommandPaletteModal
        open={cmdOpen}
        onClose={() => setCmdOpen(false)}
        incidents={incidents}
        services={serviceNodes}
        runbooks={runbooks}
        onSelectIncident={(id) => {
          setSelectedTicketId(id);
          setSelectedService(null);
          setTab('incidents');
        }}
        onSelectService={(svc) => {
          setSelectedService(svc);
          setTab('incidents');
        }}
        onSelectRunbook={openRunbook}
        onNavigateTab={(next) => setTab(next)}
        onOpenReportAlert={() => setReportModalOpen(true)}
        onOpenConnectStack={() => setConnectModalOpen(true)}
        onOpenAbout={() => setAboutModalOpen(true)}
        onResetDemo={handleResetDemo}
      />

      <ReportAlertModal
        open={reportModalOpen}
        onClose={() => setReportModalOpen(false)}
        vault={vault}
        services={serviceNodes}
        onIncidentCreated={handleIncidentCreated}
      />

      <ConnectStackModal
        open={connectModalOpen}
        onClose={() => setConnectModalOpen(false)}
        onConnectWorkspace={handleConnectCustomWorkspace}
      />

      <AboutOverviewModal open={aboutModalOpen} onClose={() => setAboutModalOpen(false)} />
    </>
  );
}

export default App;
