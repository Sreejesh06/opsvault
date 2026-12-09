import React, { useState } from 'react';
import {
  IconArrowRight,
  IconArrowUpRight,
  IconCheck,
  IconCopy,
  IconExpand,
  IconGitHub,
  IconLayers,
  IconPlus,
  OpsVaultWordmark,
} from './StudioIcons';
import { AtmosphericBackdrop } from './AtmosphericBackdrop';
import type { IncidentTicket, WorkspaceTab } from '../types/studio';

interface Props {
  workspaceName: string;
  bootMs: number;
  serviceCount: number;
  openCount: number;
  staleRunbooksCount: number;
  leadIncident: IncidentTicket | null;
  onEnterFullStudio: (tab?: WorkspaceTab) => void;
  onOpenConnectStack: () => void;
  onOpenReportAlert: () => void;
  children: React.ReactNode;
}

const ARCHITECTURE_SPECS: Array<{
  meta: string;
  title: string;
  detail: string;
  tab: WorkspaceTab;
}> = [
  {
    meta: 'ADR-0807 · Storage',
    title: 'Git-tracked Markdown vault',
    detail: 'Reads raw runbook notes and ontology.yaml directly from disk with zero sync scripts.',
    tab: 'runbooks',
  },
  {
    meta: 'Pre-filtered ANN',
    title: 'Filtered HNSW vector search',
    detail: 'Excludes outdated runbooks inside VECTOR INDEX SEARCH ... WHERE before similarity scores rank.',
    tab: 'incidents',
  },
  {
    meta: 'Cypher 25 · ADR-0773',
    title: 'Multi-hop collapse & planner gate',
    detail: 'Walks variable-length DEPENDS_ON paths and blocks write queries in conn.classify() before execution.',
    tab: 'console',
  },
  {
    meta: 'WASM · CLI · MCP',
    title: '9 MCP tools & offline parity',
    detail: 'Runs identical Cypher queries inside WebAssembly, the local opsvault CLI, and opsvault-mcp.',
    tab: 'checks',
  },
];

const BENCHMARK_ROWS = [
  {
    strategy: 'OpsVault (Relate 1.6 Hybrid + Graph)',
    rootAccuracy: 95.0,
    precisionAt1: 93.3,
    poisonRate: 0.0,
    medianMs: '1.19 ms',
    highlight: true,
  },
  {
    strategy: 'Lexical Full-Text (Unfiltered)',
    rootAccuracy: 75.0,
    precisionAt1: 54.2,
    poisonRate: 35.8,
    medianMs: '0.31 ms',
    highlight: false,
  },
  {
    strategy: 'Flat Vector RAG (Unfiltered)',
    rootAccuracy: 72.5,
    precisionAt1: 50.0,
    poisonRate: 33.3,
    medianMs: '0.69 ms',
    highlight: false,
  },
];

