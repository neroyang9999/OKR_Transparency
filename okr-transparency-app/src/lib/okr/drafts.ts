import { createHash, randomUUID } from "crypto";
import { promises as fs } from "fs";
import path from "path";
import { dataDir } from "../storage/data-dir";
import { draftToRecords, filterDraftByOwner, mergeDraftByOwner, normalizeDraft, reconcileDraftProgress, recordsToDraft, refreshObjectiveAfterCheckIn, validateDraft, type OkrDraft } from "./edit-types";
import { readOkrSnapshotState, SnapshotConflictError, writeOkrSnapshot } from "./store";
import type { OkrRecord, OkrSnapshot } from "./types";
import { documentIdFromParts } from "../storage/document-ids";
import { commitFirestoreDocuments, FirestorePreconditionError, listFirestoreCollection, readFirestoreDocument, readFirestoreDocumentWithMetadata, writeFirestoreDocument } from "../storage/firestore";
import { isFirestoreStorageEnabled } from "../storage/mode";
import { readAdminConfig, type AdminConfig } from "../admin/config";
import { adminTeamNameCandidates, resolveAdminTeamName } from "../admin/team-rename";
import { validateOkrGraph, validateOkrRecordQuality } from "./graph-validation";
import { buildPublicationCandidate } from "./publication-candidate";
import { readSnapshotVersion, writeSnapshotVersion, type SnapshotVersion } from "./snapshot-versions";
import { canonicalOwnerName } from "../team-names";
import type { OkrOwnerScope } from "./owner-scope";
import { writeAppLog } from "../app-log";
import { prepareNoteWrite, writeProgressNote, type ProgressNote } from "./progress-notes";
import { engineeringTargets, referencesMaster } from "../engineering/team-targets";
import { getAlignmentOptions } from "./alignment-candidates";
import { previewEnabled } from "../engineering/preview";
import { organizationForQuarter, visibleQuarterRecords } from "../team-organization";

const draftPath = path.join(dataDir, "okr-drafts.json");
const periodSnapshotPath = path.join(dataDir, "okr-period-snapshots.json");
const snapshotWriteAttempts = 6;

// Writers that lose a race together would retry together and collide again —
// a quarter's kickoff has many teams publishing at once. A short random pause,
// growing with each attempt, lets them land one after another.
function pauseBeforeRetry(attempt: number) {
  return new Promise((resolve) => setTimeout(resolve, Math.random() * 60 * attempt));
}

type DraftFile = {
  version: 1;
  drafts: OkrDraft[];
};

type StoredPeriodSnapshot = {
  periodId: string;
  updatedAt: string;
  records: OkrRecord[];
  /** Written by a build that treats this document as the period's source of truth. */
  authoritative?: true;
};

type PeriodSnapshotFile = {
  version: 1;
  periods: StoredPeriodSnapshot[];
};

type PeriodSnapshotState = {
  records: OkrRecord[] | null;
  updatedAt: string | null;
  /** Lock token for `writePeriodRecords`; "missing" means nothing has been stored yet. */
  revision: string;
};

// The action center only needs saved drafts. Missing teams must not re-read the period snapshot.
export async function readStoredDraft(team: string, periodId: string, config: AdminConfig): Promise<OkrDraft | null> {
  const resolvedTeam = resolveAdminTeamName(config, team);
  const teamCandidates = adminTeamNameCandidates(config, resolvedTeam);
  if (isFirestoreStorageEnabled()) {
    for (const candidate of teamCandidates) {
      const existing = await readFirestoreDocument<OkrDraft>(draftDocumentPath(candidate, periodId));
      if (existing) return canonicalizeDraft(existing, resolvedTeam);
    }
  } else {
    const file = await readDraftFile();
    const acceptedTeams = new Set(teamCandidates);
    const existing = file.drafts.find((draft) => acceptedTeams.has(draft.team) && draft.periodId === periodId);
    if (existing) return canonicalizeDraft(existing, resolvedTeam);
  }

  return null;
}

