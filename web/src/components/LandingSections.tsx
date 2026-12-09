import React, { useState } from 'react';
import { IconArrowRight, IconArrowUpRight, IconCheck, IconCopy, IconGitHub } from './StudioIcons';

export type StudioTabTarget = 'warroom' | 'preflight' | 'byo' | 'ingest' | 'drift' | 'rehearse' | 'cypher';

interface Props {
  teamsSparedSample: number;
  rootTeamSample: string;
  onJumpToTab: (tab: StudioTabTarget) => void;
  onExpandStudio: (tab?: StudioTabTarget) => void;
}

const ARCHITECTURE_SPECS: Array<{
  meta: string;
  title: string;
  detail: string;
  tab: StudioTabTarget;
}> = [
  {
    meta: 'ADR-0807 · Storage',
    title: 'Git-tracked Markdown vault',
    detail: 'Reads runbook Markdown notes and ontology.yaml straight from disk with zero sync scripts.',
    tab: 'drift',
  },
  {
    meta: 'Pre-filtered ANN',
    title: 'Filtered HNSW vector search',
    detail: 'Excludes broken runbooks inside VECTOR INDEX SEARCH ... WHERE before similarity scores rank.',
    tab: 'warroom',
  },
  {
    meta: 'Cypher 25 · ADR-0773',
    title: 'Multi-hop collapse & planner gate',
    detail: 'Walks variable-length DEPENDS_ON paths and blocks write queries in conn.classify() before execution.',
    tab: 'cypher',
  },
  {
    meta: 'WASM · CLI · MCP',
    title: '9 MCP tools & offline parity',
    detail: 'Runs the same Relate graph engine inside this browser tab, the opsvault CLI, and opsvault-mcp.',
    tab: 'ingest',
  },
];

const BENCHMARK_ROWS = [
  {
    strategy: 'OpsVault (Relate 1.6 Hybrid + Graph)',
    rootAccuracy: 95.0,
    precisionAt1: 93.3,
    poisonRate: 0.0,
    medianMs: '1.22 ms',
    highlight: true,
  },
  {
    strategy: 'Lexical Full-Text (Unfiltered)',
    rootAccuracy: 75.0,
    precisionAt1: 54.2,
    poisonRate: 35.8,
    medianMs: '0.32 ms',
    highlight: false,
  },
  {
    strategy: 'Flat Vector RAG (Unfiltered)',
    rootAccuracy: 72.5,
    precisionAt1: 50.0,
    poisonRate: 33.3,
    medianMs: '0.71 ms',
    highlight: false,
  },
];

