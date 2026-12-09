import React from 'react';
import { IconArrowUpRight, IconCheck, IconClose, IconGitHub } from './StudioIcons';

interface Props {
  open: boolean;
  onClose: () => void;
}

const BENCHMARK_ROWS = [
  {
    strategy: 'OpsVault (Relate 1.6 Hybrid + Graph)',
    rootAccuracy: '95.0%',
    precisionAt1: '93.3%',
    poisonRate: '0.0%',
    medianMs: '1.22 ms',
    highlight: true,
  },
  {
    strategy: 'Lexical Full-Text (Unfiltered)',
    rootAccuracy: '75.0%',
    precisionAt1: '54.2%',
    poisonRate: '35.8%',
    medianMs: '0.32 ms',
    highlight: false,
  },
  {
    strategy: 'Flat Vector RAG (Unfiltered)',
    rootAccuracy: '72.5%',
    precisionAt1: '50.0%',
    poisonRate: '33.3%',
    medianMs: '0.74 ms',
    highlight: false,
  },
];

export const AboutOverviewModal: React.FC<Props> = ({ open, onClose }) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0D0E12]/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="About OpsVault and Benchmark Evidence"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl surface-window overflow-hidden shadow-2xl flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-white/[0.08] bg-[#15161B] flex items-center justify-between">
          <div>
            <h2 className="text-[15.5px] font-semibold text-[#F4F4F6]">About OpsVault &amp; 120-Incident Benchmark</h2>
            <p className="text-[12px] text-[#A1A1AA]">
              Built on Relate by Neo4j (1.6.0 WebAssembly + CLI + 9-tool MCP server)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md hover:bg-white/[0.08] text-[#71717A] hover:text-[#F4F4F6]"
            aria-label="Close about modal"
          >
            <IconClose size={15} />
          </button>
        </div>

        <div className="p-5 space-y-6 overflow-y-auto bg-[#18191E]">
          {/* Core Value Summary */}
          <div className="grid sm:grid-cols-[1fr_auto] gap-5 items-center surface-card p-4">
            <div className="space-y-2">
              <div className="eyebrow-label">What OpsVault solves</div>
              <p className="text-[13.5px] text-[#D4D4D8] leading-relaxed">
                When one bad deploy triggers fifty downstream alerts at 3 AM, plain dashboards wake six wrong teams and plain vector RAG suggests runbooks referencing deleted env variables. OpsVault connects service dependencies, commits, and Markdown runbooks in one embedded graph so engineers find the single root deploy, copy verified fixes, and catch breaking PRs before merge.
              </p>
            </div>
            <img
              src="./asset-causal-prism.png"
              alt="OpsVault causal graph stack"
              className="h-28 w-auto object-contain hidden sm:block select-none"
            />
          </div>

          {/* Benchmark Table */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[13.5px] font-semibold text-[#F4F4F6]">
                Why graph-filtered retrieval beats plain vector RAG (120 held-out cases)
              </h3>
              <span className="text-[11.5px] font-mono text-[#71717A]">scripts/benchmark.py</span>
            </div>
            <div className="surface-inset overflow-x-auto">
              <table className="w-full text-left border-collapse text-[12.5px]">
                <thead>
                  <tr className="border-b border-white/[0.08] text-[#A1A1AA]">
                    <th className="py-2.5 px-3.5 font-medium">Method</th>
                    <th className="py-2.5 px-3.5 font-medium text-right">Root-cause accuracy</th>
                    <th className="py-2.5 px-3.5 font-medium text-right">Verified P@1</th>
                    <th className="py-2.5 px-3.5 font-medium text-right">Stale poison rate</th>
                    <th className="py-2.5 px-3.5 font-medium text-right">Median</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06] tabular-nums">
                  {BENCHMARK_ROWS.map((r) => (
                    <tr key={r.strategy} className={r.highlight ? 'bg-[#3ECF8E]/[0.07]' : ''}>
                      <td className="py-2.5 px-3.5 font-medium text-[#F4F4F6] flex items-center gap-2">
                        {r.highlight && <IconCheck size={13} className="text-[#3ECF8E]" />}
                        {r.strategy}
                      </td>
                      <td className="py-2.5 px-3.5 text-right font-mono text-[#F4F4F6]">{r.rootAccuracy}</td>
                      <td className="py-2.5 px-3.5 text-right font-mono text-[#F4F4F6]">{r.precisionAt1}</td>
                      <td
                        className={`py-2.5 px-3.5 text-right font-mono ${
                          r.poisonRate === '0.0%' ? 'text-[#3ECF8E]' : 'text-[#F06E6E]'
                        }`}
                      >
                        {r.poisonRate}
                      </td>
                      <td className="py-2.5 px-3.5 text-right font-mono text-[#A1A1AA]">{r.medianMs}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Architecture Docs Links */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/[0.08]">
            <div className="flex flex-wrap items-center gap-3 text-[12px] font-medium text-[#A1A1AA]">
              <a
                href="https://github.com/Sreejesh06/opsvault/blob/main/JUDGING.md"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 hover:text-[#F4F4F6]"
              >
                Judging guide <IconArrowUpRight size={11} />
              </a>
              <a
                href="https://github.com/Sreejesh06/opsvault/blob/main/docs/ARCHITECTURE.md"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 hover:text-[#F4F4F6]"
              >
                Architecture <IconArrowUpRight size={11} />
              </a>
              <a
                href="https://github.com/Sreejesh06/opsvault/blob/main/docs/EVIDENCE.md"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 hover:text-[#F4F4F6]"
              >
                120-case evidence <IconArrowUpRight size={11} />
              </a>
            </div>
            <a
              href="https://github.com/Sreejesh06/opsvault"
              target="_blank"
              rel="noreferrer"
              className="btn-press inline-flex items-center gap-1.5 rounded-md border border-white/[0.12] bg-[#15161B] hover:border-white/25 px-3 py-1.5 text-[12px] font-medium text-[#F4F4F6]"
            >
              <IconGitHub size={13} /> Sreejesh06/opsvault
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};