export async function readDraft(team: string, periodId: string): Promise<OkrDraft> {
  const config = organizationForQuarter(await readAdminConfig(), periodId);
  const stored = await readStoredDraft(team, periodId, config);
  if (stored) return stored;
  const resolvedTeam = resolveAdminTeamName(config, team);
  // A period nobody has published into starts blank. Seeding it from another
  // period's records would carry last quarter's objectives, ids included, into
  // this quarter's draft.
  const state = await readPeriodSnapshotState(periodId, config);
  return { ...recordsToDraft(state.records ?? [], resolvedTeam, periodId), updatedAt: state.updatedAt ?? "" };
}

export class DraftConflictError extends Error {
  constructor(message = "草稿已更新，请先复制未保存的内容，再刷新核对。Draft changed. Copy your edits and reload.") {
    super(message);
  }
}

export async function writeDraft(draft: OkrDraft, teamOwner = draft.team, forceOwner = true, preserveStatus = false, expected?: string) {
  const normalizedDraft = normalizeDraft(draft, teamOwner, forceOwner);
  const nextDraft: OkrDraft = {
    ...normalizedDraft,
    updatedAt: new Date(Math.max(Date.now(), (Date.parse(expected || "") || 0) + 1)).toISOString(),
    objectives: preserveStatus
      ? normalizedDraft.objectives
      : normalizedDraft.objectives.map((objective) => ({ ...objective, status: "draft" }))
  };

  if (isFirestoreStorageEnabled()) {
    const documentPath = draftDocumentPath(draft.team, draft.periodId);
    const stored = expected === undefined ? null : await readFirestoreDocumentWithMetadata<OkrDraft>(documentPath);
    if (stored && stored.value.updatedAt !== expected) throw new DraftConflictError();
    try {
      await writeFirestoreDocument(documentPath, nextDraft, expected === undefined ? {} :
        stored ? { updateTime: stored.updateTime } : { exists: false });
    } catch (error) {
      if (error instanceof FirestorePreconditionError) throw new DraftConflictError();
      throw error;
    }
    return nextDraft;
  }

  await serializePeriodFileWrite(async () => {
    const file = await readDraftFile();
    const index = file.drafts.findIndex(item => item.team === draft.team && item.periodId === draft.periodId);
    if (index >= 0 && expected !== undefined && file.drafts[index].updatedAt !== expected) throw new DraftConflictError();
    if (index >= 0) file.drafts[index] = nextDraft;
    else file.drafts.push(nextDraft);
    const temporaryPath = `${draftPath}.${process.pid}-${Date.now()}.tmp`;
    await fs.mkdir(dataDir, { recursive: true });
    await fs.writeFile(temporaryPath, JSON.stringify(file, null, 2), "utf8");
    await replaceFile(temporaryPath, draftPath);
  });
  return nextDraft;
}

export function recordRevision(row: OkrRecord) {
  const sorted = JSON.stringify(row, (_, value) => value && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([a],[b]) => a.localeCompare(b))) : value);
  return createHash("sha256").update(sorted).digest("hex");
}

function inScope(row: OkrRecord, scope: OkrOwnerScope) {
  return (row.objective_scope ?? "team") === scope.objectiveScope &&
    (scope.objectiveScope === "team" || row.owner_email?.toLowerCase() === scope.ownerEmail?.toLowerCase());
}

