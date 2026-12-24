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
type Body = { team?: RosterTeam; retire?: boolean; base?: RosterTeam | null; revision?: number; workspaceRevision?: number; merge?: { into?: string; keepOwners?: boolean } } | null;
/** Someone saved in the quarter in the meantime, a report for example. The change is worked out again on top of it. */
class Stale extends Error {}
const attempts = 4;
const listed = (team?: RosterTeam | null) => team && JSON.stringify([team.name, team.color, team.lead, [...team.members].sort()]);

async function organization(request: NextRequest, body?: Body): Promise<NextResponse> {
  const save = body !== undefined;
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
    return NextResponse.json({ period, month, editable, teams, chiefs: workspace?.chiefs, history, upcoming: workspace?.upcoming ?? [], workload: workspace?.workload,
      revision: config.revision, workspaceRevision: workspace?.rev },
      { headers: { "Cache-Control": "no-store" } });
  }
  if (!editable) return fail("该季度组织只读", 403);
  if (!body?.team || typeof body.team.id !== "string" || typeof body.team.name !== "string" ||
      typeof body.retire !== "boolean") return fail("请核对团队信息");
  const editing = body.team.id, shown = editing === "eng" ? workspace?.chiefs : teams.find(t => t.id === editing);
  if (workspace && body.base !== undefined) {
    // Only the team in the form has to be as it was shown. Reports and other teams do not matter.
    if (editing && !shown) return fail("该团队已被合并或撤销，请刷新后重试", 409);
    if (editing && listed(shown) !== listed(body.base)) return fail("该团队刚被其他人调整，请刷新后重试", 409);
  } else if (body.revision !== config.revision || body.workspaceRevision !== workspace?.rev) return fail("组织已更新，请刷新后重试", 409);
  if (body.merge) return workspace ? merge(body.team.id, body.merge) : fail("该季度不能合并团队，请选择 2027 Q1 及以后的季度");
  if (body.team.id === "eng") return workspace ? saveChiefs(body.team) : fail("该季度没有 CTO/VP 名单，请选择 2027 Q1 及以后的季度");
  let next;
  try {
    next = applyRosterChange(config, period, body.team, body.retire, access.displayName, teams);
  } catch (error) {
    return fail(error instanceof Error ? error.message : "请核对变更");
  }
  const { team, retired, summary: change } = next.organizationChanges.at(-1)!;
  const summary = change + from();
  if (workspace) {
    const unknown = [team.lead, ...team.members].find(email => email && !workspace.people.get(email));
    if (unknown && !retired) return fail(unknown + " 的账号尚未同步到该季度，请核对账号后重试", 409);
    const updated = retired ? { ...workspace.current.find(t => t.id === team.id), retired: true } : {
      id: team.id, name: team.name, parent: "eng", color: team.color, lead: workspace.people.get(team.lead),
      members: team.members.map(email => workspace.people.get(email))
    };
    const changed = body.team.id ? workspace.current.map(t => t.id === team.id ? { ...t, ...updated } : t) : [...workspace.current, updated];
    await saveRoster(changed, summary);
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

  /** The month a change starts in, unless it applies at once. */
  function from() {
    return workspace && month > workspace.present ? ` · ${3 * (Number(period.at(-1)) - 1) + month} 月起` : "";
  }

  async function merge(id: string, { into, keepOwners }: NonNullable<NonNullable<Body>["merge"]>) {
    const source = teams.find(t => t.id === id), target = teams.find(t => t.id === into);
    if (!source || !target || source === target) return fail("请选择接收团队");
    if (!target.lead) return fail(target.name + " 没有有效的负责人，请先指定");
    const label = source.name + " 并入 " + target.name + from();
    await saveRoster(workspace!.current.map(t => t.id === id ? { ...t, mergedInto: target.id } : t), label, { keepOwners: keepOwners !== false });
    return NextResponse.json({ id: target.id, summary: label });
  }

  async function saveRoster(changed: unknown[], label: string, more: object = {}) {
    const { execute } = await import("@lab/store.mjs");
    try {
      await execute(localRuntime() ? request.cookies.get("okr-local")?.value ?? "" : "", {
        type: "change", action: "org", adminCommand: true, actor: "管理视角", period, month, rev: workspace!.rev,
        teams: changed, changes: [], label, ...more
      }, access!.email);
    } catch (error) {
      if (error instanceof Error && (error as { code?: string }).code === "stale") throw new Stale(error.message);
      throw error;
    }
  }

  // Engineering itself holds the CTO and the VPs. Its name and place in the organization never change.
  async function saveChiefs({ lead, members }: RosterTeam) {
    if (!lead || !Array.isArray(members)) return fail("请选择工程负责人");
    const names = [...new Set([lead, ...members])].map(email => ({ email, name: workspace!.people.get(email) }));
    const unknown = names.find(person => !person.name);
    if (unknown) return fail(unknown.email + " 的账号未启用或尚未同步到该季度，请核对账号后重试", 409);
    const before = workspace!.chiefs, sorted = (list: string[]) => [...list].sort().join();
    if (before.lead === lead && sorted(before.members) === sorted(members.filter(m => m !== lead))) return fail("名单没有变化");
    const label = "CTO/VP 名单 · " + names.map(person => person.name).join("、") + from();
    await saveRoster(workspace!.current.map(t => t.id === "eng" ? { ...t, lead: names[0].name, members: names.slice(1).map(p => p.name) } : t), label);
    return NextResponse.json({ id: "eng", summary: label });
  }
}

export function GET(request: NextRequest) { return organization(request); }
export async function POST(request: NextRequest) {
  if (!isSameSitePost(request)) return fail("请从本应用提交变更", 403);
  const body: Body = await request.json().catch(() => null);
  for (let attempt = 1; ; attempt++) {
    try { return await organization(request, body); }
    catch (error) {
      if (error instanceof Stale && attempt < attempts) continue;
      if (!(error instanceof Stale || error instanceof Error && error.name === "WorkflowError")) throw error;
      await logRefusal({ type: "organization", period: request.nextUrl.searchParams.get("period") }, [error.message], error instanceof Stale ? "stale" : (error as { code?: string }).code);
      return fail(error.message, 409);
    }
  }
}
