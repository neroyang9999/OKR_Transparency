import React from "react"
import Link, {MemberName} from './local'
import { ArrowUpRight, CalendarClock, CircleAlert } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent } from "@/components/ui/card"
import { hrefWithLang, t, translateText, type Lang } from "@/lib/i18n"
import { searchOkrs } from "@/lib/okr/search"
import { ProgressPicker, startLabel } from './Progress'
import { byId,clean,needsTeam,scopeTeam,required,filed,due,watch,project,periodName,months } from './model.mjs'
const attentionPreviewSize=6
const stamp=(ctx,m)=>ctx.period.slice(0,4)+'-'+String(ctx.calendarMonth(m)).padStart(2,'0')
const completion=value=>value==null?'—':Number((value*100).toFixed(1))+'%'
const memberHref=r=>r.owner
const waitingName=english=>english?'Unassigned':'待确认团队'
/** Without a month, the page as it stands: today's plan with the progress now being reported. */
function asRecords(ctx,month?:number){
  // Personal OKRs count towards their team here, as they do in earlier quarters.
  const {tr}=ctx
  const {rows,personalRows,teams}=month?project(ctx.db,month):{...ctx,personalRows:ctx.allPersonal}
  const records=[...rows,...personalRows].map(g=>{
    const teamId=scopeTeam(g)
    const team=teamId==='waiting'?waitingName(ctx.english):byId(teams,teamId).name
    // The latest result, which on the latest progress can be newer than the month being reported.
    const r=filed(g)||g.startsLater&&g.report?g.last:null
    const group=g.group||g.boardGroup||g.title
    const origin=byId(teams,g.home)
    const notes=(kind,label)=>g.issues.filter(i=>i.kind===kind).map(i=>ctx.monthLabel(i.month)+label+' · '+tr(i.text)).join(' / ')
    return {type:g.type||'unset',confidence:g.confidence||'unset',alternate:ctx.db.names?.[g.owner]||'',okr_id:g.id,parent_id:g.objectiveId||JSON.stringify([g.home,group]),objective:tr(group),sourceTeam:origin?.name,sourceOwner:origin?.lead,
      baseline:g.baseline||"",target:tr(g.criterion)||"",source_doc_url:"",team,teamId,kr:tr(g.title),level:g.master?'Engineering':'Team',owner:g.owner,boardGroup:tr(g.boardGroup),criterion:tr(g.criterion),
      // People may remember a goal in the language it was written in.
      originals:[g.title,group,g.boardGroup,g.criterion,r?.actual,g.accepted?.actual,...g.issues.map(i=>i.text)].filter(Boolean).join('\n'),
      eligible:required(g),terminated:g.terminated,stage:g.stage,reported:!!r,exempt:g.exempt,pending:due(g),review:g.review,watch:watch(g),
      riskCount:g.issues.filter(i=>i.kind==='risk').length,decisionCount:g.issues.filter(i=>i.kind==='decision').length,
      acceptedLabel:g.accepted && ctx.monthLabel(g.accepted.month)+(ctx.english?' accepted':'已验收'),
      risks:notes('risk',ctx.english?' risk':'风险'),decisions_needed:notes('decision',ctx.english?' decision':'待决策'),
      dependencies:tr(g.dependencies)||'',actual:tr(r?.actual||g.accepted?.actual)||'',score:r&&g.finalScore!=null?g.finalScore/100:null,
      later:g.startsLater&&!g.report&&!g.terminated&&!needsTeam(g)&&startLabel(ctx),actualMonth:r||g.accepted?ctx.monthLabel((r||g.accepted).month):'',
      last_update:r?stamp(ctx,r.month):g.accepted?stamp(ctx,g.accepted.month):'',
      localized:{risks:undefined,decisionsNeeded:undefined,kr:{zh:tr(g.title),en:tr(g.title)}}}
  })
  const options=teams.filter(t=>!ctx.db.orgRevision||t.id!=='eng'||records.some(r=>r.teamId==='eng')).map(({id,name})=>({id,name}))
  if(records.some(r=>r.teamId==='waiting') || (ctx.page==='stats'?ctx.statsTeam:ctx.search.team)==='waiting')options.push({id:'waiting',name:waitingName(ctx.english)})
  return {records,teams:options}
}
type OkrRecord=ReturnType<typeof asRecords>["records"][number]