export async function writeOwnerScopedDraft(draft: OkrDraft, ownerScope: OkrOwnerScope) {
  const current = await readDraft(draft.team, draft.periodId);
  if (draft.updatedAt !== current.updatedAt) throw new DraftConflictError();
  const records = await readPeriodRecords(draft.periodId) ?? [];
  const previous = filterDraftByOwner(current, ownerScope.aliases, ownerScope.owner, ownerScope);
  const { unresolved } = reconcileDraftProgress(previous, records);
  const incoming = new Map(draft.objectives.flatMap(o => o.keyResults.map(k => [k.id, k] as const)));
  for (const id of unresolved) {
    const kr = incoming.get(id);
    const score = records.find(row => row.okr_id === id)?.score;
    const live = score == null ? null : Number((score * 100).toFixed(8));
    if (!kr || kr.progressBasis?.value !== live || (kr.progress !== live && kr.progressEdit?.from !== live)) {
      throw new DraftConflictError("请先选择保留哪一版进度。Resolve progress differences before saving.");
    }
  }
  for (const objective of previous.objectives) for (const old of objective.keyResults) {
    const kr = incoming.get(old.id);
    if (!kr) continue;
    if (kr.weight !== old.weight || old.weightEdited) kr.weightEdited = true;
    // Published drafts saved by an already-open editor can lag behind a check-in.
    if (!kr.progressBasis && objective.status === "published") kr.progressBasis = {value: old.progress};
  }
  const merged = mergeDraftByOwner(current, draft, ownerScope.owner, ownerScope.aliases, "draft", ownerScope);
  const removed = new Set(merged.removedIds);
  const revisions = { ...current.removalRevisions };
  for (const row of records) {
    if (row.team !== draft.team || !inScope(row, ownerScope) || !removed.has(row.okr_id)) continue;
    if (!current.removedIds?.includes(row.okr_id)) {
      const expected = draft.removalRevisions?.[row.okr_id];
      if (expected && expected !== recordRevision(row)) throw new DraftConflictError("删除项已有新进展，请刷新核对。");
      const reference = records.find(other => other.aligned_to_id === row.okr_id &&
        !(other.team === draft.team && inScope(other, ownerScope) && removed.has(other.okr_id)));
      if (reference) throw new DraftConflictError(`${reference.team} · ${reference.okr_id} 仍引用 ${row.okr_id}，请先重新对齐。Reassign the alignment before deleting.`);
      revisions[row.okr_id] = recordRevision(row);
    }
  }
  merged.removalRevisions = Object.fromEntries(Object.entries(revisions).filter(([id]) => removed.has(id)));
  return writeDraft(merged, ownerScope.owner, false, true, current.updatedAt);
}

export async function validatePeriodGraph(period: string, rows: OkrRecord[], changed: OkrRecord[] = [], previous: OkrRecord[] = []) {
  const master = referencesMaster(rows) ? await engineeringTargets(period, false) : [];
  const graph = [...rows, ...master];
  const result = validateOkrGraph(graph);
  // Keep existing historical references. New links must also pass the picker scope at publish time.
  const before = new Map(previous.map(row => [row.okr_id, row.aligned_to_id]));
  const links = changed.filter(row => row.aligned_to_id && row.aligned_to_id !== before.get(row.okr_id));
  if (links.length) {
    const config = organizationForQuarter(await readAdminConfig(), period);
    const allowed = new Set(getAlignmentOptions(graph, links[0].team, config, links[0].objective_scope ?? "team").map(o => o.id));
    for (const row of links) {
      if (!allowed.has(row.aligned_to_id!)) {
        result.errors.push(`${row.okr_id}: 对齐目标不可用，请重新选择。Choose an available alignment target.`);
      }
    }
  }
  return result;
}

