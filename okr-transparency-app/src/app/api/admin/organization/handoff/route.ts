import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { AdminConfigConflictError, readAdminConfig, writeAdminConfig } from "@/lib/admin/config";
import { canManageAdmin, resolveRequestAccess } from "@/lib/admin/permissions";
import { localRuntime } from "@/lib/local-runtime";
import { getCalendar } from "@/lib/quarter-workspace";
import { teamQuarterConfig } from "@/lib/team-quarters";
import { directEngineering } from "@lab/team-structure.mjs";
import { isSameSitePost } from "@/lib/quarter-access";
import { rosterFor, type RosterTeam } from "@/lib/organization-versions";
import { organizationForQuarter } from "@/lib/team-organization";
import { planHandoff, type HandoffInput, type HandoffSource } from "@/lib/team-handoff";
import { readPeriodSnapshotState, readPeriodRecords, readStoredDraft } from "@/lib/okr/drafts";
import { preparePeriodHandoff } from "@/lib/okr/team-handoff";

export const runtime = "nodejs";
const fail = (error:string,status = 422) => NextResponse.json({error},{status});
const fingerprint = (value:unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

async function handle(request:NextRequest, post:boolean) {
  const config = await readAdminConfig();
  const access = await resolveRequestAccess(request,config);
  if (!access || !canManageAdmin(access)) return fail("需要管理员权限",403);
  const params = request.nextUrl.searchParams;
  const period = params.get("period") ?? "";
  const month = Number(params.get("month") ?? 1);
  const calendar = await getCalendar();
  const row = calendar?.periods.find(p=>p.id===period);
  if (!calendar || !row || !directEngineering(period)) return fail("仅可调整未归档的季度",403);
  const native = row.source === "workspace";
  if (![1,2,3].includes(month) || (!native && month!==1)) return fail("生效月份无效");
  const workspace = native ? await (await import("@lab/store.mjs")).workspaceRoster(period,config,month) : null;
  const effective = await teamQuarterConfig(config,period);
  const stage = workspace?.stage ?? effective.periods.find(p=>p.id===period)?.status;
  if (stage !== "active" && stage !== "setting") return fail("该季度已冻结",403);
  const teams: RosterTeam[] = workspace?.teams ?? rosterFor(config,period);
  const team = teams.find(t=>t.id===params.get("team"));
  if (!team) return fail("未找到来源团队",404);
  const snapshot = native ? null : await readPeriodSnapshotState(period,effective);
  const records = (snapshot?.records ?? []).filter(r=>r.team===team.name);
  const personal = workspace?.view.personalRows.filter(g=>g.team===team.id) ?? [];
  const version = fingerprint([period,month,team.id,config.revision,workspace?.headRevision,workspace?.rev,snapshot?.revision]);
  const source: HandoffSource = {
    version,team,month,personal:workspace ? personal.length : records.filter(r=>r.objective_scope==="member"&&r.kr).length,
    results:workspace ? workspace.view.rows.filter(g=>g.team===team.id&&!g.terminated).map(g=>({
      id:g.id,title:g.title,owner:g.owner,score:g.finalScore,risk:!!g.risk,decision:!!g.decision
    })) : records.filter(r=>r.kr&&r.objective_scope!=="member").map(r=>({
      id:r.okr_id,title:r.kr,owner:r.owner,score:r.score===null?null:Math.round(r.score*100),risk:!!r.risks,decision:!!r.decisions_needed
    }))
  };
  if (!post) return NextResponse.json({source,teams},{headers:{"Cache-Control":"no-store"}});
  const body = await request.json().catch(()=>null);
  if (!body?.input || !["preview","apply"].includes(body.operation)) return fail("请先预览交接方案");
  if (body.version!==version) return fail("组织或 OKR 已更新，请重新打开向导",409);
  const input: HandoffInput = body.input;
  let plan;
  try {
    plan = planHandoff(config,period,teams,source,input,access.displayName);
  } catch (e) { return fail(e instanceof Error ? e.message : "分配无效"); }
  const split = input.mode!=="transfer";
  const token = (extra:unknown) => fingerprint([version,access.email,input,extra]);
  const preview = (key:string) => NextResponse.json({ preview:plan.preview, token:key });
  const stale = () => fail("数据已变更，请重新预览",409);
  try {
    if (workspace) {
      const moved = new Map(plan.moves.map(m=>[m.id,m.target]));
      const changes = plan.moves.map(m => {
        const prior = workspace.view.rows.find(g=>g.id===m.id)!;
        return {id:m.id,team:m.target.id,mode:"lead",owner:workspace.people.get(m.target.lead),
          ...(!prior.master && prior.home===team.id ? {home:m.target.id} : {})};
      });
      const personalMoves: {id:string;team:string;home:string}[] = [];
      if (split) {
        for (const g of personal) {
          const email = workspace.emails.get(g.owner);
          const dest = email && plan.destinations.get(input.people[email]);
          if (!dest) return fail("无法解析个人目标归属，请核对成员");
          if (dest.id!==team.id) personalMoves.push({id:g.id,team:dest.id,home:dest.id});
        }
        for (const g of workspace.view.rows) {
          if (g.team!==team.id || moved.has(g.id)) continue;
          if (g.terminated && input.mode==="full") return fail("该队有已终止的历史 KR，请保留原团队或改在下一季度拆分");
          if (!g.terminated && g.mode==="person" && input.people[workspace.emails.get(g.owner)]!==team.id) {
            return fail("留在原队的 KR 负责人已转出，请核对分配");
          }
        }
      }
      plan.preview.personal = personalMoves.length;
      const key=token(workspace.rev);
      if (body.operation==="apply" && body.token!==key) return stale();
      const roster = input.mode==="partial" ? [plan.destinations.get(team.id)!,...plan.created] :
        input.mode==="full" ? plan.created : [];
      const summary = plan.preview.summary + " · " + (3*(Number(period.at(-1))-1)+month) + " 月生效";
      const { runWorkspaceHandoff } = await import("@lab/store.mjs");
      await runWorkspaceHandoff(localRuntime()?request.cookies.get("okr-local")?.value??"":"",access.email,
        period,workspace,team.id,roster,changes,personalMoves,summary,body.operation==="preview");
      if (body.operation==="preview") return preview(key);
    } else if (snapshot) {
      if (split) for (const future of calendar.periods.filter(p=>p.id>period && p.source!=="workspace")) {
        const roster=organizationForQuarter(config,future.id);
        const [rows,draft]=await Promise.all([readPeriodRecords(future.id,roster),readStoredDraft(team.name,future.id,roster)]);
        if (rows?.some(r=>r.team===team.name) || draft?.objectives.length || draft?.removedIds?.length) {
          return fail(future.shortLabel+" 已有目标或草稿，需先核对后续季度");
        }
      }
      plan.preview.personal = split ? records.filter(r=>r.kr && r.objective_scope==="member" &&
        r.owner_email && input.people[r.owner_email]!==team.id).length : 0;
      const prepared=await preparePeriodHandoff(config,period,snapshot,team,input,plan,access.displayName);
      const key=token(prepared.draftVersions);
      if (body.operation==="preview") return preview(key);
      if (body.token!==key) return stale();
      await writeAdminConfig(prepared.config,access.displayName,config.revision,prepared.writes);
    }
    return NextResponse.json({summary:plan.preview.summary});
  } catch(e) {
    if (e instanceof AdminConfigConflictError) return stale();
    if (e instanceof Error && e.name==="WorkflowError") return fail(e.message,409);
    if (e instanceof Error && e.name==="Error" && /[\u4e00-\u9fff]/.test(e.message)) return fail(e.message);
    throw e;
  }
}

export function GET(request: NextRequest) { return handle(request,false); }
export function POST(request: NextRequest) {
  return isSameSitePost(request) ? handle(request,true) : fail("请从本应用提交变更",403);
}
