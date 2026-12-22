import { promises as fs } from "fs";
import path from "path";
import { dataDir } from "../storage/data-dir";
import type { ConfidenceLevel } from "./types";
import { documentIdFromParts } from "../storage/document-ids";
import { commitFirestoreDocuments, FirestorePreconditionError, listFirestoreCollection, queryFirestoreCollection, readFirestoreDocumentWithMetadata } from "../storage/firestore";
import { isFirestoreStorageEnabled } from "../storage/mode";
import { readAdminConfig, type AdminConfig } from "../admin/config";
import { SnapshotConflictError } from "./store";
import { adminTeamNameCandidates, resolveAdminTeamName } from "../admin/team-rename";
import { organizationForQuarter } from "../team-organization";

const progressNotesPath = path.join(dataDir, "okr-progress-notes.json");

export type ProgressNote = {
  team: string;
  periodId: string;
  objectiveId: string;
  weekStart: string;
  summary: string;
  status: ConfidenceLevel;
  risks: string;
  nextSteps: string;
  actual: string;
  progress: number | null;
  evidenceUrl: string;
  updatedBy: string;
  updatedAt: string;
};

type ProgressNoteFileV2 = {
  version: 2;
  notes: ProgressNote[];
};

type LegacyProgressNote = {
  team: string;
  periodId: string;
  objectiveId: string;
  note: string;
  updatedBy: string;
  updatedAt: string;
};

type ProgressNoteFileV1 = {
  version: 1;
  notes: LegacyProgressNote[];
};

type ProgressNoteStoreOptions = {
  previousNoteAt?: string | null;
  filePath?: string;
  config?: AdminConfig;
  now?: Date;
};

export async function readProgressNotes(options: ProgressNoteStoreOptions = {}) {
  return readProgressNotesInPeriod(undefined, options);
}

/**
 * Notes accumulate for every (period, team, objective, week) and are never
 * pruned, so the whole-collection read is only for callers that genuinely need
 * every period — the backup export. Everything on a request path passes a
 * periodId to keep the read bounded by the current quarter.
 */
export async function readProgressNotesInPeriod(periodId: string | undefined, options: ProgressNoteStoreOptions = {}) {
  if (shouldUseFirestore(options)) {
    const [notes, config] = await Promise.all([
      periodId
        ? queryFirestoreCollection<ProgressNote>("okrProgressNotes", "periodId", periodId)
        : listFirestoreCollection<ProgressNote>("okrProgressNotes"),
      options.config ?? readAdminConfig()
    ]);
    return sortProgressNotes(resolveProgressNoteTeamNames(notes, config));
  }

  const stored = (await readProgressNoteFile(options)).notes;
  const notes = periodId ? stored.filter((note) => note.periodId === periodId) : stored;
  if (options.filePath) return sortProgressNotes(notes);
  return sortProgressNotes(resolveProgressNoteTeamNames(notes, options.config ?? await readAdminConfig()));
}

export async function readProgressNotesForObjective(
  team: string,
  periodId: string,
  objectiveId: string,
  options: ProgressNoteStoreOptions = {}
) {
  // A drawer needs just this objective, not every weekly update in the organization.
  if (shouldUseFirestore(options)) {
    const [notes, config] = await Promise.all([
      queryFirestoreCollection<ProgressNote>("okrProgressNotes", "objectiveId", objectiveId),
      options.config ?? readAdminConfig()
    ]);
    return sortProgressNotes(resolveProgressNoteTeamNames(notes, config).filter(note =>
      note.team === team && note.periodId === periodId && note.objectiveId === objectiveId));
  }
  return (await readProgressNotesInPeriod(periodId, options)).filter((note) =>
    note.team === team &&
    note.periodId === periodId &&
    note.objectiveId === objectiveId
  );
}

type ProgressNoteInput = {
  team: string;
  periodId: string;
  objectiveId: string;
  weekStart?: string;
  summary: string;
  status?: ConfidenceLevel;
  risks?: string;
  nextSteps?: string;
  actual?: string;
  progress?: number | null;
  evidenceUrl?: string;
  updatedBy?: string;
};

