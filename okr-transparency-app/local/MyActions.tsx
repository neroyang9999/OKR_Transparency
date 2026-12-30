import {current,draftKey} from './client'
import React from "react";
import { ArrowDownUp, ArrowRight, ArrowUpRight, ChartNoAxesColumn, ChevronDown, GitBranch } from "lucide-react";
import s from "@/app/my/actions.module.css";
import { HistoryPanel } from "@/app/my/history-panel";
import { quarterStatusOf } from "@/app/my/quarter";
import { Badge } from "@/components/ui/badge";
import { teamColor, teamInitials } from "@/lib/team-colors";
import { byId, canWrite, due, filed, needsTeam, periodName, reporterOf, required, scopeTeam, watch } from "./model.mjs";
import { ProgressPicker, progressSummary, ResultLine } from "./Progress";

// The quarter before the workspace reports on its own board. Its last month is still open when Q1 starts.
function EarlierReports({ ctx, text }) {
  const open = ctx.calendar.periods.some(p => p.id === "2026-q4" && ["active","closing"].includes(quarterStatusOf(p) ?? ""));
  const [due, setDue] = React.useState({ mine: 0, others: 0 });
  React.useEffect(() => {
    if (!open) return;
    let live = true;
    fetch("/api/engineering/month?period=2026-q4&due=1", { cache: "no-store" })
      .then(r => r.ok ? r.json() : null).then(value => { if (live && value) setDue(value); }).catch(() => {});
    return () => { live = false; };
  }, [open]);
  if (!open || !due.mine && !due.others) return null;
  return <a className="mb-3 flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50 px-5 py-3 text-sm text-amber-900"
    href="/engineering?period=2026-q4&tab=monthly&month=12">
    <span>{due.mine ? text(`2026 Q4 还有 ${due.mine} 条 12 月进展待填`,`${due.mine} December ${due.mine===1?"update":"updates"} due for 2026 Q4`)
      : text(`2026 Q4 工程总表 12 月还有 ${due.others} 条待填`,`${due.others} December ${due.others===1?"update":"updates"} open on the 2026 Q4 master`)}</span>
    <span className="font-medium">{text("去填写","File now")}</span>
  </a>;
}

// Shown until opened, and again when something else changes.
function RecentChanges({ ctx, text }) {
  const key = `okr.recent.${ctx.period}.${ctx.actor}`;
  const [seen, setSeen] = React.useState(() => { try { return Number(localStorage.getItem(key)) || 0; } catch { return 0; } });
  const fresh = ctx.recent.filter(item => item.at > seen);
  if (!fresh.length) return null;
  return <button className="mb-3 flex w-full items-center justify-between rounded-lg border border-border bg-white px-5 py-3 text-sm text-slate-700" onClick={() => {
    const at = ctx.recent[0].at;
    try { localStorage.setItem(key, String(at)); } catch {}
    setSeen(at);
    ctx.open("recent");
  }}>
    <span>{text(`你负责或对齐的 ${fresh.length} 条 KR 本月有改动`, `${fresh.length} ${fresh.length===1?"KR":"KRs"} you own or align with changed this month`)}</span>
    <span className="font-medium text-blue-700">{text("查看改了什么","See what changed")}</span>
  </button>;
}

