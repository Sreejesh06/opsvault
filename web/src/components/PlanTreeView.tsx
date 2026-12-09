import React from 'react';
import type { PlanOperatorNode, RelatePlan } from '../lib/relateEngine';

interface Props {
  plan: RelatePlan;
}

const PlanNodeRow: React.FC<{ node: PlanOperatorNode; depth: number }> = ({ node, depth }) => {
  const actual = node.actual ?? {};
  return (
    <div className="space-y-1">
      <div
        className="rounded-md border border-white/[0.08] bg-[#15161B] flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 font-mono text-[11.5px]"
        style={{ marginLeft: `${depth * 18}px` }}
      >
        <div className="flex items-center gap-2">
          <span className="text-[#3ECF8E] font-medium">{node.operator}</span>
          {node.details && <span className="text-[#71717A] truncate max-w-[360px]">{node.details}</span>}
        </div>
        <div className="flex items-center gap-3 text-[#71717A] tabular-nums">
          {actual.rows !== undefined && <span>rows: <strong className="text-[#F4F4F6]">{actual.rows}</strong></span>}
          {actual.db_hits !== undefined && <span>db_hits: <strong className="text-[#F4F4F6]">{actual.db_hits}</strong></span>}
          {actual.time_ms !== undefined && <span>time: <strong className="text-[#E59A59]">{actual.time_ms.toFixed(3)}ms</strong></span>}
          {actual.memory_bytes !== undefined && actual.memory_bytes > 0 && (
            <span>mem: {actual.memory_bytes}B</span>
          )}
        </div>
      </div>
      {(node.children ?? []).map((child, idx) => (
        <PlanNodeRow key={`${child.operator}-${idx}`} node={child} depth={depth + 1} />
      ))}
    </div>
  );
};

export const PlanTreeView: React.FC<Props> = ({ plan }) => {
  if (!plan?.root) return null;
  return (
    <div className="border-b border-white/[0.075] bg-[#18191E] p-4 space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-[12.5px] font-semibold text-[#F4F4F6]">
          Query execution plan
        </span>
        <span className="font-mono text-[11px] text-[#71717A]">
          {plan.schema ?? 'relate.plan/v1'}{plan.profiled ? ' · PROFILED' : ''}
        </span>
      </div>
      <PlanNodeRow node={plan.root} depth={0} />
    </div>
  );
};
