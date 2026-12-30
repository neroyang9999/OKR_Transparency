import React from "react";
import { BookOpen, ChevronDown, CircleDot, Link2, Settings2 } from "lucide-react";
import { fillLabel, ProgressPicker, progressSummary, ResultLine, scoredShare, startLabel } from "./Progress";
import { TeamSidebar } from "@/components/team-sidebar";
import { ObjectiveList } from "@/components/objective-list";
import { MemberName } from "@lab/local";
import { Badge } from "@/components/ui/badge";
import { teamMark } from "@/lib/team-colors";
import styles from "@/app/objectives.module.css";
import { byId, canWrite, clean, due, filed, needsTeam, required, watch } from "./model.mjs";

const blueButton = "inline-flex h-9 items-center rounded-md bg-blue-600 px-3 text-sm font-medium text-white hover:bg-blue-700";
const control = "h-9 cursor-pointer rounded-md border border-slate-200 bg-white px-2 text-sm font-medium hover:text-blue-600";
const action = "relative ml-2 text-sm font-medium text-blue-600 hover:underline";

function buildTeamNav(teams,names) {
  const person = name => ({email:name, displayName:{zh:name,en:names?.[name]||name}});
  const item = team => ({
    name: team.name,
    owner: team.lead ? person(team.lead) : null,
    ownerIsMember: !!team.lead,
    color: team.color || ["blue", "violet", "emerald", "amber", "rose", "slate"][teams.indexOf(team) % 6],
    members: (team.members||[]).filter(name=>name!==team.lead).map(person)
  });
  // The published sidebar has a parent and one nested list. Keep deeper teams reachable.
  const children = id => teams.filter(t => t.parent === id).flatMap(t => [item(t), ...children(t.id)]);
  return teams.filter(t => t.parent === "eng").map(team => ({ ...item(team), children: children(team.id) }));
}

