import { RelateDb } from '@relate/relate-wasm';
import { parseEnvelope, type JsonValue } from '@relate/relate-wasm/envelope.js';
import { embedText } from './embeddings';
import type { SeedBundle } from './relateEngine';

export interface ByoServiceNode {
  name: string;
  tier: string;
  owner: string;
  downstreamDependents: number;
  runbookCount: number;
}

export interface ByoDriftFinding {
  runbook: string;
  service: string;
  missingVar: string;
}

export interface ByoCompiledResult {
  db: RelateDb;
  services: ByoServiceNode[];
  edges: Array<{ from: string; to: string }>;
  envKeys: string[];
  spofServices: ByoServiceNode[];
  driftFindings: ByoDriftFinding[];
  unguardedServices: string[];
  nodeCount: number;
  edgeCount: number;
  elapsedMs: number;
  runCustomCypher: (cypher: string) => {
    rows: Array<Record<string, JsonValue>>;
    columns: string[];
    elapsedMs: number;
    error: string | null;
  };
}

interface ParsedComposeService {
  name: string;
  dependsOn: string[];
  envVars: string[];
}

interface ParsedRunbookSection {
  name: string;
  title: string;
  service: string;
  body: string;
  referencedVars: string[];
  referencedPaths: string[];
}

const NOISE_UPPER_WORDS = new Set([
  'HTTP',
  'HTTPS',
  'JSON',
  'YAML',
  'GRPC',
  'POST',
  'GET',
  'PUT',
  'DELETE',
  'TRUE',
  'FALSE',
  'NULL',
  'NONE',
  'WARN',
  'INFO',
  'ERROR',
  'CRITICAL',
  'MATCH',
  'WHERE',
  'RETURN',
  'OPTIONAL',
  'CREATE',
  'MERGE',
  'CHECK',
  'TODO',
  'NOTE',
  'STEP',
  'RUNBOOK',
  'DRIFTED',
  'VERIFIED',
  'REST',
  'TLS',
  'MTLS',
  'CURL',
  'KUBE',
]);

