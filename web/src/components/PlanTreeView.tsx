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
        className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#1E2633] bg-[#0B0E14] px-3 py-1.5 font-mono text-[11px]"
        style={{ marginLeft: `${depth * 18}px` }}
      >
        <div className="flex items-center gap-2">
          <span className="text-emerald-400 font-semibold">{node.operator}</span>
          {node.details && <span className="text-slate-400 truncate max-w-[360px]">{node.details}</span>}
        </div>
        <div className="flex items-center gap-3 text-slate-400">
          {actual.rows !== undefined && <span>rows: <strong className="text-white">{actual.rows}</strong></span>}
          {actual.db_hits !== undefined && <span>db_hits: <strong className="text-white">{actual.db_hits}</strong></span>}
          {actual.time_ms !== undefined && <span>time: <strong className="text-sky-300">{actual.time_ms.toFixed(3)}ms</strong></span>}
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
    <div className="rounded-xl border border-[#1E2633] bg-[#111622] p-4 space-y-2">
      <div className="flex items-center justify-between text-xs font-mono">
        <span className="text-emerald-400 font-semibold">
          Relate Execution Plan ({plan.schema ?? 'relate.plan/v1'}{plan.profiled ? ' · PROFILED' : ''})
        </span>
      </div>
      <PlanNodeRow node={plan.root} depth={0} />
    </div>
  );
};