export function prepareProgressNote(input: ProgressNoteInput, now = new Date()): ProgressNote {
  const summary = input.summary.trim();
  if (!summary) {
    throw new Error("summary is required");
  }
  const status = input.status ?? "Yellow";
  if (status !== "Green" && !input.risks?.trim() && !input.nextSteps?.trim()) {
    throw new Error("Yellow/Red progress requires a risk or next step");
  }
  if (input.evidenceUrl?.trim()) {
    try {
      new URL(input.evidenceUrl.trim());
    } catch {
      throw new Error("evidenceUrl must be a valid URL");
    }
  }

  return {
    team: input.team,
    periodId: input.periodId,
    objectiveId: input.objectiveId,
    weekStart: input.weekStart ?? getWeekStart(now),
    summary,
    status,
    risks: input.risks?.trim() ?? "",
    nextSteps: input.nextSteps?.trim() ?? "",
    actual: input.actual?.trim() ?? "",
    progress: normalizeProgress(input.progress),
    evidenceUrl: input.evidenceUrl?.trim() ?? "",
    updatedBy: input.updatedBy?.trim() || "Lead",
    updatedAt: now.toISOString()
  };
}

function checkNoteRevision(note: ProgressNote, previous: string | null, stored?: ProgressNote) {
  if ((stored?.updatedAt ?? null) !== previous) throw new SnapshotConflictError();
  if (stored && note.updatedAt <= stored.updatedAt) note.updatedAt = new Date(Date.parse(stored.updatedAt) + 1).toISOString();
}

export async function prepareNoteWrite(note: ProgressNote, previous: string | null = null) {
  const config = organizationForQuarter(await readAdminConfig(), note.periodId);
  let path = progressNoteDocumentPath(note);
  let stored = await readFirestoreDocumentWithMetadata<ProgressNote>(path);
  if (!stored) {
    const previous = (config.organizationChanges ?? []).filter(c => c.period === note.periodId &&
      c.handoff?.destinations.some(d => d.ids.includes(note.objectiveId))).map(c => c.handoff!.from);
    for (const team of new Set([note.team,...previous].flatMap(name=>adminTeamNameCandidates(config,name)))) {
      if (team === note.team) continue;
      const legacyPath = progressNoteDocumentPath({ ...note, team });
      const legacy = await readFirestoreDocumentWithMetadata<ProgressNote>(legacyPath);
      if (legacy) { stored = legacy; path = legacyPath; break; }
    }
  }
  checkNoteRevision(note, previous, stored?.value);
  return { path, value:note, currentDocument:stored ? {updateTime:stored.updateTime} : {exists:false} };
}

let pendingNoteWrite = Promise.resolve();
export async function writeProgressNote(input: ProgressNoteInput, options: ProgressNoteStoreOptions = {}) {
  const nextNote = prepareProgressNote(input, options.now);
  if (shouldUseFirestore(options)) {
    try {
      await commitFirestoreDocuments([await prepareNoteWrite(nextNote, options.previousNoteAt)]);
    } catch (error) {
      if (error instanceof FirestorePreconditionError) throw new SnapshotConflictError();
      throw error;
    }
    return nextNote;
  }
  const saved = pendingNoteWrite.then(() => saveNoteFile(nextNote, options));
  pendingNoteWrite = saved.then(() => undefined, () => undefined);
  return saved;
}

async function saveNoteFile(nextNote: ProgressNote, options: ProgressNoteStoreOptions) {
  const file = await readProgressNoteFile(options);
  const config = options.filePath ? null : organizationForQuarter(await readAdminConfig(), nextNote.periodId);
  if (options.previousNoteAt !== undefined) {
    checkNoteRevision(nextNote, options.previousNoteAt, file.notes.find(note => sameProgressNote(note, nextNote, config)));
  }
  const notes = [...file.notes.filter((note) => !sameProgressNote(note, nextNote, config)), nextNote];

  const filePath = resolveProgressNotesPath(options);
  await fs.mkdir(/* turbopackIgnore: true */ resolveProgressNotesDir(options), { recursive: true });
  const temporary = filePath + "." + process.pid + "-" + Date.now() + ".tmp";
  await fs.writeFile(/* turbopackIgnore: true */ temporary, JSON.stringify({ version: 2, notes: sortProgressNotes(notes) }, null, 2), "utf8");
  await fs.rename(/* turbopackIgnore: true */ temporary, filePath);
  return nextNote;
}

export function getWeekStart(input: Date | string) {
  const date = typeof input === "string" ? new Date(input) : new Date(input);
  if (Number.isNaN(date.getTime())) {
    return formatDate(new Date());
  }

  const localDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = localDate.getDay();
  const daysSinceMonday = day === 0 ? 6 : day - 1;
  localDate.setDate(localDate.getDate() - daysSinceMonday);
  return formatDate(localDate);
}