export default function Team({ ctx }) {
  const { teams, team, manager, tl, actor, english, filter, setFilter, open,
    allRows, scopeRows, assigned, backlog, queue, personal } = ctx;
  const lang = english ? "en" : "zh";
  const selectedTeam = team?.name || (english ? "Team not active this month" : "本月团队尚未成立");
  const title = selectedTeam + " OKR";
  const mark = teamMark(selectedTeam, ctx.period, team?.color);
  const editable = ctx.editable && team && team.id !== "eng" && (manager || tl);
  const unit = team?.id;
  const publicCount = ctx.rows.filter(g => needsTeam(g) && !g.terminated && !g.suggest && !ctx.candidates.some(c => c.match === g.id)).length;
  const expected = allRows.filter(required);
  const visible = personal ? scopeRows.filter(due) : scopeRows;
  const groups = clean(visible.map(g => g.group));
  const total = clean(allRows.map(g => g.group)).length;
  const pick = status => setFilter({ status, q: "" });
  const heading = (
    <>
      <div className={styles.identity}>
        <span aria-hidden style={{background:mark.color}}>{mark.initials}</span>
        <div className="min-w-0">
          <h1 title={title}>{title}</h1>
          <div className={styles.meta}>
            {ctx.periodControl} {total} {english ? total===1?"objective":"objectives" : "个目标"} · {allRows.length} {english ? allRows.length===1?"KR":"KRs" : "条 KR"}
            <button onClick={() => ctx.go("master")} className="ml-1 inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-blue-700">
              <BookOpen size={14}/>{english ? "Master" : "总表"}
            </button>
          </div>
        </div>
      </div>
      <ProgressPicker ctx={ctx} className={control}/>
      {manager && ctx.editable && <a className={control + " inline-flex items-center"} href={ctx.adminLink} aria-label={english ? "Teams and members" : "组织与权限"}
        title={english ? "Teams and members, in the admin console" : "组织与权限，在管理后台"}><Settings2 size={16}/></a>}
      {editable && <>
        <button className={control} onClick={() => open("pick", "", { unit })}>{english ? "From master" : "从总表承接"}
          {publicCount > 0 && <span className="text-xs text-slate-500">{english ? " · Unassigned " : " · 公共池 "}{publicCount}</span>}
        </button>
        <button className={control} onClick={() => open("new", "", { unit })}>{english ? "Plan OKRs" : "制定 OKR"}</button>
      </>}
      {!queue && visible.some(g => ctx.mayFill(g) && canWrite(g, actor)) &&
        <button className={blueButton} onClick={() => open("batch")}>{english ? "Batch update" : "批量更新"}</button>}
    </>
  );

  return (
    <div data-team-id={unit} className="grid gap-4 lg:grid-cols-[clamp(270px,20%,308px)_minmax(0,1fr)] lg:gap-5">
      <TeamSidebar key={unit} items={buildTeamNav(teams,ctx.db.names)} selectedTeam={selectedTeam} lang={lang} period={ctx.period}
        mine={teams.filter(t=>t.id!=='eng'&&(t.lead===actor||t.members?.includes(actor))).map(t=>t.name)} self={actor}/>
      <section className="min-w-0">
        <ObjectiveList key={title + filter.status} heading={heading} english={english} empty={!groups.length}>
          <div className="mb-4 flex flex-wrap items-center gap-3 text-sm text-slate-600">
            <div className="okr-segments">
              {[
                ["all", english ? "Team" : "全组进展", allRows.length],
                ...(!manager ? [["mine", english ? "My tasks" : "待我更新", assigned.filter(due).length]] : []),
                ["claim", english ? "To review" : "待本组确认", backlog.length]
              ].map(([key, label, count]) => <button key={key} onClick={() => pick(key)} aria-pressed={key === "all" ? !queue && !personal : filter.status === key}>
                {label} {count}
              </button>)}
            </div>
            {personal ? <span>{english ? "Current team" : "仅本组授权任务"}</span> : queue ?
              <span>{english ? "Excluded from team totals until confirmed" : "待核对项不计入本组更新统计"}</span> :
              <span>{ctx.db.stage==='setting'?ctx.phaseLabel:expected.length ? (ctx.monthLabel(ctx.reportMonth)+(english?" updated ":"已更新 "))+expected.filter(filed).length+"/"+expected.length : ctx.month>ctx.thisMonth?startLabel(ctx):(english?"No updates due":ctx.monthLabel(ctx.reportMonth)+"无更新任务")}
                {allRows.some(r=>r.exempt) && <> · {english ? "Accepted, no update due" : "已验收免更新"} {allRows.filter(r=>r.exempt).length}</>}
                {allRows.some(watch)&&<> · <button className="text-blue-700 hover:underline" onClick={()=>pick("risk")}>{english?"Needs attention":"需关注"} {allRows.filter(watch).length} {english&&allRows.filter(watch).length!==1?"KRs":"KR"}</button></>}</span>}
            {["due","risk"].includes(filter.status) && <span className="text-blue-700">{filter.status==="risk"?(english?"Needs attention only":"仅看需关注"):(english?"Pending only":"仅看待更新")} · {visible.length} {english&&visible.length!==1?"KRs":"KR"}</span>}
            {(filter.q || !["all", "mine", "claim"].includes(filter.status)) &&
              <button className="text-blue-600" onClick={() => pick("all")}>{english ? "Clear filters" : "重置筛选"}</button>}
          </div>
          {!groups.length && <div className="rounded-lg border border-dashed border-border bg-white p-10 text-center text-sm text-muted-foreground">
            {queue ? (english ? "Nothing to review." : "暂无待核对项") : personal ? (english ? "No updates due." : "暂无待更新任务") :
              (english ? "This team leads no KRs yet." : "本组暂无主责 KR。")}
            {editable && !queue && !personal && <p className="mt-2">
              {english ? "Create a team OKR directly. Alignment to the master is optional." : "可直接新增团队 OKR，无需对齐总表。已有相同结果时，可从总表承接。"}
            </p>}
            {!manager && !tl && <button className={action} onClick={() => ctx.go("my")}>
              {english ? "Manage personal OKRs in My actions" : "前往「我的行动」管理个人 OKR"}
            </button>}
            {!queue && !personal && backlog.length > 0 && <button className={action} onClick={() => pick("claim")}>
              {english ? "Review suggestions" : "查看待承接项"} ({backlog.length})
            </button>}
          </div>}
          {groups.map((group, index) => <ObjectiveBlock key={group} index={index} ctx={ctx} group={group}
            records={visible.filter(g => g.group === group)}/>)}
        </ObjectiveList>
      </section>
    </div>
  );
}