const picker="h-10 rounded-md border border-border bg-white px-2 text-sm font-normal"

export function Statistics({ctx}){
  const selectedPeriod=ctx.period
  const data=asRecords(ctx)
  const lang=ctx.english?'en':'zh'
  const team=byId(data.teams,ctx.statsTeam)
  const allLabel=t(lang,'all'),selectedTeam=team?.name??allLabel
  const inScope=r=>!team||team.id===r.teamId
  const currentRecords=data.records.filter(inScope)
  const teams=team?[team]:data.teams
  const current=summarize(currentRecords)
  const [trend,setTrend]=React.useState("quarter")
  const periodRows=months.map(m=>({periodId:String(m),label:stamp(ctx,m),summary:summarize(asRecords(ctx,m).records.filter(inScope))}))
  const byQuarter=ctx.calendar.periods.filter(p=>p.source!=='engineering'&&p.id<=ctx.period).map(p=>{
    const period=ctx.periodsData[p.id]
    if(!period)return null
    const data=period.archive?.records
    if(period.archive&&!data?.length)return null
    const items=period.archive ? data.filter(g=>g.kr&&(!team||g.team===team.name)) :
      (view=>[...view.rows,...view.personalRows])(project(period,p.id===ctx.period?ctx.month:3)).filter(g=>!g.terminated&&!needsTeam(g)&&(!team||team.id===g.team))
    const scores=items.map(g=>period.archive?g.score:g.finalScore==null?null:g.finalScore/100).filter(Number.isFinite)
    const mean=scores.length?scores.reduce((n,v)=>n+v,0)/scores.length:null
    return {id:p.id,label:p.shortLabel,mean,count:items.length,scored:scores.length,stage:p.status,archive:!!period.archive}
  }).filter(Boolean)
  const attentionRecords=currentRecords.filter(r=>r.watch)
  const remainingAttention=attentionRecords.length-attentionPreviewSize
  const objectiveGroups=groupByObjective(currentRecords)
  return <>
      <div className="mb-5">
        <h1 className="text-2xl font-semibold text-slate-950">{lang === "zh" ? "团队统计" : "Team statistics"}
          <span className="ml-3 inline-flex items-center gap-2 text-sm font-normal text-slate-500">{ctx.periodControl}<ProgressPicker ctx={ctx} className={picker}/></span>
        </h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">
          {lang === "en"
            ? "Objectives are counted once at their source. Each KR is counted once against its delivery team. Accepted deliverables need no update from the following month."
            : "目标按来源去重，KR 按主责团队统计。确认验收后次月起免更新，未解决事项继续跟进。"}
        </p>
      </div>

      <div className="mb-5 flex flex-wrap gap-2">
        <TeamFilter label={allLabel} selected={!team} lang={lang} period={selectedPeriod} />
        {data.teams.map(item => (
          <TeamFilter key={item.id} label={item.name} team={item.id} selected={team?.id === item.id} lang={lang} period={selectedPeriod} />
        ))}
      </div>

      <div className="mb-4 grid gap-3 lg:grid-cols-4">
        <SummaryTile
          label={team?.id==="waiting"?selectedTeam:(lang === "en" ? "Teams" : "展示团队")}
          value={team?.id==="waiting"?current.krs:teams.filter(t=>t.id!=='waiting').length}
          detail={team?.id==="waiting"?(ctx.english?"KRs awaiting assignment":"待分配 KR"):selectedTeam}
        />
        <SummaryTile label={lang==="en"?"Key results":"关键结果 KR"} value={current.krs}
          detail={ctx.english?current.objectives+" source objectives":"来自 "+current.objectives+" 个目标"}/>
        <SummaryTile
          label={ctx.monthLabel(ctx.reportMonth)+(lang === "en" ? " updated" : "已更新")}
          value={coverage(currentRecords)}
          detail={ctx.english?"Updated / required · "+current.exempt+" with no update due":"已更新 / 应更新 · "+current.exempt+" 条免更新"}
        />
        <SummaryTile label={lang === "en" ? "KRs needing attention" : "需关注 KR"} value={attentionRecords.length}
          detail={ctx.english?current.risks+" risks · "+current.decisions+" decisions · "+current.reviews+" reviews":
            "未结风险 "+current.risks+" · 待决策 "+current.decisions+" · 待复核 "+current.reviews}/>
      </div>

      <section className="mb-5 grid gap-3 xl:grid-cols-3">
        {teams.map(item => (
          <TeamHealthCard key={item.id} team={item} records={data.records.filter(record=>record.teamId===item.id)} lang={lang} period={selectedPeriod}/>
        ))}
      </section>

      <section className="mb-5 rounded-lg border border-border bg-white shadow-subtle">
        <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-slate-950">{lang === "en" ? "Period Trend" : "周期趋势"}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {trend==="quarter"?(ctx.english?"Mean of scored KRs, personal ones included. Unassigned results are excluded.":"仅统计已计分的 KR，包含个人 KR，不含未分配项。"):(ctx.english?"Monthly update coverage":"按月查看已更新、待更新和免更新的 KR 数。")}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2"><Badge tone="gray">{selectedTeam}</Badge>
            <select aria-label={ctx.english?"Trend range":"趋势范围"} value={trend} onChange={e=>setTrend(e.target.value)} className="rounded-md border border-border px-2 py-1 text-sm">
              <option value="quarter">{ctx.english?"Quarterly progress":"季度完成度"}</option>
              <option value="month">{ctx.english?"Monthly updates":"月度更新"}</option>
            </select></div>
        </div>
        <div className="grid gap-px overflow-hidden bg-border md:grid-cols-[repeat(auto-fit,minmax(265px,1fr))]">
          {trend==="quarter"?byQuarter.map(row=><button key={row.id} onClick={()=>ctx.switchQuarter(row.id)} className="bg-white p-5 text-left hover:bg-slate-50">
            <div className="flex items-center justify-between"><b>{row.label}</b><strong className="text-xl">{completion(row.mean)}</strong></div>
            <div className="mt-2 text-sm text-slate-500">{row.scored} / {row.count} {ctx.english?"KRs scored":"条 KR 已计分"} · {row.archive?(ctx.english?"Published snapshot":"发布快照"):ctx.english?"Latest in period":"季度内最新值"}</div>
          </button>):periodRows.map((row) => (
            <PeriodTrendCard key={row.periodId} row={row} lang={lang} />
          ))}
        </div>
      </section>

      <div className="grid gap-5 xl:grid-cols-[1fr_360px]">
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-slate-950">{lang === "en" ? "Current Objective Structure" : "当前 Objective 结构"}</h2>
            <div className="text-sm text-muted-foreground">{current.objectives} O · {current.krs} KR</div>
          </div>
          {objectiveGroups.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border bg-white p-8 text-center text-sm text-muted-foreground">{t(lang, "noTeamData")}</div>
          ) : (
            objectiveGroups.map((group) => <ObjectiveGroup key={group.krs[0].parent_id} group={group} lang={lang} />)
          )}
        </section>

        <aside className="space-y-3">
          <h2 className="text-base font-semibold text-slate-950">{lang === "en" ? "Attention Queue" : "关注队列"}</h2>
          {attentionRecords.length === 0 ? (
            <div className="rounded-lg border border-border bg-white p-4 text-sm text-muted-foreground">{currentRecords.some(r=>r.reported || r.exempt) ? t(lang, "noHighRisk") : lang==='zh'?'暂无更新，风险待评估。':'No updates yet. Risk is unknown.'}</div>
          ) : (
            attentionRecords.slice(0, attentionPreviewSize).map((record) => <AttentionItem key={record.okr_id} record={record} lang={lang} />)
          )}
          {remainingAttention > 0 && (
            <details key={selectedPeriod + selectedTeam} className="group space-y-3">
              <summary className="cursor-pointer rounded-md border border-border bg-white px-4 py-2 text-sm font-medium text-blue-700">
                <span className="group-open:hidden">{lang === "en" ? `Show ${remainingAttention} more` : `展开其余 ${remainingAttention} 条`}</span>
                <span className="hidden group-open:inline">{lang === "en" ? "Show fewer" : "收起"}</span>
              </summary>
              {attentionRecords.slice(attentionPreviewSize).map((record) => <AttentionItem key={record.okr_id} record={record} lang={lang} />)}
            </details>
          )}
        </aside>
      </div>

  </>
}
function TeamFilter({ label, team, selected, lang, period }: { label: string; team?: string; selected: boolean; lang: Lang; period: string }) {
  const href = `/teams?period=${encodeURIComponent(period)}` + (team ? `&team=${encodeURIComponent(team)}` : "");
  return (
    <Link
      href={hrefWithLang(href, lang)}
      className={selected
        ? "rounded-md bg-slate-950 px-3 py-1.5 text-sm font-medium text-white"
        : "rounded-md border border-border bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"}
    >
      {label}
    </Link>
  );
}

