import React, { useState } from 'react';
import { FileJson, Play, ShieldCheck, ShieldAlert } from 'lucide-react';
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
      <div className="rounded-xl border border-[#1E2633] bg-[#111622] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <FileJson className="w-4 h-4 text-emerald-400" />
              Live Telemetry Payload Ingest (Sentry / Alertmanager / PagerDuty v2 / OTLP)
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Scrubs DSNs, JWTs, and secrets client-side, then traces stack frames or cascading alerts inside <code className="text-emerald-300">@relate/relate-wasm</code>.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {presetKeys.map((k) => (
              <button
                key={k}
                onClick={() => selectPreset(k)}
                className={`px-2.5 py-1 rounded border text-[11px] font-mono ${
                  activeKey === k
                    ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                    : 'border-[#2A3446] bg-[#0B0E14] text-slate-300 hover:border-slate-500'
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
          className="w-full rounded-lg border border-[#2A3446] bg-[#0B0E14] p-3 font-mono text-xs text-slate-200 focus:outline-none focus:border-emerald-500"
        />

        <div className="flex items-center justify-between">
          <button
            onClick={handleRun}
            className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white flex items-center gap-1.5"
          >
            <Play className="w-3.5 h-3.5" /> Scrub &amp; Triage in Relate WASM
          </button>
          {result && (
            <span className="text-[11px] font-mono text-slate-400">
              Format: <strong className="text-white">{result.format.toUpperCase()}</strong> · {result.elapsedMs} ms
            </span>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/40 bg-red-950/25 p-4 text-xs font-mono text-red-300 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0" /> {error}
        </div>
      )}

      {result && !error && (
        <div className="grid md:grid-cols-3 gap-3">
          <div className="rounded-xl border border-[#1E2633] bg-[#111622] p-4 space-y-1.5">
            <div className="text-[11px] font-mono text-slate-400">ATTRIBUTED ROOT CAUSE</div>
            <div className="text-base font-mono font-semibold text-emerald-400">{result.rootService}</div>
            <div className="text-xs font-mono text-amber-300">Commit: {result.commitSha}</div>
            <div className="text-[11px] font-mono text-slate-400">Via: {result.attributionVia}</div>
            <div className="text-xs text-slate-300 pt-1">{result.commitMessage}</div>
          </div>

          <div className="rounded-xl border border-[#1E2633] bg-[#111622] p-4 space-y-1.5">
            <div className="text-[11px] font-mono text-slate-400">PRE-WAL SECRET SCRUBBER</div>
            <div className="text-base font-mono font-semibold text-white">
              {result.scrubbedRedactions} secret(s) redacted
            </div>
            {result.matchedFrames.length > 0 && (
              <div className="pt-1 space-y-1">
                <div className="text-[11px] font-mono text-emerald-400">MATCHED STACK FRAMES</div>
                {result.matchedFrames.map((f, i) => (
                  <div key={i} className="text-[11px] font-mono text-slate-300">
                    {f.code_path} {'->'} {f.commit_sha} ({f.service})
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-emerald-500/35 bg-emerald-950/15 p-4 space-y-1.5">
            <div className="text-[11px] font-mono text-emerald-400 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" /> VERIFIED RUNBOOK
            </div>
            <div className="font-mono text-sm text-white">{result.recommendedRunbook?.runbook}</div>
            <div className="text-xs text-slate-300">{result.recommendedRunbook?.title}</div>
            <div className="text-[11px] font-mono text-emerald-300">
              Combined score: {result.recommendedRunbook?.combinedScore}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
