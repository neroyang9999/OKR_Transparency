import { NextRequest, NextResponse } from "next/server";
import { readAdminConfig, writeAdminConfig, AdminConfigConflictError } from "@/lib/admin/config";
import { canManageAdmin, resolveRequestAccess } from "@/lib/admin/permissions";
import { isSameSitePost } from "@/lib/quarter-access";
import { logRefusal } from "@/lib/refusal-log";
import { getCalendar } from "@/lib/quarter-workspace";
import { teamQuarterConfig } from "@/lib/team-quarters";
import { localRuntime } from "@/lib/local-runtime";
import { actionQuarterStage } from "@/app/my/quarter";
import { applyRosterChange, rosterFor, type RosterTeam } from "@/lib/organization-versions";
import { organizationForQuarter } from "@/lib/team-organization";
import { readPeriodRecords, readStoredDraft } from "@/lib/okr/drafts";
import { directEngineering, firstEngineeringChange } from "@lab/team-structure.mjs";

export const runtime = "nodejs";
const fail = (error: string, status = 422) => NextResponse.json({ error }, { status });

async function organization(request: NextRequest, save: boolean) {
  const config = await readAdminConfig();
  const access = await resolveRequestAccess(request, config);
  if (!access || !canManageAdmin(access)) return fail("需要管理员权限", 403);
  const period = request.nextUrl.searchParams.get("period") ?? "";
  const calendar = await getCalendar();
  const row = calendar?.periods.find(p => p.id === period);
  if (!calendar || !row) return fail("季度不存在", 404);
  const native = row.source === "workspace";
  const month = Number(request.nextUrl.searchParams.get("month") ?? 1);
  if (![1,2,3].includes(month) || (!native && month !== 1)) return fail("请选择本季度内的月份");
  const workspace = native ? await (await import("@lab/store.mjs")).workspaceRoster(period, config, month) : null;
  const teams: RosterTeam[] = workspace?.teams ?? rosterFor(config, period);
  const stage = native ? workspace!.stage : (await teamQuarterConfig(config)).periods.find(p => p.id === period)?.status;
  const editable = directEngineering(period) && actionQuarterStage(row) !== "archived" && (stage === "active" || stage === "setting");
  if (!save) {
    const changes = (config.organizationChanges ?? []).filter(c => c.period <= period);
    const history = [
      ...(directEngineering(period) ? [{ ...firstEngineeringChange, actor: "初始组织", at: "" }] : []),
      ...changes.map(({ period, summary, at, actor }) => ({ period, summary, at, actor })),
      ...(workspace?.history ?? [])
    ].reverse();
    return NextResponse.json({ period, month, editable, teams, chiefs: workspace?.chiefs, history, revision: config.revision, workspaceRevision: workspace?.rev },
      { headers: { "Cache-Control": "no-store" } });
  }
  if (!editable) return fail("该季度组织只读", 403);
  const body = await request.json().catch(() => null);
  if (!body?.team || typeof body.team.id !== "string" || typeof body.team.name !== "string" ||
      typeof body.retire !== "boolean") return fail("请核对团队信息");
  if (body.revision !== config.revision || body.workspaceRevision !== workspace?.rev) return fail("组织已更新，请刷新后重试", 409);
  if (body.team.id === "eng") return workspace ? saveChiefs(body.team) : fail("该季度没有 CTO/VP 名单，请选择 2027 Q1 及以后的季度");
  let next;
  try {
    next = applyRosterChange(config, period, body.team, body.retire, access.displayName, teams);
  } catch (error) {
    return fail(error instanceof Error ? error.message : "请核对变更");
  }
  const { team, retired, summary } = next.organizationChanges.at(-1)!;
  if (workspace) {
    const unknown = [team.lead, ...team.members].find(email => email && !workspace.people.get(email));
    if (unknown && !retired) return fail(unknown + " 的账号尚未同步到该季度，请核对账号后重试", 409);
    const updated = retired ? { ...workspace.current.find(t => t.id === team.id), retired: true } : {
      id: team.id, name: team.name, parent: "eng", color: team.color, lead: workspace.people.get(team.lead),
      members: team.members.map(email => workspace.people.get(email))
    };
    const changed = body.team.id ? workspace.current.map(t => t.id === team.id ? { ...t, ...updated } : t) : [...workspace.current, updated];
    const refused = await saveRoster(changed, summary);
    if (refused) return refused;
  } else {
    // Existing workspace quarters have their own dated roster. Only inspect
    // quarters that actually inherit this configuration.
    for (const q of calendar.periods.filter(p => p.source !== "workspace" && p.id >= period)) {
      if (actionQuarterStage(q) === "archived") return fail("已有后续归档季度，不能追溯调整");
      if (!body.team.id) continue;
      const before = organizationForQuarter(config, q.id);
      const prior = before.teams.find(t => t.id === team.id);
      if (!prior) continue;
      const [rows, draft] = await Promise.all([readPeriodRecords(q.id, before), readStoredDraft(prior.name, q.id, before)]);
      const records = (rows ?? []).filter(r => r.team === prior.name);
      if (retired && (records.length || draft?.objectives.length || draft?.removedIds?.length)) {
        return fail(`${q.shortLabel} 仍有 OKR 或草稿，请先完成交接`);
      }
      const kept = new Set([team.lead, ...team.members]);
      const orphan = records.some(r => r.objective_scope === "member" && r.owner_email && !kept.has(r.owner_email)) ||
        draft?.objectives.some(o => o.objectiveScope === "member" && o.ownerEmail && !kept.has(o.ownerEmail));
      if (orphan) return fail(`${q.shortLabel} 有成员的个人 OKR 或草稿尚未交接，请保留该成员`);
    }
    try {
      await writeAdminConfig(next, access.displayName, config.revision);
    } catch (error) {
      if (!(error instanceof AdminConfigConflictError)) throw error;
      await logRefusal({ type: "organization", period }, [error.message], "stale");
      return fail(error.message, 409);
    }
  }
  return NextResponse.json({ id: team.id, summary });

  async function saveRoster(changed: unknown[], label: string) {
    const { execute } = await import("@lab/store.mjs");
    try {
      await execute(localRuntime() ? request.cookies.get("okr-local")?.value ?? "" : "", {
        type: "change", action: "org", adminCommand: true, actor: "管理视角", period, month, rev: workspace!.rev,
        teams: changed, changes: [], label
      }, access!.email);
    } catch (error) {
      if (!(error instanceof Error && error.name === "WorkflowError")) throw error;
      await logRefusal({ type: "organization", period }, [error.message], (error as { code?: string }).code);
      return fail(error.message, 409);
    }
  }

  // Engineering itself holds the CTO and the VPs. Its name and place in the organization never change.
  async function saveChiefs({ lead, members }: RosterTeam) {
    if (!lead || !Array.isArray(members)) return fail("请选择工程负责人");
    const names = [...new Set([lead, ...members])].map(email => ({ email, name: workspace!.people.get(email) }));
    const unknown = names.find(person => !person.name);
    if (unknown) return fail(unknown.email + " 的账号未启用或尚未同步到该季度，请核对账号后重试", 409);
    const before = workspace!.chiefs, listed = (list: string[]) => [...list].sort().join();
    if (before.lead === lead && listed(before.members) === listed(members.filter(m => m !== lead))) return fail("名单没有变化");
    const label = "CTO/VP 名单 · " + names.map(person => person.name).join("、");
    const refused = await saveRoster(workspace!.current.map(t => t.id === "eng" ? { ...t, lead: names[0].name, members: names.slice(1).map(p => p.name) } : t), label);
    return refused ?? NextResponse.json({ id: "eng", summary: label });
  }
}

export function GET(request: NextRequest) { return organization(request, false); }
export function POST(request: NextRequest) {
  if (!isSameSitePost(request)) return fail("请从本应用提交变更", 403);
  return organization(request, true);
}
