import { NextResponse, type NextRequest } from "next/server";
import { teamQuarterConfig } from "@/lib/team-quarters";
import { quarterAccess } from "@/lib/team-organization";
import { allowsOkrEdits, periodsForViewer } from "../../../../lib/period-stages";
import { requireApiAccess } from "@/lib/admin/api-access";
import { readAdminConfig } from "@/lib/admin/config";
import { DraftConflictError, readDraft, writeOwnerScopedDraft } from "@/lib/okr/drafts";
import { applyDraftObjectiveScope, filterDraftByOwner, normalizeDraft, retainDraftOwners, validateDraft, withExistingLocalizedContent, type OkrDraft } from "@/lib/okr/edit-types";
import { translateDraftContent } from "@/lib/okr/translation";
import { ownerScopeForMember, ownerScopeForTeam } from "@/lib/okr/owner-scope";
import { authorizeDraftChange, getTeamEditPolicy, resolveRequestAccess } from "@/lib/admin/permissions";

export async function GET(request: NextRequest) {
  const authorization = await requireApiAccess(request);
  if (!authorization.ok) return authorization.response;

  const searchParams = request.nextUrl.searchParams;
  const { config, access } = authorization;
  const team = searchParams.get("team") ?? config.defaultTeam;
  const periodId = searchParams.get("period") ?? config.defaultPeriodId;
  if (!periodsForViewer(config, access.role).some(period => period.id === periodId)) {
    return NextResponse.json({ error: "Period unavailable" }, { status: 404 });
  }
  const policy = getTeamEditPolicy(config, team, access);
  const member = searchParams.get("member")?.trim().toLowerCase();
  if (!policy.canEdit || (!policy.canPublish && member !== access.email.toLowerCase())) {
    return NextResponse.json({ error: "No access to this draft" }, { status: 403 });
  }
  const scope = member ? ownerScopeForMember(config, team, member) : ownerScopeForTeam(config, team);
  if (!scope || !config.teams.some(item => item.enabled && item.name === team)) {
    return NextResponse.json({ error: "Draft unavailable" }, { status: 404 });
  }
  const draft = filterDraftByOwner(await readDraft(team, periodId), scope.aliases, scope.owner, scope);
  return NextResponse.json({ draft, validation: validateDraft(draft) }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function PUT(request: NextRequest) {
  try {
    const storedConfig = await readAdminConfig();
    const account = await resolveRequestAccess(request, storedConfig);
    if (!account) return NextResponse.json({ error: "Login required" }, { status: 401 });

    const body = await request.json() as OkrDraft & { ownerEmail?: string; editorVersion?: number };
    if (body.editorVersion !== 2) return NextResponse.json({
      error: "编辑器已升级。请先复制未保存的内容，刷新后核对再保存。Copy your edits and refresh before saving."
    }, { status: 409 });
    const draft = body as OkrDraft;
    const config = await teamQuarterConfig(storedConfig, draft.periodId);
    const access = quarterAccess(config, account);
    const ownerScope = body.ownerEmail
      ? ownerScopeForMember(config, draft.team, body.ownerEmail)
      : ownerScopeForTeam(config, draft.team);
    if (!ownerScope) {
      return NextResponse.json({ error: body.ownerEmail ? "Member is not configured for this team" : "Team is not configured" }, { status: 403 });
    }
    const policy = getTeamEditPolicy(config, draft.team, access);
    if (!policy.canEdit || !config.teams.some(team => team.enabled && team.name === draft.team) ||
        (body.ownerEmail && !policy.canPublish && access.email.toLowerCase() !== ownerScope.ownerEmail)) {
      return NextResponse.json({ error: "No access to this draft" }, { status: 403 });
    }
    if (!allowsOkrEdits(config.periods.find(period => period.id === draft.periodId)?.status)) {
      return NextResponse.json({ error: "Period is not open for OKR changes" }, { status: 403 });
    }
    const previous = await readDraft(draft.team, draft.periodId);
    const previousForAuthorization = filterDraftByOwner(previous, ownerScope.aliases, ownerScope.owner, ownerScope);
    const scoped = normalizeDraft(applyDraftObjectiveScope(draft, ownerScope), ownerScope.owner, true);
    const nextForAuthorization = ownerScope.objectiveScope === "team"
      ? retainDraftOwners(scoped, previousForAuthorization, ownerScope.owner)
      : scoped;
    // Personal ownership was checked by account above. Team contributors may only edit their assigned KRs.
    if (ownerScope.objectiveScope === "team") {
      const authorization = authorizeDraftChange(config, access, previousForAuthorization, nextForAuthorization);
      if (!authorization.ok) return NextResponse.json({ error: authorization.error }, { status: 403 });
    }

    const translation = await translateDraftContent(withExistingLocalizedContent(nextForAuthorization, previousForAuthorization));
    const saved = await writeOwnerScopedDraft(translation.draft, ownerScope);
    const responseDraft = filterDraftByOwner(saved, ownerScope.aliases, ownerScope.owner, ownerScope);
    return NextResponse.json({ draft: responseDraft, validation: validateDraft(responseDraft), translationWarnings: translation.warnings });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unknown draft save error" },
      { status: error instanceof DraftConflictError ? 409 : 422 }
    );
  }
}
