import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { AdminConfigConflictError, readAdminConfig, writeAdminConfig } from "@/lib/admin/config";
import { canManageAdmin, resolveRequestAccess } from "@/lib/admin/permissions";
import { localRuntime } from "@/lib/local-runtime";
import { getCalendar } from "@/lib/quarter-workspace";
import { teamQuarterConfig } from "@/lib/team-quarters";
import { directEngineering } from "@lab/team-structure.mjs";
import { needsTeam } from "@lab/model.mjs";
import { isSameSitePost } from "@/lib/quarter-access";
import { logRefusal } from "@/lib/refusal-log";
import { rosterFor, type RosterTeam } from "@/lib/organization-versions";
import { organizationForQuarter } from "@/lib/team-organization";
import { planHandoff, type HandoffInput, type HandoffSource } from "@/lib/team-handoff";
import { readPeriodSnapshotState, readPeriodRecords, readStoredDraft } from "@/lib/okr/drafts";
import { preparePeriodHandoff } from "@/lib/okr/team-handoff";

export const runtime = "nodejs";
const fail = (error:string,status = 422) => NextResponse.json({error},{status});
const refuse = async (period:string|null,error:string,code?:string) => {
  await logRefusal({type:"handoff",period},[error],code);
  return fail(error,409);
};
const fingerprint = (value:unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

type Body = { input?: HandoffInput; operation?: string; version?: string; token?: string } | null;
/** Someone saved in the quarter in the meantime. The same request is checked again against what is there now. */
class Stale extends Error {}
const attempts = 4;

async function handle(request:NextRequest, body?:Body): Promise<NextResponse> {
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
  // In a workspace quarter only this team, its people and its KRs matter. Progress reports and other teams do not.
  const version = fingerprint(workspace ? [period,month,team,
    workspace.view.all.filter(g=>[g.team,g.home,g.suggest].includes(team.id)).map(g=>[g.id,g.title,g.team,g.home,g.suggest,g.owner,g.mode,!!g.terminated])] :
    [period,month,team.id,config.revision,snapshot?.revision]);
  const source: HandoffSource = {
    version,team,month,native,personal:workspace ? personal.length : records.filter(r=>r.objective_scope==="member"&&r.kr).length,
    results:workspace ? workspace.view.rows.filter(g=>g.team===team.id&&!g.terminated).map(g=>({
      id:g.id,title:g.title,owner:g.owner,email:workspace.emails.get(g.owner)??"",named:g.mode==="person",
      score:g.finalScore,risk:!!g.risk,decision:!!g.decision
    })) : records.filter(r=>r.kr&&r.objective_scope!=="member").map(r=>({
      id:r.okr_id,title:r.kr,owner:r.owner,email:config.users.find(u=>u.enabled&&u.displayName===r.owner)?.email??"",named:false,
      score:r.score===null?null:Math.round(r.score*100),risk:!!r.risks,decision:!!r.decisions_needed
    }))
  };
  if (body === undefined) return NextResponse.json({source,teams},{headers:{"Cache-Control":"no-store"}});
  if (!body?.input || !["preview","apply"].includes(body.operation ?? "")) return fail("请先预览交接方案");
  if (body.version!==version) return refuse(period,"组织或 OKR 已更新，请重新打开向导","stale");
  const input: HandoffInput = body.input;
  let plan;
  try {
    plan = planHandoff(config,period,teams,source,input,access.displayName);
  } catch (e) { return fail(e instanceof Error ? e.message : "分配无效"); }
  const split = input.mode!=="transfer";
  const token = (extra:unknown) => fingerprint([version,access.email,input,extra]);
  const preview = (key:string) => NextResponse.json({ preview:plan.preview, token:key });
  const stale = () => refuse(period,"数据已变更，请重新预览","stale");
  try {
    if (workspace) {
      const { runWorkspaceHandoff, workspaceRoster } = await import("@lab/store.mjs");
      const full = input.mode==="full";
      const roster = split ? [...plan.destinations.values()] : [];
      const unknown = [...new Set([...roster.flatMap(t=>[t.lead,...t.members]),...plan.moves.map(m=>m.assignee)])]
        .filter(email=>!workspace.people.get(email));
      if (unknown.length) return fail(config.users.filter(u=>unknown.includes(u.email)).map(u=>u.displayName||u.email).join("、")+" 的账号尚未同步到该季度，请核对账号后重试");
      const changes: {id:string;team?:string;mode?:string;owner?:string;home?:string;suggest?:string}[] = plan.moves.map(m => {
        const prior = workspace.view.rows.find(g=>g.id===m.id)!;
        return {id:m.id,team:m.target.id,mode:m.named&&!m.changed?"person":"lead",owner:workspace.people.get(m.assignee),
          ...((full||!prior.master) && prior.home===team.id ? {home:m.target.id} : {}),
          ...(prior.suggest===team.id ? {suggest:m.target.id} : {})};
      });
      const personalMoves: {id:string;team:string;home:string}[] = [];
      if (split) {
        for (const g of personal) {
          const email = workspace.emails.get(g.owner);
          const dest = email && plan.destinations.get(input.people[email]);
          // Personal goals of someone who already left go to the first receiving team, so that they stay readable.
          const target = dest || (full ? roster[0] : undefined);
          if (target && target.id!==team.id) personalMoves.push({id:g.id,team:target.id,home:target.id});
        }
      }
      if (full) {
        // A later month that already sets the roster of a receiving team would drop the people joining it now.
        const later = month<3 ? (await workspaceRoster(period,config,3)).teams : teams;
        const at = (list:RosterTeam[],id?:string) => list.find(t=>t.id===id);
        const clash = input.teams.find(t=>JSON.stringify(at(later,t.id))!==JSON.stringify(at(teams,t.id)));
        if (clash) return fail(`${at(teams,clash.id)!.name} 在后续月份已有组织调整，请先核对`);
        if (workspace.view.rows.some(g=>g.terminated&&[g.team,g.home,g.suggest].includes(team.id))) return fail("该队有已终止的历史 KR，请保留原团队或改在下一季度拆分");
        // KRs handed over earlier still name this team as their origin, which would keep it from retiring.
        for (const g of workspace.view.rows) {
          if (g.team===team.id || ![g.home,g.suggest].includes(team.id)) continue;
          if (needsTeam(g)) return fail(`总表 KR「${g.title}」还在等 ${team.name} 承接，请先改派`);
          changes.push({id:g.id,...(g.home===team.id?{home:g.team}:{}),...(g.suggest===team.id?{suggest:g.team}:{})});
        }
      }
      plan.preview.personal = personalMoves.length;
      // What was shown in the preview: the receiving teams as they will be, and everything that moves.
      const receiving=split?[...plan.destinations.values()]:[...new Set(plan.moves.map(m=>m.target))];
      const key=token([receiving.map(t=>[t.id&&teams.some(x=>x.id===t.id)?t.id:"",t.name,t.lead,t.members]),plan.preview.moves,personalMoves.map(g=>g.id)]);
      if (body.operation==="apply" && body.token!==key) return stale();
      const summary = plan.preview.summary + " · " + (3*(Number(period.at(-1))-1)+month) + " 月生效";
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
    if (e instanceof Error && (e as {code?:string}).code==="stale") throw new Stale(e.message);
    if (e instanceof Error && e.name==="WorkflowError") return refuse(period,e.message,(e as {code?:string}).code);
    if (e instanceof Error && e.name==="Error" && /[\u4e00-\u9fff]/.test(e.message)) return fail(e.message);
    throw e;
  }
}

export function GET(request: NextRequest) { return handle(request); }
export async function POST(request: NextRequest) {
  if (!isSameSitePost(request)) return fail("请从本应用提交变更",403);
  const body: Body = await request.json().catch(()=>null);
  for (let attempt=1;;attempt++) {
    try { return await handle(request,body); }
    catch (e) {
      if (!(e instanceof Stale)) throw e;
      if (attempt===attempts) return refuse(request.nextUrl.searchParams.get("period"),e.message,"stale");
    }
  }
}
