import React from 'react';
import { IconAlert, IconArrowRight, IconCheck, IconCommit } from './StudioIcons';
import type { ServiceDetail } from '../lib/relateEngine';

interface Props {
  detail: ServiceDetail;
  onClose: () => void;
  onSelectService: (name: string) => void;
  backLabel?: string;
}

export const ServiceInspector: React.FC<Props> = ({
  detail,
  onClose,
  onSelectService,
  backLabel = 'Back to playbook',
}) => {
  return (
    <div className="panel-fade divide-y divide-white/[0.07]">
      <div className="pb-4 space-y-2.5">
        <button
          type="button"
          onClick={onClose}
          className="btn-press inline-flex items-center gap-1.5 text-[12px] font-medium text-[#A1A1AA] hover:text-[#F4F4F6]"
        >
          <span aria-hidden="true">←</span> {backLabel}
        </button>

        <div>
          <div className="text-[11px] font-medium text-[#71717A]">Service details</div>
          <h3 className="studio-view-title mt-0.5 truncate">{detail.name}</h3>
          <div className="text-[12px] text-[#E59A59] mt-0.5">
            {detail.owner} team · {detail.tier} tier
          </div>
        </div>
      </div>

      <div className="py-3.5 space-y-2">
        <div className="text-[12px] font-medium text-[#A1A1AA] tabular-nums">
          Affected downstream callers ({detail.downstreamCallers.length})
        </div>
        <div className="flex flex-wrap gap-1.5">
          {detail.downstreamCallers.length === 0 ? (
            <span className="text-[12px] text-[#71717A]">No downstream callers (edge entrypoint)</span>
          ) : (
            detail.downstreamCallers.map((c) => (
              <button
                type="button"
                key={c}
                onClick={() => onSelectService(c)}
                className="btn-press px-2.5 py-1 rounded-md bg-[#262932] border border-white/[0.09] text-[12px] font-medium text-[#F4F4F6] hover:border-white/25"
              >
                {c}
              </button>
            ))
          )}
        </div>
      </div>

      <div className="py-3.5 space-y-2">
        <div className="text-[12px] font-medium text-[#A1A1AA] tabular-nums">
          Upstream dependencies ({detail.upstreamDeps.length})
        </div>
        <div className="flex flex-wrap gap-1.5">
          {detail.upstreamDeps.length === 0 ? (
            <span className="text-[12px] text-[#71717A]">Core infrastructure (no upstream service deps)</span>
          ) : (
            detail.upstreamDeps.map((u) => (
              <button
                type="button"
                key={u}
                onClick={() => onSelectService(u)}
                className="btn-press inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#3ECF8E]/10 border border-[#3ECF8E]/25 text-[12px] font-medium text-[#3ECF8E] hover:border-[#3ECF8E]/50"
              >
                {u} <IconArrowRight size={11} />
              </button>
            ))
          )}
        </div>
      </div>

      <div className="py-3.5 space-y-2">
        <div className="text-[12px] font-medium text-[#A1A1AA]">Recent deploys</div>
        {detail.recentCommits.length === 0 ? (
          <div className="text-[12px] text-[#71717A]">No recent deploys recorded in this window.</div>
        ) : (
          <div className="space-y-2.5">
            {detail.recentCommits.map((c) => (
              <div key={c.sha} className="surface-inset p-2.5 space-y-1">
                <div className="flex items-center gap-1.5 font-mono text-[11px] text-[#E59A59]">
                  <IconCommit size={11} /> {c.sha}
                  <span className="font-sans text-[#71717A]">by {c.author}</span>
                </div>
                <div className="text-[12px] text-[#D4D4D8] leading-snug">{c.message}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="pt-3.5 space-y-2">
        <div className="text-[12px] font-medium text-[#A1A1AA] tabular-nums">
          Linked runbooks ({detail.runbooks.length})
        </div>
        {detail.runbooks.length === 0 ? (
          <div className="text-[12px] text-[#71717A]">No runbooks cover this service yet.</div>
        ) : (
          <div className="space-y-2">
            {detail.runbooks.map((rb) => (
              <div key={rb.name} className="surface-inset px-2.5 py-2 flex items-center justify-between gap-2">
                <span className="truncate font-mono text-[11.5px] text-[#F4F4F6]">{rb.name}</span>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium shrink-0 ${
                    rb.drift_status === 'DRIFTED'
                      ? 'bg-[#F06E6E]/15 text-[#F06E6E]'
                      : 'bg-[#3ECF8E]/12 text-[#3ECF8E]'
                  }`}
                >
                  {rb.drift_status === 'DRIFTED' ? <IconAlert size={11} /> : <IconCheck size={11} />}
                  {rb.drift_status === 'DRIFTED' ? 'Needs update' : 'Verified'}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
