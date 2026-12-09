import React, { useEffect, useMemo, useState } from 'react';
import { IconAlert, IconCheck, IconPlus, IconRollback, IconSearch } from './StudioIcons';
import type { BrowserOpsVault, HealPreview } from '../lib/relateEngine';
import type { RunbookRow } from '../types/studio';

interface Props {
  vault: BrowserOpsVault;
  runbooks: RunbookRow[];
  services: Array<{ name: string; tier: string; owner: string }>;
  selectedSlug: string | null;
  onSelectSlug: (slug: string) => void;
  defaultCreateService?: string | null;
  onRunbookMutated: () => void;
}

export const RunbooksWorkspace: React.FC<Props> = ({
  vault,
  runbooks,
  services,
  selectedSlug,
  onSelectSlug,
  defaultCreateService,
  onRunbookMutated,
}) => {
  const [filter, setFilter] = useState<'DRIFTED' | 'VERIFIED' | 'ALL'>('DRIFTED');
  const [search, setSearch] = useState('');

  // Inline transaction auto-fix state (runs inside real Relate db.begin() / rollback() / commit())
  const [previewPlan, setPreviewPlan] = useState<HealPreview | null>(null);
  const [txOpen, setTxOpen] = useState(false);
  const [txLog, setTxLog] = useState<string[]>([]);
  const [txBookmark, setTxBookmark] = useState<string | null>(null);
  const [showTxLog, setShowTxLog] = useState(false);

  // Inline "+ New runbook" composer
  const [creating, setCreating] = useState(Boolean(defaultCreateService));
  const [newTitle, setNewTitle] = useState('');
  const [newService, setNewService] = useState(defaultCreateService ?? services[0]?.name ?? '');
  const [newBody, setNewBody] = useState(
    `# Recovery Playbook\n\n## Diagnostic Verification\n1. Check service health endpoints and active pods.\n\`\`\`bash\nkubectl -n prod get pods -l app=service\n\`\`\`\n\n## Mitigation & Rollback\n1. Roll back recent deployment if error budget burn exceeds threshold.\n\`\`\`bash\nkubectl -n prod rollout undo deployment/service\n\`\`\``,
  );
  const [createError, setCreateError] = useState<string | null>(null);

  useEffect(() => {
    if (defaultCreateService) {
      setCreating(true);
      setNewService(defaultCreateService);
      setNewTitle(`${defaultCreateService} Recovery Runbook`);
      setNewBody(
        `# ${defaultCreateService} Recovery Playbook\n\n## Diagnostic Verification\n1. Inspect logs and resource saturation on \`${defaultCreateService}\`.\n\`\`\`bash\nkubectl -n prod logs deploy/${defaultCreateService} --since=15m | tail -n 80\n\`\`\`\n\n## Mitigation & Rollback\n1. Undo recent rollout on \`${defaultCreateService}\` if upstream errors persist.\n\`\`\`bash\nkubectl -n prod rollout undo deployment/${defaultCreateService}\n\`\`\``,
      );
    }
  }, [defaultCreateService]);

  const driftedCount = runbooks.filter((r) => r.drift_status === 'DRIFTED').length;
  const verifiedCount = runbooks.filter((r) => r.drift_status === 'VERIFIED').length;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return runbooks.filter((r) => {
      if (filter !== 'ALL' && r.drift_status !== filter) return false;
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        r.runbook.toLowerCase().includes(q) ||
        r.service.toLowerCase().includes(q)
      );
    });
  }, [runbooks, filter, search]);

  // If user navigates directly to a specific runbook slug (e.g. from Incidents or Deploy Checks), switch filter cleanly
  useEffect(() => {
    if (!selectedSlug) return;
    const match = runbooks.find((r) => r.runbook === selectedSlug);
    if (match && filter !== 'ALL' && match.drift_status !== filter) {
      setFilter('ALL');
    }
  }, [selectedSlug, runbooks, filter]);

  const activeRunbook =
    runbooks.find((r) => r.runbook === selectedSlug) ?? filtered[0] ?? runbooks[0] ?? null;

  // Roll back any uncommitted tx safely if user switches away from the active runbook
  function cancelActiveTx(reason = 'Cancelled inline diff preview') {
    if (!txOpen) {
      setPreviewPlan(null);
      return;
    }
    try {
      vault.db.rollback();
    } catch {
      // ignore if already closed
    }
    setTxOpen(false);
    setPreviewPlan(null);
    setTxLog((prev) => [`[db.rollback()] ${reason}`, ...prev.slice(0, 7)]);
    onRunbookMutated();
  }

  function handleStartPreviewFix(rbSlug: string) {
    if (txOpen) cancelActiveTx('Reverted prior uncommitted preview');
    const plan = vault.prepareHealPlan(rbSlug);
    vault.db.begin();
    const brokenDuring = vault.applyHealInsideOpenTx(plan);
    setPreviewPlan({ ...plan, duringTxBrokenRefs: brokenDuring });
    setTxOpen(true);
    setTxBookmark(null);
    setTxLog((prev) => [
      `[db.begin()] Pinned snapshot for ${rbSlug}. Broken refs: ${plan.beforeBrokenRefs} -> ${brokenDuring}`,
      ...prev.slice(0, 7),
    ]);
  }

  function handleCommitFix() {
    if (!txOpen || !previewPlan) return;
    const bookmark = vault.db.commit() ?? 'relate:committed';
    const healedSlug = previewPlan.runbook;
    setTxOpen(false);
    setPreviewPlan(null);
    setTxBookmark(bookmark);
    setTxLog((prev) => [
      `[db.commit()] Applied verified update to ${healedSlug} (${bookmark})`,
      ...prev.slice(0, 7),
    ]);
    onSelectSlug(healedSlug);
    onRunbookMutated();
  }

  function handleFixAllOutdated() {
    if (txOpen) cancelActiveTx('Cancelled open preview before batch fix');
    const driftedList = runbooks.filter((r) => r.drift_status === 'DRIFTED');
    if (driftedList.length === 0) return;

    let fixed = 0;
    let lastBookmark = '';
    for (const item of driftedList) {
      const plan = vault.prepareHealPlan(item.runbook);
      vault.db.begin();
      try {
        vault.applyHealInsideOpenTx(plan);
        lastBookmark = vault.db.commit() ?? 'relate:batch';
        fixed += 1;
      } catch {
        try {
          vault.db.rollback();
        } catch {
          // ignore
        }
      }
    }
    setTxBookmark(lastBookmark || 'relate:batch');
    setTxLog((prev) => [
      `[batch db.commit()] Updated ${fixed} outdated runbook(s) (${lastBookmark})`,
      ...prev.slice(0, 7),
    ]);
    setFilter('ALL');
    onRunbookMutated();
  }

  function handleCreateRunbook(e: React.FormEvent) {
    e.preventDefault();
    setCreateError(null);
    try {
      const created = vault.createRunbook({
        title: newTitle,
        service: newService || services[0]?.name || 'pgbouncer-primary',
        body: newBody,
      });
      setCreating(false);
      setNewTitle('');
      setFilter('ALL');
      onSelectSlug(created.name);
      onRunbookMutated();
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div className="panel-fade flex-1 flex flex-col lg:grid lg:grid-cols-[320px_1fr] min-h-0">
      {/* Left Rail: Runbook Library */}
      <aside className="bg-[#15161B] border-b lg:border-b-0 lg:border-r border-white/[0.075] flex flex-col min-h-0">
        <div className="p-3 border-b border-white/[0.075] space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[13.5px] font-semibold text-[#F4F4F6]">Runbooks</h2>
            <button
              type="button"
              onClick={() => {
                if (txOpen) cancelActiveTx();
                setCreating(true);
              }}
              className="btn-press inline-flex items-center gap-1 rounded-md border border-white/[0.1] bg-[#18191E] hover:border-white/25 px-2.5 py-1 text-[11.5px] font-medium text-[#F4F4F6]"
            >
              <IconPlus size={12} /> New runbook
            </button>
          </div>

          <div className="relative">
            <IconSearch size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#71717A]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search titles or services..."
              aria-label="Search runbooks"
              className="w-full rounded-md border border-white/[0.08] bg-[#18191E] pl-8 pr-2.5 py-1.5 text-[12px] text-[#F4F4F6] placeholder:text-[#71717A] focus:outline-none focus:border-[#E59A59]"
            />
          </div>

          <div className="grid grid-cols-3 rounded-lg border border-white/[0.08] bg-[#18191E] p-0.5 text-[11.5px] font-medium">
            <button
              type="button"
              onClick={() => setFilter('DRIFTED')}
              className={`btn-press py-1 rounded-[6px] tabular-nums ${
                filter === 'DRIFTED' ? 'bg-[#262932] text-[#F4F4F6]' : 'text-[#A1A1AA] hover:text-[#F4F4F6]'
              }`}
            >
              Outdated ({driftedCount})
            </button>
            <button
              type="button"
              onClick={() => setFilter('VERIFIED')}
              className={`btn-press py-1 rounded-[6px] tabular-nums ${
                filter === 'VERIFIED' ? 'bg-[#262932] text-[#F4F4F6]' : 'text-[#A1A1AA] hover:text-[#F4F4F6]'
              }`}
            >
              Verified ({verifiedCount})
            </button>
            <button
              type="button"
              onClick={() => setFilter('ALL')}
              className={`btn-press py-1 rounded-[6px] tabular-nums ${
                filter === 'ALL' ? 'bg-[#262932] text-[#F4F4F6]' : 'text-[#A1A1AA] hover:text-[#F4F4F6]'
              }`}
            >
              All ({runbooks.length})
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-white/[0.06] max-h-[280px] lg:max-h-none">
          {filtered.length === 0 ? (
            <div className="p-5 text-center space-y-1.5">
              <div className="text-[13px] font-medium text-[#3ECF8E]">
                {filter === 'DRIFTED' ? 'Zero outdated runbooks' : 'No matching runbooks'}
              </div>
              <p className="text-[12px] text-[#71717A]">
                {filter === 'DRIFTED'
                  ? 'Every runbook in this workspace matches current env keys and file paths.'
                  : 'Clear the search filter or write a new runbook.'}
              </p>
            </div>
          ) : (
            filtered.map((row) => {
              const active = !creating && activeRunbook?.runbook === row.runbook;
              const isDrifted = row.drift_status === 'DRIFTED';
              return (
                <button
                  key={row.runbook}
                  type="button"
                  onClick={() => {
                    if (txOpen && previewPlan?.runbook !== row.runbook) {
                      cancelActiveTx();
                    }
                    setCreating(false);
                    onSelectSlug(row.runbook);
                  }}
                  className={`btn-press w-full text-left px-3.5 py-3 space-y-1 ${
                    active ? 'bg-[#262932]' : 'hover:bg-white/[0.03]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-[13px] font-medium text-[#F4F4F6] leading-snug">{row.title}</span>
                    <span
                      className={`text-[10.5px] font-medium px-2 py-0.5 rounded-full shrink-0 ${
                        isDrifted
                          ? 'bg-[#F06E6E]/15 text-[#F06E6E]'
                          : 'bg-[#3ECF8E]/12 text-[#3ECF8E]'
                      }`}
                    >
                      {isDrifted ? 'Outdated' : 'Verified'}
                    </span>
                  </div>
                  <div className="text-[11.5px] text-[#71717A] truncate">
                    {row.service} · <span className="font-mono text-[11px]">{row.runbook}</span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* Right Pane: Inline Reader, Transaction Auto-Fix, or New Runbook Composer */}
      <div className="flex-1 bg-[#18191E] flex flex-col min-w-0">
        {/* Top Action Bar */}
        <div className="px-5 py-3 border-b border-white/[0.075] flex flex-wrap items-center justify-between gap-3">
          <div className="text-[12.5px] text-[#A1A1AA]">
            {driftedCount > 0 ? (
              <span>
                <strong className="text-[#E59A59] font-medium">{driftedCount} outdated</strong> runbook(s) have broken config links. Fix inline inside a safe transaction.
              </span>
            ) : (
              <span className="text-[#3ECF8E]">All {runbooks.length} runbooks verified against HEAD manifests.</span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {txLog.length > 0 && (
              <button
                type="button"
                onClick={() => setShowTxLog((v) => !v)}
                className="btn-press rounded-md border border-white/[0.1] bg-[#15161B] px-2.5 py-1 text-[11.5px] font-medium text-[#A1A1AA] hover:text-[#F4F4F6]"
              >
                {showTxLog ? 'Hide tx log' : `Tx log (${txLog.length})`}
              </button>
            )}
            {driftedCount > 1 && (
              <button
                type="button"
                onClick={handleFixAllOutdated}
                className="btn-press inline-flex items-center gap-1.5 rounded-md border border-[#E59A59]/40 bg-[#E59A59]/12 hover:bg-[#E59A59]/20 px-3 py-1.5 text-[12px] font-medium text-[#E59A59]"
              >
                <IconCheck size={12} /> Fix all outdated ({driftedCount})
              </button>
            )}
          </div>
        </div>

        {showTxLog && txLog.length > 0 && (
          <div className="px-5 py-2.5 border-b border-white/[0.075] bg-[#15161B] font-mono text-[11px] text-[#A1A1AA] space-y-1">
            {txLog.map((line, i) => (
              <div key={i}>{line}</div>
            ))}
          </div>
        )}

        <div className="p-5 flex-1 overflow-y-auto space-y-4">
          {creating ? (
            <form onSubmit={handleCreateRunbook} className="max-w-3xl space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="studio-view-title">Write a new Markdown runbook</h3>
                <button
                  type="button"
                  onClick={() => setCreating(false)}
                  className="text-[12px] text-[#A1A1AA] hover:text-[#F4F4F6]"
                >
                  Cancel
                </button>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="new-rb-title" className="block text-[12px] font-medium text-[#A1A1AA] mb-1">
                    Runbook title
                  </label>
                  <input
                    id="new-rb-title"
                    type="text"
                    required
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="e.g. PgBouncer Pool Recovery"
                    className="w-full rounded-md border border-white/[0.1] bg-[#15161B] px-3 py-2 text-[13px] text-[#F4F4F6] focus:outline-none focus:border-[#E59A59]"
                  />
                </div>
                <div>
                  <label htmlFor="new-rb-service" className="block text-[12px] font-medium text-[#A1A1AA] mb-1">
                    Target service
                  </label>
                  <select
                    id="new-rb-service"
                    value={newService}
                    onChange={(e) => setNewService(e.target.value)}
                    className="w-full rounded-md border border-white/[0.1] bg-[#15161B] px-3 py-2 text-[13px] text-[#F4F4F6] focus:outline-none focus:border-[#E59A59]"
                  >
                    {services.map((s) => (
                      <option key={s.name} value={s.name} className="bg-[#18191E] text-[#F4F4F6]">
                        {s.name} ({s.owner})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="new-rb-body" className="block text-[12px] font-medium text-[#A1A1AA] mb-1">
                  Markdown instructions (referenced env variables are validated automatically)
                </label>
                <textarea
                  id="new-rb-body"
                  rows={12}
                  required
                  value={newBody}
                  onChange={(e) => setNewBody(e.target.value)}
                  spellCheck={false}
                  className="w-full rounded-lg border border-white/[0.1] bg-[#15161B] p-3 font-mono text-[12px] text-[#F4F4F6] focus:outline-none focus:border-[#E59A59]"
                />
              </div>

              {createError && (
                <div className="text-[12.5px] text-[#F06E6E] flex items-center gap-1.5">
                  <IconAlert size={14} /> {createError}
                </div>
              )}

              <button
                type="submit"
                className="btn-press inline-flex items-center gap-1.5 rounded-md bg-[#F4F4F6] hover:bg-white px-4 py-2 text-[13px] font-medium text-[#131417]"
              >
                <IconCheck size={13} /> Save runbook to graph
              </button>
            </form>
          ) : activeRunbook ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-white/[0.075]">
                <div>
                  <h3 className="text-[17px] font-semibold text-[#F4F4F6]">{activeRunbook.title}</h3>
                  <div className="mt-1 text-[12.5px] text-[#A1A1AA]">
                    Covers <strong className="text-[#F4F4F6] font-medium">{activeRunbook.service}</strong> ·{' '}
                    <code className="text-[#71717A] text-[11.5px]">vault/Runbook/{activeRunbook.runbook}.md</code>
                  </div>
                </div>
                <span
                  className={`text-[11.5px] font-medium px-2.5 py-0.5 rounded-full ${
                    activeRunbook.drift_status === 'DRIFTED'
                      ? 'bg-[#F06E6E]/15 text-[#F06E6E]'
                      : 'bg-[#3ECF8E]/12 text-[#3ECF8E]'
                  }`}
                >
                  {activeRunbook.drift_status === 'DRIFTED' ? 'Needs update' : 'Verified'}
                </span>
              </div>

              {txBookmark && !txOpen && (
                <div className="rounded-lg border border-[#3ECF8E]/30 bg-[#3ECF8E]/10 px-3.5 py-2.5 text-[12.5px] text-[#3ECF8E] flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <IconCheck size={14} /> Updated runbook verified and indexed in vector search.
                  </span>
                  <span className="font-mono text-[11px] opacity-85">{txBookmark}</span>
                </div>
              )}

              {/* Inline Drift Banner + Transaction Diff Fix */}
              {txOpen && previewPlan && previewPlan.runbook === activeRunbook.runbook ? (
                <div className="rounded-xl border border-[#E59A59]/40 bg-[#15161B] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-[13px] font-semibold text-[#E59A59]">
                        Previewing patch inside open transaction
                      </div>
                      <div className="text-[12px] text-[#A1A1AA]">
                        Broken config links drop from {previewPlan.beforeBrokenRefs} → {previewPlan.duringTxBrokenRefs}. Apply to update Markdown &amp; re-enable vector ranking.
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => cancelActiveTx('Reverted inline fix preview cleanly')}
                        className="btn-press inline-flex items-center gap-1 rounded-md border border-white/[0.12] bg-[#18191E] px-3 py-1.5 text-[12px] font-medium text-[#A1A1AA] hover:text-[#F4F4F6]"
                      >
                        <IconRollback size={12} /> Cancel
                      </button>
                      <button
                        type="button"
                        onClick={handleCommitFix}
                        className="btn-press inline-flex items-center gap-1.5 rounded-md bg-[#3ECF8E] hover:bg-[#4ad89a] px-3.5 py-1.5 text-[12.5px] font-medium text-[#131417]"
                      >
                        <IconCheck size={13} /> Apply update
                      </button>
                    </div>
                  </div>

                  <div className="rounded-lg border border-white/[0.08] bg-[#18191E] p-3 font-mono text-[12px] space-y-0.5 overflow-x-auto">
                    {previewPlan.unifiedDiff.split('\n').map((line, idx) => (
                      <div
                        key={idx}
                        className={
                          line.startsWith('+') && !line.startsWith('+++')
                            ? 'text-[#3ECF8E] bg-[#3ECF8E]/[0.07] px-1.5 rounded'
                            : line.startsWith('-') && !line.startsWith('---')
                              ? 'text-[#F06E6E] bg-[#F06E6E]/[0.07] px-1.5 rounded'
                              : 'text-[#A1A1AA] px-1.5'
                        }
                      >
                        {line || ' '}
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                activeRunbook.drift_status === 'DRIFTED' && (
                  <div className="rounded-xl border border-[#E59A59]/35 bg-[#E59A59]/10 p-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-1 text-[12.5px]">
                      <div className="font-semibold text-[#E59A59] flex items-center gap-1.5">
                        <IconAlert size={14} /> Excluded from incident triage until updated
                      </div>
                      <div className="text-[#F4F4F6]">
                        {activeRunbook.broken_symbol ? (
                          <>
                            <code className="text-[#F06E6E]">{activeRunbook.broken_symbol}</code> changed in{' '}
                            <code className="text-[#E59A59]">{activeRunbook.commit_sha}</code>
                            {activeRunbook.replacement ? (
                              <>
                                {' '}→ replace with <code className="text-[#3ECF8E]">{activeRunbook.replacement}</code>.
                              </>
                            ) : (
                              '.'
                            )}
                          </>
                        ) : (
                          'Contains broken file path or deleted config reference.'
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleStartPreviewFix(activeRunbook.runbook)}
                      className="btn-press inline-flex items-center gap-1.5 rounded-md bg-[#E59A59] hover:bg-[#eda96f] px-3.5 py-1.5 text-[12.5px] font-medium text-[#131417] shrink-0"
                    >
                      Preview &amp; apply fix
                    </button>
                  </div>
                )
              )}

              <div className="space-y-2">
                <div className="text-[12px] font-medium text-[#A1A1AA]">
                  {txOpen && previewPlan && previewPlan.runbook === activeRunbook.runbook
                    ? 'Markdown runbook content (in-transaction preview)'
                    : 'Markdown runbook content'}
                </div>
                <pre className="rounded-lg border border-white/[0.08] bg-[#15161B] p-4 text-[12px] font-mono text-[#D4D4D8] whitespace-pre-wrap leading-relaxed">
                  {txOpen && previewPlan && previewPlan.runbook === activeRunbook.runbook
                    ? previewPlan.healedBody
                    : activeRunbook.body}
                </pre>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
};
