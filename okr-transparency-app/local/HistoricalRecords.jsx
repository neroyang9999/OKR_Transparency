import React,{useState} from 'react'
import {OkrAlignmentMap} from '@/components/okr-alignment-map'
import {buildAlignmentMapModel} from '@/lib/okr/alignment-map'
import {searchOkrs} from '@/lib/okr/search'
import {ObjectiveList} from '@/components/objective-list'
import {Badge} from '@/components/ui/badge'
import {ChevronDown,CircleDot} from 'lucide-react'
import s from '@/app/objectives.module.css'

const score=r=>r.score==null?'—':Number((r.score*100).toFixed(1))+'%'
const mean=rows=>{
 const scored=rows.filter(r=>r.kr&&Number.isFinite(r.score))
 return scored.length?score({score:scored.reduce((n,r)=>n+r.score,0)/scored.length}):'—'
}
const label=(r,key,lang)=>r.localized?.[key]?.[lang]||r[key]
export function HistoricalRecords({ctx}){
 const records=ctx.db.archive.records
 const {english,actor,page,period}=ctx
 const t=(zh,en)=>english?en:zh,lang=english?'en':'zh'
 const units=ctx.teams.filter(t=>!t.virtual).map(t=>({...t,owner:t.lead,enabled:true,parentTeam:ctx.teams.find(x=>x.id===t.parent&&!x.virtual)?.name||''}))
 const [team,choose]=useState(page==='team'?units.find(t=>t.id===ctx.team?.id)?.name||'':'')
 const [query,setQuery]=useState(ctx.filter.archiveRecord||'')
 const [confidence,setConfidence]=useState('')
 const [type,setType]=useState('')
 const [focus,setFocus]=useState('')
 const selected=records.filter(r=>!team||r.team===team)
 const byId=new Map(records.map(r=>[r.okr_id,r]))
 const matching=searchOkrs(selected,{q:query,confidence,type})
 const filtering=!!(query||confidence||type)
 const matches=new Set(matching.flatMap(r=>[r.okr_id,r.parent_id]))
 const goals=selected.filter(r=>!r.kr&&matches.has(r.okr_id)&&(page!=='my'||r.member===actor||r.owner===actor))
 const count=goals.length
 const input='rounded-md border border-border bg-white h-9 px-2 text-sm'
 const tag=<span className="text-xs text-slate-500">{t('发布快照','Published')} · {ctx.db.archive.updatedAt.slice(0,10)} · {t('当前可见','Visible')} {records.length} {t('条记录','records')} · {records.filter(r=>r.aligned_to_id).length} {t('条对齐','links')}</span>
 if(page==='map'){
   const model=buildAlignmentMapModel(records,units)
   return <>{tag}<OkrAlignmentMap model={model} lang={lang} period={period}/></>
 }
 if(page==='stats')return <>{tag}<div className="mt-4 grid gap-3 md:grid-cols-3">
  {units.map(u=>{
   const list=records.filter(r=>r.team===u.name)
   const krs=list.filter(r=>r.kr)
   return <button key={u.id} className="rounded-lg border border-border bg-white p-4 text-left text-sm leading-7" onClick={()=>ctx.go('team',{team:u.id})}>
    <b className="text-base">{u.name}</b><p>{list.length-krs.length} O · {krs.length} KR</p>
    <p>{t('已计分均值','Scored average')} {mean(krs)} · {krs.filter(r=>r.score!=null).length}/{krs.length}</p>
    <p>{t('有风险','Risk')} {krs.filter(r=>r.risks).length} · {t('待决策','Decision')} {krs.filter(r=>r.decisions_needed).length}</p>
   </button>
  })}
 </div></>
 const heading=<><input aria-label="搜索历史 OKR" placeholder={t('搜索目标、成员或风险','Search OKRs')} className={input} value={query} onChange={e=>setQuery(e.target.value)}/>
 <select className={input} aria-label="团队" value={team} onChange={e=>choose(e.target.value)}><option value="">{t('全部团队','All teams')}</option>{units.map(u=><option key={u.id}>{u.name}</option>)}</select>
 <select className={input} aria-label="信心" value={confidence} onChange={e=>setConfidence(e.target.value)}><option value="">{t('全部信心','All confidence')}</option>{['Green','Yellow','Red'].map(v=><option key={v}>{v}</option>)}</select>
 <select className={input} aria-label="类型" value={type} onChange={e=>setType(e.target.value)}><option value="">{t('全部类型','All types')}</option>{['Committed','Aspirational','Learning'].map(v=><option key={v}>{v}</option>)}</select>
 {tag}</>
 return <ObjectiveList heading={heading} english={english} empty={!count}>
 {!count&&<div className="p-8 text-center text-slate-600">{t('当前范围暂无已发布记录','No published objectives in this view')}</div>}
 {goals.map((o,i)=>{
   const target=byId.get(o.aligned_to_id)
   const children=selected.filter(r=>r.parent_id===o.okr_id&&r.kr)
   return <details className={s.group} key={o.okr_id} id={'history-'+o.okr_id} open={count<12||focus===o.okr_id||filtering||i===0}>
     <summary><span className={s.number}>O{i+1}</span>
       <span className={s.meta}>{o.team} · {o.member||o.owner} <Badge tone="blue">{o.objective_scope==='member'?t('个人','Member'):t('团队','Team')}</Badge><ChevronDown className="ml-auto" size={15}/></span>
       <span className={s.title}>{label(o,'objective',lang)}</span><span>{children.length} KR · {score(o)}</span>
     </summary>
     {target&&<button className="text-left text-sm text-blue-700" onClick={()=>{
       const id=target.kr?target.parent_id:target.okr_id
       choose('');setQuery('');setType('');setConfidence('');setFocus(id)
       requestAnimationFrame(()=>{const dest=document.getElementById('history-'+id);if(dest){dest.open=true;dest.scrollIntoView({block:'center'})}})
     }}>{t('对齐','Aligned to')} · {target.team} / {target.kr||target.objective}</button>}
     {children.map(r=><article className={s.kr} key={r.okr_id}><CircleDot size={15}/><span>{label(r,'kr',lang)} <small>{r.owner}</small>
       <small className="block text-slate-600">{[r.target,r.actual,r.kr_weight!=null?'权重 '+r.kr_weight+'%':'',r.confidence,r.type].filter(Boolean).join(' · ')}</small>
       {r.risks&&<small className="block text-amber-800">{t('风险','Risk')} · {r.risks}</small>}
       {r.decisions_needed&&<small className="block text-amber-800">{t('待决策','Decision')} · {r.decisions_needed}</small>}</span>
       <span className={s.percent}>{score(r)}</span></article>)}
   </details>
 })}
 </ObjectiveList>
}
