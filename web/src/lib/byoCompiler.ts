import { RelateDb } from '@relate/relate-wasm';
import { parseEnvelope, type JsonValue } from '@relate/relate-wasm/envelope.js';
import { embedText } from './embeddings';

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
      owner: `${name.split('-')[0] || 'core'}-team`,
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
