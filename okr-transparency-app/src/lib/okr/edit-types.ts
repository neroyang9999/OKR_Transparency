import { localizedValue } from "./bilingual";
import type { ConfidenceLevel, LocalizedText, ObjectiveScope, OkrRecord, OkrType } from "./types";

export type EditableKr = {
  id: string;
  title: string;
  titleLocalized?: LocalizedText;
  owner: string;
  baseline: string;
  target: string;
  actual: string;
  progress: number | null;
  progressBasis?: { value: number | null };
  weightEdited?: boolean;
  progressEdit?: { from: number | null };
  confidence: ConfidenceLevel;
  weight: number;
  risks: string;
  risksLocalized?: LocalizedText;
  decisionsNeeded: string;
  decisionsNeededLocalized?: LocalizedText;
};

export type EditableObjective = {
  id: string;
  periodId: string;
  team: string;
  title: string;
  titleLocalized?: LocalizedText;
  owner: string;
  type: OkrType;
  confidence: ConfidenceLevel;
  weight: number;
  progress: number | null;
  alignedToId?: string;
  objectiveScope?: ObjectiveScope;
  ownerEmail?: string;
  status: "draft" | "published" | "locked";
  keyResults: EditableKr[];
};

export type OkrDraft = {
  version: 1;
  team: string;
  periodId: string;
  updatedAt: string;
  objectives: EditableObjective[];
  /** Explicitly removed objective and KR ids, retained across saves until publication. */
  removedIds?: string[];
  removalRevisions?: Record<string, string>;
};

export function draftIds(draft: OkrDraft) {
  return draft.objectives.flatMap(objective => [objective.id, ...objective.keyResults.map(kr => kr.id)]);
}

export type DraftValidation = {
  errors: string[];
  warnings: string[];
};

export function normalizeDraft(draft: OkrDraft, teamOwner = draft.team, forceOwner = true): OkrDraft {
  const owner = teamOwner.trim() || draft.team;
  return {
    ...draft,
    objectives: draft.objectives.map((objective) => ({
      ...objective,
      team: draft.team,
      owner: forceOwner ? owner : objective.owner.trim() || owner,
      objectiveScope: objective.objectiveScope ?? "team",
      ownerEmail: normalizeEmail(objective.ownerEmail),
      progress: normalizeNullablePercent(objective.progress),
      weight: normalizePercent(objective.weight, 100),
      keyResults: objective.keyResults.map((kr) => ({
        ...kr,
        owner: forceOwner ? owner : kr.owner.trim() || objective.owner.trim() || owner,
        progress: normalizeNullablePercent(kr.progress),
        weight: normalizePercent(kr.weight, 0)
      }))
    }))
  };
}

export function recordsToDraft(records: OkrRecord[], team: string, periodId: string, initializeFromRecords = true): OkrDraft {
  const teamRecords = records.filter((record) => record.team === team);
  const rootObjectives = teamRecords.filter((record) => {
    return !record.kr;
  });

  return {
    version: 1,
    team,
    periodId,
    updatedAt: new Date().toISOString(),
    objectives: initializeFromRecords ? rootObjectives.map((objective, index) => {
      const children = teamRecords.filter((record) => record.parent_id === objective.okr_id && record.kr);
      return {
        id: objective.okr_id || makeObjectiveId(team, index),
        periodId,
        team,
        title: objective.objective,
        titleLocalized: objective.localized?.objective,
        owner: objective.owner,
        type: objective.type,
        confidence: objective.confidence,
        weight: 100,
        progress: objective.score === null ? calculateProgress(children) : toPercent(objective.score),
        alignedToId: objective.aligned_to_id || undefined,
        objectiveScope: objective.objective_scope ?? "team",
        ownerEmail: normalizeEmail(objective.owner_email),
        status: "published",
        keyResults: children.map((kr, krIndex) => ({
          id: kr.okr_id || `${objective.okr_id}-KR${krIndex + 1}`,
          title: kr.kr,
          titleLocalized: kr.localized?.kr,
          owner: kr.owner,
          baseline: kr.baseline,
          target: kr.target,
          actual: kr.actual,
          progress: kr.score === null ? null : toPercent(kr.score),
          confidence: kr.confidence,
          weight: kr.kr_weight ?? distributeWeight(children.length, krIndex),
          risks: kr.risks,
          risksLocalized: kr.localized?.risks,
          decisionsNeeded: kr.decisions_needed,
          decisionsNeededLocalized: kr.localized?.decisionsNeeded
        }))
      };
    }) : []
  };
}

