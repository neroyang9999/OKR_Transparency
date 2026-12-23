import {canActivate} from './calendar.mjs'
import React,{useState} from 'react'
import {QuarterPicker} from '@/app/engineering/quarter-picker'
import {ActionQuarterPicker} from '@/app/my/quarter-picker'
import {actionQuarterCaption,actionQuarterStage} from '@/app/my/quarter'
import {routeMap} from './local'
import {teamMembers} from './model.mjs'

export function QuarterControl({ctx}){
  if(ctx.page==='my')return <ActionQuarterPicker selected={ctx.period} periods={ctx.calendar.periods}
    lang={ctx.english?'en':'zh'} switchQuarterAction={ctx.switchQuarter}/>
  const choices=ctx.calendar.periods.map(row=>{
    const path=routeMap[ctx.page]
    const q=new URLSearchParams({period:row.id})
    return {id:row.id,href:path+'?'+q,stage:row.source==='workspace'?row.status:undefined,
      phase:actionQuarterStage(row),caption:actionQuarterCaption(row,ctx.english)}
  })
  return <QuarterPicker current={ctx.period} choices={choices} english={ctx.english} compact={!ctx.master} status={ctx.master?ctx.phaseLabel:undefined} onSwitch={ctx.switchQuarter}/>
}

export default function Quarter({ctx}){
  const {period,periods,canStage,canStart,canCreate,teams,switchQuarter,english}=ctx
  const last=periods.at(-1)
  const next=Number(last.at(-1))%4+1
  const [year,setYear]=useState(Number(last.slice(0,4))+Number(next===1))
  const [q,setQ]=useState(next)
  const id=year+'-q'+q
  const permitted=canActivate(ctx.calendar.periods.find(p=>p.id===period),ctx.calendar.periods)
  const chiefs=teamMembers({teams},'eng')
  return <div className="stack">
    <p>CTO/VP · <b>{chiefs.join(english?', ':'、')}</b></p>
    {(canStage||canStart&&ctx.db.stage==='setting')&&!ctx.db.archive&&ctx.db.stage!=='locked'&&<div className="row">
      <span>{ctx.periodLabel} · {ctx.phaseLabel}</span>
      <button className="btn small" disabled={ctx.db.stage==="setting"&&!permitted} title={ctx.db.stage==="setting"&&!permitted?(english?"Publish the master before starting this quarter":"请先发布总表并核对周期顺序"):undefined} onClick={ctx.advance}>{(english?{setting:'Start quarter',active:'Move to closing',closing:'Archive quarter'}:{setting:'开始执行',active:'进入收尾',closing:'归档季度'})[ctx.db.stage]}</button>
    </div>}
    {canStage&&!ctx.db.archive&&ctx.db.stage==='locked'&&<button className="link" onClick={()=>ctx.advance('closing')}>{english?'Reopen for final updates':'重新开放收尾'}</button>}
    {canStage&&!ctx.db.archive&&ctx.db.stage==='closing'&&permitted&&<button className="link" onClick={()=>ctx.advance('active')}>{english?'Resume quarter':'恢复执行'}</button>}
    {canCreate?<div className="box stack">
      <h3>{english?'New quarter':'新建季度总表'}</h3>
      <p>{english?'Publish the plan and start the quarter. The quarter before it moves to closing: progress can still be added, goals are frozen.':'发布计划后点击「开始执行」。上一季度同时进入收尾：可补录进展，目标不能再改。'}</p>
      <div className="row">
        <label className="field">{english?'Year':'年份'}<input aria-label={english?'Year':'年份'} type="number" min="2000" max="9999" value={year} onChange={e=>setYear(e.target.value)}/></label>
        <label className="field">{english?'Quarter':'季度'}<select aria-label={english?'New quarter':'新季度'} value={q} onChange={e=>setQ(Number(e.target.value))}>
          {[1,2,3,4].map(n=><option value={n} key={n}>Q{n}{english?'':`（${3*n-2}–${3*n} 月）`}</option>)}
        </select></label>
      </div>
      {periods.includes(id)&&<p className="warning-line">{english?'This quarter already exists. Switch to it next to the page title.':'该季度已有总表，请在页面标题旁切换。'}</p>}
      <button className="btn primary" disabled={!/^[2-9]\d{3}$/.test(String(year))||periods.includes(id)} onClick={()=>switchQuarter(id,true)}>{english?'Create quarter':'创建季度总表'}</button>
    </div>:<p className="hint">{english?'The CTO, a VP or an administrator creates and starts quarters and maintains the master plan. Teams can plan without the master.':'新季度由 CTO/VP 或管理员创建和启动，总表也由他们维护。团队不承接总表也可以单独制定 OKR。'}</p>}
  </div>
}
