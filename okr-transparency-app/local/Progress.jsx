import React from 'react'
import {attention,canWrite,due,filed,months,needsTeam,reporterOf,supporters} from './model.mjs'
import {ChevronDown,ChevronRight} from 'lucide-react'

export function fillLabel(g,ctx){
  const t=(zh,en)=>ctx.english?en:zh
  return ctx.editing===g.id?t('收起','Collapse'):ctx.drafts[g.id]?t('续填','Resume'):g.review?t('复核','Review'):
    g.report?t('修正','Edit'):canWrite(g,ctx.actor)?t('填写','Update'):t('代填','File for them')
}

/** Every page opens on the latest progress. A month is on show only once someone picks it. */
export function ProgressPicker({ctx,className}){
  const {reportMonth,monthLabel,english,meeting,master}=ctx
  const label=master?(english?'Progress view':'查看进展'):(english?'Report month':'报告月份')
  return <select className={className} aria-label={label}
    value={meeting||ctx.tab==='monthly'?reportMonth:'latest'} onChange={e=>{
      const latest=e.target.value==='latest'
      ctx.setMonth(latest?ctx.latestMonth:Number(e.target.value))
      ctx.setTab(latest?'plan':'monthly')
      if(master)ctx.setFilter({metric:''})
    }}>
    {!meeting&&<option value="latest">{english?'Latest progress':'最新进展'}</option>}
    {months.map(m=><option key={m} value={m}>{monthLabel(m)}{english?' progress':'进展'}</option>)}
  </select>
}

/** For a KR that only starts in the current month while the month before is being reported, and for months still to come. */
export const startLabel=ctx=>ctx.monthLabel(ctx.month)+(ctx.month>ctx.thisMonth?ctx.english?' · not started':'未开始':ctx.english?' · first update due':'起更新')
/** Handed over since: the missing report still belongs to the person who had the KR that month. */
export const owedBy=(g,english)=>due(g)&&reporterOf(g)!==g.owner?english?' ('+reporterOf(g)+')':'（'+reporterOf(g)+'）':''

// Date the result by its submission month. Only the selected month's own report can satisfy its update.
export function progressSummary(g,ctx){
  const {monthLabel,english}=ctx, month=g.reportMonth??ctx.month
  const last=g.last
  const t=(zh,en)=>english?en:zh
  if(g.terminated)return {status:t('已终止','Stopped'),result:g.reason&&ctx.tr(g.reason),score:null}
  if(needsTeam(g))return {status:t('待分配','Unassigned'),result:'',score:null}
  if(g.stage==='setting')return {status:t('制定中','Planning'),result:'',score:null}
  const state=g.startsLater?t('已更新',' updated'):g.exempt?t('免更新',' · no update due'):g.review?t('待复核',' needs review'):g.stage==='locked'&&!filed(g)?t('未更新',' missing'):
    filed(g)?t('已更新',' updated'):t('待更新',' pending')
  const status=g.startsLater&&!g.report?startLabel(ctx):monthLabel(month)+state+owedBy(g,english)
  if(!last)return {status,result:'',score:null}
  const obsolete=last.criteriaKey!==g.criteriaKey
  const result=[(!ctx.master||last.month!==month)&&monthLabel(last.month),obsolete&&t('原标准','prior criteria'),g.accepted&&t('已验收','accepted'),
    !ctx.master && g.finalScore!=null && g.finalScore+'%',last.actual&&ctx.tr(last.actual)].filter(Boolean).join(' · ')
  return {status,result,score:g.finalScore}
}

/** "90% · 1/5 scored" while some KRs have no score yet, so that a mean never looks like the whole objective. */
export function scoredShare(list,read,ctx){
  const n=list.filter(g=>Number.isFinite(read(g))).length
  return n&&n<list.length?' · '+(ctx.english?n+'/'+list.length+' scored':'已计分 '+n+'/'+list.length):''
}

export function supportLabel(g,ctx){
  const list=supporters([...ctx.rows,...ctx.allPersonal],g.id)
  if(!list.length||g.stage==='setting')return ''
  const done=list.filter(r=>filed(r)||r.exempt||r.startsLater&&r.report).length
  return ctx.english?list.length+' supporting, '+done+' updated':'支持 '+list.length+' 条，已更新 '+done+' 条'
}

/** One line on where a KR stands: its latest result with the month it is from, then what is still open. */
export function latestLine(g,ctx){
  const {status,result}=progressSummary(g,{...ctx,master:false})
  return result&&!g.terminated?[result,(due(g)||g.review)&&status].filter(Boolean).join(' · '):[status,result].filter(Boolean).join(' · ')
}

export function Supporters({g,ctx}){
  const {english,teams}=ctx
  return <div className="border-l-2 border-blue-100 bg-slate-50/70 px-4 py-2 text-sm">
    {supporters([...ctx.rows,...ctx.allPersonal],g.id).map(r=><button key={r.id} data-support={r.id} onClick={()=>ctx.openGoal(r.id)}
      className="flex w-full items-start gap-2 py-1.5 text-left hover:text-blue-700">
      <span className="min-w-0 flex-1"><b className="font-medium">{ctx.tr(r.title)}</b>
        <span className="ml-2 text-xs text-slate-500">{[teams.find(t=>t.id===r.team)?.name,r.owner,r.personal&&(english?'Personal':'个人')].filter(Boolean).join(' · ')}</span>
        <span className="block text-slate-600">{latestLine(r,ctx)}{attention(r)&&<span className="text-amber-800"> · {r.decision?(english?'Decision needed':'待决策'):english?'At risk':'有风险'}</span>}</span>
      </span><ChevronRight size={14} className="mt-1 shrink-0 text-slate-400"/>
    </button>)}
  </div>
}

export function ResultLine({g,ctx,result}){
  if(!result)return null
  const earlier=months.filter(m=>g.last&&m<g.last.month).reverse()
    .map(m=>ctx.db.reports.findLast(r=>r.id===g.id&&r.month===m)).filter(Boolean)
  const style="relative mt-1 block text-sm font-normal text-slate-600"
  if(!earlier.length)return <span className={style}>{result}</span>
  return <details key={g.last.month} className={style}>
    <summary className="flex cursor-pointer list-none items-center gap-2 hover:text-blue-700">
      <span>{result}</span>
      <span className="inline-flex shrink-0 items-center text-xs text-blue-700">{ctx.english?'History':'历史进展'}<ChevronDown size={13}/></span>
    </summary>
    {earlier.map(r=><div key={r.month} className="mt-1 border-l-2 border-slate-200 pl-2 text-slate-500">
      {[ctx.monthLabel(r.month),r.criteriaKey!==g.criteriaKey&&(ctx.english?'Prior criteria':'原标准'),r.pct!=null&&r.pct+'%',r.actual&&ctx.tr(r.actual)].filter(Boolean).join(' · ')}
    </div>)}
  </details>
}