export async function publishDraft(team: string, periodId: string, teamOwner = team, ownerScope?: OkrOwnerScope, actor = teamOwner, expected?: string): Promise<{ snapshot: OkrSnapshot; errors: string[]; warnings: string[] }> {
  const draft = await readDraft(team, periodId);
  if (expected !== undefined && draft.updatedAt !== expected) throw new DraftConflictError();
  const publishableDraft = ownerScope ? filterDraftByOwner(draft, ownerScope.aliases, ownerScope.owner, ownerScope) : draft;
  const validation = validateDraft(publishableDraft);
  if (validation.errors.length > 0) {
    return { snapshot: await readPeriodSnapshot(periodId), ...validation };
  }

  const normalizedDraft = normalizeDraft(publishableDraft, ownerScope?.owner ?? teamOwner, false);

  // Every team publishes into the period's one shared snapshot document, so
  // simultaneous publishes from unrelated teams collide on its optimistic lock.
  // Rebuilding the candidate against freshly read records and retrying keeps
  // that collision invisible instead of asking the user to republish.
  for (let attempt = 1; ; attempt += 1) {
    const currentState = await readPeriodSnapshotState(periodId);
    const currentRecords = currentState.records ?? [];
    for (const row of currentRecords) {
      if (row.team !== team || (ownerScope && !inScope(row, ownerScope)) || !draft.removedIds?.includes(row.okr_id)) continue;
      if (draft.removalRevisions?.[row.okr_id] !== recordRevision(row)) {
        throw new DraftConflictError(`${row.okr_id} 已更新，请刷新并重新确认删除。Refresh and review the deletion.`);
      }
    }
    const {draft: reconciled, unresolved} = reconcileDraftProgress(normalizedDraft, currentRecords);
    if (unresolved.length) {
      throw new DraftConflictError("KR 进度已被更新，未发布。请重新打开草稿核对进度。Progress changed. Reopen the draft before publishing.");
    }
    const publishedRecords = draftToRecords(reconciled, ownerScope?.owner ?? teamOwner, false, currentRecords);
    const candidate = buildPublicationCandidate(currentRecords, publishedRecords, {
      team,
      removedIds: draft.removedIds ?? [],
      ownerAliases: ownerScope?.aliases,
      objectiveScope: ownerScope?.objectiveScope,
      ownerEmail: ownerScope?.ownerEmail
    });
    const nextPeriodRecords = candidate.records;
    const message = `Published ${team} OKR from page editor`;
    const graphValidation = await validatePeriodGraph(periodId, nextPeriodRecords, publishedRecords, currentRecords);
    const qualityValidation = validateOkrRecordQuality(publishedRecords);
    if (graphValidation.errors.length > 0 || qualityValidation.errors.length > 0) {
      return {
        snapshot: buildPeriodSnapshot(periodId, currentRecords, currentState.updatedAt ?? new Date().toISOString(), "Publish rejected"),
        errors: [...graphValidation.errors, ...qualityValidation.errors],
        warnings: [...validation.warnings, ...candidate.warnings, ...graphValidation.warnings, ...qualityValidation.warnings]
      };
    }

    for (const objective of reconciled.objectives) {
      for (const kr of objective.keyResults) {
        delete kr.progressEdit;
        delete kr.progressBasis;
        delete kr.weightEdited;
      }
    }
    const publishedDraft = ownerScope
      ? mergeDraftByOwner(draft, reconciled, ownerScope.owner, ownerScope.aliases, "published", ownerScope)
      : { ...draft, objectives: reconciled.objectives.map(objective => ({ ...objective, status: "published" as const })) };
    const remaining = new Set(nextPeriodRecords.map(record => record.okr_id));
    publishedDraft.removedIds = draft.removedIds?.filter(id => remaining.has(id)) ?? [];
    publishedDraft.removalRevisions = Object.fromEntries(Object.entries(draft.removalRevisions ?? {}).filter(([id]) => remaining.has(id)));
    try {
      await writePeriodRecords(periodId, nextPeriodRecords, currentState.revision, {
        team, actor, before: currentRecords, draft: publishedDraft
      });
    } catch (error) {
      if (error instanceof SnapshotConflictError && attempt < snapshotWriteAttempts) {
        await pauseBeforeRetry(attempt);
        continue;
      }
      throw error;
    }
    await mirrorDefaultPeriodSnapshot(periodId, nextPeriodRecords, message);
    return {
      snapshot: buildPeriodSnapshot(periodId, nextPeriodRecords, new Date().toISOString(), message),
      errors: [],
      warnings: [...validation.warnings, ...candidate.warnings, ...graphValidation.warnings, ...qualityValidation.warnings]
    };
  }
}

export function rollbackRevision(rows: OkrRecord[]) {
  return createHash("sha256").update(JSON.stringify(rows.map(recordRevision).sort())).digest("hex");
}

