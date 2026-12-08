import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Cpu, Play, ShieldCheck, Terminal } from 'lucide-react';
import type { RelateDb } from '@relate/relate-wasm';
import type { JsonValue } from '@relate/relate-wasm/envelope.js';
import { compileCustomStackInWasm, type ByoCompiledResult } from '../lib/byoCompiler';

const DEFAULT_COMPOSE = `services:
  edge-proxy:
    image: nginx:1.27
    depends_on:
      - checkout-api
      - auth-gateway
  checkout-api:
    image: ghcr.io/acme/checkout:2.4.1
    depends_on:
      postgres-primary:
        condition: service_healthy
      redis-session:
        condition: service_started
  billing-worker:
    image: ghcr.io/acme/billing:1.8.0
    depends_on:
      - postgres-primary
      - redis-session
  auth-gateway:
    image: ghcr.io/acme/auth:3.1.0
    depends_on:
      - redis-session
  postgres-primary:
    image: postgres:16
  redis-session:
    image: redis:7.2`;

const DEFAULT_ENV = `CHECKOUT_POOL_SIZE=64
DATABASE_URL=postgres://redacted:redacted@postgres-primary:5432/prod
REDIS_URL=redis://redis-session:6379
STRIPE_WEBHOOK_TOLERANCE_SEC=300`;

const DEFAULT_RUNBOOK = `# Checkout API DB Pool & Webhook Recovery
service: checkout-api
When 504 spikes happen, verify CHECKOUT_POOL_SIZE and STRIPE_WEBHOOK_LEGACY_SECRET in src/checkout/webhook_verifier.ts before draining pods.

# Billing Worker Retry Queue Drain
service: billing-worker
Inspect REDIS_URL queue lag in src/billing/retry_worker.ts and validate DATABASE_URL connectivity.`;

