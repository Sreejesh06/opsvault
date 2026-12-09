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

type StackFileTab = 'compose' | 'env' | 'runbooks';

export const ByoStackSandbox: React.FC = () => {
  const [activeFile, setActiveFile] = useState<StackFileTab>('compose');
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
    <div className="panel-fade flex flex-col flex-1 h-full bg-[#18191E]">
      {/* Header */}
      <div className="px-4 py-3 border-b border-white/[0.075] flex flex-wrap items-center justify-between gap-3 bg-[#18191E]">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <IconLayers size={15} className="text-[#E59A59]" />
            <h2 className="studio-view-title">Analyze your own Docker Compose &amp; runbooks</h2>
          </div>
          <p className="text-[12.5px] text-[#A1A1AA]">
            Compiles locally in WebAssembly — your files never leave this browser tab.
          </p>
        </div>
        <button
          type="button"
          onClick={() => runCompile()}
          className="btn-press inline-flex items-center gap-1.5 rounded-md bg-[#F4F4F6] hover:bg-white px-3.5 py-1.5 text-[12.5px] font-medium text-[#131417]"
        >
          <IconLayers size={13} /> Analyze stack
        </button>
      </div>

      {/* Main Split IDE */}
      <div className="grid lg:grid-cols-[1.02fr_0.98fr] divide-y lg:divide-y-0 lg:divide-x divide-white/[0.075] flex-1">
        {/* Left: File-Tabbed Editor */}
        <div className="flex flex-col bg-[#15161B]">
          <div className="px-3 py-2 border-b border-white/[0.075] bg-[#18191E] flex items-center gap-1 text-[12px] font-mono">
            {(
              [
                { id: 'compose', label: 'docker-compose.yml' },
                { id: 'env', label: '.env (redacted)' },
                { id: 'runbooks', label: 'runbooks.md' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setActiveFile(f.id)}
                className={`btn-press px-2.5 py-1 rounded-[6px] ${
                  activeFile === f.id
                    ? 'bg-[#262932] text-[#F4F4F6]'
                    : 'text-[#A1A1AA] hover:text-[#F4F4F6]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="flex-1 p-4 flex flex-col">
            <div className={activeFile === 'compose' ? 'flex-1 flex flex-col' : 'hidden'}>
              <label htmlFor="byo-compose-yaml" className="text-[12px] font-medium text-[#A1A1AA] mb-1.5">
                Service dependency graph (docker-compose.yml)
              </label>
              <textarea
                id="byo-compose-yaml"
                name="byo-compose-yaml"
                rows={17}
                value={composeYaml}
                onChange={(e) => setComposeYaml(e.target.value)}
                spellCheck={false}
                className="flex-1 w-full rounded-lg border border-white/[0.09] bg-[#18191E] p-3 text-[12px] font-mono text-[#3ECF8E] focus:outline-none focus:border-[#E59A59]"
              />
            </div>

            <div className={activeFile === 'env' ? 'flex-1 flex flex-col' : 'hidden'}>
              <label htmlFor="byo-env-text" className="text-[12px] font-medium text-[#A1A1AA] mb-1.5">
                Environment variable keys (values stripped automatically)
              </label>
              <textarea
                id="byo-env-text"
                name="byo-env-text"
                rows={17}
                value={envText}
                onChange={(e) => setEnvText(e.target.value)}
                spellCheck={false}
                className="flex-1 w-full rounded-lg border border-white/[0.09] bg-[#18191E] p-3 text-[12px] font-mono text-[#E59A59] focus:outline-none focus:border-[#E59A59]"
              />
            </div>

            <div className={activeFile === 'runbooks' ? 'flex-1 flex flex-col' : 'hidden'}>
              <label htmlFor="byo-runbook-md" className="text-[12px] font-medium text-[#A1A1AA] mb-1.5">
                Markdown runbooks referencing env keys and files
              </label>
              <textarea
                id="byo-runbook-md"
                name="byo-runbook-md"
                rows={17}
                value={runbookMd}
                onChange={(e) => setRunbookMd(e.target.value)}
                spellCheck={false}
                className="flex-1 w-full rounded-lg border border-white/[0.09] bg-[#18191E] p-3 text-[12px] font-mono text-[#F4F4F6] focus:outline-none focus:border-[#E59A59]"
              />
            </div>

            {compileError && (
              <div className="mt-3 rounded-lg border border-[#F06E6E]/40 bg-[#F06E6E]/10 p-2.5 text-[12px] text-[#F06E6E]">
                {compileError}
              </div>
            )}
          </div>
        </div>

        {/* Right: Compiled Results + Query Runner */}
        <div className="flex flex-col bg-[#1B1D23] divide-y divide-white/[0.075]">
          {compiled && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.075] bg-[#18191E]">
                <div className="px-3.5 py-3">
                  <div className="text-[11.5px] font-medium text-[#71717A]">Mapped services</div>
                  <div className="kpi-number text-[#F4F4F6] mt-0.5">{compiled.services.length}</div>
                  <div className="text-[11px] text-[#3ECF8E] tabular-nums">
                    {compiled.edgeCount} deps · {compiled.elapsedMs} ms
                  </div>
                </div>
                <div className="px-3.5 py-3">
                  <div className="text-[11.5px] font-medium text-[#71717A]">Single point of failure</div>
                  <div className="text-[14px] font-semibold text-[#E59A59] truncate mt-1">
                    {compiled.spofServices[0]?.name ?? 'None'}
                  </div>
                  <div className="text-[11px] text-[#A1A1AA] tabular-nums">
                    {compiled.spofServices[0]?.downstreamDependents ?? 0} dependent callers
                  </div>
                </div>
                <div className="px-3.5 py-3">
                  <div className="text-[11.5px] font-medium text-[#71717A]">Missing env variables</div>
                  <div className={`kpi-number mt-0.5 ${compiled.driftFindings.length > 0 ? 'text-[#F06E6E]' : 'text-[#3ECF8E]'}`}>
                    {compiled.driftFindings.length}
                  </div>
                  <div className="text-[11px] text-[#A1A1AA]">Referenced in runbooks</div>
                </div>
                <div className="px-3.5 py-3">
                  <div className="text-[11.5px] font-medium text-[#71717A]">Services without runbooks</div>
                  <div className="kpi-number text-[#F4F4F6] mt-0.5">{compiled.unguardedServices.length}</div>
                  <div className="text-[11px] text-[#A1A1AA]">Coverage gaps</div>
                </div>
              </div>

              <div className="p-4 space-y-2.5">
                {compiled.driftFindings.map((d, idx) => (
                  <div
                    key={`${d.runbook}-${d.missingVar}-${idx}`}
                    className="rounded-lg border border-[#F06E6E]/35 bg-[#F06E6E]/10 px-3 py-2 text-[12px] flex items-start gap-2"
                  >
                    <IconAlert size={14} className="text-[#F06E6E] shrink-0 mt-0.5" />
                    <span className="text-[#F4F4F6]">
                      <strong>{d.runbook}</strong> ({d.service}) still mentions{' '}
                      <code className="text-[#F06E6E]">{d.missingVar}</code> — missing from <code>.env</code>.
                    </span>
                  </div>
                ))}

                <div className="rounded-lg border border-white/[0.08] bg-[#15161B] divide-y divide-white/[0.06]">
                  {compiled.services.map((s) => (
                    <div
                      key={s.name}
                      className="flex items-center justify-between px-3 py-2 text-[12.5px]"
                    >
                      <span className="font-medium text-[#F4F4F6]">{s.name}</span>
                      <span className="text-[#A1A1AA] tabular-nums text-[12px]">
                        <strong className="text-[#E59A59] font-medium">{s.downstreamDependents}</strong> callers ·{' '}
                        <strong className={`font-medium ${s.runbookCount === 0 ? 'text-[#F06E6E]' : 'text-[#3ECF8E]'}`}>
                          {s.runbookCount === 0 ? '0 runbooks' : `${s.runbookCount} runbook(s)`}
                        </strong>
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Query Runner */}
              <div className="p-4 space-y-2.5 flex-1">
                <div className="flex items-center justify-between">
                  <label htmlFor="byo-cypher-input" className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#F4F4F6]">
                    <IconTerminal size={13} className="text-[#3ECF8E]" /> Query your compiled graph
                  </label>
                  {cypherRes && (
                    <span className="text-[11.5px] text-[#71717A] tabular-nums">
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
                  className="w-full rounded-lg border border-white/[0.09] bg-[#15161B] p-2.5 text-[12px] font-mono text-[#3ECF8E] focus:outline-none focus:border-[#E59A59]"
                />

                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setCypherRes(compiled.runCustomCypher(cypher))}
                    className="btn-press inline-flex items-center gap-1.5 rounded-md border border-white/[0.1] bg-[#18191E] hover:border-[#3ECF8E]/50 px-3 py-1.5 text-[12px] font-medium text-[#F4F4F6]"
                  >
                    <IconPlay size={11} /> Run query
                  </button>
                  <span className="inline-flex items-center gap-1 text-[11.5px] text-[#71717A]">
                    <IconCheck size={12} className="text-[#3ECF8E]" /> Local browser sandbox
                  </span>
                </div>

                {cypherRes?.error ? (
                  <div className="rounded-lg border border-[#F06E6E]/40 bg-[#F06E6E]/10 p-2.5 text-[12px] font-mono text-[#F06E6E]">
                    {cypherRes.error}
                  </div>
                ) : (
                  cypherRes && (
                    <div className="overflow-x-auto rounded-lg border border-white/[0.08] bg-[#15161B]">
                      <table className="w-full text-left text-[12px]">
                        <thead className="border-b border-white/[0.075] text-[#71717A] font-medium">
                          <tr>
                            {cypherRes.columns.map((c) => (
                              <th key={c} className="px-3 py-1.5 font-medium">{c}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.05] font-mono text-[11.5px]">
                          {cypherRes.rows.map((row, rIdx) => (
                            <tr key={rIdx} className="hover:bg-white/[0.025]">
                              {cypherRes.columns.map((c) => (
                                <td key={c} className="px-3 py-1.5 text-[#D4D4D8] whitespace-nowrap">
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
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
