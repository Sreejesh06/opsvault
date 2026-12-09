import React, { useState } from 'react';
import { IconArrowRight, IconArrowUpRight, IconCheck, IconCopy, IconGitHub } from './StudioIcons';

export type StudioTabTarget = 'warroom' | 'preflight' | 'byo' | 'ingest' | 'drift' | 'rehearse' | 'cypher';

interface Props {
  teamsSparedSample: number;
  rootTeamSample: string;
  onJumpToTab: (tab: StudioTabTarget) => void;
  onExpandStudio: (tab?: StudioTabTarget) => void;
}

const RELATE_CAPABILITIES: Array<{
  kicker: string;
  title: string;
  detail: string;
  tab: StudioTabTarget;
}> = [
  {
    kicker: 'ADR-0807 · Directory',
    title: 'Markdown vault + ontology.yaml',
    detail: 'Read raw git-tracked runbooks and incident postmortems directly without sidecar lockfiles.',
    tab: 'drift',
  },
  {
    kicker: 'Pre-filtered ANN',
    title: 'VECTOR INDEX ... WHERE',
    detail: 'Quarantines DRIFTED runbooks inside Relate’s HNSW scan so stale steps never rank #1.',
    tab: 'warroom',
  },
  {
    kicker: 'Cypher 25 · ->*',
    title: 'Quantified dependency collapse',
    detail: 'Walks multi-hop DEPENDS_ON paths to tie downstream symptom storms to one upstream commit.',
    tab: 'warroom',
  },
  {
    kicker: 'ADR-0773 · Gate',
    title: 'conn.classify() planner gate',
    detail: 'Rejects mutating statements—including PROFILE CREATE—before the executor allocates rows.',
    tab: 'cypher',
  },
  {
    kicker: 'ADR-0775 · ACID',
    title: 'Uncommitted pre-deploy simulation',
    detail: 'Injects proposed commits inside db.begin(), audits drift across callers, then rolls back.',
    tab: 'preflight',
  },
  {
    kicker: 'incident_embed',
    title: 'Historical outage deja-vu',
    detail: 'Pairs 64-D outage embeddings with shared blast-radius overlap for fast MTTR context.',
    tab: 'preflight',
  },
  {
    kicker: 'Zero-install WASM',
    title: 'BYO Compose + .env compiler',
    detail: 'Compiles your local Compose topology and runbooks into an isolated RelateDb tab-locally.',
    tab: 'byo',
  },
  {
    kicker: '9 MCP tools',
    title: 'opsvault-mcp + CLI parity',
    detail: 'Exposes preflight, triage, drift CI, telemetry ingest, and Markdown diff healing over stdio/HTTP.',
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
    <div className="relative z-10 max-w-[1216px] mx-auto px-5 sm:px-6 pb-20 space-y-24">
      {/* Section 1: Architectural Relate Primitive Grid */}
      <section className="space-y-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-2 max-w-[60ch]">
            <div className="kicker-mono">Relate 1.6.0 graph runtime</div>
            <h2 className="display-h2 text-3xl sm:text-[42px] text-[#FAFAFA]">
              Every diagnostic trace resolves inside{' '}
              <span className="font-serif-italic text-[#E8804A]">one embedded graph.</span>
            </h2>
          </div>
          <p className="text-sm text-[#BEBEBE] max-w-[44ch] leading-relaxed">
            Click any primitive below to inspect its live Cypher plan, vector filter, or transaction lifecycle directly in the studio above.
          </p>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {RELATE_CAPABILITIES.map((cap) => (
            <button
              type="button"
              key={cap.title}
              onClick={() => onJumpToTab(cap.tab)}
              className="group text-left rounded-[2px] border border-white/[0.10] bg-white/[0.025] hover:bg-white/[0.045] hover:border-[#E8804A]/45 p-4 space-y-2 transition-colors duration-150"
            >
              <div className="flex items-center justify-between">
                <span className="kicker-mono">{cap.kicker}</span>
                <IconArrowUpRight
                  size={13}
                  className="text-[#737373] group-hover:text-[#FAFAFA] transition-colors duration-150"
                />
              </div>
              <div className="text-[14px] font-medium text-[#FAFAFA]">{cap.title}</div>
              <p className="text-xs text-[#BEBEBE] leading-relaxed">{cap.detail}</p>
            </button>
          ))}
        </div>
      </section>

      {/* Section 2: 120-Case Held-Out Outage Evaluation */}
      <section id="benchmark" className="space-y-8">
        <div className="space-y-2 max-w-[64ch]">
          <div className="kicker-mono">Reproducible evaluation · 120 held-out cases</div>
          <h2 className="display-h2 text-3xl sm:text-[42px] text-[#FAFAFA]">
            Unfiltered vector RAG poisons responders{' '}
            <span className="font-serif-italic text-[#E8804A]">one time in three.</span>
          </h2>
          <p className="text-sm text-[#BEBEBE] max-w-[62ch] leading-relaxed">
            Evaluated offline against <code className="text-[#FAFAFA]">data/opsvault.rl</code> across 30 alert storms, 30 drifted-runbook traps, 30 Sentry/OTLP stacktraces, and 30 ambiguous edge cases (<code className="text-[#FAFAFA]">scripts/benchmark.py</code>).
          </p>
        </div>

        <div className="surface-window overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/[0.08] bg-[#121212] text-[11px] font-mono text-[#737373]">
                  <th className="py-3 px-4 font-normal">Retrieval strategy</th>
                  <th className="py-3 px-4 font-normal text-right">Root-cause accuracy</th>
                  <th className="py-3 px-4 font-normal text-right">Verified runbook P@1</th>
                  <th className="py-3 px-4 font-normal text-right">Drifted poison rate</th>
                  <th className="py-3 px-4 font-normal text-right">Median latency</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06] text-xs font-mono tabular-nums">
                {BENCHMARK_ROWS.map((row) => (
                  <tr
                    key={row.strategy}
                    className={row.highlight ? 'bg-[#00C950]/[0.05]' : 'hover:bg-white/[0.02]'}
                  >
                    <td className="py-3.5 px-4 text-[#FAFAFA] font-medium flex items-center gap-2">
                      {row.highlight && <span className="h-2 w-2 rounded-full bg-[#00C950] shrink-0" />}
                      {row.strategy}
                    </td>
                    <td className="py-3.5 px-4 text-right text-[#FAFAFA]">
                      <div className="inline-flex items-center gap-2 justify-end">
                        <div className="w-20 h-1.5 rounded-full bg-white/[0.08] overflow-hidden hidden sm:block">
                          <div
                            className={`h-full ${row.highlight ? 'bg-[#00C950]' : 'bg-[#737373]'}`}
                            style={{ width: `${row.rootAccuracy}%` }}
                          />
                        </div>
                        <span>{row.rootAccuracy.toFixed(1)}%</span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-right text-[#FAFAFA]">{row.precisionAt1.toFixed(1)}%</td>
                    <td
                      className={`py-3.5 px-4 text-right ${
                        row.poisonRate === 0 ? 'text-[#00C950]' : 'text-[#FF8A94]'
                      }`}
                    >
                      {row.poisonRate.toFixed(1)}%
                    </td>
                    <td className="py-3.5 px-4 text-right text-[#BEBEBE]">{row.medianMs}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Section 3: 3 Workflow Deep-Dives */}
      <section className="grid md:grid-cols-3 gap-4">
        <div className="surface-card p-6 flex flex-col justify-between gap-5">
          <div className="space-y-2.5">
            <div className="kicker-mono tabular-nums">On-call sleep ledger</div>
            <h3 className="display-h3 text-2xl text-[#FAFAFA]">
              Wake the {rootTeamSample} team. Leave {teamsSparedSample} downstream teams asleep.
            </h3>
            <p className="text-xs text-[#BEBEBE] leading-relaxed">
              The 03:14 AM Flight Recorder walks alert arrival hops back to the upstream root commit instead of paging every symptom service owner.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onJumpToTab('warroom')}
            className="inline-flex items-center gap-1.5 text-xs font-mono text-[#E8804A] hover:text-[#FAFAFA] transition-colors duration-150"
          >
            Inspect storm-01 flight recorder <IconArrowRight size={13} />
          </button>
        </div>

        <div className="surface-card p-6 flex flex-col justify-between gap-5">
          <div className="space-y-2.5">
            <div className="kicker-mono">Counterfactual rollback gate</div>
            <h3 className="display-h3 text-2xl text-[#FAFAFA]">
              Break things inside a transaction before CI merges them.
            </h3>
            <p className="text-xs text-[#BEBEBE] leading-relaxed">
              Simulate env var renames or deleted handlers inside <code className="text-[#FAFAFA]">db.begin()</code>, surface past outage twins, then roll back clean.
            </p>
            <div className="surface-inset px-2.5 py-2 flex items-center justify-between gap-2 text-[11px] font-mono text-[#BEBEBE]">
              <span className="truncate">{preflightCmd}</span>
              <button
                type="button"
                onClick={copyCli}
                aria-label="Copy opsvault preflight CLI command"
                className="shrink-0 p-1 rounded hover:bg-white/[0.08] text-[#737373] hover:text-[#FAFAFA]"
              >
                {copiedCmd ? <IconCheck size={12} className="text-[#00C950]" /> : <IconCopy size={12} />}
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onJumpToTab('preflight')}
            className="inline-flex items-center gap-1.5 text-xs font-mono text-[#E8804A] hover:text-[#FAFAFA] transition-colors duration-150"
          >
            Run preflight simulator <IconArrowRight size={13} />
          </button>
        </div>

        <div className="surface-card p-6 flex flex-col justify-between gap-5">
          <div className="space-y-2.5">
            <div className="kicker-mono">Browser WASM sandbox</div>
            <h3 className="display-h3 text-2xl text-[#FAFAFA]">
              Bring your own Compose stack and runbooks.
            </h3>
            <p className="text-xs text-[#BEBEBE] leading-relaxed">
              Compile local YAML manifests, redacted env keys, and Markdown runbooks straight into WebAssembly and inspect SPOF blast radii immediately.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onJumpToTab('byo')}
            className="inline-flex items-center gap-1.5 text-xs font-mono text-[#E8804A] hover:text-[#FAFAFA] transition-colors duration-150"
          >
            Launch BYO WASM compiler <IconArrowRight size={13} />
          </button>
        </div>
      </section>

      {/* Section 4: Closing Banner & Architecture Links */}
      <section className="surface-window px-6 py-8 sm:px-10 flex flex-wrap items-center justify-between gap-6">
        <div className="flex items-center gap-5">
          <img
            src="./mascot-sentinel.png"
            alt="OpsVault sentinel mascot"
            className="h-20 w-20 object-contain shrink-0 hidden sm:block"
          />
          <div className="space-y-1.5">
            <div className="kicker-mono">Zero API keys · MIT open source</div>
            <h2 className="display-h2 text-2xl sm:text-3xl text-[#FAFAFA]">
              Inspect the whole graph in full-screen mode.
            </h2>
            <p className="text-xs text-[#BEBEBE] max-w-[54ch]">
              Switch seamlessly between interactive browser WebAssembly debugging, Markdown-Vault reads (`relate -d ./vault`), and the 9-tool `opsvault-mcp` stdio server.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => onExpandStudio('warroom')}
            className="inline-flex items-center gap-2 rounded-[6px] bg-[#FAFAFA] hover:bg-[#E5E5E5] px-4 py-2 text-xs font-mono uppercase tracking-[0.06em] text-[#0A0A0A] transition-colors duration-150"
          >
            Open full studio <IconArrowUpRight size={14} />
          </button>
          <a
            href="https://github.com/Sreejesh06/opsvault"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-2 rounded-[6px] border border-white/15 bg-[#121212] hover:border-white/30 px-4 py-2 text-xs font-mono text-[#FAFAFA] transition-colors duration-150"
          >
            <IconGitHub size={14} /> Sreejesh06/opsvault
          </a>
        </div>
      </section>
    </div>
  );
};