export const ByoStackSandbox: React.FC = () => {
  const [composeYaml, setComposeYaml] = useState(DEFAULT_COMPOSE);
  const [envText, setEnvText] = useState(DEFAULT_ENV);
  const [runbookMd, setRunbookMd] = useState(DEFAULT_RUNBOOK);
  const [compiled, setCompiled] = useState<ByoCompiledResult | null>(null);
  const [compileError, setCompileError] = useState<string | null>(null);
  const dbRef = useRef<RelateDb | null>(null);

  const [cypher, setCypher] = useState(
    'MATCH (caller:Service)-[:DEPENDS_ON]->(dep:Service)\nRETURN caller.name AS caller, dep.name AS dependency\nORDER BY caller, dependency',
  );
  const [cypherRes, setCypherRes] = useState<{
    rows: Array<Record<string, JsonValue>>;
    columns: string[];
    elapsedMs: number;
    error: string | null;
  } | null>(null);

  const runCompile = (cYaml = composeYaml, eTxt = envText, rbMd = runbookMd, queryToRun = cypher) => {
    try {
      setCompileError(null);
      const result = compileCustomStackInWasm(cYaml, eTxt, rbMd, dbRef.current);
      dbRef.current = result.db;
      setCompiled(result);
      setCypherRes(result.runCustomCypher(queryToRun));
    } catch (err) {
      setCompileError(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    runCompile(DEFAULT_COMPOSE, DEFAULT_ENV, DEFAULT_RUNBOOK, cypher);
    return () => {
      if (dbRef.current) {
        try {
          dbRef.current.free();
        } catch {
          // ignore cleanup
        }
        dbRef.current = null;
      }
    };
    // Compile initial BYO stack sample once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[#1E2633] bg-[#111622] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-white">
              Zero-Install &ldquo;Bring Your Own Stack&rdquo; Browser WASM Compiler
            </h2>
            <p className="text-xs text-slate-400">
              Paste your own <code className="text-emerald-300">docker-compose.yml</code>, redacted <code className="text-emerald-300">.env</code> keys, and Markdown runbook. OpsVault compiles an isolated <code className="text-emerald-300">RelateDb</code> WASM store locally in your browser tab — nothing is uploaded anywhere.
            </p>
          </div>
          <button
            type="button"
            onClick={() => runCompile()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3.5 py-1.5 text-xs font-mono font-semibold text-white"
          >
            <Cpu className="w-3.5 h-3.5" /> Compile Stack into Relate WASM
          </button>
        </div>

        <div className="grid md:grid-cols-3 gap-3">
          <div>
            <label htmlFor="byo-compose-yaml" className="block text-[11px] font-mono text-slate-400 mb-1">
              docker-compose.yml
            </label>
            <textarea
              id="byo-compose-yaml"
              name="byo-compose-yaml"
              rows={10}
              value={composeYaml}
              onChange={(e) => setComposeYaml(e.target.value)}
              spellCheck={false}
              className="w-full rounded-lg border border-[#2A3446] bg-[#0B0E14] p-2.5 text-[11px] font-mono text-emerald-300"
            />
          </div>
          <div>
            <label htmlFor="byo-env-text" className="block text-[11px] font-mono text-slate-400 mb-1">
              .env (Values Redacted Automatically)
            </label>
            <textarea
              id="byo-env-text"
              name="byo-env-text"
              rows={10}
              value={envText}
              onChange={(e) => setEnvText(e.target.value)}
              spellCheck={false}
              className="w-full rounded-lg border border-[#2A3446] bg-[#0B0E14] p-2.5 text-[11px] font-mono text-amber-200"
            />
          </div>
          <div>
            <label htmlFor="byo-runbook-md" className="block text-[11px] font-mono text-slate-400 mb-1">
              Markdown Runbooks (runbooks.md)
            </label>
            <textarea
              id="byo-runbook-md"
              name="byo-runbook-md"
              rows={10}
              value={runbookMd}
              onChange={(e) => setRunbookMd(e.target.value)}
              spellCheck={false}
              className="w-full rounded-lg border border-[#2A3446] bg-[#0B0E14] p-2.5 text-[11px] font-mono text-slate-200"
            />
          </div>
        </div>

        {compileError && (
          <div className="rounded-lg border border-red-500/40 bg-red-950/25 p-3 text-xs font-mono text-red-300">
            {compileError}
          </div>
        )}
      </div>

      {compiled && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="rounded-xl border border-[#1E2633] bg-[#111622] p-3">
              <div className="text-[11px] font-mono text-slate-400">COMPILED GRAPH</div>
              <div className="mt-1 text-base font-mono font-semibold text-white">
                {compiled.nodeCount} nodes · {compiled.edgeCount} deps
              </div>
              <div className="text-[11px] text-emerald-400 font-mono">Built in {compiled.elapsedMs} ms</div>
            </div>
            <div className="rounded-xl border border-[#1E2633] bg-[#111622] p-3">
              <div className="text-[11px] font-mono text-slate-400">TOP SPOF DEPENDENCIES</div>
              <div className="mt-1 text-base font-mono font-semibold text-amber-300">
                {compiled.spofServices[0]?.name ?? 'None'}
              </div>
              <div className="text-[11px] text-slate-400 font-mono">
                {compiled.spofServices[0]?.downstreamDependents ?? 0} downstream caller(s)
              </div>
            </div>
            <div className="rounded-xl border border-[#1E2633] bg-[#111622] p-3">
              <div className="text-[11px] font-mono text-slate-400">MISSING-ENV DRIFT</div>
              <div className="mt-1 text-base font-mono font-semibold text-red-400">
                {compiled.driftFindings.length} broken var(s)
              </div>
              <div className="text-[11px] text-slate-400 font-mono">
                {compiled.driftFindings.map((d) => d.missingVar).join(', ') || 'All env vars present'}
              </div>
            </div>
            <div className="rounded-xl border border-[#1E2633] bg-[#111622] p-3">
              <div className="text-[11px] font-mono text-slate-400">UNGUARDED SERVICES</div>
              <div className="mt-1 text-base font-mono font-semibold text-indigo-300">
                {compiled.unguardedServices.length} blind spot(s)
              </div>
              <div className="text-[11px] text-slate-400 font-mono truncate">
                {compiled.unguardedServices.join(', ') || '100% runbook coverage'}
              </div>
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            <div className="rounded-xl border border-[#1E2633] bg-[#111622] p-4 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-mono font-semibold text-red-400">
                <AlertTriangle className="w-4 h-4" /> RUNBOOK DRIFT &amp; SPOF RANKING
              </div>
              {compiled.driftFindings.map((d, idx) => (
                <div
                  key={`${d.runbook}-${d.missingVar}-${idx}`}
                  className="rounded-lg border border-red-500/30 bg-[#0B0E14] p-2.5 text-xs font-mono"
                >
                  <span className="text-white font-semibold">{d.runbook}</span> ({d.service}) references{' '}
                  <span className="text-red-300">{d.missingVar}</span> — missing from <code className="text-slate-300">.env</code>
                </div>
              ))}
              <div className="space-y-1 pt-1">
                {compiled.services.map((s) => (
                  <div
                    key={s.name}
                    className="flex items-center justify-between rounded-md border border-[#1E2633] bg-[#0B0E14] px-2.5 py-1.5 text-xs font-mono"
                  >
                    <span className="text-white">{s.name}</span>
                    <span className="text-slate-400">
                      callers: <strong className="text-amber-300">{s.downstreamDependents}</strong> · runbooks:{' '}
                      <strong className={s.runbookCount === 0 ? 'text-red-400' : 'text-emerald-400'}>
                        {s.runbookCount}
                      </strong>
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-[#1E2633] bg-[#111622] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <label htmlFor="byo-cypher-input" className="flex items-center gap-1.5 text-xs font-mono font-semibold text-emerald-400">
                  <Terminal className="w-4 h-4" /> QUERY YOUR COMPILED STACK (CYPHER)
                </label>
                {cypherRes && (
                  <span className="text-[11px] font-mono text-slate-400">
                    {cypherRes.elapsedMs.toFixed(2)} ms
                  </span>
                )}
              </div>
              <textarea
                id="byo-cypher-input"
                name="byo-cypher-input"
                rows={3}
                value={cypher}
                onChange={(e) => setCypher(e.target.value)}
                spellCheck={false}
                className="w-full rounded-lg border border-[#2A3446] bg-[#0B0E14] p-2.5 text-xs font-mono text-emerald-300"
              />
              <button
                type="button"
                onClick={() => setCypherRes(compiled.runCustomCypher(cypher))}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-600/20 hover:bg-emerald-600/30 px-3 py-1.5 text-xs font-mono text-emerald-300"
              >
                <Play className="w-3.5 h-3.5" /> Run Cypher on Custom Stack
              </button>

              {cypherRes?.error ? (
                <div className="rounded-lg border border-red-500/40 bg-red-950/25 p-2.5 text-xs font-mono text-red-300">
                  {cypherRes.error}
                </div>
              ) : (
                cypherRes && (
                  <div className="overflow-x-auto rounded-lg border border-[#1E2633] bg-[#0B0E14]">
                    <table className="w-full text-left font-mono text-xs">
                      <thead className="border-b border-[#1E2633] text-slate-400">
                        <tr>
                          {cypherRes.columns.map((c) => (
                            <th key={c} className="px-2.5 py-1.5">{c}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1E2633]">
                        {cypherRes.rows.map((row, rIdx) => (
                          <tr key={rIdx}>
                            {cypherRes.columns.map((c) => (
                              <td key={c} className="px-2.5 py-1.5 text-slate-200 whitespace-nowrap">
                                {typeof row[c] === 'object' ? JSON.stringify(row[c]) : String(row[c] ?? '')}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              )}
              <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-400">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                Isolated browser-only WASM graph · Zero data leaves your browser
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
