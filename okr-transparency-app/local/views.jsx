import Copy from './Copy'
import {current as currentWorkspace,discardDraft} from './client'
import React,{createContext,useContext,useEffect,useState} from 'react'
import {Target,CheckCheck,Clock3,Flag,GitPullRequest,ArrowRight,ChevronDown,ChevronRight,Search,Link2,ArrowRightLeft,Plus,Pencil,UsersRound,FileText,RotateCcw,Inbox,CheckCircle2,ClipboardCheck,TriangleAlert,ArrowDownToLine,CornerDownRight,X,PenLine,Layers3,ArrowUpRight} from 'lucide-react'
import {required,due,canConfirm,acceptanceConflict,kindLabel,periodName,byId,clean,months,canWrite,attention,watch,needsTeam,project,leads,filed,scopeTeam,planOwner} from './model.mjs'

import Transfer from './Transfer.jsx'
import Org from './Org.jsx'
import Quarter from './Quarter.jsx'
import {scopedBatch} from './Engineering'
import Monthly from './Monthly.jsx'
import Relations from './Relations.jsx'
export const Studio=createContext(null)
const useApp=()=>useContext(Studio)
const tname=(teams,id)=>byId(teams,id)?.name||'待确认'
const raw=g=>g.sourceText?[g.sourceText]:[]
const matching=(g,q)=>[g.id,g.title,g.criterion,g.group,g.owner,...raw(g)].join(' ').toLowerCase().includes(q.trim().toLowerCase())
const masterGroups=rows=>clean(rows.filter(r=>r.master).map(g=>g.boardGroup||g.group))

const status=g=>g.terminated?'已终止':needsTeam(g)?'待分配':g.stage==='setting'?'制定中':g.review?'待复核':g.decision?'待决策':g.risk?'有风险':g.accepted?'已验收':g.report?.same?'已更新 · 无变化':g.report?'已更新':g.stage==='locked'?'未更新':'待更新'

function Avatar({name}){
  const short=name.split(' ').map(k=>k[0]).slice(0,2).join('').toUpperCase()
  return <span className={'avatar a'+(name.charCodeAt(0)%5)}>{short}</span>
}
function Status({g}){
  return <span className={'badge '+(attention(g)||g.review?'amber':g.report||g.accepted?'green':'')}><i/>{status(g)}</span>
}
function SearchBox({q,setQ,label='搜索 KR、负责人或原文'}){
  return <label className="search"><Search size={16}/><input type="search" placeholder={label} aria-label={label} value={q} onChange={e=>setQ(e.target.value)}/></label>
}
const labels={all:'全部',done:'已更新',due:'待更新',risk:'需关注',waiting:'待确认团队',shared:'总表共用',mine:'待我更新',claim:'待我确认',accepted:'已验收',exempt:'本月免更新'}
const tests={stopped:g=>g.terminated,all:()=>true,done:filed,due,risk:watch,waiting:needsTeam,shared:g=>g.master,accepted:g=>!!g.accepted,exempt:g=>g.exempt}
const total=(list,test=filed)=>list.filter(test).length
const count=list=>total(list,required)?total(list)+' / '+total(list,required):'本月无更新任务'
const unitLabel=(teams,id)=>id==='waiting'?'待确认团队':id==='eng'?'Engineering 直属':tname(teams,id)

