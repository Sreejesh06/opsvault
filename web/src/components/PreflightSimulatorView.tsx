import React, { useEffect, useMemo, useState } from 'react';
import {
  IconAlert,
  IconArrowRight,
  IconCheck,
  IconGraph,
  IconHistory,
  IconPlay,
  IconRollback,
  IconTerminal,
} from './StudioIcons';
import type { BrowserOpsVault, PreflightWasmResult } from '../lib/relateEngine';
import type { WorkspaceKind } from '../types/studio';

interface Props {
  vault: BrowserOpsVault;
  services: Array<{ name: string; tier: string; owner: string }>;
  workspaceKind: WorkspaceKind;
  onOpenRunbook: (runbookSlug: string) => void;
}

interface PullRequestCheckPreset {
  prId: string;
  label: string;
  author: string;
  service: string;
  oldVar: string;
  newVar: string;
  deletePath: string;
  summary: string;
  expectedBadge: 'Blocked' | 'Warning' | 'Ready';
}

const DEMO_PR_QUEUE: PullRequestCheckPreset[] = [
  {
    prId: 'PR #1842',
    label: 'Rename OIDC key rotation env var',
    author: 'k.patel',
    service: 'jwks-rotator',
    oldVar: 'AUTH_KEYSET_REFRESH_SEC',
    newVar: 'OIDC_RING_TTL_MS',
    deletePath: '',
    summary: 'Rename JWKS key rotation TTL env var ahead of keyset ring migration',
    expectedBadge: 'Blocked',
  },
  {
    prId: 'PR #1845',
    label: 'Adjust edge access-log sampling rate',
    author: 'm.chen',
    service: 'edge-envoy',
    oldVar: '',
    newVar: '',
    deletePath: '',
    summary: 'Adjust structured JSON access log sampling rate from 10% to 5%',
    expectedBadge: 'Ready',
  },
  {
    prId: 'PR #1849',
    label: 'Remove deprecated Valkey glide helper',
    author: 'a.ross',
    service: 'session-redis',
    oldVar: '',
    newVar: '',
    deletePath: 'src/cache/valkey_glide.ts',
    summary: 'Delete legacy session cache helper src/cache/valkey_glide.ts',
    expectedBadge: 'Blocked',
  },
  {
    prId: 'PR #1851',
    label: 'Update Postgres checkpoint timeout',
    author: 'd.okafor',
    service: 'orders-postgres',
    oldVar: '',
    newVar: '',
    deletePath: '',
    summary: 'Tune checkpoint flush interval on orders primary cluster',
    expectedBadge: 'Warning',
  },
];

function humanVerdictHeadline(verdict: string): string {
  if (verdict === 'SAFE_TO_DEPLOY') {
    return 'Safe to merge — zero broken runbooks or edge blast';
  }
  if (verdict.startsWith('BLOCK')) {
    return 'Deploy blocked — breaks runbooks on a high-impact dependency';
  }
  return 'Review required — downstream blast radius detected';
}

