import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeAll } from 'vitest';
import { initSync, RelateDb } from '@relate/relate-wasm';
import { BrowserOpsVault, embedText, parseRunbookSteps, scrubTextBrowser, type SeedBundle } from '../relateEngine';
import { buildSeedFromCustomStack, BYO_STACK_TEMPLATES, compileCustomStackInWasm } from '../byoCompiler';

let seed: SeedBundle;

beforeAll(() => {
  const wasmPath = path.resolve(__dirname, '../../../node_modules/@relate/relate-wasm/relate_bg.wasm');
  const seedPath = path.resolve(__dirname, '../../../public/opsvault-seed.json');
  initSync({ module: fs.readFileSync(wasmPath) });
  seed = JSON.parse(fs.readFileSync(seedPath, 'utf8')) as SeedBundle;
});

function createVault(): BrowserOpsVault {
  return BrowserOpsVault.fromSeedInTest(new RelateDb(false), seed);
}

describe('OpsVault Relate WASM Engine', () => {
  it('computes normalized 64-D deterministic embeddings matching Python', () => {
    const vec = embedText('pgbouncer connection pool exhausted PG_MAX_POOL_SIZE src/db/pg_pool.ts');
    expect(vec).toHaveLength(64);
    const norm = Math.sqrt(vec.reduce((s, x) => s + x * x, 0));
    expect(norm).toBeCloseTo(1.0, 4);
    // Spot-check stored embedding on seed Runbook
    const rb = seed.nodes.Runbook.find((r) => r.name === 'rb-pgbouncer-pool-saturation-v2')!;
    const stored = rb.embedding as number[];
    const recomputed = embedText(`${String(rb.title)} ${String(rb.body)}`);
    const maxDiff = Math.max(...stored.map((v, i) => Math.abs(v - recomputed[i])));
    expect(maxDiff).toBeLessThan(1e-4);
  });

  it('collapses storm-01 to pgbouncer-primary and quarantines drifted runbook', () => {
    const vault = createVault();
    const res = vault.triageStorm('storm-01');
    expect(res.rootService).toBe('pgbouncer-primary');
    expect(res.commitSha).toBe('c112a90');
    expect(res.recommendedRunbook?.runbook).toBe('rb-pgbouncer-pool-saturation-v2');
    expect(res.naiveRagTrap?.driftStatus).toBe('DRIFTED');
  });

  it('scrubs secrets and traces Sentry stacktrace frame to Commit in WASM', () => {
    const vault = createVault();
    const sentry = seed.sample_payloads?.sentry_pg_pool_exception;
    expect(sentry).toBeTruthy();
    const ingested = vault.ingestPayload(JSON.stringify(sentry));
    expect(ingested.format).toBe('sentry');
    expect(ingested.scrubbedRedactions).toBeGreaterThanOrEqual(2);
    expect(ingested.rootService).toBe('pgbouncer-primary');
    expect(ingested.commitSha).toBe('c8f41a2');
    expect(ingested.recommendedRunbook?.runbook).toBe('rb-pgbouncer-pool-saturation-v2');
  });

  it('rewires broken edges inside db.begin(), reverts on rollback(), and commits with bookmark', () => {
    const vault = createVault();
    const rbName = 'rb-pgbouncer-pool-saturation-legacy';
    const plan = vault.prepareHealPlan(rbName);
    expect(plan.beforeBrokenRefs).toBe(2);

    vault.db.begin();
    const duringBroken = vault.applyHealInsideOpenTx(plan);
    expect(duringBroken).toBe(0);
    vault.db.rollback();
    expect(vault.countBrokenRefs(rbName)).toBe(2);

    vault.db.begin();
    vault.applyHealInsideOpenTx(plan);
    const bookmark = vault.db.commit();
    expect(bookmark).toMatch(/^relate:\d+/);
    expect(vault.countBrokenRefs(rbName)).toBe(0);
  });

  it('blocks writes and PROFILE CREATE via db.classify() safety gate', () => {
    const vault = createVault();
    const blocked1 = vault.runQuery('MATCH (n:Runbook) DETACH DELETE n', undefined, true);
    expect(blocked1.error).toContain("queryType='w'");
    const blocked2 = vault.runQuery("PROFILE CREATE (:Service {name: 'evil'})", undefined, true);
    expect(blocked2.error).toContain("queryType=");
  });

  it('returns structured relate.plan/v1 PROFILE operator tree', () => {
    const vault = createVault();
    const res = vault.runQuery(
      "PROFILE MATCH (r:Runbook) SEARCH r IN (FULLTEXT INDEX runbook_fts FOR 'pg_stat_activity' LIMIT 3) SCORE AS s RETURN r.name, s",
      undefined,
      true,
    );
    expect(res.error).toBeNull();
    expect(res.plan?.schema).toBe('relate.plan/v1');
    expect(res.plan?.profiled).toBe(true);
    expect(res.plan?.root?.operator).toBe('ProduceResults');
    expect(scrubTextBrowser('postgres://u:secret@h/db').count).toBe(1);
  });

  it('computes On-Call Sleep Ledger and hop-ordered cascade waves in triageStorm', () => {
    const vault = createVault();
    const res = vault.triageStorm('storm-01');
    expect(res.rootOwnerTeam.length).toBeGreaterThan(0);
    expect(res.teamsAlerted.length).toBeGreaterThanOrEqual(2);
    expect(res.teamsSparedWakeup).toBeGreaterThanOrEqual(1);
    expect(res.orderedCascadeWave.length).toBeGreaterThanOrEqual(1);
    expect(res.orderedCascadeWave[0].hop).toBe(0);
  });

  it('simulates pre-deploy blast radius and historical outage deja-vu with clean WASM rollback', () => {
    const vault = createVault();
    const beforeCommits = Number(
      vault.runQuery('MATCH (c:Commit) RETURN count(c) AS cnt', undefined, true).rows[0].cnt,
    );

    const preflight = vault.runPreflightInWasm(
      'jwks-rotator',
      'AUTH_KEYSET_REFRESH_SEC',
      'OIDC_RING_TTL_MS',
      'Rename JWKS key rotation TTL env var',
    );
    expect(preflight.verdict).toBe('BLOCK_DRIFT_AND_HIGH_BLAST');
    expect(preflight.rolledBack).toBe(true);
    expect(preflight.syntheticCommitCleaned).toBe(true);
    expect(preflight.newlyBrokenRunbooks.some((r) => r.runbook === 'rb-jwks-rotation-cache-v2')).toBe(true);
    expect(preflight.historicalDejavu.length).toBeGreaterThanOrEqual(1);

    const afterCommits = Number(
      vault.runQuery('MATCH (c:Commit) RETURN count(c) AS cnt', undefined, true).rows[0].cnt,
    );
    expect(afterCommits).toBe(beforeCommits);
  });

  it('compiles custom BYO Docker Compose + .env + runbooks in isolated Relate WASM', () => {
    const compose = `services:
  api:
    depends_on:
      - redis
      - postgres
  redis:
    image: redis:7
  postgres:
    image: postgres:16`;
    const envTxt = 'DATABASE_URL=postgres://user:pass@postgres:5432/app\n';
    const runbookMd = `# API Recovery\nservice: api\nCheck DATABASE_URL and LEGACY_SECRET_KEY in src/api/auth.ts`;

    const compiled = compileCustomStackInWasm(compose, envTxt, runbookMd);
    expect(compiled.services.length).toBe(3);
    expect(compiled.driftFindings.some((d) => d.missingVar === 'LEGACY_SECRET_KEY')).toBe(true);
    expect(compiled.unguardedServices).toContain('redis');

    const countRes = compiled.runCustomCypher('MATCH (s:Service) RETURN count(s) AS cnt');
    expect(countRes.error).toBeNull();
    expect(Number(countRes.rows[0].cnt)).toBe(3);

    compiled.db.free();
  });

  it('builds switchable custom workspace seed, creates live incidents, authors runbooks, and extracts steps', () => {
    const tpl = BYO_STACK_TEMPLATES[0];
    const customSeed = buildSeedFromCustomStack(tpl.workspaceName, tpl.composeYaml, tpl.envText, tpl.runbookMd);
    const customVault = BrowserOpsVault.fromCustomSeed(customSeed);

    const triaged = customVault.triageStorm(customSeed.storms[0].window_id);
    expect(triaged.rootService.length).toBeGreaterThan(0);

    const reported = customVault.reportAlertAsStorm({
      mode: 'manual',
      service: triaged.rootService,
      symptom: 'Simulated 504 gateway spike on custom stack',
    });
    expect(reported.triage.windowId).toBe(reported.windowId);
    expect(reported.triage.rootService.length).toBeGreaterThan(0);

    const created = customVault.createRunbook({
      title: 'Custom Pool Recovery',
      service: triaged.rootService,
      body: `# Custom Pool Recovery\n1. Check REDIS_URL\n\`\`\`bash\nkubectl get pods\n\`\`\``,
    });
    expect(created.name).toBe('rb-custom-pool-recovery');

    const rb = seed.nodes.Runbook[0];
    const steps = parseRunbookSteps(String(rb.body));
    expect(steps.length).toBeGreaterThanOrEqual(2);
    expect(steps.some((s) => Boolean(s.command))).toBe(true);

    customVault.db.free();
  });

  it('includes prose body diff lines in prepareHealPlan and heals all drifted vars in multi-var custom stacks', () => {
    const vault = createVault();
    const plan = vault.prepareHealPlan('rb-pgbouncer-pool-saturation-legacy');
    const diffLines = plan.unifiedDiff.split('\n');
    expect(diffLines.some((l) => l.startsWith('- ') && l.includes('DB_POOL_MAX'))).toBe(true);
    expect(diffLines.some((l) => l.startsWith('+ ') && l.includes('PG_MAX_POOL_SIZE'))).toBe(true);
    expect(plan.healedBody).toContain('PG_MAX_POOL_SIZE');
    expect(plan.healedBody).not.toContain('DB_POOL_MAX');

    const compose = `services:
  api:
    depends_on:
      - postgres
  postgres:
    image: postgres:16`;
    const envTxt = 'PG_MAX_POOL_SIZE=40\nREDIS_TIMEOUT_MS=2500\n';
    const runbookMd = `# Multi-Var Recovery\nservice: api\nCheck LEGACY_POOL_SIZE and OLD_CACHE_TIMEOUT_MS before restart.`;
    const customSeed = buildSeedFromCustomStack('multi-var-stack', compose, envTxt, runbookMd);
    const changedVarEdges = customSeed.edges.filter((e) => e.rel_type === 'CHANGED_VAR');
    expect(changedVarEdges.map((e) => e.to_name).sort()).toEqual(['LEGACY_POOL_SIZE', 'OLD_CACHE_TIMEOUT_MS']);

    const customVault = BrowserOpsVault.fromCustomSeed(customSeed);
    const customPlan = customVault.prepareHealPlan('rb-multi-var-recovery');
    expect(customPlan.beforeBrokenRefs).toBe(2);
    expect(customPlan.varReplacements.map((v) => v.oldVar).sort()).toEqual(['LEGACY_POOL_SIZE', 'OLD_CACHE_TIMEOUT_MS']);

    customVault.db.begin();
    const duringBroken = customVault.applyHealInsideOpenTx(customPlan);
    expect(duringBroken).toBe(0);
    customVault.db.commit();
    expect(customVault.countBrokenRefs('rb-multi-var-recovery')).toBe(0);

    customVault.db.free();
  });
});
