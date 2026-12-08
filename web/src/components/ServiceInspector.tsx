import React from 'react';
import { GitCommit, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import type { ServiceDetail } from '../lib/relateEngine';

interface Props {
  detail: ServiceDetail;
  onClose: () => void;
  onSelectService: (name: string) => void;
}

export const ServiceInspector: React.FC<Props> = ({ detail, onClose, onSelectService }) => {
  return (
    <div className="rounded-xl border border-sky-500/40 bg-[#111622] p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-sm font-semibold text-sky-300">{detail.name}</span>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">
              tier: {detail.tier} · owner: {detail.owner}
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Live Relate WASM blast-radius inspection (`DEPENDS_ON` callers, upstream dependencies, commits &amp; runbooks)
          </p>
        </div>
        <button
          onClick={onClose}
          className="p-1 rounded hover:bg-[#1E2633] text-slate-400 hover:text-white"
          aria-label="Close service inspector"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="grid md:grid-cols-3 gap-3 text-xs">
        <div className="rounded-lg border border-[#1E2633] bg-[#0B0E14] p-3 space-y-2">
          <div className="font-mono text-[11px] text-slate-400">
            DOWNSTREAM CALLERS ({detail.downstreamCallers.length})
          </div>
          <div className="flex flex-wrap gap-1.5">
            {detail.downstreamCallers.length === 0 ? (
              <span className="text-slate-500 font-mono">Ingress / leaf caller</span>
            ) : (
              detail.downstreamCallers.map((c) => (
                <button
                  key={c}
                  onClick={() => onSelectService(c)}
                  className="px-2 py-0.5 rounded bg-[#172030] border border-[#2A3446] font-mono text-[11px] text-slate-200 hover:border-sky-400"
                >
                  {c}
                </button>
              ))
            )}
          </div>

          <div className="font-mono text-[11px] text-slate-400 pt-1">
            UPSTREAM DEPENDENCIES ({detail.upstreamDeps.length})
          </div>
          <div className="flex flex-wrap gap-1.5">
            {detail.upstreamDeps.length === 0 ? (
              <span className="text-slate-500 font-mono">Foundation store</span>
            ) : (
              detail.upstreamDeps.map((u) => (
                <button
                  key={u}
                  onClick={() => onSelectService(u)}
                  className="px-2 py-0.5 rounded bg-[#172030] border border-[#2A3446] font-mono text-[11px] text-emerald-300 hover:border-emerald-400"
                >
                  {u}
                </button>
              ))
            )}
          </div>
        </div>

        <div className="rounded-lg border border-[#1E2633] bg-[#0B0E14] p-3 space-y-2">
          <div className="font-mono text-[11px] text-slate-400">RECENT DEPLOY COMMITS</div>
          {detail.recentCommits.map((c) => (
            <div key={c.sha} className="border-b border-[#1E2633] last:border-0 pb-1.5 last:pb-0">
              <div className="flex items-center gap-1 font-mono text-[11px] text-amber-300">
                <GitCommit className="w-3 h-3" /> {c.sha} <span className="text-slate-500">· {c.author}</span>
              </div>
              <div className="text-[11px] text-slate-300 line-clamp-2">{c.message}</div>
            </div>
          ))}
        </div>

        <div className="rounded-lg border border-[#1E2633] bg-[#0B0E14] p-3 space-y-2">
          <div className="font-mono text-[11px] text-slate-400">GUARDING RUNBOOKS ({detail.runbooks.length})</div>
          {detail.runbooks.map((rb) => (
            <div key={rb.name} className="flex items-center justify-between gap-2 text-[11px] font-mono">
              <span className="truncate text-slate-200">{rb.name}</span>
              <span
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded shrink-0 ${
                  rb.drift_status === 'DRIFTED'
                    ? 'bg-red-500/20 text-red-300'
                    : 'bg-emerald-500/20 text-emerald-300'
                }`}
              >
                {rb.drift_status === 'DRIFTED' ? <ShieldAlert className="w-3 h-3" /> : <ShieldCheck className="w-3 h-3" />}
                {rb.drift_status}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
