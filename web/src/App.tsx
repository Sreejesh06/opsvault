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

function renderTabIcon(id: StudioTabId) {
  switch (id) {
    case 'warroom':
      return <IconGraph size={15} />;
    case 'preflight':
      return <IconRadar size={15} />;
    case 'byo':
      return <IconLayers size={15} />;
    case 'ingest':
      return <IconIngest size={15} />;
    case 'drift':
      return <IconBook size={15} />;
    case 'rehearse':
      return <IconRollback size={15} />;
    case 'cypher':
      return <IconTerminal size={15} />;
  }
}

export function App() {
  const [vault, setVault] = useState<BrowserOpsVault | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [tab, setTab] = useState<StudioTabId>('warroom');
  const [studioExpanded, setStudioExpanded] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // View 1: Incident Triage + Service Inspector
  const [selectedStorm, setSelectedStorm] = useState('storm-01');
  const [triage, setTriage] = useState<StormTriageResult | null>(null);
  const [activeWaveStep, setActiveWaveStep] = useState<number | null>(null);
  const [showCypherDrawer, setShowCypherDrawer] = useState(false);
  const [selectedService, setSelectedService] = useState<string | null>(null);
  const [serviceDetail, setServiceDetail] = useState<ServiceDetail | null>(null);

  // View 2: Runbook Health
  const [driftFilter, setDriftFilter] = useState<'ALL' | 'DRIFTED' | 'VERIFIED'>('DRIFTED');
  const [selectedRunbook, setSelectedRunbook] = useState<DriftRow | null>(null);
  const [driftTick, setDriftTick] = useState(0);

  // View 3: Auto-fix Preview (begin / commit / rollback)
  const [txActive, setTxActive] = useState(false);
  const [txTargetRb, setTxTargetRb] = useState('rb-pgbouncer-pool-saturation-legacy');
  const [txBeforeCount, setTxBeforeCount] = useState<number>(16);
  const [txCurrentCount, setTxCurrentCount] = useState<number>(16);
  const [healPreview, setHealPreview] = useState<HealPreview | null>(null);
  const [txLog, setTxLog] = useState<string[]>([]);
  const [txBookmark, setTxBookmark] = useState<string | null>(null);

  // View 4: Graph Query Console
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
      `[db.begin()] Snapshot pinned. Stale=${before}, broken refs on ${txTargetRb}=${plan.beforeBrokenRefs}`,
      `[EDGE REWIRE] Updated ${plan.varReplacements.length} env var + ${plan.pathReplacements.length} file refs -> broken=${brokenDuring}, stale=${duringDrifted}`,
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
      `[db.rollback()] Discarded preview cleanly. Stale=${after}, broken=${afterBroken}.`,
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
      `[db.commit()] Applied fix to local graph. Bookmark=${bookmark}, stale=${after}, broken=${afterBroken}.`,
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

  function openRunbookInHealth(runbookSlug: string) {
    setDriftFilter('ALL');
    setTab('drift');
    window.setTimeout(() => {
      if (!vault) return;
      const res = vault.runQuery(
        `MATCH (r:Runbook {name: $rb})-[:GUARDS]->(s:Service)
         OPTIONAL MATCH (r)-[:REFERENCES_VAR]->(v:ConfigVar)
         OPTIONAL MATCH (c:Commit)-[:CHANGED_VAR]->(v)
         RETURN r.name AS runbook, r.title AS title, s.name AS service,
                r.drift_status AS drift_status, r.body AS body,
                coalesce(v.name, '') AS broken_symbol,
                coalesce(v.replaced_by, '') AS replacement,
                coalesce(c.sha, 'HEAD') AS commit_sha`,
        { rb: runbookSlug },
      );
      const r = res.rows[0];
      if (r) {
        setSelectedRunbook({
          runbook: String(r.runbook),
          title: String(r.title),
          service: String(r.service),
          drift_status: String(r.drift_status),
          body: String(r.body),
          broken_symbol: String(r.broken_symbol),
          replacement: String(r.replacement),
          commit_sha: String(r.commit_sha),
        });
      }
    }, 0);
  }

  const navGroups: Array<{
    groupLabel: string;
    items: Array<{ id: StudioTabId; label: string; badge?: string; badgeTone?: 'amber' | 'neutral' }>;
  }> = [
    {
      groupLabel: 'Respond',
      items: [
        { id: 'warroom', label: 'Incident triage', badge: String(vault?.seed.storms.length ?? 10), badgeTone: 'neutral' },
        { id: 'ingest', label: 'Alert & trace intake' },
      ],
    },
    {
      groupLabel: 'Prevent',
      items: [
        { id: 'preflight', label: 'Pre-deploy check' },
        { id: 'drift', label: 'Runbook health', badge: `${txCurrentCount} stale`, badgeTone: 'amber' },
        { id: 'rehearse', label: 'Auto-fix preview' },
      ],
    },
    {
      groupLabel: 'Workspace',
      items: [
        { id: 'byo', label: 'Import your stack' },
        { id: 'cypher', label: 'Graph query' },
      ],
    },
  ];

  const activeNavItem = navGroups.flatMap((g) => g.items).find((i) => i.id === tab);

  if (bootError) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-[#131417] text-[#F4F4F6]">
        <div className="max-w-lg surface-card border-[#F06E6E]/45 p-6">
          <h1 className="text-lg font-semibold text-[#F06E6E]">WebAssembly database failed to load</h1>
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
          alt="OpsVault sentinel loading"
          className="relative z-10 h-20 w-20 object-contain animate-pulse"
        />
        <p className="relative z-10 text-xs font-medium text-[#A1A1AA] tabular-nums">
          Loading Relate 1.6 WebAssembly and indexing 422 service nodes...
        </p>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#131417] text-[#F4F4F6] relative overflow-x-clip">
      <AtmosphericBackdrop />

      {/* Top Sticky Navigation */}
      <header className="sticky top-0 z-40 h-14 border-b border-white/[0.06] bg-[#131417]/88 backdrop-blur-md">
        <div className="max-w-[1240px] mx-auto h-full px-5 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setStudioExpanded(false);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="flex items-center focus:outline-none"
              aria-label="OpsVault home"
            >
              <OpsVaultWordmark />
            </button>
            <span className="hidden sm:inline-flex items-center gap-1.5 text-[11.5px] px-2.5 py-0.5 rounded-full bg-white/[0.04] border border-white/[0.08] text-[#A1A1AA] tabular-nums">
              <span className="h-1.5 w-1.5 rounded-full bg-[#3ECF8E]" />
              Local WASM · {vault.bootMs} ms
            </span>
          </div>

          <nav className="hidden md:flex items-center gap-6 text-[13px] font-medium text-[#A1A1AA]">
            <button
              type="button"
              onClick={() => jumpToStudioTab('warroom')}
              className="hover:text-[#F4F4F6] transition-colors duration-150"
            >
              Incident triage
            </button>
            <button
              type="button"
              onClick={() => jumpToStudioTab('preflight')}
              className="hover:text-[#F4F4F6] transition-colors duration-150"
            >
              Pre-deploy check
            </button>
            <button
              type="button"
              onClick={() => jumpToStudioTab('byo')}
              className="hover:text-[#F4F4F6] transition-colors duration-150"
            >
              Import stack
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
              className="hover:text-[#F4F4F6] transition-colors duration-150"
            >
              Benchmarks
            </a>
          </nav>

          <div className="flex items-center gap-2">
            <a
              href="https://github.com/Sreejesh06/opsvault"
              target="_blank"
              rel="noreferrer"
              className="btn-press inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-white/[0.09] bg-[#18191E] hover:border-white/25 text-[12px] font-medium text-[#A1A1AA] hover:text-[#F4F4F6]"
            >
              <IconGitHub size={14} />
              <span className="hidden sm:inline">Source</span>
            </a>
            <button
              type="button"
              onClick={() => (studioExpanded ? setStudioExpanded(false) : expandStudio(tab))}
              className="btn-press inline-flex items-center gap-1.5 rounded-md bg-[#F4F4F6] hover:bg-white px-3 py-1.5 text-[12.5px] font-medium text-[#131417] whitespace-nowrap shrink-0"
            >
              {studioExpanded ? 'Overview' : 'Open studio'}
              <IconArrowUpRight size={13} />
            </button>
          </div>
        </div>
      </header>

      {/* Editorial Hero */}
      {!studioExpanded && (
        <section className="relative z-10 max-w-[1240px] w-full mx-auto px-5 sm:px-6 pt-10 pb-8">
          <div className="grid lg:grid-cols-[1.15fr_0.85fr] gap-8 items-center">
            <div className="space-y-4">
              <a
                href="#benchmark"
                className="btn-press inline-flex items-center gap-2 rounded-full border border-white/[0.09] bg-[#18191E] hover:border-white/20 px-3.5 py-1 text-[12px] text-[#D4D4D8]"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-[#3ECF8E]" />
                <span className="tabular-nums">
                  Powered by Relate 1.6 WebAssembly · 95% root-cause accuracy across 120 incidents
                </span>
                <IconArrowRight size={12} className="text-[#E59A59]" />
              </a>

              <h1 className="display-h1 text-4xl sm:text-5xl lg:text-[56px] text-[#F4F4F6]">
                Find the one deploy behind fifty firing alerts.
              </h1>

              <p className="text-[16px] sm:text-[17px] text-[#A1A1AA] max-w-[56ch] leading-relaxed">
                OpsVault connects your service dependencies, recent deploys, and Markdown runbooks in one embedded graph. Page the team that owns the break, mute downstream noise, and filter out stale runbooks automatically.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => expandStudio('warroom')}
                  className="btn-press inline-flex items-center gap-2 rounded-md bg-[#F4F4F6] hover:bg-white px-4 py-2 text-[13px] font-medium text-[#131417]"
                >
                  Open incident studio <IconArrowUpRight size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => jumpToStudioTab('preflight')}
                  className="btn-press inline-flex items-center gap-2 rounded-md border border-white/[0.12] bg-[#18191E] hover:border-white/25 px-4 py-2 text-[13px] font-medium text-[#F4F4F6]"
                >
                  Run pre-deploy check
                </button>
                <button
                  type="button"
                  onClick={() => jumpToStudioTab('byo')}
                  className="btn-press inline-flex items-center gap-1.5 px-2.5 py-2 text-[13px] font-medium text-[#A1A1AA] hover:text-[#E59A59]"
                >
                  Test your Docker Compose →
                </button>
              </div>
            </div>

            {/* Right Hero Visual SaaS Preview Card */}
            <div className="hidden lg:block">
              <div className="surface-window p-5 space-y-4 relative overflow-hidden">
                <div
                  className="pointer-events-none absolute inset-x-0 top-0 h-32 opacity-80"
                  style={{
                    background:
                      'radial-gradient(circle at 75% 15%, rgba(62, 207, 142, 0.12), rgba(229, 154, 89, 0.08) 45%, rgba(24, 25, 30, 0) 75%)',
                  }}
                />
                <div className="relative flex items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="text-[11.5px] font-medium text-[#E59A59]">Active storm resolved</div>
                    <div className="kpi-number text-[#F4F4F6]">{triage?.rootService ?? 'pgbouncer-primary'}</div>
                    <div className="text-[12px] text-[#A1A1AA]">
                      {triage?.totalAlerts ?? 641} alerts collapsed → 1 root deploy
                    </div>
                  </div>
                  <img
                    src="./asset-causal-prism.png"
                    alt="Causal dependency graph core"
                    className="h-24 w-auto object-contain shrink-0 select-none"
                  />
                </div>

                <div className="relative grid grid-cols-2 gap-2.5 pt-2 border-t border-white/[0.075]">
                  <div className="surface-inset p-2.5">
                    <div className="text-[11px] text-[#71717A]">Teams kept asleep</div>
                    <div className="text-[15px] font-semibold text-[#F4F4F6] tabular-nums mt-0.5">
                      {triage?.teamsSparedWakeup ?? 6} downstream teams
                    </div>
                  </div>
                  <div className="surface-inset p-2.5">
                    <div className="text-[11px] text-[#71717A]">Paged owner</div>
                    <div className="text-[15px] font-semibold text-[#3ECF8E] mt-0.5">
                      {triage?.rootOwnerTeam ?? 'db-sre'} ({vault.bootMs}ms boot)
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Edge-to-Edge 2-Pane SaaS Workbench Studio */}
      <section
        id="studio"
        className={`relative z-10 w-full mx-auto px-4 sm:px-6 ${
          studioExpanded ? 'max-w-[1440px] py-4 flex-1' : 'max-w-[1240px] pb-20'
        }`}
      >
        <div className="surface-window overflow-hidden flex flex-col">
          {/* Desktop Workbench Chrome Bar */}
          <div className="h-10 border-b border-white/[0.075] bg-[#15161B] px-3.5 flex items-center justify-between gap-3 shrink-0">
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
              <span className="text-[12px] text-[#71717A] truncate">
                OpsVault Studio <span className="mx-1 text-[#52525B]">/</span>{' '}
                <strong className="text-[#F4F4F6] font-medium">{activeNavItem?.label ?? tab}</strong>
              </span>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <span className="hidden md:inline text-[11.5px] text-[#71717A] tabular-nums">
                422 nodes · 651 links · Local WASM
              </span>
              <button
                type="button"
                onClick={() => setStudioExpanded((v) => !v)}
                className="btn-press inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border border-white/[0.09] bg-[#1E2026] hover:border-white/25 px-2.5 py-1 text-[11.5px] font-medium text-[#D4D4D8] hover:text-[#F4F4F6]"
              >
                <IconExpand size={11} />
                {studioExpanded ? 'Overview' : 'Expand'}
              </button>
            </div>
          </div>

          <div className="flex flex-col lg:flex-row flex-1 min-h-[660px]">
            {/* Left Workspace Navigation Rail */}
            <aside
              className={`${
                mobileNavOpen ? 'flex' : 'hidden'
              } lg:flex lg:w-[244px] shrink-0 flex-col justify-between bg-[#15161B] border-b lg:border-b-0 lg:border-r border-white/[0.075] p-3 gap-5`}
            >
              <nav aria-label="Studio tools" className="space-y-5">
                {navGroups.map((group) => (
                  <div key={group.groupLabel} className="space-y-1">
                    <div className="px-2.5 pb-0.5 text-[11px] font-semibold tracking-[0.03em] text-[#71717A]">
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
                          className={`btn-press w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-[13px] ${
                            active
                              ? 'bg-[#262932] text-[#F4F4F6] font-medium'
                              : 'text-[#A1A1AA] hover:bg-white/[0.04] hover:text-[#F4F4F6]'
                          }`}
                        >
                          <span className="flex items-center gap-2.5 truncate">
                            <span className={active ? 'text-[#E59A59]' : 'text-[#71717A]'}>
                              {renderTabIcon(item.id)}
                            </span>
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
                  </div>
                ))}
              </nav>

              <MascotCompanion variant="sidebar" activeTab={tab} triage={triage} />
            </aside>

            {/* Right Primary Operational Workbench */}
            <main className="flex-1 bg-[#18191E] min-w-0 flex flex-col">
              {/* VIEW 1: INCIDENT TRIAGE */}
              {tab === 'warroom' && triage && (
                <div className="panel-fade flex flex-col flex-1 h-full">
                  {/* Single Clean Incident Header Bar */}
                  <div className="px-4 py-2.5 border-b border-white/[0.075] bg-[#18191E] flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-2.5 min-w-0 flex-1">
                      <label
                        htmlFor="storm-window-select"
                        className="inline-flex items-center gap-1.5 rounded-full bg-[#3ECF8E]/12 border border-[#3ECF8E]/25 px-2.5 py-0.5 text-[11.5px] font-medium text-[#3ECF8E] shrink-0"
                      >
                        <span className="h-1.5 w-1.5 rounded-full bg-[#3ECF8E]" />
                        Active incident
                      </label>
                      <select
                        id="storm-window-select"
                        name="storm-window"
                        value={selectedStorm}
                        onChange={(e) => {
                          setSelectedStorm(e.target.value);
                          setSelectedService(null);
                        }}
                        className="flex-1 min-w-[220px] max-w-xl rounded-md border border-white/[0.1] bg-[#15161B] px-3 py-1.5 text-[13px] font-medium text-[#F4F4F6] focus:outline-none focus:border-[#E59A59]"
                      >
                        {vault.seed.storms.map((s) => (
                          <option key={s.window_id} value={s.window_id} className="bg-[#18191E] text-[#F4F4F6]">
                            {s.title} ({s.window_id})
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
                        className="btn-press px-2.5 py-1.5 rounded-md border border-[#E59A59]/40 bg-[#E59A59]/10 hover:bg-[#E59A59]/20 text-[#E59A59] text-[12px] font-medium"
                      >
                        + Simulate extra alert
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowCypherDrawer((v) => !v)}
                        className="btn-press px-2.5 py-1.5 rounded-md border border-white/[0.09] bg-[#15161B] hover:border-white/25 text-[#A1A1AA] hover:text-[#F4F4F6] text-[12px] font-medium"
                      >
                        {showCypherDrawer ? 'Hide query' : 'Inspect query'}
                      </button>
                    </div>
                  </div>

                  {/* 3-Column Scannable KPI Summary Strip */}
                  <div className="border-b border-white/[0.075] bg-[#16171C] grid sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.075]">
                    <div className="px-4 py-3">
                      <div className="text-[11.5px] font-medium text-[#71717A]">Root cause</div>
                      <div className="kpi-number text-[#3ECF8E] mt-0.5 truncate">{triage.rootService}</div>
                      <div className="text-[12px] text-[#A1A1AA] mt-0.5 truncate">
                        Deploy <span className="font-mono text-[#D4D4D8]">{triage.commitSha}</span> by {triage.commitAuthor}
                      </div>
                    </div>

                    <div className="px-4 py-3">
                      <div className="text-[11.5px] font-medium text-[#71717A]">Alert noise collapsed</div>
                      <div className="kpi-number text-[#F4F4F6] mt-0.5">{triage.totalAlerts} → 1</div>
                      <div className="text-[12px] text-[#A1A1AA] mt-0.5 tabular-nums">
                        {triage.explainedServices.length} firing services traced in {triage.elapsedMs} ms
                      </div>
                    </div>

                    <div className="px-4 py-3">
                      <div className="text-[11.5px] font-medium text-[#71717A]">Teams kept asleep</div>
                      <div className="kpi-number text-[#E59A59] mt-0.5">{triage.teamsSparedWakeup} teams</div>
                      <div className="text-[12px] text-[#A1A1AA] mt-0.5">
                        Only <span className="text-[#F4F4F6] font-medium">{triage.rootOwnerTeam}</span> paged
                      </div>
                    </div>
                  </div>

                  {showCypherDrawer && (
                    <div className="grid md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-white/[0.075] border-b border-white/[0.075] bg-[#15161B]">
                      <div className="p-3.5">
                        <div className="text-[12px] font-medium text-[#3ECF8E] mb-1.5">1. Dependency collapse query</div>
                        <pre className="text-[11.5px] font-mono text-[#A1A1AA] overflow-x-auto whitespace-pre-wrap">{triage.causalCypher}</pre>
                      </div>
                      <div className="p-3.5">
                        <div className="text-[12px] font-medium text-[#3ECF8E] mb-1.5">2. Filtered runbook vector search</div>
                        <pre className="text-[11.5px] font-mono text-[#A1A1AA] overflow-x-auto whitespace-pre-wrap">{triage.searchCypher}</pre>
                      </div>
                    </div>
                  )}

                  {/* Edge-to-Edge Split Pane: Top-to-Bottom Causal Graph + Human Diagnosis Rail */}
                  <div className="grid lg:grid-cols-[1fr_340px] flex-1 min-h-[520px]">
                    <div className="min-w-0 flex flex-col">
                      <TopologyGraph
                        services={serviceNodes}
                        edges={serviceEdges}
                        alertedServices={triage.alertedServices}
                        rootService={triage.rootService}
                        rootOwnerTeam={triage.rootOwnerTeam}
                        selectedService={selectedService}
                        onSelectService={(svc) => setSelectedService(svc)}
                        waveServices={activeWaveServices}
                        replayPhase={activeWaveStep}
                        cascadeWave={triage.orderedCascadeWave}
                      />
                      <OutageReplayBar
                        triage={triage}
                        activeWaveStep={activeWaveStep}
                        onChangeWaveStep={setActiveWaveStep}
                      />
                    </div>

                    <aside className="border-t lg:border-t-0 lg:border-l border-white/[0.075] bg-[#1B1D23] p-4 overflow-y-auto space-y-3">
                      {serviceDetail ? (
                        <ServiceInspector
                          detail={serviceDetail}
                          onClose={() => setSelectedService(null)}
                          onSelectService={(svc) => setSelectedService(svc)}
                        />
                      ) : (
                        <>
                          {/* Card 1: Root Cause Deploy */}
                          <div className="surface-card p-3.5 space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="text-[11.5px] font-medium text-[#A1A1AA]">Root cause deploy</span>
                              <span className="inline-flex items-center gap-1 rounded-full bg-[#3ECF8E]/12 px-2 py-0.5 text-[11px] font-medium text-[#3ECF8E]">
                                Page {triage.rootOwnerTeam}
                              </span>
                            </div>
                            <div className="text-[15px] font-semibold text-[#F4F4F6]">{triage.rootService}</div>
                            <div className="flex items-center gap-1.5 font-mono text-[11.5px] text-[#E59A59]">
                              <IconCommit size={12} /> {triage.commitSha} · {triage.commitAuthor}
                            </div>
                            <p className="text-[12.5px] text-[#D4D4D8] leading-snug">{triage.commitMessage}</p>
                            <div className="pt-1 flex flex-wrap gap-1.5">
                              {triage.teamsAlerted
                                .filter((t) => t !== triage.rootOwnerTeam)
                                .map((t) => (
                                  <span
                                    key={t}
                                    className="rounded-md px-2 py-0.5 text-[11px] bg-[#15161B] border border-white/[0.06] text-[#71717A]"
                                  >
                                    Muted: {t}
                                  </span>
                                ))}
                            </div>
                          </div>

                          {/* Card 2: Verified Runbook Recommendation */}
                          <div className="surface-card p-3.5 space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="text-[11.5px] font-medium text-[#A1A1AA]">Recommended runbook</span>
                              <span className="inline-flex items-center gap-1 rounded-full bg-[#3ECF8E]/12 px-2 py-0.5 text-[11px] font-medium text-[#3ECF8E]">
                                <IconCheck size={11} /> Verified
                              </span>
                            </div>
                            <div className="text-[13.5px] font-semibold text-[#F4F4F6] leading-snug">
                              {triage.recommendedRunbook?.title}
                            </div>
                            <div className="font-mono text-[11px] text-[#71717A]">
                              {triage.recommendedRunbook?.runbook}
                            </div>
                            <div className="pt-1 flex items-center justify-between gap-2">
                              <span className="text-[11.5px] text-[#3ECF8E] tabular-nums">
                                Score {triage.recommendedRunbook?.combinedScore}
                              </span>
                              {triage.recommendedRunbook?.runbook && (
                                <button
                                  type="button"
                                  onClick={() => openRunbookInHealth(triage.recommendedRunbook!.runbook)}
                                  className="btn-press inline-flex items-center gap-1 text-[12px] font-medium text-[#E59A59] hover:text-[#F4F4F6]"
                                >
                                  Open runbook <IconArrowRight size={11} />
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Card 3: Outdated Runbook Filtered Out */}
                          <div className="surface-card p-3.5 space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="text-[11.5px] font-medium text-[#A1A1AA]">Outdated runbook filtered out</span>
                              <span className="inline-flex items-center gap-1 rounded-full bg-[#F06E6E]/12 px-2 py-0.5 text-[11px] font-medium text-[#F06E6E]">
                                <IconAlert size={11} /> Stale · Blocked
                              </span>
                            </div>
                            <div className="text-[13px] font-medium text-[#F4F4F6] leading-snug">
                              {triage.naiveRagTrap?.title}
                            </div>
                            <p className="text-[12px] text-[#A1A1AA] leading-snug">
                              Excluded during vector search because its config references no longer match production.
                            </p>
                            <div className="inline-block rounded bg-[#15161B] border border-white/[0.06] px-2 py-1 font-mono text-[10.5px] text-[#71717A]">
                              VECTOR INDEX WHERE status = &apos;VERIFIED&apos;
                            </div>
                          </div>
                        </>
                      )}
                    </aside>
                  </div>
                </div>
              )}

              {tab === 'preflight' && <PreflightSimulatorView vault={vault} services={serviceNodes} />}

              {tab === 'byo' && <ByoStackSandbox />}

              {tab === 'ingest' && <PayloadIngestorView vault={vault} />}

              {/* VIEW 5: RUNBOOK HEALTH */}
              {tab === 'drift' && (
                <div className="panel-fade flex flex-col flex-1 h-full">
                  <div className="px-4 py-3 border-b border-white/[0.075] bg-[#18191E] flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="studio-view-title">Runbook health ({runbookRows.length})</h2>
                      <p className="text-[12px] text-[#A1A1AA]">
                        Cross-checks Markdown docs against live service config variables and file paths.
                      </p>
                    </div>
                    <div className="inline-flex rounded-lg border border-white/[0.08] bg-[#15161B] p-0.5 text-[12px] font-medium">
                      {(
                        [
                          { id: 'DRIFTED', label: 'Needs update' },
                          { id: 'VERIFIED', label: 'Verified' },
                          { id: 'ALL', label: 'All runbooks' },
                        ] as const
                      ).map((f) => (
                        <button
                          type="button"
                          key={f.id}
                          onClick={() => setDriftFilter(f.id)}
                          className={`btn-press px-2.5 py-1 rounded-[6px] ${
                            driftFilter === f.id
                              ? 'bg-[#262932] text-[#F4F4F6]'
                              : 'text-[#A1A1AA] hover:text-[#F4F4F6]'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid md:grid-cols-[340px_1fr] divide-y md:divide-y-0 md:divide-x divide-white/[0.075] flex-1 min-h-[540px]">
                    <div className="bg-[#15161B] divide-y divide-white/[0.06] max-h-[600px] overflow-y-auto">
                      {runbookRows.map((row) => {
                        const active = selectedRunbook?.runbook === row.runbook;
                        const isDrifted = row.drift_status === 'DRIFTED';
                        return (
                          <button
                            type="button"
                            key={row.runbook}
                            onClick={() => setSelectedRunbook(row)}
                            className={`btn-press w-full text-left px-3.5 py-3 ${
                              active ? 'bg-[#262932]' : 'hover:bg-white/[0.03]'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="text-[13px] font-medium text-[#F4F4F6] leading-snug">
                                {row.title}
                              </span>
                              <span
                                className={`text-[11px] font-medium px-2 py-0.5 rounded-full shrink-0 ${
                                  isDrifted
                                    ? 'bg-[#F06E6E]/15 text-[#F06E6E]'
                                    : 'bg-[#3ECF8E]/12 text-[#3ECF8E]'
                                }`}
                              >
                                {isDrifted ? 'Needs update' : 'Verified'}
                              </span>
                            </div>
                            <div className="mt-1 flex items-center gap-2 text-[11.5px] text-[#71717A]">
                              <span>{row.service}</span>
                              <span>·</span>
                              <span className="font-mono truncate">{row.runbook}</span>
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    <div className="bg-[#18191E] p-5 space-y-4 overflow-y-auto">
                      {selectedRunbook && (
                        <>
                          <div className="flex items-start justify-between gap-3 pb-3.5 border-b border-white/[0.075]">
                            <div>
                              <h3 className="text-[16px] font-semibold text-[#F4F4F6]">{selectedRunbook.title}</h3>
                              <div className="mt-1 text-[12px] text-[#A1A1AA]">
                                Covers <span className="text-[#F4F4F6] font-medium">{selectedRunbook.service}</span> ·{' '}
                                <code className="text-[#71717A]">vault/Runbook/{selectedRunbook.runbook}.md</code>
                              </div>
                            </div>
                            <span
                              className={`text-[11.5px] font-medium px-2.5 py-0.5 rounded-full shrink-0 ${
                                selectedRunbook.drift_status === 'DRIFTED'
                                  ? 'bg-[#F06E6E]/15 text-[#F06E6E]'
                                  : 'bg-[#3ECF8E]/12 text-[#3ECF8E]'
                              }`}
                            >
                              {selectedRunbook.drift_status === 'DRIFTED' ? 'Needs update' : 'Verified'}
                            </span>
                          </div>

                          {selectedRunbook.drift_status === 'DRIFTED' && (
                            <div className="rounded-lg border border-[#E59A59]/35 bg-[#E59A59]/10 p-3.5 flex flex-wrap items-center justify-between gap-3">
                              <div className="space-y-1 text-[12.5px]">
                                <div className="font-medium text-[#E59A59]">Outdated reference detected</div>
                                <div className="text-[#F4F4F6]">
                                  <code className="text-[#F06E6E]">{selectedRunbook.broken_symbol}</code> was changed in deploy{' '}
                                  <code className="text-[#E59A59]">{selectedRunbook.commit_sha}</code>
                                  {selectedRunbook.replacement ? (
                                    <>
                                      {' '}— update to <code className="text-[#3ECF8E]">{selectedRunbook.replacement}</code>.
                                    </>
                                  ) : (
                                    '.'
                                  )}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setTxTargetRb(selectedRunbook.runbook);
                                  setTab('rehearse');
                                }}
                                className="btn-press inline-flex items-center gap-1.5 rounded-md bg-[#E59A59] hover:bg-[#eda96f] px-3 py-1.5 text-[12px] font-medium text-[#131417] shrink-0"
                              >
                                Preview auto-fix <IconArrowRight size={12} />
                              </button>
                            </div>
                          )}

                          <div className="space-y-2">
                            <div className="text-[12px] font-medium text-[#A1A1AA]">Markdown runbook content</div>
                            <pre className="rounded-lg border border-white/[0.08] bg-[#15161B] p-4 text-[12px] font-mono text-[#D4D4D8] whitespace-pre-wrap leading-relaxed">
                              {selectedRunbook.body}
                            </pre>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* VIEW 6: AUTO-FIX PREVIEW */}
              {tab === 'rehearse' && (
                <div className="panel-fade flex flex-col flex-1 h-full">
                  <div className="px-4 py-3 border-b border-white/[0.075] bg-[#18191E] flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <h2 className="studio-view-title">Auto-fix preview</h2>
                      <p className="text-[12.5px] text-[#A1A1AA]">
                        Preview config variable updates inside an uncommitted transaction before applying them to the vault.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        id="tx-runbook-select"
                        name="tx-runbook"
                        aria-label="Target stale runbook"
                        value={txTargetRb}
                        disabled={txActive}
                        onChange={(e) => setTxTargetRb(e.target.value)}
                        className="rounded-md border border-white/[0.1] bg-[#15161B] px-2.5 py-1.5 text-[12px] font-mono text-[#F4F4F6] disabled:opacity-50 focus:outline-none focus:border-[#E59A59]"
                      >
                        {vault.seed.nodes.Runbook.filter((r) => r.drift_status === 'DRIFTED').map((r) => (
                          <option key={String(r.name)} value={String(r.name)} className="bg-[#18191E] text-[#F4F4F6]">
                            {String(r.name)}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        onClick={handleBeginRehearsal}
                        disabled={txActive}
                        className="btn-press px-3.5 py-1.5 rounded-md bg-[#F4F4F6] hover:bg-white disabled:opacity-40 text-[12.5px] font-medium text-[#131417] inline-flex items-center gap-1.5"
                      >
                        <IconPlay size={11} /> 1. Preview fix
                      </button>

                      <button
                        type="button"
                        onClick={handleRollback}
                        disabled={!txActive}
                        className="btn-press px-3 py-1.5 rounded-md border border-[#E59A59]/40 bg-[#E59A59]/10 hover:bg-[#E59A59]/20 disabled:opacity-40 text-[12px] font-medium text-[#E59A59]"
                      >
                        Discard preview
                      </button>

                      <button
                        type="button"
                        onClick={handleCommit}
                        disabled={!txActive}
                        className="btn-press px-3 py-1.5 rounded-md border border-[#3ECF8E]/40 bg-[#3ECF8E]/10 hover:bg-[#3ECF8E]/20 disabled:opacity-40 text-[12px] font-medium text-[#3ECF8E]"
                      >
                        Apply fix
                      </button>
                    </div>
                  </div>

                  {/* Transaction KPI Strip */}
                  <div className="border-b border-white/[0.075] bg-[#15161B] grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.075]">
                    <div className="px-4 py-3">
                      <div className="text-[11.5px] font-medium text-[#71717A]">Transaction state</div>
                      <div className={`text-[13.5px] font-semibold mt-0.5 ${txActive ? 'text-[#E59A59]' : 'text-[#F4F4F6]'}`}>
                        {txActive ? 'Preview open (uncommitted)' : 'Idle'}
                      </div>
                      <div className="text-[11px] font-mono text-[#71717A]">
                        {txActive ? 'db.begin()' : 'db.commit() / db.rollback()'}
                      </div>
                    </div>
                    <div className="px-4 py-3">
                      <div className="text-[11.5px] font-medium text-[#71717A]">Broken links in runbook</div>
                      <div className="kpi-number text-[#F4F4F6] mt-0.5">
                        {healPreview ? `${healPreview.beforeBrokenRefs} → ${healPreview.duringTxBrokenRefs}` : '2 → 0'}
                      </div>
                    </div>
                    <div className="px-4 py-3">
                      <div className="text-[11.5px] font-medium text-[#71717A]">Stale runbooks in vault</div>
                      <div className="kpi-number text-[#F4F4F6] mt-0.5">
                        {txBeforeCount} {'→'} {txCurrentCount}
                      </div>
                    </div>
                    <div className="px-4 py-3">
                      <div className="text-[11.5px] font-medium text-[#71717A]">Saved bookmark</div>
                      <div className="text-[12.5px] font-mono font-medium text-[#3ECF8E] truncate tabular-nums mt-1">
                        {txBookmark ?? 'None yet (dry-run)'}
                      </div>
                    </div>
                  </div>

                  {/* Unified Patch Diff + Event Log */}
                  <div className="grid lg:grid-cols-[1.2fr_0.8fr] divide-y lg:divide-y-0 lg:divide-x divide-white/[0.075] flex-1">
                    <div className="p-4 bg-[#18191E] space-y-2.5">
                      <div className="text-[12.5px] font-semibold text-[#F4F4F6]">
                        Proposed Markdown &amp; link patch
                      </div>
                      {healPreview ? (
                        <div className="rounded-lg border border-white/[0.08] bg-[#15161B] p-3 font-mono text-[12px] space-y-0.5 overflow-x-auto">
                          {healPreview.unifiedDiff.split('\n').map((line, idx) => (
                            <div
                              key={idx}
                              className={
                                line.startsWith('+') && !line.startsWith('+++')
                                  ? 'text-[#3ECF8E] bg-[#3ECF8E]/[0.07] px-1.5 rounded'
                                  : line.startsWith('-') && !line.startsWith('---')
                                    ? 'text-[#F06E6E] bg-[#F06E6E]/[0.07] px-1.5 rounded'
                                    : 'text-[#A1A1AA] px-1.5'
                              }
                            >
                              {line || ' '}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="rounded-lg border border-white/[0.08] bg-[#15161B] p-4 text-[13px] text-[#A1A1AA]">
                          Choose a stale runbook above and click <strong>1. Preview fix</strong> to test edge rewiring before writing to disk.
                        </div>
                      )}
                    </div>

                    <div className="p-4 bg-[#1B1D23] space-y-2.5">
                      <div className="text-[12.5px] font-semibold text-[#F4F4F6]">Transaction log</div>
                      <div className="rounded-lg border border-white/[0.08] bg-[#15161B] p-3 space-y-1.5 font-mono text-[11.5px] text-[#A1A1AA] tabular-nums">
                        {txLog.length === 0 ? (
                          <div className="font-sans text-[12.5px] text-[#71717A]">
                            No transaction previews run yet in this session.
                          </div>
                        ) : (
                          txLog.map((line, i) => <div key={i}>{line}</div>)
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* VIEW 7: GRAPH QUERY CONSOLE */}
              {tab === 'cypher' && (
                <div className="panel-fade flex flex-col flex-1 h-full">
                  <div className="px-4 py-3 border-b border-white/[0.075] bg-[#18191E] flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h2 className="studio-view-title mr-2">Graph query</h2>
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
                    <label htmlFor="readonly-gate-checkbox" className="flex items-center gap-2 text-[12px] font-medium text-[#A1A1AA] cursor-pointer">
                      <input
                        id="readonly-gate-checkbox"
                        name="readonly-gate"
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
                      name="cypher-console"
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
                          <span>type: <strong className="text-[#F4F4F6]">{consoleResult.queryType}</strong></span>
                          <span>parse: {consoleResult.parseMs.toFixed(2)}ms</span>
                          <span>plan: {consoleResult.planMs.toFixed(2)}ms</span>
                          <span>exec: {consoleResult.executeMs.toFixed(2)}ms</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {consoleResult?.plan && <PlanTreeView plan={consoleResult.plan} />}

                  {consoleResult?.error ? (
                    <div className="p-4 bg-[#F06E6E]/10 flex items-start gap-2.5 text-[12.5px] font-mono text-[#F06E6E]">
                      <IconAlert size={15} className="shrink-0 mt-0.5" />
                      <span>{consoleResult.error}</span>
                    </div>
                  ) : (
                    consoleResult && (
                      <div className="overflow-x-auto flex-1 bg-[#18191E]">
                        <table className="w-full text-left text-[12.5px]">
                          <thead className="border-b border-white/[0.075] bg-[#15161B] text-[#A1A1AA]">
                            <tr>
                              {consoleResult.columns.map((col) => (
                                <th key={col} className="px-3.5 py-2 font-medium">{col}</th>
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

      <footer className="relative z-10 border-t border-white/[0.06] bg-[#131417] px-5 sm:px-6 py-4 text-[12px] text-[#71717A]">
        <div className="max-w-[1240px] mx-auto flex flex-wrap items-center justify-between gap-3">
          <span className="flex items-center gap-1.5 tabular-nums">
            <IconCheck size={13} className="text-[#3ECF8E]" />
            Relate 1.6.0 WebAssembly · 422 nodes · 651 relationships · Dual Markdown vault + opsvault.rl
          </span>
          <div className="flex flex-wrap items-center gap-4 font-medium">
            <a
              href="https://github.com/Sreejesh06/opsvault/blob/main/JUDGING.md"
              target="_blank"
              rel="noreferrer"
              className="hover:text-[#F4F4F6] transition-colors duration-150"
            >
              Judging guide
            </a>
            <a
              href="https://github.com/Sreejesh06/opsvault/blob/main/docs/ARCHITECTURE.md"
              target="_blank"
              rel="noreferrer"
              className="hover:text-[#F4F4F6] transition-colors duration-150"
            >
              Architecture
            </a>
            <a
              href="https://github.com/Sreejesh06/opsvault/blob/main/docs/EVIDENCE.md"
              target="_blank"
              rel="noreferrer"
              className="hover:text-[#F4F4F6] transition-colors duration-150"
            >
              120-case evidence
            </a>
            <a
              href="https://github.com/Sreejesh06/opsvault/blob/main/docs/DISCLOSURE.md"
              target="_blank"
              rel="noreferrer"
              className="hover:text-[#F4F4F6] transition-colors duration-150"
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