export async function rollbackTeamVersion(versionId: string, expected: string, actor: string) {
  const version = await readSnapshotVersion(versionId);
  if (!version) throw new Error("Snapshot version not found");
  const { team, periodId } = version;
  const current = await readPeriodSnapshotState(periodId);
  const before = current.records ?? [];
  const isTeam = (row: OkrRecord) => row.team === team && row.objective_scope !== "member";
  if (!expected || rollbackRevision(before.filter(isTeam)) !== expected) {
    throw new DraftConflictError("当前团队数据已变化，请重新预览。");
  }
  const restored = version.records.filter(isTeam);

  const records = [...before.filter(row => !isTeam(row)), ...restored];
  const validation = await validatePeriodGraph(periodId, records);
  if (validation.errors.length) throw new Error(validation.errors[0]);
  const draft = await readDraft(team, periodId);
  if (draft.objectives.some(o => o.objectiveScope !== "member" && o.status === "draft") ||
      draft.removedIds?.some(id => before.some(row => isTeam(row) && row.okr_id === id))) {
    throw new DraftConflictError("团队有未发布的修改，请先处理团队草稿。");
  }
  if (rollbackRevision(restored) === expected) throw new DraftConflictError("团队目标未变化，无需回滚。");
  draft.objectives = [...draft.objectives.filter(o => o.objectiveScope === "member"),
    ...recordsToDraft(restored, team, periodId).objectives];
  await writePeriodRecords(periodId, records, current.revision, { team, actor, before, draft });
  await mirrorDefaultPeriodSnapshot(periodId, records, `Rolled back ${team} ${periodId}`);
  return version;
}

export async function updatePublishedRecordProgress(input: {
  periodId: string;
  team: string;
  recordId: string;
  actual?: string;
  progress?: number | null;
  confidence?: OkrSnapshot["records"][number]["confidence"];
  risks?: string;
  expected?: Pick<OkrRecord, "actual" | "score" | "confidence" | "risks" | "owner">;
  note?: ProgressNote;
  previousNoteAt?: string | null;
  actor: string;
}) {
  if (input.progress !== undefined && input.progress !== null && (!Number.isFinite(input.progress) || input.progress < 0 || input.progress > 100)) {
    throw new Error("Progress must be between 0 and 100");
  }

  const today = new Date().toISOString().slice(0, 10);
  const updateRecord = (record: OkrSnapshot["records"][number]) => record.okr_id === input.recordId ? {
    ...record,
    actual: input.actual !== undefined ? input.actual.trim() : record.actual,
    score: input.progress !== undefined ? (input.progress === null ? null : input.progress / 100) : record.score,
    confidence: input.confidence ?? record.confidence,
    risks: input.risks !== undefined ? input.risks.trim() : record.risks,
    localized: input.risks !== undefined && input.risks.trim() !== record.risks && record.localized?.risks
      ? {...record.localized, risks:undefined} : record.localized,
    progress_revision: randomUUID(),
    last_update: today
  } : record;

  // Weekly check-ins land in bursts around review meetings and contend for the
  // same snapshot lock as publishing, so re-read and retry rather than making
  // the reviewer re-enter their numbers.
  for (let attempt = 1; ; attempt += 1) {
    const currentState = await readPeriodSnapshotState(input.periodId);
    const currentPeriodRecords = currentState.records ?? [];
    const currentRecord = currentPeriodRecords.find((record) => record.okr_id === input.recordId && record.team === input.team);
    if (!currentRecord) throw new Error("Published OKR record not found");
    if (!currentRecord.kr) throw new Error("Progress values must be updated on a KR");

    const previous = input.expected;
    if (previous && (previous.actual !== currentRecord.actual || previous.score !== currentRecord.score ||
        previous.confidence !== currentRecord.confidence || previous.risks !== currentRecord.risks ||
        previous.owner !== currentRecord.owner)) {
      throw new SnapshotConflictError();
    }
    const nextPeriodRecords = currentPeriodRecords.map(updateRecord);
    refreshObjectiveAfterCheckIn(nextPeriodRecords, currentRecord);
    const validation = await validatePeriodGraph(input.periodId, nextPeriodRecords);
    if (validation.errors.length > 0) throw new Error(validation.errors[0]);

    try {
      await writePeriodRecords(input.periodId, nextPeriodRecords, currentState.revision, {
        team: input.team, actor: input.actor, before: currentPeriodRecords, note: input.note, previousNoteAt: input.previousNoteAt
      });
    } catch (error) {
      if (error instanceof SnapshotConflictError && attempt < snapshotWriteAttempts) {
        await pauseBeforeRetry(attempt);
        continue;
      }
      throw error;
    }

    await mirrorDefaultPeriodSnapshot(input.periodId, nextPeriodRecords, `Updated ${input.recordId} progress`);
    return;
  }
}

