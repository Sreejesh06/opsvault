import initWasm, { RelateDb } from '@relate/relate-wasm';
import { parseEnvelope, type Envelope, type JsonValue } from '@relate/relate-wasm/envelope.js';
import { embedText } from './embeddings';

export { embedText };

export interface SeedBundle {
  meta: {
    generated_by: string;
    embedding_dim: number;
    node_counts: Array<{ label: string; cnt: number }>;
    rel_counts: Array<{ rel: string; cnt: number }>;
  };
  nodes: Record<string, Array<Record<string, unknown>>>;
  edges: Array<{
    from_label: string;
    from_name: string;
    rel_type: string;
    to_label: string;
    to_name: string;
    props: Record<string, unknown>;
  }>;
  storms: Array<{
    window_id: string;
    title: string;
    root_service: string;
    root_commit: string;
    verified_runbook: string;
    trap_drifted: string;
  }>;
  sample_payloads?: Record<string, unknown>;
}

export interface PlanOperatorNode {
  operator: string;
  details?: string;
  identifiers?: string[];
  actual?: {
    rows?: number;
    time_ms?: number;
    total_time_ms?: number;
    db_hits?: number;
    memory_bytes?: number;
    neighbor_walks?: number;
  } | null;
  children?: PlanOperatorNode[];
}

export interface RelatePlan {
  schema?: string;
  profiled?: boolean;
  statement?: string;
  root?: PlanOperatorNode;
}

export interface QueryResponse {
  rows: Array<Record<string, JsonValue>>;
  columns: string[];
  queryType: string;
  elapsedMs: number;
  parseMs: number;
  planMs: number;
  executeMs: number;
  plan: RelatePlan | null;
  error: string | null;
}

export interface CascadeWaveHop {
  hop: number;
  services: string[];
}

export interface StormTriageResult {
  windowId: string;
  title: string;
  alertedServices: string[];
  totalAlerts: number;
  rootService: string;
  rootOwnerTeam: string;
  teamsAlerted: string[];
  teamsSparedWakeup: number;
  orderedCascadeWave: CascadeWaveHop[];
  commitSha: string;
  commitAuthor: string;
  commitMessage: string;
  explainedServices: string[];
  stormCoverage: number;
  recommendedRunbook: {
    runbook: string;
    title: string;
    vecScore: number;
    topoBonus: number;
    combinedScore: number;
  } | null;
  naiveRagTrap: {
    runbook: string;
    title: string;
    vecScore: number;
    driftStatus: string;
    service: string;
  } | null;
  causalCypher: string;
  searchCypher: string;
  elapsedMs: number;
}

export interface PreflightBrokenRunbook {
  runbook: string;
  title: string;
  service: string;
  driftKind: string;
  targetSymbol: string;
  suggestedReplacement: string;
  hopDistance: number;
}

export interface PreflightDownstreamService {
  service: string;
  tier: string;
  owner: string;
  hopDistance: number;
  runbookCount: number;
}

export interface PreflightDejavuMatch {
  incident: string;
  title: string;
  severity: string;
  mttrMinutes: number;
  similarityScore: number;
  impactedServices: string[];
  sharedBlastServices: string[];
  commitSha: string;
  resolvedRunbook: string;
}

export interface PreflightWasmResult {
  service: string;
  serviceTier: string;
  serviceOwner: string;
  oldVar: string;
  newVar: string;
  deletePath: string;
  summary: string;
  verdict: 'BLOCK_DRIFT_AND_HIGH_BLAST' | 'WARN_RUNBOOK_DRIFT' | 'WARN_HIGH_BLAST_RADIUS' | 'SAFE_TO_DEPLOY';
  verdictReason: string;
  rolledBack: boolean;
  syntheticCommitCleaned: boolean;
  downstreamServices: PreflightDownstreamService[];
  edgeExposed: string[];
  blindSpotServices: string[];
  impactedTeams: string[];
  collateralTeamsSpared: string[];
  newlyBrokenRunbooks: PreflightBrokenRunbook[];
  historicalDejavu: PreflightDejavuMatch[];
  preflightCypher: string;
  elapsedMs: number;
}

export interface ServiceDetail {
  name: string;
  tier: string;
  owner: string;
  upstreamDeps: string[];
  downstreamCallers: string[];
  recentCommits: Array<{ sha: string; author: string; message: string }>;
  activeAlerts: Array<{ window_id: string; symptom: string; occurrence_count: number }>;
  runbooks: Array<{ name: string; title: string; drift_status: string }>;
}

export interface HealPreview {
  runbook: string;
  service: string;
  beforeBrokenRefs: number;
  duringTxBrokenRefs: number;
  afterTxBrokenRefs?: number;
  varReplacements: Array<{ oldVar: string; newVar: string }>;
  pathReplacements: Array<{ oldId: string; oldPath: string; newPath: string }>;
  unifiedDiff: string;
  healedBody: string;
}

export interface IngestResult {
  format: 'sentry' | 'alertmanager' | 'pagerduty' | 'otlp';
  scrubbedRedactions: number;
  scrubbedPreview: string;
  rootService: string;
  commitSha: string;
  commitMessage: string;
  attributionVia: string;
  matchedFrames: Array<{ code_path: string; commit_sha: string; service: string }>;
  alertedServices: string[];
  recommendedRunbook: {
    runbook: string;
    title: string;
    combinedScore: number;
  } | null;
  elapsedMs: number;
}

export interface ParsedRunbookStep {
  id: string;
  phase: 'Check' | 'Fix';
  label: string;
  command?: string;
}

/**
 * Extracts checkable diagnostic and mitigation steps plus copy-ready bash commands
 * from any Markdown runbook body so responders can execute steps in-place.
 */
export function parseRunbookSteps(markdownBody: string): ParsedRunbookStep[] {
  const lines = markdownBody.replace(/\r\n/g, '\n').split('\n');
  const steps: ParsedRunbookStep[] = [];
  let currentPhase: 'Check' | 'Fix' = 'Check';
  let pendingStepIdx: number | null = null;
  let inFence = false;
  let fenceLines: string[] = [];

  for (const raw of lines) {
    const trimmed = raw.trim();
    if (trimmed.startsWith('## ')) {
      const lowerH = trimmed.toLowerCase();
      currentPhase =
        lowerH.includes('mitigation') || lowerH.includes('rollback') || lowerH.includes('remediat')
          ? 'Fix'
          : 'Check';
      pendingStepIdx = null;
      continue;
    }

    if (trimmed.startsWith('```')) {
      if (!inFence) {
        inFence = true;
        fenceLines = [];
      } else {
        inFence = false;
        const cmd = fenceLines.join('\n').trim();
        if (cmd && pendingStepIdx !== null && steps[pendingStepIdx] && !steps[pendingStepIdx].command) {
          steps[pendingStepIdx].command = cmd;
        }
        fenceLines = [];
      }
      continue;
    }

    if (inFence) {
      fenceLines.push(raw.trimEnd());
      continue;
    }

    const numbered = trimmed.match(/^\d+\.\s+(?:\*\*\[[^\]]+\]\*\*\s*)?(.+)$/);
    if (numbered) {
      const cleanLabel = numbered[1]
        .replace(/`/g, '')
        .replace(/\*\*/g, '')
        .replace(/:$/, '')
        .trim();
      pendingStepIdx = steps.length;
      steps.push({
        id: `step-${steps.length + 1}`,
        phase: currentPhase,
        label: cleanLabel,
      });
    }
  }

  if (steps.length === 0) {
    const bullets = lines
      .map((l) => l.trim())
      .filter((l) => l.startsWith('- ') || l.startsWith('* '))
      .slice(0, 4);
    bullets.forEach((b, idx) => {
      steps.push({
        id: `step-${idx + 1}`,
        phase: idx === bullets.length - 1 ? 'Fix' : 'Check',
        label: b.replace(/^[-*]\s+/, '').replace(/`/g, '').trim(),
      });
    });
  }

  return steps.slice(0, 6);
}

