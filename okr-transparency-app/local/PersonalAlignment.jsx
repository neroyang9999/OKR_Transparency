import React,{useState} from 'react'
import {Check,ChevronDown,Link2} from 'lucide-react'
import {targetLabel,targetOf} from './alignment.mjs'
import {byId,needsTeam} from './model.mjs'
import styles from './Planner.module.css'

export default function PersonalAlignment({english,tr,team,teams,groups,rows,parent,row,expanded,toggle,choose}){
  const t=(zh,en)=>english?en:zh
  const [query,setQuery]=useState('')
  const current=row?row.overrideTarget:parent
  const legacy=row?.supports||[]
  const inherited=!!row&&!current&&!legacy.length
  const same=target=>current?.kind===target?.kind&&current?.id===target?.id
  const label=target=>targetLabel(target,groups,english,tr,rows)
  const follow=t('跟随 O','Follow O')
  const followLabel=follow+' · '+(parent?.kind==='o'?tr(groups.find(g=>g.id===parent.id)?.title||'')||label(parent):label(parent))
  const value=legacy.length?legacy.map(id=>label({kind:'kr',id})).join(' / '):
    inherited?follow:!row&&!parent?t('选择要对齐的目标或 KR（可选）','Choose an objective or KR to align with (optional)'):label(current)
  const term=query.trim().toLowerCase()
  const matches=s=>!term||s.toLowerCase().includes(term)
  const source=r=>r.personal?r.owner+' · '+(byId(teams,r.team)?.name||t('个人','Personal')):
    needsTeam(r)?t('待分配','Unassigned'):[byId(teams,r.team)?.name,r.owner].filter(Boolean).join(' · ')
  const found=groups.map(g=>({...g,rows:g.rows.filter(r=>matches([g.title,r.group,r.title,r.owner,source(r),tr(r.group||''),tr(r.title)].join(' ')))})).filter(g=>g.rows.length)
  // The own team and the master are listed right away. Everybody else's KRs come up by searching.
  const visible=found.filter(g=>term||g.scope==='team'||g.scope==='master')
  const more=!term&&found.some(g=>!visible.includes(g))
  const headings={master:t('工程总表','Engineering master'),teams:t('其他团队','Other teams'),people:t('同事的个人 KR','Colleagues’ personal KRs')}
  function select(target){
    choose(target)
    setQuery('')
    toggle(false)
  }
  function option(target,title,active,kind,note){
    return <button key={kind+':'+(target?.id||'')} type="button" data-choice={kind} aria-pressed={active}
      className={styles.targetOption} onClick={()=>select(target)}>
      {kind==='o'||kind==='kr'?<b>{kind==='o'?'O':'KR'}</b>:null}
      <span>{title}{note&&<small className="ml-2 text-slate-500">{note}</small>}</span>{active&&<Check size={15}/>}
    </button>
  }
  return <div className={row?styles.rowTarget:styles.defaultTarget} data-alignment={row?'row':'objective'}
    onKeyDown={e=>{if(e.key==='Escape'&&expanded){e.stopPropagation();toggle(false)}}}>
    {!row&&<span className="shrink-0">{t('对齐','Aligned with')}</span>}
    <button type="button" className={styles.targetButton} aria-expanded={expanded}
      aria-label={row?t('对齐','Align'):t('选择对齐的目标或 KR','Align this objective')}
      title={inherited?followLabel:value} onClick={()=>{setQuery('');toggle(!expanded)}}>
      {!row&&<Link2 size={14}/>}<span className="truncate">{value}</span><ChevronDown size={14}/>
    </button>
    {expanded&&<div className={styles.targetMenu}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>{team.name} · TL {team.lead}</strong>
        <input type="search" className="w-64 max-w-full rounded-md border border-slate-200 px-2 py-1" value={query}
          onChange={e=>setQuery(e.target.value)} placeholder={t('搜索目标、KR、团队或负责人','Find objective, KR, team or owner')}/>
      </div>
      <div className={styles.targetList}>
        {row&&option(null,followLabel,inherited,'inherit')}
        {option(row?{kind:'none'}:null,t('不对齐','Independent'),row?current?.kind==='none':!parent,'none')}
        {!term&&!groups.some(g=>g.scope==='team')&&<p className="py-2 text-sm text-slate-500">{t('本组还没有发布目标，可以先对齐工程总表。','Your team has not published its objectives yet. You can align with the master for now.')}</p>}
        {visible.map(g=><React.Fragment key={g.id}>
          {g.scope==='team'?option({kind:'o',id:g.id},tr(g.title),same({kind:'o',id:g.id}),'o'):<p data-scope={g.scope} className="pb-1 pt-3 text-xs font-medium text-slate-500">{headings[g.scope]}</p>}
          {g.rows.map(kr=>option(targetOf(kr),tr(kr.title),same(targetOf(kr))||legacy.includes(kr.id),'kr',g.scope==='team'?'':source(kr)))}
        </React.Fragment>)}
        {!visible.length&&term&&<p className="py-3 text-sm text-slate-500">{t('没有匹配项','No matches')}</p>}
        {more&&<p className="py-2 text-xs text-slate-500">{t('其他团队和同事的 KR 可以在上方搜索。','Search above for KRs of other teams and colleagues.')}</p>}
      </div>
    </div>}
  </div>
}
