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
    const el = document.getElementById('studio');
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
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
      <div className="min-h-screen flex items-center justify-center p-6 bg-[#0A0A0A] text-[#FAFAFA]">
        <div className="max-w-lg surface-card border-[#E40014]/50 p-6">
          <h1 className="text-lg font-medium text-[#FF8A94]">Relate WASM initialization failed</h1>
          <p className="mt-2 text-xs text-[#BEBEBE] font-mono">{bootError}</p>
        </div>
      </div>
    );
  }

  if (!vault) {
    return (
      <div className="min-h-screen relative flex flex-col items-center justify-center gap-4 bg-[#0A0A0A] text-[#FAFAFA] px-6">
        <AtmosphericBackdrop />
        <img
          src="./mascot-sentinel.png"
          alt="OpsVault sentinel loading"
          className="relative z-10 h-20 w-20 object-contain animate-pulse"
        />
        <p className="relative z-10 font-mono text-xs text-[#BEBEBE] tabular-nums">
          Booting @relate/relate-wasm@1.6.0 &amp; indexing 422 SRE nodes in browser...
        </p>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#0A0A0A] text-[#FAFAFA] relative overflow-x-clip">
      <AtmosphericBackdrop />

      {/* Top Sticky Site Navigation */}
      <header className="sticky top-0 z-40 h-16 border-b border-white/[0.06] bg-[#0A0A0A]/80 backdrop-blur-md">
        <div className="max-w-[1216px] mx-auto h-full px-5 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setStudioExpanded(false);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="flex items-center gap-2.5 focus:outline-none"
              aria-label="OpsVault home"
            >
              <OpsVaultWordmark className="h-4 w-auto text-[#FAFAFA]" />
            </button>
            <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] font-mono px-2 py-0.5 rounded bg-white/[0.04] border border-white/[0.08] text-[#BEBEBE] tabular-nums">
              <span className="h-1.5 w-1.5 rounded-full bg-[#00C950]" />
              relate-wasm {vault.bootMs}ms
            </span>
          </div>

          <nav className="hidden md:flex items-center gap-6 text-[13px] text-[#BEBEBE]">
            <button
              type="button"
              onClick={() => jumpToStudioTab('warroom')}
              className="hover:text-[#FAFAFA] transition-colors duration-150"
            >
              War room
            </button>
            <button
              type="button"
              onClick={() => jumpToStudioTab('preflight')}
              className="hover:text-[#FAFAFA] transition-colors duration-150"
            >
              Pre-deploy gate
            </button>
            <button
              type="button"
              onClick={() => jumpToStudioTab('byo')}
              className="hover:text-[#FAFAFA] transition-colors duration-150"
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
              className="hover:text-[#FAFAFA] transition-colors duration-150"
            >
              Benchmark
            </a>
          </nav>

          <div className="flex items-center gap-2.5">
            <a
              href="https://github.com/Sreejesh06/opsvault"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] border border-white/[0.08] bg-white/[0.025] hover:border-white/25 text-xs font-mono text-[#BEBEBE] hover:text-[#FAFAFA] transition-colors duration-150"
            >
              <IconGitHub size={14} />
              <span className="hidden sm:inline">Source</span>
            </a>
            <button
              type="button"
              onClick={() => (studioExpanded ? setStudioExpanded(false) : expandStudio(tab))}
              className="inline-flex items-center gap-1.5 rounded-[4px] bg-[#FAFAFA] hover:bg-[#E5E5E5] px-3 py-1.5 text-[11px] font-mono uppercase tracking-[0.06em] text-[#0A0A0A] transition-colors duration-150"
            >
              {studioExpanded ? 'Overview' : 'Open studio'}
              <IconArrowUpRight size={13} />
            </button>
          </div>
        </div>
      </header>

      {/* Editorial Hero (Shown when not in Full-Screen Studio Mode) */}
      {!studioExpanded && (
        <section className="relative z-10 max-w-[1216px] w-full mx-auto px-5 sm:px-6 pt-10 pb-8">
          <div className="grid lg:grid-cols-[1fr_270px] gap-8 items-center">
            <div className="space-y-5">
              <a
                href="#benchmark"
                className="inline-flex items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.025] hover:border-white/20 px-3.5 py-1 text-xs font-mono text-[#BEBEBE] transition-colors duration-150"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-[#E8804A]" />
                <span className="tabular-nums">
                  Relate 1.6.0 embedded Markdown vault · 95.0% root-cause accuracy
                </span>
                <IconArrowRight size={12} className="text-[#E8804A]" />
              </a>

              <h1 className="display-h1 text-4xl sm:text-6xl lg:text-[66px] text-[#FAFAFA]">
                Collapse alert storms
                <br />
                to one root{' '}
                <span className="font-serif-italic text-[#E8804A] font-normal">commit.</span>
              </h1>

              <p className="text-base sm:text-lg text-[#BEBEBE] max-w-[56ch] leading-relaxed">
                Zero-server SRE causal graph and drifted-runbook quarantine running directly in your browser via WebAssembly, CLI, and 9-tool MCP.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => expandStudio('warroom')}
                  className="inline-flex items-center gap-2 rounded-[4px] bg-[#FAFAFA] hover:bg-[#E5E5E5] px-4 py-2 text-xs font-mono uppercase tracking-[0.06em] text-[#0A0A0A] transition-colors duration-150"
                >
                  Open full studio <IconArrowUpRight size={13} />
                </button>
                <button
                  type="button"
                  onClick={() => jumpToStudioTab('preflight')}
                  className="inline-flex items-center gap-2 rounded-[4px] border border-white/[0.12] bg-[#121212] hover:border-white/25 px-4 py-2 text-xs font-mono text-[#FAFAFA] transition-colors duration-150"
                >
                  Simulate pre-deploy blast
                </button>
                <button
                  type="button"
                  onClick={() => jumpToStudioTab('byo')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-mono text-[#BEBEBE] hover:text-[#E8804A] transition-colors duration-150"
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

      {/* Main 2-Pane Embedded Desktop Studio Shell */}
      <section
        id="studio"
        className={`relative z-10 w-full mx-auto px-4 sm:px-6 ${
          studioExpanded ? 'max-w-[1380px] py-5 flex-1' : 'max-w-[1216px] pb-20'
        }`}
      >
        <div className="surface-window overflow-hidden">
          {/* Desktop App Titlebar Chrome */}
          <div className="h-9 border-b border-white/[0.08] bg-[#111111] px-3.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileNavOpen((v) => !v)}
                aria-label="Toggle studio workspace navigation"
                aria-expanded={mobileNavOpen}
                className="lg:hidden p-1 rounded hover:bg-white/[0.08] text-[#BEBEBE]"
              >
                <IconMenu size={15} />
              </button>
              <div className="hidden sm:flex items-center gap-1.5" aria-hidden="true">
                <span className="h-2.5 w-2.5 rounded-full bg-white/15" />
                <span className="h-2.5 w-2.5 rounded-full bg-white/15" />
                <span className="h-2.5 w-2.5 rounded-full bg-white/15" />
              </div>
              <span className="text-[11px] font-mono text-[#737373] truncate">
                opsvault / <strong className="text-[#FAFAFA] font-normal">{activeNavItem?.label ?? tab}</strong>
              </span>
            </div>

            <div className="flex items-center gap-2.5">
              <span className="hidden md:inline text-[11px] font-mono text-[#737373] tabular-nums">
                422 nodes · 651 relationships · @relate/relate-wasm
              </span>
              <button
                type="button"
                onClick={() => setStudioExpanded((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-[5px] border border-white/[0.09] bg-white/[0.04] hover:bg-white/[0.08] px-2.5 py-0.5 text-[11px] font-mono text-[#BEBEBE] hover:text-[#FAFAFA] transition-colors duration-150"
              >
                <IconExpand size={12} />
                {studioExpanded ? 'Back to overview' : 'Expand'}
              </button>
            </div>
          </div>

          <div className="flex flex-col lg:flex-row min-h-[620px]">
            {/* Left Workspace Sidebar */}
            <aside
              className={`${
                mobileNavOpen ? 'flex' : 'hidden'
              } lg:flex lg:w-[236px] shrink-0 flex-col justify-between bg-[#121212] border-b lg:border-b-0 lg:border-r border-white/[0.07] p-3 gap-4`}
            >
              <nav aria-label="Studio tools" className="space-y-4">
                {NAV_GROUPS.map((group) => (
                  <div key={group.groupLabel} className="space-y-1">
                    <div className="kicker-mono px-2 pb-1">{group.groupLabel}</div>
                    {group.items.map((item) => {
                      const active = tab === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => selectTab(item.id)}
                          aria-current={active ? 'page' : undefined}
                          className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-[7px] text-xs font-normal transition-colors duration-150 ${
                            active
                              ? 'bg-white/[0.10] text-[#FAFAFA] shadow-[inset_2px_0_0_#E8804A]'
                              : 'text-[#BEBEBE] hover:bg-white/[0.05] hover:text-[#FAFAFA]'
                          }`}
                        >
                          <span className="flex items-center gap-2 truncate">
                            <span className={active ? 'text-[#E8804A]' : 'text-[#737373]'}>
                              {renderTabIcon(item.id)}
                            </span>
                            <span className="truncate">{item.label}</span>
                          </span>
                          {item.badge && (
                            <span className="text-[9.5px] font-mono px-1.5 py-0.5 rounded bg-white/[0.06] text-[#737373]">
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

            {/* Right Primary Operational Workspace */}
            <main className="flex-1 bg-[#0D0D0D] p-4 sm:p-5 min-w-0 space-y-4">
              {/* VIEW 1: ALERT-STORM WAR ROOM */}
              {tab === 'warroom' && triage && (
                <div className="space-y-4">
                  <div className="surface-card p-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-3 min-w-0 flex-1">
                      <label htmlFor="storm-window-select" className="kicker-mono text-[#737373] shrink-0">
                        Storm window
                      </label>
                      <select
                        id="storm-window-select"
                        name="storm-window"
                        value={selectedStorm}
                        onChange={(e) => setSelectedStorm(e.target.value)}
                        className="flex-1 min-w-[220px] max-w-xl surface-inset px-3 py-1.5 text-xs text-[#FAFAFA] font-mono focus:outline-none focus:border-[#E8804A]"
                      >
                        {vault.seed.storms.map((s) => (
                          <option key={s.window_id} value={s.window_id} className="bg-[#121212] text-[#FAFAFA]">
                            {s.window_id} — {s.title}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          vault.injectAlert(selectedStorm, 'web-storefront', 'Synthetic edge 504 surge from upstream timeout');
                          setTriage(vault.triageStorm(selectedStorm));
                        }}
                        className="px-3 py-1.5 rounded-[6px] border border-[#D25611]/45 bg-[#D25611]/12 hover:bg-[#D25611]/20 text-[#E8804A] text-xs font-mono transition-colors duration-150"
                      >
                        + Inject downstream alert
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowCypherDrawer((v) => !v)}
                        className="px-3 py-1.5 rounded-[6px] border border-white/10 bg-[#0B0B0B] text-[#BEBEBE] text-xs font-mono hover:border-white/25 transition-colors duration-150"
                      >
                        {showCypherDrawer ? 'Hide Cypher' : 'View executed Cypher'}
                      </button>
                    </div>
                  </div>

                  {showCypherDrawer && (
                    <div className="grid md:grid-cols-2 gap-3">
                      <div className="surface-inset p-3">
                        <div className="kicker-mono text-[#00C950] mb-1.5">1. Cypher 25 causal collapse (-&gt;*)</div>
                        <pre className="text-[11px] font-mono text-[#BEBEBE] overflow-x-auto whitespace-pre-wrap">{triage.causalCypher}</pre>
                      </div>
                      <div className="surface-inset p-3">
                        <div className="kicker-mono text-[#00C950] mb-1.5">2. Pre-filtered VECTOR INDEX SEARCH</div>
                        <pre className="text-[11px] font-mono text-[#BEBEBE] overflow-x-auto whitespace-pre-wrap">{triage.searchCypher}</pre>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                    <div className="surface-card p-3.5">
                      <div className="kicker-mono text-[#737373]">Attributed root cause</div>
                      <div className="mt-1 text-[15px] font-mono font-medium text-[#00C950] truncate">{triage.rootService}</div>
                      <div className="mt-0.5 flex items-center gap-1 text-[11px] text-[#737373] font-mono truncate">
                        <IconCommit size={12} className="text-[#E8804A] shrink-0" /> {triage.commitSha} · {triage.commitAuthor}
                      </div>
                    </div>
                    <div className="surface-card p-3.5">
                      <div className="kicker-mono text-[#737373]">Storm collapse</div>
                      <div className="mt-1 text-[15px] font-mono font-medium text-[#FAFAFA] tabular-nums">
                        {triage.explainedServices.length} / {triage.alertedServices.length} services
                      </div>
                      <div className="mt-0.5 text-[11px] text-[#737373] font-mono tabular-nums">
                        {triage.totalAlerts} coalesced ({Math.round(triage.stormCoverage * 100)}%)
                      </div>
                    </div>
                    <div className="surface-card border-[#D25611]/35 bg-[#D25611]/[0.06] p-3.5">
                      <div className="kicker-mono">On-call sleep ledger</div>
                      <div className="mt-1 text-[15px] font-mono font-medium text-[#FAFAFA] tabular-nums">
                        {triage.teamsSparedWakeup} Teams Spared a 3 AM Page
                      </div>
                      <div className="mt-0.5 text-[11px] text-[#BEBEBE] font-mono truncate tabular-nums">
                        Paged: {triage.rootOwnerTeam} (avoided {triage.teamsAlerted.length}-team broadcast)
                      </div>
                    </div>
                    <div className="surface-card p-3.5">
                      <div className="kicker-mono text-[#737373]">WASM latency</div>
                      <div className="mt-1 text-[15px] font-mono font-medium text-[#FAFAFA] tabular-nums">{triage.elapsedMs} ms</div>
                      <div className="mt-0.5 text-[11px] text-[#737373] font-mono">Client-side Relate</div>
                    </div>
                    <div className="surface-card p-3.5">
                      <div className="kicker-mono text-[#737373]">Drift quarantine</div>
                      <div className="mt-1 text-[15px] font-mono font-medium text-[#00C950]">
                        {triage.naiveRagTrap?.driftStatus === 'DRIFTED' ? 'TRAP BLOCKED' : 'CLEAR'}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[#737373] font-mono truncate">
                        {triage.commitMessage}
                      </div>
                    </div>
                  </div>

                  <OutageReplayBar
                    triage={triage}
                    activeWaveStep={activeWaveStep}
                    onChangeWaveStep={setActiveWaveStep}
                  />

                  <TopologyGraph
                    services={serviceNodes}
                    edges={serviceEdges}
                    alertedServices={triage.alertedServices}
                    rootService={triage.rootService}
                    selectedService={selectedService}
                    onSelectService={(svc) => setSelectedService(svc)}
                    waveServices={activeWaveServices}
                    replayPhase={activeWaveStep}
                  />

                  {serviceDetail && (
                    <ServiceInspector
                      detail={serviceDetail}
                      onClose={() => setSelectedService(null)}
                      onSelectService={(svc) => setSelectedService(svc)}
                    />
                  )}

                  <div className="grid md:grid-cols-2 gap-3.5">
                    <div className="surface-card border-[#E40014]/35 bg-[#E40014]/[0.06] p-4 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 text-xs font-mono font-medium text-[#FF8A94]">
                          <IconAlert size={14} /> Unfiltered flat vector RAG (poison trap)
                        </span>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#E40014]/20 text-[#FF8A94]">
                          {triage.naiveRagTrap?.driftStatus ?? 'DRIFTED'}
                        </span>
                      </div>
                      <div className="font-mono text-sm text-[#FAFAFA]">{triage.naiveRagTrap?.runbook}</div>
                      <p className="text-xs text-[#BEBEBE]">{triage.naiveRagTrap?.title}</p>
                      <div className="text-[11px] font-mono text-[#FF8A94]/85 tabular-nums">
                        Cosine score: {triage.naiveRagTrap?.vecScore} · Matches stale keywords and misses upstream topology.
                      </div>
                    </div>

                    <div className="surface-card border-[#00C950]/35 bg-[#00C950]/[0.06] p-4 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 text-xs font-mono font-medium text-[#00C950]">
                          <IconCheck size={14} /> OpsVault (pre-filtered vector + graph)
                        </span>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#00C950]/20 text-[#00C950]">
                          VERIFIED
                        </span>
                      </div>
                      <div className="font-mono text-sm text-[#FAFAFA]">{triage.recommendedRunbook?.runbook}</div>
                      <p className="text-xs text-[#BEBEBE]">{triage.recommendedRunbook?.title}</p>
                      <div className="text-[11px] font-mono text-[#00C950]/90 tabular-nums">
                        Combined score: {triage.recommendedRunbook?.combinedScore} (vector={triage.recommendedRunbook?.vecScore} + topology_bonus={triage.recommendedRunbook?.topoBonus})
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {tab === 'preflight' && <PreflightSimulatorView vault={vault} services={serviceNodes} />}

              {tab === 'byo' && <ByoStackSandbox />}

              {tab === 'ingest' && <PayloadIngestorView vault={vault} />}

              {/* VIEW 5: RUNBOOK DRIFT & MARKDOWN VAULT */}
              {tab === 'drift' && (
                <div className="grid md:grid-cols-12 gap-4">
                  <div className="md:col-span-5 surface-card p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-medium text-[#FAFAFA] tabular-nums">
                        Runbooks ({runbookRows.length})
                      </h2>
                      <div className="flex gap-1">
                        {(['DRIFTED', 'VERIFIED', 'ALL'] as const).map((f) => (
                          <button
                            type="button"
                            key={f}
                            onClick={() => setDriftFilter(f)}
                            className={`px-2 py-1 rounded-[5px] text-[10.5px] font-mono transition-colors duration-150 ${
                              driftFilter === f
                                ? 'bg-white/[0.12] text-[#FAFAFA]'
                                : 'text-[#737373] hover:text-[#BEBEBE]'
                            }`}
                          >
                            {f}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="space-y-1.5 max-h-[520px] overflow-y-auto pr-1">
                      {runbookRows.map((row) => (
                        <button
                          type="button"
                          key={row.runbook}
                          onClick={() => setSelectedRunbook(row)}
                          className={`w-full text-left rounded-[7px] border p-2.5 transition-colors duration-150 ${
                            selectedRunbook?.runbook === row.runbook
                              ? 'border-[#E8804A]/60 bg-white/[0.06]'
                              : 'border-white/[0.07] bg-[#0B0B0B] hover:border-white/20'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-xs text-[#FAFAFA] truncate">{row.runbook}</span>
                            <span
                              className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                                row.drift_status === 'DRIFTED'
                                  ? 'bg-[#E40014]/20 text-[#FF8A94]'
                                  : 'bg-[#00C950]/15 text-[#00C950]'
                              }`}
                            >
                              {row.drift_status}
                            </span>
                          </div>
                          <div className="mt-1 text-[11px] font-mono text-[#737373]">{row.service}</div>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="md:col-span-7 surface-card p-5 space-y-4">
                    {selectedRunbook && (
                      <>
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <h3 className="text-[15px] font-medium text-[#FAFAFA]">{selectedRunbook.title}</h3>
                            <div className="mt-1 text-xs font-mono text-[#737373]">
                              vault/Runbook/{selectedRunbook.runbook}.md · guards{' '}
                              <span className="text-[#BEBEBE]">{selectedRunbook.service}</span>
                            </div>
                          </div>
                          <span
                            className={`text-[11px] font-mono px-2.5 py-1 rounded shrink-0 ${
                              selectedRunbook.drift_status === 'DRIFTED'
                                ? 'bg-[#E40014]/15 text-[#FF8A94] border border-[#E40014]/30'
                                : 'bg-[#00C950]/12 text-[#00C950] border border-[#00C950]/30'
                            }`}
                          >
                            {selectedRunbook.drift_status}
                          </span>
                        </div>

                        {selectedRunbook.drift_status === 'DRIFTED' && (
                          <div className="rounded-lg border border-[#D25611]/40 bg-[#D25611]/10 p-3 font-mono text-xs text-[#E8804A] space-y-1">
                            <div>
                              ::error file=vault/Runbook/{selectedRunbook.runbook}.md,line=1:: `
                              {selectedRunbook.broken_symbol}` invalidated by commit `{selectedRunbook.commit_sha}`
                              {selectedRunbook.replacement ? ` -> use \`${selectedRunbook.replacement}\`` : ''}
                            </div>
                          </div>
                        )}

                        <div>
                          <div className="kicker-mono text-[#737373] mb-1.5">Markdown vault note body</div>
                          <pre className="surface-inset p-3.5 text-xs font-mono text-[#BEBEBE] whitespace-pre-wrap">
                            {selectedRunbook.body}
                          </pre>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* VIEW 6: COUNTERFACTUAL EDGE-REWIRING TRANSACTIONAL REHEARSAL */}
              {tab === 'rehearse' && (
                <div className="surface-card p-5 space-y-4">
                  <div>
                    <div className="kicker-mono mb-1">Explicit Relate transaction · ADR-0775</div>
                    <h2 className="text-[15px] font-medium text-[#FAFAFA]">
                      Counterfactual edge-rewiring rehearsal
                    </h2>
                    <p className="text-xs text-[#737373] mt-1 max-w-[68ch]">
                      Opens a Relate WASM transaction (<code className="text-[#BEBEBE]">db.begin()</code>), rewires broken <code className="text-[#BEBEBE]">REFERENCES_VAR</code> &amp; <code className="text-[#BEBEBE]">REFERENCES_PATH</code> edges to active replacements, verifies broken edge count drops to <code className="text-[#00C950]">0</code>, and lets you <code className="text-[#E8804A]">rollback()</code> or <code className="text-[#00C950]">commit()</code> with a WAL bookmark.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <select
                      id="tx-runbook-select"
                      name="tx-runbook"
                      aria-label="Target drifted runbook"
                      value={txTargetRb}
                      disabled={txActive}
                      onChange={(e) => setTxTargetRb(e.target.value)}
                      className="surface-inset px-3 py-1.5 text-xs font-mono text-[#FAFAFA] disabled:opacity-50 focus:outline-none focus:border-[#E8804A]"
                    >
                      {vault.seed.nodes.Runbook.filter((r) => r.drift_status === 'DRIFTED').map((r) => (
                        <option key={String(r.name)} value={String(r.name)} className="bg-[#121212] text-[#FAFAFA]">
                          {String(r.name)}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      onClick={handleBeginRehearsal}
                      disabled={txActive}
                      className="px-3.5 py-1.5 rounded-[6px] bg-[#FAFAFA] hover:bg-[#E5E5E5] disabled:opacity-40 text-xs font-mono text-[#0A0A0A] inline-flex items-center gap-1.5 transition-colors duration-150"
                    >
                      <IconPlay size={12} /> Begin transaction &amp; rewire graph
                    </button>

                    <button
                      type="button"
                      onClick={handleRollback}
                      disabled={!txActive}
                      className="px-3.5 py-1.5 rounded-[6px] border border-[#D25611]/45 bg-[#D25611]/12 hover:bg-[#D25611]/20 disabled:opacity-40 text-xs font-mono text-[#E8804A] transition-colors duration-150"
                    >
                      db.rollback()
                    </button>

                    <button
                      type="button"
                      onClick={handleCommit}
                      disabled={!txActive}
                      className="px-3.5 py-1.5 rounded-[6px] border border-[#00C950]/45 bg-[#00C950]/12 hover:bg-[#00C950]/20 disabled:opacity-40 text-xs font-mono text-[#00C950] transition-colors duration-150"
                    >
                      db.commit()
                    </button>
                  </div>

                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <div className="surface-inset p-3">
                      <div className="kicker-mono text-[#737373]">Transaction state</div>
                      <div className={`mt-1 text-sm font-mono font-medium ${txActive ? 'text-[#E8804A]' : 'text-[#FAFAFA]'}`}>
                        {txActive ? 'OPEN (UNCOMMITTED)' : 'IDLE'}
                      </div>
                    </div>
                    <div className="surface-inset p-3">
                      <div className="kicker-mono text-[#737373]">Broken edges on runbook</div>
                      <div className="mt-1 text-sm font-mono font-medium text-[#FAFAFA] tabular-nums">
                        {healPreview ? `${healPreview.beforeBrokenRefs} -> ${healPreview.duringTxBrokenRefs}` : '2 -> 0'}
                      </div>
                    </div>
                    <div className="surface-inset p-3">
                      <div className="kicker-mono text-[#737373]">Drifted runbooks</div>
                      <div className="mt-1 text-sm font-mono font-medium text-[#FAFAFA] tabular-nums">
                        {txBeforeCount} {'->'} {txCurrentCount}
                      </div>
                    </div>
                    <div className="surface-inset p-3">
                      <div className="kicker-mono text-[#737373]">Latest commit bookmark</div>
                      <div className="mt-1 text-sm font-mono font-medium text-[#00C950] truncate tabular-nums">
                        {txBookmark ?? 'none (dry-run)'}
                      </div>
                    </div>
                  </div>

                  {healPreview && (
                    <div className="surface-inset p-3 space-y-1.5">
                      <div className="kicker-mono text-[#00C950]">Generated Markdown &amp; wikilink patch diff</div>
                      <pre className="text-xs font-mono text-[#BEBEBE] whitespace-pre-wrap">{healPreview.unifiedDiff}</pre>
                    </div>
                  )}

                  <div className="surface-inset p-3 space-y-1 font-mono text-xs text-[#BEBEBE] tabular-nums">
                    {txLog.length === 0 ? (
                      <div className="text-[#737373]">
                        Select a drifted runbook and click "Begin transaction &amp; rewire graph" to trace live edge rewiring.
                      </div>
                    ) : (
                      txLog.map((line, i) => <div key={i}>{line}</div>)
                    )}
                  </div>
                </div>
              )}

              {/* VIEW 7: PLANNER-GUARDED CYPHER 25 CONSOLE + PROFILE TREE */}
              {tab === 'cypher' && (
                <div className="space-y-4">
                  <div className="surface-card p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap gap-1.5">
                        {PRESET_QUERIES.map((p) => (
                          <button
                            type="button"
                            key={p.label}
                            onClick={() => {
                              setCypherInput(p.cypher);
                              setConsoleResult(vault.runQuery(p.cypher, undefined, readOnlyGate));
                            }}
                            className="px-2.5 py-1 rounded-[6px] border border-white/[0.08] bg-[#0B0B0B] text-[11px] font-mono text-[#BEBEBE] hover:border-[#E8804A]/60 hover:text-[#FAFAFA] transition-colors duration-150"
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>
                      <label htmlFor="readonly-gate-checkbox" className="flex items-center gap-2 text-xs font-mono text-[#BEBEBE] cursor-pointer">
                        <input
                          id="readonly-gate-checkbox"
                          name="readonly-gate"
                          type="checkbox"
                          checked={readOnlyGate}
                          onChange={(e) => setReadOnlyGate(e.target.checked)}
                          className="accent-[#00C950]"
                        />
                        Enforce db.classify() read-only gate
                      </label>
                    </div>

                    <textarea
                      id="cypher-console-input"
                      name="cypher-console"
                      aria-label="Cypher query input"
                      value={cypherInput}
                      onChange={(e) => setCypherInput(e.target.value)}
                      rows={5}
                      spellCheck={false}
                      className="w-full surface-inset p-3 font-mono text-xs text-[#00C950] focus:outline-none focus:border-[#E8804A]"
                    />

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setConsoleResult(vault.runQuery(cypherInput, undefined, readOnlyGate))}
                        className="px-4 py-1.5 rounded-[6px] bg-[#FAFAFA] hover:bg-[#E5E5E5] text-xs font-mono text-[#0A0A0A] inline-flex items-center gap-1.5 transition-colors duration-150"
                      >
                        <IconPlay size={12} /> Execute Cypher in WASM
                      </button>
                      {consoleResult && (
                        <div className="flex items-center gap-3 text-[11px] font-mono text-[#737373] tabular-nums">
                          <span>queryType: <strong className="text-[#FAFAFA]">{consoleResult.queryType}</strong></span>
                          <span>parse: {consoleResult.parseMs.toFixed(2)}ms</span>
                          <span>plan: {consoleResult.planMs.toFixed(2)}ms</span>
                          <span>exec: {consoleResult.executeMs.toFixed(2)}ms</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {consoleResult?.plan && <PlanTreeView plan={consoleResult.plan} />}

                  {consoleResult?.error ? (
                    <div className="surface-card border-[#E40014]/45 bg-[#E40014]/12 p-4 flex items-start gap-2.5 text-xs font-mono text-[#FF8A94]">
                      <IconAlert size={15} className="shrink-0 mt-0.5" />
                      <span>{consoleResult.error}</span>
                    </div>
                  ) : (
                    consoleResult && (
                      <div className="surface-card overflow-x-auto">
                        <table className="w-full text-left font-mono text-xs">
                          <thead className="border-b border-white/[0.08] bg-[#121212] text-[#737373]">
                            <tr>
                              {consoleResult.columns.map((col) => (
                                <th key={col} className="px-3 py-2 font-medium">{col}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-white/[0.06]">
                            {consoleResult.rows.map((row, idx) => (
                              <tr key={idx} className="hover:bg-white/[0.03]">
                                {consoleResult.columns.map((col) => (
                                  <td key={col} className="px-3 py-2 text-[#BEBEBE] whitespace-nowrap tabular-nums">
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

      <footer className="relative z-10 border-t border-white/[0.06] bg-[#0A0A0A] px-5 sm:px-6 py-4 text-[11px] font-mono text-[#737373]">
        <div className="max-w-[1216px] mx-auto flex flex-wrap items-center justify-between gap-3">
          <span className="flex items-center gap-1.5 tabular-nums">
            <IconCheck size={13} className="text-[#00C950]" />
            Relate 1.6.0 WASM · 422 nodes · 651 relationships · Dual Markdown vault + opsvault.rl
          </span>
          <div className="flex flex-wrap items-center gap-4">
            <a
              href="https://github.com/Sreejesh06/opsvault/blob/main/JUDGING.md"
              target="_blank"
              rel="noreferrer"
              className="hover:text-[#FAFAFA] transition-colors duration-150"
            >
              Judging guide
            </a>
            <a
              href="https://github.com/Sreejesh06/opsvault/blob/main/docs/ARCHITECTURE.md"
              target="_blank"
              rel="noreferrer"
              className="hover:text-[#FAFAFA] transition-colors duration-150"
            >
              Architecture
            </a>
            <a
              href="https://github.com/Sreejesh06/opsvault/blob/main/docs/EVIDENCE.md"
              target="_blank"
              rel="noreferrer"
              className="hover:text-[#FAFAFA] transition-colors duration-150"
            >
              120-case evidence
            </a>
            <a
              href="https://github.com/Sreejesh06/opsvault/blob/main/docs/DISCLOSURE.md"
              target="_blank"
              rel="noreferrer"
              className="hover:text-[#FAFAFA] transition-colors duration-150"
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
