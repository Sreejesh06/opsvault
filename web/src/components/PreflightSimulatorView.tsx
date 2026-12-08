import React, { useEffect, useState } from 'react';
import {
  AlertOctagon,
  CheckCircle2,
  Eye,
  GitBranch,
  History,
  Play,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react';
import type { BrowserOpsVault, PreflightWasmResult } from '../lib/relateEngine';

interface Props {
  vault: BrowserOpsVault;
  services: Array<{ name: string; tier: string; owner: string }>;
}

interface PreflightPreset {
  id: string;
  label: string;
  service: string;
  oldVar: string;
  newVar: string;
  deletePath: string;
  summary: string;
}

const PREFLIGHT_PRESETS: PreflightPreset[] = [
  {
    id: 'jwks-break',
    label: 'Breaking JWKS Keyset Var Rename',
    service: 'jwks-rotator',
    oldVar: 'AUTH_KEYSET_REFRESH_SEC',
    newVar: 'OIDC_RING_TTL_MS',
    deletePath: '',
    summary: 'Rename JWKS key rotation TTL env var ahead of keyset ring migration',
  },
  {
    id: 'envoy-safe',
    label: 'Safe Leaf Access-Log Adjustment',
    service: 'edge-envoy',
    oldVar: '',
    newVar: '',
    deletePath: '',
    summary: 'Adjust structured JSON access log sampling rate',
  },
  {
    id: 'redis-blast',
    label: 'Delete Cache Healthcheck Module',
    service: 'redis-session-cluster',
    oldVar: '',
    newVar: '',
    deletePath: 'src/cache/session_ring.go',
    summary: 'Remove deprecated session ring health probe helper',
  },
];

export const PreflightSimulatorView: React.FC<Props> = ({ vault, services }) => {
  const [service, setService] = useState('jwks-rotator');
  const [oldVar, setOldVar] = useState('AUTH_KEYSET_REFRESH_SEC');
  const [newVar, setNewVar] = useState('OIDC_RING_TTL_MS');
  const [deletePath, setDeletePath] = useState('');
  const [summary, setSummary] = useState('Rename JWKS key rotation TTL env var ahead of keyset ring migration');
  const [result, setResult] = useState<PreflightWasmResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showCypher, setShowCypher] = useState(false);

  const executePreflight = (
    svc = service,
    oVar = oldVar,
    nVar = newVar,
    dPath = deletePath,
    sum = summary,
  ) => {
    try {
      setError(null);
      setResult(vault.runPreflightInWasm(svc, oVar, nVar, sum, dPath));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    executePreflight('jwks-rotator', 'AUTH_KEYSET_REFRESH_SEC', 'OIDC_RING_TTL_MS', '', 'Rename JWKS key rotation TTL env var ahead of keyset ring migration');
    // Run initial baseline scenario once vault boots
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vault]);

  const applyPreset = (preset: PreflightPreset) => {
    setService(preset.service);
    setOldVar(preset.oldVar);
    setNewVar(preset.newVar);
    setDeletePath(preset.deletePath);
    setSummary(preset.summary);
    executePreflight(preset.service, preset.oldVar, preset.newVar, preset.deletePath, preset.summary);
  };

  const verdictStyle = (verdict: PreflightWasmResult['verdict']) => {
    if (verdict === 'BLOCK_DRIFT_AND_HIGH_BLAST') {
      return 'border-red-500/50 bg-red-950/25 text-red-300';
    }
    if (verdict.startsWith('WARN')) {
      return 'border-amber-500/50 bg-amber-950/20 text-amber-300';
    }
    return 'border-emerald-500/45 bg-emerald-950/20 text-emerald-300';
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[#1E2633] bg-[#111622] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-white">
              Pre-Deploy Counterfactual Blast-Radius &amp; Historical Outage Deja-Vu
            </h2>
            <p className="text-xs text-slate-400">
              Injects a synthetic deploy commit inside an uncommitted Relate WASM transaction (<code className="text-emerald-300">db.begin()</code>), detects downstream broken runbooks across 1..4 hops, queries <code className="text-emerald-300">incident_embed</code> for past outage twins, and rolls back cleanly.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {PREFLIGHT_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => applyPreset(p)}
                className="px-2.5 py-1 rounded-md border border-[#2A3446] bg-[#0B0E14] text-[11px] font-mono text-slate-300 hover:border-emerald-500/50 hover:text-white"
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid md:grid-cols-5 gap-3">
          <div>
            <label htmlFor="preflight-service" className="block text-[11px] font-mono text-slate-400 mb-1">
              Target Service
            </label>
            <select
              id="preflight-service"
              name="preflight-service"
              value={service}
              onChange={(e) => setService(e.target.value)}
              className="w-full rounded-lg border border-[#2A3446] bg-[#0B0E14] px-2.5 py-1.5 text-xs font-mono text-white"
            >
              {services.map((s) => (
                <option key={s.name} value={s.name}>
                  {s.name} ({s.tier})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="preflight-old-var" className="block text-[11px] font-mono text-slate-400 mb-1">
              Rename / Drop Env Var
            </label>
            <input
              id="preflight-old-var"
              name="preflight-old-var"
              type="text"
              value={oldVar}
              onChange={(e) => setOldVar(e.target.value)}
              placeholder="AUTH_KEYSET_REFRESH_SEC"
              className="w-full rounded-lg border border-[#2A3446] bg-[#0B0E14] px-2.5 py-1.5 text-xs font-mono text-white"
            />
          </div>

          <div>
            <label htmlFor="preflight-new-var" className="block text-[11px] font-mono text-slate-400 mb-1">
              Replacement Var
            </label>
            <input
              id="preflight-new-var"
              name="preflight-new-var"
              type="text"
              value={newVar}
              onChange={(e) => setNewVar(e.target.value)}
              placeholder="OIDC_RING_TTL_MS"
              className="w-full rounded-lg border border-[#2A3446] bg-[#0B0E14] px-2.5 py-1.5 text-xs font-mono text-white"
            />
          </div>

          <div>
            <label htmlFor="preflight-delete-path" className="block text-[11px] font-mono text-slate-400 mb-1">
              Delete Code Path (opt.)
            </label>
            <input
              id="preflight-delete-path"
              name="preflight-delete-path"
              type="text"
              value={deletePath}
              onChange={(e) => setDeletePath(e.target.value)}
              placeholder="src/auth/oidc_keyset_ring.go"
              className="w-full rounded-lg border border-[#2A3446] bg-[#0B0E14] px-2.5 py-1.5 text-xs font-mono text-white"
            />
          </div>

          <div>
            <label htmlFor="preflight-summary" className="block text-[11px] font-mono text-slate-400 mb-1">
              PR / Change Summary
            </label>
            <input
              id="preflight-summary"
              name="preflight-summary"
              type="text"
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Describe change for Deja-Vu vector search"
              className="w-full rounded-lg border border-[#2A3446] bg-[#0B0E14] px-2.5 py-1.5 text-xs font-mono text-white"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => executePreflight()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3.5 py-1.5 text-xs font-mono font-semibold text-white"
          >
            <Play className="w-3.5 h-3.5" /> Run Counterfactual Preflight (begin → rollback)
          </button>
          <button
            type="button"
            onClick={() => setShowCypher((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#2A3446] bg-[#0B0E14] px-3 py-1.5 text-xs font-mono text-slate-300 hover:border-slate-500"
          >
            <Eye className="w-3.5 h-3.5" /> {showCypher ? 'Hide Cypher' : 'View Preflight Cypher'}
          </button>
        </div>

        {showCypher && result && (
          <pre className="rounded-lg border border-[#1E2633] bg-[#080B10] p-3 text-[11px] font-mono text-emerald-300 overflow-x-auto whitespace-pre-wrap">
            {result.preflightCypher}
          </pre>
        )}

        {error && (
          <div className="rounded-lg border border-red-500/40 bg-red-950/25 p-3 text-xs font-mono text-red-300">
            {error}
          </div>
        )}
      </div>

      {result && (
        <div className="space-y-4">
          <div className={`rounded-xl border p-4 flex flex-wrap items-center justify-between gap-3 ${verdictStyle(result.verdict)}`}>
            <div className="space-y-1">
              <div className="flex items-center gap-2 font-mono text-sm font-bold">
                {result.verdict === 'SAFE_TO_DEPLOY' ? (
                  <CheckCircle2 className="w-4 h-4" />
                ) : (
                  <AlertOctagon className="w-4 h-4" />
                )}
                VERDICT: {result.verdict}
              </div>
              <p className="text-xs opacity-90">{result.verdictReason}</p>
            </div>
            <div className="flex items-center gap-2 text-[11px] font-mono">
              <span className="inline-flex items-center gap-1 rounded bg-black/30 px-2.5 py-1 border border-white/10">
                <RotateCcw className="w-3 h-3" />
                rolled_back={String(result.rolledBack)} · clean={String(result.syntheticCommitCleaned)}
              </span>
              <span className="rounded bg-black/30 px-2.5 py-1 border border-white/10">
                {result.elapsedMs} ms
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <div className="rounded-xl border border-[#1E2633] bg-[#111622] p-3">
              <div className="text-[11px] font-mono text-slate-400">DOWNSTREAM SERVICES</div>
              <div className="mt-1 text-lg font-mono font-semibold text-white">{result.downstreamServices.length}</div>
              <div className="text-[11px] text-slate-400 font-mono">1..5 hop callers</div>
            </div>
            <div className="rounded-xl border border-[#1E2633] bg-[#111622] p-3">
              <div className="text-[11px] font-mono text-slate-400">EDGE EXPOSED</div>
              <div className="mt-1 text-lg font-mono font-semibold text-amber-300">{result.edgeExposed.length}</div>
              <div className="text-[11px] text-slate-400 font-mono truncate">
                {result.edgeExposed.join(', ') || 'None'}
              </div>
            </div>
            <div className="rounded-xl border border-[#1E2633] bg-[#111622] p-3">
              <div className="text-[11px] font-mono text-slate-400">BLIND-SPOT SERVICES</div>
              <div className="mt-1 text-lg font-mono font-semibold text-red-300">{result.blindSpotServices.length}</div>
              <div className="text-[11px] text-slate-400 font-mono truncate">
                {result.blindSpotServices.join(', ') || 'All guarded'}
              </div>
            </div>
            <div className="rounded-xl border border-[#1E2633] bg-[#111622] p-3">
              <div className="text-[11px] font-mono text-slate-400">COLLATERAL TEAMS</div>
              <div className="mt-1 text-lg font-mono font-semibold text-indigo-300">{result.collateralTeamsSpared.length}</div>
              <div className="text-[11px] text-slate-400 font-mono truncate">
                {result.collateralTeamsSpared.join(', ') || 'Owner only'}
              </div>
            </div>
            <div className="rounded-xl border border-[#1E2633] bg-[#111622] p-3">
              <div className="text-[11px] font-mono text-slate-400">NEWLY BROKEN RUNBOOKS</div>
              <div className="mt-1 text-lg font-mono font-semibold text-red-400">{result.newlyBrokenRunbooks.length}</div>
              <div className="text-[11px] text-slate-400 font-mono">Direct + transitive</div>
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            <div className="rounded-xl border border-[#1E2633] bg-[#111622] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-mono font-semibold text-red-400">
                  <ShieldAlert className="w-4 h-4" /> RUNBOOKS BROKEN INSIDE TRANSACTION
                </span>
                <span className="text-[11px] font-mono text-slate-400">
                  {result.newlyBrokenRunbooks.length} finding(s)
                </span>
              </div>
              {result.newlyBrokenRunbooks.length === 0 ? (
                <p className="text-xs font-mono text-emerald-300/80">
                  No direct or transitive runbook references were invalidated by this change.
                </p>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                  {result.newlyBrokenRunbooks.map((rb, idx) => (
                    <div
                      key={`${rb.runbook}-${rb.driftKind}-${idx}`}
                      className="rounded-lg border border-red-500/25 bg-[#0B0E14] p-2.5 text-xs font-mono space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-white font-semibold">{rb.runbook}</span>
                        <span className="px-1.5 py-0.5 rounded bg-red-500/15 text-red-300 text-[10px]">
                          {rb.driftKind} · hop {rb.hopDistance}
                        </span>
                      </div>
                      <div className="text-slate-400">
                        Service: <span className="text-sky-300">{rb.service}</span> · Symbol:{' '}
                        <span className="text-amber-300">{rb.targetSymbol}</span>
                        {rb.suggestedReplacement ? (
                          <> → <span className="text-emerald-300">{rb.suggestedReplacement}</span></>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-[#1E2633] bg-[#111622] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-mono font-semibold text-indigo-300">
                  <History className="w-4 h-4" /> HISTORICAL OUTAGE DEJA-VU (incident_embed)
                </span>
                <span className="text-[11px] font-mono text-slate-400">Vector + Blast Overlap</span>
              </div>
              <div className="space-y-2">
                {result.historicalDejavu.map((inc) => (
                  <div
                    key={inc.incident}
                    className="rounded-lg border border-[#1E2633] bg-[#0B0E14] p-2.5 text-xs font-mono space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-white font-semibold">{inc.incident}</span>
                      <span className="text-[11px] text-indigo-300">
                        sim={inc.similarityScore.toFixed(3)} · MTTR {inc.mttrMinutes}m · {inc.severity}
                      </span>
                    </div>
                    <div className="text-slate-300">{inc.title}</div>
                    <div className="text-[11px] text-slate-400 flex flex-wrap gap-2">
                      {inc.sharedBlastServices.length > 0 && (
                        <span className="text-amber-300">
                          Overlap: {inc.sharedBlastServices.join(', ')}
                        </span>
                      )}
                      {inc.resolvedRunbook && (
                        <span className="text-emerald-300">Fix: {inc.resolvedRunbook}</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {result.downstreamServices.length > 0 && (
            <div className="rounded-xl border border-[#1E2633] bg-[#111622] p-4 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-mono font-semibold text-slate-300">
                <GitBranch className="w-4 h-4 text-emerald-400" /> AFFECTED DOWNSTREAM BLAST RADIUS
              </div>
              <div className="grid sm:grid-cols-2 md:grid-cols-4 gap-2">
                {result.downstreamServices.map((d) => (
                  <div
                    key={d.service}
                    className="rounded-lg border border-[#1E2633] bg-[#0B0E14] px-3 py-2 text-xs font-mono"
                  >
                    <div className="text-white font-semibold truncate">{d.service}</div>
                    <div className="text-[11px] text-slate-400">
                      hop {d.hopDistance} · {d.tier} · owner:{d.owner}
                    </div>
                    <div className={`text-[11px] mt-0.5 ${d.runbookCount === 0 ? 'text-red-400' : 'text-emerald-400'}`}>
                      {d.runbookCount === 0 ? 'Blind spot (0 runbooks)' : `${d.runbookCount} runbook(s)`}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
