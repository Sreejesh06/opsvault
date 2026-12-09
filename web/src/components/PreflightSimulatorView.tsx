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
    // Run baseline counterfactual check once vault boots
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

  return (
    <div className="flex flex-col flex-1 h-full bg-[#18191E]">
      {/* Top Action & Preset Strip */}
      <div className="px-4 py-2.5 border-b border-white/[0.07] flex flex-wrap items-center justify-between gap-2 bg-[#18191E]">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-medium text-[#F2F3F5] mr-1">Scenarios</span>
          {PREFLIGHT_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => applyPreset(p)}
              className="px-2.5 py-1 rounded-md border border-white/[0.08] bg-[#15161B] hover:border-white/20 text-[11px] font-mono text-[#A1A1AA] hover:text-[#F2F3F5] transition-colors duration-150"
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowCypher((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.08] bg-[#15161B] hover:border-white/20 px-2.5 py-1 text-xs font-mono text-[#A1A1AA] hover:text-[#F2F3F5] transition-colors duration-150"
          >
            <IconTerminal size={12} /> {showCypher ? 'Hide Cypher' : 'View Cypher'}
          </button>
          <button
            type="button"
            onClick={() => executePreflight()}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#EDEDEF] hover:bg-white px-3 py-1 text-xs font-medium text-[#141519] transition-colors duration-150"
          >
            <IconPlay size={11} /> Run counterfactual preflight (begin → rollback)
          </button>
        </div>
      </div>

      {/* Proposed Change Inputs Strip */}
      <div className="px-4 py-3 border-b border-white/[0.07] bg-[#15161B] grid sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
        <div>
          <label htmlFor="preflight-service" className="block text-[11px] text-[#71717A] mb-1">
            Target service
          </label>
          <select
            id="preflight-service"
            name="preflight-service"
            value={service}
            onChange={(e) => setService(e.target.value)}
            className="w-full rounded-md border border-white/[0.09] bg-[#18191E] px-2.5 py-1.5 text-xs font-mono text-[#F2F3F5] focus:outline-none focus:border-[#E59A59]"
          >
            {services.map((s) => (
              <option key={s.name} value={s.name} className="bg-[#18191E] text-[#F2F3F5]">
                {s.name} ({s.tier})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="preflight-old-var" className="block text-[11px] text-[#71717A] mb-1">
            Rename / drop env var
          </label>
          <input
            id="preflight-old-var"
            name="preflight-old-var"
            type="text"
            value={oldVar}
            onChange={(e) => setOldVar(e.target.value)}
            placeholder="AUTH_KEYSET_REFRESH_SEC"
            className="w-full rounded-md border border-white/[0.09] bg-[#18191E] px-2.5 py-1.5 text-xs font-mono text-[#F2F3F5] placeholder:text-[#71717A] focus:outline-none focus:border-[#E59A59]"
          />
        </div>

        <div>
          <label htmlFor="preflight-new-var" className="block text-[11px] text-[#71717A] mb-1">
            Replacement var
          </label>
          <input
            id="preflight-new-var"
            name="preflight-new-var"
            type="text"
            value={newVar}
            onChange={(e) => setNewVar(e.target.value)}
            placeholder="OIDC_RING_TTL_MS"
            className="w-full rounded-md border border-white/[0.09] bg-[#18191E] px-2.5 py-1.5 text-xs font-mono text-[#F2F3F5] placeholder:text-[#71717A] focus:outline-none focus:border-[#E59A59]"
          />
        </div>

        <div>
          <label htmlFor="preflight-delete-path" className="block text-[11px] text-[#71717A] mb-1">
            Delete code path (opt.)
          </label>
          <input
            id="preflight-delete-path"
            name="preflight-delete-path"
            type="text"
            value={deletePath}
            onChange={(e) => setDeletePath(e.target.value)}
            placeholder="src/auth/oidc_keyset_ring.go"
            className="w-full rounded-md border border-white/[0.09] bg-[#18191E] px-2.5 py-1.5 text-xs font-mono text-[#F2F3F5] placeholder:text-[#71717A] focus:outline-none focus:border-[#E59A59]"
          />
        </div>

        <div>
          <label htmlFor="preflight-summary" className="block text-[11px] text-[#71717A] mb-1">
            PR / change summary
          </label>
          <input
            id="preflight-summary"
            name="preflight-summary"
            type="text"
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="Describe change for vector match"
            className="w-full rounded-md border border-white/[0.09] bg-[#18191E] px-2.5 py-1.5 text-xs font-mono text-[#F2F3F5] placeholder:text-[#71717A] focus:outline-none focus:border-[#E59A59]"
          />
        </div>
      </div>

      {showCypher && result && (
        <pre className="px-4 py-3 border-b border-white/[0.07] bg-[#15161B] text-[11px] font-mono text-[#A1A1AA] overflow-x-auto whitespace-pre-wrap">
          {result.preflightCypher}
        </pre>
      )}

      {error && (
        <div className="px-4 py-3 border-b border-white/[0.07] bg-[#F06E6E]/10 text-xs font-mono text-[#F06E6E]">
          {error}
        </div>
      )}

      {result && (
        <>
          {/* Verdict & Rollback Confirmation Strip */}
          <div
            className={`px-4 py-3 border-b border-white/[0.07] flex flex-wrap items-center justify-between gap-3 ${
              result.verdict === 'BLOCK_DRIFT_AND_HIGH_BLAST'
                ? 'bg-[#F06E6E]/[0.08]'
                : result.verdict.startsWith('WARN')
                  ? 'bg-[#E59A59]/[0.08]'
                  : 'bg-[#3ECF8E]/[0.07]'
            }`}
          >
            <div className="flex flex-wrap items-center gap-2.5">
              {result.verdict === 'SAFE_TO_DEPLOY' ? (
                <IconCheck size={15} className="text-[#3ECF8E]" />
              ) : (
                <IconAlert
                  size={15}
                  className={result.verdict.startsWith('BLOCK') ? 'text-[#F06E6E]' : 'text-[#E59A59]'}
                />
              )}
              <span
                className={`font-mono text-xs font-medium ${
                  result.verdict === 'SAFE_TO_DEPLOY'
                    ? 'text-[#3ECF8E]'
                    : result.verdict.startsWith('BLOCK')
                      ? 'text-[#F06E6E]'
                      : 'text-[#E59A59]'
                }`}
              >
                VERDICT: {result.verdict}
              </span>
              <span className="text-xs text-[#A1A1AA]">{result.verdictReason}</span>
            </div>

            <div className="flex items-center gap-3 text-[11px] font-mono text-[#A1A1AA] tabular-nums">
              <span className="inline-flex items-center gap-1.5">
                <IconRollback size={12} className="text-[#3ECF8E]" />
                rolled_back={String(result.rolledBack)} · clean={String(result.syntheticCommitCleaned)}
              </span>
              <span>{result.elapsedMs} ms</span>
            </div>
          </div>

          {/* Inline Hairline-Divided Metric Bar */}
          <div className="border-b border-white/[0.07] bg-[#18191E] grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.07]">
            <div className="px-4 py-2.5">
              <div className="text-[11px] text-[#71717A]">Downstream callers</div>
              <div className="text-sm font-mono font-medium text-[#F2F3F5] tabular-nums mt-0.5">
                {result.downstreamServices.length} service(s)
              </div>
            </div>
            <div className="px-4 py-2.5">
              <div className="text-[11px] text-[#71717A]">Edge exposed</div>
              <div className="text-sm font-mono font-medium text-[#E59A59] tabular-nums mt-0.5 truncate">
                {result.edgeExposed.length} ({result.edgeExposed.join(', ') || 'none'})
              </div>
            </div>
            <div className="px-4 py-2.5">
              <div className="text-[11px] text-[#71717A]">Blind-spot services</div>
              <div className="text-sm font-mono font-medium text-[#F2F3F5] tabular-nums mt-0.5 truncate">
                {result.blindSpotServices.length} ({result.blindSpotServices.join(', ') || 'all guarded'})
              </div>
            </div>
            <div className="px-4 py-2.5">
              <div className="text-[11px] text-[#71717A]">Collateral teams</div>
              <div className="text-sm font-mono font-medium text-[#F2F3F5] tabular-nums mt-0.5 truncate">
                {result.collateralTeamsSpared.length} ({result.collateralTeamsSpared.join(', ') || 'owner only'})
              </div>
            </div>
            <div className="px-4 py-2.5">
              <div className="text-[11px] text-[#71717A]">Broken inside tx</div>
              <div className="text-sm font-mono font-medium text-[#F06E6E] tabular-nums mt-0.5">
                {result.newlyBrokenRunbooks.length} check(s)
              </div>
            </div>
          </div>

          {/* Main Split Results Pane */}
          <div className="grid lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-white/[0.07] flex-1">
            {/* Left: Invalidated Runbooks + Downstream Callers */}
            <div className="p-4 space-y-4 bg-[#18191E]">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#F2F3F5]">Runbooks invalidated in transaction</span>
                  <span className="text-[11px] font-mono text-[#71717A] tabular-nums">
                    {result.newlyBrokenRunbooks.length} finding(s)
                  </span>
                </div>

                {result.newlyBrokenRunbooks.length === 0 ? (
                  <div className="text-xs font-mono text-[#3ECF8E] py-3">
                    No direct or transitive runbook references were invalidated by this change.
                  </div>
                ) : (
                  <div className="divide-y divide-white/[0.06] border border-white/[0.07] rounded-md bg-[#15161B] max-h-64 overflow-y-auto">
                    {result.newlyBrokenRunbooks.map((rb, idx) => (
                      <div key={`${rb.runbook}-${rb.driftKind}-${idx}`} className="px-3 py-2 text-xs font-mono space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#F2F3F5] font-medium">{rb.runbook}</span>
                          <span className="px-1.5 py-0.5 rounded bg-[#F06E6E]/12 text-[#F06E6E] text-[10px] tabular-nums">
                            {rb.driftKind} · hop {rb.hopDistance}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#71717A]">
                          {rb.service} · <span className="text-[#E59A59]">{rb.targetSymbol}</span>
                          {rb.suggestedReplacement ? (
                            <> → <span className="text-[#3ECF8E]">{rb.suggestedReplacement}</span></>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {result.downstreamServices.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-white/[0.07]">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-[#A1A1AA]">
                    <IconGraph size={13} className="text-[#3ECF8E]" /> Downstream blast radius
                  </div>
                  <div className="grid sm:grid-cols-2 gap-1.5">
                    {result.downstreamServices.map((d) => (
                      <div
                        key={d.service}
                        className="rounded-md border border-white/[0.07] bg-[#15161B] px-2.5 py-1.5 text-[11px] font-mono flex items-center justify-between gap-2"
                      >
                        <div className="truncate">
                          <div className="text-[#F2F3F5] truncate">{d.service}</div>
                          <div className="text-[10px] text-[#71717A] tabular-nums">
                            hop {d.hopDistance} · {d.owner}
                          </div>
                        </div>
                        <span className={`shrink-0 tabular-nums ${d.runbookCount === 0 ? 'text-[#F06E6E]' : 'text-[#3ECF8E]'}`}>
                          {d.runbookCount === 0 ? '0 rb' : `${d.runbookCount} rb`}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Right: Historical Outage Deja-Vu */}
            <div className="p-4 space-y-3 bg-[#1B1D23]">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-medium text-[#F2F3F5]">
                  <IconHistory size={13} className="text-[#E59A59]" /> Historical outage deja-vu (incident_embed)
                </span>
                <span className="text-[11px] font-mono text-[#71717A]">Vector + blast overlap</span>
              </div>
              <div className="divide-y divide-white/[0.07] border border-white/[0.07] rounded-md bg-[#15161B]">
                {result.historicalDejavu.map((inc) => (
                  <div key={inc.incident} className="p-3 text-xs font-mono space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#F2F3F5] font-medium">{inc.incident}</span>
                      <span className="text-[11px] text-[#E59A59] tabular-nums">
                        sim={inc.similarityScore.toFixed(3)} · MTTR {inc.mttrMinutes}m · {inc.severity}
                      </span>
                    </div>
                    <div className="text-[#A1A1AA] font-sans">{inc.title}</div>
                    <div className="text-[11px] text-[#71717A] flex flex-wrap gap-2">
                      {inc.sharedBlastServices.length > 0 && (
                        <span className="text-[#E59A59]">
                          Overlap: {inc.sharedBlastServices.join(', ')}
                        </span>
                      )}
                      {inc.resolvedRunbook && (
                        <span className="text-[#3ECF8E]">Fix: {inc.resolvedRunbook}</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
