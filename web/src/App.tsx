import { useEffect, useMemo, useState } from 'react';
import {
  IconAlert,
  IconArrowRight,
  IconArrowUpRight,
  IconBook,
  IconCheck,
  IconCommit,
  IconExpand,
  IconGitHub,
  IconGraph,
  IconIngest,
  IconLayers,
  IconMenu,
  IconPlay,
  IconRadar,
  IconRollback,
  IconTerminal,
  OpsVaultWordmark,
} from './components/StudioIcons';
import {
  BrowserOpsVault,
  type HealPreview,
  type QueryResponse,
  type ServiceDetail,
  type StormTriageResult,
} from './lib/relateEngine';
import { AtmosphericBackdrop } from './components/AtmosphericBackdrop';
import { MascotCompanion, type StudioTabId } from './components/MascotCompanion';
import { TopologyGraph } from './components/TopologyGraph';
import { ServiceInspector } from './components/ServiceInspector';
import { PayloadIngestorView } from './components/PayloadIngestorView';
import { PlanTreeView } from './components/PlanTreeView';
import { OutageReplayBar } from './components/OutageReplayBar';
import { PreflightSimulatorView } from './components/PreflightSimulatorView';
import { ByoStackSandbox } from './components/ByoStackSandbox';
import { LandingSections, type StudioTabTarget } from './components/LandingSections';

interface DriftRow {
  runbook: string;
  title: string;
  service: string;
  drift_status: string;
  body: string;
  broken_symbol: string;
  replacement: string;
  commit_sha: string;
}

const PRESET_QUERIES: Array<{ label: string; cypher: string }> = [
  {
    label: 'Storm-01 causal collapse',
    cypher: `MATCH (a:Alert {window_id: 'storm-01'})-[:FIRED_ON]->(sym:Service)
MATCH (c:Commit)-[:DEPLOYED_TO]->(root:Service)
WHERE EXISTS { MATCH (sym)-[:DEPENDS_ON]->*(root) }
  AND c.epoch >= 1796736000 AND c.epoch <= 1796741000
RETURN root.name AS root_service, c.sha AS commit, count(DISTINCT sym) AS alerted_services
ORDER BY alerted_services DESC LIMIT 5`,
  },
  {
    label: 'PROFILE execution plan',
    cypher: `PROFILE MATCH (r:Runbook)
SEARCH r IN (FULLTEXT INDEX runbook_fts FOR 'pg_stat_activity' LIMIT 5)
SCORE AS score
RETURN r.name AS runbook, r.drift_status AS status, round(score, 4) AS fts_score`,
  },
  {
    label: 'Drifted runbooks & breaking commits',
    cypher: `MATCH (r:Runbook {drift_status: 'DRIFTED'})-[:GUARDS]->(s:Service)
MATCH (r)-[:REFERENCES_VAR]->(v:ConfigVar)<-[:CHANGED_VAR]-(c:Commit)
RETURN r.name AS runbook, s.name AS service, v.name AS broken_var, v.replaced_by AS use_instead, c.sha AS commit
ORDER BY runbook`,
  },
  {
    label: 'Graph label inventory',
    cypher: `MATCH (n) RETURN labels(n)[0] AS label, count(*) AS cnt ORDER BY cnt DESC`,
  },
  {
    label: 'Test planner safety gate (destructive write)',
    cypher: `MATCH (n:Runbook) DETACH DELETE n`,
  },
];

const NAV_GROUPS: Array<{
  groupLabel: string;
  items: Array<{ id: StudioTabId; label: string; badge?: string }>;
}> = [
  {
    groupLabel: 'Incident response',
    items: [
      { id: 'warroom', label: 'Alert-storm war room' },
      { id: 'ingest', label: 'Live payload ingest', badge: '4 fmt' },
    ],
  },
  {
    groupLabel: 'Pre-merge gates',
    items: [
      { id: 'preflight', label: 'Pre-deploy simulator', badge: 'tx' },
      { id: 'byo', label: 'BYO stack compiler', badge: 'WASM' },
    ],
  },
  {
    groupLabel: 'Engine & vault',
    items: [
      { id: 'drift', label: 'Runbook drift & vault' },
      { id: 'rehearse', label: 'Tx rehearsal', badge: '0775' },
      { id: 'cypher', label: 'Cypher & PROFILE', badge: '0773' },
    ],
  },
];

function renderTabIcon(id: StudioTabId) {
  switch (id) {
    case 'warroom':
      return <IconGraph size={14} />;
    case 'preflight':
      return <IconRadar size={14} />;
    case 'byo':
      return <IconLayers size={14} />;
    case 'ingest':
      return <IconIngest size={14} />;
    case 'drift':
      return <IconBook size={14} />;
    case 'rehearse':
      return <IconRollback size={14} />;
    case 'cypher':
      return <IconTerminal size={14} />;
  }
}

