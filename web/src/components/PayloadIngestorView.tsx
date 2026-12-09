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
    <div className="flex flex-col flex-1 h-full bg-[#18191E]">
      {/* Top Toolbar */}
      <div className="px-4 py-2.5 border-b border-white/[0.07] flex flex-wrap items-center justify-between gap-2 bg-[#18191E]">
        <div className="flex items-center gap-2 text-xs font-medium text-[#F2F3F5]">
          <IconIngest size={14} className="text-[#E59A59]" />
          <span>Telemetry payload ingestor</span>
          <span className="text-[#71717A] font-normal hidden sm:inline">
            · Sentry, Alertmanager, PagerDuty, OTLP
          </span>
        </div>

        <div className="flex flex-wrap gap-1">
          {presetKeys.map((k) => (
            <button
              type="button"
              key={k}
              onClick={() => selectPreset(k)}
              className={`px-2.5 py-1 rounded-md text-[11px] font-mono transition-colors duration-150 ${
                activeKey === k
                  ? 'bg-[#262932] text-[#F2F3F5] border border-white/[0.12]'
                  : 'text-[#71717A] hover:text-[#A1A1AA] border border-transparent'
              }`}
            >
              {k}
            </button>
          ))}
        </div>
      </div>

      {/* Main Split Pane */}
      <div className="grid lg:grid-cols-[1.15fr_0.85fr] divide-y lg:divide-y-0 lg:divide-x divide-white/[0.07] flex-1">
        {/* Left: Raw JSON Editor & Action Bar */}
        <div className="flex flex-col bg-[#15161B]">
          <div className="flex-1 p-4 flex flex-col gap-3">
            <label htmlFor="payload-json-input" className="text-xs font-medium text-[#A1A1AA]">
              Webhook or trace JSON payload (credentials scrubbed client-side before WAL write)
            </label>
            <textarea
              id="payload-json-input"
              name="payload-json"
              aria-label="Telemetry payload JSON"
              value={payloadText}
              onChange={(e) => setPayloadText(e.target.value)}
              rows={15}
              spellCheck={false}
              className="flex-1 w-full rounded-md border border-white/[0.08] bg-[#18191E] p-3 font-mono text-xs text-[#F2F3F5] focus:outline-none focus:border-[#E59A59]"
            />
          </div>
          <div className="px-4 py-2.5 border-t border-white/[0.07] bg-[#18191E] flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleRun}
              className="px-3.5 py-1.5 rounded-md bg-[#EDEDEF] hover:bg-white text-xs font-medium text-[#141519] inline-flex items-center gap-1.5 transition-colors duration-150"
            >
              <IconPlay size={12} /> Scrub &amp; triage in Relate WASM
            </button>
            {result && (
              <span className="text-[11px] font-mono text-[#71717A] tabular-nums">
                {result.format.toUpperCase()} · {result.elapsedMs} ms
              </span>
            )}
          </div>
        </div>

        {/* Right: Structured Attribution & Pre-WAL Audit Rail */}
        <div className="bg-[#1B1D23] p-4 divide-y divide-white/[0.07]">
          {error && (
            <div className="pb-4 text-xs font-mono text-[#F06E6E] flex items-center gap-2">
              <IconAlert size={14} className="shrink-0" /> {error}
            </div>
          )}

          {result && !error && (
            <>
              <div className="pb-4 space-y-1.5">
                <div className="text-xs font-medium text-[#A1A1AA]">Attributed root cause</div>
                <div className="text-base font-mono font-medium text-[#3ECF8E]">{result.rootService}</div>
                <div className="text-xs font-mono text-[#E59A59]">
                  Commit {result.commitSha} · {result.attributionVia}
                </div>
                <div className="text-xs text-[#A1A1AA] pt-0.5">{result.commitMessage}</div>
              </div>

              <div className="py-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#A1A1AA]">Pre-WAL secret scrubber</span>
                  <span className="text-xs font-mono text-[#F2F3F5] tabular-nums">
                    {result.scrubbedRedactions} secret(s) redacted
                  </span>
                </div>
                {result.matchedFrames.length > 0 && (
                  <div className="space-y-1 pt-1">
                    <div className="text-[11px] text-[#71717A]">Matched stack frames</div>
                    {result.matchedFrames.map((f, i) => (
                      <div key={i} className="text-[11px] font-mono text-[#F2F3F5] rounded bg-[#15161B] border border-white/[0.06] px-2.5 py-1.5">
                        {f.code_path} {'→'} {f.commit_sha} ({f.service})
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="pt-4 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#A1A1AA]">Recommended runbook</span>
                  <span className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-mono bg-[#3ECF8E]/12 text-[#3ECF8E]">
                    <IconCheck size={11} /> VERIFIED
                  </span>
                </div>
                <div className="font-mono text-sm text-[#F2F3F5]">{result.recommendedRunbook?.runbook}</div>
                <div className="text-xs text-[#A1A1AA]">{result.recommendedRunbook?.title}</div>
                <div className="text-[11px] font-mono text-[#3ECF8E] tabular-nums">
                  Combined score: {result.recommendedRunbook?.combinedScore}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
