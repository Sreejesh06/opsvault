import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Database,
  FileCode2,
  FileJson,
  GitCommit,
  Play,
  Radar,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import {
  BrowserOpsVault,
  type HealPreview,
  type QueryResponse,
  type ServiceDetail,
  type StormTriageResult,
} from './lib/relateEngine';
import { TopologyGraph } from './components/TopologyGraph';
import { ServiceInspector } from './components/ServiceInspector';
import { PayloadIngestorView } from './components/PayloadIngestorView';
import { PlanTreeView } from './components/PlanTreeView';
import { OutageReplayBar } from './components/OutageReplayBar';
import { PreflightSimulatorView } from './components/PreflightSimulatorView';
import { ByoStackSandbox } from './components/ByoStackSandbox';

type TabId = 'warroom' | 'preflight' | 'byo' | 'ingest' | 'drift' | 'rehearse' | 'cypher';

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
    label: 'Storm-01 Causal Collapse',
    cypher: `MATCH (a:Alert {window_id: 'storm-01'})-[:FIRED_ON]->(sym:Service)
MATCH (c:Commit)-[:DEPLOYED_TO]->(root:Service)
WHERE EXISTS { MATCH (sym)-[:DEPENDS_ON]->*(root) }
  AND c.epoch >= 1796736000 AND c.epoch <= 1796741000
RETURN root.name AS root_service, c.sha AS commit, count(DISTINCT sym) AS alerted_services
ORDER BY alerted_services DESC LIMIT 5`,
  },
  {
    label: 'PROFILE Execution Plan',
    cypher: `PROFILE MATCH (r:Runbook)
SEARCH r IN (FULLTEXT INDEX runbook_fts FOR 'pg_stat_activity' LIMIT 5)
SCORE AS score
RETURN r.name AS runbook, r.drift_status AS status, round(score, 4) AS fts_score`,
  },
  {
    label: 'Drifted Runbooks & Breaking Commits',
    cypher: `MATCH (r:Runbook {drift_status: 'DRIFTED'})-[:GUARDS]->(s:Service)
MATCH (r)-[:REFERENCES_VAR]->(v:ConfigVar)<-[:CHANGED_VAR]-(c:Commit)
RETURN r.name AS runbook, s.name AS service, v.name AS broken_var, v.replaced_by AS use_instead, c.sha AS commit
ORDER BY runbook`,
  },
  {
    label: 'Graph Label Inventory',
    cypher: `MATCH (n) RETURN labels(n)[0] AS label, count(*) AS cnt ORDER BY cnt DESC`,
  },
  {
    label: 'Test Planner Safety Gate (Destructive Write)',
    cypher: `MATCH (n:Runbook) DETACH DELETE n`,
  },
];

