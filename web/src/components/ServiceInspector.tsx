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
    <div className="divide-y divide-white/[0.07]">
      <div className="pb-3.5 space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] text-[#71717A] mb-0.5">Service inspector</div>
            <div className="font-mono text-sm font-medium text-[#F2F3F5] truncate">{detail.name}</div>
            <div className="text-[11px] font-mono text-[#E59A59] mt-0.5">
              {detail.tier} · owner: {detail.owner}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-[#18191E] px-2 py-1 text-[11px] text-[#A1A1AA] hover:text-[#F2F3F5] transition-colors duration-150 shrink-0"
            aria-label="Close service inspector"
          >
            <IconClose size={12} /> Overview
          </button>
        </div>
      </div>

      <div className="py-3.5 space-y-2">
        <div className="text-xs font-medium text-[#A1A1AA] tabular-nums">
          Downstream callers ({detail.downstreamCallers.length})
        </div>
        <div className="flex flex-wrap gap-1.5">
          {detail.downstreamCallers.length === 0 ? (
            <span className="text-[11px] font-mono text-[#71717A]">Ingress / leaf caller</span>
          ) : (
            detail.downstreamCallers.map((c) => (
              <button
                type="button"
                key={c}
                onClick={() => onSelectService(c)}
                className="px-2 py-0.5 rounded bg-[#262932] border border-white/[0.08] font-mono text-[11px] text-[#F2F3F5] hover:border-white/25 transition-colors duration-150"
              >
                {c}
              </button>
            ))
          )}
        </div>
      </div>

      <div className="py-3.5 space-y-2">
        <div className="text-xs font-medium text-[#A1A1AA] tabular-nums">
          Upstream dependencies ({detail.upstreamDeps.length})
        </div>
        <div className="flex flex-wrap gap-1.5">
          {detail.upstreamDeps.length === 0 ? (
            <span className="text-[11px] font-mono text-[#71717A]">Foundation data store</span>
          ) : (
            detail.upstreamDeps.map((u) => (
              <button
                type="button"
                key={u}
                onClick={() => onSelectService(u)}
                className="px-2 py-0.5 rounded bg-[#3ECF8E]/10 border border-[#3ECF8E]/25 font-mono text-[11px] text-[#3ECF8E] hover:border-[#3ECF8E]/50 transition-colors duration-150"
              >
                {u}
              </button>
            ))
          )}
        </div>
      </div>

      <div className="py-3.5 space-y-2">
        <div className="text-xs font-medium text-[#A1A1AA]">Recent deploy commits</div>
        {detail.recentCommits.length === 0 ? (
          <div className="text-[11px] font-mono text-[#71717A]">No recent commits recorded</div>
        ) : (
          <div className="space-y-2">
            {detail.recentCommits.map((c) => (
              <div key={c.sha} className="text-xs">
                <div className="flex items-center gap-1.5 font-mono text-[11px] text-[#E59A59]">
                  <IconCommit size={11} /> {c.sha} <span className="text-[#71717A]">· {c.author}</span>
                </div>
                <div className="text-[11px] text-[#A1A1AA] line-clamp-2 mt-0.5">{c.message}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="pt-3.5 space-y-2">
        <div className="text-xs font-medium text-[#A1A1AA] tabular-nums">
          Guarding runbooks ({detail.runbooks.length})
        </div>
        <div className="space-y-1.5">
          {detail.runbooks.map((rb) => (
            <div key={rb.name} className="flex items-center justify-between gap-2 text-[11px] font-mono">
              <span className="truncate text-[#F2F3F5]">{rb.name}</span>
              <span
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded shrink-0 ${
                  rb.drift_status === 'DRIFTED'
                    ? 'bg-[#F06E6E]/15 text-[#F06E6E]'
                    : 'bg-[#3ECF8E]/12 text-[#3ECF8E]'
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