function SummaryTile({ label, value, detail }: { label: string; value: string | number; detail: string }) {
  return (
    <div className="rounded-lg border border-border bg-white px-4 py-3 shadow-subtle">
      <div className="text-xs font-medium text-muted-foreground">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums text-slate-950">{value}</div>
      <div className="mt-1 truncate text-xs text-muted-foreground">{detail}</div>
    </div>
  );
}

function TeamHealthCard({ team, records, lang, period }: { team: {id:string;name:string}; records: OkrRecord[]; lang: Lang; period: string }) {
  const summary = summarize(records);
  return (
    <Link href={hrefWithLang(`/teams?team=${encodeURIComponent(team.id)}&period=${encodeURIComponent(period)}`, lang)} className="block rounded-lg border border-border bg-white p-4 shadow-subtle hover:border-blue-200 hover:bg-blue-50/30">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <TeamAvatar name={team.name} />
            <h2 className="truncate text-base font-semibold text-slate-950">{team.name}</h2>
          </div>
          <div className="mt-2 text-sm text-muted-foreground">{summary.objectives} Objective / {summary.krs} KR</div>
        </div>
        <div className="text-right">
          <div className="text-lg font-semibold tabular-nums text-slate-950">{summary.coverage}</div>
          <div className="text-xs text-muted-foreground">{lang==='zh'?'已更新':'Updated'}</div>
        </div>
      </div>
      <CoverageBar summary={summary} />
      <div className="mt-4 grid grid-cols-3 gap-2 text-xs">
        <MiniMetric label={lang === "en" ? "Flagged KRs" : "需关注 KR"} value={summary.watch} />
        <MiniMetric label={lang === "en" ? "Open risks" : "未结风险"} value={summary.risks} />
        <MiniMetric label={lang === "en" ? "Decisions" : "待决策"} value={summary.decisions} />
      </div>
    </Link>
  );
}

