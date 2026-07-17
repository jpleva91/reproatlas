import {
  EvidenceGraphSchema,
  FindingSchema,
  GraphEdgeSchema,
  GraphNodeSchema,
  ResidualCandidateSchema,
  RunIdSchema,
  RunManifestSchema,
  type EvidenceGraph,
  type Finding,
  type GraphEdge,
  type GraphNode,
  type ResidualCandidate,
  type RunManifest
} from "@reproatlas/contracts";
import { sha256, stableJson } from "@reproatlas/core";
import Database from "better-sqlite3";

import { applyMigrations } from "./migrations.js";

export const GRAPH_REPOSITORY_CONFLICT_ERROR_CODE =
  "GRAPH_REPOSITORY_CONTENT_CONFLICT" as const;
export const GRAPH_REPOSITORY_INTEGRITY_ERROR_CODE =
  "GRAPH_REPOSITORY_INTEGRITY" as const;

export type GraphRepositoryEntity =
  | "finding"
  | "graph edge"
  | "graph node"
  | "residual candidate"
  | "run manifest";

export class GraphRepositoryConflictError extends Error {
  readonly classification = "conflict" as const;
  readonly code = GRAPH_REPOSITORY_CONFLICT_ERROR_CODE;

  constructor(
    readonly entity: GraphRepositoryEntity,
    readonly identifier: string
  ) {
    super(`Conflicting ${entity} content for ${identifier}.`);
    this.name = "GraphRepositoryConflictError";
  }
}

export class GraphRepositoryIntegrityError extends Error {
  readonly classification = "integrity" as const;
  readonly code = GRAPH_REPOSITORY_INTEGRITY_ERROR_CODE;

  constructor(detail: string, cause?: unknown) {
    super(`Graph repository integrity failure: ${detail}`);
    this.name = "GraphRepositoryIntegrityError";
    if (cause !== undefined) {
      this.cause = cause;
    }
  }
}

export interface GraphRepositoryWrite {
  readonly runManifest: unknown;
  readonly graph: unknown;
  readonly findings: readonly unknown[];
}

export interface PersistedGraphRun {
  readonly runManifest: RunManifest;
  readonly graph: EvidenceGraph;
  readonly findings: readonly Finding[];
}

interface ValidatedWrite {
  readonly runManifest: RunManifest;
  readonly graph: EvidenceGraph;
  readonly findings: readonly Finding[];
}

interface StoredCanonicalRow {
  readonly identifier: unknown;
  readonly json: unknown;
  readonly content_hash: unknown;
}

interface StoredEdgeRow extends StoredCanonicalRow {
  readonly source_state_id: unknown;
  readonly target_state_id: unknown;
}

interface StoredFindingRow extends StoredCanonicalRow {
  readonly finding_signature: unknown;
}

interface StoredResidualRow extends StoredCanonicalRow {
  readonly state_id: unknown;
}

interface ContractParser<T> {
  parse(value: unknown): T;
}

function sqliteErrorCode(error: unknown): string | null {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return null;
  }
  return typeof error.code === "string" ? error.code : null;
}

function assertSame(
  actual: string,
  expected: string,
  detail: string
): void {
  if (actual !== expected) {
    throw new GraphRepositoryIntegrityError(detail);
  }
}

function uniqueIdentifiers<T>(
  values: readonly T[],
  identifier: (value: T) => string,
  entity: string
): Set<string> {
  const identifiers = new Set<string>();
  for (const value of values) {
    const id = identifier(value);
    if (identifiers.has(id)) {
      throw new GraphRepositoryIntegrityError(
        `${entity} identifier ${id} appears more than once`
      );
    }
    identifiers.add(id);
  }
  return identifiers;
}