export const LandingPageView: React.FC<Props> = ({
  workspaceName,
  bootMs,
  serviceCount,
  openCount,
  staleRunbooksCount,
  leadIncident,
  onEnterFullStudio,
  onOpenConnectStack,
  onOpenReportAlert,
  children,
}) => {
  const [copiedCmd, setCopiedCmd] = useState(false);

  const preflightCmd =
    'opsvault preflight --service jwks-rotator --rename-var AUTH_KEYSET_REFRESH_SEC=OIDC_RING_TTL_MS';

  const copyCli = () => {
    navigator.clipboard?.writeText(preflightCmd);
    setCopiedCmd(true);
    window.setTimeout(() => setCopiedCmd(false), 1600);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#131417] text-[#F4F4F6] relative overflow-x-clip">
      <AtmosphericBackdrop />

      {/* Top Sticky Navbar */}
      <header className="sticky top-0 z-40 h-14 border-b border-white/[0.06] bg-[#131417]/88 backdrop-blur-md">
        <div className="max-w-[1260px] mx-auto h-full px-5 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <a href="#top" className="flex items-center focus:outline-none" aria-label="OpsVault home">
              <OpsVaultWordmark />
            </a>
            <span className="hidden sm:inline-flex items-center gap-1.5 text-[11.5px] px-2.5 py-0.5 rounded-full bg-white/[0.04] border border-white/[0.08] text-[#A1A1AA] tabular-nums">
              <span className="h-1.5 w-1.5 rounded-full bg-[#3ECF8E]" />
              Local WASM · {bootMs} ms
            </span>
          </div>

          <nav className="hidden md:flex items-center gap-6 text-[13px] font-medium text-[#A1A1AA]">
            <a href="#studio" className="hover:text-[#F4F4F6] transition-colors">
              Live Studio
            </a>
            <button
              type="button"
              onClick={() => onEnterFullStudio('checks')}
              className="hover:text-[#F4F4F6] transition-colors"
            >
              Deploy Checks
            </button>
            <button
              type="button"
              onClick={() => onEnterFullStudio('runbooks')}
              className="hover:text-[#F4F4F6] transition-colors"
            >
              Runbooks
            </button>
            <a href="#benchmarks" className="hover:text-[#F4F4F6] transition-colors">
              Benchmarks
            </a>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <a
              href="https://github.com/Sreejesh06/opsvault"
              target="_blank"
              rel="noreferrer"
              className="btn-press hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-white/[0.09] bg-[#18191E] hover:border-white/25 text-[12px] font-medium text-[#A1A1AA] hover:text-[#F4F4F6]"
            >
              <IconGitHub size={14} />
              <span>Source</span>
            </a>
            <button
              type="button"
              onClick={() => onEnterFullStudio('incidents')}
              className="btn-press inline-flex items-center gap-1.5 rounded-md bg-[#F4F4F6] hover:bg-white px-3.5 py-1.5 text-[12.5px] font-medium text-[#131417] whitespace-nowrap"
            >
              Open Studio <IconArrowUpRight size={13} />
            </button>
          </div>
        </div>
      </header>

      {/* Above-the-Fold Hero */}
      <section id="top" className="relative z-10 max-w-[1260px] w-full mx-auto px-5 sm:px-6 pt-10 pb-8">
        <div className="grid lg:grid-cols-[1.15fr_0.85fr] gap-8 items-center">
          <div className="space-y-4">
            <a
              href="#benchmarks"
              className="btn-press inline-flex items-center gap-2 rounded-full border border-white/[0.09] bg-[#18191E] hover:border-white/20 px-3.5 py-1 text-[12px] text-[#D4D4D8]"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-[#3ECF8E]" />
              <span className="tabular-nums">
                Relate 1.6 WebAssembly · 95.0% root-cause accuracy across 120 incidents
              </span>
              <IconArrowRight size={12} className="text-[#E59A59]" />
            </a>

            <h1 className="display-h1 text-4xl sm:text-5xl lg:text-[54px] text-[#F4F4F6]">
              Find the one deploy behind fifty firing alerts.
            </h1>

            <p className="text-[16px] sm:text-[17px] text-[#A1A1AA] max-w-[56ch] leading-relaxed">
              OpsVault connects service dependencies, recent deploys, and Markdown runbooks in one embedded graph. Page the team that owns the break, mute symptom noise, and catch broken runbooks before merge.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => onEnterFullStudio('incidents')}
                className="btn-press inline-flex items-center gap-2 rounded-md bg-[#F4F4F6] hover:bg-white px-4 py-2.5 text-[13px] font-medium text-[#131417]"
              >
                Launch Full Studio <IconArrowUpRight size={14} />
              </button>
              <button
                type="button"
                onClick={() => {
                  onEnterFullStudio('incidents');
                  onOpenConnectStack();
                }}
                className="btn-press inline-flex items-center gap-2 rounded-md border border-white/[0.12] bg-[#18191E] hover:border-white/25 px-4 py-2.5 text-[13px] font-medium text-[#F4F4F6]"
              >
                <IconLayers size={14} className="text-[#E59A59]" /> Connect your Docker Compose
              </button>
              <button
                type="button"
                onClick={() => {
                  onEnterFullStudio('incidents');
                  onOpenReportAlert();
                }}
                className="btn-press inline-flex items-center gap-1.5 px-2.5 py-2 text-[13px] font-medium text-[#A1A1AA] hover:text-[#E59A59]"
              >
                <IconPlus size={13} /> Paste an alert payload →
              </button>
            </div>
          </div>

          {/* Right Live Hero Preview Card */}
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
                  <div className="text-[11.5px] font-medium text-[#E59A59]">
                    Live workspace · {workspaceName}
                  </div>
                  <div className="kpi-number text-[#F4F4F6]">
                    {leadIncident?.triage.rootService ?? 'pgbouncer-primary'}
                  </div>
                  <div className="text-[12.5px] text-[#A1A1AA]">
                    {leadIncident?.triage.totalAlerts ?? 641} alerts collapsed → 1 root deploy
                  </div>
                </div>
                <img
                  src="./asset-causal-prism.png"
                  alt="Causal dependency core"
                  className="h-24 w-auto object-contain shrink-0 select-none"
                />
              </div>

              <div className="relative grid grid-cols-3 gap-2 pt-2.5 border-t border-white/[0.075]">
                <div className="surface-inset p-2.5">
                  <div className="text-[11px] text-[#71717A]">Open incidents</div>
                  <div className="text-[15px] font-semibold text-[#F4F4F6] tabular-nums mt-0.5">
                    {openCount} active
                  </div>
                </div>
                <div className="surface-inset p-2.5">
                  <div className="text-[11px] text-[#71717A]">Stale runbooks</div>
                  <div className="text-[15px] font-semibold text-[#E59A59] tabular-nums mt-0.5">
                    {staleRunbooksCount} caught
                  </div>
                </div>
                <div className="surface-inset p-2.5">
                  <div className="text-[11px] text-[#71717A]">Paged team</div>
                  <div className="text-[15px] font-semibold text-[#3ECF8E] truncate mt-0.5">
                    {leadIncident?.triage.rootOwnerTeam ?? 'db-sre'}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Embedded Live Interactive Stateful Studio Frame */}
      <section id="studio" className="relative z-10 max-w-[1260px] w-full mx-auto px-4 sm:px-6 pb-20">
        <div className="surface-window overflow-hidden flex flex-col">
          <div className="h-10 border-b border-white/[0.075] bg-[#15161B] px-3.5 flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="hidden sm:flex items-center gap-1.5" aria-hidden="true">
                <span className="h-2.5 w-2.5 rounded-full bg-white/[0.14]" />
                <span className="h-2.5 w-2.5 rounded-full bg-white/[0.14]" />
                <span className="h-2.5 w-2.5 rounded-full bg-white/[0.14]" />
              </div>
              <span className="text-[12px] text-[#A1A1AA] truncate">
                OpsVault Studio — <strong className="text-[#F4F4F6] font-medium">{workspaceName}</strong> ({serviceCount} services)
              </span>
            </div>

            <button
              type="button"
              onClick={() => onEnterFullStudio()}
              className="btn-press inline-flex items-center gap-1.5 rounded-md border border-white/[0.1] bg-[#1E2026] hover:border-white/25 px-2.5 py-1 text-[11.5px] font-medium text-[#F4F4F6] shrink-0"
            >
              <IconExpand size={11} /> Expand full screen
            </button>
          </div>

          <div className="min-h-[680px] flex flex-col">{children}</div>
        </div>
      </section>

      {/* 3-Card Visual SaaS Bento Grid */}
      <div className="relative z-10 max-w-[1260px] w-full mx-auto px-5 sm:px-6 pb-20 space-y-24">
        <section className="space-y-7">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-2 max-w-[60ch]">
              <div className="eyebrow-label">How engineering teams run OpsVault</div>
              <h2 className="display-h2 text-3xl sm:text-[38px] text-[#F4F4F6]">
                One operational loop from PR check to 3 AM resolution.
              </h2>
            </div>
            <p className="text-[14px] text-[#A1A1AA] max-w-[44ch] leading-relaxed">
              Every action mutates real graph state — no static dashboards or disconnected demos.
            </p>
          </div>

          <div className="grid lg:grid-cols-2 gap-4">
            {/* Wide Bento Card 1 */}
            <div className="surface-card lg:col-span-2 p-6 sm:p-7 grid md:grid-cols-[1.15fr_0.85fr] gap-6 items-center">
              <div className="space-y-3.5">
                <div className="eyebrow-label">On-call sleep ledger</div>
                <h3 className="display-h3 text-2xl sm:text-[26px] text-[#F4F4F6]">
                  Page the team that broke it. Let downstream teams sleep.
                </h3>
                <p className="text-[14px] text-[#A1A1AA] leading-relaxed max-w-[54ch]">
                  Walks multi-hop service dependencies to trace 641 downstream timeouts back to one upstream PgBouncer deploy, then puts interactive verification commands in front of the responder.
                </p>

                <div className="flex flex-wrap items-center gap-2 pt-1 text-[12px]">
                  <span className="inline-flex items-center gap-1.5 rounded-md bg-[#3ECF8E]/12 border border-[#3ECF8E]/25 px-2.5 py-1 text-[#3ECF8E] font-medium">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#3ECF8E]" /> pgbouncer-primary
                  </span>
                  <IconArrowRight size={12} className="text-[#71717A]" />
                  <span className="rounded-md bg-[#15161B] border border-white/[0.08] px-2.5 py-1 text-[#A1A1AA]">
                    payment-gateway
                  </span>
                  <IconArrowRight size={12} className="text-[#71717A]" />
                  <span className="rounded-md bg-[#15161B] border border-white/[0.08] px-2.5 py-1 text-[#A1A1AA]">
                    checkout-orchestrator
                  </span>
                </div>

                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => onEnterFullStudio('incidents')}
                    className="btn-press inline-flex items-center gap-1.5 text-[13px] font-medium text-[#E59A59] hover:text-[#F4F4F6]"
                  >
                    Open incident queue <IconArrowRight size={13} />
                  </button>
                </div>
              </div>

              <div className="relative flex items-center justify-center">
                <div
                  className="pointer-events-none absolute inset-0 rounded-xl opacity-75"
                  style={{
                    background:
                      'radial-gradient(circle at 50% 52%, rgba(229, 154, 89, 0.14), rgba(21, 22, 27, 0) 68%)',
                  }}
                />
                <img
                  src="./asset-causal-prism.png"
                  alt="Isometric dependency graph stack"
                  className="relative h-52 sm:h-56 w-auto object-contain select-none"
                />
              </div>
            </div>

            {/* Bento Card 2 */}
            <div className="surface-card p-6 flex flex-col justify-between gap-5">
              <div className="grid sm:grid-cols-[1fr_144px] gap-4 items-center">
                <div className="space-y-2.5">
                  <div className="eyebrow-label">Inline runbook repair</div>
                  <h3 className="display-h3 text-[21px] text-[#F4F4F6]">
                    Fix outdated runbooks inline before 3 AM.
                  </h3>
                  <p className="text-[13.5px] text-[#A1A1AA] leading-relaxed">
                    Validates env variables and code paths against recent commits, excludes stale docs inside vector search, and previews unified patches inside a safe transaction.
                  </p>
                </div>
                <div className="flex items-center justify-center">
                  <img
                    src="./asset-runbook-vault.png"
                    alt="Verified Markdown runbook vault"
                    className="h-32 w-auto object-contain select-none"
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={() => onEnterFullStudio('runbooks')}
                className="btn-press inline-flex items-center gap-1.5 text-[13px] font-medium text-[#E59A59] hover:text-[#F4F4F6] self-start"
              >
                Inspect {staleRunbooksCount} outdated runbook(s) <IconArrowRight size={13} />
              </button>
            </div>

            {/* Bento Card 3 */}
            <div className="surface-card p-6 flex flex-col justify-between gap-5">
              <div className="space-y-2.5">
                <div className="eyebrow-label">Pre-merge PR gate</div>
                <h3 className="display-h3 text-[21px] text-[#F4F4F6]">
                  Block breaking config renames in CI.
                </h3>
                <p className="text-[13.5px] text-[#A1A1AA] leading-relaxed">
                  Tests proposed env renames and deleted modules inside an uncommitted database transaction, flags impacted services, then rolls back cleanly.
                </p>
              </div>

              <div className="surface-inset px-3 py-2.5 flex items-center justify-between gap-2 text-[11.5px] font-mono text-[#D4D4D8]">
                <span className="truncate">{preflightCmd}</span>
                <button
                  type="button"
                  onClick={copyCli}
                  aria-label="Copy opsvault preflight CLI command"
                  className="btn-press shrink-0 p-1 rounded hover:bg-white/[0.08] text-[#71717A] hover:text-[#F4F4F6]"
                >
                  {copiedCmd ? <IconCheck size={13} className="text-[#3ECF8E]" /> : <IconCopy size={13} />}
                </button>
              </div>

              <button
                type="button"
                onClick={() => onEnterFullStudio('checks')}
                className="btn-press inline-flex items-center gap-1.5 text-[13px] font-medium text-[#E59A59] hover:text-[#F4F4F6] self-start"
              >
                Run PR deploy checks <IconArrowRight size={13} />
              </button>
            </div>
          </div>
        </section>

        {/* Relate 1.6 Architecture Strip */}
        <section className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="eyebrow-label">Built on Relate 1.6 embedded primitives</div>
            <span className="text-[12.5px] text-[#71717A]">Click any layer to inspect it inside the Studio</span>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {ARCHITECTURE_SPECS.map((cap) => (
              <button
                type="button"
                key={cap.title}
                onClick={() => onEnterFullStudio(cap.tab)}
                className="btn-press group text-left rounded-lg border border-white/[0.08] bg-[#18191E] hover:bg-[#1E2026] hover:border-white/[0.16] p-4 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-mono text-[#E59A59]">{cap.meta}</span>
                  <IconArrowUpRight
                    size={13}
                    className="text-[#71717A] group-hover:text-[#F4F4F6] transition-colors duration-150"
                  />
                </div>
                <div className="text-[14px] font-semibold text-[#F4F4F6]">{cap.title}</div>
                <p className="text-[12.5px] text-[#A1A1AA] leading-relaxed">{cap.detail}</p>
              </button>
            ))}
          </div>
        </section>

        {/* 120-Incident Benchmark Table */}
        <section id="benchmarks" className="space-y-6">
          <div className="space-y-2 max-w-[64ch]">
            <div className="eyebrow-label">120-incident benchmark · reproducible offline</div>
            <h2 className="display-h2 text-3xl sm:text-[38px] text-[#F4F4F6]">
              Why plain vector search hands responders stale runbooks.
            </h2>
            <p className="text-[14px] text-[#A1A1AA] max-w-[62ch] leading-relaxed">
              Evaluated offline against <code className="text-[#F4F4F6]">data/opsvault.rl</code> across 30 alert storms, 30 drifted-runbook traps, 30 stacktraces, and 30 edge cases (<code className="text-[#F4F4F6]">scripts/benchmark.py</code>).
            </p>
          </div>

          <div className="surface-window overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/[0.075] bg-[#15161B] text-[12px] text-[#A1A1AA]">
                    <th className="py-3 px-4 font-medium">Method</th>
                    <th className="py-3 px-4 font-medium text-right">Root-cause accuracy</th>
                    <th className="py-3 px-4 font-medium text-right">Top-1 verified runbook</th>
                    <th className="py-3 px-4 font-medium text-right">Stale runbook rate</th>
                    <th className="py-3 px-4 font-medium text-right">Median latency</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06] text-[13px] tabular-nums">
                  {BENCHMARK_ROWS.map((row) => (
                    <tr
                      key={row.strategy}
                      className={row.highlight ? 'bg-[#3ECF8E]/[0.06]' : 'hover:bg-white/[0.025]'}
                    >
                      <td className="py-3.5 px-4 text-[#F4F4F6] font-medium flex items-center gap-2">
                        {row.highlight && <span className="h-2 w-2 rounded-full bg-[#3ECF8E] shrink-0" />}
                        {row.strategy}
                      </td>
                      <td className="py-3.5 px-4 text-right text-[#F4F4F6] font-mono text-[12.5px]">
                        <div className="inline-flex items-center gap-2.5 justify-end">
                          <div className="w-20 h-1.5 rounded-full bg-white/[0.08] overflow-hidden hidden sm:block">
                            <div
                              className={`h-full ${row.highlight ? 'bg-[#3ECF8E]' : 'bg-[#71717A]'}`}
                              style={{ width: `${row.rootAccuracy}%` }}
                            />
                          </div>
                          <span>{row.rootAccuracy.toFixed(1)}%</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right text-[#F4F4F6] font-mono text-[12.5px]">
                        {row.precisionAt1.toFixed(1)}%
                      </td>
                      <td
                        className={`py-3.5 px-4 text-right font-mono text-[12.5px] ${
                          row.poisonRate === 0 ? 'text-[#3ECF8E]' : 'text-[#F06E6E]'
                        }`}
                      >
                        {row.poisonRate.toFixed(1)}%
                      </td>
                      <td className="py-3.5 px-4 text-right text-[#A1A1AA] font-mono text-[12.5px]">
                        {row.medianMs}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Bottom Launch CTA */}
        <section className="surface-window px-6 py-8 sm:px-10 flex flex-wrap items-center justify-between gap-6">
          <div className="flex items-center gap-5">
            <img
              src="./mascot-sentinel.png"
              alt="OpsVault sentinel mascot"
              className="h-20 w-20 object-contain shrink-0 hidden sm:block"
            />
            <div className="space-y-1.5">
              <div className="eyebrow-label">Zero API keys · MIT open source</div>
              <h2 className="display-h2 text-2xl sm:text-3xl text-[#F4F4F6]">
                Operate the full workspace in your browser.
              </h2>
              <p className="text-[13.5px] text-[#A1A1AA] max-w-[54ch]">
                Starts populated with 10 incidents, 72 Markdown runbooks, and 36 services — or switch immediately to your own Docker Compose stack.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onEnterFullStudio('incidents')}
              className="btn-press inline-flex items-center gap-2 rounded-md bg-[#F4F4F6] hover:bg-white px-4 py-2 text-[13px] font-medium text-[#131417]"
            >
              Open Full Studio <IconArrowUpRight size={14} />
            </button>
            <button
              type="button"
              onClick={() => {
                onEnterFullStudio('incidents');
                onOpenConnectStack();
              }}
              className="btn-press inline-flex items-center gap-2 rounded-md border border-white/[0.12] bg-[#1E2026] hover:border-white/25 px-4 py-2 text-[13px] font-medium text-[#F4F4F6]"
            >
              <IconLayers size={14} className="text-[#E59A59]" /> Connect Docker Compose
            </button>
          </div>
        </section>
      </div>

      {/* Footer */}
      <footer className="relative z-10 border-t border-white/[0.06] bg-[#131417] px-5 sm:px-6 py-4 text-[12px] text-[#71717A]">
        <div className="max-w-[1260px] mx-auto flex flex-wrap items-center justify-between gap-3">
          <span className="flex items-center gap-1.5 tabular-nums">
            <IconCheck size={13} className="text-[#3ECF8E]" />
            Relate 1.6.0 WebAssembly · {serviceCount} services · Dual Markdown vault + opsvault.rl
          </span>
          <div className="flex flex-wrap items-center gap-4 font-medium">
            <a
              href="https://github.com/Sreejesh06/opsvault/blob/main/JUDGING.md"
              target="_blank"
              rel="noreferrer"
              className="hover:text-[#F4F4F6]"
            >
              Judging guide
            </a>
            <a
              href="https://github.com/Sreejesh06/opsvault/blob/main/docs/ARCHITECTURE.md"
              target="_blank"
              rel="noreferrer"
              className="hover:text-[#F4F4F6]"
            >
              Architecture
            </a>
            <a
              href="https://github.com/Sreejesh06/opsvault/blob/main/docs/EVIDENCE.md"
              target="_blank"
              rel="noreferrer"
              className="hover:text-[#F4F4F6]"
            >
              120-case evidence
            </a>
            <a
              href="https://github.com/Sreejesh06/opsvault/blob/main/docs/DISCLOSURE.md"
              target="_blank"
              rel="noreferrer"
              className="hover:text-[#F4F4F6]"
            >
              Disclosure
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
};
