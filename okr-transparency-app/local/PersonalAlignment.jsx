import React,{useState} from 'react'
import {Check,ChevronDown,Link2} from 'lucide-react'
import {targetLabel} from './alignment.mjs'
import styles from './Planner.module.css'

export default function PersonalAlignment({english,tr,team,groups,parent,row,expanded,toggle,choose}){
  const t=(zh,en)=>english?en:zh
  const [query,setQuery]=useState('')
  const current=row?row.overrideTarget:parent
  const legacy=row?.supports||[]
  const inherited=!!row&&!current&&!legacy.length
  const same=target=>current?.kind===target?.kind&&current?.id===target?.id
  const label=target=>targetLabel(target,groups,english,tr)
  const follow=t('跟随 O','Follow O')
  const followLabel=follow+' · '+(parent?.kind==='o'?tr(groups.find(g=>g.id===parent.id)?.title||'')||label(parent):label(parent))
  const value=legacy.length?legacy.map(id=>label({kind:'kr',id})).join(' / '):
    inherited?follow:!row&&!parent?t('选择团队目标或 KR（可选）','Choose a team objective or KR (optional)'):label(current)
  const term=query.trim().toLowerCase()
  const matches=s=>!term||s.toLowerCase().includes(term)
  const visible=groups.map(g=>({...g,rows:g.rows.filter(r=>matches([g.title,r.title,r.owner,tr(g.title),tr(r.title)].join(' ')))})).filter(g=>g.rows.length)
  function select(target){
    choose(target)
    setQuery('')
    toggle(false)
  }
  function option(target,title,active,kind){
    return <button key={kind+':'+(target?.id||'')} type="button" data-choice={kind} aria-pressed={active}
      className={styles.targetOption} onClick={()=>select(target)}>
      {kind==='o'||kind==='kr'?<b>{kind==='o'?'O':'KR'}</b>:null}
      <span>{title}</span>{active&&<Check size={15}/>}
    </button>
  }
  return <div className={row?styles.rowTarget:styles.defaultTarget} data-alignment={row?'row':'objective'}
    onKeyDown={e=>{if(e.key==='Escape'&&expanded){e.stopPropagation();toggle(false)}}}>
    {!row&&<span className="shrink-0">{t('对齐团队','Team alignment')} · {team.name}</span>}
    <button type="button" className={styles.targetButton} aria-expanded={expanded}
      aria-label={row?t('对齐','Align'):t('对齐团队目标或 KR','Align objective to team')}
      title={inherited?followLabel:value} onClick={()=>{setQuery('');toggle(!expanded)}}>
      {!row&&<Link2 size={14}/>}<span className="truncate">{value}</span><ChevronDown size={14}/>
    </button>
    {expanded&&<div className={styles.targetMenu}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>{team.name} · TL {team.lead}</strong>
        <input type="search" className="w-64 max-w-full rounded-md border border-slate-200 px-2 py-1" value={query}
          onChange={e=>setQuery(e.target.value)} placeholder={t('搜索团队目标、KR 或负责人','Find objective, KR or owner')}/>
      </div>
      <div className={styles.targetList}>
        {row&&option(null,followLabel,inherited,'inherit')}
        {option(row?{kind:'none'}:null,t('不对齐','Independent'),row?current?.kind==='none':!parent,'none')}
        {visible.map(g=><React.Fragment key={g.id}>
          {option({kind:'o',id:g.id},tr(g.title),same({kind:'o',id:g.id}),'o')}
          {g.rows.map(kr=>option({kind:'kr',id:kr.id},tr(kr.title),same({kind:'kr',id:kr.id})||legacy.includes(kr.id),'kr'))}
        </React.Fragment>)}
        {!visible.length&&<p className="py-3 text-sm text-slate-500">{term?t('没有匹配项','No matches'):t('本季度暂无可对齐的团队目标','No available team objectives')}</p>}
      </div>
    </div>}
  </div>
}