function validateGraphRelations(
  graph: EvidenceGraph,
  findings: readonly Finding[]
): void {
  uniqueIdentifiers(graph.nodes, (node) => node.stateId, "graph node");
  const edgeIds = uniqueIdentifiers(
    graph.edges,
    (edge) => edge.edgeId,
    "graph edge"
  );
  uniqueIdentifiers(
    graph.residualCandidates,
    (residual) => residual.residualId,
    "residual candidate"
  );
  const findingIds = uniqueIdentifiers(
    findings,
    (finding) => finding.findingId,
    "finding"
  );

  const edgeById = new Map(graph.edges.map((edge) => [edge.edgeId, edge]));
  const findingById = new Map(
    findings.map((finding) => [finding.findingId, finding])
  );
  for (const edge of graph.edges) {
    const edgeFindingIds = new Set(edge.findingIds);
    if (edgeFindingIds.size !== edge.findingIds.length) {
      throw new GraphRepositoryIntegrityError(
        `graph edge ${edge.edgeId} repeats a finding reference`
      );
    }
    for (const findingId of edgeFindingIds) {
      if (!findingIds.has(findingId)) {
        throw new GraphRepositoryIntegrityError(
          `graph edge ${edge.edgeId} references missing finding ${findingId}`
        );
      }
      if (!findingById.get(findingId)?.edgeIds.includes(edge.edgeId)) {
        throw new GraphRepositoryIntegrityError(
          `graph edge ${edge.edgeId} is absent from finding ${findingId}`
        );
      }
    }
  }

  for (const finding of findings) {
    const affectedEdgeIds = new Set(finding.edgeIds);
    if (affectedEdgeIds.size !== finding.edgeIds.length) {
      throw new GraphRepositoryIntegrityError(
        `finding ${finding.findingId} repeats an affected edge`
      );
    }
    for (const edgeId of affectedEdgeIds) {
      const edge = edgeById.get(edgeId);
      if (edge === undefined) {
        throw new GraphRepositoryIntegrityError(
          `finding ${finding.findingId} references missing edge ${edgeId}`
        );
      }
      if (!edge.findingIds.includes(finding.findingId)) {
        throw new GraphRepositoryIntegrityError(
          `finding ${finding.findingId} is absent from edge ${edgeId}`
        );
      }
    }
    for (const replayEdgeId of finding.replay.recipe?.edgeIds ?? []) {
      if (!edgeIds.has(replayEdgeId)) {
        throw new GraphRepositoryIntegrityError(
          `finding ${finding.findingId} replay references missing edge ${replayEdgeId}`
        );
      }
    }
  }
}

function validateWrite(input: GraphRepositoryWrite): ValidatedWrite {
  const runManifest = RunManifestSchema.parse(input.runManifest);
  const graph = EvidenceGraphSchema.parse(input.graph);
  const findings = input.findings.map((finding) => FindingSchema.parse(finding));

  assertSame(
    graph.runId,
    runManifest.runId,
    "the graph and run manifest use different run IDs"
  );
  assertSame(
    graph.normalizationVersion,
    runManifest.normalizationVersion,
    "the graph and run manifest use different normalization versions"
  );
  for (const finding of findings) {
    if (finding.replay.recipe !== null) {
      assertSame(
        finding.replay.recipe.runId,
        runManifest.runId,
        `finding ${finding.findingId} belongs to a different run`
      );
    }
  }

  validateGraphRelations(graph, findings);

  return { runManifest, graph, findings };
}

function canonicalRecord(value: unknown): {
  readonly hash: string;
  readonly json: string;
} {
  const json = stableJson(value);
  return { hash: sha256(json), json };
}

function requireString(value: unknown, detail: string): string {
  if (typeof value !== "string") {
    throw new GraphRepositoryIntegrityError(detail);
  }
  return value;
}

function decodeStored<T>(
  row: StoredCanonicalRow,
  parser: ContractParser<T>,
  context: string
): T {
  const json = requireString(row.json, `${context} JSON is not text`);
  const contentHash = requireString(
    row.content_hash,
    `${context} content hash is not text`
  );

  try {
    if (sha256(json) !== contentHash) {
      throw new GraphRepositoryIntegrityError(
        `${context} content hash does not match its JSON`
      );
    }
    const parsed = parser.parse(JSON.parse(json) as unknown);
    if (stableJson(parsed) !== json) {
      throw new GraphRepositoryIntegrityError(
        `${context} JSON is not canonically encoded`
      );
    }
    return parsed;
  } catch (error) {
    if (error instanceof GraphRepositoryIntegrityError) {
      throw error;
    }
    throw new GraphRepositoryIntegrityError(
      `${context} does not satisfy its public contract`,
      error
    );
  }
}