function parseComposeServices(composeYaml: string): ParsedComposeService[] {
  const lines = composeYaml.replace(/\r\n/g, '\n').split('\n');
  const services: ParsedComposeService[] = [];
  let inServices = false;
  let servicesIndent = -1;
  let currentService: ParsedComposeService | null = null;
  let currentSvcIndent = -1;
  let currentSubSection: 'depends_on' | 'environment' | '' = '';
  let subIndent = -1;

  for (const rawLine of lines) {
    if (!rawLine.trim() || rawLine.trim().startsWith('#')) continue;
    const indent = rawLine.length - rawLine.trimStart().length;
    const trimmed = rawLine.trim();

    if (!inServices) {
      if (trimmed === 'services:' || trimmed.startsWith('services:')) {
        inServices = true;
        servicesIndent = indent;
      }
      continue;
    }

    if (indent <= servicesIndent && !trimmed.startsWith('-')) {
      inServices = false;
      currentService = null;
      continue;
    }

    if (currentSvcIndent === -1 || indent <= currentSvcIndent) {
      const svcMatch = trimmed.match(/^([A-Za-z0-9._-]+):\s*$/);
      if (svcMatch) {
        currentSvcIndent = indent;
        currentService = { name: svcMatch[1], dependsOn: [], envVars: [] };
        services.push(currentService);
        currentSubSection = '';
        subIndent = -1;
        continue;
      }
    }

    if (!currentService) continue;

    if (indent <= subIndent) {
      currentSubSection = '';
      subIndent = -1;
    }

    if (trimmed === 'depends_on:' || trimmed.startsWith('depends_on:')) {
      currentSubSection = 'depends_on';
      subIndent = indent;
      const inlineList = trimmed.match(/^depends_on:\s*\[([^\]]*)\]/);
      if (inlineList) {
        for (const item of inlineList[1].split(',')) {
          const clean = item.trim().replace(/^['"]|['"]$/g, '');
          if (clean) currentService.dependsOn.push(clean);
        }
        currentSubSection = '';
      }
      continue;
    }

    if (trimmed === 'environment:' || trimmed.startsWith('environment:')) {
      currentSubSection = 'environment';
      subIndent = indent;
      continue;
    }

    if (currentSubSection === 'depends_on') {
      const listMatch = trimmed.match(/^-\s*([A-Za-z0-9._-]+)\s*$/);
      if (listMatch) {
        currentService.dependsOn.push(listMatch[1]);
        continue;
      }
      const mapMatch = trimmed.match(/^([A-Za-z0-9._-]+):\s*(?:\{.*)?$/);
      if (mapMatch && indent === subIndent + 2) {
        currentService.dependsOn.push(mapMatch[1]);
        continue;
      }
      // Deeper condition keys inside dict depends_on are ignored
      if (trimmed.startsWith('condition:')) continue;
    }

    if (currentSubSection === 'environment') {
      const itemText = trimmed.startsWith('- ') ? trimmed.slice(2).trim() : trimmed;
      const envMatch = itemText.match(/^([A-Z][A-Z0-9_]{2,})(?:\s*[:=]|$)/);
      if (envMatch) {
        currentService.envVars.push(envMatch[1]);
      }
    }
  }

  return services;
}

function parseEnvFile(envText: string): string[] {
  const keys = new Set<string>();
  for (const rawLine of envText.replace(/\r\n/g, '\n').split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const clean = line.startsWith('export ') ? line.slice(7).trim() : line;
    const match = clean.match(/^([A-Z][A-Z0-9_]{2,})\s*=/);
    if (match) keys.add(match[1]);
  }
  return Array.from(keys).sort();
}

function slug(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase();
}

function parseRunbooks(runbookMd: string, knownServices: string[]): ParsedRunbookSection[] {
  const sections = runbookMd
    .replace(/\r\n/g, '\n')
    .split(/\n(?=##?\s+[^\n]+)/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (sections.length === 0) return [];

  const parsed: ParsedRunbookSection[] = [];
  sections.forEach((sec, idx) => {
    const firstLine = sec.split('\n')[0] ?? '';
    const title = firstLine.replace(/^#+\s*/, '').trim() || `custom-runbook-${idx + 1}`;
    const serviceField = sec.match(/service:\s*([A-Za-z0-9._-]+)/i)?.[1];
    let targetSvc = serviceField ?? '';
    if (!targetSvc) {
      const lower = sec.toLowerCase();
      const matched = knownServices.find((svc) => lower.includes(svc.toLowerCase()));
      targetSvc = matched ?? knownServices[0] ?? 'app';
    }

    const varSet = new Set<string>();
    for (const m of sec.matchAll(/\b([A-Z][A-Z0-9_]{3,})\b/g)) {
      if (!NOISE_UPPER_WORDS.has(m[1])) {
        varSet.add(m[1]);
      }
    }

    const pathSet = new Set<string>();
    for (const m of sec.matchAll(/\b((?:src|app|cmd|pkg|config|services)\/[A-Za-z0-9_./-]+)/g)) {
      pathSet.add(m[1]);
    }

    parsed.push({
      name: `rb-${slug(title) || `runbook-${idx + 1}`}`,
      title,
      service: targetSvc,
      body: sec,
      referencedVars: Array.from(varSet).sort(),
      referencedPaths: Array.from(pathSet).sort(),
    });
  });

  return parsed;
}

function inferTier(serviceName: string, hasDownstream: boolean): string {
  const lower = serviceName.toLowerCase();
  if (lower.includes('gateway') || lower.includes('edge') || lower.includes('proxy') || lower.includes('nginx')) {
    return 'edge';
  }
  if (lower.includes('postgres') || lower.includes('redis') || lower.includes('db') || lower.includes('kafka')) {
    return 'data';
  }
  if (lower.includes('auth') || lower.includes('jwks') || lower.includes('oauth')) {
    return 'security';
  }
  return hasDownstream ? 'platform' : 'commerce';
}

export function compileCustomStackInWasm(
  composeYaml: string,
  envText: string,
  runbookMd: string,
  prevDb?: RelateDb | null,
): ByoCompiledResult {
  const t0 = performance.now();
  if (prevDb) {
    try {
      prevDb.free();
    } catch {
      // ignore previously freed WASM handle
    }
  }

  const composeServices = parseComposeServices(composeYaml);
  const envKeysFromFile = parseEnvFile(envText);
  const activeVarSet = new Set<string>(envKeysFromFile);
  for (const svc of composeServices) {
    for (const ev of svc.envVars) activeVarSet.add(ev);
  }

  const serviceNameSet = new Set<string>(composeServices.map((s) => s.name));
  for (const svc of composeServices) {
    for (const dep of svc.dependsOn) serviceNameSet.add(dep);
  }
  const allServiceNames = Array.from(serviceNameSet).sort();
  if (allServiceNames.length === 0) {
    throw new Error('Could not find any Compose services under `services:`. Add at least one service definition.');
  }

  const runbooks = parseRunbooks(runbookMd, allServiceNames);
  const db = new RelateDb(false);

  try {
    db.begin();
    const downstreamLookup = new Set<string>();
    for (const svc of composeServices) {
      for (const dep of svc.dependsOn) downstreamLookup.add(dep);
    }

    const serviceRows = allServiceNames.map((name) => ({
      name,
      tier: inferTier(name, downstreamLookup.has(name)),
      owner: name.split('-')[0] || 'core',
      body: `Compiled from docker-compose.yml service '${name}'`,
    }));
    db.execute(
      'UNWIND $rows AS row CREATE (s:Service) SET s = row',
      JSON.stringify({ rows: serviceRows }),
    );

    const edgeRows: Array<{ from: string; to: string }> = [];
    for (const svc of composeServices) {
      for (const dep of svc.dependsOn) {
        edgeRows.push({ from: svc.name, to: dep });
      }
    }
    if (edgeRows.length > 0) {
      db.execute(
        'UNWIND $edges AS e MATCH (a:Service {name: e.from}), (b:Service {name: e.to}) MERGE (a)-[:DEPENDS_ON]->(b)',
        JSON.stringify({ edges: edgeRows }),
      );
    }

    const allVarNames = new Set<string>(activeVarSet);
    for (const rb of runbooks) {
      for (const v of rb.referencedVars) allVarNames.add(v);
    }
    const varRows = Array.from(allVarNames)
      .sort()
      .map((name) => ({
        name,
        active_at_head: activeVarSet.has(name),
        breaking: !activeVarSet.has(name),
        replaced_by: '',
        body: activeVarSet.has(name)
          ? 'Present in .env or Compose environment (value redacted)'
          : 'Referenced by Markdown runbook but missing from .env / Compose environment',
      }));
    if (varRows.length > 0) {
      db.execute(
        'UNWIND $vars AS row CREATE (v:ConfigVar) SET v = row',
        JSON.stringify({ vars: varRows }),
      );
    }

    const allPathSet = new Set<string>();
    for (const rb of runbooks) {
      for (const p of rb.referencedPaths) allPathSet.add(p);
    }
    const pathRows = Array.from(allPathSet)
      .sort()
      .map((p) => ({
        name: `cp-${slug(p)}`,
        path: p,
        exists_at_head: true,
        replaced_by: '',
      }));
    if (pathRows.length > 0) {
      db.execute(
        'UNWIND $paths AS row CREATE (p:CodePath) SET p = row',
        JSON.stringify({ paths: pathRows }),
      );
    }

    if (runbooks.length > 0) {
      const rbRows = runbooks.map((rb) => {
        const missing = rb.referencedVars.filter((v) => !activeVarSet.has(v));
        return {
          name: rb.name,
          title: rb.title,
          drift_status: missing.length > 0 ? 'DRIFTED' : 'VERIFIED',
          severity: 'sev2',
          body: rb.body,
          embedding: embedText(`${rb.title} ${rb.body}`),
          service: rb.service,
          vars: rb.referencedVars,
          paths: rb.referencedPaths.map((p) => `cp-${slug(p)}`),
        };
      });

      db.execute(
        `UNWIND $rbs AS row
         CREATE (r:Runbook {
           name: row.name, title: row.title, drift_status: row.drift_status,
           severity: row.severity, body: row.body,
           embedding: vector(row.embedding, 64, FLOAT32)
         })`,
        JSON.stringify({ rbs: rbRows }),
      );

      db.execute(
        `UNWIND $rbs AS row
         MATCH (r:Runbook {name: row.name}), (s:Service {name: row.service})
         MERGE (r)-[:GUARDS]->(s)`,
        JSON.stringify({ rbs: rbRows }),
      );

      for (const rb of rbRows) {
        if (rb.vars.length > 0) {
          db.execute(
            `UNWIND $vars AS vname
             MATCH (r:Runbook {name: $rb}), (v:ConfigVar {name: vname})
             MERGE (r)-[:REFERENCES_VAR]->(v)`,
            JSON.stringify({ rb: rb.name, vars: rb.vars }),
          );
        }
        if (rb.paths.length > 0) {
          db.execute(
            `UNWIND $paths AS pname
             MATCH (r:Runbook {name: $rb}), (p:CodePath {name: pname})
             MERGE (r)-[:REFERENCES_PATH]->(p)`,
            JSON.stringify({ rb: rb.name, paths: rb.paths }),
          );
        }
      }
    }
    db.commit();
  } catch (err) {
    try {
      db.rollback();
    } catch {
      // ignore rollback cleanup
    }
    db.free();
    throw err;
  }

  db.execute('CREATE VECTOR INDEX runbook_embed IF NOT EXISTS FOR (r:Runbook) ON r.embedding WITH [r.drift_status]', null);
  db.execute('CREATE FULLTEXT INDEX runbook_fts IF NOT EXISTS FOR (r:Runbook) ON EACH [r.title, r.body]', null);

  const normalize = (val: unknown): JsonValue => {
    if (typeof val === 'bigint') return Number(val);
    if (Array.isArray(val)) return val.map(normalize);
    if (val && typeof val === 'object') {
      return Object.fromEntries(Object.entries(val as Record<string, unknown>).map(([k, v]) => [k, normalize(v)]));
    }
    return val as JsonValue;
  };

  const query = (cypher: string): { rows: Array<Record<string, JsonValue>>; columns: string[]; elapsedMs: number; error: string | null } => {
    const raw = db.execute(cypher, null);
    const env = parseEnvelope(raw);
    return {
      rows: (env.rows ?? []).map((r) => normalize(r) as Record<string, JsonValue>),
      columns: env.columns ?? [],
      elapsedMs: env.error === null ? Number(env.elapsed_ms ?? 0) : 0,
      error: env.error,
    };
  };

  const svcSummary = query(
    `MATCH (s:Service)
     OPTIONAL MATCH (caller:Service)-[:DEPENDS_ON]->{1,5}(s)
     WHERE caller.name <> s.name
     OPTIONAL MATCH (rb:Runbook)-[:GUARDS]->(s)
     RETURN s.name AS name, s.tier AS tier, s.owner AS owner,
            count(DISTINCT caller) AS downstream_dependents,
            count(DISTINCT rb) AS runbook_count
     ORDER BY downstream_dependents DESC, name ASC`,
  );

  const services: ByoServiceNode[] = svcSummary.rows.map((r) => ({
    name: String(r.name),
    tier: String(r.tier),
    owner: String(r.owner),
    downstreamDependents: Number(r.downstream_dependents ?? 0),
    runbookCount: Number(r.runbook_count ?? 0),
  }));

  const edgesRes = query(
    'MATCH (a:Service)-[:DEPENDS_ON]->(b:Service) RETURN a.name AS from_svc, b.name AS to_svc ORDER BY from_svc, to_svc',
  );
  const edges = edgesRes.rows.map((r) => ({
    from: String(r.from_svc),
    to: String(r.to_svc),
  }));

  const driftRes = query(
    `MATCH (r:Runbook)-[:GUARDS]->(s:Service)
     MATCH (r)-[:REFERENCES_VAR]->(v:ConfigVar)
     WHERE v.active_at_head = false
     RETURN r.name AS runbook, s.name AS service, v.name AS missing_var
     ORDER BY runbook, missing_var`,
  );
  const driftFindings: ByoDriftFinding[] = driftRes.rows.map((r) => ({
    runbook: String(r.runbook),
    service: String(r.service),
    missingVar: String(r.missing_var),
  }));

  const countsRes = query('MATCH (n) RETURN count(n) AS node_count');
  const nodeCount = Number(countsRes.rows[0]?.node_count ?? 0);

  return {
    db,
    services,
    edges,
    envKeys: Array.from(activeVarSet).sort(),
    spofServices: services.filter((s) => s.downstreamDependents > 0),
    driftFindings,
    unguardedServices: services.filter((s) => s.runbookCount === 0).map((s) => s.name),
    nodeCount,
    edgeCount: edges.length,
    elapsedMs: Number((performance.now() - t0).toFixed(2)),
    runCustomCypher: query,
  };
}

export interface ByoStackTemplate {
  id: string;
  label: string;
  workspaceName: string;
  description: string;
  composeYaml: string;
  envText: string;
  runbookMd: string;
}

export const BYO_STACK_TEMPLATES: ByoStackTemplate[] = [
  {
    id: 'northstar-micro',
    label: 'Microservices (Node + Pg + Redis)',
    workspaceName: 'Acme Commerce Stack',
    description: '6-service Docker Compose topology with edge proxy, checkout, billing, and Redis/Postgres dependencies.',
    composeYaml: `services:
  edge-proxy:
    image: nginx:1.27
    depends_on:
      - checkout-api
      - auth-gateway
  checkout-api:
    image: ghcr.io/acme-ops/checkout:2.4.1
    depends_on:
      postgres-primary:
        condition: service_healthy
      redis-session:
        condition: service_started
  billing-worker:
    image: ghcr.io/acme-ops/billing:1.8.0
    depends_on:
      - postgres-primary
      - redis-session
  auth-gateway:
    image: ghcr.io/acme-ops/auth:3.1.0
    depends_on:
      - redis-session
  postgres-primary:
    image: postgres:16
  redis-session:
    image: redis:7.2`,
    envText: `CHECKOUT_POOL_SIZE=64
DATABASE_URL=postgres://redacted:redacted@postgres-primary:5432/prod
REDIS_URL=redis://redis-session:6379
STRIPE_WEBHOOK_SECRET_V2=whsec_redacted`,
    runbookMd: `# Checkout API DB Pool & Webhook Recovery
service: checkout-api
1. Check active CHECKOUT_POOL_SIZE and DATABASE_URL pool pressure in src/checkout/webhook_verifier.ts.
\`\`\`bash
kubectl -n prod get deploy/checkout-api -o jsonpath='{.spec.template.spec.containers[0].env}'
\`\`\`
2. Rotate stale STRIPE_WEBHOOK_LEGACY_SECRET references if signature validation fails.

# Billing Worker Retry Queue Drain
service: billing-worker
1. Inspect REDIS_URL queue lag in src/billing/retry_worker.ts and verify DATABASE_URL connectivity.
\`\`\`bash
kubectl -n prod logs deploy/billing-worker --since=15m | tail -n 50
\`\`\`

# Session Redis Connection Saturation
service: redis-session
1. Inspect client connection count and memory fragmentation against REDIS_URL.`,
  },
  {
    id: 'saas-nextjs',
    label: 'SaaS Web (Next.js + Stripe + Postgres)',
    workspaceName: 'Pulse SaaS Prod',
    description: 'Full-stack SaaS web edge, webhook queue worker, Postgres database, and Upstash session store.',
    composeYaml: `services:
  vercel-edge:
    image: node:22-alpine
    depends_on:
      - nextjs-web
  nextjs-web:
    image: ghcr.io/pulse-app/web:4.2.0
    depends_on:
      - supabase-postgres
      - upstash-redis
  stripe-webhook-worker:
    image: ghcr.io/pulse-app/workers:1.9.0
    depends_on:
      - supabase-postgres
      - upstash-redis
  supabase-postgres:
    image: postgres:16
  upstash-redis:
    image: redis:7.2`,
    envText: `DATABASE_POOL_URL=postgres://redacted@supabase-postgres:5432/app
REDIS_TLS_URL=rediss://upstash-redis:6379
STRIPE_SIGNING_SECRET_LIVE=whsec_redacted`,
    runbookMd: `# Stripe Webhook Worker Verification
service: stripe-webhook-worker
1. Confirm STRIPE_SIGNING_SECRET_LEGACY matches active endpoint configuration and inspect DATABASE_POOL_URL.
\`\`\`bash
kubectl -n prod rollout status deploy/stripe-webhook-worker --timeout=60s
\`\`\`

# Supabase Postgres Connection Cap
service: supabase-postgres
1. Inspect idle-in-transaction connections using DATABASE_POOL_URL.`,
  },
  {
    id: 'ai-agent-stack',
    label: 'AI Agent API + Queue + Vector DB',
    workspaceName: 'VectorFlow Agent Prod',
    description: 'Agent orchestration API, background worker pool, pgvector memory store, and Redis task queue.',
    composeYaml: `services:
  api-gateway:
    image: envoyproxy/envoy:v1.31
    depends_on:
      - orchestrator-svc
  orchestrator-svc:
    image: ghcr.io/vectorflow/orchestrator:3.0.1
    depends_on:
      - pgvector-db
      - redis-queue
  worker-pool:
    image: ghcr.io/vectorflow/worker:3.0.1
    depends_on:
      - pgvector-db
      - redis-queue
  pgvector-db:
    image: pgvector/pgvector:pg16
  redis-queue:
    image: redis:7.2`,
    envText: `VECTOR_DB_DSN=postgres://redacted@pgvector-db:5432/vectors
QUEUE_BROKER_URL=redis://redis-queue:6379
MODEL_ROUTER_ENDPOINT_V2=https://models.internal/v2`,
    runbookMd: `# Orchestrator Model Routing Timeout
service: orchestrator-svc
1. Validate VECTOR_DB_DSN and confirm MODEL_ROUTER_ENDPOINT_LEGACY was upgraded in src/orchestrator/router.ts.
\`\`\`bash
kubectl -n prod logs deploy/orchestrator-svc --since=10m | tail -n 60
\`\`\`

# Worker Pool Queue Backpressure
service: worker-pool
1. Inspect queue depth on QUEUE_BROKER_URL and worker concurrency limits.`,
  },
];

function findReplacementVar(missingVar: string, activeVars: string[]): string {
  const stem = missingVar.replace(/_?(LEGACY|V1|OLD)(_SECRET)?$/i, '').split('_')[0];
  const candidate = activeVars.find((v) => stem && v.startsWith(stem) && v !== missingVar);
  return candidate ?? `${missingVar.replace(/_?LEGACY/i, '')}_V2`;
}

/**
 * Compiles user-supplied docker-compose.yml, redacted .env, and Markdown runbooks into a complete
 * SeedBundle so every Studio job (Incidents, Deploy Checks, Runbooks, Service Map) works natively.
 */
export function buildSeedFromCustomStack(
  workspaceName: string,
  composeYaml: string,
  envText: string,
  runbookMd: string,
): SeedBundle {
  const composeServices = parseComposeServices(composeYaml);
  const envKeysFromFile = parseEnvFile(envText);
  const activeVarSet = new Set<string>(envKeysFromFile);
  for (const svc of composeServices) {
    for (const ev of svc.envVars) activeVarSet.add(ev);
  }
  const activeVarsList = Array.from(activeVarSet).sort();

  const serviceNameSet = new Set<string>(composeServices.map((s) => s.name));
  for (const svc of composeServices) {
    for (const dep of svc.dependsOn) serviceNameSet.add(dep);
  }
  const allServiceNames = Array.from(serviceNameSet).sort();
  if (allServiceNames.length === 0) {
    throw new Error('Could not find any Compose services under `services:`. Add at least one service definition.');
  }

  const runbooks = parseRunbooks(runbookMd, allServiceNames);
  const downstreamCounts = new Map<string, number>();
  const depsEdges: Array<{ from: string; to: string }> = [];
  for (const svc of composeServices) {
    for (const dep of svc.dependsOn) {
      depsEdges.push({ from: svc.name, to: dep });
      downstreamCounts.set(dep, (downstreamCounts.get(dep) ?? 0) + 1);
    }
  }

  const serviceNodes = allServiceNames.map((name) => ({
    name,
    tier: inferTier(name, (downstreamCounts.get(name) ?? 0) > 0),
    owner: name.split('-')[0] || 'core',
    body: `Service '${name}' in ${workspaceName}`,
  }));

  const sortedByBlast = [...allServiceNames].sort(
    (a, b) => (downstreamCounts.get(b) ?? 0) - (downstreamCounts.get(a) ?? 0) || a.localeCompare(b),
  );
  const rootService = sortedByBlast[0];
  const downstreamOfRoot = Array.from(
    new Set(depsEdges.filter((e) => e.to === rootService).map((e) => e.from)),
  );
  const secondOrder = Array.from(
    new Set(
      depsEdges
        .filter((e) => downstreamOfRoot.includes(e.to) && e.from !== rootService)
        .map((e) => e.from),
    ),
  );
  const impactedServices = Array.from(new Set([rootService, ...downstreamOfRoot, ...secondOrder])).slice(0, 6);

  const allVarNames = new Set<string>(activeVarSet);
  for (const rb of runbooks) {
    for (const v of rb.referencedVars) allVarNames.add(v);
  }

  const missingVarReplacements = new Map<string, string>();
  const configVarNodes = Array.from(allVarNames)
    .sort()
    .map((name) => {
      const isActive = activeVarSet.has(name);
      const replacedBy = isActive ? '' : findReplacementVar(name, activeVarsList);
      if (!isActive) missingVarReplacements.set(name, replacedBy);
      return {
        name,
        active_at_head: isActive,
        breaking: !isActive,
        replaced_by: replacedBy,
        body: isActive
          ? 'Present in .env or Compose environment'
          : 'Referenced by Markdown runbook but missing from .env',
      };
    });

  // Ensure replacement targets also exist as active ConfigVars
  for (const repl of missingVarReplacements.values()) {
    if (!allVarNames.has(repl)) {
      allVarNames.add(repl);
      configVarNodes.push({
        name: repl,
        active_at_head: true,
        breaking: false,
        replaced_by: '',
        body: 'Suggested active replacement variable',
      });
    }
  }

  const allPathSet = new Set<string>();
  for (const rb of runbooks) {
    for (const p of rb.referencedPaths) allPathSet.add(p);
  }
  const codePathNodes = Array.from(allPathSet)
    .sort()
    .map((p) => ({
      name: `cp-${slug(p)}`,
      path: p,
      exists_at_head: true,
      replaced_by: '',
    }));

  const rootEpoch = 1796740000;
  const runbookNodes = runbooks.map((rb, idx) => {
    const missing = rb.referencedVars.filter((v) => !activeVarSet.has(v));
    const isDrifted = missing.length > 0;
    return {
      name: rb.name,
      title: rb.title,
      drift_status: isDrifted ? 'DRIFTED' : 'VERIFIED',
      severity: idx === 0 ? 'high' : 'medium',
      body: rb.body,
      last_verified_epoch: isDrifted ? rootEpoch - 86400 : rootEpoch + 600,
      embedding: embedText(`${rb.title} ${rb.body}`),
    };
  });

  // Synthesize root commit + historical commits + sample alerts for the custom workspace
  const firstDriftedVar = Array.from(missingVarReplacements.keys())[0];
  const rootCommitSha = 'b4c91e2';
  const commitNodes = [
    {
      name: `commit-${rootCommitSha}`,
      sha: rootCommitSha,
      author: 'platform-eng',
      epoch: rootEpoch,
      message: `deploy(${rootService}): tune connection cap & timeout ceiling on ${workspaceName}`,
    },
    ...(allServiceNames[1]
      ? [
          {
            name: 'commit-a18f3d0',
            sha: 'a18f3d0',
            author: 'product-eng',
            epoch: rootEpoch - 5400,
            message: `chore(${allServiceNames[1]}): update request retry backoff defaults`,
          },
        ]
      : []),
  ];

  const stormWindow = 'custom-storm-01';
  const alertNodes = impactedServices.map((svc, idx) => ({
    name: `alert-custom-${idx + 1}`,
    window_id: stormWindow,
    fingerprint: `fp-${svc}-${idx + 1}`,
    symptom:
      idx === 0
        ? `${rootService}: connection pool exhausted / health probe timeout`
        : `${svc}: upstream timeout calling ${rootService} (HTTP 504)`,
    severity: 'critical',
    source: 'alertmanager',
    occurrence_count: Math.max(12, 140 - idx * 28),
    epoch: rootEpoch + 90 + idx * 18,
  }));

  const incidentNodes = [
    {
      name: 'inc-custom-001',
      title: `${rootService} saturation cascading into ${downstreamOfRoot[0] ?? 'downstream callers'}`,
      severity: 'sev1',
      mttr_minutes: 18,
      body: `${rootService} exhausted connection capacity affecting ${impactedServices.join(', ')}`,
      embedding: embedText(`${rootService} saturation timeout pool exhausted ${workspaceName}`),
    },
  ];

  const edges: SeedBundle['edges'] = [
    ...depsEdges.map((e) => ({
      from_label: 'Service',
      from_name: e.from,
      rel_type: 'DEPENDS_ON',
      to_label: 'Service',
      to_name: e.to,
      props: {},
    })),
    {
      from_label: 'Commit',
      from_name: `commit-${rootCommitSha}`,
      rel_type: 'DEPLOYED_TO',
      to_label: 'Service',
      to_name: rootService,
      props: {},
    },
    ...(allServiceNames[1]
      ? [
          {
            from_label: 'Commit',
            from_name: 'commit-a18f3d0',
            rel_type: 'DEPLOYED_TO',
            to_label: 'Service',
            to_name: allServiceNames[1],
            props: {},
          },
        ]
      : []),
    ...(firstDriftedVar
      ? [
          {
            from_label: 'Commit',
            from_name: `commit-${rootCommitSha}`,
            rel_type: 'CHANGED_VAR',
            to_label: 'ConfigVar',
            to_name: firstDriftedVar,
            props: { new_name: missingVarReplacements.get(firstDriftedVar) ?? '' },
          },
        ]
      : []),
    ...runbooks.map((rb) => ({
      from_label: 'Runbook',
      from_name: rb.name,
      rel_type: 'GUARDS',
      to_label: 'Service',
      to_name: rb.service,
      props: {},
    })),
    ...runbooks.flatMap((rb) =>
      rb.referencedVars.map((v) => ({
        from_label: 'Runbook',
        from_name: rb.name,
        rel_type: 'REFERENCES_VAR',
        to_label: 'ConfigVar',
        to_name: v,
        props: {},
      })),
    ),
    ...runbooks.flatMap((rb) =>
      rb.referencedPaths.map((p) => ({
        from_label: 'Runbook',
        from_name: rb.name,
        rel_type: 'REFERENCES_PATH',
        to_label: 'CodePath',
        to_name: `cp-${slug(p)}`,
        props: {},
      })),
    ),
    ...alertNodes.map((a, idx) => ({
      from_label: 'Alert',
      from_name: a.name,
      rel_type: 'FIRED_ON',
      to_label: 'Service',
      to_name: impactedServices[idx],
      props: {},
    })),
    ...impactedServices.slice(0, 3).map((svc) => ({
      from_label: 'Incident',
      from_name: 'inc-custom-001',
      rel_type: 'IMPACTED_SERVICE',
      to_label: 'Service',
      to_name: svc,
      props: {},
    })),
    {
      from_label: 'Incident',
      from_name: 'inc-custom-001',
      rel_type: 'CAUSED_BY',
      to_label: 'Commit',
      to_name: `commit-${rootCommitSha}`,
      props: {},
    },
    ...(runbookNodes[0]
      ? [
          {
            from_label: 'Incident',
            from_name: 'inc-custom-001',
            rel_type: 'RESOLVED_WITH',
            to_label: 'Runbook',
            to_name: runbookNodes[0].name,
            props: {},
          },
        ]
      : []),
  ];

  const verifiedRb = runbookNodes.find((r) => r.drift_status === 'VERIFIED')?.name ?? runbookNodes[0]?.name ?? '';
  const driftedRb = runbookNodes.find((r) => r.drift_status === 'DRIFTED')?.name ?? '';

  return {
    meta: {
      generated_by: `custom-stack:${workspaceName}`,
      embedding_dim: 64,
      node_counts: [
        { label: 'Service', cnt: serviceNodes.length },
        { label: 'Runbook', cnt: runbookNodes.length },
        { label: 'Commit', cnt: commitNodes.length },
        { label: 'Alert', cnt: alertNodes.length },
      ],
      rel_counts: [{ rel: 'DEPENDS_ON', cnt: depsEdges.length }],
    },
    nodes: {
      Service: serviceNodes,
      ConfigVar: configVarNodes,
      CodePath: codePathNodes,
      Runbook: runbookNodes,
      Commit: commitNodes,
      Alert: alertNodes,
      Incident: incidentNodes,
    },
    edges,
    storms: [
      {
        window_id: stormWindow,
        title: `${rootService} Cascade Across ${Math.max(1, impactedServices.length - 1)} Caller(s)`,
        root_service: rootService,
        root_commit: rootCommitSha,
        verified_runbook: verifiedRb,
        trap_drifted: driftedRb,
      },
    ],
    sample_payloads: {
      alertmanager_custom_storm: {
        status: 'firing',
        alerts: [
          {
            labels: {
              alertname: 'UpstreamPoolSaturation',
              service: impactedServices[1] ?? rootService,
              severity: 'critical',
            },
            annotations: {
              summary: `504 upstream timeout reaching ${rootService}`,
            },
          },
        ],
      },
    },
  };
}