export type DraftObjectiveScope = {
  objectiveScope: ObjectiveScope;
  ownerEmail?: string;
};

export function applyDraftObjectiveScope(draft: OkrDraft, scope: DraftObjectiveScope): OkrDraft {
  return {
    ...draft,
    objectives: draft.objectives.map((objective) => ({
      ...objective,
      objectiveScope: scope.objectiveScope,
      ownerEmail: scope.objectiveScope === "member" ? normalizeEmail(scope.ownerEmail) : undefined
    }))
  };
}

export function filterDraftByOwner(
  draft: OkrDraft,
  ownerAliases: string[],
  fallbackOwner: string,
  scope?: DraftObjectiveScope
): OkrDraft {
  const aliases = ownerAliases.map(normalizeToken).filter(Boolean);
  const owner = fallbackOwner.trim() || ownerAliases[0] || draft.team;
  return normalizeDraft({
    ...draft,
    removalRevisions: {},
    removedIds: [],
    objectives: draft.objectives.filter((objective) => {
      // A team is identified by scope, not by the name of its current lead.
      if (scope) return objectiveMatchesScope(objective, scope);
      if (aliases.length === 0) return false;
      return aliases.includes(normalizeToken(objective.owner)) ||
        objective.keyResults.some((kr) => aliases.includes(normalizeToken(kr.owner)));
    })
  }, owner, scope?.objectiveScope !== "team");
}

// Existing team assignments are read-only in the editor. Never trust an owner
// supplied by the browser for either an existing row or a newly created one.
export function retainDraftOwners(next: OkrDraft, previous: OkrDraft, fallback: string): OkrDraft {
  const objectives = new Map(previous.objectives.map(o => [o.id, o]));
  return {
    ...next,
    objectives: next.objectives.map(objective => {
      const existing = objectives.get(objective.id);
      const owners = new Map(existing?.keyResults.map(kr => [kr.id, kr.owner]));
      return {
        ...objective,
        owner: existing?.owner || fallback,
        keyResults: objective.keyResults.map(kr => ({ ...kr, owner: owners.get(kr.id) || fallback }))
      };
    })
  };
}

export function mergeDraftByOwner(
  current: OkrDraft,
  scopedDraft: OkrDraft,
  owner: string,
  ownerAliases: string[],
  status: EditableObjective["status"] = "draft",
  scope?: DraftObjectiveScope
): OkrDraft {
  const aliases = ownerAliases.map(normalizeToken).filter(Boolean);
  const normalizedScope = normalizeDraft(scopedDraft, owner, scope?.objectiveScope !== "team");
  const pending = new Set(current.removedIds);
  if (scope) {
    const incoming = new Set(draftIds(normalizedScope));
    const confirmed = new Set(scopedDraft.removedIds);
    for (const objective of current.objectives) {
      const editable = objectiveMatchesScope(objective, scope);
      for (const id of [objective.id, ...objective.keyResults.map(kr => kr.id)]) {
        if (!editable && incoming.has(id)) throw new Error("An OKR ID belongs to another owner scope.");
        if (!editable || incoming.has(id)) continue;
        if (!confirmed.has(id)) throw new Error("草稿缺少未确认删除的目标或 KR，请刷新核对。Unconfirmed removal. Reload the draft.");
        pending.add(id);
      }
    }
    for (const id of incoming) pending.delete(id);
  }
  return {
    ...current,
    removedIds: [...pending],
    objectives: [
      ...current.objectives.filter((objective) => {
        if (scope) return !objectiveMatchesScope(objective, scope);
        if (aliases.length === 0) return true;
        return !aliases.includes(normalizeToken(objective.owner)) &&
          !objective.keyResults.some((kr) => aliases.includes(normalizeToken(kr.owner)));
      }),
      ...normalizedScope.objectives.map((objective) => ({ ...objective, status }))
    ]
  };
}