/**
 * Period snapshots are the only source of a period's records, the default
 * period included. `okrSnapshots/current` carries no period of its own, so
 * reading it as "the default period" serves the wrong quarter the moment the
 * default moves on.
 */
export async function readPeriodRecords(periodId: string, config?: AdminConfig) {
  return (await readPeriodSnapshotState(periodId, config)).records;
}

export async function readPeriodSnapshot(periodId: string): Promise<OkrSnapshot> {
  const state = await readPeriodSnapshotState(periodId);
  return buildPeriodSnapshot(periodId, visibleQuarterRecords(periodId, state.records ?? []), state.updatedAt ?? new Date().toISOString(), `Period ${periodId}`);
}

export async function readPeriodSnapshotState(periodId: string, knownConfig?: AdminConfig): Promise<PeriodSnapshotState> {
  if (previewEnabled() && periodId === "2027-q1") {
    const { projectPreview, previewData } = await import("../engineering/projection");
    const records = projectPreview(await previewData());
    return { records, updatedAt: null, revision: "local-preview" };
  }
  const config = knownConfig ?? organizationForQuarter(await readAdminConfig(), periodId);
  const { stored, revision } = isFirestoreStorageEnabled()
    ? await readFirestorePeriodSnapshot(periodId)
    : await readFilePeriodSnapshot(periodId);

  if (stored) {
    const records = stored.authoritative
      ? stored.records
      : await readOldBuildCurrentRecords(periodId, config) ?? stored.records;
    return {
      records: records.map((record) => canonicalizeRecord(record, config)),
      updatedAt: stored.updatedAt,
      revision
    };
  }

  // Deployments older than period snapshots kept the default period only in
  // `current`. Once any period snapshot exists that cannot be the case, and a
  // period without one is simply empty.
  const legacyRecords = await anyPeriodSnapshotStored() ? null : await readOldBuildCurrentRecords(periodId, config);
  return {
    records: legacyRecords?.map((record) => canonicalizeRecord(record, config)) ?? null,
    updatedAt: null,
    revision
  };
}

async function readFirestorePeriodSnapshot(periodId: string) {
  const result = await readFirestoreDocumentWithMetadata<StoredPeriodSnapshot>(periodDocumentPath(periodId));
  return { stored: result?.value ?? null, revision: result?.updateTime ?? "missing" };
}

async function readFilePeriodSnapshot(periodId: string) {
  const { file, revision } = await readPeriodSnapshotFileState();
  return { stored: file.periods.find((period) => period.periodId === periodId) ?? null, revision };
}

/**
 * Earlier builds treated `okrSnapshots/current` as the default period's source
 * of truth and rewrote its period snapshot afterwards without a lock, so under
 * concurrent check-ins the period snapshot can have lost an update that
 * `current` kept. Until this build first writes the period (marking it
 * authoritative), the old build's `current` is the better copy. It is
 * recognisable by carrying no period stamp, and it can only describe the
 * default period: the old build wrote it for nothing else.
 */
async function readOldBuildCurrentRecords(periodId: string, config: AdminConfig) {
  if (periodId !== config.defaultPeriodId) return null;
  const { snapshot, revision } = await readOkrSnapshotState();
  if (revision === "missing" || snapshot.meta.periodId) return null;
  return snapshot.records;
}

async function anyPeriodSnapshotStored() {
  if (isFirestoreStorageEnabled()) return (await listFirestoreCollection("okrPeriodSnapshots", 1)).length > 0;
  return (await readPeriodSnapshotFileState()).file.periods.length > 0;
}

/**
 * This build reads `okrSnapshots/current` only to take over from an older build
 * (see `readOldBuildCurrentRecords`); it is kept in step with the default
 * period so that rolling back to a build that still reads it shows today's
 * data. The period stamp marks it as a mirror. A failed write must not fail a
 * change that has already landed in the period snapshot.
 */