export const PreflightSimulatorView: React.FC<Props> = ({
  vault,
  services,
  workspaceKind,
  onOpenRunbook,
}) => {
  const prQueue = useMemo<PullRequestCheckPreset[]>(() => {
    if (workspaceKind === 'demo') return DEMO_PR_QUEUE;
    const primarySvc = services[services.length - 1]?.name ?? services[0]?.name ?? 'api';
    const secondarySvc = services[0]?.name ?? primarySvc;
    return [
      {
        prId: 'PR #104',
        label: `Rename config variable on ${primarySvc}`,
        author: 'platform-eng',
        service: primarySvc,
        oldVar: 'DATABASE_URL',
        newVar: 'DATABASE_POOL_URL',
        deletePath: '',
        summary: `Migrate ${primarySvc} connection variable to pooled endpoint`,
        expectedBadge: 'Warning',
      },
      {
        prId: 'PR #107',
        label: `Adjust log verbosity on ${secondarySvc}`,
        author: 'product-eng',
        service: secondarySvc,
        oldVar: '',
        newVar: '',
        deletePath: '',
        summary: `Lower debug log sampling on ${secondarySvc}`,
        expectedBadge: 'Ready',
      },
    ];
  }, [workspaceKind, services]);

  const [selectedPrId, setSelectedPrId] = useState<string>(prQueue[0].prId);
  const [editParamsOpen, setEditParamsOpen] = useState(false);

  const [service, setService] = useState(prQueue[0].service);
  const [oldVar, setOldVar] = useState(prQueue[0].oldVar);
  const [newVar, setNewVar] = useState(prQueue[0].newVar);
  const [deletePath, setDeletePath] = useState(prQueue[0].deletePath);
  const [summary, setSummary] = useState(prQueue[0].summary);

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
    const first = prQueue[0];
    setSelectedPrId(first.prId);
    setService(first.service);
    setOldVar(first.oldVar);
    setNewVar(first.newVar);
    setDeletePath(first.deletePath);
    setSummary(first.summary);
    executePreflight(first.service, first.oldVar, first.newVar, first.deletePath, first.summary);
    // Re-evaluate baseline PR queue when workspace changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vault, prQueue]);

  const selectPr = (pr: PullRequestCheckPreset) => {
    setSelectedPrId(pr.prId);
    setEditParamsOpen(false);
    setService(pr.service);
    setOldVar(pr.oldVar);
    setNewVar(pr.newVar);
    setDeletePath(pr.deletePath);
    setSummary(pr.summary);
    executePreflight(pr.service, pr.oldVar, pr.newVar, pr.deletePath, pr.summary);
  };

  const selectCustomCheck = () => {
    const fallbackSvc = services[0]?.name ?? 'jwks-rotator';
    setSelectedPrId('CUSTOM');
    setEditParamsOpen(true);
    setService(fallbackSvc);
    setOldVar('');
    setNewVar('');
    setDeletePath('');
    setSummary(`Custom pre-deploy simulation on ${fallbackSvc}`);
    executePreflight(fallbackSvc, '', '', '', `Custom pre-deploy simulation on ${fallbackSvc}`);
  };

  return (
    <div className="panel-fade flex-1 flex flex-col lg:grid lg:grid-cols-[296px_1fr] min-h-0">
      {/* Left Queue: Pending Pull Requests */}
      <aside className="bg-[#15161B] border-b lg:border-b-0 lg:border-r border-white/[0.075] flex flex-col min-h-0">
        <div className="p-3 border-b border-white/[0.075] flex items-center justify-between gap-2">
          <div>
            <h2 className="text-[13.5px] font-semibold text-[#F4F4F6]">Deploy checks</h2>
            <p className="text-[11.5px] text-[#71717A]">Dry-run PR checks before merge</p>
          </div>
          <button
            type="button"
            onClick={selectCustomCheck}
            className={`btn-press rounded-md px-2.5 py-1 text-[11.5px] font-medium border ${
              selectedPrId === 'CUSTOM'
                ? 'bg-[#E59A59]/20 border-[#E59A59]/50 text-[#E59A59]'
                : 'bg-[#18191E] border-white/[0.1] text-[#D4D4D8] hover:border-white/25'
            }`}
          >
            + Custom check
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-white/[0.06] max-h-[260px] lg:max-h-none">
          {prQueue.map((pr) => {
            const active = selectedPrId === pr.prId;
            return (
              <button
                key={pr.prId}
                type="button"
                onClick={() => selectPr(pr)}
                className={`btn-press w-full text-left px-3.5 py-3 space-y-1.5 ${
                  active ? 'bg-[#262932]' : 'hover:bg-white/[0.03]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-medium text-[#A1A1AA]">{pr.prId}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
                      pr.expectedBadge === 'Blocked'
                        ? 'bg-[#F06E6E]/15 text-[#F06E6E]'
                        : pr.expectedBadge === 'Warning'
                          ? 'bg-[#E59A59]/15 text-[#E59A59]'
                          : 'bg-[#3ECF8E]/12 text-[#3ECF8E]'
                    }`}
                  >
                    {pr.expectedBadge}
                  </span>
                </div>
                <div className="text-[13px] font-medium text-[#F4F4F6] leading-snug">{pr.label}</div>
                <div className="text-[11.5px] text-[#71717A]">
                  <span className="font-mono text-[#D4D4D8]">{pr.service}</span> · @{pr.author}
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Right Main Report */}
      <div className="flex-1 flex flex-col bg-[#18191E] min-w-0">
        {/* Top Action Bar */}
        <div className="px-4 py-3 border-b border-white/[0.075] flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11.5px] font-mono text-[#71717A]">
              {selectedPrId === 'CUSTOM' ? 'Custom dry-run check' : selectedPrId}
            </div>
            <h3 className="studio-view-title truncate">{summary || `Pre-deploy check on ${service}`}</h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setEditParamsOpen((v) => !v)}
              className="btn-press rounded-md border border-white/[0.1] bg-[#15161B] hover:border-white/25 px-2.5 py-1.5 text-[12px] font-medium text-[#D4D4D8]"
            >
              {editParamsOpen ? 'Hide parameters' : 'Edit change params'}
            </button>
            <button
              type="button"
              onClick={() => setShowCypher((v) => !v)}
              className="btn-press inline-flex items-center gap-1.5 rounded-md border border-white/[0.1] bg-[#15161B] hover:border-white/25 px-2.5 py-1.5 text-[12px] font-medium text-[#A1A1AA] hover:text-[#F4F4F6]"
            >
              <IconTerminal size={12} /> {showCypher ? 'Hide query' : 'Inspect Cypher'}
            </button>
            <button
              type="button"
              onClick={() => executePreflight()}
              className="btn-press inline-flex items-center gap-1.5 rounded-md bg-[#F4F4F6] hover:bg-white px-3.5 py-1.5 text-[12.5px] font-medium text-[#131417]"
            >
              <IconPlay size={11} /> Re-run check
            </button>
          </div>
        </div>

        {/* Editable Change Parameters (shown on demand or custom check) */}
        {editParamsOpen && (
          <div className="px-4 py-3 border-b border-white/[0.075] bg-[#15161B] grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label htmlFor="preflight-service" className="block text-[11.5px] font-medium text-[#A1A1AA] mb-1">
                Service
              </label>
              <select
                id="preflight-service"
                value={service}
                onChange={(e) => setService(e.target.value)}
                className="w-full rounded-md border border-white/[0.1] bg-[#18191E] px-2.5 py-1.5 text-[12.5px] font-medium text-[#F4F4F6] focus:outline-none focus:border-[#E59A59]"
              >
                {services.map((s) => (
                  <option key={s.name} value={s.name} className="bg-[#18191E] text-[#F4F4F6]">
                    {s.name} ({s.tier})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="preflight-old-var" className="block text-[11.5px] font-medium text-[#A1A1AA] mb-1">
                Old env variable
              </label>
              <input
                id="preflight-old-var"
                type="text"
                value={oldVar}
                onChange={(e) => setOldVar(e.target.value)}
                placeholder="e.g. AUTH_KEYSET_REFRESH_SEC"
                className="w-full rounded-md border border-white/[0.1] bg-[#18191E] px-2.5 py-1.5 text-[12px] font-mono text-[#F4F4F6] focus:outline-none focus:border-[#E59A59]"
              />
            </div>
            <div>
              <label htmlFor="preflight-new-var" className="block text-[11.5px] font-medium text-[#A1A1AA] mb-1">
                New env variable
              </label>
              <input
                id="preflight-new-var"
                type="text"
                value={newVar}
                onChange={(e) => setNewVar(e.target.value)}
                placeholder="e.g. OIDC_RING_TTL_MS"
                className="w-full rounded-md border border-white/[0.1] bg-[#18191E] px-2.5 py-1.5 text-[12px] font-mono text-[#F4F4F6] focus:outline-none focus:border-[#E59A59]"
              />
            </div>
            <div>
              <label htmlFor="preflight-delete-path" className="block text-[11.5px] font-medium text-[#A1A1AA] mb-1">
                Deleted file path
              </label>
              <input
                id="preflight-delete-path"
                type="text"
                value={deletePath}
                onChange={(e) => setDeletePath(e.target.value)}
                placeholder="e.g. src/cache/valkey_glide.ts"
                className="w-full rounded-md border border-white/[0.1] bg-[#18191E] px-2.5 py-1.5 text-[12px] font-mono text-[#F4F4F6] focus:outline-none focus:border-[#E59A59]"
              />
            </div>
            <div>
              <label htmlFor="preflight-summary" className="block text-[11.5px] font-medium text-[#A1A1AA] mb-1">
                PR summary
              </label>
              <input
                id="preflight-summary"
                type="text"
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                className="w-full rounded-md border border-white/[0.1] bg-[#18191E] px-2.5 py-1.5 text-[12.5px] text-[#F4F4F6] focus:outline-none focus:border-[#E59A59]"
              />
            </div>
          </div>
        )}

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
            {/* Verdict Banner */}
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
            <div className="border-b border-white/[0.075] bg-[#16171C] grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.075]">
              <div className="px-4 py-2.5">
                <div className="text-[11px] font-medium text-[#71717A]">Downstream services</div>
                <div className="kpi-number text-[#F4F4F6] mt-0.5">{result.downstreamServices.length}</div>
                <div className="text-[11px] text-[#A1A1AA] truncate">
                  {result.edgeExposed.length > 0 ? `Edge: ${result.edgeExposed.join(', ')}` : 'Internal only'}
                </div>
              </div>
              <div className="px-4 py-2.5">
                <div className="text-[11px] font-medium text-[#71717A]">Broken runbooks</div>
                <div
                  className={`kpi-number mt-0.5 ${
                    result.newlyBrokenRunbooks.length > 0 ? 'text-[#F06E6E]' : 'text-[#3ECF8E]'
                  }`}
                >
                  {result.newlyBrokenRunbooks.length}
                </div>
                <div className="text-[11px] text-[#A1A1AA]">Detected before merge</div>
              </div>
              <div className="px-4 py-2.5">
                <div className="text-[11px] font-medium text-[#71717A]">Unguarded callers</div>
                <div className="kpi-number text-[#E59A59] mt-0.5">{result.blindSpotServices.length}</div>
                <div className="text-[11px] text-[#A1A1AA] truncate">
                  {result.blindSpotServices.join(', ') || 'All callers guarded'}
                </div>
              </div>
              <div className="px-4 py-2.5">
                <div className="text-[11px] font-medium text-[#71717A]">Teams impacted</div>
                <div className="kpi-number text-[#F4F4F6] mt-0.5">{result.impactedTeams.length}</div>
                <div className="text-[11px] text-[#A1A1AA] truncate">
                  {result.impactedTeams.join(', ')}
                </div>
              </div>
            </div>

            {/* Main Split Results */}
            <div className="grid xl:grid-cols-2 divide-y xl:divide-y-0 xl:divide-x divide-white/[0.075] flex-1">
              <div className="p-4 space-y-4">
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[13px] font-semibold text-[#F4F4F6]">Runbooks broken by this change</span>
                    <span className="text-[12px] text-[#71717A] tabular-nums">
                      {result.newlyBrokenRunbooks.length} finding(s)
                    </span>
                  </div>

                  {result.newlyBrokenRunbooks.length === 0 ? (
                    <div className="surface-inset px-3 py-3 text-[12.5px] text-[#3ECF8E]">
                      Zero runbook references were broken inside the simulation transaction.
                    </div>
                  ) : (
                    <div className="divide-y divide-white/[0.06] border border-white/[0.08] rounded-lg bg-[#15161B] max-h-64 overflow-y-auto">
                      {result.newlyBrokenRunbooks.map((rb, idx) => (
                        <div key={`${rb.runbook}-${rb.driftKind}-${idx}`} className="px-3 py-2.5 space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[13px] font-medium text-[#F4F4F6]">{rb.title || rb.runbook}</span>
                            <button
                              type="button"
                              onClick={() => onOpenRunbook(rb.runbook)}
                              className="btn-press inline-flex items-center gap-1 text-[11.5px] font-medium text-[#E59A59] hover:text-[#F4F4F6] shrink-0"
                            >
                              Open &amp; fix <IconArrowRight size={11} />
                            </button>
                          </div>
                          <div className="text-[12px] text-[#A1A1AA] flex flex-wrap items-center gap-2">
                            <span>{rb.service}</span>
                            <span>·</span>
                            <span className="font-mono text-[#E59A59]">{rb.targetSymbol}</span>
                            {rb.suggestedReplacement && (
                              <>
                                <span>→</span>
                                <span className="font-mono text-[#3ECF8E]">{rb.suggestedReplacement}</span>
                              </>
                            )}
                            <span className="ml-auto text-[11px] text-[#71717A]">{rb.hopDistance} hop(s)</span>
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
                            <div className="text-[11px] text-[#71717A] tabular-nums">
                              {d.hopDistance} hop(s) · {d.owner}
                            </div>
                          </div>
                          <span
                            className={`shrink-0 text-[11px] font-medium tabular-nums ${
                              d.runbookCount === 0 ? 'text-[#F06E6E]' : 'text-[#3ECF8E]'
                            }`}
                          >
                            {d.runbookCount === 0 ? 'No runbook' : `${d.runbookCount} runbook(s)`}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="p-4 space-y-3 bg-[#1B1D23]">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-[13px] font-semibold text-[#F4F4F6]">
                    <IconHistory size={14} className="text-[#E59A59]" /> Similar past incidents
                  </span>
                  <span className="text-[11.5px] text-[#71717A]">Matched by symptom &amp; overlap</span>
                </div>
                <div className="divide-y divide-white/[0.07] border border-white/[0.08] rounded-lg bg-[#15161B]">
                  {result.historicalDejavu.length === 0 ? (
                    <div className="p-4 text-[12.5px] text-[#71717A]">
                      No prior outages matched this service change.
                    </div>
                  ) : (
                    result.historicalDejavu.map((inc) => (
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
                            <button
                              type="button"
                              onClick={() => onOpenRunbook(inc.resolvedRunbook)}
                              className="text-[#3ECF8E] hover:underline font-mono"
                            >
                              Fix: {inc.resolvedRunbook}
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