function PeriodTrendCard({ row, lang }: { row: PeriodRow; lang: Lang }) {
  return (
    <div className="bg-white p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-950">
            <CalendarClock className="h-4 w-4 text-blue-500" />
            {row.label}
          </div>
          <div className="mt-2 text-sm text-muted-foreground">{row.summary.objectives} Objective / {row.summary.krs} KR</div>
        </div>
        <div className="text-right">
          <div className="text-2xl font-semibold tabular-nums text-slate-950">{row.summary.coverage}</div>
          <div className="text-xs text-muted-foreground">{lang==='zh'?'已更新':'Updated'}</div>
        </div>
      </div>
      <CoverageBar summary={row.summary} />
      <div className="mt-4 grid grid-cols-3 gap-2 text-xs">
        <MiniMetric label={lang==="en"?"Updated":"已更新"} value={row.summary.updated} />
        <MiniMetric label={lang==="en"?"Pending":"待更新"} value={row.summary.pending} />
        <MiniMetric label={lang==="en"?"No update due":"免更新"} value={row.summary.exempt} />
      </div>
    </div>
  );
}

function Status({ record, lang }) {
  return <>
    {record.terminated?<Badge tone="gray">{lang==='zh'?'已终止':'Stopped'}</Badge>:record.teamId==='waiting'?<Badge tone="gray">{lang==='zh'?'待分配':'Unassigned'}</Badge>:record.stage==='setting'?<Badge tone="gray">{lang==='zh'?'制定中':'Planning'}</Badge>:null}
    {record.acceptedLabel && <Badge tone="blue">{record.acceptedLabel}{record.exempt && (lang==="zh"?" · 免更新":" · No update due")}</Badge>}
    {record.later && <Badge tone="gray">{record.later}</Badge>}
    {record.review ? <Badge tone="yellow">{lang==='zh'?'待复核':'Review'}</Badge> :
      record.pending ? <Badge tone="gray">{lang==='zh'?'待更新':'Pending'}</Badge> :
      record.reported && <Badge tone="green">{lang==="zh"?"已更新":"Updated"}</Badge>}
    {!!record.riskCount && <Badge tone="yellow">{lang==="zh"?"未结风险":"Open risks"} {record.riskCount}</Badge>}
    {!!record.decisionCount && <Badge tone="red">{lang==="zh"?"待决策":"Decisions"} {record.decisionCount}</Badge>}
  </>
}

