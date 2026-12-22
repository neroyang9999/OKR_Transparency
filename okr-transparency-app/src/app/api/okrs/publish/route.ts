import { NextResponse, type NextRequest } from "next/server";
import { teamQuarterConfig } from "@/lib/team-quarters";
import { quarterAccess } from "@/lib/team-organization";
import { appendAdminEvent, readAdminConfig, type AdminConfig } from "@/lib/admin/config";
import { DraftConflictError, publishDraft } from "@/lib/okr/drafts";
import { ownerScopeForMember, ownerScopeForTeam } from "@/lib/okr/owner-scope";
import { SnapshotConflictError } from "@/lib/okr/store";
import { authorizePublish, getTeamEditPolicy, resolveRequestAccess, validateOkrEditablePeriod, type UserAccess } from "@/lib/admin/permissions";

export async function POST(request: NextRequest) {
  try {
    const storedConfig = await readAdminConfig();
    const account = await resolveRequestAccess(request, storedConfig);
    if (!account) return NextResponse.json({ error: "Login required" }, { status: 401 });

    const body = await request.json() as { team?: string; periodId?: string; ownerEmail?: string; updatedAt?: string; editorVersion?: number };
    if (body.editorVersion !== 2 || !body.updatedAt) return NextResponse.json({
      error: "请复制修改并刷新后再发布。Copy your edits and refresh before publishing."
    }, { status: 409 });
    const periodId = body.periodId ?? storedConfig.defaultPeriodId;
    const config = await teamQuarterConfig(storedConfig, periodId);
    const access = quarterAccess(config, account);
    const team = body.team ?? (config.teams.some(t => t.name === "Software") ? "Software" : "");
    const ownerScope = body.ownerEmail
      ? ownerScopeForMember(config, team, body.ownerEmail)
      : ownerScopeForTeam(config, team);
    if (!ownerScope || !config.teams.some(item => item.enabled && item.name === team)) {
      return NextResponse.json({ error: body.ownerEmail ? "Member is not configured for this team" : "Team is not configured" }, { status: 403 });
    }
    const authorization = body.ownerEmail
      ? authorizeOwnerScopedPublish(config, access, team, periodId, body.ownerEmail)
      : authorizePublish(config, access, team, periodId);
    if (!authorization.ok) return NextResponse.json({ error: authorization.error }, { status: 403 });

    const result = await publishDraft(team, periodId, ownerScope.owner, ownerScope, access.displayName, body.updatedAt);
    if (result.errors.length > 0) {
      await appendAdminEvent({
        type: "publish",
        actor: "Admin",
        status: "error",
        message: result.errors[0] ?? "Publish validation failed"
      });
      return NextResponse.json(result, { status: 422 });
    }
    await appendAdminEvent({
      type: "publish",
      actor: access.displayName,
      status: "ok",
      message: `Published ${team} ${periodId}`
    }).catch(() => result.warnings.push("已发布，但操作日志写入失败。Published, but audit logging failed."));
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof DraftConflictError) return NextResponse.json({ error: error.message }, { status: 409 });
    await appendAdminEvent({
      type: "publish",
      actor: "Admin",
      status: "error",
      message: error instanceof Error ? error.message : "Unknown publish error"
    });
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unknown publish error" },
      { status: error instanceof SnapshotConflictError ? 409 : 422 }
    );
  }
}

function authorizeOwnerScopedPublish(config: AdminConfig, access: UserAccess | null, team: string, periodId: string, ownerEmail: string) {
  const period = validateOkrEditablePeriod(config, periodId);
  if (!period.ok) return period;

  const policy = getTeamEditPolicy(config, team, access);
  if (!policy.canEdit) return { ok: false, error: "No edit permission for this team" };

  if (policy.canPublish) return { ok: true, error: "" };

  return access && access.email === ownerEmail.trim().toLowerCase()
    ? { ok: true, error: "" }
    : { ok: false, error: "Users can only publish their own OKRs" };
}
