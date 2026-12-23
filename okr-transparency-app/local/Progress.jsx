import React from 'react'
import {canWrite,filed,months,needsTeam} from './model.mjs'
import {ChevronDown} from 'lucide-react'

export function fillLabel(g,ctx){
  const t=(zh,en)=>ctx.english?en:zh
  return ctx.editing===g.id?t('收起','Collapse'):ctx.drafts[g.id]?t('续填','Resume'):g.review?t('复核','Review'):
    g.report?t('修正','Edit'):canWrite(g,ctx.actor)?t('填写','Update'):t('代填','File for them')
}

export function ProgressPicker({ctx,className}){
  const {month,monthLabel,english,meeting,master}=ctx
  const label=master?(english?'Progress view':'查看进展'):(english?'Report month':'报告月份')
  return <select className={className} aria-label={label}
    value={meeting||ctx.tab==='monthly'?month:'latest'} onChange={e=>{
      const latest=e.target.value==='latest'
      ctx.setMonth(latest?ctx.latestMonth:Number(e.target.value))
      if(!meeting)ctx.setTab(latest?'plan':'monthly')
      if(master)ctx.setFilter({metric:''})
    }}>
    {!meeting&&<option value="latest">{english?'Latest progress':'最新进展'}</option>}
    {months.map(m=><option key={m} value={m}>{monthLabel(m)}{english?' progress':'进展'}</option>)}
  </select>
}

// Date the result by its submission month. Only the selected month's own report can satisfy its update.
export function progressSummary(g,ctx){
  const {monthLabel,month,english}=ctx
  const last=g.last
  const t=(zh,en)=>english?en:zh
  if(g.terminated)return {status:t('已终止','Stopped'),result:g.reason&&ctx.tr(g.reason),score:null}
  if(needsTeam(g))return {status:t('待分配','Unassigned'),result:'',score:null}
  if(g.stage==='setting')return {status:t('制定中','Planning'),result:'',score:null}
  const state=g.exempt?t('免更新',' · no update due'):g.review?t('待复核',' needs review'):g.stage==='locked'&&!filed(g)?t('未更新',' missing'):
    filed(g)?t('已更新',' updated'):t('待更新',' pending')
  const status=monthLabel(month)+state
  if(!last)return {status,result:'',score:null}
  const obsolete=last.criteriaKey!==g.criteriaKey
  const result=[(!ctx.master||last.month!==month)&&monthLabel(last.month),obsolete&&t('原标准','prior criteria'),g.accepted&&t('已验收','accepted'),
    !ctx.master && g.finalScore!=null && g.finalScore+'%',last.actual&&ctx.tr(last.actual)].filter(Boolean).join(' · ')
  return {status,result,score:g.finalScore}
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
