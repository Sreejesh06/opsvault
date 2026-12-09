import React, { useEffect, useRef, useState } from 'react';
import { IconAlert, IconCheck, IconLayers, IconPlay, IconTerminal } from './StudioIcons';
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
    image: ghcr.io/northstar-ops/checkout:2.4.1
    depends_on:
      postgres-primary:
        condition: service_healthy
      redis-session:
        condition: service_started
  billing-worker:
    image: ghcr.io/northstar-ops/billing:1.8.0
    depends_on:
      - postgres-primary
      - redis-session
  auth-gateway:
    image: ghcr.io/northstar-ops/auth:3.1.0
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
    // Compile sample stack once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-4">
      <div className="surface-card p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="kicker-mono mb-1">Client-side WASM compiler</div>
            <h2 className="text-[15px] font-medium text-[#FAFAFA]">
              Compile your own stack into an isolated Relate graph
            </h2>
            <p className="text-xs text-[#737373] mt-1 max-w-[68ch]">
              Paste a <code className="text-[#BEBEBE]">docker-compose.yml</code>, redacted <code className="text-[#BEBEBE]">.env</code> keys, and Markdown runbooks. Everything compiles locally inside a fresh <code className="text-[#BEBEBE]">RelateDb</code> WebAssembly instance with zero network uploads.
            </p>
          </div>
          <button
            type="button"
            onClick={() => runCompile()}
            className="inline-flex items-center gap-1.5 rounded-[6px] bg-[#FAFAFA] hover:bg-[#E5E5E5] px-3.5 py-1.5 text-xs font-mono text-[#0A0A0A] transition-colors duration-150"
          >
            <IconLayers size={13} /> Compile stack into Relate WASM
          </button>
        </div>

        <div className="grid md:grid-cols-3 gap-3">
          <div>
            <label htmlFor="byo-compose-yaml" className="block text-[11px] font-mono text-[#737373] mb-1">
              docker-compose.yml
            </label>
            <textarea
              id="byo-compose-yaml"
              name="byo-compose-yaml"
              rows={10}
              value={composeYaml}
              onChange={(e) => setComposeYaml(e.target.value)}
              spellCheck={false}
              className="w-full surface-inset p-2.5 text-[11px] font-mono text-[#00C950] focus:outline-none focus:border-[#E8804A]"
            />
          </div>
          <div>
            <label htmlFor="byo-env-text" className="block text-[11px] font-mono text-[#737373] mb-1">
              .env (values redacted automatically)
            </label>
            <textarea
              id="byo-env-text"
              name="byo-env-text"
              rows={10}
              value={envText}
              onChange={(e) => setEnvText(e.target.value)}
              spellCheck={false}
              className="w-full surface-inset p-2.5 text-[11px] font-mono text-[#E8804A] focus:outline-none focus:border-[#E8804A]"
            />
          </div>
          <div>
            <label htmlFor="byo-runbook-md" className="block text-[11px] font-mono text-[#737373] mb-1">
              Markdown runbooks (runbooks.md)
            </label>
            <textarea
              id="byo-runbook-md"
              name="byo-runbook-md"
              rows={10}
              value={runbookMd}
              onChange={(e) => setRunbookMd(e.target.value)}
              spellCheck={false}
              className="w-full surface-inset p-2.5 text-[11px] font-mono text-[#BEBEBE] focus:outline-none focus:border-[#E8804A]"
            />
          </div>
        </div>

        {compileError && (
          <div className="rounded-lg border border-[#E40014]/45 bg-[#E40014]/12 p-3 text-xs font-mono text-[#FF8A94]">
            {compileError}
          </div>
        )}
      </div>

      {compiled && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="surface-card p-3.5">
              <div className="kicker-mono text-[#737373]">Compiled graph</div>
              <div className="mt-1 text-base font-mono font-medium text-[#FAFAFA] tabular-nums">
                {compiled.nodeCount} nodes · {compiled.edgeCount} deps
              </div>
              <div className="text-[11px] text-[#00C950] font-mono tabular-nums">Built in {compiled.elapsedMs} ms</div>
            </div>
            <div className="surface-card p-3.5">
              <div className="kicker-mono text-[#737373]">Top SPOF dependency</div>
              <div className="mt-1 text-base font-mono font-medium text-[#E8804A] truncate">
                {compiled.spofServices[0]?.name ?? 'None'}
              </div>
              <div className="text-[11px] text-[#737373] font-mono tabular-nums">
                {compiled.spofServices[0]?.downstreamDependents ?? 0} downstream caller(s)
              </div>
            </div>
            <div className="surface-card p-3.5">
              <div className="kicker-mono text-[#737373]">Missing-env drift</div>
              <div className="mt-1 text-base font-mono font-medium text-[#FF6B78] tabular-nums">
                {compiled.driftFindings.length} broken var(s)
              </div>
              <div className="text-[11px] text-[#737373] font-mono truncate">
                {compiled.driftFindings.map((d) => d.missingVar).join(', ') || 'All env vars present'}
              </div>
            </div>
            <div className="surface-card p-3.5">
              <div className="kicker-mono text-[#737373]">Unguarded services</div>
              <div className="mt-1 text-base font-mono font-medium text-[#FAFAFA] tabular-nums">
                {compiled.unguardedServices.length} blind spot(s)
              </div>
              <div className="text-[11px] text-[#737373] font-mono truncate">
                {compiled.unguardedServices.join(', ') || '100% runbook coverage'}
              </div>
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            <div className="surface-card p-4 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-mono font-medium text-[#FF8A94]">
                <IconAlert size={14} /> Runbook drift &amp; SPOF ranking
              </div>
              {compiled.driftFindings.map((d, idx) => (
                <div
                  key={`${d.runbook}-${d.missingVar}-${idx}`}
                  className="surface-inset border-[#E40014]/25 p-2.5 text-xs font-mono"
                >
                  <span className="text-[#FAFAFA] font-medium">{d.runbook}</span> ({d.service}) references{' '}
                  <span className="text-[#FF8A94]">{d.missingVar}</span> — missing from <code className="text-[#BEBEBE]">.env</code>
                </div>
              ))}
              <div className="space-y-1 pt-1">
                {compiled.services.map((s) => (
                  <div
                    key={s.name}
                    className="surface-inset flex items-center justify-between px-2.5 py-1.5 text-xs font-mono"
                  >
                    <span className="text-[#FAFAFA]">{s.name}</span>
                    <span className="text-[#737373] tabular-nums">
                      callers: <strong className="text-[#E8804A]">{s.downstreamDependents}</strong> · runbooks:{' '}
                      <strong className={s.runbookCount === 0 ? 'text-[#FF8A94]' : 'text-[#00C950]'}>
                        {s.runbookCount}
                      </strong>
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="surface-card p-4 space-y-3">
              <div className="flex items-center justify-between">
                <label htmlFor="byo-cypher-input" className="flex items-center gap-1.5 text-xs font-mono font-medium text-[#00C950]">
                  <IconTerminal size={14} /> Query compiled stack (Cypher)
                </label>
                {cypherRes && (
                  <span className="text-[11px] font-mono text-[#737373] tabular-nums">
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
                className="w-full surface-inset p-2.5 text-xs font-mono text-[#00C950] focus:outline-none focus:border-[#E8804A]"
              />
              <button
                type="button"
                onClick={() => setCypherRes(compiled.runCustomCypher(cypher))}
                className="inline-flex items-center gap-1.5 rounded-[6px] border border-white/10 bg-[#0B0B0B] hover:border-[#00C950]/50 px-3 py-1.5 text-xs font-mono text-[#FAFAFA] transition-colors duration-150"
              >
                <IconPlay size={12} /> Run Cypher on custom stack
              </button>

              {cypherRes?.error ? (
                <div className="rounded-lg border border-[#E40014]/45 bg-[#E40014]/12 p-2.5 text-xs font-mono text-[#FF8A94]">
                  {cypherRes.error}
                </div>
              ) : (
                cypherRes && (
                  <div className="overflow-x-auto surface-inset">
                    <table className="w-full text-left font-mono text-xs">
                      <thead className="border-b border-white/[0.08] text-[#737373]">
                        <tr>
                          {cypherRes.columns.map((c) => (
                            <th key={c} className="px-2.5 py-1.5 font-medium">{c}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.06]">
                        {cypherRes.rows.map((row, rIdx) => (
                          <tr key={rIdx} className="hover:bg-white/[0.03]">
                            {cypherRes.columns.map((c) => (
                              <td key={c} className="px-2.5 py-1.5 text-[#BEBEBE] whitespace-nowrap">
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
              <div className="flex items-center gap-1.5 text-[11px] font-mono text-[#737373]">
                <IconCheck size={13} className="text-[#00C950]" />
                Isolated browser WASM store · Zero telemetry leaves your session
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