export function App() {
  const [vault, setVault] = useState<BrowserOpsVault | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabId>('warroom');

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
    setTriage(vault.triageStorm(selectedStorm));
    setTxLog((prev) => [
      `[db.commit()] Durable commit succeeded! Bookmark=${bookmark}. Remaining drifted=${after}, broken edges=${afterBroken}.`,
      ...prev.slice(0, 8),
    ]);
  }

  if (bootError) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="max-w-lg rounded-xl border border-red-500/40 bg-red-950/30 p-6">
          <h1 className="text-lg font-semibold text-red-300">Relate WASM Initialization Failed</h1>
          <p className="mt-2 text-sm text-red-200/80 font-mono">{bootError}</p>
        </div>
      </div>
    );
  }

  if (!vault) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 text-slate-300">
        <Database className="w-8 h-8 text-emerald-400 animate-pulse" />
        <p className="font-mono text-sm">Booting @relate/relate-wasm@1.6.0 &amp; indexing 422 SRE nodes in browser...</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-b border-[#1E2633] bg-[#0F141D] px-6 py-3">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="h-8 w-8 rounded-lg bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center">
              <Activity className="w-4 h-4 text-emerald-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-semibold tracking-tight text-white">OpsVault</span>
                <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-300 border border-emerald-500/30">
                  @relate/relate-wasm 1.6.0 · {vault.bootMs}ms boot
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Zero-server embedded causal graph &amp; Markdown-Vault drift quarantine (100% in-browser Cypher 25 + Vector SEARCH)
              </p>
            </div>
          </div>

          <nav className="flex flex-wrap items-center gap-1 rounded-lg bg-[#0B0E14] p-1 border border-[#1E2633]">
            {[
              { id: 'warroom', label: 'Alert-Storm War Room', icon: AlertTriangle },
              { id: 'preflight', label: 'Pre-Deploy Simulator', icon: Radar },
              { id: 'byo', label: 'BYO Stack → Graph', icon: Cpu },
              { id: 'ingest', label: 'Live Payload Ingest', icon: FileJson },
              { id: 'drift', label: 'Runbook Drift & Vault', icon: FileCode2 },
              { id: 'rehearse', label: 'Tx Rehearsal (ADR-0775)', icon: RotateCcw },
              { id: 'cypher', label: 'Cypher & PROFILE (ADR-0773)', icon: Terminal },
            ].map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id as TabId)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition ${
                    active ? 'bg-[#1E2633] text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="max-w-7xl w-full mx-auto px-6 py-5 flex-1 space-y-5">
        {/* VIEW 1: ALERT-STORM WAR ROOM */}
        {tab === 'warroom' && triage && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#1E2633] bg-[#111622] p-4">
              <div className="flex items-center gap-3">
                <label htmlFor="storm-window-select" className="text-xs font-mono uppercase tracking-wider text-slate-400">Storm Window</label>
                <select
                  id="storm-window-select"
                  name="storm-window"
                  value={selectedStorm}
                  onChange={(e) => setSelectedStorm(e.target.value)}
                  className="rounded-lg border border-[#2A3446] bg-[#0B0E14] px-3 py-1.5 text-sm text-white font-mono"
                >
                  {vault.seed.storms.map((s) => (
                    <option key={s.window_id} value={s.window_id}>
                      {s.window_id} — {s.title}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    vault.injectAlert(selectedStorm, 'web-storefront', 'Synthetic edge 504 surge from upstream timeout');
                    setTriage(vault.triageStorm(selectedStorm));
                  }}
                  className="px-3 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-300 text-xs font-mono hover:bg-amber-500/20"
                >
                  + Inject Downstream Alert (WASM Write)
                </button>
                <button
                  onClick={() => setShowCypherDrawer((v) => !v)}
                  className="px-3 py-1.5 rounded-lg border border-[#2A3446] bg-[#0B0E14] text-slate-300 text-xs font-mono hover:border-slate-500"
                >
                  {showCypherDrawer ? 'Hide Cypher' : 'View Executed Cypher'}
                </button>
              </div>
            </div>

            {showCypherDrawer && (
              <div className="grid md:grid-cols-2 gap-3">
                <div className="rounded-xl border border-[#1E2633] bg-[#0D1117] p-3">
                  <div className="text-[11px] font-mono text-emerald-400 mb-1.5">1. Cypher 25 Causal Collapse (-&gt;*)</div>
                  <pre className="text-[11px] font-mono text-slate-300 overflow-x-auto whitespace-pre-wrap">{triage.causalCypher}</pre>
                </div>
                <div className="rounded-xl border border-[#1E2633] bg-[#0D1117] p-3">
                  <div className="text-[11px] font-mono text-emerald-400 mb-1.5">2. Pre-Filtered VECTOR INDEX SEARCH</div>
                  <pre className="text-[11px] font-mono text-slate-300 overflow-x-auto whitespace-pre-wrap">{triage.searchCypher}</pre>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
              <div className="rounded-xl border border-[#1E2633] bg-[#111622] p-3.5">
                <div className="text-[11px] font-mono text-slate-400">ATTRIBUTED ROOT CAUSE</div>
                <div className="mt-1 text-base font-mono font-semibold text-emerald-400">{triage.rootService}</div>
                <div className="mt-0.5 flex items-center gap-1 text-xs text-slate-400 font-mono">
                  <GitCommit className="w-3.5 h-3.5 text-amber-400" /> {triage.commitSha} · {triage.commitAuthor}
                </div>
              </div>
              <div className="rounded-xl border border-[#1E2633] bg-[#111622] p-3.5">
                <div className="text-[11px] font-mono text-slate-400">STORM COLLAPSE</div>
                <div className="mt-1 text-base font-mono font-semibold text-white">
                  {triage.explainedServices.length} / {triage.alertedServices.length} services
                </div>
                <div className="mt-0.5 text-xs text-slate-400 font-mono">
                  {triage.totalAlerts} coalesced alerts ({Math.round(triage.stormCoverage * 100)}% coverage)
                </div>
              </div>
              <div className="rounded-xl border border-indigo-500/35 bg-indigo-950/15 p-3.5">
                <div className="text-[11px] font-mono text-indigo-300">ON-CALL SLEEP LEDGER</div>
                <div className="mt-1 text-base font-mono font-semibold text-white">
                  {triage.teamsSparedWakeup} On-Call Teams Spared a 3 AM Page
                </div>
                <div className="mt-0.5 text-xs text-slate-400 font-mono truncate">
                  Paged: {triage.rootOwnerTeam} (avoided {triage.teamsAlerted.length}-team broadcast)
                </div>
              </div>
              <div className="rounded-xl border border-[#1E2633] bg-[#111622] p-3.5">
                <div className="text-[11px] font-mono text-slate-400">WASM EXECUTION LATENCY</div>
                <div className="mt-1 text-base font-mono font-semibold text-white">{triage.elapsedMs} ms</div>
                <div className="mt-0.5 text-xs text-slate-400 font-mono">In-browser Relate engine</div>
              </div>
              <div className="rounded-xl border border-[#1E2633] bg-[#111622] p-3.5">
                <div className="text-[11px] font-mono text-slate-400">DRIFT QUARANTINE</div>
                <div className="mt-1 text-base font-mono font-semibold text-emerald-300">
                  {triage.naiveRagTrap?.driftStatus === 'DRIFTED' ? 'TRAP BLOCKED' : 'CLEAR'}
                </div>
                <div className="mt-0.5 text-xs text-slate-400 font-mono truncate">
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

            <div className="grid md:grid-cols-2 gap-4">
              <div className="rounded-xl border border-red-500/30 bg-red-950/15 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-mono font-semibold text-red-400">
                    <ShieldAlert className="w-4 h-4" /> UNFILTERED FLAT VECTOR RAG (DANGEROUS)
                  </span>
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-red-500/20 text-red-300">
                    {triage.naiveRagTrap?.driftStatus ?? 'DRIFTED'}
                  </span>
                </div>
                <div className="font-mono text-sm text-white">{triage.naiveRagTrap?.runbook}</div>
                <p className="text-xs text-slate-300">{triage.naiveRagTrap?.title}</p>
                <div className="text-[11px] font-mono text-red-300/80">
                  Cosine score: {triage.naiveRagTrap?.vecScore} · Blindly matches deprecated config symbols and skips upstream topology.
                </div>
              </div>

              <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/15 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-mono font-semibold text-emerald-400">
                    <ShieldCheck className="w-4 h-4" /> OPSVAULT (PRE-FILTERED VECTOR + CAUSAL GRAPH)
                  </span>
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                    VERIFIED
                  </span>
                </div>
                <div className="font-mono text-sm text-white">{triage.recommendedRunbook?.runbook}</div>
                <p className="text-xs text-slate-300">{triage.recommendedRunbook?.title}</p>
                <div className="text-[11px] font-mono text-emerald-300/90">
                  Combined score: {triage.recommendedRunbook?.combinedScore} (vector={triage.recommendedRunbook?.vecScore} + topology_bonus={triage.recommendedRunbook?.topoBonus})
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === 'preflight' && (
          <PreflightSimulatorView vault={vault} services={serviceNodes} />
        )}

        {tab === 'byo' && <ByoStackSandbox />}

        {/* VIEW 2: LIVE TELEMETRY PAYLOAD INGEST */}
        {tab === 'ingest' && <PayloadIngestorView vault={vault} />}

        {/* VIEW 3: RUNBOOK DRIFT & MARKDOWN VAULT */}
        {tab === 'drift' && (
          <div className="grid md:grid-cols-12 gap-4">
            <div className="md:col-span-5 rounded-xl border border-[#1E2633] bg-[#111622] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-white">Runbooks ({runbookRows.length})</h2>
                <div className="flex gap-1">
                  {(['DRIFTED', 'VERIFIED', 'ALL'] as const).map((f) => (
                    <button
                      key={f}
                      onClick={() => setDriftFilter(f)}
                      className={`px-2 py-1 rounded text-[11px] font-mono ${
                        driftFilter === f ? 'bg-[#1E2633] text-white' : 'text-slate-400 hover:text-slate-200'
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
                    key={row.runbook}
                    onClick={() => setSelectedRunbook(row)}
                    className={`w-full text-left rounded-lg border p-2.5 transition ${
                      selectedRunbook?.runbook === row.runbook
                        ? 'border-emerald-500/50 bg-[#172030]'
                        : 'border-[#1E2633] bg-[#0B0E14] hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs text-white truncate">{row.runbook}</span>
                      <span
                        className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                          row.drift_status === 'DRIFTED'
                            ? 'bg-red-500/20 text-red-300'
                            : 'bg-emerald-500/20 text-emerald-300'
                        }`}
                      >
                        {row.drift_status}
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] font-mono text-slate-400">{row.service}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="md:col-span-7 rounded-xl border border-[#1E2633] bg-[#111622] p-5 space-y-4">
              {selectedRunbook && (
                <>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-base font-semibold text-white">{selectedRunbook.title}</h3>
                      <div className="mt-1 text-xs font-mono text-slate-400">
                        vault/Runbook/{selectedRunbook.runbook}.md · guards <span className="text-slate-200">{selectedRunbook.service}</span>
                      </div>
                    </div>
                    <span
                      className={`text-xs font-mono px-2.5 py-1 rounded ${
                        selectedRunbook.drift_status === 'DRIFTED'
                          ? 'bg-red-500/20 text-red-300 border border-red-500/30'
                          : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                      }`}
                    >
                      {selectedRunbook.drift_status}
                    </span>
                  </div>

                  {selectedRunbook.drift_status === 'DRIFTED' && (
                    <div className="rounded-lg border border-amber-500/30 bg-amber-950/20 p-3 font-mono text-xs text-amber-200 space-y-1">
                      <div>
                        ::error file=vault/Runbook/{selectedRunbook.runbook}.md,line=1::
                        `{selectedRunbook.broken_symbol}` invalidated by commit `{selectedRunbook.commit_sha}`
                        {selectedRunbook.replacement ? ` -> use \`${selectedRunbook.replacement}\`` : ''}
                      </div>
                    </div>
                  )}

                  <div>
                    <div className="text-[11px] font-mono text-slate-400 mb-1.5">MARKDOWN VAULT NOTE BODY (stored in Relate)</div>
                    <pre className="rounded-lg border border-[#1E2633] bg-[#0B0E14] p-3.5 text-xs font-mono text-slate-200 whitespace-pre-wrap">
                      {selectedRunbook.body}
                    </pre>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* VIEW 4: TRUE EDGE-REWIRING TRANSACTIONAL REHEARSAL */}
        {tab === 'rehearse' && (
          <div className="rounded-xl border border-[#1E2633] bg-[#111622] p-5 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-white">Counterfactual Edge-Rewiring Rehearsal (ADR-0775)</h2>
              <p className="text-xs text-slate-400 mt-1">
                Opens a real Relate WASM transaction (<code className="text-emerald-300">db.begin()</code>), rewires broken <code className="text-sky-300">REFERENCES_VAR</code> &amp; <code className="text-sky-300">REFERENCES_PATH</code> edges to active replacements, re-indexes embeddings, verifies broken edge count drops to <code className="text-emerald-300">0</code>, and lets you <code className="text-amber-300">rollback()</code> or <code className="text-emerald-300">commit()</code> with a WAL bookmark.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <select
                id="tx-runbook-select"
                name="tx-runbook"
                aria-label="Target drifted runbook"
                value={txTargetRb}
                disabled={txActive}
                onChange={(e) => setTxTargetRb(e.target.value)}
                className="rounded-lg border border-[#2A3446] bg-[#0B0E14] px-3 py-2 text-xs font-mono text-white disabled:opacity-50"
              >
                {vault.seed.nodes.Runbook.filter((r) => r.drift_status === 'DRIFTED').map((r) => (
                  <option key={String(r.name)} value={String(r.name)}>
                    {String(r.name)}
                  </option>
                ))}
              </select>

              <button
                onClick={handleBeginRehearsal}
                disabled={txActive}
                className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-xs font-medium text-white flex items-center gap-1.5"
              >
                <Play className="w-3.5 h-3.5" /> Begin Transaction &amp; Rewire Graph
              </button>

              <button
                onClick={handleRollback}
                disabled={!txActive}
                className="px-3.5 py-2 rounded-lg border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 disabled:opacity-40 text-xs font-mono text-amber-300"
              >
                db.rollback()
              </button>

              <button
                onClick={handleCommit}
                disabled={!txActive}
                className="px-3.5 py-2 rounded-lg border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-40 text-xs font-mono text-emerald-300"
              >
                db.commit()
              </button>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="rounded-lg border border-[#1E2633] bg-[#0B0E14] p-3">
                <div className="text-[11px] font-mono text-slate-400">TRANSACTION STATE</div>
                <div className={`mt-1 text-sm font-mono font-semibold ${txActive ? 'text-amber-300' : 'text-slate-200'}`}>
                  {txActive ? 'OPEN (UNCOMMITTED)' : 'IDLE'}
                </div>
              </div>
              <div className="rounded-lg border border-[#1E2633] bg-[#0B0E14] p-3">
                <div className="text-[11px] font-mono text-slate-400">BROKEN EDGES ON RUNBOOK</div>
                <div className="mt-1 text-sm font-mono font-semibold text-white">
                  {healPreview ? `${healPreview.beforeBrokenRefs} -> ${healPreview.duringTxBrokenRefs}` : '2 -> 0'}
                </div>
              </div>
              <div className="rounded-lg border border-[#1E2633] bg-[#0B0E14] p-3">
                <div className="text-[11px] font-mono text-slate-400">DRIFTED RUNBOOKS</div>
                <div className="mt-1 text-sm font-mono font-semibold text-white">
                  {txBeforeCount} {'->'} {txCurrentCount}
                </div>
              </div>
              <div className="rounded-lg border border-[#1E2633] bg-[#0B0E14] p-3">
                <div className="text-[11px] font-mono text-slate-400">LATEST COMMIT BOOKMARK</div>
                <div className="mt-1 text-sm font-mono font-semibold text-emerald-400">
                  {txBookmark ?? 'none (dry-run)'}
                </div>
              </div>
            </div>

            {healPreview && (
              <div className="rounded-lg border border-[#1E2633] bg-[#080B10] p-3 space-y-1.5">
                <div className="text-[11px] font-mono text-emerald-400">GENERATED MARKDOWN &amp; WIKILINK PATCH DIFF</div>
                <pre className="text-xs font-mono text-slate-300 whitespace-pre-wrap">{healPreview.unifiedDiff}</pre>
              </div>
            )}

            <div className="rounded-lg border border-[#1E2633] bg-[#0B0E14] p-3 space-y-1 font-mono text-xs text-slate-300">
              {txLog.length === 0 ? (
                <div className="text-slate-500">Click "Begin Transaction &amp; Rewire Graph" to trace live edge rewiring &amp; rollback.</div>
              ) : (
                txLog.map((line, i) => <div key={i}>{line}</div>)
              )}
            </div>
          </div>
        )}

        {/* VIEW 5: PLANNER-GUARDED CYPHER 25 CONSOLE + PROFILE TREE */}
        {tab === 'cypher' && (
          <div className="space-y-4">
            <div className="rounded-xl border border-[#1E2633] bg-[#111622] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {PRESET_QUERIES.map((p) => (
                    <button
                      key={p.label}
                      onClick={() => {
                        setCypherInput(p.cypher);
                        setConsoleResult(vault.runQuery(p.cypher, undefined, readOnlyGate));
                      }}
                      className="px-2.5 py-1 rounded border border-[#2A3446] bg-[#0B0E14] text-[11px] font-mono text-slate-300 hover:border-emerald-500/50 hover:text-white"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <label htmlFor="readonly-gate-checkbox" className="flex items-center gap-2 text-xs font-mono text-slate-300 cursor-pointer">
                  <input
                    id="readonly-gate-checkbox"
                    name="readonly-gate"
                    type="checkbox"
                    checked={readOnlyGate}
                    onChange={(e) => setReadOnlyGate(e.target.checked)}
                    className="accent-emerald-500"
                  />
                  Enforce db.classify() Read-Only Gate
                </label>
              </div>

              <textarea
                id="cypher-console-input"
                name="cypher-console"
                aria-label="Cypher query input"
                value={cypherInput}
                onChange={(e) => setCypherInput(e.target.value)}
                rows={5}
                className="w-full rounded-lg border border-[#2A3446] bg-[#0B0E14] p-3 font-mono text-xs text-emerald-200 focus:outline-none focus:border-emerald-500"
              />

              <div className="flex items-center justify-between">
                <button
                  onClick={() => setConsoleResult(vault.runQuery(cypherInput, undefined, readOnlyGate))}
                  className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white flex items-center gap-1.5"
                >
                  <Play className="w-3.5 h-3.5" /> Execute Cypher in WASM
                </button>
                {consoleResult && (
                  <div className="flex items-center gap-3 text-[11px] font-mono text-slate-400">
                    <span>queryType: <strong className="text-white">{consoleResult.queryType}</strong></span>
                    <span>parse: {consoleResult.parseMs.toFixed(2)}ms</span>
                    <span>plan: {consoleResult.planMs.toFixed(2)}ms</span>
                    <span>exec: {consoleResult.executeMs.toFixed(2)}ms</span>
                  </div>
                )}
              </div>
            </div>

            {consoleResult?.plan && <PlanTreeView plan={consoleResult.plan} />}

            {consoleResult?.error ? (
              <div className="rounded-xl border border-red-500/40 bg-red-950/25 p-4 flex items-start gap-2.5 text-xs font-mono text-red-300">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{consoleResult.error}</span>
              </div>
            ) : (
              consoleResult && (
                <div className="rounded-xl border border-[#1E2633] bg-[#111622] overflow-x-auto">
                  <table className="w-full text-left font-mono text-xs">
                    <thead className="border-b border-[#1E2633] bg-[#0B0E14] text-slate-400">
                      <tr>
                        {consoleResult.columns.map((col) => (
                          <th key={col} className="px-3 py-2 font-medium">{col}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1E2633]">
                      {consoleResult.rows.map((row, idx) => (
                        <tr key={idx} className="hover:bg-[#172030]/60">
                          {consoleResult.columns.map((col) => (
                            <td key={col} className="px-3 py-2 text-slate-200 whitespace-nowrap">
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

      <footer className="border-t border-[#1E2633] bg-[#0F141D] px-6 py-2.5 text-[11px] font-mono text-slate-500">
        <div className="max-w-7xl mx-auto flex flex-wrap justify-between gap-2">
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
            Relate 1.6.0 WASM · 422 nodes · 651 relationships · Dual Markdown-Vault + .rl store
          </span>
          <span>Zero external API calls · Client-side Cypher 25 execution</span>
        </div>
      </footer>
    </div>
  );
}

export default App;