/** Only the progress input can change an existing KR's check-in fields in the goal editor.
 * Reconcile against the exact snapshot being displayed or committed, including after a retry. */
export function reconcileDraftProgress(draft: OkrDraft, records: OkrRecord[]) {
  const byId = new Map(records.filter(row => row.team === draft.team && row.kr).map(row => [row.okr_id, row]));
  const differences: Record<string, number | null> = {};
  const conflicts: string[] = [];
  const unresolved: string[] = [];
  const objectives = draft.objectives.map(objective => {
    const keyResults = objective.keyResults.map(kr => {
      const live = byId.get(kr.id);
      // Never copy check-in data across owner scopes, even if a malformed draft reuses an ID.
      if (!live || (live.objective_scope ?? "team") !== (objective.objectiveScope ?? "team") ||
          (live.objective_scope === "member" && normalizeEmail(live.owner_email) !== normalizeEmail(objective.ownerEmail))) {
        const fresh = {...kr};
        delete fresh.progressEdit;
        return fresh;
      }
      const current = live.score === null ? null : Number((live.score * 100).toFixed(8));
      const changed = kr.progressEdit && kr.progressEdit.from !== kr.progress && current !== kr.progress;
      const conflict = changed && kr.progressEdit?.from !== current;
      if (conflict) conflicts.push(kr.id);
      const needsChoice = conflict || (objective.status === "draft" && !kr.progressBasis && !kr.progressEdit && kr.progress !== current);
      if (needsChoice) unresolved.push(kr.id);
      const progress = changed && !conflict ? kr.progress : current;
      if (progress !== kr.progress) differences[kr.id] = kr.progress;
      const result = {
        ...kr, progress, actual: live.actual, confidence: live.confidence,
        risks: live.risks, risksLocalized: live.localized?.risks,
        decisionsNeeded: live.decisions_needed, decisionsNeededLocalized: live.localized?.decisionsNeeded
      };
      if (!changed || conflict) delete result.progressEdit;
      if (needsChoice) delete result.progressBasis;
      else result.progressBasis = { value: current };
      return result;
    });
    const updated = { ...objective, keyResults };
    return { ...updated, progress: objectiveProgressForPublish(updated, records) };
  });
  return {draft:{...draft, objectives}, differences, conflicts, unresolved};
}

export function changeKrProgress(kr: EditableKr, progress: number | null): EditableKr {
  const from = kr.progressEdit ? kr.progressEdit.from : kr.progress;
  const next = {...kr, progress, progressBasis: {value: from}};
  if (from === progress) delete next.progressEdit;
  else next.progressEdit = {from};
  return next;
}

// Legacy scores may have been calculated with weights absent from the snapshot.
export function objectiveProgressForPublish(objective: EditableObjective, records: OkrRecord[]) {
  const parent = records.find(row => !row.kr && row.okr_id === objective.id && row.team === objective.team);
  const children = records.filter(row => row.kr && row.parent_id === objective.id && row.team === objective.team);
  if (parent && children.length === objective.keyResults.length && objective.keyResults.every(kr => {
    const row = children.find(child => child.okr_id === kr.id);
    if (!row || kr.weightEdited || (row.kr_weight != null && row.kr_weight !== kr.weight)) return false;
    return kr.progress === (row.score === null ? null : Number((row.score * 100).toFixed(8)));
  })) return parent.score === null ? null : Number((parent.score * 100).toFixed(8));
  return calculateObjectiveProgress(objective.keyResults);
}

