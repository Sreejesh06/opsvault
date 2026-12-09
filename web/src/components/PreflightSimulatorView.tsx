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
    label: 'Rename auth env var',
    service: 'jwks-rotator',
    oldVar: 'AUTH_KEYSET_REFRESH_SEC',
    newVar: 'OIDC_RING_TTL_MS',
    deletePath: '',
    summary: 'Rename JWKS key rotation TTL env var ahead of keyset ring migration',
  },
  {
    id: 'envoy-safe',
    label: 'Safe proxy log change',
    service: 'edge-envoy',
    oldVar: '',
    newVar: '',
    deletePath: '',
    summary: 'Adjust structured JSON access log sampling rate',
  },
  {
    id: 'redis-blast',
    label: 'Remove cache health module',
    service: 'redis-session-cluster',
    oldVar: '',
    newVar: '',
    deletePath: 'src/cache/session_ring.go',
    summary: 'Remove deprecated session ring health probe helper',
  },
];

function humanVerdictHeadline(verdict: string): string {
  if (verdict === 'SAFE_TO_DEPLOY') {
    return 'Safe to deploy — no broken runbooks or high-risk callers';
  }
  if (verdict.startsWith('BLOCK')) {
    return 'Deploy blocked — breaks runbooks on a high-impact dependency';
  }
  return 'Deploy warning — review downstream impact before merging';
}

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
    <div className="panel-fade flex flex-col flex-1 h-full bg-[#18191E]">
      {/* Header & Scenarios */}
      <div className="px-4 py-3 border-b border-white/[0.075] flex flex-wrap items-center justify-between gap-3 bg-[#18191E]">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="studio-view-title mr-2">Pre-deploy check</h2>
          <div className="inline-flex flex-wrap rounded-lg border border-white/[0.08] bg-[#15161B] p-0.5 gap-0.5">
            {PREFLIGHT_PRESETS.map((p) => {
              const isMatch = p.service === service && p.oldVar === oldVar && p.deletePath === deletePath;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyPreset(p)}
                  className={`btn-press px-2.5 py-1 rounded-[6px] text-[12px] font-medium ${
                    isMatch
                      ? 'bg-[#262932] text-[#F4F4F6]'
                      : 'text-[#A1A1AA] hover:text-[#F4F4F6]'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowCypher((v) => !v)}
            className="btn-press inline-flex items-center gap-1.5 rounded-md border border-white/[0.09] bg-[#15161B] hover:border-white/25 px-2.5 py-1.5 text-[12px] font-medium text-[#A1A1AA] hover:text-[#F4F4F6]"
          >
            <IconTerminal size={12} /> {showCypher ? 'Hide query' : 'Inspect query'}
          </button>
          <button
            type="button"
            onClick={() => executePreflight()}
            className="btn-press inline-flex items-center gap-1.5 rounded-md bg-[#F4F4F6] hover:bg-white px-3.5 py-1.5 text-[12.5px] font-medium text-[#131417]"
          >
            <IconPlay size={11} /> Run dry-run check
          </button>
        </div>
      </div>

      {/* Change Inputs */}
      <div className="px-4 py-3 border-b border-white/[0.075] bg-[#15161B] grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div>
          <label htmlFor="preflight-service" className="block text-[12px] font-medium text-[#A1A1AA] mb-1">
            Service
          </label>
          <select
            id="preflight-service"
            name="preflight-service"
            value={service}
            onChange={(e) => setService(e.target.value)}
            className="w-full rounded-md border border-white/[0.09] bg-[#18191E] px-2.5 py-1.5 text-[12.5px] font-medium text-[#F4F4F6] focus:outline-none focus:border-[#E59A59]"
          >
            {services.map((s) => (
              <option key={s.name} value={s.name} className="bg-[#18191E] text-[#F4F4F6]">
                {s.name} ({s.tier})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="preflight-old-var" className="block text-[12px] font-medium text-[#A1A1AA] mb-1">
            Old env variable
          </label>
          <input
            id="preflight-old-var"
            name="preflight-old-var"
            type="text"
            value={oldVar}
            onChange={(e) => setOldVar(e.target.value)}
            placeholder="AUTH_KEYSET_REFRESH_SEC"
            className="w-full rounded-md border border-white/[0.09] bg-[#18191E] px-2.5 py-1.5 text-[12px] font-mono text-[#F4F4F6] placeholder:text-[#71717A] focus:outline-none focus:border-[#E59A59]"
          />
        </div>

        <div>
          <label htmlFor="preflight-new-var" className="block text-[12px] font-medium text-[#A1A1AA] mb-1">
            New env variable
          </label>
          <input
            id="preflight-new-var"
            name="preflight-new-var"
            type="text"
            value={newVar}
            onChange={(e) => setNewVar(e.target.value)}
            placeholder="OIDC_RING_TTL_MS"
            className="w-full rounded-md border border-white/[0.09] bg-[#18191E] px-2.5 py-1.5 text-[12px] font-mono text-[#F4F4F6] placeholder:text-[#71717A] focus:outline-none focus:border-[#E59A59]"
          />
        </div>

        <div>
          <label htmlFor="preflight-delete-path" className="block text-[12px] font-medium text-[#A1A1AA] mb-1">
            Deleted file (optional)
          </label>
          <input
            id="preflight-delete-path"
            name="preflight-delete-path"
            type="text"
            value={deletePath}
            onChange={(e) => setDeletePath(e.target.value)}
            placeholder="src/auth/oidc_keyset_ring.go"
            className="w-full rounded-md border border-white/[0.09] bg-[#18191E] px-2.5 py-1.5 text-[12px] font-mono text-[#F4F4F6] placeholder:text-[#71717A] focus:outline-none focus:border-[#E59A59]"
          />
        </div>

        <div>
          <label htmlFor="preflight-summary" className="block text-[12px] font-medium text-[#A1A1AA] mb-1">
            Change summary
          </label>
          <input
            id="preflight-summary"
            name="preflight-summary"
            type="text"
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="Describe what this PR changes"
            className="w-full rounded-md border border-white/[0.09] bg-[#18191E] px-2.5 py-1.5 text-[12.5px] text-[#F4F4F6] placeholder:text-[#71717A] focus:outline-none focus:border-[#E59A59]"
          />
        </div>
      </div>

      {showCypher && result && (
        <pre className="px-4 py-3 border-b border-white/[0.075] bg-[#15161B] text-[11.5px] font-mono text-[#A1A1AA] overflow-x-auto whitespace-pre-wrap">
          {result.preflightCypher}
        </pre>
      )}

      {error && (
        <div className="px-4 py-3 border-b border-white/[0.075] bg-[#F06E6E]/10 text-[12.5px] text-[#F06E6E]">
          {error}
        </div>
      )}

      {result && (
        <>
          {/* Human Verdict Banner */}
          <div
            className={`px-4 py-3 border-b border-white/[0.075] flex flex-wrap items-center justify-between gap-3 ${
              result.verdict.startsWith('BLOCK')
                ? 'bg-[#F06E6E]/[0.08]'
                : result.verdict.startsWith('WARN')
                  ? 'bg-[#E59A59]/[0.08]'
                  : 'bg-[#3ECF8E]/[0.07]'
            }`}
          >
            <div className="flex flex-wrap items-center gap-2.5">
              {result.verdict === 'SAFE_TO_DEPLOY' ? (
                <IconCheck size={16} className="text-[#3ECF8E]" />
              ) : (
                <IconAlert
                  size={16}
                  className={result.verdict.startsWith('BLOCK') ? 'text-[#F06E6E]' : 'text-[#E59A59]'}
                />
              )}
              <span
                className={`text-[13.5px] font-semibold ${
                  result.verdict === 'SAFE_TO_DEPLOY'
                    ? 'text-[#3ECF8E]'
                    : result.verdict.startsWith('BLOCK')
                      ? 'text-[#F06E6E]'
                      : 'text-[#E59A59]'
                }`}
              >
                {humanVerdictHeadline(result.verdict)}
              </span>
              <span className="text-[12.5px] text-[#D4D4D8]">{result.verdictReason}</span>
            </div>

            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#15161B] border border-white/[0.08] px-2.5 py-0.5 text-[11.5px] text-[#A1A1AA] tabular-nums">
              <IconRollback size={12} className="text-[#3ECF8E]" />
              Rolled back cleanly in {result.elapsedMs} ms
            </span>
          </div>

          {/* 4-Card KPI Summary Strip */}
          <div className="border-b border-white/[0.075] bg-[#18191E] grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.075]">
            <div className="px-4 py-3">
              <div className="text-[11.5px] font-medium text-[#71717A]">Downstream services</div>
              <div className="kpi-number text-[#F4F4F6] mt-0.5">{result.downstreamServices.length}</div>
              <div className="text-[11.5px] text-[#A1A1AA] truncate">
                {result.edgeExposed.length > 0 ? `Edge: ${result.edgeExposed.join(', ')}` : 'No edge exposure'}
              </div>
            </div>
            <div className="px-4 py-3">
              <div className="text-[11.5px] font-medium text-[#71717A]">Runbooks broken</div>
              <div className={`kpi-number mt-0.5 ${result.newlyBrokenRunbooks.length > 0 ? 'text-[#F06E6E]' : 'text-[#3ECF8E]'}`}>
                {result.newlyBrokenRunbooks.length}
              </div>
              <div className="text-[11.5px] text-[#A1A1AA]">Caught inside open transaction</div>
            </div>
            <div className="px-4 py-3">
              <div className="text-[11.5px] font-medium text-[#71717A]">Services without runbooks</div>
              <div className="kpi-number text-[#E59A59] mt-0.5">{result.blindSpotServices.length}</div>
              <div className="text-[11.5px] text-[#A1A1AA] truncate">
                {result.blindSpotServices.join(', ') || 'All callers covered'}
              </div>
            </div>
            <div className="px-4 py-3">
              <div className="text-[11.5px] font-medium text-[#71717A]">Teams notified</div>
              <div className="kpi-number text-[#F4F4F6] mt-0.5">{result.collateralTeamsSpared.length}</div>
              <div className="text-[11.5px] text-[#A1A1AA] truncate">
                {result.collateralTeamsSpared.join(', ') || 'Owner team only'}
              </div>
            </div>
          </div>

          {/* Main Split Results */}
          <div className="grid lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-white/[0.075] flex-1">
            <div className="p-4 space-y-4 bg-[#18191E]">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-semibold text-[#F4F4F6]">Runbooks broken by this change</span>
                  <span className="text-[12px] text-[#71717A] tabular-nums">
                    {result.newlyBrokenRunbooks.length} issue(s)
                  </span>
                </div>

                {result.newlyBrokenRunbooks.length === 0 ? (
                  <div className="surface-inset px-3 py-3 text-[12.5px] text-[#3ECF8E]">
                    No runbook references were broken by this change.
                  </div>
                ) : (
                  <div className="divide-y divide-white/[0.06] border border-white/[0.08] rounded-lg bg-[#15161B] max-h-64 overflow-y-auto">
                    {result.newlyBrokenRunbooks.map((rb, idx) => (
                      <div key={`${rb.runbook}-${rb.driftKind}-${idx}`} className="px-3 py-2.5 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[13px] font-medium text-[#F4F4F6]">{rb.runbook}</span>
                          <span className="px-2 py-0.5 rounded-full bg-[#F06E6E]/12 text-[#F06E6E] text-[11px] font-medium tabular-nums">
                            {rb.hopDistance} hop(s) away
                          </span>
                        </div>
                        <div className="text-[12px] text-[#A1A1AA]">
                          {rb.service} · <span className="font-mono text-[#E59A59]">{rb.targetSymbol}</span>
                          {rb.suggestedReplacement ? (
                            <> → <span className="font-mono text-[#3ECF8E]">{rb.suggestedReplacement}</span></>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {result.downstreamServices.length > 0 && (
                <div className="space-y-2.5 pt-3 border-t border-white/[0.075]">
                  <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[#F4F4F6]">
                    <IconGraph size={14} className="text-[#3ECF8E]" /> Downstream blast radius
                  </div>
                  <div className="grid sm:grid-cols-2 gap-2">
                    {result.downstreamServices.map((d) => (
                      <div
                        key={d.service}
                        className="rounded-lg border border-white/[0.08] bg-[#15161B] px-3 py-2 flex items-center justify-between gap-2"
                      >
                        <div className="truncate">
                          <div className="text-[12.5px] font-medium text-[#F4F4F6] truncate">{d.service}</div>
                          <div className="text-[11.5px] text-[#71717A] tabular-nums">
                            Wave {d.hopDistance} · {d.owner} team
                          </div>
                        </div>
                        <span
                          className={`shrink-0 text-[11.5px] font-medium tabular-nums ${
                            d.runbookCount === 0 ? 'text-[#F06E6E]' : 'text-[#3ECF8E]'
                          }`}
                        >
                          {d.runbookCount === 0 ? 'No runbook' : `${d.runbookCount} runbooks`}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Right: Similar Past Incidents */}
            <div className="p-4 space-y-3 bg-[#1B1D23]">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[13px] font-semibold text-[#F4F4F6]">
                  <IconHistory size={14} className="text-[#E59A59]" /> Similar past incidents
                </span>
                <span className="text-[11.5px] text-[#71717A]">Matched by symptom &amp; overlap</span>
              </div>
              <div className="divide-y divide-white/[0.07] border border-white/[0.08] rounded-lg bg-[#15161B]">
                {result.historicalDejavu.map((inc) => (
                  <div key={inc.incident} className="p-3.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[12px] font-medium text-[#F4F4F6]">{inc.incident}</span>
                      <span className="text-[11.5px] font-medium text-[#E59A59] tabular-nums">
                        {Math.round(inc.similarityScore * 100)}% similarity · {inc.mttrMinutes} min recovery
                      </span>
                    </div>
                    <div className="text-[13px] text-[#D4D4D8] leading-snug">{inc.title}</div>
                    <div className="text-[11.5px] text-[#A1A1AA] flex flex-wrap gap-3 pt-0.5">
                      {inc.sharedBlastServices.length > 0 && (
                        <span>
                          Shared impact: <span className="text-[#E59A59]">{inc.sharedBlastServices.join(', ')}</span>
                        </span>
                      )}
                      {inc.resolvedRunbook && (
                        <span>
                          Fix used: <span className="font-mono text-[#3ECF8E]">{inc.resolvedRunbook}</span>
                        </span>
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