function insertCanonical(
  database: Database.Database,
  options: {
    readonly entity: GraphRepositoryEntity;
    readonly identifier: string;
    readonly selectSql: string;
    readonly selectParameters: readonly unknown[];
    readonly insertSql: string;
    readonly insertParameters: readonly unknown[];
    readonly value: unknown;
  }
): void {
  const record = canonicalRecord(options.value);
  const existing = database
    .prepare(options.selectSql)
    .get(...options.selectParameters) as
    | { readonly content_hash: unknown; readonly json: unknown }
    | undefined;

  if (existing !== undefined) {
    if (existing.content_hash === record.hash && existing.json === record.json) {
      return;
    }
    throw new GraphRepositoryConflictError(
      options.entity,
      options.identifier
    );
  }

  database
    .prepare(options.insertSql)
    .run(...options.insertParameters, record.json, record.hash);
}

/** Durable SQLite repository for one complete, versioned evidence-graph run. */
export class GraphRepository {
  readonly databasePath: string;
  readonly #database: Database.Database;
  #closed = false;

  constructor(databasePath: string) {
    if (databasePath.length === 0) {
      throw new TypeError("Graph database path must not be empty.");
    }
    this.databasePath = databasePath;
    this.#database = new Database(databasePath);
    try {
      applyMigrations(this.#database);
    } catch (error) {
      this.#database.close();
      this.#closed = true;
      throw error;
    }
  }

  writeRun(input: GraphRepositoryWrite): void {
    this.#assertOpen();
    const validated = validateWrite(input);

    try {
      this.#database.transaction(() => {
        this.#insertRunManifest(validated.runManifest);
        for (const node of validated.graph.nodes) {
          this.#insertNode(validated.runManifest.runId, node);
        }
        for (const edge of validated.graph.edges) {
          this.#insertEdge(validated.runManifest.runId, edge);
        }
        for (const finding of validated.findings) {
          this.#insertFinding(validated.runManifest.runId, finding);
        }
        for (const residual of validated.graph.residualCandidates) {
          this.#insertResidual(validated.runManifest.runId, residual);
        }
      })();
    } catch (error) {
      if (
        error instanceof GraphRepositoryConflictError ||
        error instanceof GraphRepositoryIntegrityError
      ) {
        throw error;
      }
      const code = sqliteErrorCode(error);
      if (code?.startsWith("SQLITE_CONSTRAINT") === true) {
        throw new GraphRepositoryIntegrityError(
          `SQLite rejected the graph transaction (${code})`,
          error
        );
      }
      throw error;
    }
  }

  insertRunGraph(
    runManifest: unknown,
    graph: unknown,
    findings: readonly unknown[]
  ): void {
    this.writeRun({ runManifest, graph, findings });
  }

  readRun(runIdInput: unknown): PersistedGraphRun | null {
    const runManifest = this.readRunManifest(runIdInput);
    if (runManifest === null) return null;

    const persistedRun = {
      runManifest,
      graph: this.#readGraph(runManifest),
      findings: this.#readFindings(runManifest.runId)
    };
    validateGraphRelations(persistedRun.graph, persistedRun.findings);
    return persistedRun;
  }

  readRunManifest(runIdInput: unknown): RunManifest | null {
    this.#assertOpen();
    const runId = RunIdSchema.parse(runIdInput);
    const row = this.#database
      .prepare(
        `SELECT run_id AS identifier, manifest_json AS json, content_hash
         FROM run_manifests WHERE run_id = ?`
      )
      .get(runId) as StoredCanonicalRow | undefined;
    if (row === undefined) return null;

    const manifest = decodeStored(row, RunManifestSchema, `run ${runId}`);
    assertSame(
      manifest.runId,
      requireString(row.identifier, `run ${runId} identifier is not text`),
      `run ${runId} manifest ID does not match its database key`
    );
    return manifest;
  }

  readGraph(runIdInput: unknown): EvidenceGraph | null {
    const manifest = this.readRunManifest(runIdInput);
    return manifest === null ? null : this.#readGraph(manifest);
  }

  readFindings(runIdInput: unknown): readonly Finding[] {
    this.#assertOpen();
    const runId = RunIdSchema.parse(runIdInput);
    return this.#readFindings(runId);
  }

  close(): void {
    if (!this.#closed) {
      this.#database.close();
      this.#closed = true;
    }
  }

  #assertOpen(): void {
    if (this.#closed) {
      throw new GraphRepositoryIntegrityError("the database is closed");
    }
  }

  #insertRunManifest(manifest: RunManifest): void {
    insertCanonical(this.#database, {
      entity: "run manifest",
      identifier: manifest.runId,
      selectSql:
        "SELECT manifest_json AS json, content_hash FROM run_manifests WHERE run_id = ?",
      selectParameters: [manifest.runId],
      insertSql:
        "INSERT INTO run_manifests (run_id, manifest_json, content_hash) VALUES (?, ?, ?)",
      insertParameters: [manifest.runId],
      value: manifest
    });
  }

  #insertNode(runId: string, node: GraphNode): void {
    insertCanonical(this.#database, {
      entity: "graph node",
      identifier: node.stateId,
      selectSql:
        "SELECT node_json AS json, content_hash FROM graph_nodes WHERE run_id = ? AND state_id = ?",
      selectParameters: [runId, node.stateId],
      insertSql:
        "INSERT INTO graph_nodes (run_id, state_id, node_json, content_hash) VALUES (?, ?, ?, ?)",
      insertParameters: [runId, node.stateId],
      value: node
    });
  }

  #insertEdge(runId: string, edge: GraphEdge): void {
    insertCanonical(this.#database, {
      entity: "graph edge",
      identifier: edge.edgeId,
      selectSql:
        "SELECT edge_json AS json, content_hash FROM graph_edges WHERE run_id = ? AND edge_id = ?",
      selectParameters: [runId, edge.edgeId],
      insertSql: `INSERT INTO graph_edges
        (run_id, edge_id, source_state_id, target_state_id, edge_json, content_hash)
        VALUES (?, ?, ?, ?, ?, ?)`,
      insertParameters: [
        runId,
        edge.edgeId,
        edge.sourceStateId,
        edge.targetStateId
      ],
      value: edge
    });
  }

  #insertFinding(runId: string, finding: Finding): void {
    insertCanonical(this.#database, {
      entity: "finding",
      identifier: finding.findingId,
      selectSql:
        "SELECT finding_json AS json, content_hash FROM findings WHERE run_id = ? AND finding_id = ?",
      selectParameters: [runId, finding.findingId],
      insertSql: `INSERT INTO findings
        (run_id, finding_id, finding_signature, finding_json, content_hash)
        VALUES (?, ?, ?, ?, ?)`,
      insertParameters: [runId, finding.findingId, finding.findingSignature],
      value: finding
    });
  }

  #insertResidual(runId: string, residual: ResidualCandidate): void {
    insertCanonical(this.#database, {
      entity: "residual candidate",
      identifier: residual.residualId,
      selectSql: `SELECT residual_json AS json, content_hash
        FROM residual_candidates WHERE run_id = ? AND residual_id = ?`,
      selectParameters: [runId, residual.residualId],
      insertSql: `INSERT INTO residual_candidates
        (run_id, residual_id, state_id, residual_json, content_hash)
        VALUES (?, ?, ?, ?, ?)`,
      insertParameters: [runId, residual.residualId, residual.stateId],
      value: residual
    });
  }

  #readGraph(manifest: RunManifest): EvidenceGraph {
    const nodeRows = this.#database
      .prepare(
        `SELECT state_id AS identifier, node_json AS json, content_hash
         FROM graph_nodes WHERE run_id = ? ORDER BY state_id`
      )
      .all(manifest.runId) as StoredCanonicalRow[];
    const nodes = nodeRows.map((row) => {
      const node = decodeStored(row, GraphNodeSchema, "graph node");
      assertSame(
        node.stateId,
        requireString(row.identifier, "graph node identifier is not text"),
        `graph node ${node.stateId} does not match its database key`
      );
      return node;
    });

    const edgeRows = this.#database
      .prepare(
        `SELECT edge_id AS identifier, source_state_id, target_state_id,
                edge_json AS json, content_hash
         FROM graph_edges WHERE run_id = ? ORDER BY edge_id`
      )
      .all(manifest.runId) as StoredEdgeRow[];
    const edges = edgeRows.map((row) => {
      const edge = decodeStored(row, GraphEdgeSchema, "graph edge");
      assertSame(
        edge.edgeId,
        requireString(row.identifier, "graph edge identifier is not text"),
        `graph edge ${edge.edgeId} does not match its database key`
      );
      assertSame(
        edge.sourceStateId,
        requireString(row.source_state_id, "graph edge source ID is not text"),
        `graph edge ${edge.edgeId} source does not match its indexed value`
      );
      if (edge.targetStateId !== row.target_state_id) {
        throw new GraphRepositoryIntegrityError(
          `graph edge ${edge.edgeId} target does not match its indexed value`
        );
      }
      return edge;
    });

    const residualRows = this.#database
      .prepare(
        `SELECT residual_id AS identifier, state_id,
                residual_json AS json, content_hash
         FROM residual_candidates WHERE run_id = ? ORDER BY residual_id`
      )
      .all(manifest.runId) as StoredResidualRow[];
    const residualCandidates = residualRows.map((row) => {
      const residual = decodeStored(
        row,
        ResidualCandidateSchema,
        "residual candidate"
      );
      assertSame(
        residual.residualId,
        requireString(row.identifier, "residual identifier is not text"),
        `residual ${residual.residualId} does not match its database key`
      );
      assertSame(
        residual.stateId,
        requireString(row.state_id, "residual state ID is not text"),
        `residual ${residual.residualId} state does not match its indexed value`
      );
      return residual;
    });

    try {
      return EvidenceGraphSchema.parse({
        schemaVersion: manifest.schemaVersion,
        artifactType: "evidence-graph",
        runId: manifest.runId,
        normalizationVersion: manifest.normalizationVersion,
        nodes,
        edges,
        residualCandidates
      });
    } catch (error) {
      throw new GraphRepositoryIntegrityError(
        `run ${manifest.runId} cannot be reconstructed as an evidence graph`,
        error
      );
    }
  }

  #readFindings(runId: string): readonly Finding[] {
    const rows = this.#database
      .prepare(
        `SELECT finding_id AS identifier, finding_signature,
                finding_json AS json, content_hash
         FROM findings WHERE run_id = ? ORDER BY finding_id`
      )
      .all(runId) as StoredFindingRow[];

    return rows.map((row) => {
      const finding = decodeStored(row, FindingSchema, "finding");
      assertSame(
        finding.findingId,
        requireString(row.identifier, "finding identifier is not text"),
        `finding ${finding.findingId} does not match its database key`
      );
      assertSame(
        finding.findingSignature,
        requireString(
          row.finding_signature,
          "finding signature is not text"
        ),
        `finding ${finding.findingId} signature does not match its indexed value`
      );
      if (
        finding.replay.recipe !== null &&
        finding.replay.recipe.runId !== runId
      ) {
        throw new GraphRepositoryIntegrityError(
          `finding ${finding.findingId} belongs to a different run`
        );
      }
      return finding;
    });
  }
}

export function openGraphRepository(databasePath: string): GraphRepository {
  return new GraphRepository(databasePath);
}