export default function MyActions({ ctx }) {
  const { actor, rows, teams, month, candidates, drafts, english, open, openGoal, go } = ctx;
  const manager=ctx.manager&&current().simulated;
  const archived = ctx.db.stage === "locked";
  const tab=ctx.filter.actionTab, setTab=actionTab=>ctx.setFilter({actionTab});
  const recent=!!ctx.filter.recent, setRecent=recent=>ctx.setFilter({recent});
  const text = (zh: string, en: string) => english ? en : zh;
  const name = manager ? text("管理视角", "Management") : actor;
  const monthName = ctx.monthLabel;
  const monthLabel = monthName(ctx.reportMonth);
  const mine = manager ? rows : [...rows.filter(g => g.owner===actor||g.editors.includes(actor)), ...ctx.personalRows];
  // Drafts belong to today's plan, whatever month is on screen.
  const teamsNow: typeof teams = ctx.teamsNow||teams;
  const waiting = archived ? [] : teamsNow.flatMap(team=>{
    const list:{key:string;team:typeof team;personal:boolean;month:number}[]=[]
    for(const personal of [false,true]){
      if(personal ? manager : !ctx.canPlan&&team.lead!==actor)continue
      const key=draftKey(personal?'personal':'team',team.id)
      try{
        const draft=current().drafts[key]?.body
        if(draft?.groups?.length&&(!personal||draft.groups.some(o=>o.rows.some(r=>r.team===team.id))))list.push({key,team,personal,month:draft.month||month})
      }catch{}
    }
    return list
  })
  // Written for a team that no longer exists or that this person has left, with nowhere to continue it.
  const leftBehind = archived ? [] : Object.entries(current().drafts as Record<string,{body?:{groups?:unknown[]}}>).flatMap(([key,entry]) =>
    /^(personal|team):/.test(key) && entry.body?.groups?.length && !teamsNow.some(t => key.endsWith(":"+t.id)) ? [{key,entry}] : []);
  const teamName = g => needsTeam(g) ? text("待确认团队", "Unassigned") : byId(teams, g.team)?.name || text("个人", "Personal");
  const leads = teams.filter(team => team.id !== "eng" && (manager || team.lead === actor && (month<=ctx.thisMonth || ctx.leadsNow(team.id))));
  const tl = !manager && leads.length > 0;
  const planner = ctx.canPlan && !manager && !tl;
  const publicCount = rows.filter(g => needsTeam(g) && !g.terminated && !g.suggest && !candidates.some(c => c.match === g.id)).length;
  const claimable = tl && ctx.editable ? publicCount : 0;
  const claims = rows.flatMap(g => {
    const draft = candidates.find(c => c.match === g.id && leads.some(t => t.id === c.home));
    const unit = draft?.home || g.suggest;
    return draft || (needsTeam(g) && !g.terminated && leads.some(t => t.id === unit)) ? [{ ...g, unit, draft }] : [];
  });
  const aligned = [...rows, ...ctx.allPersonal.filter(g => g.owner!==actor)].filter(g => !g.terminated && g.supports.some(id => mine.some(target => target.id === id)));
  const issueText = (g, kind, label) => g.issues.filter(i=>i.kind===kind).map(i=>monthName(i.month)+label+ctx.tr(i.text)).join(text("；","; "));
  const riskText = g => issueText(g,"risk",text(" 风险 · ", " Risk · "));
  const decisionText = g => issueText(g,"decision",text(" 待决策 · ", " Decision needed · "));
  // A missing report is owed by whoever had the KR that month, an open issue by whoever has it now.
  const answers = g => due(g) ? reporterOf(g) : g.owner;
  const led = [...rows, ...ctx.publishedPersonal.filter(g => ctx.people.includes(answers(g)))];
  const members = tl ? led.filter(g => answers(g) !== actor && leads.some(t => t.id === scopeTeam(g))
    && (due(g) || watch(g))) : [];
  const people = new Set(members.map(answers)).size;
  const expected = [...rows, ...ctx.allPersonal].filter(g => required(g) && canWrite(g, actor));
  const pending = expected.filter(due);
  const overview = manager || planner;
  const mineToFill = tl ? pending.filter(g => reporterOf(g)===actor) : pending;
  const ownIssues = mine.filter(g => watch(g) && (!tl || g.owner===actor));
  const filters = [
    { id:"followup", label:overview ? text("待跟进","Follow-up") : text("待我更新","My updates"), items:overview ? rows.filter(watch) : mineToFill },
    ...(planner ? [{id:"updates", label:text("待我更新","My updates"), items:pending}] : []),
    ...(tl ? [{id:"members", label:text("跟进组员","Team follow-up"), items:members}] : []),
    // Leading a team as well must not hide what the CTO and the VPs follow.
    ...(tl && ctx.canPlan && ctx.reportable ? [{id:"engineering", label:text("全工程待跟进","Engineering follow-up"), items:rows.filter(watch)}] : []),
    ...(!overview && (!tl || ownIssues.length) ? [{id:"issues", label:text("仍需处理","Open issues"), items:ownIssues}] : []),
    ...(ctx.publishedPersonal.length?[{id:'memberGoals',label:text('组员目标','Member OKRs'),items:ctx.publishedPersonal}]:[]),
    ...(ctx.editable && leads.length ? [{id:"claim", label:text("待我确认","Assignments"), items:claims}] : []),
    ...(waiting.length+leftBehind.length ? [{id:"draftPlans",label:text("待发布","Drafts"),items:[...waiting,...leftBehind]}] : []),
    { id:"owned", label:manager ? text("全部 KR","All KRs") : text("我的 KR","My KRs"), items:mine }
  ];
  const recommended = tl && !overview && !mineToFill.length ? (members.some(watch) ? "members" : claims.length ? "claim" : ownIssues.length ? "issues" : members.length ? "members" : "followup") : "followup";
  const active = filters.find(f => f.id === (archived ? "owned" : tab || recommended)) || filters[0];
  const claim = active.id === "claim";
  const briefing = active.id === "engineering" || (manager || planner) && active.id === "followup";
  const personal = tl && !planner && active.id === "followup";
  const teamFollowup = active.id === "members";
  const tracking = active.id==="memberGoals" || briefing || teamFollowup || active.id==="issues";
  const issues = active.items.flatMap(g=>g.issues);
  const publicPending = rows.filter(due);
  const date = g => g.last?.at || g.last?.month || 0;
  function priority(g) {
    if (!tracking) return personal && g.review ? -1 : -Number(watch(g));
    return g.decision ? 0 : g.risk ? 1 : g.review ? 2 : 3;
  }
  const tasks = active.id==="draftPlans"?[]:[...active.items].sort((a,b) => recent ? date(b)-date(a) :
    priority(a)-priority(b) || (teamFollowup ? answers(a).localeCompare(answers(b)) : 0));
  // The first occurrence gives the person's rank, even when sorting by recent activity.
  const groups = new Map<string, typeof members>();
  if (teamFollowup) for (const g of tasks) {
    const group = groups.get(answers(g));
    if (group) group.push(g);
    else groups.set(answers(g), [g]);
  }
  const filled = expected.filter(filed).length;
  const coverage = expected.length ? Math.round(100*filled/expected.length) : 0;

  const primaryButton = "inline-flex h-9 items-center rounded-md bg-blue-600 px-3 text-sm font-medium text-white hover:bg-blue-700";
  // Someone who hands the team over later in the quarter can no longer save its plan.
  const planUnit = ctx.tl ? ctx.team : ctx.home;
  const unplanned = leads.filter(t => !rows.some(g => g.home===t.id && !g.terminated));
  const planned = !unplanned.length;
  const accepted = mine.filter(g => g.exempt).length;
  const planning = ctx.db.stage === "setting";
  const homeless = !ctx.viewer && !manager && !ctx.canPlan && !ctx.memberUnits.length;
  // Once the quarter runs, updates take the place of the planning hints. Whoever has not written anything is still told.
  const toPlan = tl && !planning && ctx.editable && ctx.thisMonth===1 ? unplanned.filter(t => ctx.leadsNow(t.id)) : [];
  const unwritten = !tl && ctx.editable && ctx.memberUnits.length > 0 && !mine.some(g => !g.terminated);
  const ownTeamReady = ctx.memberUnits.some(t => rows.some(g => g.team===t.id && !g.terminated && !needsTeam(g)));
  const writeHint = ownTeamReady
    ? text(`你在 ${ctx.periodLabel} 还没有 OKR。可以新增个人 OKR，优先对齐本组目标。`,`You have no OKRs for ${ctx.periodLabel} yet. You can add personal OKRs and align them with your team first.`)
    : text(`你在 ${ctx.periodLabel} 还没有 OKR，本组目标也还没发布。可以先写个人 OKR，对齐工程总表或稍后再对齐。`,`You have no OKRs for ${ctx.periodLabel} yet, and your team has not published either. You can write personal OKRs now and align them with the master, or align them later.`);

  const header = <header className={s.header}>
      <span className={s.avatar} aria-hidden>{teamInitials(name)}</span>
      <div className={s.profile}>
        <div className={s.heading}>
          <h1>{text("我的行动","My actions")}</h1>
          {ctx.periodControl}
        </div>
        <p>{[name, ...(manager ? ["Engineering"] : leads.map(t => t.name))].join(" · ")}</p>
      </div>
      <div className={s.links}>
        {!archived && (ctx.canPlan||tl)&&<button className="text-sm text-slate-600 hover:text-blue-700" onClick={()=>open('teamReview')}>{text('团队发布情况','Team publishing')}</button>}
        <ProgressPicker ctx={ctx} className="h-9 cursor-pointer rounded-md border border-slate-200 bg-white px-2 text-sm font-medium hover:text-blue-600"/>
        {!archived && <>
        {/* A lead writes the team's plan first. Their own OKR is the exception, so it is a link. */}
        {ctx.editable && tl && planUnit && <button className={primaryButton} onClick={()=>open("new","",{unit:planUnit.id})}>{text("制定团队 OKR","Plan team OKRs")}</button>}
        {!manager && ctx.editable && ctx.memberUnits.length>0 && <button className={tl && planUnit ? "text-sm text-slate-600 hover:text-blue-700" : primaryButton}
          onClick={()=>open("personal")}>{text("新增个人 OKR","New personal OKR")}</button>}
        <a href="#master" onClick={e => { e.preventDefault(); go("master"); }}>{text("工程总表","Engineering OKRs")}<ArrowUpRight size={15}/></a>
        {ctx.priorIssues?.length > 0 && <button className="inline-flex items-center gap-1 text-sm text-amber-800 hover:underline"
          onClick={()=>open("prior")}>{text("往季未解决 "+ctx.priorIssues.length+" 项", "Open from prior quarters ("+ctx.priorIssues.length+")")}<ArrowUpRight size={15}/></button>}
        {claim && tl && publicCount > 0 ? <a href="#pick" onClick={e => {e.preventDefault();open("pick","",{unit:leads.find(t=>t.id===ctx.team?.id)?.id || leads[0].id});}}>
          {text("从总表承接 · 公共池","From master · Unassigned")} {publicCount}<ArrowUpRight size={15}/></a>
          : teamFollowup ? <a href="#team" onClick={e => {e.preventDefault();go("team",{team:leads[0].id});}}>{text("团队进展","Team progress")}<ArrowUpRight size={15}/></a>
          : ctx.reportable&&expected.some(g=>ctx.mayFill(g)&&(!personal || reporterOf(g)===actor)) && <a href="#batch" onClick={e => { e.preventDefault(); open("batch","",{ownOnly:personal}); }}>{text("批量更新","Batch update")}<ArrowUpRight size={15}/></a>}
        </>}
      </div>
    </header>;

  if (archived) return <div className={s.desk}>
    {header}
    <HistoryPanel english={english} count={mine.length}>{mine.map(renderTask)}</HistoryPanel>
  </div>;

  return <div className={s.desk}>
    {header}
    {ctx.viewer && <p role="status" className="mb-3 rounded-lg border border-border bg-white px-5 py-3 text-sm text-slate-600">
      {text("当前账号可以查看全部 OKR，还不能填写。需要填写时请联系管理员开通账号。","You can view every OKR but cannot edit yet. Ask an administrator to set up your account.")}</p>}
    {homeless && <p role="status" className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-5 py-3 text-sm text-amber-900">
      {text("你还没有加入团队，暂时不能写 OKR，请联系管理员添加。","You are not in a team yet, so you cannot write OKRs. Ask an administrator to add you.")}</p>}
    <EarlierReports ctx={ctx} text={text}/>
    <RecentChanges ctx={ctx} text={text}/>
    {ctx.priorMissed.map(({period,month,count})=><button key={period} className="mb-3 flex w-full items-center justify-between rounded-lg border border-amber-200 bg-amber-50 px-5 py-3 text-sm text-amber-900"
      onClick={()=>ctx.switchQuarter(period,false,month)}>
      <span>{text(`${periodName(period)} 还有 ${count} 条 ${monthName(month,period)}进展待填`,`${periodName(period)} · ${count} not filed for ${monthName(month,period)}`)}</span>
      <span className="font-medium">{text("去补填","File now")}</span>
    </button>)}
    {ctx.missed.map(item=><button key={item.month} className="mb-3 flex w-full items-center justify-between rounded-lg border border-amber-200 bg-amber-50 px-5 py-3 text-sm text-amber-900"
      onClick={()=>{ctx.setTab("monthly");ctx.setMonth(item.month);setTab(planner?"updates":"followup")}}>
      <span>{text(`${monthName(item.month)}还有 ${item.count} 条未填`,`${item.count} not filed for ${monthName(item.month)}`)}</span>
      <span className="font-medium">{text("去补填","File now")}</span>
    </button>)}
    {toPlan.map(team=><button key={team.id} className="mb-3 flex w-full items-center justify-between rounded-lg border border-blue-200 bg-blue-50 px-5 py-3 text-sm text-blue-900"
      onClick={()=>open("new","",{unit:team.id})}>
      <span>{text(`${team.name} 还没有发布 ${ctx.periodLabel} 的团队 OKR`,`${team.name} has not published its team OKRs for ${ctx.periodLabel}`)}</span>
      <span className="font-medium text-blue-700">{text("去制定","Plan now")}</span>
    </button>)}
    {claimable > 0 && <button className="mb-3 flex w-full items-center justify-between rounded-lg border border-border bg-white px-5 py-3 text-sm text-slate-700"
      onClick={()=>open("pick","",{unit:leads.find(t=>t.id===ctx.team?.id)?.id || leads[0].id})}>
      <span>{text(`总表还有 ${claimable} 条 KR 没有主责团队，待承接`,`${claimable} master ${claimable===1?"KR has":"KRs have"} no team yet`)}</span>
      <span className="font-medium text-blue-700">{text("查看","View")}</span>
    </button>}
    <details className={s.more}>
      <summary>{text("概览与对齐","Overview & alignment")}<ChevronDown size={15}/></summary>
      <aside className={s.sidebar}>
        <section className={s.panel}>
          <h2><ChartNoAxesColumn size={18}/>{text("季度概览","Quarter overview")}<span>{ctx.periodLabel}</span></h2>
          <div className={s.overview}>
            <div>{monthLabel} · {text("KR 月度更新率","Reporting coverage")}</div>
            <div className={s.coverage}>
              <strong>{expected.length ? coverage+"%" : "—"}</strong>
              <span>{expected.length ? text("已更新","Updated")+" "+filled+"/"+expected.length : text("无需更新","No updates due")}</span>
            </div>
            <div className={s.track} aria-hidden><span style={{width:coverage+"%"}}/></div>
            <dl>
              <div data-state="Yellow"><dt className="okr-stage">{text("待更新","Due")}</dt><dd>{pending.length}</dd></div>
              {accepted > 0 && <div data-state="Green"><dt className="okr-stage">{text("已验收，免更新","Accepted, no update due")}</dt><dd>{accepted}</dd></div>}
              <div data-state="Red"><dt className="okr-stage">{text("需关注","Needs attention")}</dt><dd>{mine.filter(watch).length}</dd></div>
            </dl>
          </div>
        </section>
        <section className={s.panel}>
          <h2><GitBranch size={18}/>{text("与我对齐","Aligned to me")}<small>{aligned.length}</small></h2>
          <div className="divide-y divide-border">
            {aligned.map(g => <article key={g.id} className="px-5 py-4">
              <button className="text-left text-sm font-semibold leading-6 text-slate-950 hover:text-blue-700" onClick={() => openGoal(g.id)}>{g.personal ? g.owner : teamName(g)} · {ctx.tr(g.title)}</button>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">{text("支持","Supports")} {mine.filter(x => g.supports.includes(x.id)).map(x=>ctx.tr(x.title)).join(" / ")}</p>
            </article>)}
          </div>
          <a className={s.map} href="#map" onClick={e => { e.preventDefault(); go("map"); }}>{text("查看完整对齐视图","Open alignment map")}<ArrowRight size={15}/></a>
        </section>
      </aside>
    </details>
    <section className={s.panel} aria-label={text("我的待办","Tasks")}>
      <div className={s.toolbar}>
        <nav className={s.filters} aria-label={text("筛选待办","Filter tasks")}>
          {filters.map(f => <a key={f.id} href={"#"+f.id} onClick={e => {e.preventDefault(); setTab(f.id);}} aria-current={active.id===f.id?"page":undefined}>
            {f.label} <span>{f.id==="members"
              ? text(`${people} 人 · ${members.length} 项`, `${people} ${people===1?"person":"people"} · ${members.length} ${members.length===1?"KR":"KRs"}`)
              : f.items.length}</span>
          </a>)}
        </nav>
        <button className={s.sort} onClick={()=>setRecent(!recent)}><ArrowDownUp size={15}/>{recent ? text("最近活动","Last activity") : text("按优先级","Priority")}</button>
      </div>
      {tracking && active.id!=="memberGoals" && !teamFollowup && !!tasks.length && <div className="border-b border-border px-5 py-2 text-sm text-slate-600">
        {briefing ? text("全工程","Engineering") : text("我负责的事项","My open items")} · {tasks.length} {english&&tasks.length!==1?"KRs":"KR"}
        {!!issues.length && <> · {text("风险 ","Risks ")}{issues.filter(i=>i.kind==="risk").length} · {text("待决策 ","Decisions needed ")}{issues.filter(i=>i.kind==="decision").length}</>}
        {tasks.some(g=>g.review) && <> · {text("待复核 ","Needs review ")}{tasks.filter(g=>g.review).length}</>}
      </div>}
      {active.id==="draftPlans"?waiting.map(item=><button key={item.key} className="flex w-full items-center justify-between border-b border-border px-5 py-4 text-sm" onClick={()=>{
        if(!ctx.editable){ctx.open('held','',{saved:current().drafts[item.key].body});return}
        if(item.team.lead!==actor&&!manager&&!item.personal&&!(item.team.id==="eng"&&ctx.canPlan)){ctx.open('held','',{saved:current().drafts[item.key].body});return}
        ctx.setMonth(Math.max(item.month,ctx.thisMonth))
        ctx.setPlanning({unit:item.team.id,personal:item.personal})
        window.scrollTo(0,0)
      }}>
        <span>{item.personal?text("个人 OKR","Personal OKRs"):item.team.name} · {ctx.periodLabel} · {monthName(item.month)}</span>
        <span className="text-blue-700">{text("查看草稿","Review draft")}</span>
      </button>).concat(leftBehind.map(({key,entry})=><button key={key} className="flex w-full items-center justify-between border-b border-border px-5 py-4 text-sm"
        onClick={()=>ctx.open('held','',{saved:entry.body,scope:key.split(":")[0],discard:key.slice(key.indexOf(":")+1)})}>
        <span>{key.startsWith("team:")?text("原团队的团队草稿 · 只读，可复制","Team draft from a former team · Read-only"):text("原团队的个人草稿 · 只读，可复制","Personal draft from a former team · Read-only")}</span>
        <span className="text-blue-700">{text("查看草稿","Review draft")}</span>
      </button>)):!tasks.length && <div className="px-5 py-7 text-center text-sm text-muted-foreground">{briefing
        ? text("暂无待决策、风险或待复核事项。","No decisions, risks or reviews to follow up.")
        : !overview && active.id==="followup" ? <>{!planning ? ctx.missed.some(m => m.month===ctx.reportMonth) ? text("其余 KR 都已更新。","Everything else is up to date.") : ctx.month>ctx.thisMonth ? text(`${monthLabel}还没开始。`,`${monthLabel} has not started yet.`)
          : unwritten ? writeHint
          : text(`${monthLabel}没有需要你填写的 KR。`,`No updates due from you for ${monthLabel}.`)
          : homeless || ctx.viewer ? text("季度正在制定，开始执行后才需要更新进展。","The quarter is being planned. Progress is due once it starts.")
          : tl && planned ? text(`${ctx.periodLabel} 的团队 OKR 已发布，开始执行前都可以修改。`,`Your team OKRs for ${ctx.periodLabel} are published. You can change them until the quarter starts.`)
          : tl && planUnit ? text(`${ctx.periodLabel} 正在制定，请先写团队 OKR 并对齐工程总表。`,`${ctx.periodLabel} is being planned. Write your team OKRs and align them with the master first.`)
          : ownTeamReady ? text(`${ctx.periodLabel} 正在制定，可以写个人 OKR，优先对齐本组目标。`,`${ctx.periodLabel} is being planned. You can write your personal OKRs now. Align them with your team first.`)
          : text(`${ctx.periodLabel} 正在制定，本组目标还没发布。可以先写个人 OKR，对齐工程总表或稍后再对齐。`,`${ctx.periodLabel} is being planned and your team has not published yet. You can write your personal OKRs now and align them with the master, or align them later.`)}
          {!!ownIssues.length && <button className="ml-2 text-blue-700" onClick={()=>setTab("issues")}>{text("查看仍需处理的事项","View open issues")}</button>}</>
        : teamFollowup ? text(`${monthLabel}没有需要跟进的组员事项。`,`No team follow-up needed for ${monthLabel}.`)
        : active.id==="owned" && unwritten ? writeHint
        : text("当前没有待办事项。","No tasks in this view.")}</div>}
      <section>{teamFollowup ? [...groups].map(([owner, items]) => {
        const ordered = items.sort((a,b) => priority(a)-priority(b));
        const first = ordered[0];
        const openItems = ordered.flatMap(g=>g.issues);
        const decisions = openItems.filter(i => i.kind==="decision").length;
        const risks = openItems.filter(i => i.kind==="risk").length;
        const reviews = ordered.filter(g => g.review).length;
        const dueCount = ordered.filter(due).length;
        return <details key={owner} data-owner={owner} className="group border-b border-border last:border-b-0">
          <summary className={s.row+" cursor-pointer list-none [&::-webkit-details-marker]:hidden"}>
            <span className={s.avatar} aria-hidden style={{backgroundColor:teamColor(byId(teams,first.team)?.color || "blue")}}>{teamInitials(owner)}</span>
            <div>
              <h3>{owner}
                {!!decisions && <Badge tone="blue">{text("待决策","Decisions needed")} {decisions}</Badge>}
                {!!risks && <Badge tone="red">{text("风险","Risks")} {risks}</Badge>}
                {!!reviews && <Badge tone="yellow">{text("待复核","Needs review")} {reviews}</Badge>}
              </h3>
              <p className={s.reason+" group-open:hidden"}>{ctx.tr(first.title)}
                {first.decision ? " · "+decisionText(first) : first.risk ? " · "+riskText(first) : first.review ? text(" · 验收标准已调整"," · Criteria changed") : first.last && " · "+progressSummary(first,ctx).result}
              </p>
            </div>
            <div className={s.meta}>
              <span>{text(`${items.length} 条 KR`,`${items.length} ${items.length===1?"KR":"KRs"}`)}</span>
              <span>{dueCount ? text(`${monthLabel}待更新 ${dueCount} 项`,`${dueCount} pending`) : text(`${monthLabel}无待更新项`,"No updates due")}</span>
            </div>
            <span className={s.action+" gap-1"}>
              <span className="group-open:hidden">{text("展开","Expand")}</span>
              <span className="hidden group-open:inline">{text("收起","Collapse")}</span>
              <ChevronDown className="group-open:rotate-180" size={15}/>
            </span>
          </summary>
          <div className="border-t border-border bg-slate-50/60 sm:pl-10">{ordered.map(renderTask)}</div>
        </details>;
      }) : tasks.map(renderTask)}</section>
      {briefing && <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-5 py-3 text-sm text-slate-600">
        <span>{monthLabel} · {english
          ? `${publicPending.length} pending ${publicPending.length===1?"update":"updates"}, including ${publicPending.filter(g=>g.master).length} on the master`
          : `待更新 ${publicPending.length} 项，其中总表 ${publicPending.filter(g=>g.master).length} 项`}</span>
        <button className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline" onClick={()=>open("overview")}>
          {text("按团队查看","View by team")}<ArrowUpRight size={15}/>
        </button>
      </div>}
    </section>
  </div>;

  function renderTask(g) {
        const team = byId(teams,claim?g.unit:g.team);
        const label = claim ? team?.name || teamName(g) : teamName(g);
        const {result,status,score:value}=progressSummary(g,ctx);
        const detail = !ctx.reportable || tracking || (!claim && (!ctx.mayFill(g) || (watch(g) && !due(g))));
        const editing = !detail && !claim && ctx.editing===g.id;
        return <React.Fragment key={g.id}><article className={s.row} data-id={g.id} data-personal={!!g.personal}>
          <span className={s.avatar} aria-hidden style={{backgroundColor:teamColor(team?.color || ["blue","violet","emerald","amber","rose","slate"][teams.indexOf(team)%6])}}>{teamInitials(label)}</span>
          <div>
            <h3>
              <a href={"#"+g.id} onClick={e=>{e.preventDefault();openGoal(g.id);}}>{ctx.tr(g.title)}</a>
              {g.review && <Badge tone="yellow">{text("待复核","Needs review")}</Badge>}
              {g.decision && <Badge tone="blue">{text("待决策","Decision needed")}</Badge>}
              {g.risk && <Badge tone="red">{text("有风险","At risk")}</Badge>}
              {g.personal ? <Badge tone="blue">{text("个人 KR","Personal KR")}</Badge> :
                !manager && active.id==="owned" && <Badge tone="gray">{g.owner===actor
                  ? text("团队 KR · 主责","Team KR · Owner") : text("团队 KR · 协作更新","Team KR · Contributor")}</Badge>}
            </h3>
            <p>{label} / {ctx.tr(g.boardGroup||g.group||"")}{g.master && !claim && " · "+(needsTeam(g)||g.team==="eng"?text("工程总表","Master"):text("总表共用","Shared with master"))}</p>
            {g.personal&&g.alignedObjectiveId&&<p>{text("对齐团队 O","Team objective")} · <span className="text-blue-700">{ctx.tr((rows.find(r=>r.team===g.team&&r.objectiveId===g.alignedObjectiveId)||rows.find(r=>r.objectiveId===g.alignedObjectiveId))?.group||"")||text("原目标已变更","Objective changed")}</span></p>}
            {g.supports.map(id=>{
              const target=byId(ctx.all,id);
              return target && <p key={id}>{g.personal?text("对齐","Aligned to"):text("独立支持","Supports")} · <button className="text-left text-blue-700 hover:underline"
                onClick={()=>openGoal(id)}>{target.personal ? target.owner+" · " : needsTeam(target) ? text("工程总表","Master")+" · " : target.team!==g.team && teamName(target)+" · "}{ctx.tr(target.title)}</button></p>;
            })}
            {!editing && <ResultLine g={g} ctx={ctx} result={result}/>}
            {!editing && g.decision && <p className={s.reason}>{decisionText(g)}</p>}
            {!editing && g.risk && <p className={s.reason}>{riskText(g)}</p>}
          </div>
          <div className={s.meta}>
            <div className={s.progress}>
              <span>{claim ? text("待确认","To review") : status}</span>
              {!claim && filed(g) && value!=null && <span className={s.track+" ml-2"} aria-hidden><span style={{width:value+"%"}}/></span>}
            </div>
            {!teamFollowup && <span>{g.owner||text("待团队承接","Unassigned")}</span>}
          </div>
          <button className={s.action} data-urgent={!archived && watch(g)} aria-expanded={!detail&&!claim?editing:undefined} onClick={()=>detail?openGoal(g.id):claim?open("claim",g.id,{unit:g.unit,draft:g.draft?.id}):ctx.editRow(g.id)}>
            {detail ? (!archived && g.issues.length?text("处理事项","View issues"):text("查看详情","View details")) : claim ? (g.draft?text("核对草案","Check draft"):text("承接","Claim")) : editing?text("收起","Collapse"):drafts[g.id]?text("续填","Resume"):g.review?text("复核","Review"):g.report?text("修正","Edit"):text("填写","Update")}
          </button>
        </article>{editing && ctx.progressRow(g.id)}</React.Fragment>;
  }
}