function ObjectiveGroup({ group, lang }: { group: ObjectiveGroupData; lang: Lang }) {
  const objective = group.krs[0];
  const latest = group.krs.map(k=>k.last_update).sort().at(-1);
  return (
    <article className="rounded-lg border border-border bg-white p-4 shadow-subtle">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="blue">Objective</Badge>
        <Badge tone="gray">{objective.sourceTeam}</Badge>
      </div>
      <h3 className="mt-3 text-base font-semibold leading-6 text-slate-950">
        {objective.objective}
      </h3>
      <div className="mt-3 grid gap-3 text-xs text-slate-600 sm:grid-cols-3">
        <Field label={lang==="zh"?"来源团队负责人":"Source team lead"} value={<MemberName href={objective.sourceOwner}>{objective.sourceOwner || "—"}</MemberName>} />
        <Field label={lang==='zh'?'已更新':'Updated'} value={coverage(group.krs)} />
        <Field label={t(lang, "updated")} value={latest || "—"} />
      </div>
      {group.krs.length > 0 && (
        <div className="mt-4 divide-y divide-border rounded-md border border-border">
          {group.krs.map((kr, index) => (
            <Link href={`/okr/${kr.okr_id}`} key={kr.okr_id} className="block p-3 hover:bg-blue-50">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="blue">KR {index + 1}</Badge>
                <Badge tone="gray">{kr.team} · {kr.owner}</Badge>
                <Status record={kr} lang={lang}/>
                {!kr.exempt && <span className="text-xs text-muted-foreground">{lang==='zh'?'完成度':'Completion'} {completion(kr.score)}</span>}
              </div>
              <div className="mt-2 text-sm font-semibold leading-5 text-slate-900">{translateText(kr.kr, lang, kr.localized?.kr)}</div>
            </Link>
          ))}
        </div>
      )}
    </article>
  );
}

function AttentionItem({ record, lang }: { record: OkrRecord; lang: Lang }) {
  return (
    <article className="rounded-lg border border-border bg-white p-4 shadow-subtle">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="blue">{record.kr ? "KR" : "Objective"}</Badge>
        <Badge tone="gray">{record.team}</Badge>
        <Status record={record} lang={lang}/>
      </div>
      <Link href={"/okr/"+record.okr_id} className="mt-3 block text-sm font-semibold leading-5 text-slate-950 hover:text-blue-700">{translateText(record.kr, lang, record.localized.kr)}</Link>
      <div className="mt-3 space-y-2 text-xs text-muted-foreground">
        {record.risks && <IconLine icon={<CircleAlert className="h-3.5 w-3.5" />} text={translateText(record.risks, lang, record.localized?.risks)} />}
        {record.decisions_needed && <IconLine icon={<ArrowUpRight className="h-3.5 w-3.5" />} text={translateText(record.decisions_needed, lang, record.localized?.decisionsNeeded)} />}
      </div>
    </article>
  );
}

function CoverageBar({ summary }: { summary: TeamSummary }) {
  const total = Math.max(1, summary.krs);
  return (
    <div className="mt-4 flex h-2 overflow-hidden rounded-full bg-slate-100">
      <div className="bg-emerald-400" style={{ width: `${summary.updated / total * 100}%` }} />
      <div className="bg-amber-400" style={{ width: `${summary.pending / total * 100}%` }} />
      <div className="bg-slate-300" style={{ width: `${summary.exempt / total * 100}%` }} />
    </div>
  );
}

function MiniMetric({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-md border border-border bg-slate-50 px-2 py-2">
      <div className="text-muted-foreground">{label}</div>
      <div className="mt-0.5 truncate font-semibold tabular-nums text-slate-900">{value}</div>
    </div>
  );
}

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <div className="text-muted-foreground">{label}</div>
      <div className="mt-0.5 font-medium text-slate-800">{value}</div>
    </div>
  );
}

function IconLine({ icon, text }: { icon: React.ReactNode; text: string }) {
  return (
    <div className="flex items-start gap-2">
      <span className="mt-0.5 shrink-0 text-slate-400">{icon}</span>
      <span className="leading-4">{text}</span>
    </div>
  );
}