export function draftToRecords(draft: OkrDraft, teamOwner = draft.team, forceOwner = true, published: OkrRecord[] = []): OkrRecord[] {
  const today = new Date().toISOString().slice(0, 10);
  const records: OkrRecord[] = [];
  const normalizedDraft = normalizeDraft(draft, teamOwner, forceOwner);

  normalizedDraft.objectives.forEach((objective) => {
    const objectiveProgress = objectiveProgressForPublish(objective, published);
    records.push({
      okr_id: objective.id,
      parent_id: "",
      level: "Team",
      team: normalizedDraft.team,
      objective: objective.title,
      kr: "",
      type: objective.type,
      owner: objective.owner,
      baseline: "",
      target: "",
      actual: "",
      score: objectiveProgress === null ? null : objectiveProgress / 100,
      confidence: objective.confidence,
      dependencies: "",
      risks: collectText(objective.keyResults.map((kr) => kr.risks)),
      decisions_needed: collectText(objective.keyResults.map((kr) => kr.decisionsNeeded)),
      source_doc_url: "page-edit",
      last_update: today,
      aligned_to_id: objective.alignedToId,
      objective_scope: objective.objectiveScope ?? "team",
      owner_email: normalizeEmail(objective.ownerEmail),
      localized: compactLocalizedFields({
        objective: objective.titleLocalized,
        risks: collectLocalizedText(objective.keyResults.map((kr) => kr.risksLocalized)),
        decisionsNeeded: collectLocalizedText(objective.keyResults.map((kr) => kr.decisionsNeededLocalized))
      })
    });

    objective.keyResults.forEach((kr) => {
      records.push({
        okr_id: kr.id,
        parent_id: objective.id,
        level: "Team",
        team: normalizedDraft.team,
        objective: objective.title,
        kr: kr.title,
        type: objective.type,
        owner: kr.owner,
        baseline: kr.baseline,
        target: kr.target,
        actual: kr.actual,
        kr_weight: kr.weight,
        score: kr.progress === null ? null : kr.progress / 100,
        confidence: kr.confidence,
        dependencies: "",
        risks: kr.risks,
        decisions_needed: kr.decisionsNeeded,
        source_doc_url: "page-edit",
        last_update: today,
        objective_scope: objective.objectiveScope ?? "team",
        owner_email: normalizeEmail(objective.ownerEmail),
        localized: compactLocalizedFields({
          objective: objective.titleLocalized,
          kr: kr.titleLocalized,
          risks: kr.risksLocalized,
          decisionsNeeded: kr.decisionsNeededLocalized
        })
      });
    });
  });

  return records;
}

export function localizeDraftForLanguage(draft: OkrDraft, language: "zh" | "en"): OkrDraft {
  return {
    ...draft,
    objectives: draft.objectives.map((objective) => ({
      ...objective,
      title: localizedValue(objective.title, objective.titleLocalized, language),
      keyResults: objective.keyResults.map((kr) => ({
        ...kr,
        title: localizedValue(kr.title, kr.titleLocalized, language),
        risks: localizedValue(kr.risks, kr.risksLocalized, language),
        decisionsNeeded: localizedValue(kr.decisionsNeeded, kr.decisionsNeededLocalized, language)
      }))
    }))
  };
}

export function withExistingLocalizedContent(draft: OkrDraft, existing: OkrDraft): OkrDraft {
  const objectiveById = new Map(existing.objectives.map((objective) => [objective.id, objective]));
  return {
    ...draft,
    objectives: draft.objectives.map((objective) => {
      const previousObjective = objectiveById.get(objective.id);
      const krById = new Map(previousObjective?.keyResults.map((kr) => [kr.id, kr]) ?? []);
      return {
        ...objective,
        titleLocalized: objective.titleLocalized ?? previousObjective?.titleLocalized,
        keyResults: objective.keyResults.map((kr) => {
          const previousKr = krById.get(kr.id);
          return {
            ...kr,
            titleLocalized: kr.titleLocalized ?? previousKr?.titleLocalized,
            risksLocalized: kr.risksLocalized ?? previousKr?.risksLocalized,
            decisionsNeededLocalized: kr.decisionsNeededLocalized ?? previousKr?.decisionsNeededLocalized
          };
        })
      };
    })
  };
}

