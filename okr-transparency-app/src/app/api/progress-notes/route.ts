import { NextResponse, type NextRequest } from "next/server";
import { teamQuarterConfig } from "@/lib/team-quarters";
import { quarterAccess } from "@/lib/team-organization";
import { periodsForViewer } from "../../../lib/period-stages";
import { requireApiAccess } from "../../../lib/admin/api-access";
import { readAdminConfig } from "../../../lib/admin/config";
import { canEditTeamOwner, canManageTeam, resolveRequestAccess, validateProgressPeriod } from "../../../lib/admin/permissions";
import { readPeriodRecords, updatePublishedRecordProgress } from "../../../lib/okr/drafts";
import { SnapshotConflictError } from "../../../lib/okr/store";
import { prepareProgressNote, readProgressNotesForObjective, writeProgressNote } from "../../../lib/okr/progress-notes";
import type { ConfidenceLevel } from "../../../lib/okr/types";

export async function GET(request: NextRequest) {
  const authorization = await requireApiAccess(request);
  if (!authorization.ok) return authorization.response;

  const searchParams = request.nextUrl.searchParams;
  const team = searchParams.get("team") ?? "";
  const periodId = searchParams.get("period") ?? "";
  const objectiveId = searchParams.get("objective") ?? "";

  if (!team || !periodId || !objectiveId) {
    return NextResponse.json({ error: "team, period, and objective are required" }, { status: 400 });
  }

  const { config, access } = authorization;
  if (!config.settings.allowProgressNotes) {
    return NextResponse.json({ error: "Weekly updates disabled" }, { status: 403 });
  }
  if (!periodsForViewer(config, access.role).some(period => period.id === periodId) ||
      !config.teams.some(item => item.enabled && item.name === team) ||
      !(await readPeriodRecords(periodId, config))?.some(record => record.team === team && record.okr_id === objectiveId)) {
    return NextResponse.json({ error: "Published OKR record not found" }, { status: 404 });
  }
  const notes = await readProgressNotesForObjective(team, periodId, objectiveId, { config });
  return NextResponse.json({ notes }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function PUT(request: NextRequest) {
  try {
    const storedConfig = await readAdminConfig();
    const account = await resolveRequestAccess(request, storedConfig);
    if (!account) return NextResponse.json({ error: "Login required" }, { status: 401 });

    const body = await request.json() as {
      team?: string;
      periodId?: string;
      objectiveId?: string;
      weekStart?: string;
      summary?: string;
      note?: string;
      status?: string;
      risks?: string;
      previousNoteAt?: string | null;
      previousRisks?: string;
      clearRisks?: boolean;
      previous?: {progress: number | null; actual: string; status: ConfidenceLevel};
      nextSteps?: string;
      actual?: string;
      progress?: number | null;
      evidenceUrl?: string;
      updatedBy?: string;
    };

    if (!body.team || !body.periodId || !body.objectiveId) {
      return NextResponse.json({ error: "team, periodId, and objectiveId are required" }, { status: 400 });
    }
    const config = await teamQuarterConfig(storedConfig, body.periodId);
    const access = quarterAccess(config, account);
    if (!config.settings.allowProgressNotes || !config.teams.some(team => team.enabled && team.name === body.team)) {
      return NextResponse.json({ error: "Weekly updates unavailable" }, { status: 403 });
    }
    const period = validateProgressPeriod(config, body.periodId);
    if (!period.ok) return NextResponse.json({ error: period.error }, { status: 403 });
    const periodRecords = await readPeriodRecords(body.periodId, config) ?? [];
    const objective = periodRecords.find((record) => record.team === body.team && record.okr_id === body.objectiveId);
    if (!objective) return NextResponse.json({ error: "Published OKR record not found" }, { status: 404 });
    if (!canEditTeamOwner(config, body.team, access, objective.owner ?? "") ||
        (objective.objective_scope === "member" && !canManageTeam(config, body.team, access) &&
          objective.owner_email?.trim().toLowerCase() !== access.email.toLowerCase())) {
      return NextResponse.json({ error: "No progress note permission for this team" }, { status: 403 });
    }

    const sync = !!objective.kr && (body.actual !== undefined || body.progress !== undefined);
    const currentRisk = objective.risks ?? "";
    const currentProgress = objective.score === null ? null : Number((objective.score * 100).toFixed(8));
    if (sync && ((body.clearRisks && body.previousRisks !== currentRisk) ||
        (body.previousRisks !== undefined && body.previousRisks !== currentRisk) ||
        (body.previous && (body.previous.progress !== currentProgress ||
          body.previous.actual !== objective.actual || body.previous.status !== objective.confidence)))) {
      return NextResponse.json({error:"KR changed. Reload before saving."}, {status:409});
    }
    const risks = sync && !body.risks?.trim() && body.clearRisks !== true ? currentRisk : body.risks;
    const input = {
      team: body.team, periodId: body.periodId, objectiveId: body.objectiveId,
      weekStart: body.weekStart, summary: body.summary ?? body.note ?? "",
      status: normalizeStatus(body.status) ?? (sync ? objective.confidence : undefined),
      risks, nextSteps: body.nextSteps, actual: body.actual ?? (sync ? objective.actual : undefined),
      progress: body.progress === undefined && sync ? currentProgress : body.progress,
      evidenceUrl: body.evidenceUrl, updatedBy: access.displayName
    };
    if (sync) {
      // Validate the entire weekly note before touching the published snapshot.
      const note = prepareProgressNote(input);
      await updatePublishedRecordProgress({
        periodId: body.periodId, team: body.team, recordId: body.objectiveId,
        actual: body.actual, progress: body.progress, confidence: note.status, risks: note.risks,
        actor: access.displayName, expected: objective, note, previousNoteAt: body.previousNoteAt ?? null
      });
      return NextResponse.json({ note });
    }
    const note = await writeProgressNote(input, { previousNoteAt: body.previousNoteAt ?? null });
    return NextResponse.json({ note });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unknown progress note save error" },
      { status: error instanceof SnapshotConflictError ? 409 : 422 }
    );
  }
}

function normalizeStatus(status: string | undefined): ConfidenceLevel | undefined {
  return status === "Green" || status === "Yellow" || status === "Red" ? status : undefined;
}