function ObjectiveBlock({ index, group, records, ctx }) {
  const { team, english, actor, manager, tl, queue, personal, open, openGoal } = ctx;
  const expected = records.filter(required);
  const reported = expected.filter(filed).length;
  const counted=records.filter(r=>!needsTeam(r)&&!r.terminated)
  const scored=counted.filter(r=>Number.isFinite(r.finalScore))
  const mass=scored.reduce((sum,r)=>sum+(r.weight??1),0)
  const progress=mass?Math.round(scored.reduce((sum,r)=>sum+r.finalScore*(r.weight??1),0)*10/mass)/10:null
  return (
    <details data-objective={group} open={!ctx.filter.folded?.includes(group)} className={styles.group}
      onToggle={event=>{
        if(event.target!==event.currentTarget)return
        const folded=Array.from(event.currentTarget.parentElement!.querySelectorAll<HTMLElement>(':scope > details:not([open])')).map(node=>node.dataset.objective)
        if(JSON.stringify(folded)!==JSON.stringify(ctx.filter.folded||[]))ctx.setFilter({folded})
      }}>
      <summary>
        <span className={styles.number}>O{index + 1}</span>
        <span className={styles.meta}>
          <MemberName href={personal ? actor : team?.lead}>{personal ? actor : team?.lead}</MemberName>
          {queue && <Badge tone="blue">{english ? "For review" : "待核对"}</Badge>}
          {records.some(watch) && <Badge tone="yellow">{english ? "Needs attention" : "需关注"}</Badge>}
          {!queue && !!expected.length && <span className="text-xs text-slate-500">{ctx.monthLabel(ctx.reportMonth)}{english?" updated ":"已更新 "}{reported}/{expected.length}</span>}
          <ChevronDown size={16} className="ml-auto"/>
        </span>
        <span className={styles.title}>{english ? "Objective: " : "目标："}{ctx.tr(group)}</span>
        {!queue && (progress!=null ? <>
          <span className={styles.track} aria-hidden><span style={{width: progress + "%"}}/></span>
          <strong className={styles.percent}>{progress}%{scoredShare(counted,r=>r.finalScore,ctx)}</strong>
        </> : <strong className={styles.percent}>{ctx.db.stage==='setting'?ctx.phaseLabel:expected.length ? (english ? "No scores yet" : "暂无计分") : records.length&&records.every(needsTeam) ? (english ? "Unassigned" : "待分配") : records.some(r=>r.startsLater&&!r.report) ? startLabel(ctx) : english ? "No updates due" : "免更新"}</strong>)}
      </summary>
      {records.map(g => {
        const pending = needsTeam(g);
        const candidate = queue && ctx.candidates.find(c => c.home === team?.id && c.match === g.id);
        const mayClaim = ctx.editable && queue && (manager || tl) && team && team.id !== "eng" && (candidate || pending && g.suggest === team.id);
        const mayTransfer = ctx.reassignable && !pending && !g.terminated && (manager || tl && g.team === team?.id && g.latestTeam===g.team && g.latestLead===actor);
        const {result,status,score:pct} = progressSummary(g,ctx);
        const editable = !queue && ctx.mayFill(g);
        const editing = editable && ctx.editing===g.id;
        return <React.Fragment key={g.id}><article data-id={g.id} className={styles.kr+" quarter-result"}>
          <CircleDot size={15} aria-hidden/>
          <div className="min-w-0">
            {g.personal && <Badge className="mr-2" tone="blue">{english ? "Personal KR" : "个人 KR"}</Badge>}
            {!queue && g.master && !pending && g.team !== "eng" && <Badge className="mr-2" tone="blue">{english ? "Shared with master" : "总表共用"}</Badge>}
            <button className={styles.krTitle + " text-left"} onClick={() => openGoal(g.id)}>{ctx.tr(g.title)}</button>
            <small className="relative ml-2 font-normal text-slate-500">
              {personal && (pending ? (english ? "Unassigned" : "团队待定") : byId(ctx.teams, g.team)?.name) + " · "}
              <MemberName href={g.owner}>{g.owner}</MemberName>
            </small>
            {mayClaim ? <button className={action} onClick={() => open("claim", g.id, {unit:team.id, draft:candidate?.id})}>
              {candidate ? (english ? "Review draft" : "核对草案") : (english ? "Claim" : "确认承接")}
            </button> : editable &&
              <button className={action} aria-expanded={editing} onClick={() => ctx.editRow(g.id)}>
                {fillLabel(g,ctx)}
              </button>}
            {mayTransfer && !queue && <button className={action+" handoff-action"} onClick={() => ctx.transfer(g.id)}>{english ? "Hand over" : "交接"}</button>}
            {g.supports.map(id => {const parent=byId(ctx.rows,id); return parent && <button key={id} onClick={() => openGoal(id)}
              className="relative mt-1 flex max-w-full items-center gap-1.5 rounded-full bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700">
              <Link2 className="h-3.5 w-3.5 shrink-0"/>{english ? "Supports" : "独立支持"} · {parent.team!==g.team && byId(ctx.teams,parent.team)?.name+" · "}{ctx.tr(parent.title)}
            </button>})}
            {!editing && <ResultLine g={g} ctx={ctx} result={result}/>}
            {!editing && g.decision && <button className="relative mt-1 block text-left text-sm font-normal text-amber-800 hover:underline" onClick={() => openGoal(g.id)}>
              {g.issues.filter(i=>i.kind==='decision').map(i=>ctx.monthLabel(i.month)+(english?' Decision needed · ':' 待决策 · ')+ctx.tr(i.text)).join(english?'; ':'；')}
            </button>}
            {!editing && g.risk && <button className="relative mt-1 block text-left text-sm font-normal text-amber-800 hover:underline" onClick={() => openGoal(g.id)}>
              {g.issues.filter(i=>i.kind==='risk').map(i=>ctx.monthLabel(i.month)+(english?' Risk · ':' 风险 · ')+ctx.tr(i.text)).join(english?'; ':'；')}
            </button>}
          </div>
          {pct != null && <span className={styles.track} aria-hidden><span style={{width: Math.min(100, pct) + "%"}}/></span>}
          <Badge className={styles.percent} tone={pending || g.review ? "yellow" : filed(g) || g.accepted ? "green" : "gray"}>
            {pending ? (english ? "Unassigned" : "团队待定") : status}
          </Badge>
        </article>{editable && ctx.progressRow(g.id)}</React.Fragment>;
      })}
    </details>
  );
}