export function validateDraft(draft: OkrDraft): DraftValidation {
  const errors: string[] = [];
  const warnings: string[] = [];
  const ids = new Set<string>();

  const validateId = (id: string, label: string) => {
    const normalizedId = id.trim();
    if (!normalizedId) {
      errors.push(`${label}: id is required`);
      return;
    }
    if (ids.has(normalizedId)) errors.push(`${label}: duplicate id ${normalizedId}`);
    ids.add(normalizedId);
  };

  draft.objectives.forEach((objective, objectiveIndex) => {
    const label = `O${objectiveIndex + 1}`;
    validateId(objective.id, label);
    if (!objective.title.trim()) errors.push(`${label}: Objective is required`);
    if (!objective.owner.trim()) errors.push(`${label}: Owner is required`);
    if (objective.keyResults.length === 0) errors.push(`${label}: at least one KR is required`);
    if (!isPercent(objective.weight)) errors.push(`${label}: weight must be between 0 and 100`);
    if (objective.progress !== null && !isPercent(objective.progress)) {
      errors.push(`${label}: progress must be between 0 and 100`);
    }

    const weightTotal = objective.keyResults.reduce((sum, kr) => sum + (Number.isFinite(kr.weight) ? kr.weight : 0), 0);
    if (objective.keyResults.length > 0 && Math.abs(weightTotal - 100) > 0.2) {
      errors.push(`${label}: KR weights must add up to 100%`);
    }

    if (!topLevelTeams.has(draft.team) && !objective.alignedToId) {
      warnings.push(`${label}: upper-level alignment is recommended`);
    }
    if (objective.alignedToId && objective.alignedToId === objective.id) {
      errors.push(`${label}: Objective cannot align to itself`);
    }

    objective.keyResults.forEach((kr, krIndex) => {
      const krLabel = `${label}-KR${krIndex + 1}`;
      validateId(kr.id, krLabel);
      if (!kr.title.trim()) errors.push(`${krLabel}: KR title is required`);
      if (!kr.owner.trim()) errors.push(`${krLabel}: owner is required`);
      if (kr.progress !== null && !isPercent(kr.progress)) {
        errors.push(`${krLabel}: progress must be between 0 and 100`);
      }
      if (!isPercent(kr.weight)) errors.push(`${krLabel}: weight must be between 0 and 100`);
    });
  });

  return { errors, warnings };
}

export function createEmptyObjective(team: string, periodId: string, owner = ""): EditableObjective {
  const objectiveId = `${slug(team)}-O${Date.now().toString(36).toUpperCase()}`;
  return {
    id: objectiveId,
    periodId,
    team,
    title: "",
    owner,
    type: "Committed",
    confidence: "Yellow",
    weight: 100,
    progress: null,
    objectiveScope: "team",
    status: "draft",
    keyResults: [createEmptyKr(objectiveId, 0, owner)]
  };
}

export function createEmptyKr(objectiveId: string, index: number, owner = "", total = 1): EditableKr {
  return {
    id: `${objectiveId}-KR${Date.now().toString(36).toUpperCase()}-${index + 1}`,
    title: "",
    owner,
    baseline: "",
    target: "",
    actual: "",
    progress: null,
    confidence: "Yellow",
    weight: distributeWeight(total, index),
    risks: "",
    decisionsNeeded: ""
  };
}

function calculateProgress(records: OkrRecord[]) {
  const scores = records.map((record) => record.score).filter((score): score is number => score !== null);
  if (scores.length === 0) return null;
  return Math.round((scores.reduce((sum, score) => sum + score, 0) / scores.length) * 100);
}

