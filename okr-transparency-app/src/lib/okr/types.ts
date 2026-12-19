export const okrLevels = ["Engineering", "Team"] as const;
export const okrTypes = ["Committed", "Aspirational", "Learning"] as const;
export const confidenceLevels = ["Green", "Yellow", "Red"] as const;
export const objectiveScopes = ["team", "member"] as const;

export type OkrLevel = (typeof okrLevels)[number];
export type OkrType = (typeof okrTypes)[number];
export type ConfidenceLevel = (typeof confidenceLevels)[number];
export type ObjectiveScope = (typeof objectiveScopes)[number];

export type ContentLanguage = "zh" | "en" | "neutral";
export type TranslationOrigin = "manual" | "machine";

export type LocalizedText = {
  zh?: string;
  en?: string;
  zhOrigin?: TranslationOrigin;
  enOrigin?: TranslationOrigin;
  detectedLanguage?: ContentLanguage;
};

export type OkrLocalizedFields = {
  objective?: LocalizedText;
  kr?: LocalizedText;
  risks?: LocalizedText;
  decisionsNeeded?: LocalizedText;
};

export type OkrRecord = {
  okr_id: string;
  parent_id: string;
  level: OkrLevel;
  team: string;
  objective: string;
  kr: string;
  type: OkrType;
  owner: string;
  baseline: string;
  target: string;
  actual: string;
  score: number | null;
  kr_weight?: number;
  progress_revision?: string;
  confidence: ConfidenceLevel;
  dependencies: string;
  risks: string;
  decisions_needed: string;
  source_doc_url: string;
  last_update: string;
  aligned_to_id?: string;
  objective_scope?: ObjectiveScope;
  owner_email?: string;
  localized?: OkrLocalizedFields;
};

export type OkrNode = OkrRecord & {
  children: OkrNode[];
};

export type SyncStatus = {
  status: "ok" | "error" | "empty";
  source: "snapshot";
  lastSyncedAt: string;
  message: string;
  rowCount: number;
  /** The period these records belong to. Builds that kept `okrSnapshots/current` as a source of truth wrote it without one. */
  periodId?: string;
};

export type OkrSnapshot = {
  version: 1;
  meta: SyncStatus;
  records: OkrRecord[];
};

export type OkrTreeResponse = {
  meta: SyncStatus;
  records: OkrRecord[];
  tree: OkrNode[];
  stats: OkrStats;
};

export type OkrStats = {
  totalRecords: number;
  engineeringRecords: number;
  teamRecords: number;
  teams: string[];
  redCount: number;
  yellowCount: number;
  greenCount: number;
  riskyCount: number;
  decisionsNeededCount: number;
  averageScore: number | null;
};

export type ValidationResult = {
  records: OkrRecord[];
  errors: string[];
  warnings: string[];
};
