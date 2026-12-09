import React, { useMemo, useState } from 'react';
import { IconAlert, IconCheck, IconPlus, IconSearch } from './StudioIcons';
import { TopologyGraph } from './TopologyGraph';
import { ServiceInspector } from './ServiceInspector';
import type { BrowserOpsVault, ServiceDetail } from '../lib/relateEngine';
import type { RunbookRow } from '../types/studio';

interface Props {
  vault: BrowserOpsVault;
  services: Array<{ name: string; tier: string; owner: string }>;
  edges: Array<{ from: string; to: string }>;
  runbooks: RunbookRow[];
  rootService: string;
  alertedServices: string[];
  onWriteRunbookForService: (serviceName: string) => void;
}

export const ServiceMapWorkspace: React.FC<Props> = ({
  vault,
  services,
  edges,
  runbooks,
  rootService,
  alertedServices,
  onWriteRunbookForService,
}) => {
  const [view, setView] = useState<'directory' | 'mesh'>('directory');
  const [search, setSearch] = useState('');
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [selectedService, setSelectedService] = useState<string | null>(services[0]?.name ?? null);

  const serviceRows = useMemo(() => {
    const callerCount = new Map<string, number>();
    for (const e of edges) {
      callerCount.set(e.to, (callerCount.get(e.to) ?? 0) + 1);
    }
    const rbBySvc = new Map<string, { verified: number; drifted: number }>();
    for (const rb of runbooks) {
      const curr = rbBySvc.get(rb.service) ?? { verified: 0, drifted: 0 };
      if (rb.drift_status === 'DRIFTED') curr.drifted += 1;
      else curr.verified += 1;
      rbBySvc.set(rb.service, curr);
    }
    return services
      .map((s) => {
        const counts = rbBySvc.get(s.name) ?? { verified: 0, drifted: 0 };
        return {
          ...s,
          callers: callerCount.get(s.name) ?? 0,
          verifiedRunbooks: counts.verified,
          driftedRunbooks: counts.drifted,
          totalRunbooks: counts.verified + counts.drifted,
        };
      })
      .sort((a, b) => a.totalRunbooks - b.totalRunbooks || b.callers - a.callers);
  }, [services, edges, runbooks]);

  const unguardedCount = serviceRows.filter((s) => s.verifiedRunbooks === 0).length;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return serviceRows.filter((s) => {
      if (onlyMissing && s.verifiedRunbooks > 0) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.owner.toLowerCase().includes(q) ||
        s.tier.toLowerCase().includes(q)
      );
    });
  }, [serviceRows, search, onlyMissing]);

  const selectedDetail: ServiceDetail | null = useMemo(() => {
    if (!selectedService) return null;
    try {
      return vault.inspectService(selectedService);
    } catch {
      return null;
    }
  }, [vault, selectedService, runbooks]);

  return (
    <div className="panel-fade flex-1 flex flex-col bg-[#18191E] min-h-0">
      <div className="px-4 py-3 border-b border-white/[0.075] flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="studio-view-title">Service map &amp; runbook coverage ({services.length})</h2>
          <p className="text-[12px] text-[#A1A1AA]">
            {unguardedCount === 0
              ? 'All services have at least one verified runbook.'
              : `${unguardedCount} service(s) lack a verified runbook.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex rounded-lg border border-white/[0.08] bg-[#15161B] p-0.5 text-[12px] font-medium">
            <button
              type="button"
              onClick={() => setView('directory')}
              className={`btn-press px-2.5 py-1 rounded-[6px] ${
                view === 'directory' ? 'bg-[#262932] text-[#F4F4F6]' : 'text-[#A1A1AA] hover:text-[#F4F4F6]'
              }`}
            >
              Service coverage
            </button>
            <button
              type="button"
              onClick={() => setView('mesh')}
              className={`btn-press px-2.5 py-1 rounded-[6px] ${
                view === 'mesh' ? 'bg-[#262932] text-[#F4F4F6]' : 'text-[#A1A1AA] hover:text-[#F4F4F6]'
              }`}
            >
              Full dependency mesh
            </button>
          </div>
        </div>
      </div>

      {view === 'mesh' ? (
        <div className="flex-1 grid xl:grid-cols-[1fr_340px] min-h-0">
          <TopologyGraph
            services={services}
            edges={edges}
            alertedServices={alertedServices}
            rootService={rootService}
            selectedService={selectedService}
            onSelectService={(svc) => setSelectedService(svc)}
            initialViewMode="full"
            hideModeToggle
          />
          <aside className="border-t xl:border-t-0 xl:border-l border-white/[0.075] bg-[#1B1D23] p-4 overflow-y-auto">
            {selectedDetail ? (
              <ServiceInspector
                detail={selectedDetail}
                backLabel="Back to list"
                onClose={() => setView('directory')}
                onSelectService={(svc) => setSelectedService(svc)}
              />
            ) : (
              <div className="text-[12.5px] text-[#71717A]">Click any service node to inspect callers and runbooks.</div>
            )}
          </aside>
        </div>
      ) : (
        <div className="flex-1 grid xl:grid-cols-[1fr_340px] min-h-0">
          <div className="flex flex-col min-h-0">
            <div className="px-4 py-2.5 border-b border-white/[0.075] bg-[#15161B] flex flex-wrap items-center justify-between gap-2.5">
              <div className="relative flex-1 min-w-[200px] max-w-sm">
                <IconSearch size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#71717A]" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter by service, team, or tier..."
                  aria-label="Filter service directory"
                  className="w-full rounded-md border border-white/[0.08] bg-[#18191E] pl-8 pr-2.5 py-1.5 text-[12px] text-[#F4F4F6] placeholder:text-[#71717A] focus:outline-none focus:border-[#E59A59]"
                />
              </div>

              <label className="inline-flex items-center gap-2 text-[12px] font-medium text-[#A1A1AA] cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyMissing}
                  onChange={(e) => setOnlyMissing(e.target.checked)}
                  className="accent-[#E59A59]"
                />
                Missing verified runbook ({unguardedCount})
              </label>
            </div>

            <div className="flex-1 overflow-y-auto p-4 grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5 content-start">
              {filtered.map((svc) => {
                const isSelected = selectedService === svc.name;
                const missing = svc.verifiedRunbooks === 0;
                return (
                  <div
                    key={svc.name}
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelectedService(svc.name)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedService(svc.name);
                      }
                    }}
                    className={`rounded-lg border p-3 cursor-pointer transition-colors space-y-2 ${
                      isSelected
                        ? 'bg-[#262932] border-white/[0.2]'
                        : 'bg-[#15161B] border-white/[0.08] hover:border-white/[0.16]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold text-[#F4F4F6] truncate">{svc.name}</div>
                        <div className="text-[11.5px] text-[#71717A]">
                          {svc.owner} · {svc.tier}
                        </div>
                      </div>
                      {missing ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#F06E6E]/12 px-2 py-0.5 text-[10.5px] font-medium text-[#F06E6E] shrink-0">
                          <IconAlert size={10} /> Gap
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#3ECF8E]/12 px-2 py-0.5 text-[10.5px] font-medium text-[#3ECF8E] shrink-0">
                          <IconCheck size={10} /> Covered
                        </span>
                      )}
                    </div>

                    <div className="flex items-center justify-between text-[11.5px] text-[#A1A1AA] tabular-nums pt-1 border-t border-white/[0.05]">
                      <span>{svc.callers} direct caller(s)</span>
                      {missing ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onWriteRunbookForService(svc.name);
                          }}
                          className="inline-flex items-center gap-1 text-[#E59A59] hover:text-[#F4F4F6] font-medium"
                        >
                          <IconPlus size={11} /> Write runbook
                        </button>
                      ) : (
                        <span className="text-[#3ECF8E]">{svc.verifiedRunbooks} verified</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <aside className="border-t xl:border-t-0 xl:border-l border-white/[0.075] bg-[#1B1D23] p-4 overflow-y-auto">
            {selectedDetail ? (
              <div className="space-y-4">
                <ServiceInspector
                  detail={selectedDetail}
                  backLabel="Show full mesh"
                  onClose={() => setView('mesh')}
                  onSelectService={(svc) => setSelectedService(svc)}
                />
                <button
                  type="button"
                  onClick={() => onWriteRunbookForService(selectedDetail.name)}
                  className="btn-press w-full inline-flex items-center justify-center gap-1.5 rounded-md border border-white/[0.12] bg-[#15161B] hover:border-white/25 px-3 py-2 text-[12px] font-medium text-[#F4F4F6]"
                >
                  <IconPlus size={12} /> Write runbook for {selectedDetail.name}
                </button>
              </div>
            ) : (
              <div className="text-[12.5px] text-[#71717A]">Select a service card to inspect dependencies.</div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
};
