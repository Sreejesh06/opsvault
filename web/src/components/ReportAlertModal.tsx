import React, { useEffect, useMemo, useState } from 'react';
import { IconAlert, IconCheck, IconClose, IconIngest, IconPlay } from './StudioIcons';
import { scrubTextBrowser, type BrowserOpsVault, type StormTriageResult } from '../lib/relateEngine';

interface Props {
  open: boolean;
  onClose: () => void;
  vault: BrowserOpsVault;
  services: Array<{ name: string; tier: string; owner: string }>;
  onIncidentCreated: (created: {
    windowId: string;
    title: string;
    format: string;
    scrubbedRedactions: number;
    triage: StormTriageResult;
  }) => void;
}

const FALLBACK_SENTRY = {
  event_id: '9f8e7d6c5b4a3210',
  platform: 'node',
  level: 'error',
  tags: { service: 'payment-gateway' },
  extra: {
    dsn: 'postgres://payments_rw:prod_secret_9821@pg-primary.internal:5432/orders',
    authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJvbmNhbGwifQ.fakeSig123',
  },
  exception: {
    values: [
      {
        type: 'TimeoutError',
        value: 'Knex/PgPool: Timeout acquiring client after 5000ms',
        stacktrace: {
          frames: [{ filename: '/app/src/db/pg_pool.ts', function: 'acquirePooledConnection', lineno: 88 }],
        },
      },
    ],
  },
};

function friendlyPresetName(key: string): string {
  const lower = key.toLowerCase();
  if (lower.includes('sentry')) return 'Sentry Exception';
  if (lower.includes('alertmanager')) return 'Alertmanager';
  if (lower.includes('pagerduty')) return 'PagerDuty';
  if (lower.includes('otlp') || lower.includes('trace')) return 'OpenTelemetry';
  return key.replace(/_/g, ' ');
}

