import React from 'react';
import { IconAlert, IconCheck, IconClose, IconCommit } from './StudioIcons';
import type { ServiceDetail } from '../lib/relateEngine';

interface Props {
  detail: ServiceDetail;
  onClose: () => void;
  onSelectService: (name: string) => void;
}

export const ServiceInspector: React.FC<Props> = ({ detail, onClose, onSelectService }) => {
  return (
    <div className="surface-card border-[#E8804A]/35 p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm font-medium text-[#FAFAFA]">{detail.name}</span>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-[#D25611]/12 text-[#E8804A] border border-[#D25611]/30">
              tier: {detail.tier} · owner: {detail.owner}
            </span>
          </div>
          <p className="text-xs text-[#737373] mt-1">
            Live Relate WASM neighborhood across <code className="text-[#BEBEBE]">DEPENDS_ON</code> edges, deployment commits, and guarded runbooks.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-[6px] hover:bg-white/[0.08] text-[#737373] hover:text-[#FAFAFA] transition-colors duration-150"
          aria-label="Close service inspector"
        >
          <IconClose size={15} />
        </button>
      </div>

      <div className="grid md:grid-cols-3 gap-3 text-xs">
        <div className="surface-inset p-3 space-y-2">
          <div className="kicker-mono tabular-nums">
            Downstream callers ({detail.downstreamCallers.length})
          </div>
          <div className="flex flex-wrap gap-1.5">
            {detail.downstreamCallers.length === 0 ? (
              <span className="text-[#737373] font-mono">Ingress / leaf caller</span>
            ) : (
              detail.downstreamCallers.map((c) => (
                <button
                  type="button"
                  key={c}
                  onClick={() => onSelectService(c)}
                  className="px-2 py-0.5 rounded-[5px] bg-white/[0.05] border border-white/[0.09] font-mono text-[11px] text-[#BEBEBE] hover:border-[#E8804A]/60 hover:text-[#FAFAFA] transition-colors duration-150"
                >
                  {c}
                </button>
              ))
            )}
          </div>

          <div className="kicker-mono tabular-nums pt-1.5">
            Upstream dependencies ({detail.upstreamDeps.length})
          </div>
          <div className="flex flex-wrap gap-1.5">
            {detail.upstreamDeps.length === 0 ? (
              <span className="text-[#737373] font-mono">Foundation data store</span>
            ) : (
              detail.upstreamDeps.map((u) => (
                <button
                  type="button"
                  key={u}
                  onClick={() => onSelectService(u)}
                  className="px-2 py-0.5 rounded-[5px] bg-[#00C950]/10 border border-[#00C950]/25 font-mono text-[11px] text-[#00C950] hover:border-[#00C950]/60 transition-colors duration-150"
                >
                  {u}
                </button>
              ))
            )}
          </div>
        </div>

        <div className="surface-inset p-3 space-y-2">
          <div className="kicker-mono">Recent deploy commits</div>
          {detail.recentCommits.map((c) => (
            <div key={c.sha} className="border-b border-white/[0.06] last:border-0 pb-1.5 last:pb-0">
              <div className="flex items-center gap-1.5 font-mono text-[11px] text-[#E8804A]">
                <IconCommit size={12} /> {c.sha} <span className="text-[#737373]">· {c.author}</span>
              </div>
              <div className="text-[11px] text-[#BEBEBE] line-clamp-2 mt-0.5">{c.message}</div>
            </div>
          ))}
        </div>

        <div className="surface-inset p-3 space-y-2">
          <div className="kicker-mono tabular-nums">Guarding runbooks ({detail.runbooks.length})</div>
          {detail.runbooks.map((rb) => (
            <div key={rb.name} className="flex items-center justify-between gap-2 text-[11px] font-mono">
              <span className="truncate text-[#BEBEBE]">{rb.name}</span>
              <span
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded shrink-0 ${
                  rb.drift_status === 'DRIFTED'
                    ? 'bg-[#E40014]/15 text-[#FF6B78] border border-[#E40014]/30'
                    : 'bg-[#00C950]/12 text-[#00C950] border border-[#00C950]/25'
                }`}
              >
                {rb.drift_status === 'DRIFTED' ? <IconAlert size={11} /> : <IconCheck size={11} />}
                {rb.drift_status}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
