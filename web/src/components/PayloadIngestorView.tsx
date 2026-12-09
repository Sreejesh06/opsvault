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
    <div className="space-y-4">
      <div className="surface-card p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="kicker-mono mb-1">Pre-WAL scrubber &amp; attribution</div>
            <h2 className="text-[15px] font-medium text-[#FAFAFA] flex items-center gap-2">
              <IconIngest size={15} className="text-[#E8804A]" />
              Live telemetry payload ingest (Sentry / Alertmanager / PagerDuty / OTLP)
            </h2>
            <p className="text-xs text-[#737373] mt-1 max-w-[68ch]">
              Strips Postgres DSNs, JWTs, and credentials client-side, then matches crashed stack frames or alert waves inside <code className="text-[#BEBEBE]">@relate/relate-wasm</code>.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {presetKeys.map((k) => (
              <button
                type="button"
                key={k}
                onClick={() => selectPreset(k)}
                className={`px-2.5 py-1 rounded-[6px] border text-[11px] font-mono transition-colors duration-150 ${
                  activeKey === k
                    ? 'border-[#E8804A]/60 bg-[#D25611]/15 text-[#FAFAFA]'
                    : 'border-white/[0.08] bg-[#0B0B0B] text-[#737373] hover:text-[#BEBEBE]'
                }`}
              >
                {k}
              </button>
            ))}
          </div>
        </div>

        <textarea
          id="payload-json-input"
          name="payload-json"
          aria-label="Telemetry payload JSON"
          value={payloadText}
          onChange={(e) => setPayloadText(e.target.value)}
          rows={11}
          spellCheck={false}
          className="w-full surface-inset p-3 font-mono text-xs text-[#BEBEBE] focus:outline-none focus:border-[#E8804A]"
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleRun}
            className="px-4 py-1.5 rounded-[6px] bg-[#FAFAFA] hover:bg-[#E5E5E5] text-xs font-mono text-[#0A0A0A] inline-flex items-center gap-1.5 transition-colors duration-150"
          >
            <IconPlay size={12} /> Scrub &amp; triage in Relate WASM
          </button>
          {result && (
            <span className="text-[11px] font-mono text-[#737373] tabular-nums">
              Format: <strong className="text-[#FAFAFA]">{result.format.toUpperCase()}</strong> · {result.elapsedMs} ms
            </span>
          )}
        </div>
      </div>

      {error && (
        <div className="surface-card border-[#E40014]/45 bg-[#E40014]/12 p-4 text-xs font-mono text-[#FF8A94] flex items-center gap-2">
          <IconAlert size={14} className="shrink-0" /> {error}
        </div>
      )}

      {result && !error && (
        <div className="grid md:grid-cols-3 gap-3">
          <div className="surface-card p-4 space-y-1.5">
            <div className="kicker-mono text-[#737373]">Attributed root cause</div>
            <div className="text-base font-mono font-medium text-[#00C950]">{result.rootService}</div>
            <div className="text-xs font-mono text-[#E8804A]">Commit: {result.commitSha}</div>
            <div className="text-[11px] font-mono text-[#737373]">Via: {result.attributionVia}</div>
            <div className="text-xs text-[#BEBEBE] pt-1">{result.commitMessage}</div>
          </div>

          <div className="surface-card p-4 space-y-1.5">
            <div className="kicker-mono text-[#737373]">Pre-WAL secret scrubber</div>
            <div className="text-base font-mono font-medium text-[#FAFAFA] tabular-nums">
              {result.scrubbedRedactions} secret(s) redacted
            </div>
            {result.matchedFrames.length > 0 && (
              <div className="pt-1 space-y-1">
                <div className="kicker-mono text-[#00C950]">Matched stack frames</div>
                {result.matchedFrames.map((f, i) => (
                  <div key={i} className="text-[11px] font-mono text-[#BEBEBE]">
                    {f.code_path} {'→'} {f.commit_sha} ({f.service})
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="surface-card border-[#00C950]/35 bg-[#00C950]/[0.06] p-4 space-y-1.5">
            <div className="kicker-mono text-[#00C950] flex items-center gap-1.5">
              <IconCheck size={13} /> Verified runbook
            </div>
            <div className="font-mono text-sm text-[#FAFAFA]">{result.recommendedRunbook?.runbook}</div>
            <div className="text-xs text-[#BEBEBE]">{result.recommendedRunbook?.title}</div>
            <div className="text-[11px] font-mono text-[#00C950] tabular-nums">
              Combined score: {result.recommendedRunbook?.combinedScore}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
