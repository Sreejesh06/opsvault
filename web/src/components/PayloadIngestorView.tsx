import React, { useState } from 'react';
import { IconAlert, IconCheck, IconIngest, IconPlay } from './StudioIcons';
import type { BrowserOpsVault, IngestResult } from '../lib/relateEngine';

interface Props {
  vault: BrowserOpsVault;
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
  if (lower.includes('sentry')) return 'Sentry error';
  if (lower.includes('alertmanager')) return 'Alertmanager';
  if (lower.includes('pagerduty')) return 'PagerDuty';
  if (lower.includes('otlp') || lower.includes('trace')) return 'OpenTelemetry';
  return key.replace(/_/g, ' ');
}

export const PayloadIngestorView: React.FC<Props> = ({ vault }) => {
  const presets = vault.seed.sample_payloads ?? { sentry_pg_pool_exception: FALLBACK_SENTRY };
  const presetKeys = Object.keys(presets);
  const [activeKey, setActiveKey] = useState(presetKeys[0]);
  const [payloadText, setPayloadText] = useState(() => JSON.stringify(presets[presetKeys[0]], null, 2));
  const [result, setResult] = useState<IngestResult | null>(() => {
    try {
      return vault.ingestPayload(JSON.stringify(presets[presetKeys[0]]));
    } catch {
      return null;
    }
  });
  const [error, setError] = useState<string | null>(null);

  function selectPreset(key: string) {
    setActiveKey(key);
    const txt = JSON.stringify(presets[key], null, 2);
    setPayloadText(txt);
    setError(null);
    try {
      setResult(vault.ingestPayload(txt));
    } catch (e) {
      setError(String(e));
    }
  }

  function handleRun() {
    setError(null);
    try {
      setResult(vault.ingestPayload(payloadText));
    } catch (e) {
      setError(String(e));
    }
  }

  return (
    <div className="panel-fade flex flex-col flex-1 h-full bg-[#18191E]">
      {/* Header Toolbar */}
      <div className="px-4 py-3 border-b border-white/[0.075] flex flex-wrap items-center justify-between gap-3 bg-[#18191E]">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <IconIngest size={15} className="text-[#E59A59]" />
            <h2 className="studio-view-title">Alert &amp; trace intake</h2>
          </div>
          <p className="text-[12.5px] text-[#A1A1AA]">
            Paste a raw webhook or stack trace — secrets are redacted locally before matching the causal graph.
          </p>
        </div>

        <div className="inline-flex flex-wrap rounded-lg border border-white/[0.08] bg-[#15161B] p-0.5 gap-0.5">
          {presetKeys.map((k) => (
            <button
              type="button"
              key={k}
              onClick={() => selectPreset(k)}
              className={`btn-press px-2.5 py-1 rounded-[6px] text-[12px] font-medium ${
                activeKey === k
                  ? 'bg-[#262932] text-[#F4F4F6]'
                  : 'text-[#A1A1AA] hover:text-[#F4F4F6]'
              }`}
            >
              {friendlyPresetName(k)}
            </button>
          ))}
        </div>
      </div>

      {/* Main Split Pane */}
      <div className="grid lg:grid-cols-[1.15fr_0.85fr] divide-y lg:divide-y-0 lg:divide-x divide-white/[0.075] flex-1">
        {/* Left: Raw JSON Editor */}
        <div className="flex flex-col bg-[#15161B]">
          <div className="flex-1 p-4 flex flex-col gap-2">
            <label htmlFor="payload-json-input" className="text-[12px] font-medium text-[#A1A1AA]">
              Webhook or stack-trace JSON
            </label>
            <textarea
              id="payload-json-input"
              name="payload-json"
              aria-label="Webhook or stack-trace JSON"
              value={payloadText}
              onChange={(e) => setPayloadText(e.target.value)}
              rows={15}
              spellCheck={false}
              className="flex-1 w-full rounded-lg border border-white/[0.09] bg-[#18191E] p-3 font-mono text-[12px] text-[#F4F4F6] leading-relaxed focus:outline-none focus:border-[#E59A59]"
            />
          </div>
          <div className="px-4 py-2.5 border-t border-white/[0.075] bg-[#18191E] flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleRun}
              className="btn-press px-3.5 py-1.5 rounded-md bg-[#F4F4F6] hover:bg-white text-[12.5px] font-medium text-[#131417] inline-flex items-center gap-1.5"
            >
              <IconPlay size={12} /> Redact &amp; trace root cause
            </button>
            {result && (
              <span className="text-[12px] text-[#71717A] tabular-nums">
                Parsed as <span className="text-[#F4F4F6] font-medium">{result.format.toUpperCase()}</span> · {result.elapsedMs} ms
              </span>
            )}
          </div>
        </div>

        {/* Right: Structured Attribution & Pre-WAL Redaction Rail */}
        <div className="bg-[#1B1D23] p-4 space-y-3">
          {error && (
            <div className="rounded-lg border border-[#F06E6E]/40 bg-[#F06E6E]/10 p-3 text-[12.5px] text-[#F06E6E] flex items-center gap-2">
              <IconAlert size={14} className="shrink-0" /> {error}
            </div>
          )}

          {result && !error && (
            <>
              <div className="surface-card p-3.5 space-y-1.5">
                <div className="text-[11.5px] font-medium text-[#A1A1AA]">Root cause identified</div>
                <div className="kpi-number text-[#3ECF8E]">{result.rootService}</div>
                <div className="flex flex-wrap items-center gap-2 text-[12px] text-[#A1A1AA]">
                  <span className="font-mono text-[#E59A59]">Commit {result.commitSha}</span>
                  <span>· via {result.attributionVia}</span>
                </div>
                <p className="text-[12.5px] text-[#D4D4D8] pt-0.5 leading-snug">{result.commitMessage}</p>
              </div>

              <div className="surface-card p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-medium text-[#A1A1AA]">Local secret redaction</span>
                  <span className="rounded-full bg-[#3ECF8E]/12 px-2 py-0.5 text-[11.5px] font-medium text-[#3ECF8E] tabular-nums">
                    {result.scrubbedRedactions} secret(s) stripped
                  </span>
                </div>
                {result.matchedFrames.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[11.5px] text-[#71717A]">Matched stack frames</div>
                    {result.matchedFrames.map((f, i) => (
                      <div key={i} className="surface-inset px-2.5 py-1.5 text-[11.5px] font-mono text-[#F4F4F6]">
                        {f.code_path} {'→'} {f.commit_sha} <span className="font-sans text-[#A1A1AA]">({f.service})</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="surface-card p-3.5 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-medium text-[#A1A1AA]">Recommended runbook</span>
                  <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium bg-[#3ECF8E]/12 text-[#3ECF8E]">
                    <IconCheck size={11} /> Verified
                  </span>
                </div>
                <div className="text-[13.5px] font-medium text-[#F4F4F6] leading-snug">
                  {result.recommendedRunbook?.title}
                </div>
                <div className="font-mono text-[11px] text-[#71717A]">{result.recommendedRunbook?.runbook}</div>
                <div className="text-[11.5px] text-[#3ECF8E] tabular-nums pt-0.5">
                  Match confidence {result.recommendedRunbook?.combinedScore}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
