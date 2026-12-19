import type { AdminConfig } from "./admin/config";
import { canManageTeam, getTeamEditPolicy, type UserAccess } from "./admin/permissions";
import { selectableTeamOwners } from "./admin/team-owners";
import type { OkrDraft } from "./okr/edit-types";
import type { ProgressNote } from "./okr/progress-notes";
import { memberScopedRecords } from "./okr/owner-scope";
import type { OkrRecord } from "./okr/types";

const staleAfterMs = 7 * 24 * 60 * 60 * 1000;

export type ActionCenterKr = {
  record: OkrRecord;
  lastActivityAt: string;
  isStale: boolean;
};

export type PendingReview = {
  team: string;
  ownerEmail?: string;
  updatedAt: string;
  draftObjectiveCount: number;
};

export type AlignmentUpdate = {
  source: OkrRecord;
  target: OkrRecord;
  lastActivityAt: string;
};

export type ActionCenterData = {
  ownedKrs: ActionCenterKr[];
  staleKrs: ActionCenterKr[];
  updateDueKrs: ActionCenterKr[];
  attentionKrs: ActionCenterKr[];
  alignmentUpdates: AlignmentUpdate[];
  pendingReviews: PendingReview[];
};

/** Records are the published snapshot for one period. A newer draft can coexist with it. */
export function teamPublications(config: AdminConfig, access: UserAccess, records: OkrRecord[], drafts: OkrDraft[]) {
  const users = selectableTeamOwners(config.users);
  return config.teams.filter(team => team.enabled && canManageTeam(config, team.name, access)).map(({name}) => {
    const teamRecords = records.filter(row => row.team === name);
    const pending = drafts.find(draft => draft.team === name)?.objectives.filter(o => o.status === "draft") ?? [];
    // Scope follows the editor. A team KR assigned to someone is not their personal OKR.
    const drafting = new Set(pending.filter(o => o.objectiveScope === "member")
      .map(o => normalizeToken(o.ownerEmail ?? "")).filter(Boolean));
    const roster = new Map(users.filter(user => user.teams.includes(name)).map(user => [normalizeToken(user.email), user]));
    const members = [...roster.values()].map(user => {
      const personal = memberScopedRecords(teamRecords, user.email);
      return { user, personal, published: personal.length > 0, hasDraft: drafting.has(normalizeToken(user.email)) };
    });
    // Keep published history visible to the managing lead without attributing it to a namesake.
    const unmatched = teamRecords.filter(row => !row.kr && row.objective_scope === "member" &&
      !roster.has(normalizeToken(row.owner_email ?? "")));
    return {
      team: name,
      unmatched,
      published: teamRecords.some(row => !row.kr && row.objective_scope !== "member"),
      hasDraft: pending.some(o => o.objectiveScope !== "member"),
      members,
      publishedCount: members.filter(member => member.published).length
    };
  });
}