async function readProgressNoteFile(options: ProgressNoteStoreOptions): Promise<ProgressNoteFileV2> {
  try {
    const text = await fs.readFile(/* turbopackIgnore: true */ resolveProgressNotesPath(options), "utf8");
    const parsed = JSON.parse(text) as Partial<ProgressNoteFileV1 | ProgressNoteFileV2>;
    if (!Array.isArray(parsed.notes)) throw new Error("Invalid progress note file");
    if (parsed.version === 1) return migrateLegacyNotes(parsed as ProgressNoteFileV1);
    return { version: 2, notes: normalizeProgressNotes(parsed.notes as Partial<ProgressNote>[]) };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return { version: 2, notes: [] };
  }
}

function migrateLegacyNotes(file: ProgressNoteFileV1): ProgressNoteFileV2 {
  return {
    version: 2,
    notes: file.notes.map((note): ProgressNote => ({
      team: note.team,
      periodId: note.periodId,
      objectiveId: note.objectiveId,
      weekStart: getWeekStart(note.updatedAt),
      summary: note.note.trim(),
      status: "Yellow",
      risks: "",
      nextSteps: "",
      actual: "",
      progress: null,
      evidenceUrl: "",
      updatedBy: note.updatedBy || "Lead",
      updatedAt: note.updatedAt || new Date().toISOString()
    })).filter((note) => note.summary)
  };
}

function normalizeProgressNotes(notes: Partial<ProgressNote>[]) {
  return notes.map((note) => ({
    team: note.team ?? "",
    periodId: note.periodId ?? "",
    objectiveId: note.objectiveId ?? "",
    weekStart: note.weekStart ?? getWeekStart(note.updatedAt ?? new Date()),
    summary: note.summary?.trim() ?? "",
    status: normalizeStatus(note.status),
    risks: note.risks?.trim() ?? "",
    nextSteps: note.nextSteps?.trim() ?? "",
    actual: note.actual?.trim() ?? "",
    progress: normalizeProgress(note.progress),
    evidenceUrl: note.evidenceUrl?.trim() ?? "",
    updatedBy: note.updatedBy?.trim() || "Lead",
    updatedAt: note.updatedAt ?? new Date().toISOString()
  })).filter((note) => note.team && note.periodId && note.objectiveId && note.summary);
}

function normalizeStatus(status: unknown): ConfidenceLevel {
  return status === "Green" || status === "Red" || status === "Yellow" ? status : "Yellow";
}

function sortProgressNotes(notes: ProgressNote[]) {
  return [...notes].sort((left, right) =>
    right.weekStart.localeCompare(left.weekStart) || right.updatedAt.localeCompare(left.updatedAt)
  );
}

function formatDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function resolveProgressNotesPath(options: ProgressNoteStoreOptions) {
  return options.filePath ?? progressNotesPath;
}

function normalizeProgress(progress: unknown) {
  if (progress === null || progress === undefined || progress === "") return null;
  const value = Number(progress);
  if (!Number.isFinite(value) || value < 0 || value > 100) return null;
  return value;
}

function resolveProgressNotesDir(options: ProgressNoteStoreOptions) {
  return options.filePath ? path.dirname(/* turbopackIgnore: true */ options.filePath) : dataDir;
}

function shouldUseFirestore(options: ProgressNoteStoreOptions) {
  return !options.filePath && isFirestoreStorageEnabled();
}

function resolveProgressNoteTeamNames(notes: ProgressNote[], config: AdminConfig) {
  const periods = new Map<string, AdminConfig>();
  return notes.map(note => {
    if (!config.organizationChanges?.length) return { ...note, team: resolveAdminTeamName(config, note.team) };
    const roster = periods.get(note.periodId) ?? (config.teams.some(t => t.ownerEmail) ? config : organizationForQuarter(config, note.periodId));
    periods.set(note.periodId, roster);
    let team = resolveAdminTeamName(roster, note.team);
    for (const change of config.organizationChanges) {
      if (change.period !== note.periodId || !change.handoff) continue;
      const target = change.handoff.destinations.find(d => d.ids.includes(note.objectiveId));
      if (target) team = roster.teams.find(t => t.id === target.teamId)?.name ?? team;
    }
    return { ...note, team };
  });
}

function sameProgressNote(left: ProgressNote, right: ProgressNote, config: AdminConfig | null) {
  const leftTeam = config ? resolveAdminTeamName(config, left.team) : left.team;
  return leftTeam === right.team &&
    left.periodId === right.periodId &&
    left.objectiveId === right.objectiveId &&
    left.weekStart === right.weekStart;
}

export function progressNoteDocumentPath(note: Pick<ProgressNote, "team" | "periodId" | "objectiveId" | "weekStart">) {
  return `okrProgressNotes/${documentIdFromParts([note.periodId, note.team, note.objectiveId, note.weekStart])}`;
}