export const LandingSections: React.FC<Props> = ({
  teamsSparedSample,
  rootTeamSample,
  onJumpToTab,
  onExpandStudio,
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
    <div className="relative z-10 max-w-[1240px] mx-auto px-5 sm:px-6 pb-20 space-y-24">
      {/* Section 1: 3-Card Visual SaaS Bento Grid */}
      <section className="space-y-7">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-2 max-w-[60ch]">
            <div className="eyebrow-label">How teams use OpsVault</div>
            <h2 className="display-h2 text-3xl sm:text-[38px] text-[#F4F4F6]">
              Three checks that turn noisy outages into clear fixes.
            </h2>
          </div>
          <p className="text-[14px] text-[#A1A1AA] max-w-[44ch] leading-relaxed">
            Every alert trace, runbook check, and pre-merge dry run resolves locally inside one embedded graph.
          </p>
        </div>

        <div className="grid lg:grid-cols-2 gap-4">
          {/* Card 1 (Wide Visual Bento with Causal Prism + Live Hop Flow) */}
          <div className="surface-card lg:col-span-2 p-6 sm:p-7 grid md:grid-cols-[1.1fr_0.9fr] gap-6 items-center relative overflow-hidden">
            <div className="space-y-3.5 relative z-10">
              <div className="eyebrow-label">On-call sleep ledger</div>
              <h3 className="display-h3 text-2xl sm:text-[26px] text-[#F4F4F6]">
                Page the {rootTeamSample} team that broke it. Let {teamsSparedSample} downstream teams sleep.
              </h3>
              <p className="text-[14px] text-[#A1A1AA] leading-relaxed max-w-[54ch]">
                Walks multi-hop service dependencies to trace 641 downstream timeouts back to one upstream PgBouncer deploy in under 2 milliseconds.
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

              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => onJumpToTab('warroom')}
                  className="btn-press inline-flex items-center gap-1.5 text-[13px] font-medium text-[#E59A59] hover:text-[#F4F4F6]"
                >
                  Explore incident triage <IconArrowRight size={13} />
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

          {/* Card 2 (Runbook Health with Runbook Vault Visual) */}
          <div className="surface-card p-6 flex flex-col justify-between gap-5">
            <div className="grid sm:grid-cols-[1fr_148px] gap-4 items-center">
              <div className="space-y-2.5">
                <div className="eyebrow-label">Verified runbook retrieval</div>
                <h3 className="display-h3 text-[21px] text-[#F4F4F6]">
                  Keep outdated runbooks out of incident response.
                </h3>
                <p className="text-[13.5px] text-[#A1A1AA] leading-relaxed">
                  Checks every Markdown runbook against current env variables and file paths, excluding stale guides inside Relate&apos;s vector index scan before search results return.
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

            <div className="surface-inset px-3 py-2 flex items-center justify-between gap-2 text-[12px]">
              <span className="text-[#A1A1AA] truncate">rb-pgbouncer-pool-saturation-v2</span>
              <span className="inline-flex items-center gap-1 text-[#3ECF8E] font-medium shrink-0">
                <IconCheck size={12} /> Verified in index
              </span>
            </div>

            <button
              type="button"
              onClick={() => onJumpToTab('drift')}
              className="btn-press inline-flex items-center gap-1.5 text-[13px] font-medium text-[#E59A59] hover:text-[#F4F4F6] self-start"
            >
              Inspect runbook health <IconArrowRight size={13} />
            </button>
          </div>

          {/* Card 3 (Pre-deploy Transactional Check + Interactive CLI) */}
          <div className="surface-card p-6 flex flex-col justify-between gap-5">
            <div className="space-y-2.5">
              <div className="eyebrow-label">Pre-merge safety check</div>
              <h3 className="display-h3 text-[21px] text-[#F4F4F6]">
                Catch breaking config changes before merge.
              </h3>
              <p className="text-[13.5px] text-[#A1A1AA] leading-relaxed">
                Runs proposed env renames and file deletions inside an uncommitted database transaction, flags broken runbooks and similar past outages, then rolls back cleanly.
              </p>
            </div>

            <div className="space-y-2">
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
              <div className="flex items-center justify-between text-[11.5px] text-[#71717A] px-0.5">
                <span>Runs inside db.begin() → db.rollback()</span>
                <span className="text-[#3ECF8E]">Zero side effects</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onJumpToTab('preflight')}
              className="btn-press inline-flex items-center gap-1.5 text-[13px] font-medium text-[#E59A59] hover:text-[#F4F4F6] self-start"
            >
              Run pre-deploy check <IconArrowRight size={13} />
            </button>
          </div>
        </div>
      </section>

      {/* Section 2: Compact 4-Column Architecture Strip */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="eyebrow-label">Built on Relate 1.6 embedded primitives</div>
          <span className="text-[12.5px] text-[#71717A]">Click any layer to inspect it live in the studio above</span>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {ARCHITECTURE_SPECS.map((cap) => (
            <button
              type="button"
              key={cap.title}
              onClick={() => onJumpToTab(cap.tab)}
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

      {/* Section 3: Benchmark Table */}
      <section id="benchmark" className="space-y-6">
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

      {/* Section 4: Full-Screen CTA Card */}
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
              Explore the full causal graph in your browser.
            </h2>
            <p className="text-[13.5px] text-[#A1A1AA] max-w-[54ch]">
              Runs locally via WebAssembly with zero API keys, or from your terminal with <code>opsvault</code> and <code>opsvault-mcp</code>.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => onExpandStudio('warroom')}
            className="btn-press inline-flex items-center gap-2 rounded-md bg-[#F4F4F6] hover:bg-white px-4 py-2 text-[13px] font-medium text-[#131417]"
          >
            Open incident studio <IconArrowUpRight size={14} />
          </button>
          <a
            href="https://github.com/Sreejesh06/opsvault"
            target="_blank"
            rel="noreferrer"
            className="btn-press inline-flex items-center gap-2 rounded-md border border-white/[0.12] bg-[#1E2026] hover:border-white/25 px-4 py-2 text-[13px] font-medium text-[#F4F4F6]"
          >
            <IconGitHub size={14} /> Sreejesh06/opsvault
          </a>
        </div>
      </section>
    </div>
  );
};
