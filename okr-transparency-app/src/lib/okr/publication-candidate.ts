import type { OkrRecord } from "./types";

export type PublishScope = {
  team: string;
  ownerAliases?: string[];
  objectiveScope?: OkrRecord["objective_scope"];
  ownerEmail?: string;
  removedIds?: string[];
};

export function buildPublicationCandidate(
  currentRecords: OkrRecord[],
  publishedRecords: OkrRecord[],
  scope: PublishScope
): { records: OkrRecord[]; warnings: string[] } {
  const aliases = (scope.ownerAliases ?? []).map(normalizeToken).filter(Boolean);
  // Explicit scopes only replace submitted IDs and confirmed deletions. A
  // partial legacy draft must never erase previously published rows.
  const replaced = new Set([...publishedRecords.map(r => r.okr_id), ...(scope.removedIds ?? [])]);
  const removesRecord = (record: OkrRecord) => {
    if (record.team !== scope.team) return false;
    if ((scope.objectiveScope || scope.removedIds) && !replaced.has(record.okr_id)) return false;
    if (scope.objectiveScope) {
      if ((record.objective_scope ?? "team") !== scope.objectiveScope) return false;
      if (scope.objectiveScope === "member") {
        return normalizeToken(record.owner_email ?? "") === normalizeToken(scope.ownerEmail ?? "");
      }
      return true;
    }
    if (aliases.length === 0) return true;
    return aliases.includes(normalizeToken(record.owner));
  };

  const existing = new Map(currentRecords.filter(removesRecord).map(record => [record.okr_id, record]));
  const updated = publishedRecords.map(record => {
    const previous = existing.get(record.okr_id);
    if (!previous) return record;
    // Publishing another KR is not a check-in for this one.
    const unchanged = record.kr === previous.kr && (Boolean(record.kr) || record.objective === previous.objective) &&
      record.owner === previous.owner && record.score === previous.score &&
      record.confidence === previous.confidence && record.type === previous.type &&
      record.baseline === previous.baseline && record.target === previous.target &&
      record.actual === previous.actual && record.risks === previous.risks &&
      record.decisions_needed === previous.decisions_needed && record.aligned_to_id === previous.aligned_to_id;
    return {
      ...record,
      last_update: unchanged ? previous.last_update : record.last_update,
      progress_revision: previous.progress_revision,
      dependencies: previous.dependencies,
      source_doc_url: previous.source_doc_url || record.source_doc_url
    };
  });
  // Leave missing targets visible to graph validation. A publisher cannot
  // silently rewrite another team or member's alignment.
  return { records: [...currentRecords.filter(record => !removesRecord(record)), ...updated], warnings: [] };
}

function normalizeToken(value: string) {
  return value.trim().toLowerCase();
}