export function useScope(ctx){
  const {rows,teams,team,filter,master,manager,actor,candidates}=ctx
  const unit=team?.id
  const allRows=rows.filter(g=>master?g.master:scopeTeam(g)===unit)
  const scoped=allRows.filter(g=>(!master||((!filter.org||scopeTeam(g)===filter.org)&&(!filter.owner||filter.owner===planOwner(g))&&(!filter.group||filter.group===(g.boardGroup||g.group))))&&matching(g,filter.q||''))
  const assigned=allRows.filter(g=>canWrite(g,actor)&&due(g))
  const backlog=clean([...rows.filter(g=>needsTeam(g)&&g.suggest===unit).map(g=>g.id),
    ...candidates.filter(c=>c.home===unit).map(c=>c.match)])
    .map(id=>byId(rows,id)).filter(Boolean)
  const personal=!master&&filter.status==='mine', queue=!master&&filter.status==='claim'
  const list=personal?assigned:queue?backlog:null
  const scopeRows=ctx.page==='my'?[...rows,...ctx.personalRows].filter(g=>ctx.modal?.ownOnly?g.owner===actor:canWrite(g,actor)):list?list.filter(g=>matching(g,filter.q||'')):scoped.filter(tests[filter.status]||tests.all)
  const scopeName=ctx.page==='my'?(ctx.modal?.ownOnly?'本人主责':'我的行动'):master?('总表'+(filter.org?' / '+unitLabel(teams,filter.org):'')):personal?'待我更新的任务':team?.name||'尚未成立'
  const scopeTitle=scopeName+(master&&filter.group?' / '+filter.group:'')+(master&&filter.owner?' / '+filter.owner:'')+(filter.status!=='all'&&!personal?' / '+labels[filter.status]:'')+(filter.q?' / “'+filter.q+'”':'')
  return {scopeRows,scoped,allRows,backlog,assigned,scopeName,scopeTitle,personal,queue}
}
export function MonthPicker(){
  const {month,setMonth,monthLabel,setTab}=useApp()
  return <div className="switch months" aria-label="报告月份">{months.map(m=><button key={m} aria-pressed={month===m} onClick={()=>{setMonth(m);setTab('monthly')}}>{monthLabel(m)}</button>)}</div>
}
function Overview(){
  const {teams,rows,month,go,manager,open,monthLabel,period,canPlan,editable}=useApp()
  const groups=[...teams.filter(t=>t.id!=='eng'||!t.members||rows.some(g=>scopeTeam(g)==='eng')),{id:'waiting',name:'待确认团队'}]
  const waiting=rows.filter(needsTeam)
  return <section className="panel overview">
    <div className="overviewHead"><div><h3>{monthLabel(month)}<Copy en="Team progress">团队执行情况</Copy></h3><p>已更新 / 应更新。共用项仅计一次。待分配、已终止及此前已验收的交付不计入应更新。</p></div>
      <div className="row"><span><Copy en="Master">总表</Copy> <b>{count(rows.filter(g=>g.master))}</b></span><span><Copy en="All KRs">全量</Copy> <b>{count(rows)}</b></span>{manager&&editable&&<button className="btn small" onClick={()=>open('org')}><Copy en="Organization">组织设置</Copy></button>}</div></div>
    <div className="teamTable">
      <div className="teamTr teamTh"><span><Copy en="Team">团队</Copy></span><span><Copy en="Team lead">团队负责人</Copy></span><span><Copy en="Updated / assigned">本月已更新 / 主责</Copy></span><span><Copy en="Updated / master">本月已更新 / 总表</Copy></span><span><Copy en="Pending">待更新</Copy></span><span><Copy en="Attention">需关注</Copy></span><span><Copy en="Proposed">建议承接</Copy></span></div>
      {groups.map(t=>{
        const group=rows.filter(g=>scopeTeam(g)===t.id), krs=group.filter(g=>g.master)
        const risk=total(group,watch), pending=total(group,due),suggestions=waiting.filter(g=>g.suggest===t.id).length
        const dest=(status='')=>t.id==='waiting'||t.id==='eng'?go('master',{org:t.id,status}):go('team',{team:t.id,status})
        return <div className="teamTr" data-team={t.id} key={t.id}>
          <button className="link" onClick={()=>dest()}>{unitLabel(teams,t.id)} <ArrowUpRight size={13}/></button>
          <span data-label="TL">{t.lead||'待分配'}</span>
          <div data-label="全部主责" className="tbar">{total(group,required)?<><span>{count(group)}</span><i><b style={{width:100*total(group)/total(group,required)+'%'}}/></i></>:<small><Copy en="Nothing due this month">本月无更新任务</Copy></small>}</div>
          <span data-label="总表项">{krs.length?<button className="link" onClick={()=>go('master',{org:t.id})}>{count(krs)}</button>:'—'}</span>
          <span data-label="待更新">{pending?<button className="link" onClick={()=>dest('due')}>{pending}</button>:'—'}</span>
          <span data-label="需关注">{risk?<button className="badge amber" onClick={()=>dest('risk')}>{risk} KR</button>:'—'}</span>
          <span data-label="建议承接">{suggestions?<button className="link" onClick={()=>go('team',{team:t.id,status:'claim'})}>{suggestions} 项</button>:'—'}</span>
        </div>
      })}
    </div>
    <div className="overviewNote">待确认团队的 {waiting.length} 项单独列示。建议承接仅供核对，不计入该组应更新数。</div>
  </section>
}
function Detail({g}){
  const {change,editable,reassignable,db,teams,rows,open,go,month,manager,actor,transfer,modal,home,meeting:ctxMeeting,monthLabel,canPlan,follow,power,mayFill,english}=useApp()
  const history=db.reports.filter(r=>r.id===g.id).reverse().sort((a,b)=>b.month-a.month)
  const related=rows.filter(r=>r.supports.includes(g.id))
  const events=db.events.filter(e=>e.affected.includes(g.id)||e.changes.some(c=>c.id===g.id))
  const canUpdate=mayFill(g)
  const canManage=!g.personal&&(manager||canPlan&&g.master||leads(teams,actor,g.team)&&g.latestTeam===g.team&&g.latestLead===actor)
  const canEdit=g.personal?g.owner===actor:manager||canPlan&&g.home==='eng'||g.home===g.team&&leads(teams,actor,g.home)
  const claimTeam=canPlan?g.suggest:home?.id
  const readonly=db.stage==='locked'||modal.back?.kind==='meeting'||ctxMeeting
  return <div className="stack">
    <div className="row"><span className="eyebrow">{g.personal?'个人 OKR':g.id.startsWith('K')?'关键结果':g.id} · {tname(teams,g.home)}{g.master&&g.home!=='eng'?' · 总表共用':''}</span><Status g={g}/></div>
    <div><h2>{g.title}</h2><p className="detail-criterion">{g.criterion}</p>
    {g.review&&<p className="hint">验收标准已更改。此前的月报保留在历史中，本月需按新标准复核。</p>}</div>
    <div className="box stack tight">
      <div className="row"><span className="muted">{g.personal?'所属团队':'主责团队'}</span><b>{unitLabel(teams,scopeTeam(g))}</b>{needsTeam(g)&&g.suggest&&<span className="badge amber">建议 {tname(teams,g.suggest)}</span>}</div>
      <div className="row"><span className="muted"><Copy en="Owner">负责人</Copy></span>{g.owner?<><Avatar name={g.owner}/><b>{g.owner}</b><span>{g.mode==='lead'?'跟随 TL':'指定负责人'}</span></>:'待团队承接'}</div>
      {g.editors.length>0&&<div><Copy en="Contributors">月报协作人</Copy>　{g.editors.join('、')}</div>}
      <div className="row">
        {!readonly&&reassignable&&canManage&&!needsTeam(g)&&!g.terminated&&<button className="link" onClick={()=>transfer(g.id)}><ArrowRightLeft size={14}/><Copy en="Hand off">交接负责人</Copy></button>}
        {!readonly&&g.team!=='eng'&&<button className="link" onClick={()=>go('team',{team:g.team})}><Copy en="Team page">查看团队</Copy> <ArrowUpRight size={15}/></button>}
        {!readonly&&editable&&canEdit&&!g.terminated&&<button className="link" onClick={()=>open('edit',g.id)}><Pencil size={13}/>{g.master?'编辑目标':'编辑目标与关联'}</button>}
      </div>
    </div>
    {(g.accepted||(!g.terminated&&!readonly&&canConfirm(g,teams,actor,power)&&filed(g)&&!history.some(r=>r.month>month)))&&<div className="row text-sm">
      {g.accepted&&<span>{monthLabel(g.accepted.month)}已验收 · {g.accepted.by} · 次月起免更新{g.accepted.acceptNote&&' · 验收说明 '+g.accepted.acceptNote}</span>}
      {!readonly&&!g.terminated&&canConfirm(g,teams,actor,power)&&
        (g.accepted?<button className="link" onClick={()=>{
          if(window.confirm('从 '+monthLabel(month)+'起恢复更新任务？原验收记录仍会保留。'))follow(g,'reopen')
        }}><Copy en="Resume updates">恢复月更</Copy></button>:<button className="link" onClick={()=>{
          if(acceptanceConflict(g.report.pct)){
            const note=window.prompt('当前完成度仅 '+g.report.pct+'%。取消可返回修正。如已验收，请填写原因。确认后次月起免更新，未解决事项继续保留。')
            if(note?.trim())follow(g,'accept',undefined,note.trim())
          }else if(window.confirm('确认该交付已验收？次月起免更新，未解决事项仍会跟进。'))follow(g,'accept')
        }}><Copy en="Accept delivery">确认验收完成</Copy></button>)}
    </div>}
    {!readonly && canWrite(g,actor) && !canConfirm(g,teams,actor,power) && g.owner===actor && (g.issues.length>0||filed(g)) &&
      <p className="muted">本项已交接，可更正当月进展。验收与未结事项请由现任负责人或 TL 处理。</p>}
    {!!g.issues.length&&<section><h3><Copy en="Open ·">仍需跟进 ·</Copy> {g.issues.length} 件</h3>
      {g.issues.map(issue=><div key={issue.id} className="option">
        <div><b>{kindLabel(issue.kind)}</b> · {issue.text}<p>{monthLabel(issue.month)}提出 · {issue.by}</p></div>
        {!readonly&&canConfirm(g,teams,actor,power)&&<button className="link" onClick={()=>{
          if(window.confirm('确认已解决这条'+kindLabel(issue.kind)+'？\n'+issue.text))follow(g,'resolve',issue.id)
        }}><Copy en="Resolve">确认解决</Copy></button>}
      </div>)}
    </section>}
    {!readonly&&<div className="row">
      {editable&&needsTeam(g)&&(canPlan||home&&(!g.suggest||home.id===g.suggest))&&<button className="btn primary" onClick={()=>open('claim',g.id,{unit:claimTeam})}><Layers3/>{canPlan?'分配团队':'团队承接'}</button>}
      {canUpdate&&<button className={'btn '+(needsTeam(g)?'':'primary')} onClick={()=>open('quick',g.id)}><PenLine/>{g.review?(english?'Review':'复核'):g.report?(english?'Edit':'修正'):canWrite(g,actor)?(english?'Update':'填写'):(english?'File':'代填')} {monthLabel(month)}<Copy en="Progress">进展</Copy></button>}
      {editable&&canPlan&&g.master&&!needsTeam(g)&&!g.terminated&&<button className="btn" onClick={()=>open('place',g.id)}>{g.home==='eng'?'下放至团队':'移出总表'}</button>}
    </div>}
    {g.terminated?<p className="hint">已终止 · {g.reason}</p>:!readonly&&editable&&!g.personal&&(g.master?canPlan:canManage)&&<button className="link" onClick={()=>{
      const reason=window.prompt('从 '+monthLabel(month)+'起停止计入应更新，保留此前进展和未解决事项。请填写终止原因。')?.trim()
      if(reason)change({action:'terminate',unit:g.team,label:g.title+' · 终止 · '+reason,changes:[{id:g.id,terminated:true,reason}]})
    }}><Copy en="Stop KR">终止 KR</Copy></button>}
    {g.sourceOwner&&<div className="box stack tight">
      <b><Copy en="Original owner">总表原负责人</Copy> · {g.sourceOwner}</b>
      {g.note&&<p>{g.note}</p>}{g.extra&&<p>{g.extra}</p>}
      {g.timeline?.map(([date,label])=><p key={date}>{date} · {label}</p>)}
    </div>}
    {raw(g).length>0&&<details><summary>查看 Q1 英文原文</summary>{raw(g).map((v,i)=><p className="whitespace-pre-line" key={i}>{v}</p>)}</details>}
    {g.personal&&g.alignedObjectiveId&&<section><h3><Copy en="Team objective">对齐的团队目标</Copy></h3>
      <p>{rows.find(r=>r.team===g.team&&r.objectiveId===g.alignedObjectiveId)?.group||<Copy en="Target changed">原目标已变更</Copy>}</p></section>}
    {g.supports.length>0&&<section><h3>{g.personal?'对齐的团队结果':'支持的目标'}</h3>{g.supports.map(id=><Relation key={id} x={byId(rows,id)}/>)}</section>}
    {related.length>0&&<section><h3>团队支持 · 独立验收</h3>{related.map(x=><Relation key={x.id} x={x}/>)}</section>}
    <section><h3>季度进展</h3>
      {months.map(m=>{
        const r=history.find(h=>h.month===m)
        const asOf=byId(project(db,m).all,g.id)
        return <div className={'timeline '+(m===month?'current':'')} key={m}><b>{monthLabel(m)}</b><div>{r?<><strong>{asOf?.review?'旧口径 · ':''}{r.actual}{r.pct!=null?' · '+r.pct+'%':''}</strong>
        {r.risk&&<p className="warning-line">提交时的风险 · {r.risk}</p>}{r.decision&&<p className="warning-line">提交时待决策 · {r.decision}</p>}
        <p className="muted">{r.owner&&r.by!==r.owner&&!asOf?.editors?.includes(r.by)?english?'Filed by '+r.by+' for '+r.owner:'由 '+r.by+' 代 '+r.owner+' 填写':r.by+(english?' submitted':' 提交')} · {r.team}{r.owner&&r.owner!==asOf?.owner?(english?' · Owner then ':' · 提交时主责 ')+r.owner:''} · {r.simulated?'演示数据':'第 '+r.version+' 版'}{r.same?' · 无变化':''}</p></>:<span className="muted">{asOf?.exempt?monthLabel(asOf.accepted.month)+'已验收，免更新':asOf?.terminated?'已终止':asOf&&needsTeam(asOf)?'待分配':asOf?.stage==='setting'?'制定中':asOf?.stage==='locked'?'未更新':asOf?'待更新':'尚未生效'}</span>}
        {asOf&&<p className="muted">当月负责人　{asOf.owner}</p>}</div></div>
      })}
    </section>
    {history.some(r=>r.version>1)&&<details><summary><Copy en="Past updates">历次提交</Copy></summary>{history.map((r,i)=><p key={i}>{monthLabel(r.month)} · 第 {r.version} 版 · {r.by}　{r.actual} {r.pct!=null?r.pct+'%':''} {r.risk} {r.decision}</p>)}</details>}
    {events.length>0&&<section><h3><Copy en="Changes">变更记录</Copy></h3>{events.map((e,i)=><p key={i} className="event">{monthLabel(e.month)} · {e.by||'—'}　{e.label}</p>)}</section>}
  </div>
}
function Person({name}){
  const {rows,allPersonal}=useApp()
  const team=rows.filter(r=>r.owner===name||r.editors.includes(name)), own=allPersonal.filter(r=>r.owner===name)
  return <div className="stack">
    <h3><Copy en="Team results owned or supported">负责或协作的结果</Copy></h3>{team.map(r=><Relation key={r.id} x={r}/>)}
    {!team.length&&<p><Copy en="None this month.">本月暂无直接负责的结果</Copy></p>}
    {own.length>0&&<><h3><Copy en="Personal OKRs">个人 OKR</Copy></h3>{own.map(r=><Relation key={r.id} x={r}/>)}</>}
  </div>
}
function Relation({x}){
  const {teams,openGoal}=useApp()
  return <button className="option" onClick={()=>openGoal(x.id)}><div><b>{x.title}</b><p>{tname(teams,x.team)} · {x.exempt?'已验收':x.report?.actual||'本月待更新'}{watch(x)&&<span className="warning-line"> · {x.review?'待复核':x.decision||x.risk}</span>}</p></div><ChevronRight size={15}/></button>
}
function Info(){
  const {modal,open,go,db,all,rows,teams,actor,period,canPlan,monthLabel,english,notify,close}=useApp()
  const [q,setQ]=useState('')
  if(modal.kind==='source')return <div className="stack">
    {(db.importedMaster?db.events[0].changes:rows).filter(g=>g.sourceText).map(g=>
      <div className="box stack tight" key={g.id}><b>{g.id} · {g.groupEn||g.group}</b>
        <p className="whitespace-pre-line">{g.sourceText}</p></div>)}
  </div>
  if(modal.kind==='held')return <div className="stack"><p><Copy en="Read-only draft · Copy to keep">只读草稿，可复制保存</Copy></p>{modal.saved.groups.map(o=><div key={o.key}><b>{o.title}</b>{o.rows.map(r=><p key={r.key}>{r.title}　{r.criterion}</p>)}</div>)}
    {modal.discard&&<button className="link" onClick={async()=>{
      if(!window.confirm(english?'Discard this draft?':'放弃这份草稿？'))return
      try{await discardDraft('personal',modal.discard,1);close();notify(english?'Draft discarded':'草稿已放弃')}catch(e){notify(e.message,true)}
    }}><Copy en="Discard draft">放弃草稿</Copy></button>}</div>
  if(modal.kind==='teamReview')return <div className="stack">{teams.filter(t=>t.id!=='eng'&&(canPlan||t.lead===actor||teams.find(s=>s.id===t.parent)?.lead===actor)).map(t=>{
    const assigned=rows.filter(r=>r.team===t.id&&!r.terminated)
    const drafts=currentWorkspace().drafts['team:'+t.id]
    return <div className="option" key={t.id}><div><b>{t.name}</b><p>{t.lead} · {assigned.length} KR · {assigned.filter(r=>r.master).length} <Copy en="shared">条共用</Copy></p></div>
     <span>{drafts?.body?(assigned.some(r=>!r.master)?<Copy en="Published · pending edits">已发布，有未发布修改</Copy>:<Copy en="Draft">草稿中</Copy>):assigned.some(r=>!r.master)?<Copy en="Published">已发布</Copy>:assigned.length?<Copy en="Assigned">已承接</Copy>:<Copy en="No plan">未制定</Copy>}</span>
     <button className="link" onClick={()=>go('team',{team:t.id})}><Copy en="View">查看</Copy></button></div>
  })}</div>
  if(modal.kind==='prior')return <PreviousIssues/>
  if(modal.kind==='moved')return <div className="stack">
    <p>原稿列为下放团队的事项。未确认归属的项目暂不计入团队应更新数。</p>
    {all.filter(g=>g.moved).map(g=><div className="box stack tight" key={g.id}><b>{g.title}</b><p>{g.criterion}</p><div className="row"><span className="muted">{tname(teams,g.team)}</span>
    {g.team==='pending'?canPlan&&<button className="link" onClick={()=>open('assign',g.id)}><Copy en="Assign team">分配团队</Copy></button>:<button className="link" onClick={()=>open('detail',g.id)}><Copy en="Details">查看详情</Copy></button>}</div></div>)}</div>
  if(modal.kind==='log'){
    const entries=[...db.events,...db.reports.filter(r=>r.at&&byId(all,r.id)).map(r=>({...r,label:r.by+' 更新了 '+(byId(all,r.id)?.title||r.id),desc:r.actual}))].sort((a,b)=>b.at-a.at)
    return <div className="stack"><p>团队变更按操作时间倒序排列。</p>
      {db.importedMaster&&<details><summary><Copy en="Before import">接入前的修订记录</Copy> · {db.importedMaster.changes.length}</summary>
        {db.importedMaster.changes.map(c=><div className="event" key={c.id}>
          <b>{byId(db.events[0].changes,c.id)?.title}</b>
          {c.before&&<p><Copy en="Before">原</Copy> · {c.from}</p>}<p>{c.to.replaceAll('**','')}</p>
          {c.before&&<p className="whitespace-pre-line">{c.before}</p>}
        </div>)}
      </details>}
      {!entries.length&&<div className="empty">暂无变更</div>}
      {entries.map((e,i)=><div className="event" key={i}><b>{e.label}</b>
        <p>{monthLabel(e.month)} · {new Date(e.at).toLocaleString('zh-CN')}</p>
        {e.desc&&<p>{e.desc}</p>}
        {clean([...(e.affected||[]),...(e.changes||[]).map(c=>c.id),e.id]).map(id=><button className="link" key={id} onClick={()=>open('detail',id)} disabled={!byId(all,id)}>{byId(all,id)?.title||'查看结果'}　</button>)}
      </div>)}
    </div>
  }
  return <div className="stack">
    <h3><Copy en="Where to start">本季度从哪里开始？</Copy></h3>
    <div className="box stack tight">
      <b>工程负责人 · 工程总表</b>
      <p>管理员新建季度后，进入「制定 OKR」。可以直接分组填写多个目标，也可以批量导入，核对草稿后一次发布。指定主责团队后自动进入团队页，未分配的由 TL 承接。</p>
      <button className="link" onClick={()=>open('period')}><Copy en="Switch quarter">切换季度</Copy> <ArrowRight size={14}/></button>
    </div>
    <div className="box stack tight">
      <b>团队 TL · 团队 OKR</b>
      <p>同一交付直接承接，独立交付可关联总表。团队有自己的目标时，点「制定 OKR」直接填写即可。</p>
      <button className="link" onClick={()=>go('team')}><Copy en="Team page">查看团队</Copy> <ArrowRight size={14}/></button>
    </div>
    <div className="box stack tight">
      <b>成员 · 我的行动</b>
      <p>团队已分给你的 KR 直接更新。自己的成果点「新增个人 OKR」，可以直接写或批量导入，按需选择支持的团队 KR。个人进展单独记录，不影响团队完成度。</p>
      <button className="link" onClick={()=>go('my')}><Copy en="My actions">查看我的行动</Copy> <ArrowRight size={14}/></button>
    </div>
    <p>所有 KR 按月更新。交付验收后，在 KR 详情点击「确认验收完成」，次月起免更新。仅填写 100% 不会停止月更。未解决的风险和待决策事项会持续保留。</p>
    <p>按月份填写实际结果，单条或批量提交均可。草稿不计入更新数，确认无变化或填入 0% 都算已更新。完成度另看验收标准。</p>
    <p className="hint">新季度计划发布后，由管理员在季度管理中选择「开始执行」。</p>
    <div className="row"><button hidden={!currentWorkspace().simulated} className="btn" onClick={()=>open('identity')}><Copy en="Switch role">切换模拟身份</Copy></button>
    {period==='2027-q1'&&<button className="btn" onClick={()=>open('source')}><FileText/>查看 Q1 原文</button>}</div>
  </div>
}
function PreviousIssues(){
  const {priorIssues,follow}=useApp()
  return <div className="stack">
    <p className="muted"><Copy en="Open issues only. They do not add to the current reporting workload.">仅跟进未解决的事项，不增加本季度的更新任务。</Copy></p>
    {!priorIssues.length&&<p><Copy en="No open issues from past quarters.">往季事项已全部解决。</Copy></p>}
    {priorIssues.map(({key,g,issue,period,mayResolve})=><div className="option" key={key}>
      <div><b>{g.title}</b><p>{periodName(period)} · {3*(Number(period.at(-1))-1)+issue.month} 月 · {g.owner}</p><p>{kindLabel(issue.kind)} · {issue.text}</p></div>
      {mayResolve&&<button className="link" onClick={()=>{
        if(window.confirm('确认已解决这条'+kindLabel(issue.kind)+'？\n'+issue.text))follow(g,'prior',key)
      }}><Copy en="Resolve">确认解决</Copy></button>}
    </div>)}
  </div>
}
function Meeting(){
  const {scopeRows:list,teams,month,openGoal,monthLabel}=useApp()
  const missing=list.filter(due)
  const decisions=list.filter(g=>g.decision)
  const risk=list.filter(g=>g.risk&&!g.decision)
  const carry=list.filter(g=>g.review&&!attention(g))
  const rest=missing.filter(g=>!watch(g))
  const ok=list.filter(g=>filed(g)&&!attention(g))
  const groups=[['待决策',decisions],['待复核',carry],['有风险',risk],['待更新',rest],['已更新',ok]]
  return <div className="meeting stack">
    <div className="meeting-info"><strong><Copy en="Updated this month">本月已更新</Copy> {count(list)}</strong><span>本月报告 · 只读</span>
    {!total(list)&&!!list.length?<b>尚未评估，{list.length} 项待更新</b>:<span>{decisions.length} 项需决策　{risk.length} 项其他风险　{missing.length} 项待更新</span>}</div>
    {!list.length&&<div className="empty">当前筛选无对应结果，关闭后可以调整范围。</div>}
    {groups.map(([title,items])=>items.length?<details key={title} open={title!=='已更新'||ok.length===list.length}>
      <summary>{title}　{items.length} 项</summary>
      {items.map(g=>{
        const report=g.report||g.previous
        return <button className="meet-row" key={g.id} onClick={()=>openGoal(g.id)}>
          <span><b>{g.title}</b><small>{unitLabel(teams,scopeTeam(g))} · {g.owner}</small></span>
          <span>{g.review?'口径变化，请复核旧值 · ':!g.report&&report?monthLabel(report.month)+' · ':''}{report?.actual||'尚未提交'}{report?.pct!=null?' · '+report.pct+'%':''}
            {g.decision&&<small className="decision">待决策 · {g.decision}</small>}
            {g.risk&&<small className="decision">风险 · {g.risk}</small>}
          </span><ChevronRight size={15}/>
        </button>})}
    </details>:null)}
  </div>
}
export function Overlay(){
  const ctx=useApp()
  const {modal,close,all,month,teams,people,rows,change,openGoal,transfer,team,manager,actor,chooseTeam,scopeTitle}=ctx
  const {kind,id}=modal
  const g=byId(all,id)
  const labels={teamReview:'团队发布情况',held:'只读草稿',prior:'往季未解决事项',period:'季度总表',personal:'新增个人 OKR',overview:'团队执行情况',feedback:'本地反馈',person:modal.person||'成员',identity:'切换模拟身份',guide:'使用指南',detail:'关键结果详情',log:'变更历史',place:g?.home==='eng'?'下放至团队':'移出总表',assign:'确认归属',source:'2027 Q1 英文原文',moved:'下放至团队',new:'新增 OKR',edit:'编辑 OKR',transfer:'主责交接',pick:'从总表承接',claim:'确认团队承接',batch:'批量更新',meeting:'月会视图',org:'组织设置',quick:ctx.monthLabel(month)+'进展',drafts:'本月草稿'}
  if(ctx.english)Object.assign(labels,{teamReview:'Team publishing',held:'Read-only draft',prior:'Previous issues',period:'Quarterly plan',personal:'New personal OKR',overview:'Team progress',person:modal.person||'Member',identity:'Local role',guide:'How to use OKRs',detail:'Key result',log:'Change history',place:'Move to team',assign:'Assignment',new:'Plan OKRs',edit:'Edit OKR',transfer:'Handoff',pick:'From master',claim:'Assign to team',batch:'Bulk update',meeting:'Monthly review',org:'Organization',quick:ctx.monthLabel(month)+' progress',drafts:'Monthly drafts'})
  const wide=['overview','batch','meeting','org','drafts'].includes(kind)
  useEffect(()=>{
    const esc=e=>{if(e.key==='Escape')close()}
    window.addEventListener('keydown',esc)
    document.body.style.overflow='hidden'
    const sibling=document.querySelector('#production-view')
    sibling.inert=true
    return ()=>{document.body.style.overflow='';sibling.inert=false;window.removeEventListener('keydown',esc)}
  },[])
  return <div className={'shade '+(wide?'wide':'')} onMouseDown={e=>{if(e.target===e.currentTarget)close()}}>
    <aside className={'drawer dlg-'+kind} role="dialog" aria-modal="true" aria-label={labels[kind]}>
      <div className="drawer-top"><div><h2>{labels[kind]}</h2>{wide&&<p className="muted">{kind==='overview'?'工程总表与团队 OKR · 按主责统计':kind==='org'?'按报告月生效':kind==='drafts'?actor+' · 当前月份所有范围':kind==='batch'?scopedBatch(ctx).scopeTitle:scopeTitle}</p>}</div>
        <div className="row">{wide&&<MonthPicker/>}<button className="icon" aria-label={ctx.english?"Close":"关闭"} onClick={close}><X size={19}/></button></div></div>
      <div className="drawer-body" key={month}>
        {['quick','batch','drafts'].includes(kind)?<Monthly ctx={kind==='batch'?scopedBatch(ctx):ctx} quickId={kind==='quick'?id:undefined}/>:
          kind==='period'?<Quarter ctx={ctx}/>:kind==='meeting'?<Meeting/>:kind==='overview'?<Overview/>:
          kind==='identity'?<Identity ctx={ctx}/>:kind==='feedback'?<Feedback/>:
          kind==='person'?<Person name={modal.person}/>:
          kind==='org'&&manager?<Org {...{teams,people,rows,month:ctx.calendarMonth(month),openGoal,transfer,manager,actor,period:ctx.period}} applyOrg={change} onSelectTeam={id=>{if(id!=='eng')chooseTeam(id)}} initialTeam={team?.id||'eng'}/>:
          kind==='detail'?<Detail g={g}/>:kind==='transfer'?<Transfer ctx={ctx} g={g}/>:
          ['new','personal','edit','claim','pick','place','assign'].includes(kind)?<Relations ctx={ctx} g={g}/>:<Info/>}
      </div>
    </aside>
  </div>
}
function Identity({ctx}){
  const {actor,teams,people,english,switchActor}=ctx
  const [q,setQ]=useState('')
  return <div className="stack">
    <p className="hint">{english?'Offline preview. Monthly updates and roles are simulated.':'管理视角或工程负责人可以创建季度。团队 TL 制定团队目标，成员在我的行动填写个人目标。身份和进展均为本地模拟。'}</p>
    <SearchBox q={q} setQ={setQ} label={english?'Search name or team':'搜索姓名或团队'}/>
    {['管理视角',...clean([...teams.filter(t=>t.id!=='eng').map(t=>t.lead),...people])].map(a=>{
      const unit=teams.filter(t=>t.lead===a).map(t=>t.name).join(' / ')
      const alt=ctx.db.names?.[a]
      if(!(a+' '+unit+' '+(alt||'')).toLowerCase().includes(q.trim().toLowerCase()))return null
      return <button className="option" key={a} data-actor={a} onClick={()=>switchActor(a)}>
        <span><b>{a}</b>{alt&&alt!==a?' · '+alt:''}{unit==='Engineering'?(ctx.db.orgRevision?'':' · 工程负责人'):unit?' · '+unit+' TL':''}</span>
        {actor===a?<CheckCircle2 size={17}/>:<ChevronRight size={16}/>}
      </button>
    })}
  </div>
}
function Feedback(){
  const {close,notify}=useApp()
  const key='okr.lab.feedback'
  const [value,setValue]=useState(()=>{try{return localStorage.getItem(key)||''}catch{return ''}})
  return <div className="stack"><p>意见仅保存到当前浏览器，不会发送给任何人。</p>
    <textarea rows={6} aria-label="本地反馈" value={value} onChange={e=>setValue(e.target.value)}/>
    <button className="btn primary" onClick={()=>{try{localStorage.setItem(key,value);notify('反馈已保存在本地');close()}catch{notify('无法写入浏览器存储',true)}}}>保存到本地</button></div>
}