export const ReportAlertModal: React.FC<Props> = ({
  open,
  onClose,
  vault,
  services,
  onIncidentCreated,
}) => {
  const presets = useMemo(
    () => vault.seed.sample_payloads ?? { sentry_pg_pool_exception: FALLBACK_SENTRY },
    [vault],
  );
  const presetKeys = Object.keys(presets);

  const [mode, setMode] = useState<'json' | 'manual'>('json');
  const [activeKey, setActiveKey] = useState(presetKeys[0]);
  const [payloadText, setPayloadText] = useState(() =>
    JSON.stringify(presets[presetKeys[0]], null, 2),
  );
  const [manualService, setManualService] = useState(() => services[0]?.name ?? 'pgbouncer-primary');
  const [manualTitle, setManualTitle] = useState('');
  const [manualSymptom, setManualSymptom] = useState(
    '504 upstream gateway timeout spike after pool limit change',
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const keys = Object.keys(presets);
    const firstKey = keys[0];
    setActiveKey(firstKey);
    setPayloadText(JSON.stringify(presets[firstKey], null, 2));
    setManualService(services[0]?.name ?? 'pgbouncer-primary');
    setError(null);
  }, [open, presets, services]);

  const liveRedactionCount = useMemo(() => {
    if (mode !== 'json') return 0;
    return scrubTextBrowser(payloadText).count;
  }, [mode, payloadText]);

  if (!open) return null;

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const created =
        mode === 'json'
          ? vault.reportAlertAsStorm({ mode: 'json', rawJson: payloadText })
          : vault.reportAlertAsStorm({
              mode: 'manual',
              service: manualService,
              symptom: manualSymptom,
              title: manualTitle || undefined,
            });
      onIncidentCreated(created);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0D0E12]/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Report or paste alert"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl surface-window overflow-hidden shadow-2xl flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-white/[0.08] bg-[#15161B] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <IconIngest size={16} className="text-[#E59A59]" />
            <div>
              <h2 className="text-[15px] font-semibold text-[#F4F4F6]">Report or paste alert</h2>
              <p className="text-[12px] text-[#A1A1AA]">
                Scrubs credentials in-browser, traces the root commit, and opens a triaged incident.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md hover:bg-white/[0.08] text-[#71717A] hover:text-[#F4F4F6]"
            aria-label="Close report alert modal"
          >
            <IconClose size={15} />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="px-5 pt-3 border-b border-white/[0.075] bg-[#18191E] flex items-center justify-between gap-2">
          <div className="flex items-center gap-4 text-[13px] font-medium">
            <button
              type="button"
              onClick={() => {
                setMode('json');
                setError(null);
              }}
              className={`pb-2.5 border-b-2 transition-colors ${
                mode === 'json'
                  ? 'border-[#E59A59] text-[#F4F4F6]'
                  : 'border-transparent text-[#A1A1AA] hover:text-[#F4F4F6]'
              }`}
            >
              Paste webhook JSON
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('manual');
                setError(null);
              }}
              className={`pb-2.5 border-b-2 transition-colors ${
                mode === 'manual'
                  ? 'border-[#E59A59] text-[#F4F4F6]'
                  : 'border-transparent text-[#A1A1AA] hover:text-[#F4F4F6]'
              }`}
            >
              Simulate service alert
            </button>
          </div>

          {mode === 'json' && (
            <span className="inline-flex items-center gap-1.5 text-[11.5px] text-[#3ECF8E] pb-2">
              <IconCheck size={12} />
              {liveRedactionCount > 0
                ? `${liveRedactionCount} secret(s) will be redacted locally`
                : 'Auto-redacts DSNs, JWTs, API keys'}
            </span>
          )}
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto bg-[#18191E]">
          {mode === 'json' ? (
            <>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[12px] text-[#A1A1AA] mr-1">Sample payloads:</span>
                {presetKeys.map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => {
                      setActiveKey(k);
                      setPayloadText(JSON.stringify(presets[k], null, 2));
                      setError(null);
                    }}
                    className={`btn-press px-2.5 py-1 rounded-md text-[12px] font-medium border ${
                      activeKey === k
                        ? 'bg-[#262932] border-white/[0.15] text-[#F4F4F6]'
                        : 'bg-[#15161B] border-white/[0.07] text-[#A1A1AA] hover:text-[#F4F4F6]'
                    }`}
                  >
                    {friendlyPresetName(k)}
                  </button>
                ))}
              </div>

              <div>
                <label htmlFor="modal-webhook-json" className="sr-only">
                  Webhook JSON payload
                </label>
                <textarea
                  id="modal-webhook-json"
                  rows={12}
                  value={payloadText}
                  onChange={(e) => setPayloadText(e.target.value)}
                  spellCheck={false}
                  className="w-full rounded-lg border border-white/[0.1] bg-[#15161B] p-3 font-mono text-[12px] text-[#F4F4F6] focus:outline-none focus:border-[#E59A59]"
                />
              </div>
            </>
          ) : (
            <div className="space-y-3.5">
              <div>
                <label htmlFor="manual-alert-service" className="block text-[12px] font-medium text-[#A1A1AA] mb-1">
                  Firing service
                </label>
                <select
                  id="manual-alert-service"
                  value={manualService}
                  onChange={(e) => setManualService(e.target.value)}
                  className="w-full rounded-md border border-white/[0.1] bg-[#15161B] px-3 py-2 text-[13px] text-[#F4F4F6] focus:outline-none focus:border-[#E59A59]"
                >
                  {services.map((s) => (
                    <option key={s.name} value={s.name} className="bg-[#18191E] text-[#F4F4F6]">
                      {s.name} ({s.owner} team · {s.tier})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="manual-alert-title" className="block text-[12px] font-medium text-[#A1A1AA] mb-1">
                  Incident summary (optional)
                </label>
                <input
                  id="manual-alert-title"
                  type="text"
                  value={manualTitle}
                  onChange={(e) => setManualTitle(e.target.value)}
                  placeholder="e.g. Elevated HTTP 504 timeouts across edge"
                  className="w-full rounded-md border border-white/[0.1] bg-[#15161B] px-3 py-2 text-[13px] text-[#F4F4F6] placeholder:text-[#71717A] focus:outline-none focus:border-[#E59A59]"
                />
              </div>

              <div>
                <label htmlFor="manual-alert-symptom" className="block text-[12px] font-medium text-[#A1A1AA] mb-1">
                  Alert symptom
                </label>
                <input
                  id="manual-alert-symptom"
                  type="text"
                  value={manualSymptom}
                  onChange={(e) => setManualSymptom(e.target.value)}
                  className="w-full rounded-md border border-white/[0.1] bg-[#15161B] px-3 py-2 text-[13px] text-[#F4F4F6] focus:outline-none focus:border-[#E59A59]"
                />
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-[#F06E6E]/40 bg-[#F06E6E]/10 px-3 py-2.5 text-[12.5px] text-[#F06E6E] flex items-center gap-2">
              <IconAlert size={14} className="shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="pt-2 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="btn-press px-3.5 py-2 rounded-md border border-white/[0.1] bg-[#15161B] text-[12.5px] font-medium text-[#A1A1AA] hover:text-[#F4F4F6]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn-press inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#F4F4F6] hover:bg-white text-[13px] font-medium text-[#131417]"
            >
              <IconPlay size={12} /> Create &amp; triage incident
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
