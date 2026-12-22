import {HistoricalRecords} from './HistoricalRecords'
import React,{useState} from 'react'
import {QuarterPlan} from '@/app/engineering/quarter'
import {HistoryBrowser} from '@/app/engineering/history-browser'
import {Overlay} from '@/app/engineering/board'
import {ObjectiveList} from '@/components/objective-list'
import b from '@/app/engineering/board.module.css'
import s from '@/app/objectives.module.css'
import {ChevronDown,CircleDot,LockKeyhole} from 'lucide-react'

function Snapshot({archive}){
  const {records,weekly}=archive
  const teams=[...new Set(records.map(r=>r.team))]
  const [team,pick]=useState(teams[0])
  const objectives=records.filter(r=>r.team===team&&!r.kr)
  const unmatched=weekly.filter(n=>n.team===team&&!records.some(r=>r.okr_id===n.objectiveId&&r.team===team))
  return <div className="grid gap-4 md:grid-cols-[245px_minmax(0,1fr)]">
    <aside className="rounded-xl border border-border bg-white p-3 self-start">
      {teams.map(name=><button key={name} className="block w-full text-left rounded-md p-2 text-sm aria-pressed:bg-blue-50 aria-pressed:text-blue-700" aria-pressed={team===name} onClick={()=>pick(name)}>{name}</button>)}
    </aside>
    <section><ObjectiveList key={team} heading={<><b>{team}</b><span className="text-sm text-slate-500">团队发布快照 · {archive.updatedAt.slice(0,10)} · 保留原评分与周记录</span></>} english={false} empty={!objectives.length}>
      {objectives.map((o,i)=>{
        const target=records.find(r=>r.okr_id===o.aligned_to_id)
        const children=records.filter(r=>r.team===team&&r.parent_id===o.okr_id&&r.kr)
        return <details className={s.group} open key={o.okr_id}>
          <summary><span className={s.number}>O{i+1}</span><span className={s.meta}>{o.owner}<ChevronDown size={15} className="ml-auto"/></span>
          <span className={s.title}>{o.objective}</span></summary>
          {o.aligned_to_id&&<p className="text-sm text-blue-700">原对齐目标 · {target?.kr||target?.objective||o.aligned_to_id}</p>}
          {children.map(r=><article key={r.okr_id} className={s.kr}><CircleDot size={15}/><span>{r.kr}<small className="ml-2 text-slate-500">{r.owner}</small>
             {r.actual&&<small className="block">{r.actual}</small>}{r.risks&&<small className="block text-amber-800">{r.risks}</small>}</span>
             <span className={s.percent}>{r.score==null?'—':Number((100*r.score).toFixed(1))+'%'}</span></article>)}
          {weekly.filter(n=>n.objectiveId===o.okr_id).map(n=><p className="my-2 text-sm text-slate-600" key={n.weekStart}>{n.weekStart} · 周进展 · {n.summary} {n.actual} {n.risks}</p>)}
        </details>
      })}
    </ObjectiveList>
    {unmatched.length>0&&<details className="mt-4 rounded-lg border border-border bg-white px-5 py-3 text-sm text-slate-600">
      <summary className="cursor-pointer">未匹配原目标的周记录 · {unmatched.length} 条</summary>
      {unmatched.map(n=><p className="mt-2" key={n.objectiveId+n.weekStart}>{n.weekStart} · {n.objectiveId} · {n.summary} {n.actual} {n.risks} {n.nextSteps}</p>)}
    </details>}
    </section>
  </div>
}

export function Archive({ctx}){
  const {page,db,english,periodControl}=ctx
  const {archive:a}=db
  const [id,select]=useState('')
  const plan=a.plan,teamPage=page==='team',master=page==='master'
  const rows=plan?.groups.flatMap(g=>g.rows)||[]
  const kr=rows.find(r=>r.id===id)
  const entries=plan?.entries||{}
  const months=[10,11,12]
  const latest=Object.fromEntries(rows.map(r=>{
    const m=months.findLast(m=>entries[r.id+'@'+m])
    return [r.id,m?{month:m,entry:entries[r.id+'@'+m]}:undefined]
  }))
  const docs=teamPage&&plan?a.teams.filter(t=>t.name!=='Engineering'):a.teams
  const showBoard=master&&plan
  const title=master?'工程总表':teamPage?'团队 OKR':({my:'我的行动',map:'对齐视图',stats:'团队统计',search:'搜索 OKR'})[page]
  return <div>
    <div className={b.board} data-quarter="q4"><div className={b.hero}><h1>{title}</h1>{periodControl}{!master&&<span className={b.archived}><LockKeyhole size={14}/>历史只读</span>}
      <div className={b.right}><button className={b.source} onClick={()=>ctx.switchQuarter(ctx.periods.find(id=>ctx.periodsData[id].stage==="active")||ctx.periods.at(-1))}>回到最新季度</button></div>
    </div></div>
    {a.official&&!master?<HistoricalRecords ctx={ctx}/>:showBoard?<div className={b.board}><QuarterPlan groups={plan.groups} english={english} onDetail={select}
      updates={plan.actuals?{latest,changes:plan.changes}:undefined}/>
      {kr&&<Overlay title={kr.title} side close={()=>select('')}>
        <p className="text-sm text-slate-500">{kr.owner} · {kr.goal}</p>
        {plan.actuals&&months.map(m=>{
          const entry=entries[id+'@'+m]
          return <div key={m} className="mt-4 border-t border-border pt-3"><b>{m} 月 · {entry?entry.score+'%':'归档中无记录'}</b><p>{entry?.note}</p></div>
        })}
        {plan.changes?.[id]?.note&&<p className="mt-3">{plan.changes[id].note}</p>}
        <p className="mt-4 whitespace-pre-line">{kr.original}</p>
      </Overlay>}</div>:teamPage&&a.records?.length?<Snapshot archive={a}/>:
      (master||teamPage)&&docs.length?<HistoryBrowser period={ctx.period} teams={docs} past={a.past} selected={ctx.filter.archiveGroup} lang={english?'en':'zh'}/>:
      <div className="rounded-lg border border-border bg-white p-10 text-center text-sm text-slate-600">
        {teamPage?'此季度本地仅有工程总表，没有对应的团队快照。':'本地归档仅提供历史记录，不生成当前任务或重算历史对齐与统计。'}
        <button className="ml-3 text-blue-700" onClick={()=>ctx.go('master')}>查看该季度总表</button>
      </div>}
  </div>
}