export function buildActionCenter(input: {
  config: AdminConfig;
  access: UserAccess;
  periodId: string;
  records: OkrRecord[];
  progressNotes: ProgressNote[];
  drafts: OkrDraft[];
  /** The period takes check-ins; otherwise nothing is due and Yellow defaults are not risks yet. */
  progressOpen?: boolean;
  /** The period takes OKR changes; otherwise drafts cannot be published and are not waiting on review. */
  okrOpen?: boolean;
  now?: Date;
}): ActionCenterData {
  const progressOpen = input.progressOpen ?? true;
  const okrOpen = input.okrOpen ?? true;
  const now = input.now ?? new Date();
  const aliases = input.access.ownerAliases.map(normalizeToken).filter(Boolean);
  const periodNotes = input.progressNotes.filter((note) => note.periodId === input.periodId);
  const recordById = new Map(input.records.map((record) => [record.okr_id, record]));
  const ownedKrs = input.records
    .filter((record) => Boolean(record.kr) && aliases.includes(normalizeToken(record.owner)))
    .map((record) => buildKrItem(record, periodNotes, now))
    .sort(compareKrs);
  const relevantTeams = new Set(input.access.teams);
  const staleKrs = input.config.settings.allowProgressNotes && progressOpen
    ? ownedKrs.filter((item) => item.isStale).sort(compareOldestActivity)
    : [];
  const cycleStart = parsePeriodStart(input.periodId);
  const cycleMissingKrs = cycleStart === null || !progressOpen ? [] : ownedKrs
    .filter((item) => {
      const lastUpdate = parseTimestamp(item.record.last_update);
      return lastUpdate === null || lastUpdate < cycleStart;
    })
    .sort(compareOldestActivity);

  return {
    ownedKrs,
    staleKrs,
    updateDueKrs: input.config.settings.allowProgressNotes ? staleKrs : cycleMissingKrs,
    attentionKrs: !progressOpen ? [] : ownedKrs
      .filter(({ record }) => record.confidence !== "Green" || Boolean(record.risks.trim()) || Boolean(record.decisions_needed.trim()))
      .sort(compareAttention),
    alignmentUpdates: input.records
      .filter((record) => !record.kr && Boolean(record.aligned_to_id))
      .map((source) => ({ source, target: recordById.get(source.aligned_to_id ?? "") }))
      .filter((item): item is { source: OkrRecord; target: OkrRecord } => Boolean(item.target))
      .filter(({ source, target }) =>
        source.team !== target.team && (
          aliases.includes(normalizeToken(target.owner)) || relevantTeams.has(target.team)
        )
      )
      .map(({ source, target }) => ({ source, target, lastActivityAt: normalizeDate(source.last_update) }))
      .sort((left, right) => right.lastActivityAt.localeCompare(left.lastActivityAt) || left.source.team.localeCompare(right.source.team)),
    pendingReviews: !okrOpen ? [] : input.drafts
      .filter(draft => draft.periodId === input.periodId && input.config.teams.some(t => t.enabled && t.name === draft.team))
      .flatMap(draft => {
        const { team, updatedAt } = draft;
        const policy = getTeamEditPolicy(input.config, team, input.access);
        const pending = draft.objectives.filter(o => o.status === "draft");
        const items: PendingReview[] = [];
        const teamCount = pending.filter(o => (o.objectiveScope ?? "team") === "team").length;
        if (policy.canPublish && teamCount) items.push({ team, updatedAt, draftObjectiveCount: teamCount });
        const ownerEmail = normalizeToken(input.access.email);
        if (policy.canEdit && ownerEmail && input.config.users.some(user =>
          user.enabled && user.teams.includes(team) && normalizeToken(user.email) === ownerEmail)) {
          const own = pending.filter(o => o.objectiveScope === "member" && normalizeToken(o.ownerEmail ?? "") === ownerEmail);
          if (own.length) items.push({ team, updatedAt, ownerEmail, draftObjectiveCount: own.length });
        }
        return items;
      })
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
  };
}

function buildKrItem(record: OkrRecord, notes: ProgressNote[], now: Date): ActionCenterKr {
  const relevantNotes = notes.filter((note) =>
    note.team === record.team && (note.objectiveId === record.okr_id || note.objectiveId === record.parent_id)
  );
  const timestamps = [record.last_update, ...relevantNotes.map((note) => note.updatedAt)]
    .map(parseTimestamp)
    .filter((value): value is number => value !== null);
  const latestTimestamp = timestamps.length > 0 ? Math.max(...timestamps) : null;

  return {
    record,
    lastActivityAt: latestTimestamp === null ? "" : new Date(latestTimestamp).toISOString(),
    isStale: latestTimestamp === null || now.getTime() - latestTimestamp > staleAfterMs
  };
}

function compareKrs(left: ActionCenterKr, right: ActionCenterKr) {
  return left.record.team.localeCompare(right.record.team) || left.record.okr_id.localeCompare(right.record.okr_id);
}

function compareOldestActivity(left: ActionCenterKr, right: ActionCenterKr) {
  if (!left.lastActivityAt) return -1;
  if (!right.lastActivityAt) return 1;
  return left.lastActivityAt.localeCompare(right.lastActivityAt);
}

function compareAttention(left: ActionCenterKr, right: ActionCenterKr) {
  return confidencePriority(right.record.confidence) - confidencePriority(left.record.confidence) || compareKrs(left, right);
}

function confidencePriority(confidence: OkrRecord["confidence"]) {
  return confidence === "Red" ? 2 : confidence === "Yellow" ? 1 : 0;
}

function parseTimestamp(value: string) {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : null;
}

function normalizeToken(value: string) {
  return value.trim().toLowerCase();
}

function normalizeDate(value: string) {
  const timestamp = parseTimestamp(value);
  return timestamp === null ? "" : new Date(timestamp).toISOString();
}

function parsePeriodStart(periodId: string) {
  const match = /^(\d{4})-q([1-4])$/i.exec(periodId.trim());
  if (!match) return null;
  return Date.UTC(Number(match[1]), (Number(match[2]) - 1) * 3, 1);
}