async function mirrorDefaultPeriodSnapshot(periodId: string, records: OkrRecord[], message: string) {
  try {
    if (periodId !== (await readAdminConfig()).defaultPeriodId) return;
    await writeOkrSnapshot(buildPeriodSnapshot(periodId, records, new Date().toISOString(), message));
  } catch (error) {
    await writeAppLog({
      level: "warn",
      scope: "okr",
      event: "current_snapshot_mirror_failed",
      message: "Could not mirror the default period into okrSnapshots/current",
      details: { periodId, error: error instanceof Error ? error.message : String(error) }
    }).catch(() => undefined);
  }
}

function buildPeriodSnapshot(periodId: string, records: OkrRecord[], lastSyncedAt: string, message: string): OkrSnapshot {
  return {
    version: 1,
    meta: {
      status: records.length > 0 ? "ok" : "empty",
      source: "snapshot",
      lastSyncedAt,
      message,
      rowCount: records.length,
      periodId
    },
    records
  };
}

async function readDraftFile(): Promise<DraftFile> {
  try {
    const text = await fs.readFile(draftPath, "utf8");
    const parsed = JSON.parse(text) as DraftFile;
    if (!Array.isArray(parsed.drafts)) throw new Error("Invalid draft file");
    return parsed;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { version: 1, drafts: [] };
    throw error;
  }
}

/**
 * Every period shares one local file, so its lock token covers the whole file:
 * a write to any period invalidates readers of all of them. That only costs a
 * retry, and it is what keeps the read-modify-write of the file from losing
 * another period's update. The token is the content itself — a check-in can
 * change a digit without changing the size, inside one timestamp tick.
 */