export function App() {
  const [vault, setVault] = useState<BrowserOpsVault | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [tab, setTab] = useState<StudioTabId>('warroom');
  const [studioExpanded, setStudioExpanded] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // View 1: War Room + Service Inspector
  const [selectedStorm, setSelectedStorm] = useState('storm-01');
  const [triage, setTriage] = useState<StormTriageResult | null>(null);
  const [activeWaveStep, setActiveWaveStep] = useState<number | null>(null);
  const [showCypherDrawer, setShowCypherDrawer] = useState(false);
  const [selectedService, setSelectedService] = useState<string | null>(null);
  const [serviceDetail, setServiceDetail] = useState<ServiceDetail | null>(null);

  // View 2: Drift Explorer
  const [driftFilter, setDriftFilter] = useState<'ALL' | 'DRIFTED' | 'VERIFIED'>('DRIFTED');
  const [selectedRunbook, setSelectedRunbook] = useState<DriftRow | null>(null);
  const [driftTick, setDriftTick] = useState(0);

  // View 3: True Edge-Rewiring Transactional Rehearsal (begin / commit / rollback)
  const [txActive, setTxActive] = useState(false);
  const [txTargetRb, setTxTargetRb] = useState('rb-pgbouncer-pool-saturation-legacy');
  const [txBeforeCount, setTxBeforeCount] = useState<number>(16);
  const [txCurrentCount, setTxCurrentCount] = useState<number>(16);
  const [healPreview, setHealPreview] = useState<HealPreview | null>(null);
  const [txLog, setTxLog] = useState<string[]>([]);
  const [txBookmark, setTxBookmark] = useState<string | null>(null);

  // View 4: Cypher Console
  const [cypherInput, setCypherInput] = useState(PRESET_QUERIES[0].cypher);
  const [readOnlyGate, setReadOnlyGate] = useState(true);
  const [consoleResult, setConsoleResult] = useState<QueryResponse | null>(null);

  useEffect(() => {
    BrowserOpsVault.create()
      .then((instance) => {
        setVault(instance);
        setTriage(instance.triageStorm('storm-01'));
        setConsoleResult(instance.runQuery(PRESET_QUERIES[0].cypher, undefined, true));
      })
      .catch((err) => setBootError(String(err)));
  }, []);

  useEffect(() => {
    if (!vault) return;
    setTriage(vault.triageStorm(selectedStorm));
  }, [vault, selectedStorm]);

  useEffect(() => {
    if (!vault || !selectedService) {
      setServiceDetail(null);
      return;
    }
    setServiceDetail(vault.inspectService(selectedService));
  }, [vault, selectedService, driftTick]);

  const serviceNodes = useMemo(() => {
    if (!vault) return [];
    return (vault.seed.nodes.Service ?? []).map((s) => ({
      name: String(s.name),
      tier: String(s.tier),
      owner: String(s.owner),
    }));
  }, [vault]);

  const activeWaveServices = useMemo(() => {
    if (!triage || activeWaveStep === null) return undefined;
    return triage.orderedCascadeWave
      .slice(0, activeWaveStep + 1)
      .flatMap((w) => w.services);
  }, [triage, activeWaveStep]);

  const serviceEdges = useMemo(() => {
    if (!vault) return [];
    return vault.seed.edges
      .filter((e) => e.rel_type === 'DEPENDS_ON')
      .map((e) => ({ from: e.from_name, to: e.to_name }));
  }, [vault]);

  const runbookRows = useMemo<DriftRow[]>(() => {
    if (!vault) return [];
    const whereClause = driftFilter === 'ALL' ? '' : `WHERE r.drift_status = '${driftFilter}'`;
    const res = vault.runQuery(
      `MATCH (r:Runbook)-[:GUARDS]->(s:Service)
       ${whereClause}
       OPTIONAL MATCH (r)-[:REFERENCES_VAR]->(v:ConfigVar)
       OPTIONAL MATCH (c:Commit)-[:CHANGED_VAR]->(v)
       RETURN r.name AS runbook, r.title AS title, s.name AS service,
              r.drift_status AS drift_status, r.body AS body,
              coalesce(v.name, '') AS broken_symbol,
              coalesce(v.replaced_by, '') AS replacement,
              coalesce(c.sha, 'HEAD') AS commit_sha
       ORDER BY r.drift_status ASC, r.name ASC`,
    );
    return res.rows.map((r) => ({
      runbook: String(r.runbook),
      title: String(r.title),
      service: String(r.service),
      drift_status: String(r.drift_status),
      body: String(r.body),
      broken_symbol: String(r.broken_symbol),
      replacement: String(r.replacement),
      commit_sha: String(r.commit_sha),
    }));
  }, [vault, driftFilter, driftTick]);

  useEffect(() => {
    if (runbookRows.length > 0 && (!selectedRunbook || !runbookRows.some((r) => r.runbook === selectedRunbook.runbook))) {
      setSelectedRunbook(runbookRows[0]);
    }
  }, [runbookRows, selectedRunbook]);

  function refreshDriftCount(instance: BrowserOpsVault): number {
    const r = instance.runQuery("MATCH (r:Runbook {drift_status: 'DRIFTED'}) RETURN count(r) AS c");
    return Number(r.rows[0]?.c ?? 0);
  }

  function handleBeginRehearsal() {
    if (!vault || txActive) return;
    const plan = vault.prepareHealPlan(txTargetRb);
    const before = refreshDriftCount(vault);
    setTxBeforeCount(before);
    setTxBookmark(null);

    vault.db.begin();
    const brokenDuring = vault.applyHealInsideOpenTx(plan);
    const duringDrifted = refreshDriftCount(vault);
    setHealPreview({ ...plan, duringTxBrokenRefs: brokenDuring });
    setTxActive(true);
    setTxCurrentCount(duringDrifted);
    setTxLog((prev) => [
      `[db.begin()] Snapshot pinned. Drifted=${before}, broken edges on ${txTargetRb}=${plan.beforeBrokenRefs}`,
      `[EDGE REWIRE in open tx] Rewired ${plan.varReplacements.length} ConfigVar + ${plan.pathReplacements.length} CodePath edges -> broken edges=${brokenDuring}, drifted=${duringDrifted}`,
      ...prev.slice(0, 8),
    ]);
  }

  function handleRollback() {
    if (!vault || !txActive) return;
    vault.db.rollback();
    const after = refreshDriftCount(vault);
    const afterBroken = vault.countBrokenRefs(txTargetRb);
    setTxActive(false);
    setTxCurrentCount(after);
    setHealPreview((prev) => (prev ? { ...prev, afterTxBrokenRefs: afterBroken } : null));
    setDriftTick((t) => t + 1);
    setTxLog((prev) => [
      `[db.rollback()] Reverted edge rewrites cleanly. Drifted=${after}, broken edges on ${txTargetRb}=${afterBroken}.`,
      ...prev.slice(0, 8),
    ]);
  }

  function handleCommit() {
    if (!vault || !txActive) return;
    const bookmark = vault.db.commit() ?? 'relate:committed';
    const after = refreshDriftCount(vault);
    const afterBroken = vault.countBrokenRefs(txTargetRb);
    setTxActive(false);
    setTxCurrentCount(after);
    setTxBookmark(bookmark);
    setHealPreview((prev) => (prev ? { ...prev, afterTxBrokenRefs: afterBroken } : null));
    setDriftTick((t) => t + 1);
    setTxLog((prev) => [
      `[db.commit()] Committed to WASM store. Bookmark=${bookmark}, Drifted=${after}, broken=${afterBroken}.`,
      ...prev.slice(0, 8),
    ]);
  }

  function selectTab(nextTab: StudioTabId) {
    setTab(nextTab);
    setMobileNavOpen(false);
  }

  function jumpToStudioTab(target: StudioTabTarget) {
    setTab(target);
    setMobileNavOpen(false);
    document.getElementById('studio')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function expandStudio(target?: StudioTabTarget) {
    if (target) setTab(target);
    setStudioExpanded(true);
    setMobileNavOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  const activeNavItem = NAV_GROUPS.flatMap((g) => g.items).find((i) => i.id === tab);

  if (bootError) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-[#131417] text-[#F2F3F5]">
        <div className="max-w-lg surface-card border-[#F06E6E]/45 p-6">
          <h1 className="text-lg font-medium text-[#F06E6E]">Relate WASM initialization failed</h1>
          <p className="mt-2 text-xs text-[#A1A1AA] font-mono">{bootError}</p>
        </div>
      </div>
    );
  }

  if (!vault) {
    return (
      <div className="min-h-screen relative flex flex-col items-center justify-center gap-4 bg-[#131417] text-[#F2F3F5] px-6">
        <AtmosphericBackdrop />
        <img
          src="./mascot-sentinel.png"
          alt="OpsVault sentinel loading"
          className="relative z-10 h-20 w-20 object-contain animate-pulse"
        />
        <p className="relative z-10 font-mono text-xs text-[#A1A1AA] tabular-nums">
          Booting @relate/relate-wasm@1.6.0 &amp; indexing 422 SRE nodes in browser...
        </p>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#131417] text-[#F2F3F5] relative overflow-x-clip">
      <AtmosphericBackdrop />

      {/* Top Sticky Navigation */}
      <header className="sticky top-0 z-40 h-14 border-b border-white/[0.06] bg-[#131417]/85 backdrop-blur-md">
        <div className="max-w-[1240px] mx-auto h-full px-5 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setStudioExpanded(false);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="flex items-center gap-2 focus:outline-none"
              aria-label="OpsVault home"
            >
              <OpsVaultWordmark className="h-4 w-auto text-[#F2F3F5]" />
            </button>
            <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] font-mono px-2 py-0.5 rounded-md bg-white/[0.04] border border-white/[0.07] text-[#A1A1AA] tabular-nums">
              <span className="h-1.5 w-1.5 rounded-full bg-[#3ECF8E]" />
              relate-wasm {vault.bootMs}ms
            </span>
          </div>

          <nav className="hidden md:flex items-center gap-6 text-[13px] text-[#A1A1AA]">
            <button
              type="button"
              onClick={() => jumpToStudioTab('warroom')}
              className="hover:text-[#F2F3F5] transition-colors duration-150"
            >
              War room
            </button>
            <button
              type="button"
              onClick={() => jumpToStudioTab('preflight')}
              className="hover:text-[#F2F3F5] transition-colors duration-150"
            >
              Pre-deploy gate
            </button>
            <button
              type="button"
              onClick={() => jumpToStudioTab('byo')}
              className="hover:text-[#F2F3F5] transition-colors duration-150"
            >
              BYO compiler
            </button>
            <a
              href="#benchmark"
              onClick={(e) => {
                if (studioExpanded) {
                  e.preventDefault();
                  setStudioExpanded(false);
                  window.setTimeout(() => document.getElementById('benchmark')?.scrollIntoView({ behavior: 'smooth' }), 60);
                }
              }}
              className="hover:text-[#F2F3F5] transition-colors duration-150"
            >
              Benchmark
            </a>
          </nav>

          <div className="flex items-center gap-2">
            <a
              href="https://github.com/Sreejesh06/opsvault"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-white/[0.08] bg-[#18191E] hover:border-white/20 text-xs font-mono text-[#A1A1AA] hover:text-[#F2F3F5] transition-colors duration-150"
            >
              <IconGitHub size={14} />
              <span className="hidden sm:inline">Source</span>
            </a>
            <button
              type="button"
              onClick={() => (studioExpanded ? setStudioExpanded(false) : expandStudio(tab))}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#F2F3F5] hover:bg-white px-3 py-1.5 text-xs font-medium text-[#131417] transition-colors duration-150"
            >
              {studioExpanded ? 'Overview' : 'Open studio'}
              <IconArrowUpRight size={13} />
            </button>
          </div>
        </div>
      </header>

      {/* Editorial Hero */}
      {!studioExpanded && (
        <section className="relative z-10 max-w-[1240px] w-full mx-auto px-5 sm:px-6 pt-9 pb-7">
          <div className="grid lg:grid-cols-[1fr_270px] gap-8 items-center">
            <div className="space-y-4">
              <a
                href="#benchmark"
                className="inline-flex items-center gap-2 rounded-full border border-white/[0.08] bg-[#18191E] hover:border-white/20 px-3.5 py-1 text-xs font-mono text-[#A1A1AA] transition-colors duration-150"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-[#E59A59]" />
                <span className="tabular-nums">
                  Relate 1.6.0 embedded Markdown vault · 95.0% root-cause accuracy
                </span>
                <IconArrowRight size={12} className="text-[#E59A59]" />
              </a>

              <h1 className="display-h1 text-4xl sm:text-6xl lg:text-[64px] text-[#F2F3F5]">
                Collapse alert storms
                <br />
                to one root{' '}
                <span className="font-serif-italic text-[#E59A59] font-normal">commit.</span>
              </h1>

              <p className="text-base sm:text-lg text-[#A1A1AA] max-w-[56ch] leading-relaxed">
                Zero-server SRE causal graph and drifted-runbook quarantine running directly in your browser via WebAssembly, CLI, and 9-tool MCP.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => expandStudio('warroom')}
                  className="inline-flex items-center gap-2 rounded-md bg-[#F2F3F5] hover:bg-white px-4 py-2 text-xs font-medium text-[#131417] transition-colors duration-150"
                >
                  Open full studio <IconArrowUpRight size={13} />
                </button>
                <button
                  type="button"
                  onClick={() => jumpToStudioTab('preflight')}
                  className="inline-flex items-center gap-2 rounded-md border border-white/[0.11] bg-[#18191E] hover:border-white/25 px-4 py-2 text-xs font-mono text-[#F2F3F5] transition-colors duration-150"
                >
                  Simulate pre-deploy blast
                </button>
                <button
                  type="button"
                  onClick={() => jumpToStudioTab('byo')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-mono text-[#A1A1AA] hover:text-[#E59A59] transition-colors duration-150"
                >
                  Compile custom Compose stack →
                </button>
              </div>
            </div>

            <div className="hidden lg:block">
              <MascotCompanion variant="hero" triage={triage} bootMs={vault.bootMs} />
            </div>
          </div>
        </section>
      )}

      {/* Edge-to-Edge 2-Pane SaaS Workbench Studio */}
      <section
        id="studio"
        className={`relative z-10 w-full mx-auto px-4 sm:px-6 ${
          studioExpanded ? 'max-w-[1400px] py-4 flex-1' : 'max-w-[1240px] pb-20'
        }`}
      >
        <div className="surface-window overflow-hidden flex flex-col">
          {/* Desktop Workbench Chrome Bar */}
          <div className="h-9 border-b border-white/[0.07] bg-[#15161B] px-3.5 flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileNavOpen((v) => !v)}
                aria-label="Toggle studio workspace navigation"
                aria-expanded={mobileNavOpen}
                className="lg:hidden p-1 rounded hover:bg-white/[0.08] text-[#A1A1AA]"
              >
                <IconMenu size={15} />
              </button>
              <div className="hidden sm:flex items-center gap-1.5" aria-hidden="true">
                <span className="h-2.5 w-2.5 rounded-full bg-white/[0.14]" />
                <span className="h-2.5 w-2.5 rounded-full bg-white/[0.14]" />
                <span className="h-2.5 w-2.5 rounded-full bg-white/[0.14]" />
              </div>
              <span className="text-[11px] font-mono text-[#71717A] truncate">
                opsvault / <strong className="text-[#F2F3F5] font-medium">{activeNavItem?.label ?? tab}</strong>
              </span>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <span className="hidden md:inline text-[11px] font-mono text-[#71717A] tabular-nums">
                422 nodes · 651 edges · relate-wasm
              </span>
              <button
                type="button"
                onClick={() => setStudioExpanded((v) => !v)}
                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-white/[0.08] bg-[#1E2026] hover:border-white/20 px-2.5 py-0.5 text-[11px] font-mono text-[#A1A1AA] hover:text-[#F2F3F5] transition-colors duration-150"
              >
                <IconExpand size={11} />
                {studioExpanded ? 'Overview' : 'Expand'}
              </button>
            </div>
          </div>

          <div className="flex flex-col lg:flex-row flex-1 min-h-[640px]">
            {/* Left Workspace Navigation Rail */}
            <aside
              className={`${
                mobileNavOpen ? 'flex' : 'hidden'
              } lg:flex lg:w-[224px] shrink-0 flex-col justify-between bg-[#15161B] border-b lg:border-b-0 lg:border-r border-white/[0.07] p-2.5 gap-4`}
            >
              <nav aria-label="Studio tools" className="space-y-4">
                {NAV_GROUPS.map((group) => (
                  <div key={group.groupLabel} className="space-y-0.5">
                    <div className="px-2.5 pb-1 text-[11px] font-medium text-[#71717A]">
                      {group.groupLabel}
                    </div>
                    {group.items.map((item) => {
                      const active = tab === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => selectTab(item.id)}
                          aria-current={active ? 'page' : undefined}
                          className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md text-[12.5px] transition-colors duration-150 ${
                            active
                              ? 'bg-[#262932] text-[#F2F3F5] font-medium'
                              : 'text-[#A1A1AA] hover:bg-white/[0.04] hover:text-[#F2F3F5]'
                          }`}
                        >
                          <span className="flex items-center gap-2 truncate">
                            <span className={active ? 'text-[#E59A59]' : 'text-[#71717A]'}>
                              {renderTabIcon(item.id)}
                            </span>
                            <span className="truncate">{item.label}</span>
                          </span>
                          {item.badge && (
                            <span className="text-[10px] font-mono text-[#71717A]">
                              {item.badge}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ))}
              </nav>

              <MascotCompanion variant="sidebar" activeTab={tab} triage={triage} />
            </aside>

            {/* Right Primary Operational Workbench (Edge-to-Edge Split Panes) */}
            <main className="flex-1 bg-[#18191E] min-w-0 flex flex-col">
              {/* VIEW 1: ALERT-STORM WAR ROOM */}
              {tab === 'warroom' && triage && (
                <div className="flex flex-col flex-1 h-full">
                  {/* Top Control Toolbar */}
                  <div className="px-4 py-2.5 border-b border-white/[0.07] bg-[#18191E] flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-2.5 min-w-0 flex-1">
                      <label htmlFor="storm-window-select" className="text-xs text-[#71717A] shrink-0">
                        Incident
                      </label>
                      <select
                        id="storm-window-select"
                        name="storm-window"
                        value={selectedStorm}
                        onChange={(e) => setSelectedStorm(e.target.value)}
                        className="flex-1 min-w-[220px] max-w-xl rounded-md border border-white/[0.09] bg-[#15161B] px-2.5 py-1 text-xs text-[#F2F3F5] font-mono focus:outline-none focus:border-[#E59A59]"
                      >
                        {vault.seed.storms.map((s) => (
                          <option key={s.window_id} value={s.window_id} className="bg-[#18191E] text-[#F2F3F5]">
                            {s.window_id} — {s.title}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          vault.injectAlert(selectedStorm, 'web-storefront', 'Synthetic edge 504 surge from upstream timeout');
                          setTriage(vault.triageStorm(selectedStorm));
                        }}
                        className="px-2.5 py-1 rounded-md border border-[#E59A59]/40 bg-[#E59A59]/10 hover:bg-[#E59A59]/20 text-[#E59A59] text-[11px] font-medium transition-colors duration-150"
                      >
                        + Inject downstream alert
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowCypherDrawer((v) => !v)}
                        className="px-2.5 py-1 rounded-md border border-white/[0.08] bg-[#15161B] hover:border-white/20 text-[#A1A1AA] hover:text-[#F2F3F5] text-[11px] font-mono transition-colors duration-150"
                      >
                        {showCypherDrawer ? 'Hide Cypher' : 'View executed Cypher'}
                      </button>
                    </div>
                  </div>

                  {/* Inline Telemetry Strip (No stacked boxes) */}
                  <div className="px-4 py-2 border-b border-white/[0.07] bg-[#15161B] flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono tabular-nums">
                      <span className="text-[#A1A1AA]">
                        Root <strong className="text-[#3ECF8E] font-medium">{triage.rootService}</strong>{' '}
                        <span className="text-[#71717A]">({triage.commitSha})</span>
                      </span>
                      <span className="text-[#71717A]">|</span>
                      <span className="text-[#A1A1AA]">
                        Collapse <strong className="text-[#F2F3F5] font-medium">{triage.explainedServices.length}/{triage.alertedServices.length}</strong>{' '}
                        <span className="text-[#71717A]">({triage.totalAlerts} alerts)</span>
                      </span>
                      <span className="text-[#71717A]">|</span>
                      <span className="text-[#A1A1AA]">
                        Sleep ledger <strong className="text-[#E59A59] font-medium">{triage.teamsSparedWakeup} teams spared</strong>
                      </span>
                      <span className="text-[#71717A]">|</span>
                      <span className="text-[#71717A]">{triage.elapsedMs} ms</span>
                    </div>

                    <OutageReplayBar
                      triage={triage}
                      activeWaveStep={activeWaveStep}
                      onChangeWaveStep={setActiveWaveStep}
                    />
                  </div>

                  {showCypherDrawer && (
                    <div className="grid md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-white/[0.07] border-b border-white/[0.07] bg-[#15161B]">
                      <div className="p-3.5">
                        <div className="text-[11px] font-mono text-[#3ECF8E] mb-1">1. Cypher 25 causal collapse (-&gt;*)</div>
                        <pre className="text-[11px] font-mono text-[#A1A1AA] overflow-x-auto whitespace-pre-wrap">{triage.causalCypher}</pre>
                      </div>
                      <div className="p-3.5">
                        <div className="text-[11px] font-mono text-[#3ECF8E] mb-1">2. Pre-filtered VECTOR INDEX SEARCH</div>
                        <pre className="text-[11px] font-mono text-[#A1A1AA] overflow-x-auto whitespace-pre-wrap">{triage.searchCypher}</pre>
                      </div>
                    </div>
                  )}

                  {/* Edge-to-Edge Split Pane: Service Map DAG + Docked Right Inspector */}
                  <div className="grid lg:grid-cols-[1fr_320px] flex-1 min-h-[500px]">
                    <div className="min-w-0 flex flex-col">
                      <TopologyGraph
                        services={serviceNodes}
                        edges={serviceEdges}
                        alertedServices={triage.alertedServices}
                        rootService={triage.rootService}
                        selectedService={selectedService}
                        onSelectService={(svc) => setSelectedService(svc)}
                        waveServices={activeWaveServices}
                        replayPhase={activeWaveStep}
                        cascadeWave={triage.orderedCascadeWave}
                      />
                    </div>

                    <aside className="border-t lg:border-t-0 lg:border-l border-white/[0.07] bg-[#1B1D23] p-4 overflow-y-auto">
                      {serviceDetail ? (
                        <ServiceInspector
                          detail={serviceDetail}
                          onClose={() => setSelectedService(null)}
                          onSelectService={(svc) => setSelectedService(svc)}
                        />
                      ) : (
                        <div className="divide-y divide-white/[0.07]">
                          <div className="pb-4 space-y-1.5">
                            <div className="text-xs font-medium text-[#A1A1AA]">Culprit deployment</div>
                            <div className="font-mono text-sm font-medium text-[#3ECF8E]">{triage.rootService}</div>
                            <div className="flex items-center gap-1.5 text-[11px] font-mono text-[#E59A59]">
                              <IconCommit size={11} /> {triage.commitSha} · {triage.commitAuthor}
                            </div>
                            <p className="text-xs text-[#A1A1AA] leading-relaxed">{triage.commitMessage}</p>
                          </div>

                          <div className="py-4 space-y-2">
                            <div className="text-xs font-medium text-[#A1A1AA]">On-call sleep ledger</div>
                            <div className="text-sm font-mono text-[#F2F3F5] tabular-nums">
                              {triage.teamsSparedWakeup} teams spared a 3 AM page
                            </div>
                            <div className="flex flex-wrap gap-1.5 pt-0.5">
                              <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-mono bg-[#3ECF8E]/12 text-[#3ECF8E]">
                                Paged: {triage.rootOwnerTeam}
                              </span>
                              {triage.teamsAlerted
                                .filter((t) => t !== triage.rootOwnerTeam)
                                .map((t) => (
                                  <span
                                    key={t}
                                    className="rounded px-2 py-0.5 text-[11px] font-mono bg-white/[0.05] text-[#71717A]"
                                  >
                                    Asleep: {t}
                                  </span>
                                ))}
                            </div>
                          </div>

                          <div className="py-4 space-y-1.5">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-medium text-[#A1A1AA]">Verified runbook</span>
                              <span className="inline-flex items-center gap-1 text-[10.5px] font-mono text-[#3ECF8E]">
                                <IconCheck size={11} /> VERIFIED
                              </span>
                            </div>
                            <div className="font-mono text-xs text-[#F2F3F5]">{triage.recommendedRunbook?.runbook}</div>
                            <div className="text-xs text-[#A1A1AA]">{triage.recommendedRunbook?.title}</div>
                            <div className="text-[11px] font-mono text-[#3ECF8E] tabular-nums">
                              Score: {triage.recommendedRunbook?.combinedScore} (vec {triage.recommendedRunbook?.vecScore} + topo {triage.recommendedRunbook?.topoBonus})
                            </div>
                          </div>

                          <div className="pt-4 space-y-1.5">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-medium text-[#A1A1AA]">Quarantined RAG trap</span>
                              <span className="inline-flex items-center gap-1 text-[10.5px] font-mono text-[#F06E6E]">
                                <IconAlert size={11} /> {triage.naiveRagTrap?.driftStatus ?? 'DRIFTED'}
                              </span>
                            </div>
                            <div className="font-mono text-xs text-[#F2F3F5]">{triage.naiveRagTrap?.runbook}</div>
                            <div className="text-xs text-[#71717A]">{triage.naiveRagTrap?.title}</div>
                            <div className="text-[11px] font-mono text-[#F06E6E] tabular-nums">
                              Cosine {triage.naiveRagTrap?.vecScore} blocked inside VECTOR INDEX filter
                            </div>
                          </div>
                        </div>
                      )}
                    </aside>
                  </div>
                </div>
              )}

              {tab === 'preflight' && <PreflightSimulatorView vault={vault} services={serviceNodes} />}

              {tab === 'byo' && <ByoStackSandbox />}

              {tab === 'ingest' && <PayloadIngestorView vault={vault} />}

              {/* VIEW 5: RUNBOOK DRIFT & MARKDOWN VAULT */}
              {tab === 'drift' && (
                <div className="flex flex-col flex-1 h-full">
                  <div className="px-4 py-2.5 border-b border-white/[0.07] bg-[#18191E] flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#F2F3F5] tabular-nums">
                      Markdown runbook vault ({runbookRows.length})
                    </span>
                    <div className="inline-flex rounded-md border border-white/[0.08] bg-[#15161B] p-0.5 text-[11px] font-mono">
                      {(['DRIFTED', 'VERIFIED', 'ALL'] as const).map((f) => (
                        <button
                          type="button"
                          key={f}
                          onClick={() => setDriftFilter(f)}
                          className={`px-2.5 py-0.5 rounded-[4px] transition-colors duration-150 ${
                            driftFilter === f
                              ? 'bg-[#262932] text-[#F2F3F5]'
                              : 'text-[#71717A] hover:text-[#A1A1AA]'
                          }`}
                        >
                          {f}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid md:grid-cols-[320px_1fr] divide-y md:divide-y-0 md:divide-x divide-white/[0.07] flex-1 min-h-[540px]">
                    <div className="bg-[#15161B] divide-y divide-white/[0.05] max-h-[600px] overflow-y-auto">
                      {runbookRows.map((row) => {
                        const active = selectedRunbook?.runbook === row.runbook;
                        return (
                          <button
                            type="button"
                            key={row.runbook}
                            onClick={() => setSelectedRunbook(row)}
                            className={`w-full text-left px-3.5 py-2.5 transition-colors duration-150 ${
                              active ? 'bg-[#262932]' : 'hover:bg-white/[0.03]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-xs text-[#F2F3F5] truncate">{row.runbook}</span>
                              <span
                                className={`text-[10px] font-mono px-1.5 py-0.5 rounded shrink-0 ${
                                  row.drift_status === 'DRIFTED'
                                    ? 'bg-[#F06E6E]/15 text-[#F06E6E]'
                                    : 'bg-[#3ECF8E]/12 text-[#3ECF8E]'
                                }`}
                              >
                                {row.drift_status}
                              </span>
                            </div>
                            <div className="mt-0.5 text-[11px] font-mono text-[#71717A]">{row.service}</div>
                          </button>
                        );
                      })}
                    </div>

                    <div className="bg-[#18191E] p-5 space-y-4 overflow-y-auto">
                      {selectedRunbook && (
                        <>
                          <div className="flex items-start justify-between gap-3 pb-3.5 border-b border-white/[0.07]">
                            <div>
                              <h2 className="text-[15px] font-medium text-[#F2F3F5]">{selectedRunbook.title}</h2>
                              <div className="mt-1 text-xs font-mono text-[#71717A]">
                                vault/Runbook/{selectedRunbook.runbook}.md · guards{' '}
                                <span className="text-[#F2F3F5]">{selectedRunbook.service}</span>
                              </div>
                            </div>
                            <span
                              className={`text-[11px] font-mono px-2 py-0.5 rounded shrink-0 ${
                                selectedRunbook.drift_status === 'DRIFTED'
                                  ? 'bg-[#F06E6E]/15 text-[#F06E6E]'
                                  : 'bg-[#3ECF8E]/12 text-[#3ECF8E]'
                              }`}
                            >
                              {selectedRunbook.drift_status}
                            </span>
                          </div>

                          {selectedRunbook.drift_status === 'DRIFTED' && (
                            <div className="rounded-md border border-[#E59A59]/35 bg-[#E59A59]/10 p-3 font-mono text-xs text-[#E59A59]">
                              ::error file=vault/Runbook/{selectedRunbook.runbook}.md,line=1:: `{selectedRunbook.broken_symbol}` invalidated by commit `{selectedRunbook.commit_sha}`
                              {selectedRunbook.replacement ? ` -> use \`${selectedRunbook.replacement}\`` : ''}
                            </div>
                          )}

                          <div className="space-y-1.5">
                            <div className="text-xs font-medium text-[#A1A1AA]">Markdown vault note body</div>
                            <pre className="rounded-md border border-white/[0.08] bg-[#15161B] p-4 text-xs font-mono text-[#A1A1AA] whitespace-pre-wrap leading-relaxed">
                              {selectedRunbook.body}
                            </pre>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* VIEW 6: COUNTERFACTUAL EDGE-REWIRING TRANSACTIONAL REHEARSAL */}
              {tab === 'rehearse' && (
                <div className="flex flex-col flex-1 h-full">
                  <div className="px-4 py-2.5 border-b border-white/[0.07] bg-[#18191E] flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        id="tx-runbook-select"
                        name="tx-runbook"
                        aria-label="Target drifted runbook"
                        value={txTargetRb}
                        disabled={txActive}
                        onChange={(e) => setTxTargetRb(e.target.value)}
                        className="rounded-md border border-white/[0.09] bg-[#15161B] px-2.5 py-1 text-xs font-mono text-[#F2F3F5] disabled:opacity-50 focus:outline-none focus:border-[#E59A59]"
                      >
                        {vault.seed.nodes.Runbook.filter((r) => r.drift_status === 'DRIFTED').map((r) => (
                          <option key={String(r.name)} value={String(r.name)} className="bg-[#18191E] text-[#F2F3F5]">
                            {String(r.name)}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        onClick={handleBeginRehearsal}
                        disabled={txActive}
                        className="px-3 py-1 rounded-md bg-[#EDEDEF] hover:bg-white disabled:opacity-40 text-xs font-medium text-[#141519] inline-flex items-center gap-1.5 transition-colors duration-150"
                      >
                        <IconPlay size={11} /> Begin transaction &amp; rewire graph
                      </button>

                      <button
                        type="button"
                        onClick={handleRollback}
                        disabled={!txActive}
                        className="px-3 py-1 rounded-md border border-[#E59A59]/40 bg-[#E59A59]/10 hover:bg-[#E59A59]/20 disabled:opacity-40 text-xs font-mono text-[#E59A59] transition-colors duration-150"
                      >
                        db.rollback()
                      </button>

                      <button
                        type="button"
                        onClick={handleCommit}
                        disabled={!txActive}
                        className="px-3 py-1 rounded-md border border-[#3ECF8E]/40 bg-[#3ECF8E]/10 hover:bg-[#3ECF8E]/20 disabled:opacity-40 text-xs font-mono text-[#3ECF8E] transition-colors duration-150"
                      >
                        db.commit()
                      </button>
                    </div>
                  </div>

                  {/* Inline Tx Status Bar */}
                  <div className="border-b border-white/[0.07] bg-[#15161B] grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.07]">
                    <div className="px-4 py-2.5">
                      <div className="text-[11px] text-[#71717A]">Transaction state</div>
                      <div className={`text-xs font-mono font-medium mt-0.5 ${txActive ? 'text-[#E59A59]' : 'text-[#F2F3F5]'}`}>
                        {txActive ? 'OPEN (UNCOMMITTED)' : 'IDLE'}
                      </div>
                    </div>
                    <div className="px-4 py-2.5">
                      <div className="text-[11px] text-[#71717A]">Broken edges on runbook</div>
                      <div className="text-xs font-mono font-medium text-[#F2F3F5] tabular-nums mt-0.5">
                        {healPreview ? `${healPreview.beforeBrokenRefs} -> ${healPreview.duringTxBrokenRefs}` : '2 -> 0'}
                      </div>
                    </div>
                    <div className="px-4 py-2.5">
                      <div className="text-[11px] text-[#71717A]">Drifted runbooks</div>
                      <div className="text-xs font-mono font-medium text-[#F2F3F5] tabular-nums mt-0.5">
                        {txBeforeCount} {'->'} {txCurrentCount}
                      </div>
                    </div>
                    <div className="px-4 py-2.5">
                      <div className="text-[11px] text-[#71717A]">Latest bookmark</div>
                      <div className="text-xs font-mono font-medium text-[#3ECF8E] truncate tabular-nums mt-0.5">
                        {txBookmark ?? 'none (dry-run)'}
                      </div>
                    </div>
                  </div>

                  {/* Unified Patch Diff + Event Log */}
                  <div className="grid lg:grid-cols-[1.2fr_0.8fr] divide-y lg:divide-y-0 lg:divide-x divide-white/[0.07] flex-1">
                    <div className="p-4 bg-[#18191E] space-y-2">
                      <div className="text-xs font-medium text-[#A1A1AA]">
                        Generated Markdown &amp; wikilink patch diff (ADR-0775)
                      </div>
                      {healPreview ? (
                        <div className="rounded-md border border-white/[0.07] bg-[#15161B] p-3 font-mono text-xs space-y-0.5 overflow-x-auto">
                          {healPreview.unifiedDiff.split('\n').map((line, idx) => (
                            <div
                              key={idx}
                              className={
                                line.startsWith('+') && !line.startsWith('+++')
                                  ? 'text-[#3ECF8E] bg-[#3ECF8E]/[0.06] px-1.5 rounded'
                                  : line.startsWith('-') && !line.startsWith('---')
                                    ? 'text-[#F06E6E] bg-[#F06E6E]/[0.06] px-1.5 rounded'
                                    : 'text-[#A1A1AA] px-1.5'
                              }
                            >
                              {line || ' '}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="rounded-md border border-white/[0.07] bg-[#15161B] p-4 text-xs text-[#71717A]">
                          Select a drifted runbook above and click &ldquo;Begin transaction &amp; rewire graph&rdquo; to preview edge rewrites before committing.
                        </div>
                      )}
                    </div>

                    <div className="p-4 bg-[#1B1D23] space-y-2">
                      <div className="text-xs font-medium text-[#A1A1AA]">Transaction journal</div>
                      <div className="rounded-md border border-white/[0.07] bg-[#15161B] p-3 space-y-1.5 font-mono text-[11px] text-[#A1A1AA] tabular-nums">
                        {txLog.length === 0 ? (
                          <div className="text-[#71717A]">No transactions recorded yet in this session.</div>
                        ) : (
                          txLog.map((line, i) => <div key={i}>{line}</div>)
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* VIEW 7: PLANNER-GUARDED CYPHER 25 CONSOLE + PROFILE TREE */}
              {tab === 'cypher' && (
                <div className="flex flex-col flex-1 h-full">
                  <div className="px-4 py-2.5 border-b border-white/[0.07] bg-[#18191E] flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap gap-1.5">
                      {PRESET_QUERIES.map((p) => (
                        <button
                          type="button"
                          key={p.label}
                          onClick={() => {
                            setCypherInput(p.cypher);
                            setConsoleResult(vault.runQuery(p.cypher, undefined, readOnlyGate));
                          }}
                          className="px-2.5 py-1 rounded-md border border-white/[0.08] bg-[#15161B] hover:border-white/20 text-[11px] font-mono text-[#A1A1AA] hover:text-[#F2F3F5] transition-colors duration-150"
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                    <label htmlFor="readonly-gate-checkbox" className="flex items-center gap-2 text-xs font-mono text-[#A1A1AA] cursor-pointer">
                      <input
                        id="readonly-gate-checkbox"
                        name="readonly-gate"
                        type="checkbox"
                        checked={readOnlyGate}
                        onChange={(e) => setReadOnlyGate(e.target.checked)}
                        className="accent-[#3ECF8E]"
                      />
                      Enforce db.classify() read-only gate
                    </label>
                  </div>

                  <div className="p-4 border-b border-white/[0.07] bg-[#15161B] space-y-3">
                    <textarea
                      id="cypher-console-input"
                      name="cypher-console"
                      aria-label="Cypher query input"
                      value={cypherInput}
                      onChange={(e) => setCypherInput(e.target.value)}
                      rows={5}
                      spellCheck={false}
                      className="w-full rounded-md border border-white/[0.08] bg-[#18191E] p-3 font-mono text-xs text-[#3ECF8E] focus:outline-none focus:border-[#E59A59]"
                    />

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setConsoleResult(vault.runQuery(cypherInput, undefined, readOnlyGate))}
                        className="px-3.5 py-1.5 rounded-md bg-[#EDEDEF] hover:bg-white text-xs font-medium text-[#141519] inline-flex items-center gap-1.5 transition-colors duration-150"
                      >
                        <IconPlay size={12} /> Execute Cypher in WASM
                      </button>
                      {consoleResult && (
                        <div className="flex items-center gap-3 text-[11px] font-mono text-[#71717A] tabular-nums">
                          <span>queryType: <strong className="text-[#F2F3F5]">{consoleResult.queryType}</strong></span>
                          <span>parse: {consoleResult.parseMs.toFixed(2)}ms</span>
                          <span>plan: {consoleResult.planMs.toFixed(2)}ms</span>
                          <span>exec: {consoleResult.executeMs.toFixed(2)}ms</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {consoleResult?.plan && <PlanTreeView plan={consoleResult.plan} />}

                  {consoleResult?.error ? (
                    <div className="p-4 bg-[#F06E6E]/10 flex items-start gap-2.5 text-xs font-mono text-[#F06E6E]">
                      <IconAlert size={15} className="shrink-0 mt-0.5" />
                      <span>{consoleResult.error}</span>
                    </div>
                  ) : (
                    consoleResult && (
                      <div className="overflow-x-auto flex-1 bg-[#18191E]">
                        <table className="w-full text-left font-mono text-xs">
                          <thead className="border-b border-white/[0.07] bg-[#15161B] text-[#71717A]">
                            <tr>
                              {consoleResult.columns.map((col) => (
                                <th key={col} className="px-3.5 py-2 font-medium">{col}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-white/[0.05]">
                            {consoleResult.rows.map((row, idx) => (
                              <tr key={idx} className="hover:bg-white/[0.025]">
                                {consoleResult.columns.map((col) => (
                                  <td key={col} className="px-3.5 py-2 text-[#A1A1AA] whitespace-nowrap tabular-nums">
                                    {typeof row[col] === 'object' ? JSON.stringify(row[col]) : String(row[col] ?? '')}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )
                  )}
                </div>
              )}
            </main>
          </div>
        </div>
      </section>

      {!studioExpanded && (
        <LandingSections
          teamsSparedSample={triage?.teamsSparedWakeup ?? 6}
          rootTeamSample={triage?.rootOwnerTeam ?? 'db-sre'}
          onJumpToTab={jumpToStudioTab}
          onExpandStudio={expandStudio}
        />
      )}

      <footer className="relative z-10 border-t border-white/[0.06] bg-[#131417] px-5 sm:px-6 py-4 text-[11px] font-mono text-[#71717A]">
        <div className="max-w-[1240px] mx-auto flex flex-wrap items-center justify-between gap-3">
          <span className="flex items-center gap-1.5 tabular-nums">
            <IconCheck size={13} className="text-[#3ECF8E]" />
            Relate 1.6.0 WASM · 422 nodes · 651 relationships · Dual Markdown vault + opsvault.rl
          </span>
          <div className="flex flex-wrap items-center gap-4">
            <a
              href="https://github.com/Sreejesh06/opsvault/blob/main/JUDGING.md"
              target="_blank"
              rel="noreferrer"
              className="hover:text-[#F2F3F5] transition-colors duration-150"
            >
              Judging guide
            </a>
            <a
              href="https://github.com/Sreejesh06/opsvault/blob/main/docs/ARCHITECTURE.md"
              target="_blank"
              rel="noreferrer"
              className="hover:text-[#F2F3F5] transition-colors duration-150"
            >
              Architecture
            </a>
            <a
              href="https://github.com/Sreejesh06/opsvault/blob/main/docs/EVIDENCE.md"
              target="_blank"
              rel="noreferrer"
              className="hover:text-[#F2F3F5] transition-colors duration-150"
            >
              120-case evidence
            </a>
            <a
              href="https://github.com/Sreejesh06/opsvault/blob/main/docs/DISCLOSURE.md"
              target="_blank"
              rel="noreferrer"
              className="hover:text-[#F2F3F5] transition-colors duration-150"
            >
              Disclosure
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}

export default App;