function TeamAvatar({ name }: { name: string }) {
  return (
    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-blue-500 text-xs font-semibold text-white">
      {initials(name)}
    </span>
  );
}

function groupByObjective(records: OkrRecord[]) {
  const groups = new Map<string, OkrRecord[]>();
  for (const record of records) {
    if (!groups.has(record.parent_id)) groups.set(record.parent_id, []);
    groups.get(record.parent_id)!.push(record);
  }
  return [...groups.values()].map(krs=>({krs}));
}

function coverage(records: OkrRecord[]){
  const required = records.filter(r=>r.eligible);
  return required.length ? required.filter(r=>r.reported).length+"/"+required.length : "—";
}
function summarize(records: OkrRecord[]) {
  return {
    objectives: new Set(records.map(record=>record.parent_id)).size,
    krs: records.length,
    coverage: coverage(records),
    updated: records.filter(record=>record.reported).length,
    pending: records.filter(record=>record.pending).length,
    exempt: records.filter(record=>record.exempt).length,
    watch: records.filter(record=>record.watch).length,
    reviews: records.filter(record=>record.review).length,
    risks: records.reduce((n,record)=>n+record.riskCount,0),
    decisions: records.reduce((n,record)=>n+record.decisionCount,0)
  };
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

type TeamSummary = ReturnType<typeof summarize>;

type PeriodRow = {
  periodId: string;
  label: string;
  summary: TeamSummary;
};

type ObjectiveGroupData = {
  krs: OkrRecord[];
};
export function SearchPage({ctx}){
  const lang=ctx.english?'en':'zh'
  const selectedPeriod=ctx.period
  const params=ctx.search
  const data=asRecords(ctx)
  const team=data.teams.find(t=>t.id===params.team||t.name===params.team)?.id || ""
  const statuses = [
    ["done","已更新","Updated",r=>r.reported],
    ["waiting","待分配","Unassigned",r=>r.teamId==='waiting'],
    ["stopped","已终止","Stopped",r=>r.terminated],
    ["due","待更新","Pending update",r=>r.pending],
    ["review","待复核","Review required",r=>r.review],
    ["accepted","已验收","Accepted",r=>r.acceptedLabel],
    ["exempt","免更新","No update due",r=>r.exempt],
    ["watch","需关注","Needs attention",r=>r.watch],
    ["risk","未结风险","Open risks",r=>r.riskCount],
    ["decision","待决策","Open decisions",r=>r.decisionCount]
  ] as const
  const matchStatus=statuses.find(([key])=>key===params.status)?.[3]
  const needle=params.q?.trim().toLowerCase()
  const matches=new Set(searchOkrs(data.records as import('@/lib/okr/types').OkrRecord[],{q:needle}).map(r=>r.okr_id))
  const results=data.records.filter(r=>{
    if(team&&team!==r.teamId || matchStatus&&!matchStatus(r))return false
    if(params.kind&&r.type!==params.kind||params.health&&r.confidence!==params.health)return false
    if(matches.has(r.okr_id))return true
    return [r.originals,r.dependencies,r.actual,r.criterion,r.boardGroup,r.acceptedLabel,r.alternate,
      ...statuses.filter(([, , ,test])=>test(r)).flatMap(([,zh,en])=>[zh,en])]
      .some(field=>field&&field.toLowerCase().includes(needle))
  })
  const filter=(key,value)=>ctx.setSearch({...params,[key]:value})
  return <>
      <div className="mb-5">
        <h1 className="text-2xl font-semibold text-slate-950">{t(lang, "searchOkrs")}</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          {ctx.english ? "Search by goal, owner, progress or open issue." : "搜索目标、负责人、进展、风险和待决策事项。"}
        </p>
      </div>

      <form onSubmit={e=>{e.preventDefault();ctx.setSearch({...params,q:params.q?.trim()})}} className="mb-5 grid gap-3 rounded-lg border border-border bg-white p-4 shadow-subtle md:grid-cols-3 xl:grid-cols-[1fr_140px_100px_176px_160px_auto]">
        <input
          name="q"
          value={params.q||""} onChange={e=>filter("q",e.target.value)}
          placeholder={t(lang, "searchPlaceholder")} aria-label={t(lang,"searchOkrs")}
          className="h-10 min-w-0 rounded-md border border-border px-3 text-sm outline-none focus:border-blue-400"
        />
        <select name="period" value={selectedPeriod} onChange={e=>ctx.switchQuarter(e.target.value)} aria-label={lang === "en" ? "Period" : "周期"} className="h-10 rounded-md border border-border px-3 text-sm">
          {[...ctx.periods].reverse().map(id => <option key={id} value={id}>{periodName(id)}</option>)}
        </select>
        <ProgressPicker ctx={ctx} className={picker}/>
        <select name="team" value={team} aria-label={ctx.english?"Team":"主责团队"} onChange={e=>filter("team",e.target.value)} className="h-10 min-w-0 rounded-md border border-border px-3 text-sm">
          <option value="">{t(lang, "allTeams")}</option>
          {data.teams.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <select name="status" value={params.status||""} aria-label={ctx.english?"Status":"状态"} onChange={e=>filter("status",e.target.value)} className="h-10 rounded-md border border-border px-3 text-sm">
          <option value="">{ctx.english?"All statuses":"全部状态"}</option>
          {statuses.map(([key,zh,en]) => <option key={key} value={key}>{ctx.english?en:zh}</option>)}
        </select>
        <button className="h-10 rounded-md bg-slate-950 px-4 text-sm font-medium text-white hover:bg-slate-800">
          {t(lang, "search")}
        </button>
        <details className="col-span-full text-sm text-slate-600" open={!!params.kind||!!params.health}>
          <summary className="cursor-pointer">{ctx.english?'Type and confidence':'类型与信心状态'}</summary>
          <select aria-label={ctx.english?"Type":"类型"} value={params.kind||''} onChange={e=>filter("kind",e.target.value)}><option value="">{ctx.english?"All types":"全部类型"}</option>{['Committed','Aspirational','Learning','unset'].map(k=><option key={k} value={k}>{k==="unset"?(ctx.english?"Not set":"未设置"):k}</option>)}</select>
          <select aria-label={ctx.english?"Confidence":"信心状态"} value={params.health||''} onChange={e=>filter("health",e.target.value)}><option value="">{ctx.english?"All confidence levels":"全部信心状态"}</option>{['Green','Yellow','Red','unset'].map(k=><option key={k} value={k}>{k==="unset"?(ctx.english?"Not set":"未设置"):k}</option>)}</select>
        </details>
      </form>

      <div className="mb-3 text-sm text-muted-foreground">{results.length} {t(lang, "results")}</div>
      <div className="grid gap-3 xl:grid-cols-2">
        {results.map(record => <Card key={record.okr_id} className="transition hover:border-slate-300 hover:shadow-sm">
          <CardContent className="p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="blue">KR</Badge>
              <Badge tone={record.level === 'Engineering' ? 'blue' : 'gray'}>{record.level}</Badge>
              <Badge tone="gray">{record.team}</Badge>
              <Status record={record} lang={lang}/>
            </div>
            <Link href={`/okr/${record.okr_id}?period=${selectedPeriod}`} className="group mt-3 block">
              <h3 className="text-sm font-semibold leading-5 text-slate-950 group-hover:text-blue-700">{translateText(record.kr,lang,record.localized.kr)}</h3>
              <p className="mt-1 line-clamp-2 text-sm leading-5 text-muted-foreground">{record.objective}</p>
            </Link>
            <div className="mt-3 grid gap-2 text-xs text-slate-600 sm:grid-cols-3">
              <Field label={t(lang,'owner')} value={record.owner?<MemberName href={memberHref(record)}>{record.owner}</MemberName>:lang==='zh'?'待团队承接':'Unassigned'}/>
              <Field label={lang==='zh'?'完成度':'Completion'} value={completion(record.score)}/>
              <Field label={t(lang,'updated')} value={record.last_update || '—'}/>
            </div>
            {record.actual && <p className="mt-3 text-sm text-slate-700">{[record.exempt?record.acceptedLabel:record.actualMonth,record.actual].filter(Boolean).join(' · ')}</p>}
            {(record.risks || record.decisions_needed) && <div className="mt-3 grid gap-2 text-xs">
              {record.risks && <IconLine icon={<CircleAlert className="h-3.5 w-3.5"/>} text={record.risks}/>}
              {record.decisions_needed && <IconLine icon={<ArrowUpRight className="h-3.5 w-3.5"/>} text={record.decisions_needed}/>}
            </div>}
          </CardContent>
        </Card>)}
      </div>

  </>
}
