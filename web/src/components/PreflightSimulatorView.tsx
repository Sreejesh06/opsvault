import React, { useEffect, useState } from 'react';
import {
  IconAlert,
  IconCheck,
  IconGraph,
  IconHistory,
  IconPlay,
  IconRollback,
  IconTerminal,
} from './StudioIcons';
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
    executePreflight(
      'jwks-rotator',
      'AUTH_KEYSET_REFRESH_SEC',
      'OIDC_RING_TTL_MS',
      '',
      'Rename JWKS key rotation TTL env var ahead of keyset ring migration',
    );
    // Run initial baseline counterfactual check once vault boots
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
      return 'border-[#E40014]/45 bg-[#E40014]/12 text-[#FF8A94]';
    }
    if (verdict.startsWith('WARN')) {
      return 'border-[#D25611]/50 bg-[#D25611]/12 text-[#E8804A]';
    }
    return 'border-[#00C950]/45 bg-[#00C950]/12 text-[#00C950]';
  };

  return (
    <div className="space-y-4">
      <div className="surface-card p-4 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="kicker-mono mb-1">Counterfactual deploy gate</div>
            <h2 className="text-[15px] font-medium text-[#FAFAFA]">
              Pre-deploy blast radius &amp; historical outage deja-vu
            </h2>
            <p className="text-xs text-[#737373] mt-1 max-w-[68ch]">
              Opens an uncommitted Relate WASM transaction (<code className="text-[#BEBEBE]">db.begin()</code>), detects direct and 1..4 hop downstream runbook breakage, queries <code className="text-[#BEBEBE]">incident_embed</code> for similar past outages, and guarantees clean rollback.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {PREFLIGHT_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => applyPreset(p)}
                className="px-2.5 py-1 rounded-[6px] border border-white/[0.08] bg-[#0B0B0B] text-[11px] font-mono text-[#BEBEBE] hover:border-[#E8804A]/60 hover:text-[#FAFAFA] transition-colors duration-150"
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid md:grid-cols-5 gap-3">
          <div>
            <label htmlFor="preflight-service" className="block text-[11px] font-mono text-[#737373] mb-1">
              Target service
            </label>
            <select
              id="preflight-service"
              name="preflight-service"
              value={service}
              onChange={(e) => setService(e.target.value)}
              className="w-full surface-inset px-2.5 py-1.5 text-xs font-mono text-[#FAFAFA] focus:outline-none focus:border-[#E8804A]"
            >
              {services.map((s) => (
                <option key={s.name} value={s.name} className="bg-[#121212] text-[#FAFAFA]">
                  {s.name} ({s.tier})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="preflight-old-var" className="block text-[11px] font-mono text-[#737373] mb-1">
              Rename / drop var
            </label>
            <input
              id="preflight-old-var"
              name="preflight-old-var"
              type="text"
              value={oldVar}
              onChange={(e) => setOldVar(e.target.value)}
              placeholder="AUTH_KEYSET_REFRESH_SEC"
              className="w-full surface-inset px-2.5 py-1.5 text-xs font-mono text-[#FAFAFA] placeholder:text-[#737373] focus:outline-none focus:border-[#E8804A]"
            />
          </div>

          <div>
            <label htmlFor="preflight-new-var" className="block text-[11px] font-mono text-[#737373] mb-1">
              Replacement var
            </label>
            <input
              id="preflight-new-var"
              name="preflight-new-var"
              type="text"
              value={newVar}
              onChange={(e) => setNewVar(e.target.value)}
              placeholder="OIDC_RING_TTL_MS"
              className="w-full surface-inset px-2.5 py-1.5 text-xs font-mono text-[#FAFAFA] placeholder:text-[#737373] focus:outline-none focus:border-[#E8804A]"
            />
          </div>

          <div>
            <label htmlFor="preflight-delete-path" className="block text-[11px] font-mono text-[#737373] mb-1">
              Delete code path (opt.)
            </label>
            <input
              id="preflight-delete-path"
              name="preflight-delete-path"
              type="text"
              value={deletePath}
              onChange={(e) => setDeletePath(e.target.value)}
              placeholder="src/auth/oidc_keyset_ring.go"
              className="w-full surface-inset px-2.5 py-1.5 text-xs font-mono text-[#FAFAFA] placeholder:text-[#737373] focus:outline-none focus:border-[#E8804A]"
            />
          </div>

          <div>
            <label htmlFor="preflight-summary" className="block text-[11px] font-mono text-[#737373] mb-1">
              PR / change summary
            </label>
            <input
              id="preflight-summary"
              name="preflight-summary"
              type="text"
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Describe change for vector lookup"
              className="w-full surface-inset px-2.5 py-1.5 text-xs font-mono text-[#FAFAFA] placeholder:text-[#737373] focus:outline-none focus:border-[#E8804A]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => executePreflight()}
            className="inline-flex items-center gap-1.5 rounded-[6px] bg-[#FAFAFA] hover:bg-[#E5E5E5] px-3.5 py-1.5 text-xs font-mono text-[#0A0A0A] transition-colors duration-150"
          >
            <IconPlay size={12} /> Run counterfactual preflight (begin → rollback)
          </button>
          <button
            type="button"
            onClick={() => setShowCypher((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-[6px] border border-white/10 bg-[#0B0B0B] hover:border-white/25 px-3 py-1.5 text-xs font-mono text-[#BEBEBE] transition-colors duration-150"
          >
            <IconTerminal size={13} /> {showCypher ? 'Hide Cypher' : 'View preflight Cypher'}
          </button>
        </div>

        {showCypher && result && (
          <pre className="surface-inset p-3 text-[11px] font-mono text-[#BEBEBE] overflow-x-auto whitespace-pre-wrap">
            {result.preflightCypher}
          </pre>
        )}

        {error && (
          <div className="rounded-lg border border-[#E40014]/45 bg-[#E40014]/12 p-3 text-xs font-mono text-[#FF8A94]">
            {error}
          </div>
        )}
      </div>

      {result && (
        <div className="space-y-4">
          <div className={`rounded-[10px] border p-4 flex flex-wrap items-center justify-between gap-3 ${verdictStyle(result.verdict)}`}>
            <div className="space-y-1">
              <div className="flex items-center gap-2 font-mono text-sm font-medium">
                {result.verdict === 'SAFE_TO_DEPLOY' ? (
                  <IconCheck size={15} />
                ) : (
                  <IconAlert size={15} />
                )}
                VERDICT: {result.verdict}
              </div>
              <p className="text-xs opacity-90">{result.verdictReason}</p>
            </div>
            <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums">
              <span className="inline-flex items-center gap-1.5 rounded-[5px] bg-black/35 px-2.5 py-1 border border-white/10">
                <IconRollback size={12} />
                rolled_back={String(result.rolledBack)} · clean={String(result.syntheticCommitCleaned)}
              </span>
              <span className="rounded-[5px] bg-black/35 px-2.5 py-1 border border-white/10">
                {result.elapsedMs} ms
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <div className="surface-card p-3.5">
              <div className="kicker-mono text-[#737373]">Downstream services</div>
              <div className="mt-1 text-lg font-mono font-medium text-[#FAFAFA] tabular-nums">{result.downstreamServices.length}</div>
              <div className="text-[11px] text-[#737373] font-mono">1..5 hop callers</div>
            </div>
            <div className="surface-card p-3.5">
              <div className="kicker-mono text-[#737373]">Edge exposed</div>
              <div className="mt-1 text-lg font-mono font-medium text-[#E8804A] tabular-nums">{result.edgeExposed.length}</div>
              <div className="text-[11px] text-[#737373] font-mono truncate">
                {result.edgeExposed.join(', ') || 'None'}
              </div>
            </div>
            <div className="surface-card p-3.5">
              <div className="kicker-mono text-[#737373]">Blind spots</div>
              <div className="mt-1 text-lg font-mono font-medium text-[#FF8A94] tabular-nums">{result.blindSpotServices.length}</div>
              <div className="text-[11px] text-[#737373] font-mono truncate">
                {result.blindSpotServices.join(', ') || 'All guarded'}
              </div>
            </div>
            <div className="surface-card p-3.5">
              <div className="kicker-mono text-[#737373]">Collateral teams</div>
              <div className="mt-1 text-lg font-mono font-medium text-[#FAFAFA] tabular-nums">{result.collateralTeamsSpared.length}</div>
              <div className="text-[11px] text-[#737373] font-mono truncate">
                {result.collateralTeamsSpared.join(', ') || 'Owner only'}
              </div>
            </div>
            <div className="surface-card p-3.5">
              <div className="kicker-mono text-[#737373]">Newly broken runbooks</div>
              <div className="mt-1 text-lg font-mono font-medium text-[#FF6B78] tabular-nums">{result.newlyBrokenRunbooks.length}</div>
              <div className="text-[11px] text-[#737373] font-mono">Direct + transitive</div>
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            <div className="surface-card p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-mono font-medium text-[#FF8A94]">
                  <IconAlert size={14} /> Runbooks broken inside transaction
                </span>
                <span className="text-[11px] font-mono text-[#737373] tabular-nums">
                  {result.newlyBrokenRunbooks.length} finding(s)
                </span>
              </div>
              {result.newlyBrokenRunbooks.length === 0 ? (
                <p className="text-xs font-mono text-[#00C950]">
                  No direct or transitive runbook references were invalidated by this change.
                </p>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                  {result.newlyBrokenRunbooks.map((rb, idx) => (
                    <div
                      key={`${rb.runbook}-${rb.driftKind}-${idx}`}
                      className="surface-inset border-[#E40014]/25 p-2.5 text-xs font-mono space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#FAFAFA] font-medium">{rb.runbook}</span>
                        <span className="px-1.5 py-0.5 rounded bg-[#E40014]/15 text-[#FF8A94] text-[10px] tabular-nums">
                          {rb.driftKind} · hop {rb.hopDistance}
                        </span>
                      </div>
                      <div className="text-[#737373]">
                        Service: <span className="text-[#BEBEBE]">{rb.service}</span> · Symbol:{' '}
                        <span className="text-[#E8804A]">{rb.targetSymbol}</span>
                        {rb.suggestedReplacement ? (
                          <> → <span className="text-[#00C950]">{rb.suggestedReplacement}</span></>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="surface-card p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-mono font-medium text-[#E8804A]">
                  <IconHistory size={14} /> Historical outage deja-vu (incident_embed)
                </span>
                <span className="text-[11px] font-mono text-[#737373]">Vector + blast overlap</span>
              </div>
              <div className="space-y-2">
                {result.historicalDejavu.map((inc) => (
                  <div
                    key={inc.incident}
                    className="surface-inset p-2.5 text-xs font-mono space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#FAFAFA] font-medium">{inc.incident}</span>
                      <span className="text-[11px] text-[#E8804A] tabular-nums">
                        sim={inc.similarityScore.toFixed(3)} · MTTR {inc.mttrMinutes}m · {inc.severity}
                      </span>
                    </div>
                    <div className="text-[#BEBEBE]">{inc.title}</div>
                    <div className="text-[11px] text-[#737373] flex flex-wrap gap-2">
                      {inc.sharedBlastServices.length > 0 && (
                        <span className="text-[#E8804A]">
                          Overlap: {inc.sharedBlastServices.join(', ')}
                        </span>
                      )}
                      {inc.resolvedRunbook && (
                        <span className="text-[#00C950]">Fix: {inc.resolvedRunbook}</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {result.downstreamServices.length > 0 && (
            <div className="surface-card p-4 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-mono font-medium text-[#BEBEBE]">
                <IconGraph size={14} className="text-[#00C950]" /> Affected downstream blast radius
              </div>
              <div className="grid sm:grid-cols-2 md:grid-cols-4 gap-2">
                {result.downstreamServices.map((d) => (
                  <div
                    key={d.service}
                    className="surface-inset px-3 py-2 text-xs font-mono"
                  >
                    <div className="text-[#FAFAFA] font-medium truncate">{d.service}</div>
                    <div className="text-[11px] text-[#737373] tabular-nums">
                      hop {d.hopDistance} · {d.tier} · owner: {d.owner}
                    </div>
                    <div className={`text-[11px] mt-0.5 tabular-nums ${d.runbookCount === 0 ? 'text-[#FF8A94]' : 'text-[#00C950]'}`}>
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