async function readPeriodSnapshotFileState(): Promise<{ file: PeriodSnapshotFile; revision: string }> {
  try {
    const text = await fs.readFile(periodSnapshotPath, "utf8");
    const parsed = JSON.parse(text) as PeriodSnapshotFile;
    if (!Array.isArray(parsed.periods)) throw new Error("Invalid period snapshot file");
    return {
      file: parsed,
      revision: createHash("sha1").update(text).digest("hex")
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { file: { version: 1, periods: [] }, revision: "missing" };
    throw error;
  }
}

// Requests overlap inside one server process. Without a queue, two writers can
// both pass the revision check and then interleave their writes, leaving the
// file with one write's tail after the other's end.
let periodFileWrites: Promise<unknown> = Promise.resolve();

function serializePeriodFileWrite(write: () => Promise<void>) {
  const next = periodFileWrites.then(write, write);
  periodFileWrites = next.catch(() => undefined);
  return next;
}

/**
 * Pass the `revision` read alongside the records being replaced; the write is
 * refused with `SnapshotConflictError` if anyone else wrote the period since.
 */
type PeriodChange = {
  team: string;
  actor: string;
  before: OkrRecord[];
  draft?: OkrDraft;
  note?: ProgressNote;
  previousNoteAt?: string | null;
};

export async function writePeriodRecords(periodId: string, records: OkrRecord[], expectedRevision?: string, change?: PeriodChange) {
  const { note, draft } = change ?? {};
  const version: SnapshotVersion | undefined = change && {
    id: documentIdFromParts([periodId, change.team, randomUUID()]),
    periodId, team: change.team, actor: change.actor, createdAt: new Date().toISOString(),
    records: change.before.filter(row => row.team === change.team)
  };
  const nextDraft = draft && { ...draft, updatedAt: new Date(Math.max(Date.now(), (Date.parse(draft.updatedAt) || 0) + 1)).toISOString() };
  const nextPeriod: StoredPeriodSnapshot = { periodId, updatedAt: new Date().toISOString(), records, authoritative: true };
  if (isFirestoreStorageEnabled()) {
    try {
      const condition = expectedRevision === "missing" ? {exists:false}
        : expectedRevision ? {updateTime:expectedRevision} : undefined;
      const writes: Parameters<typeof commitFirestoreDocuments>[0] = [
        { path: periodDocumentPath(periodId), value: nextPeriod, currentDocument: condition }
      ];
      if (version) writes.push({ path: "okrSnapshotVersions/" + version.id, value: version, currentDocument: { exists: false } });
      if (draft && nextDraft) {
        const path = draftDocumentPath(draft.team, periodId);
        const stored = await readFirestoreDocumentWithMetadata<OkrDraft>(path);
        if (stored && stored.value.updatedAt !== draft.updatedAt) throw new DraftConflictError();
        writes.push({ path, value: nextDraft, currentDocument: stored ? {updateTime: stored.updateTime} : {exists: false} });
      }
      if (note) writes.push(await prepareNoteWrite(note, change?.previousNoteAt));
      await commitFirestoreDocuments(writes);
    } catch (error) {
      if (error instanceof FirestorePreconditionError) throw new SnapshotConflictError();
      throw error;
    }
    return;
  }

  await serializePeriodFileWrite(async () => {
    const { file, revision } = await readPeriodSnapshotFileState();
    if (expectedRevision && revision !== expectedRevision) throw new SnapshotConflictError();
    const index = file.periods.findIndex((period) => period.periodId === periodId);
    const periods = index >= 0
      ? file.periods.map((period, periodIndex) => periodIndex === index ? nextPeriod : period)
      : [...file.periods, nextPeriod];

    // Readers do not queue, and a file rewritten in place is empty for a moment.
    // Replacing it whole means a reader sees either the old version or the new.
    const temporaryPath = `${periodSnapshotPath}.${process.pid}-${Date.now().toString(36)}.tmp`;
    await fs.mkdir(dataDir, { recursive: true });
    await fs.writeFile(temporaryPath, JSON.stringify({ version: 1, periods }, null, 2), "utf8");
    await replaceFile(temporaryPath, periodSnapshotPath);
    try {
      if (version) await writeSnapshotVersion(version);
      if (draft && nextDraft) {
        const drafts = await readDraftFile();
        const index = drafts.drafts.findIndex(item => item.team === draft.team && item.periodId === periodId);
        if (index >= 0 && drafts.drafts[index].updatedAt !== draft.updatedAt) throw new DraftConflictError();
        if (index < 0) drafts.drafts.push(nextDraft);
        else drafts.drafts[index] = nextDraft;
        const temp = draftPath + "." + randomUUID() + ".tmp";
        await fs.writeFile(temp, JSON.stringify(drafts, null, 2), "utf8");
        await replaceFile(temp, draftPath);
      }
      if (note) await writeProgressNote(note, {now:new Date(note.updatedAt), previousNoteAt: change?.previousNoteAt ?? null});
    } catch (error) {
      await fs.writeFile(temporaryPath, JSON.stringify(file, null, 2), "utf8");
      await replaceFile(temporaryPath, periodSnapshotPath);
      throw error;
    }
  });
}

/**
 * Windows refuses to replace a file for a moment while another request is
 * reading it or a virus scanner holds it, so those refusals are waited out
 * rather than failing the write.
 */
async function replaceFile(from: string, to: string) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await fs.rename(from, to);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? "";
      if (attempt < 20 && ["EPERM", "EACCES", "EBUSY"].includes(code)) {
        await new Promise((resolve) => setTimeout(resolve, 10 * attempt));
        continue;
      }
      await fs.rm(from, { force: true });
      throw error;
    }
  }
}

export function draftDocumentPath(team: string, periodId: string) {
  return `okrDrafts/${documentIdFromParts([periodId, team])}`;
}

export function periodDocumentPath(periodId: string) {
  return `okrPeriodSnapshots/${documentIdFromParts([periodId])}`;
}

function canonicalizeRecord(record: OkrRecord, config: AdminConfig) {
  return {
    ...record,
    team: resolveAdminTeamName(config, record.team),
    owner: canonicalOwnerName(record.owner),
    objective_scope: record.objective_scope ?? "team",
    owner_email: record.owner_email?.trim().toLowerCase() || undefined
  };
}

function canonicalizeDraft(draft: OkrDraft, team: string): OkrDraft {
  return {
    ...draft,
    team,
    objectives: draft.objectives.map((objective) => ({
      ...objective,
      team,
      owner: canonicalOwnerName(objective.owner),
      objectiveScope: objective.objectiveScope ?? "team",
      ownerEmail: objective.ownerEmail?.trim().toLowerCase() || undefined,
      keyResults: objective.keyResults.map((kr) => ({ ...kr, owner: canonicalOwnerName(kr.owner) }))
    }))
  };
}