const SCRUB_RULES: Array<[RegExp, string]> = [
  [/\b(?:postgres(?:ql)?|mysql|redis|rediss|mongodb(?:\+srv)?):\/\/[^/\s:@]+:[^@\s]+@[^\s"'`]+/gi, '[REDACTED_DSN]'],
  [/Bearer\s+(?=[A-Za-z0-9\-._~+/]*[0-9._~+/=-])[A-Za-z0-9\-._~+/]{12,}=*/gi, 'Bearer [REDACTED_TOKEN]'],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, '[REDACTED_JWT]'],
  [/\b(?:sk-|ghp_|AKIA)[A-Za-z0-9_-]{12,}\b/g, '[REDACTED_KEY]'],
  [/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[REDACTED_EMAIL]'],
];

export function scrubTextBrowser(input: string): { cleaned: string; count: number } {
  let cleaned = input;
  let count = 0;
  for (const [pattern, replacement] of SCRUB_RULES) {
    const matches = cleaned.match(pattern);
    if (matches) {
      count += matches.length;
      cleaned = cleaned.replace(pattern, replacement);
    }
  }
  return { cleaned, count };
}

function toJsonSafe(val: unknown): unknown {
  if (typeof val === 'bigint') return Number(val);
  if (Array.isArray(val)) return val.map(toJsonSafe);
  if (val && typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = toJsonSafe(v);
    }
    return out;
  }
  return val;
}

function slug(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase();
}

export class BrowserOpsVault {
  readonly db: RelateDb;
  readonly seed: SeedBundle;
  readonly bootMs: number;

  private constructor(db: RelateDb, seed: SeedBundle, bootMs: number) {
    this.db = db;
    this.seed = seed;
    this.bootMs = bootMs;
  }

  static loadSeedIntoDb(db: RelateDb, seed: SeedBundle): void {
    const rangeIndexes = [
      'CREATE RANGE INDEX idx_service_name IF NOT EXISTS FOR (n:Service) ON (n.name)',
      'CREATE RANGE INDEX idx_runbook_name IF NOT EXISTS FOR (n:Runbook) ON (n.name)',
      'CREATE RANGE INDEX idx_commit_name IF NOT EXISTS FOR (n:Commit) ON (n.name)',
      'CREATE RANGE INDEX idx_codepath_name IF NOT EXISTS FOR (n:CodePath) ON (n.name)',
      'CREATE RANGE INDEX idx_configvar_name IF NOT EXISTS FOR (n:ConfigVar) ON (n.name)',
      'CREATE RANGE INDEX idx_incident_name IF NOT EXISTS FOR (n:Incident) ON (n.name)',
      'CREATE RANGE INDEX idx_alert_window IF NOT EXISTS FOR (n:Alert) ON (n.window_id)',
    ];
    for (const stmt of rangeIndexes) {
      db.execute(stmt, null);
    }

    db.begin();
    try {
      for (const [label, items] of Object.entries(seed.nodes)) {
        if (!items.length) continue;
        if (label === 'Runbook' || label === 'Incident') {
          const withVec = items.map((item) => ({
            ...item,
            embedding: item.embedding ?? embedText(`${String(item.title ?? '')} ${String(item.body ?? '')}`),
          }));
          db.execute(
            `UNWIND $items AS row CREATE (n:${label}) SET n = row, n.embedding = vector(row.embedding, 64, FLOAT32)`,
            JSON.stringify({ items: withVec }),
          );
        } else {
          db.execute(
            `UNWIND $items AS row CREATE (n:${label}) SET n = row`,
            JSON.stringify({ items }),
          );
        }
      }

      const grouped = new Map<string, Array<{ from_name: string; to_name: string; props: Record<string, unknown> }>>();
      for (const edge of seed.edges) {
        const key = `${edge.from_label}|${edge.rel_type}|${edge.to_label}`;
        const list = grouped.get(key) ?? [];
        list.push({ from_name: edge.from_name, to_name: edge.to_name, props: edge.props ?? {} });
        grouped.set(key, list);
      }
      for (const [key, batch] of grouped.entries()) {
        const [fl, rt, tl] = key.split('|');
        db.execute(
          `UNWIND $batch AS e MATCH (a:${fl} {name: e.from_name}), (b:${tl} {name: e.to_name}) CREATE (a)-[r:${rt}]->(b) SET r = e.props`,
          JSON.stringify({ batch }),
        );
      }
      db.commit();
    } catch (err) {
      try {
        db.rollback();
      } catch {
        // ignore rollback cleanup
      }
      throw err;
    }

    db.execute('CREATE VECTOR INDEX runbook_embed IF NOT EXISTS FOR (r:Runbook) ON r.embedding WITH [r.drift_status, r.severity]', null);
    db.execute('CREATE VECTOR INDEX incident_embed IF NOT EXISTS FOR (i:Incident) ON i.embedding WITH [i.severity]', null);
    db.execute('CREATE FULLTEXT INDEX runbook_fts IF NOT EXISTS FOR (r:Runbook) ON EACH [r.title, r.body]', null);
  }

  static async create(): Promise<BrowserOpsVault> {
    const [, resp] = await Promise.all([initWasm(), fetch('./opsvault-seed.json')]);
    if (!resp.ok) {
      throw new Error(`Failed to fetch opsvault-seed.json (${resp.status})`);
    }
    const seed = (await resp.json()) as SeedBundle;
    const tEngine = performance.now();
    const db = new RelateDb(false);
    BrowserOpsVault.loadSeedIntoDb(db, seed);
    return new BrowserOpsVault(db, seed, Math.round(performance.now() - tEngine));
  }

  static fromSeedInTest(db: RelateDb, seed: SeedBundle): BrowserOpsVault {
    const t0 = performance.now();
    BrowserOpsVault.loadSeedIntoDb(db, seed);
    return new BrowserOpsVault(db, seed, Math.round(performance.now() - t0));
  }

  /**
   * Builds a complete in-browser BrowserOpsVault from any custom or template SeedBundle.
   */
  static fromCustomSeed(seed: SeedBundle): BrowserOpsVault {
    const t0 = performance.now();
    const db = new RelateDb(false);
    BrowserOpsVault.loadSeedIntoDb(db, seed);
    return new BrowserOpsVault(db, seed, Math.round(performance.now() - t0));
  }

  classify(cypher: string, params?: Record<string, unknown>): { queryType: string; error: string | null } {
    const raw = this.db.classify(cypher, params ? JSON.stringify(params) : null);
    const parsed = parseEnvelope(raw) as Envelope & { queryType?: string };
    return {
      queryType: String(parsed.queryType ?? 'unknown'),
      error: parsed.error,
    };
  }

  runQuery(cypher: string, params?: Record<string, unknown>, enforceReadOnly = true): QueryResponse {
    const cls = this.classify(cypher, params);
    if (cls.error) {
      return {
        rows: [],
        columns: [],
        queryType: cls.queryType,
        elapsedMs: 0,
        parseMs: 0,
        planMs: 0,
        executeMs: 0,
        plan: null,
        error: cls.error,
      };
    }
    if (enforceReadOnly && cls.queryType !== 'r') {
      return {
        rows: [],
        columns: [],
        queryType: cls.queryType,
        elapsedMs: 0,
        parseMs: 0,
        planMs: 0,
        executeMs: 0,
        plan: null,
        error: `Blocked by Relate planner gate (db.classify -> queryType='${cls.queryType}', read-only required).`,
      };
    }
    const raw = this.db.execute(
      cypher,
      params ? JSON.stringify(params) : null,
      enforceReadOnly ? { readOnly: true } : undefined,
    );
    const env = parseEnvelope(raw);
    const isOk = env.error === null;
    return {
      rows: (env.rows ?? []).map((r) => toJsonSafe(r) as Record<string, JsonValue>),
      columns: env.columns ?? [],
      queryType: cls.queryType,
      elapsedMs: isOk ? Number(env.elapsed_ms ?? 0) : 0,
      parseMs: isOk ? Number(env.parse_ms ?? 0) : 0,
      planMs: isOk ? Number(env.plan_ms ?? 0) : 0,
      executeMs: isOk ? Number(env.execute_ms ?? 0) : 0,
      plan: isOk ? ((toJsonSafe(env.plan) as RelatePlan) ?? null) : null,
      error: env.error,
    };
  }

  inspectService(serviceName: string): ServiceDetail {
    const svcRes = this.runQuery(
      'MATCH (s:Service {name: $name}) RETURN s.name AS name, s.tier AS tier, s.owner AS owner',
      { name: serviceName },
    );
    const upRes = this.runQuery(
      'MATCH (:Service {name: $name})-[:DEPENDS_ON]->(u:Service) RETURN u.name AS name ORDER BY name',
      { name: serviceName },
    );
    const downRes = this.runQuery(
      'MATCH (d:Service)-[:DEPENDS_ON]->(:Service {name: $name}) RETURN d.name AS name ORDER BY name',
      { name: serviceName },
    );
    const commitRes = this.runQuery(
      'MATCH (c:Commit)-[:DEPLOYED_TO]->(:Service {name: $name}) RETURN c.sha AS sha, c.author AS author, c.message AS message ORDER BY c.epoch DESC LIMIT 4',
      { name: serviceName },
    );
    const alertRes = this.runQuery(
      'MATCH (a:Alert)-[:FIRED_ON]->(:Service {name: $name}) RETURN a.window_id AS window_id, a.symptom AS symptom, coalesce(a.occurrence_count, 1) AS occurrence_count ORDER BY a.epoch DESC LIMIT 5',
      { name: serviceName },
    );
    const rbRes = this.runQuery(
      'MATCH (r:Runbook)-[:GUARDS]->(:Service {name: $name}) RETURN r.name AS name, r.title AS title, r.drift_status AS drift_status ORDER BY r.drift_status ASC, r.name ASC',
      { name: serviceName },
    );

    const svc = svcRes.rows[0] ?? {};
    return {
      name: String(svc.name ?? serviceName),
      tier: String(svc.tier ?? ''),
      owner: String(svc.owner ?? ''),
      upstreamDeps: upRes.rows.map((r) => String(r.name)),
      downstreamCallers: downRes.rows.map((r) => String(r.name)),
      recentCommits: commitRes.rows.map((r) => ({
        sha: String(r.sha),
        author: String(r.author),
        message: String(r.message),
      })),
      activeAlerts: alertRes.rows.map((r) => ({
        window_id: String(r.window_id),
        symptom: String(r.symptom),
        occurrence_count: Number(r.occurrence_count),
      })),
      runbooks: rbRes.rows.map((r) => ({
        name: String(r.name),
        title: String(r.title),
        drift_status: String(r.drift_status),
      })),
    };
  }

  triageStorm(windowId: string): StormTriageResult {
    const t0 = performance.now();
    const stormMeta = this.seed.storms.find((s) => s.window_id === windowId);
    const alertsRes = this.runQuery(
      `MATCH (a:Alert {window_id: $win})-[:FIRED_ON]->(s:Service)
       RETURN s.name AS service, a.symptom AS symptom, coalesce(a.occurrence_count, 1) AS occ, coalesce(a.epoch, 0) AS epoch
       ORDER BY occ DESC`,
      { win: windowId },
    );

    const alertedServices = Array.from(new Set(alertsRes.rows.map((r) => String(r.service))));
    const totalAlerts = alertsRes.rows.reduce((sum, r) => sum + Number(r.occ ?? 1), 0);
    const maxEpoch = Math.max(0, ...alertsRes.rows.map((r) => Number(r.epoch ?? 0)));

    const causalCypher = `MATCH (a:Alert {window_id: $win})-[:FIRED_ON]->(sym:Service)
MATCH (c:Commit)-[:DEPLOYED_TO]->(root:Service)
WHERE c.epoch <= $max_epoch AND c.epoch >= $min_epoch
  AND (EXISTS { MATCH (sym)-[:DEPENDS_ON]->*(root) }
       OR (root.tier = 'edge' AND EXISTS { MATCH (root)-[:DEPENDS_ON]->*(sym) }))
OPTIONAL MATCH (c)-[:CHANGED_VAR]->(cv:ConfigVar)
WITH root, c,
     collect(DISTINCT sym.name) AS explained_services,
     count(DISTINCT cv) AS change_signals,
     CASE WHEN EXISTS { MATCH (:Alert {window_id: $win})-[:FIRED_ON]->(root) } THEN 1 ELSE 0 END AS root_alerted
RETURN root.name AS root_service, c.sha AS commit_sha, c.author AS commit_author,
       c.message AS commit_message, explained_services,
       size(explained_services) AS explained_count
ORDER BY explained_count DESC, root_alerted DESC, change_signals DESC, c.epoch DESC
LIMIT 1`;

    const causalRes = this.runQuery(causalCypher, {
      win: windowId,
      max_epoch: maxEpoch,
      min_epoch: Math.max(0, maxEpoch - 3600),
    });

    const top = causalRes.rows[0] ?? {};
    const rootService = String(top.root_service ?? alertedServices[0] ?? '');
    const commitSha = String(top.commit_sha ?? 'unknown');
    const commitAuthor = String(top.commit_author ?? 'unknown');
    const commitMessage = String(top.commit_message ?? '');
    const explainedServices = ((top.explained_services as string[]) ?? [rootService]).map(String);

    const queryText = `${rootService} ${commitMessage} ${alertsRes.rows.slice(0, 3).map((r) => String(r.symptom)).join(' ')}`;
    const qvec = embedText(queryText);

    const searchCypher = `MATCH (r:Runbook)
SEARCH r IN (VECTOR INDEX runbook_embed FOR vector($vec, 64, FLOAT32)
             WHERE r.drift_status = 'VERIFIED'
             LIMIT 10)
SCORE AS vec_score
OPTIONAL MATCH (r)-[:GUARDS]->(s:Service)
RETURN r.name AS runbook, r.title AS title, vec_score, collect(DISTINCT s.name) AS services`;

    const safeRes = this.runQuery(searchCypher, { vec: qvec });
    const rankedSafe = safeRes.rows
      .map((row) => {
        const services = ((row.services as string[]) ?? []).map(String);
        const vecScore = Number(row.vec_score ?? 0);
        const topoBonus = services.includes(rootService)
          ? 0.45
          : services.some((s) => explainedServices.includes(s))
            ? 0.15
            : 0;
        return {
          runbook: String(row.runbook),
          title: String(row.title),
          vecScore: Number(vecScore.toFixed(4)),
          topoBonus,
          combinedScore: Number((vecScore + topoBonus).toFixed(4)),
        };
      })
      .sort((a, b) => b.combinedScore - a.combinedScore);

    const rawSymptomVec = embedText(alertsRes.rows.map((r) => String(r.symptom)).join(' '));
    const trapRes = this.runQuery(
      `MATCH (r:Runbook)
       SEARCH r IN (VECTOR INDEX runbook_embed FOR vector($vec, 64, FLOAT32) LIMIT 1)
       SCORE AS vec_score
       OPTIONAL MATCH (r)-[:GUARDS]->(s:Service)
       RETURN r.name AS runbook, r.title AS title, r.drift_status AS drift_status, vec_score, head(collect(s.name)) AS service`,
      { vec: rawSymptomVec },
    );
    let trapRow = trapRes.rows[0];
    if (!trapRow || String(trapRow.drift_status) !== 'DRIFTED') {
      const driftedRes = this.runQuery(
        `MATCH (r:Runbook)
         SEARCH r IN (VECTOR INDEX runbook_embed FOR vector($vec, 64, FLOAT32)
                      WHERE r.drift_status = 'DRIFTED'
                      LIMIT 1)
         SCORE AS vec_score
         OPTIONAL MATCH (r)-[:GUARDS]->(s:Service)
         RETURN r.name AS runbook, r.title AS title, r.drift_status AS drift_status, vec_score, head(collect(s.name)) AS service`,
        { vec: qvec },
      );
      if (driftedRes.rows[0]) trapRow = driftedRes.rows[0];
    }
    const naiveRagTrap = trapRow
      ? {
          runbook: String(trapRow.runbook),
          title: String(trapRow.title),
          vecScore: Number(Number(trapRow.vec_score ?? 0).toFixed(4)),
          driftStatus: String(trapRow.drift_status ?? 'UNKNOWN'),
          service: String(trapRow.service ?? ''),
        }
      : null;

    const rootOwnerRes = this.runQuery(
      "MATCH (s:Service {name: $root}) RETURN coalesce(s.owner, 'unknown') AS owner",
      { root: rootService },
    );
    const rootOwnerTeam = String(rootOwnerRes.rows[0]?.owner ?? 'unknown');

    const waveRes = this.runQuery(
      `MATCH (a:Alert {window_id: $win})-[:FIRED_ON]->(sym:Service)
       OPTIONAL MATCH p = shortestPath((sym)-[:DEPENDS_ON*0..6]-(root:Service {name: $root}))
       RETURN sym.name AS service,
              coalesce(sym.owner, 'unknown') AS owner,
              coalesce(length(p), 99) AS hop
       ORDER BY hop ASC, service ASC`,
      { win: windowId, root: rootService },
    );

    const teamSet = new Set<string>();
    const hopMap = new Map<number, Set<string>>();
    for (const row of waveRes.rows) {
      const owner = String(row.owner ?? 'unknown');
      if (owner && owner !== 'unknown') teamSet.add(owner);
      const hop = Number(row.hop ?? 0);
      const svc = String(row.service);
      const bucket = hopMap.get(hop) ?? new Set<string>();
      bucket.add(svc);
      hopMap.set(hop, bucket);
    }
    if (rootService && !hopMap.has(0)) {
      hopMap.set(0, new Set([rootService]));
    }
    if (rootOwnerTeam && rootOwnerTeam !== 'unknown') {
      teamSet.add(rootOwnerTeam);
    }
    const teamsAlerted = Array.from(teamSet).sort();
    const teamsSparedWakeup = Math.max(
      0,
      teamsAlerted.filter((team) => team !== rootOwnerTeam).length,
    );
    const orderedCascadeWave = Array.from(hopMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([hop, services]) => ({ hop, services: Array.from(services).sort() }));

    return {
      windowId,
      title: stormMeta?.title ?? windowId,
      alertedServices,
      totalAlerts,
      rootService,
      rootOwnerTeam,
      teamsAlerted,
      teamsSparedWakeup,
      orderedCascadeWave,
      commitSha,
      commitAuthor,
      commitMessage,
      explainedServices,
      stormCoverage: explainedServices.length / Math.max(1, alertedServices.length),
      recommendedRunbook: rankedSafe[0] ?? null,
      naiveRagTrap,
      causalCypher,
      searchCypher,
      elapsedMs: Number((performance.now() - t0).toFixed(2)),
    };
  }

  injectAlert(windowId: string, service: string, symptom: string): void {
    const alertsRes = this.runQuery(
      'MATCH (a:Alert {window_id: $win}) RETURN max(a.epoch) AS max_ep',
      { win: windowId },
    );
    const epoch = Number(alertsRes.rows[0]?.max_ep ?? Math.floor(Date.now() / 1000));
    const name = `alert-${windowId}-live-${Date.now() % 10000}`;
    this.db.begin();
    try {
      this.db.execute(
        `MATCH (s:Service {name: $svc})
         CREATE (a:Alert {
           name: $name, window_id: $win, fingerprint: $name,
           symptom: $sym, severity: 'critical', source: 'live-sim',
           occurrence_count: 25, epoch: $epoch
         })-[:FIRED_ON]->(s)`,
        JSON.stringify({ svc: service, name, win: windowId, sym: symptom, epoch }),
      );
      this.db.commit();
    } catch (err) {
      this.db.rollback();
      throw err;
    }
  }

  prepareHealPlan(runbookName: string): HealPreview {
    const rbRes = this.runQuery(
      'MATCH (r:Runbook {name: $rb})-[:GUARDS]->(s:Service) RETURN r.title AS title, r.body AS body, s.name AS service',
      { rb: runbookName },
    );
    const rb = rbRes.rows[0] ?? {};
    const service = String(rb.service ?? '');
    const originalBody = String(rb.body ?? '');

    const varRes = this.runQuery(
      `MATCH (r:Runbook {name: $rb})-[:REFERENCES_VAR]->(v:ConfigVar)
       OPTIONAL MATCH (:Commit)-[cv:CHANGED_VAR]->(v)
       WHERE v.active_at_head = false OR cv.new_name IS NOT NULL
       RETURN v.name AS old_var, coalesce(nullif(v.replaced_by, ''), cv.new_name, '') AS new_var`,
      { rb: runbookName },
    );
    const pathRes = this.runQuery(
      `MATCH (r:Runbook {name: $rb})-[:REFERENCES_PATH]->(p:CodePath)
       OPTIONAL MATCH (:Commit)-[tp:TOUCHED_PATH]->(p)
       WHERE p.exists_at_head = false OR tp.new_path IS NOT NULL
       RETURN p.name AS old_id, p.path AS old_path, coalesce(nullif(p.replaced_by, ''), tp.new_path, '') AS new_path`,
      { rb: runbookName },
    );

    const varReplacements = varRes.rows
      .filter((r) => String(r.new_var || ''))
      .map((r) => ({ oldVar: String(r.old_var), newVar: String(r.new_var) }));
    const pathReplacements = pathRes.rows
      .filter((r) => String(r.new_path || ''))
      .map((r) => ({ oldId: String(r.old_id), oldPath: String(r.old_path), newPath: String(r.new_path) }));

    let healedBody = originalBody;
    const diffLines: string[] = [
      `--- a/vault/Runbook/${runbookName}.md`,
      `+++ b/vault/Runbook/${runbookName}.md`,
      `- drift_status: DRIFTED`,
      `+ drift_status: VERIFIED`,
    ];
    for (const v of varReplacements) {
      healedBody = healedBody.split(v.oldVar).join(v.newVar);
      diffLines.push(`- - '[[ConfigVar/${v.oldVar}]]'`, `+ - '[[ConfigVar/${v.newVar}]]'`);
    }
    for (const p of pathReplacements) {
      healedBody = healedBody.split(p.oldPath).join(p.newPath);
      diffLines.push(`- - '[[CodePath/${p.oldId}]]'`, `+ - '[[CodePath/cp-${slug(p.newPath)}]]'`);
    }

    const origLines = originalBody.split('\n');
    const nextLines = healedBody.split('\n');
    const maxLines = Math.max(origLines.length, nextLines.length);
    for (let i = 0; i < maxLines; i++) {
      const origLine = origLines[i] ?? '';
      const nextLine = nextLines[i] ?? '';
      if (origLine !== nextLine) {
        if (origLine) diffLines.push(`- ${origLine}`);
        if (nextLine) diffLines.push(`+ ${nextLine}`);
      }
    }

    const beforeBroken = this.countBrokenRefs(runbookName);
    return {
      runbook: runbookName,
      service,
      beforeBrokenRefs: beforeBroken,
      duringTxBrokenRefs: beforeBroken,
      varReplacements,
      pathReplacements,
      unifiedDiff: diffLines.join('\n'),
      healedBody,
    };
  }

  countBrokenRefs(runbookName: string): number {
    const res = this.runQuery(
      `MATCH (r:Runbook {name: $rb})
       OPTIONAL MATCH (r)-[:REFERENCES_VAR]->(v:ConfigVar) WHERE v.active_at_head = false
       OPTIONAL MATCH (r)-[:REFERENCES_PATH]->(p:CodePath) WHERE p.exists_at_head = false
       RETURN count(DISTINCT v) + count(DISTINCT p) AS broken_refs`,
      { rb: runbookName },
    );
    return Number(res.rows[0]?.broken_refs ?? 0);
  }

  applyHealInsideOpenTx(plan: HealPreview): number {
    for (const v of plan.varReplacements) {
      this.db.execute(
        `MATCH (r:Runbook {name: $rb})-[rel:REFERENCES_VAR]->(oldv:ConfigVar {name: $old_v})
         MERGE (newv:ConfigVar {name: $new_v})
         ON CREATE SET newv.active_at_head = true, newv.breaking = false, newv.replaced_by = ''
         DELETE rel
         MERGE (r)-[:REFERENCES_VAR]->(newv)`,
        JSON.stringify({ rb: plan.runbook, old_v: v.oldVar, new_v: v.newVar }),
      );
    }
    for (const p of plan.pathReplacements) {
      const newId = `cp-${slug(p.newPath)}`;
      this.db.execute(
        `MATCH (r:Runbook {name: $rb})-[rel:REFERENCES_PATH]->(oldp:CodePath {name: $old_id})
         MERGE (newp:CodePath {name: $new_id})
         ON CREATE SET newp.path = $new_p, newp.exists_at_head = true, newp.replaced_by = ''
         DELETE rel
         MERGE (r)-[:REFERENCES_PATH]->(newp)`,
        JSON.stringify({ rb: plan.runbook, old_id: p.oldId, new_id: newId, new_p: p.newPath }),
      );
    }
    const newVec = embedText(plan.healedBody);
    this.db.execute(
      `MATCH (r:Runbook {name: $rb})
       SET r.drift_status = 'VERIFIED', r.body = $body, r.embedding = vector($vec, 64, FLOAT32)`,
      JSON.stringify({ rb: plan.runbook, body: plan.healedBody, vec: newVec }),
    );
    return this.countBrokenRefs(plan.runbook);
  }

  ingestPayload(rawJsonText: string): IngestResult {
    const t0 = performance.now();
    const { cleaned, count } = scrubTextBrowser(rawJsonText);
    const payload = JSON.parse(cleaned) as Record<string, unknown>;

    // Detect format
    let fmt: 'sentry' | 'alertmanager' | 'pagerduty' | 'otlp';
    if ('resourceSpans' in payload) fmt = 'otlp';
    else if (Array.isArray(payload.alerts)) fmt = 'alertmanager';
    else if ('exception' in payload) fmt = 'sentry';
    else if ('routing_key' in payload || 'payload' in payload) fmt = 'pagerduty';
    else throw new Error('Unrecognized payload JSON (expected Sentry, Alertmanager, PagerDuty v2, or OTLP).');

    const win = `wasm-${fmt}-${Date.now() % 100000}`;

    if (fmt === 'sentry') {
      const tags = (payload.tags as Record<string, unknown>) ?? {};
      const service = String(tags.service ?? payload.server_name ?? 'payment-gateway');
      const excValues = ((payload.exception as Record<string, unknown>)?.values as Array<Record<string, unknown>>) ?? [];
      const frames: string[] = [];
      const excMsgs: string[] = [];
      for (const exc of excValues) {
        if (exc.type || exc.value) excMsgs.push(`${String(exc.type ?? '')}: ${String(exc.value ?? '')}`);
        const rawFrames = ((exc.stacktrace as Record<string, unknown>)?.frames as Array<Record<string, unknown>>) ?? [];
        for (const f of rawFrames) {
          const rawP = String(f.filename ?? f.abs_path ?? '').replace(/^\/(?:app|workspace)\//, '').replace(/^\.\//, '');
          if (rawP) frames.push(rawP);
        }
      }
      const symptom = excMsgs.join(' | ') || 'Unhandled exception';
      const matchedFrames: Array<{ code_path: string; commit_sha: string; service: string; commit_message?: string }> = [];
      for (const frame of frames) {
        const res = this.runQuery(
          `MATCH (p:CodePath)
           WHERE p.path = $frame OR p.path ENDS WITH $frame
           OPTIONAL MATCH (c:Commit)-[:TOUCHED_PATH]->(p)
           OPTIONAL MATCH (c)-[:DEPLOYED_TO]->(owner:Service)
           RETURN p.path AS code_path, coalesce(c.sha, '') AS commit_sha, coalesce(owner.name, '') AS service, coalesce(c.message, '') AS commit_message`,
          { frame },
        );
        for (const r of res.rows) {
          if (r.commit_sha) {
            matchedFrames.push({
              code_path: String(r.code_path),
              commit_sha: String(r.commit_sha),
              service: String(r.service),
              commit_message: String(r.commit_message),
            });
          }
        }
      }
      const best = matchedFrames[0];
      const rootSvc = best?.service || service;
      const qvec = embedText(`${rootSvc} ${symptom} ${frames.join(' ')}`);
      const rbRes = this.runQuery(
        `MATCH (r:Runbook)
         SEARCH r IN (VECTOR INDEX runbook_embed FOR vector($vec, 64, FLOAT32) WHERE r.drift_status = 'VERIFIED' LIMIT 6)
         SCORE AS vec_score
         OPTIONAL MATCH (r)-[:GUARDS]->(s:Service)
         RETURN r.name AS runbook, r.title AS title, vec_score, collect(DISTINCT s.name) AS services`,
        { vec: qvec },
      );
      const recs = rbRes.rows
        .map((r) => {
          const svcs = ((r.services as string[]) ?? []).map(String);
          const topo = svcs.includes(rootSvc) ? 0.45 : 0;
          return {
            runbook: String(r.runbook),
            title: String(r.title),
            combinedScore: Number((Number(r.vec_score ?? 0) + topo).toFixed(4)),
          };
        })
        .sort((a, b) => b.combinedScore - a.combinedScore);

      return {
        format: 'sentry',
        scrubbedRedactions: count,
        scrubbedPreview: cleaned.slice(0, 320),
        rootService: rootSvc,
        commitSha: best?.commit_sha ?? 'HEAD',
        commitMessage: best?.commit_message ?? symptom,
        attributionVia: best ? 'stacktrace_codepath_lineage' : 'vector_topology',
        matchedFrames,
        alertedServices: [service],
        recommendedRunbook: recs[0] ?? null,
        elapsedMs: Number((performance.now() - t0).toFixed(2)),
      };
    }

    // Alertmanager / PagerDuty / OTLP -> ingest alert nodes inside WASM tx & run causal collapse
    const alertsToIngest: Array<{ service: string; symptom: string; epoch: number }> = [];
    if (fmt === 'alertmanager') {
      for (const a of (payload.alerts as Array<Record<string, unknown>>) ?? []) {
        const labels = (a.labels as Record<string, unknown>) ?? {};
        const ann = (a.annotations as Record<string, unknown>) ?? {};
        alertsToIngest.push({
          service: String(labels.service ?? 'edge-envoy'),
          symptom: String(ann.summary ?? labels.alertname ?? 'Alertmanager firing'),
          epoch: 1796760000,
        });
      }
    } else if (fmt === 'pagerduty') {
      const pd = (payload.payload as Record<string, unknown>) ?? {};
      const custom = (pd.custom_details as Record<string, unknown>) ?? {};
      alertsToIngest.push({
        service: String(custom.service ?? pd.source ?? 'payment-gateway'),
        symptom: String(pd.summary ?? 'PagerDuty critical alert'),
        epoch: 1796920000,
      });
    } else {
      for (const rs of (payload.resourceSpans as Array<Record<string, unknown>>) ?? []) {
        const attrs = ((rs.resource as Record<string, unknown>)?.attributes as Array<Record<string, unknown>>) ?? [];
        const svcAttr = attrs.find((x) => x.key === 'service.name');
        const svc = String((svcAttr?.value as Record<string, unknown>)?.stringValue ?? 'unknown');
        for (const sc of (rs.scopeSpans as Array<Record<string, unknown>>) ?? []) {
          for (const sp of (sc.spans as Array<Record<string, unknown>>) ?? []) {
            const st = (sp.status as Record<string, unknown>) ?? {};
            if (st.code === 2 || st.code === 'STATUS_CODE_ERROR') {
              alertsToIngest.push({
                service: svc,
                symptom: String(st.message ?? sp.name ?? 'OTLP error span'),
                epoch: 1796800000,
              });
            }
          }
        }
      }
    }

    this.db.begin();
    try {
      alertsToIngest.forEach((item, idx) => {
        const aname = `alert-${win}-${idx}`;
        this.db.execute(
          `MATCH (s:Service {name: $svc})
           CREATE (:Alert {name: $name, window_id: $win, fingerprint: $name, symptom: $sym, severity: 'critical', source: $fmt, occurrence_count: 10, epoch: $ep})-[:FIRED_ON]->(s)`,
          JSON.stringify({ svc: item.service, name: aname, win, sym: item.symptom, fmt, ep: item.epoch }),
        );
      });
      this.db.commit();
    } catch (err) {
      this.db.rollback();
      throw err;
    }

    const triaged = this.triageStorm(win);
    return {
      format: fmt,
      scrubbedRedactions: count,
      scrubbedPreview: cleaned.slice(0, 320),
      rootService: triaged.rootService,
      commitSha: triaged.commitSha,
      commitMessage: triaged.commitMessage,
      attributionVia: 'cypher25_causal_collapse',
      matchedFrames: [],
      alertedServices: triaged.alertedServices,
      recommendedRunbook: triaged.recommendedRunbook
        ? {
            runbook: triaged.recommendedRunbook.runbook,
            title: triaged.recommendedRunbook.title,
            combinedScore: triaged.recommendedRunbook.combinedScore,
          }
        : null,
      elapsedMs: Number((performance.now() - t0).toFixed(2)),
    };
  }

  private collectDriftFindings(enforceReadOnly: boolean): PreflightBrokenRunbook[] {
    const pathRes = this.runQuery(
      `MATCH (r:Runbook)-[:GUARDS]->(s:Service)
       MATCH (r)-[:REFERENCES_PATH]->(p:CodePath)
       OPTIONAL MATCH (c:Commit)-[t:TOUCHED_PATH]->(p)
       WHERE p.exists_at_head = false
          OR (t.change_kind IN ['DELETED', 'RENAMED'] AND c.epoch > coalesce(r.last_verified_epoch, 0))
       WITH r, s, p, t, c
       WHERE p.exists_at_head = false OR c IS NOT NULL
       RETURN r.name AS runbook, r.title AS title, s.name AS service,
              'BROKEN_CODE_PATH' AS drift_kind, p.path AS target_symbol,
              coalesce(p.replaced_by, t.new_path, '') AS suggested_replacement,
              0 AS hop_distance`,
      undefined,
      enforceReadOnly,
    );
    const varRes = this.runQuery(
      `MATCH (r:Runbook)-[:GUARDS]->(s:Service)
       MATCH (r)-[:REFERENCES_VAR]->(v:ConfigVar)
       OPTIONAL MATCH (c:Commit)-[cv:CHANGED_VAR]->(v)
       WHERE v.active_at_head = false
          OR (cv.new_name IS NOT NULL AND c.epoch > coalesce(r.last_verified_epoch, 0))
       WITH r, s, v, c, cv
       WHERE v.active_at_head = false OR (c IS NOT NULL AND cv.new_name IS NOT NULL)
       RETURN r.name AS runbook, r.title AS title, s.name AS service,
              'BROKEN_CONFIG_VAR' AS drift_kind, v.name AS target_symbol,
              coalesce(v.replaced_by, cv.new_name, '') AS suggested_replacement,
              0 AS hop_distance`,
      undefined,
      enforceReadOnly,
    );
    const transRes = this.runQuery(
      `MATCH (r:Runbook)-[:GUARDS]->(s:Service)
       MATCH dep_path = (s)-[:DEPENDS_ON]->{1,4}(up:Service)
       MATCH (up)<-[:DEPLOYED_TO]-(c:Commit)-[cv:CHANGED_VAR]->(v:ConfigVar)
       WHERE c.epoch > coalesce(r.last_verified_epoch, 0)
         AND coalesce(v.breaking, false) = true
         AND s.name <> up.name
       RETURN DISTINCT r.name AS runbook, r.title AS title, s.name AS service,
              'UPSTREAM_CONTRACT_DRIFT' AS drift_kind, v.name AS target_symbol,
              coalesce(v.replaced_by, cv.new_name, '') AS suggested_replacement,
              length(dep_path) AS hop_distance`,
      undefined,
      enforceReadOnly,
    );

    const seen = new Set<string>();
    const combined: PreflightBrokenRunbook[] = [];
    for (const row of [...pathRes.rows, ...varRes.rows, ...transRes.rows]) {
      const item: PreflightBrokenRunbook = {
        runbook: String(row.runbook),
        title: String(row.title ?? row.runbook),
        service: String(row.service),
        driftKind: String(row.drift_kind),
        targetSymbol: String(row.target_symbol),
        suggestedReplacement: String(row.suggested_replacement ?? ''),
        hopDistance: Number(row.hop_distance ?? 0),
      };
      const key = `${item.runbook}|${item.driftKind}|${item.targetSymbol}`;
      if (seen.has(key)) continue;
      seen.add(key);
      combined.push(item);
    }
    return combined;
  }

  runPreflightInWasm(
    serviceName: string,
    oldVar = '',
    newVar = '',
    summary = '',
    deletePath = '',
  ): PreflightWasmResult {
    const t0 = performance.now();
    const svcRes = this.runQuery(
      "MATCH (s:Service {name: $service}) RETURN s.name AS name, coalesce(s.tier, 'unknown') AS tier, coalesce(s.owner, 'unknown') AS owner",
      { service: serviceName },
    );
    if (!svcRes.rows.length) {
      throw new Error(`Service '${serviceName}' was not found in the OpsVault graph.`);
    }
    const serviceTier = String(svcRes.rows[0].tier ?? 'unknown');
    const serviceOwner = String(svcRes.rows[0].owner ?? 'unknown');

    const cleanOldVar = oldVar.trim();
    const cleanNewVar = newVar.trim() || (cleanOldVar ? `${cleanOldVar}_V2` : '');
    const cleanDeletePath = deletePath.trim();
    const changeSummary =
      summary.trim() ||
      `preflight check on ${serviceName}` +
        (cleanOldVar ? ` rename ${cleanOldVar}->${cleanNewVar}` : '') +
        (cleanDeletePath ? ` delete ${cleanDeletePath}` : '');

    const baselineKeys = new Set(
      this.collectDriftFindings(true).map((f) => `${f.runbook}|${f.driftKind}|${f.targetSymbol}`),
    );

    const commitName = `commit-wasm-preflight-${Date.now()}`;
    const commitSha = `pf-${Date.now().toString(16).slice(-7)}`;
    let newlyBrokenRunbooks: PreflightBrokenRunbook[] = [];

    this.db.begin();
    try {
      this.db.execute(
        `MATCH (s:Service {name: $service})
         MERGE (c:Commit {name: $commitName})
         SET c.sha = $sha, c.author = 'preflight-simulator', c.epoch = 2000000000, c.message = $summary
         MERGE (c)-[:DEPLOYED_TO]->(s)`,
        JSON.stringify({ service: serviceName, commitName, sha: commitSha, summary: changeSummary }),
      );

      if (cleanOldVar) {
        this.db.execute(
          `MATCH (c:Commit {name: $commitName})
           MERGE (v:ConfigVar {name: $oldVar})
           SET v.active_at_head = false, v.breaking = true, v.replaced_by = $newVar
           MERGE (c)-[cv:CHANGED_VAR]->(v)
           SET cv.new_name = $newVar`,
          JSON.stringify({ commitName, oldVar: cleanOldVar, newVar: cleanNewVar }),
        );
      }

      if (cleanDeletePath) {
        const existingPath = this.runQuery(
          'MATCH (p:CodePath) WHERE p.path = $p OR p.name = $pname RETURN p.name AS name LIMIT 1',
          { p: cleanDeletePath, pname: `cp-${slug(cleanDeletePath)}` },
          false,
        );
        const pathName = String(existingPath.rows[0]?.name ?? `cp-${slug(cleanDeletePath)}`);
        this.db.execute(
          `MATCH (c:Commit {name: $commitName})
           MERGE (p:CodePath {name: $pathName})
           ON CREATE SET p.path = $p
           SET p.exists_at_head = false, p.replaced_by = coalesce(p.replaced_by, '')
           MERGE (c)-[tp:TOUCHED_PATH]->(p)
           SET tp.change_kind = 'DELETED'`,
          JSON.stringify({ commitName, pathName, p: cleanDeletePath }),
        );
      }

      const afterFindings = this.collectDriftFindings(false);
      newlyBrokenRunbooks = afterFindings.filter(
        (item) => !baselineKeys.has(`${item.runbook}|${item.driftKind}|${item.targetSymbol}`),
      );
    } finally {
      this.db.rollback();
    }

    const postCheck = this.runQuery(
      'MATCH (c:Commit {name: $commitName}) RETURN count(c) AS cnt',
      { commitName },
    );
    const syntheticCommitCleaned = Number(postCheck.rows[0]?.cnt ?? 1) === 0;

    const blastRes = this.runQuery(
      `MATCH dep_path = (affected:Service)-[:DEPENDS_ON]->{1,5}(target:Service {name: $service})
       WHERE affected.name <> $service
       WITH affected, min(length(dep_path)) AS min_hop
       OPTIONAL MATCH (rb:Runbook)-[:GUARDS]->(affected)
       RETURN affected.name AS service,
              coalesce(affected.tier, 'unknown') AS tier,
              coalesce(affected.owner, 'unknown') AS owner,
              min_hop AS hop_distance,
              count(DISTINCT rb) AS runbook_count
       ORDER BY hop_distance ASC, service ASC`,
      { service: serviceName },
    );

    const downstreamServices: PreflightDownstreamService[] = blastRes.rows.map((r) => ({
      service: String(r.service),
      tier: String(r.tier),
      owner: String(r.owner),
      hopDistance: Number(r.hop_distance),
      runbookCount: Number(r.runbook_count),
    }));

    const downstreamNames = downstreamServices.map((d) => d.service);
    const edgeExposed = downstreamServices.filter((d) => d.tier === 'edge').map((d) => d.service);
    const blindSpotServices = downstreamServices
      .filter((d) => d.runbookCount === 0)
      .map((d) => d.service);
    const impactedTeams = Array.from(
      new Set([serviceOwner, ...downstreamServices.map((d) => d.owner)].filter((o) => o !== 'unknown')),
    ).sort();
    const collateralTeamsSpared = impactedTeams.filter((team) => team !== serviceOwner);

    const qText = [serviceName, serviceOwner, cleanOldVar, cleanNewVar, cleanDeletePath, changeSummary]
      .filter(Boolean)
      .join(' ');
    const qVec = embedText(qText);
    const dvRes = this.runQuery(
      `MATCH (i:Incident)
       SEARCH i IN (VECTOR INDEX incident_embed FOR vector($vec, 64, FLOAT32) LIMIT 8)
       SCORE AS sim_score
       OPTIONAL MATCH (i)-[:IMPACTED_SERVICE]->(s:Service)
       OPTIONAL MATCH (i)-[:CAUSED_BY]->(c:Commit)
       OPTIONAL MATCH (i)-[:RESOLVED_WITH]->(r:Runbook)
       RETURN i.name AS incident, i.title AS title, i.severity AS severity,
              coalesce(i.mttr_minutes, 0) AS mttr_minutes, sim_score,
              collect(DISTINCT s.name) AS impacted_services,
              head(collect(DISTINCT c.sha)) AS commit_sha,
              head(collect(DISTINCT r.name)) AS resolved_runbook`,
      { vec: qVec },
    );

    const scopeSet = new Set([serviceName, ...downstreamNames]);
    const historicalDejavu: PreflightDejavuMatch[] = dvRes.rows
      .map((r) => {
        const impacted = ((r.impacted_services as string[]) ?? []).map(String);
        const shared = impacted.filter((svc) => scopeSet.has(svc));
        const sim = Number(r.sim_score ?? 0);
        return {
          incident: String(r.incident),
          title: String(r.title ?? r.incident),
          severity: String(r.severity ?? 'sev2'),
          mttrMinutes: Number(r.mttr_minutes ?? 0),
          similarityScore: Number(sim.toFixed(4)),
          impactedServices: impacted,
          sharedBlastServices: Array.from(new Set(shared)).sort(),
          commitSha: String(r.commit_sha ?? ''),
          resolvedRunbook: String(r.resolved_runbook ?? ''),
          _rank: sim + (shared.length > 0 ? 0.25 : 0),
        };
      })
      .sort((a, b) => b._rank - a._rank || b.similarityScore - a.similarityScore)
      .slice(0, 3)
      .map(({ _rank: _, ...rest }) => rest);

    const highBlast =
      downstreamServices.length >= 5 || edgeExposed.length > 0 || blindSpotServices.length >= 2;
    let verdict: PreflightWasmResult['verdict'] = 'SAFE_TO_DEPLOY';
    let verdictReason = `Zero runbooks invalidated across ${downstreamServices.length} downstream dependency service(s).`;
    if (newlyBrokenRunbooks.length > 0 && (downstreamServices.length >= 3 || edgeExposed.length > 0)) {
      verdict = 'BLOCK_DRIFT_AND_HIGH_BLAST';
      verdictReason =
        `Deploy breaks ${newlyBrokenRunbooks.length} runbook check(s) across ` +
        `${downstreamServices.length} downstream service(s)` +
        (edgeExposed.length ? ` including ${edgeExposed.length} edge service(s).` : '.');
    } else if (newlyBrokenRunbooks.length > 0) {
      verdict = 'WARN_RUNBOOK_DRIFT';
      verdictReason = `Deploy invalidates ${newlyBrokenRunbooks.length} runbook reference(s); heal runbooks before deploy.`;
    } else if (highBlast) {
      verdict = 'WARN_HIGH_BLAST_RADIUS';
      verdictReason =
        `No runbooks broken, but change reaches ${downstreamServices.length} downstream service(s) ` +
        `(${edgeExposed.length} edge, ${blindSpotServices.length} unguarded blind spot(s)).`;
    }

    const preflightCypher = `// Counterfactual Relate Transaction (begin -> inject commit -> audit -> rollback)
MATCH (s:Service {name: '${serviceName}'})
MERGE (c:Commit {name: '${commitName}'}) SET c.epoch = 2000000000
MERGE (c)-[:DEPLOYED_TO]->(s)
${cleanOldVar ? `MERGE (v:ConfigVar {name: '${cleanOldVar}'}) SET v.active_at_head = false, v.breaking = true, v.replaced_by = '${cleanNewVar}'\n` : ''}// Downstream 1..5 hop blast radius + Historical Outage Deja-Vu:
MATCH dep = (affected:Service)-[:DEPENDS_ON]->{1,5}(s)
MATCH (i:Incident) SEARCH i IN (VECTOR INDEX incident_embed FOR vector($qvec, 64, FLOAT32) LIMIT 8)`;

    return {
      service: serviceName,
      serviceTier,
      serviceOwner,
      oldVar: cleanOldVar,
      newVar: cleanNewVar,
      deletePath: cleanDeletePath,
      summary: changeSummary,
      verdict,
      verdictReason,
      rolledBack: true,
      syntheticCommitCleaned,
      downstreamServices,
      edgeExposed,
      blindSpotServices,
      impactedTeams,
      collateralTeamsSpared,
      newlyBrokenRunbooks,
      historicalDejavu,
      preflightCypher,
      elapsedMs: Number((performance.now() - t0).toFixed(2)),
    };
  }

  /**
   * Parses a webhook/trace JSON payload OR manual alert trigger, inserts live Alert nodes
   * into Relate WASM, collapses root cause, and returns a new storm ready for the Incident Inbox.
   */
  reportAlertAsStorm(
    input:
      | { mode: 'json'; rawJson: string }
      | { mode: 'manual'; service: string; symptom: string; title?: string },
  ): {
    windowId: string;
    title: string;
    format: string;
    scrubbedRedactions: number;
    triage: StormTriageResult;
  } {
    const knownServices = (this.seed.nodes.Service ?? []).map((s) => String(s.name));
    const fallbackSvc = knownServices[0] ?? 'pgbouncer-primary';
    const resolveSvc = (candidate: string): string =>
      knownServices.includes(candidate) ? candidate : fallbackSvc;

    const latestEpochRes = this.runQuery('MATCH (c:Commit) RETURN coalesce(max(c.epoch), 1796740000) AS ep');
    const latestCommitEpoch = Number(latestEpochRes.rows[0]?.ep ?? 1796740000);
    const win = `live-${Date.now().toString(36)}`;

    if (input.mode === 'manual') {
      const { cleaned, count } = scrubTextBrowser(input.symptom.trim() || 'Service latency & 5xx spike');
      const svc = resolveSvc(input.service);
      this.db.begin();
      try {
        this.db.execute(
          `MATCH (s:Service {name: $svc})
           CREATE (:Alert {
             name: $name, window_id: $win, fingerprint: $name,
             symptom: $sym, severity: 'critical', source: 'manual-sim',
             occurrence_count: 42, epoch: $ep
           })-[:FIRED_ON]->(s)`,
          JSON.stringify({ svc, name: `alert-${win}-1`, win, sym: cleaned, ep: latestCommitEpoch + 120 }),
        );
        this.db.commit();
      } catch (err) {
        this.db.rollback();
        throw err;
      }
      const title = input.title?.trim() || `${svc}: ${cleaned.slice(0, 64)}`;
      const triage = this.triageStorm(win);
      return { windowId: win, title, format: 'manual', scrubbedRedactions: count, triage };
    }

    // JSON mode: scrub first, then parse and insert Alert nodes (including for Sentry stacktraces!)
    const { cleaned, count } = scrubTextBrowser(input.rawJson);
    const payload = JSON.parse(cleaned) as Record<string, unknown>;
    let fmt: 'sentry' | 'alertmanager' | 'pagerduty' | 'otlp';
    if ('resourceSpans' in payload) fmt = 'otlp';
    else if (Array.isArray(payload.alerts)) fmt = 'alertmanager';
    else if ('exception' in payload) fmt = 'sentry';
    else if ('routing_key' in payload || 'payload' in payload) fmt = 'pagerduty';
    else throw new Error('Unrecognized payload JSON (expected Sentry, Alertmanager, PagerDuty v2, or OTLP).');

    const alertsToInsert: Array<{ service: string; symptom: string }> = [];
    let title = '';

    if (fmt === 'sentry') {
      const tags = (payload.tags as Record<string, unknown>) ?? {};
      const reportedSvc = String(tags.service ?? payload.server_name ?? fallbackSvc);
      const excValues = ((payload.exception as Record<string, unknown>)?.values as Array<Record<string, unknown>>) ?? [];
      const frames: string[] = [];
      const msgs: string[] = [];
      for (const exc of excValues) {
        if (exc.type || exc.value) msgs.push(`${String(exc.type ?? '')}: ${String(exc.value ?? '')}`);
        const rawFrames = ((exc.stacktrace as Record<string, unknown>)?.frames as Array<Record<string, unknown>>) ?? [];
        for (const f of rawFrames) {
          const rawP = String(f.filename ?? f.abs_path ?? '').replace(/^\/(?:app|workspace)\//, '').replace(/^\.\//, '');
          if (rawP) frames.push(rawP);
        }
      }
      let frameSvc = '';
      for (const frame of frames) {
        const res = this.runQuery(
          `MATCH (p:CodePath) WHERE p.path = $frame OR p.path ENDS WITH $frame
           OPTIONAL MATCH (c:Commit)-[:TOUCHED_PATH]->(p)
           OPTIONAL MATCH (c)-[:DEPLOYED_TO]->(owner:Service)
           RETURN coalesce(owner.name, '') AS service LIMIT 1`,
          { frame },
        );
        if (res.rows[0]?.service) {
          frameSvc = String(res.rows[0].service);
          break;
        }
      }
      const symptom = msgs.join(' | ') || 'Unhandled exception stacktrace';
      const targetSvc = resolveSvc(reportedSvc);
      alertsToInsert.push({ service: targetSvc, symptom });
      if (frameSvc && frameSvc !== targetSvc && knownServices.includes(frameSvc)) {
        alertsToInsert.push({ service: frameSvc, symptom });
      }
      title = `${targetSvc} exception: ${symptom.slice(0, 56)}`;
    } else if (fmt === 'alertmanager') {
      for (const a of (payload.alerts as Array<Record<string, unknown>>) ?? []) {
        const labels = (a.labels as Record<string, unknown>) ?? {};
        const ann = (a.annotations as Record<string, unknown>) ?? {};
        const svc = resolveSvc(String(labels.service ?? fallbackSvc));
        const sym = String(ann.summary ?? labels.alertname ?? 'Alertmanager firing');
        alertsToInsert.push({ service: svc, symptom: sym });
      }
      if (alertsToInsert.length === 0) alertsToInsert.push({ service: fallbackSvc, symptom: 'Alertmanager alert firing' });
      title = alertsToInsert[0].symptom.slice(0, 72);
    } else if (fmt === 'pagerduty') {
      const pd = (payload.payload as Record<string, unknown>) ?? {};
      const custom = (pd.custom_details as Record<string, unknown>) ?? {};
      const svc = resolveSvc(String(custom.service ?? pd.source ?? fallbackSvc));
      const sym = String(pd.summary ?? 'PagerDuty critical incident');
      alertsToInsert.push({ service: svc, symptom: sym });
      title = sym.slice(0, 72);
    } else {
      for (const rs of (payload.resourceSpans as Array<Record<string, unknown>>) ?? []) {
        const attrs = ((rs.resource as Record<string, unknown>)?.attributes as Array<Record<string, unknown>>) ?? [];
        const svcAttr = attrs.find((x) => x.key === 'service.name');
        const svc = resolveSvc(String((svcAttr?.value as Record<string, unknown>)?.stringValue ?? fallbackSvc));
        for (const sc of (rs.scopeSpans as Array<Record<string, unknown>>) ?? []) {
          for (const sp of (sc.spans as Array<Record<string, unknown>>) ?? []) {
            const st = (sp.status as Record<string, unknown>) ?? {};
            if (st.code === 2 || st.code === 'STATUS_CODE_ERROR' || alertsToInsert.length === 0) {
              alertsToInsert.push({ service: svc, symptom: String(st.message ?? sp.name ?? 'OTLP error span') });
            }
          }
        }
      }
      if (alertsToInsert.length === 0) alertsToInsert.push({ service: fallbackSvc, symptom: 'OTLP span error burst' });
      title = `${alertsToInsert[0].service}: ${alertsToInsert[0].symptom.slice(0, 56)}`;
    }

    this.db.begin();
    try {
      alertsToInsert.forEach((item, idx) => {
        const aname = `alert-${win}-${idx}`;
        this.db.execute(
          `MATCH (s:Service {name: $svc})
           CREATE (:Alert {
             name: $name, window_id: $win, fingerprint: $name,
             symptom: $sym, severity: 'critical', source: $fmt,
             occurrence_count: 24, epoch: $ep
           })-[:FIRED_ON]->(s)`,
          JSON.stringify({
            svc: item.service,
            name: aname,
            win,
            sym: item.symptom,
            fmt,
            ep: latestCommitEpoch + 120 + idx * 18,
          }),
        );
      });
      this.db.commit();
    } catch (err) {
      this.db.rollback();
      throw err;
    }

    const triage = this.triageStorm(win);
    return {
      windowId: win,
      title: title || triage.title,
      format: fmt,
      scrubbedRedactions: count,
      triage,
    };
  }

  /**
   * Creates a new Markdown runbook node in Relate WASM, inspects env vars for drift,
   * and links it to its guarded service.
   */
  createRunbook(input: { title: string; service: string; body: string }): {
    name: string;
    title: string;
    service: string;
    driftStatus: 'VERIFIED' | 'DRIFTED';
    brokenVars: string[];
  } {
    const cleanTitle = input.title.trim();
    const cleanBody = input.body.trim();
    if (!cleanTitle || !cleanBody) {
      throw new Error('Runbook title and Markdown instructions are required.');
    }
    const rbName = `rb-${slug(cleanTitle) || `runbook-${Date.now() % 10000}`}`;
    const ignoreWords = new Set([
      'HTTP', 'HTTPS', 'JSON', 'YAML', 'GRPC', 'POST', 'GET', 'PUT', 'DELETE',
      'TRUE', 'FALSE', 'NULL', 'NONE', 'WARN', 'INFO', 'ERROR', 'CRITICAL',
      'HEAD', 'READ_ONLY', 'ROLLBACK', 'CAUTIOUS_MUTATION', 'DRIFTED', 'VERIFIED',
    ]);
    const varCandidates = new Set<string>();
    for (const m of cleanBody.matchAll(/\b([A-Z][A-Z0-9_]{3,})\b/g)) {
      if (!ignoreWords.has(m[1])) varCandidates.add(m[1]);
    }

    const brokenVars: string[] = [];
    for (const v of varCandidates) {
      const check = this.runQuery(
        'MATCH (cv:ConfigVar {name: $name}) RETURN coalesce(cv.active_at_head, true) AS active',
        { name: v },
      );
      if (check.rows.length > 0 && check.rows[0].active === false) {
        brokenVars.push(v);
      }
    }

    const driftStatus: 'VERIFIED' | 'DRIFTED' = brokenVars.length > 0 ? 'DRIFTED' : 'VERIFIED';
    const vec = embedText(`${cleanTitle} ${cleanBody}`);

    this.db.begin();
    try {
      this.db.execute(
        `MATCH (s:Service {name: $svc})
         MERGE (r:Runbook {name: $rb})
         SET r.title = $title, r.drift_status = $status, r.severity = 'high',
             r.body = $body, r.last_verified_epoch = 1796800000,
             r.embedding = vector($vec, 64, FLOAT32)
         MERGE (r)-[:GUARDS]->(s)`,
        JSON.stringify({
          svc: input.service,
          rb: rbName,
          title: cleanTitle,
          status: driftStatus,
          body: cleanBody,
          vec,
        }),
      );
      for (const v of varCandidates) {
        this.db.execute(
          `MATCH (r:Runbook {name: $rb})
           MERGE (cv:ConfigVar {name: $v})
           ON CREATE SET cv.active_at_head = true, cv.breaking = false, cv.replaced_by = ''
           MERGE (r)-[:REFERENCES_VAR]->(cv)`,
          JSON.stringify({ rb: rbName, v }),
        );
      }
      this.db.commit();
    } catch (err) {
      this.db.rollback();
      throw err;
    }

    return {
      name: rbName,
      title: cleanTitle,
      service: input.service,
      driftStatus,
      brokenVars,
    };
  }
}