export function refreshObjectiveAfterCheckIn(records: OkrRecord[], previous: OkrRecord) {
  const parentIndex = records.findIndex(row => row.okr_id === previous.parent_id && row.team === previous.team && !row.kr);
  const parent = records[parentIndex];
  if (!parent) return;
  const children = records.filter(row => row.parent_id === parent.okr_id && row.team === parent.team && row.kr);
  const changed = children.find(row => row.okr_id === previous.okr_id);
  if (!changed) return;

  const updated = { ...parent };
  // Legacy multi-KR snapshots lack weights. Never infer them from an unpublished draft.
  if (changed.score !== previous.score && (children.length === 1 || children.every(row => row.kr_weight !== undefined))) {
    const progress = calculateObjectiveProgress(children.map(row => ({
      progress: row.score === null ? null : row.score * 100,
      weight: row.kr_weight ?? 100
    })));
    updated.score = progress === null ? null : progress / 100;
  }
  const oldRisks = collectText(children.map(row => row === changed ? previous.risks : row.risks));
  if (changed.risks !== previous.risks && parent.risks === oldRisks) {
    updated.risks = collectText(children.map(row => row.risks));
    if (parent.localized?.risks) {
      updated.localized = { ...parent.localized, risks: collectLocalizedText(children.map(row => row.localized?.risks)) };
    }
  }
  records[parentIndex] = updated;
}

export function calculateObjectiveProgress(keyResults: Pick<EditableKr, "progress" | "weight">[]) {
  const scored = keyResults.filter((kr) => kr.progress !== null);
  if (scored.length === 0) return null;
  return normalizePercent(Math.round(scored.reduce((sum, kr) => sum + ((kr.progress ?? 0) * kr.weight) / 100, 0)), 0);
}

const topLevelTeams = new Set(["Software", "Hardware", "Advanced Technology", "AP OPS"]);

function toPercent(score: number) {
  return normalizePercent(Math.round(score * 100), 0);
}

function distributeWeight(total: number, index: number) {
  if (total <= 0) return 100;
  const base = Math.floor((100 / total) * 10) / 10;
  if (index === total - 1) return Math.round((100 - base * (total - 1)) * 10) / 10;
  return base;
}

function makeObjectiveId(team: string, index: number) {
  return `${slug(team)}-O${index + 1}`;
}

function slug(value: string) {
  return value.toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-|-$/g, "") || "OKR";
}

function normalizeToken(value: string) {
  return value.trim().toLowerCase();
}

function normalizeEmail(value: string | undefined) {
  const email = value?.trim().toLowerCase();
  return email || undefined;
}

function objectiveMatchesScope(objective: EditableObjective, scope: DraftObjectiveScope) {
  const objectiveScope = objective.objectiveScope ?? "team";
  if (objectiveScope !== scope.objectiveScope) return false;
  if (scope.objectiveScope === "team") return true;
  return !!scope.ownerEmail && normalizeEmail(objective.ownerEmail) === normalizeEmail(scope.ownerEmail);
}

function collectText(items: string[]) {
  return items.map((item) => item.trim()).filter(Boolean).join("; ");
}

function collectLocalizedText(items: Array<LocalizedText | undefined>): LocalizedText | undefined {
  const zh = collectText(items.map((item) => item?.zh ?? ""));
  const en = collectText(items.map((item) => item?.en ?? ""));
  if (!zh && !en) return undefined;
  return {
    ...(zh ? { zh } : {}),
    ...(en ? { en } : {}),
    zhOrigin: items.some((item) => item?.zhOrigin === "manual") ? "manual" : "machine",
    enOrigin: items.some((item) => item?.enOrigin === "manual") ? "manual" : "machine"
  };
}

function compactLocalizedFields(fields: NonNullable<OkrRecord["localized"]>) {
  return Object.values(fields).some(Boolean) ? fields : undefined;
}

function normalizeNullablePercent(value: number | null) {
  if (value === null) return null;
  if (!Number.isFinite(value)) return null;
  return normalizePercent(value, 0);
}

function normalizePercent(value: number, fallback: number) {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(100, Math.max(0, value));
}

function isPercent(value: number) {
  return Number.isFinite(value) && value >= 0 && value <= 100;
}
