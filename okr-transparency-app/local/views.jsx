import Copy from './Copy'
import {current as currentWorkspace,discardDraft} from './client'
import React,{createContext,useContext,useEffect,useState} from 'react'
import {Target,CheckCheck,Clock3,Flag,GitPullRequest,ArrowRight,ChevronDown,ChevronRight,Search,Link2,ArrowRightLeft,Plus,Pencil,UsersRound,FileText,RotateCcw,Inbox,CheckCircle2,ClipboardCheck,TriangleAlert,ArrowDownToLine,CornerDownRight,X,PenLine,Layers3,ArrowUpRight} from 'lucide-react'
import {teamMembers,required,due,canConfirm,acceptanceConflict,kindLabel,periodName,byId,clean,months,canWrite,attention,watch,needsTeam,project,leads,filed,scopeTeam,planOwner,reporterOf,supporters,changesOf,planAt} from './model.mjs'

import Transfer from './Transfer.jsx'
import Quarter from './Quarter.jsx'
import {scopedBatch} from './Engineering'
import Monthly from './Monthly.jsx'
import Relations from './Relations.jsx'
import {fillLabel,latestLine,Supporters} from './Progress'
export const Studio=createContext(null)
const useApp=()=>useContext(Studio)
/** What people wrote is shown in the reader's language. Empty fields stay empty. */
function useWords(){
  const {english,tr}=useApp()
  const say=v=>v&&tr(v)
  return {english,say,text:(zh,en)=>english?en:zh,original:v=>say(v)===v?undefined:v||undefined}
}
const plural=(n,word)=>n+' '+word+(n===1?'':'s')
const tname=(teams,id,english)=>byId(teams,id)?.name||(english?'TBD':'待确认')
const kindName=(kind,english)=>english?kind==='risk'?'Risk':'Decision needed':kindLabel(kind)
// Each open issue is translated on its own, so the joined text on the row cannot be looked up.
const openText=(g,kind,{say,text})=>g.issues.filter(i=>i.kind===kind).map(i=>say(i.text)).join(text('；','; '))
const raw=g=>g.sourceText?[g.sourceText]:[]
const matching=(g,q,tr)=>[g.id,g.title,g.criterion,g.group,g.owner,...raw(g),...[g.title,g.criterion,g.group].filter(Boolean).map(v=>tr(v))].join(' ').toLowerCase().includes(q.trim().toLowerCase())
const masterGroups=rows=>clean(rows.filter(r=>r.master).map(g=>g.boardGroup||g.group))

const statusEn=g=>g.terminated?'Stopped':needsTeam(g)?'Unassigned':g.stage==='setting'?'Planning':g.review?'Needs review':g.decision?'Decision needed':g.risk?'At risk':g.accepted?'Accepted':g.startsLater&&!g.report?'Not due yet':g.report?.same?'Updated · No change':g.report?'Updated':g.stage==='locked'?'Not updated':'Pending'
const status=(g,english)=>english?statusEn(g):g.terminated?'已终止':needsTeam(g)?'待分配':g.stage==='setting'?'制定中':g.review?'待复核':g.decision?'待决策':g.risk?'有风险':g.accepted?'已验收':g.startsLater&&!g.report?'暂不需更新':g.report?.same?'已更新 · 无变化':g.report?'已更新':g.stage==='locked'?'未更新':'待更新'

function Avatar({name}){
  const short=name.split(' ').map(k=>k[0]).slice(0,2).join('').toUpperCase()
  return <span className={'avatar a'+(name.charCodeAt(0)%5)}>{short}</span>
}
function Status({g}){
  const {english}=useApp()
  return <span className={'badge '+(attention(g)||g.review?'amber':g.report||g.accepted?'green':'')}><i/>{status(g,english)}</span>
}
function SearchBox({q,setQ,label:given}){
  const {text}=useWords()
  const label=given||text('搜索 KR、负责人或原文','Search KRs, owners or source text')
  return <label className="search"><Search size={16}/><input type="search" placeholder={label} aria-label={label} value={q} onChange={e=>setQ(e.target.value)}/></label>
}
const labels={all:'全部',done:'已更新',due:'待更新',risk:'需关注',waiting:'待确认团队',shared:'总表共用',mine:'待我更新',claim:'待我确认',accepted:'已验收',exempt:'免更新',stopped:'已终止'}
const labelsEn={all:'All',done:'Updated',due:'Pending',risk:'Needs attention',waiting:'Unassigned',shared:'Shared with master',mine:'My pending updates',claim:'To review',accepted:'Accepted',exempt:'No update due',stopped:'Stopped'}
const tests={stopped:g=>g.terminated,all:()=>true,done:filed,due,risk:watch,waiting:g=>needsTeam(g)&&!g.terminated,shared:g=>g.master,accepted:g=>!!g.accepted,exempt:g=>g.exempt}
const total=(list,test=filed)=>list.filter(test).length
const count=(list,english)=>total(list,required)?total(list)+' / '+total(list,required):english?'No updates due':'无更新任务'
const unitLabel=(teams,id,english)=>id==='waiting'?(english?'Unassigned':'待确认团队'):id==='eng'?(english?'Engineering (direct)':'Engineering 直属'):tname(teams,id,english)

export function scopeOf(ctx){
  const {rows,teams,team,filter,master,actor,candidates,english,tr}=ctx
  const text=(zh,en)=>english?en:zh
  const unit=team?.id
  const allRows=rows.filter(g=>master?g.master:scopeTeam(g)===unit)
  const scoped=allRows.filter(g=>(!master||((!filter.org||scopeTeam(g)===filter.org)&&(!filter.owner||filter.owner===planOwner(g))&&(!filter.group||filter.group===(g.boardGroup||g.group))))&&matching(g,filter.q||'',tr))
  // On the team page a person's own KRs in that team are among their updates as well.
  const own=ctx.page==='team'?ctx.personalRows.filter(g=>g.team===unit):[]
  const assigned=[...allRows,...own].filter(g=>canWrite(g,actor)&&due(g))
  const backlog=clean([...rows.filter(g=>needsTeam(g)&&!g.terminated&&g.suggest===unit).map(g=>g.id),
    ...candidates.filter(c=>c.home===unit).map(c=>c.match)])
    .map(id=>byId(rows,id)).filter(Boolean)
  const personal=!master&&filter.status==='mine', queue=!master&&filter.status==='claim'
  const list=personal?assigned:queue?backlog:null
  const scopeRows=ctx.page==='my'?[...rows,...ctx.allPersonal].filter(g=>ctx.modal?.ownOnly?reporterOf(g)===actor:canWrite(g,actor)):list?list.filter(g=>matching(g,filter.q||'',tr)):scoped.filter(tests[filter.status]||tests.all)
  const scopeName=ctx.page==='my'?(ctx.modal?.ownOnly?text('本人主责','Owned by me'):text('我的行动','My actions')):master?(text('总表','Master')+(filter.org?' / '+unitLabel(teams,filter.org,english):'')):personal?text('待我更新的任务','My pending updates'):team?.name||text('尚未成立','Team not active yet')
  const scopeTitle=scopeName+(master&&filter.group?' / '+tr(filter.group):'')+(master&&filter.owner?' / '+filter.owner:'')+(filter.status!=='all'&&!personal?' / '+(english?labelsEn:labels)[filter.status]:'')+(filter.q?' / “'+filter.q+'”':'')
  return {scopeRows,scoped,allRows,backlog,assigned,scopeName,scopeTitle,personal,queue}
}
export function MonthPicker(){
  const {reportMonth:month,setMonth,monthLabel,setTab,english}=useApp()
  return <div className="switch months" aria-label={english?'Reporting month':'报告月份'}>{months.map(m=><button key={m} aria-pressed={month===m} onClick={()=>{setMonth(m);setTab('monthly')}}>{monthLabel(m)}</button>)}</div>
}
function Overview(){
  const {teams,rows,reportMonth:month,go,manager,adminLink,monthLabel,editable}=useApp()
  const {english,text}=useWords()
  const groups=[...teams.filter(t=>t.id!=='eng'||!t.members||rows.some(g=>scopeTeam(g)==='eng')),{id:'waiting',name:'待确认团队'}]
  const waiting=rows.filter(g=>needsTeam(g)&&!g.terminated)
  return <section className="panel overview">
    <div className="overviewHead"><div><h3>{monthLabel(month)}<Copy en=" team progress">团队执行情况</Copy></h3><p>{text('已更新 / 应更新。共用项仅计一次。待分配、已终止及此前已验收的交付不计入应更新。','Updated / due. A shared KR counts once. Unassigned KRs, stopped KRs and KRs accepted in an earlier month are not due.')}</p></div>
      <div className="row"><span><Copy en="Master">总表</Copy> <b>{count(rows.filter(g=>g.master),english)}</b></span><span><Copy en="All KRs">全量</Copy> <b>{count(rows,english)}</b></span>{manager&&editable&&<a className="btn small" href={adminLink}><Copy en="Teams and members">组织与权限</Copy></a>}</div></div>
    <div className="teamTable">
      <div className="teamTr teamTh"><span><Copy en="Team">团队</Copy></span><span><Copy en="Team lead">团队负责人</Copy></span><span><Copy en="Updated / assigned">已更新 / 主责</Copy></span><span><Copy en="Updated / master">已更新 / 总表</Copy></span><span><Copy en="Pending">待更新</Copy></span><span><Copy en="Attention">需关注</Copy></span><span><Copy en="Proposed">建议承接</Copy></span></div>
      {groups.map(t=>{
        const group=rows.filter(g=>scopeTeam(g)===t.id), krs=group.filter(g=>g.master)
        const risk=total(group,watch), pending=total(group,due),suggestions=waiting.filter(g=>g.suggest===t.id).length
        const dest=(status='')=>t.id==='waiting'||t.id==='eng'?go('master',{org:t.id,status}):go('team',{team:t.id,status})
        return <div className="teamTr" data-team={t.id} key={t.id}>
          <button className="link" onClick={()=>dest()}>{unitLabel(teams,t.id,english)} <ArrowUpRight size={13}/></button>
          <span data-label={text('TL','Team lead')}>{t.lead||text('待分配','Unassigned')}</span>
          <div data-label={text('全部主责','Assigned')} className="tbar">{total(group,required)?<><span>{count(group,english)}</span><i><b style={{width:100*total(group)/total(group,required)+'%'}}/></i></>:<small><Copy en="Nothing due">无更新任务</Copy></small>}</div>
          <span data-label={text('总表项','Master KRs')}>{krs.length?<button className="link" onClick={()=>go('master',{org:t.id})}>{count(krs,english)}</button>:'—'}</span>
          <span data-label={text('待更新','Pending')}>{pending?<button className="link" onClick={()=>dest('due')}>{pending}</button>:'—'}</span>
          <span data-label={text('需关注','Attention')}>{risk?<button className="badge amber" onClick={()=>dest('risk')}>{text(risk+' KR',plural(risk,'KR'))}</button>:'—'}</span>
          <span data-label={text('建议承接','Proposed')}>{suggestions?<button className="link" onClick={()=>go('team',{team:t.id,status:'claim'})}>{text(suggestions+' 项',plural(suggestions,'KR'))}</button>:'—'}</span>
        </div>
      })}
    </div>
    <div className="overviewNote">{text('待确认团队的 '+waiting.length+' 项单独列示。建议承接仅供核对，不计入该组应更新数。',(waiting.length===1?'1 unassigned KR is':waiting.length+' unassigned KRs are')+' listed separately. Proposed KRs are for the team to review and do not count as due.')}</div>
  </section>
}
function Detail({g}){
  const ctx=useApp()
  const {change,editable,reassignable,db,teams,rows,all,allPersonal,open,go,month,manager,actor,memberUnits,transfer,modal,home,meeting:ctxMeeting,monthLabel,canPlan,follow,power,mayFill,maySignOff,signOffMonth}=ctx
  const reported=g.reportMonth??month
  const {english,text,say,original}=useWords()
  const history=db.reports.filter(r=>r.id===g.id).reverse().sort((a,b)=>b.month-a.month)
  const related=supporters([...rows,...allPersonal],g.id), stopped=[...rows,...allPersonal].filter(r=>r.terminated&&r.supports.includes(g.id))
  const edits=changesOf(db,g.id), events=db.events.filter(e=>e.affected.includes(g.id)||edits.has(e))
  // The planner shows the plan as of now, while a report may still be due for the month before.
  const canUpdate=mayFill(g)&&!ctx.planning
  const leading=leads(teams,actor,g.team)&&ctx.leadsNow(g.team)&&g.latestTeam===g.team&&g.latestLead===actor
  const canManage=manager||!g.personal&&(canPlan&&g.master||leading)
  // Whoever may change a KR may stop it and bring it back.
  const own=g.personal&&g.owner===actor
  const canStop=g.personal?manager||own&&g.latestOwner===actor:g.master?canPlan:canManage
  const canReturn=g.master&&g.home==='eng'&&!needsTeam(g)&&!g.terminated&&(canPlan||leading&&!history.length)
  // A person who changed teams cannot plan under the former one. An administrator hands the KR over to the new team.
  const former=own&&!memberUnits.some(t=>t.id===g.team)
  const canEdit=g.personal?own?!former&&g.latestOwner===actor:manager:manager||canPlan&&g.home==='eng'||g.home===g.team&&leads(teams,actor,g.home)&&ctx.leadsNow(g.home)
  const claimTeam=canPlan?g.suggest:home?.id
  const readonly=db.stage==='locked'||modal.back?.kind==='meeting'||ctxMeeting
  return <div className="stack">
    <div className="row"><span className="eyebrow">{g.personal?text('个人 OKR','Personal OKR'):g.id.startsWith('K')?text('关键结果','Key result'):g.id} · {tname(teams,g.home,english)}{g.master&&g.home!=='eng'?text(' · 总表共用',' · Shared with master'):''}</span><Status g={g}/></div>
    <div><h2>{say(g.title)}</h2><p className="detail-criterion">{say(g.criterion)}</p>
    {(original(g.title)||original(g.criterion))&&<details><summary>{text('原文','Original')}</summary><p>{g.title}</p><p>{g.criterion}</p></details>}
    {g.review&&<p className="hint">{text('验收标准已更改。此前的月报保留在历史中，需按新标准复核。','The acceptance criteria have changed. Earlier updates stay in the history. Review the latest update against the new criteria.')}</p>}</div>
    <div className="box stack tight">
      <div className="row"><span className="muted">{g.personal?text('所属团队','Team'):text('主责团队','Lead team')}</span><b>{unitLabel(teams,scopeTeam(g),english)}</b>{needsTeam(g)&&g.suggest&&<span className="badge amber">{text('建议','Proposed:')} {tname(teams,g.suggest,english)}</span>}</div>
      <div className="row"><span className="muted"><Copy en="Owner">负责人</Copy></span>{g.owner?<><Avatar name={g.owner}/><b>{g.owner}</b><span>{g.mode==='lead'?text('跟随 TL','Follows the team lead'):text('指定负责人','Assigned')}</span></>:text('待团队承接','Waiting for a team to claim it')}</div>
      {g.editors.length>0&&<div><Copy en="Contributors">月报协作人</Copy>　{g.editors.join(text('、',', '))}</div>}
      <div className="row">
        {!readonly&&reassignable&&canManage&&!needsTeam(g)&&!g.terminated&&<button className="link" onClick={()=>transfer(g.id)}><ArrowRightLeft size={14}/><Copy en="Hand over">交接负责人</Copy></button>}
        {canReturn&&!readonly&&editable&&<button className="link" onClick={()=>{
          if(window.confirm(text('退回后这条 KR 重新待分配，'+tname(teams,g.team)+' 不再负责，其他团队可以承接。确认退回？','This KR becomes unassigned and '+tname(teams,g.team,english)+' no longer leads it. Another team can claim it. Return it?')))
            change({action:'return',unit:g.team,label:g.title+' · '+tname(teams,g.team)+' 退回，待重新分配',changes:[{id:g.id,team:'eng',awaiting:true,suggest:'',mode:'lead',owner:'',editors:[]}]})
        }}><RotateCcw size={13}/><Copy en="Return to unassigned">退回待承接</Copy></button>}
        {!readonly&&g.team!=='eng'&&<button className="link" onClick={()=>go('team',{team:g.team})}><Copy en="Team page">查看团队</Copy> <ArrowUpRight size={15}/></button>}
        {!readonly&&editable&&canEdit&&!g.terminated&&<button className="link" onClick={()=>open('edit',g.id)}><Pencil size={13}/>{g.master?text('编辑目标','Edit OKR'):text('编辑目标与关联','Edit OKR and links')}</button>}
      </div>
    </div>
    {(g.accepted||(!g.terminated&&!readonly&&maySignOff(g)&&filed(g)&&!history.some(r=>r.month>reported)))&&<div className="row text-sm">
      {g.accepted&&<span>{text(monthLabel(g.accepted.month)+'已验收','Accepted in '+monthLabel(g.accepted.month))} · {g.accepted.by} · {text('次月起免更新','No update due from the next month')}{g.accepted.acceptNote&&text(' · 验收说明 ',' · Acceptance note: ')+say(g.accepted.acceptNote)}</span>}
      {!readonly&&!g.terminated&&maySignOff(g)&&
        (g.accepted?<button className="link" onClick={()=>{
          if(window.confirm(text('从 '+monthLabel(signOffMonth(g))+'起恢复更新任务？原验收记录仍会保留。','Resume updates from '+monthLabel(signOffMonth(g))+'? The acceptance record is kept.')))follow(g,'reopen')
        }}><Copy en="Resume updates">恢复月更</Copy></button>:<button className="link" onClick={()=>{
          if(acceptanceConflict(g.report.pct)){
            const note=window.prompt(text('当前完成度仅 '+g.report.pct+'%。取消可返回修正。如已验收，请填写原因。确认后次月起免更新，未解决事项继续保留。','Completion is only '+g.report.pct+'%. Cancel to go back and correct it. If the delivery was accepted, enter the reason. No update will be due from the next month, and open issues are kept.'))
            if(note?.trim())follow(g,'accept',undefined,note.trim())
          }else if(window.confirm(text('确认该交付已验收？次月起免更新，未解决事项仍会跟进。','Confirm that this delivery is accepted? No update will be due from the next month. Open issues will still be followed up.')))follow(g,'accept')
        }}><Copy en="Accept delivery">确认验收完成</Copy></button>)}
    </div>}
    {!readonly && canWrite(g,actor) && !canConfirm(g,teams,actor,power) && g.owner===actor && (g.issues.length>0||filed(g)) &&
      <p className="muted">{text('本项已交接，可更正当月进展。验收与未结事项请由现任负责人或 TL 处理。','This KR has been handed over. You can still correct the progress for this month. The current owner or team lead handles acceptance and open issues.')}</p>}
    {!!g.issues.length&&<section><h3><Copy en="Open ·">仍需跟进 ·</Copy> {text(g.issues.length+' 件',plural(g.issues.length,'issue'))}</h3>
      {g.issues.map(issue=><div key={issue.id} className="option">
        <div><b>{kindName(issue.kind,english)}</b> · {say(issue.text)}<p>{text(monthLabel(issue.month)+'提出','Raised in '+monthLabel(issue.month))} · {issue.by}</p></div>
        {!readonly&&canConfirm(g,teams,actor,power)&&<button className="link" onClick={()=>{
          if(window.confirm(text('确认已解决这条'+kindLabel(issue.kind)+'？',issue.kind==='risk'?'Mark this risk as resolved?':'Mark this decision as resolved?')+'\n'+say(issue.text)))follow(g,'resolve',issue.id)
        }}><Copy en="Resolve">确认解决</Copy></button>}
      </div>)}
    </section>}
    {!readonly&&<div className="row">
      {editable&&needsTeam(g)&&!g.terminated&&(canPlan||home&&(!g.suggest||home.id===g.suggest))&&<button className="btn primary" onClick={()=>open('claim',g.id,{unit:claimTeam})}><Layers3/>{canPlan?text('分配团队','Assign team'):text('团队承接','Claim')}</button>}
      {canUpdate&&<button className={'btn '+(needsTeam(g)?'':'primary')} onClick={()=>open('quick',g.id)}><PenLine/>{g.review?(english?'Review':'复核'):g.report?(english?'Edit':'修正'):canWrite(g,actor)?(english?'Update':'填写'):(english?'File':'代填')} {monthLabel(reported)}<Copy en=" progress">进展</Copy></button>}
      {editable&&canPlan&&g.master&&!needsTeam(g)&&!g.terminated&&<button className="btn" onClick={()=>open('place',g.id)}>{g.home==='eng'?text('下放至团队','Move to team'):text('移出总表','Remove from master')}</button>}
    </div>}
    {former&&!readonly&&editable&&!g.terminated&&<p className="hint">{text('你已不在这个团队，不能修改这条 KR。请联系管理员把它转到你现在的团队。','You are no longer in this team, so you cannot edit this KR. Ask an administrator to hand it over to your current team.')}</p>}
    {g.terminated?<div className="row"><p className="hint">{text('已终止','Stopped')} · {say(g.reason)}</p>{!readonly&&editable&&canStop&&<button className="link" onClick={()=>{
      if(window.confirm(text('从 '+monthLabel(month)+'起恢复这条 KR？之前的进展和记录都保留。','Restore this KR from '+monthLabel(month)+'? Earlier progress and records are kept.')))
        change({action:'restore',unit:g.team,label:g.title+' · 恢复',changes:[{id:g.id,terminated:false}]})
    }}><RotateCcw size={13}/><Copy en="Restore KR">恢复 KR</Copy></button>}</div>:!readonly&&editable&&canStop&&<button className="link" onClick={()=>{
      const reason=window.prompt(text('从 '+monthLabel(month)+'起停止计入应更新，保留此前进展和未解决事项，之后可以恢复。请填写终止原因。','No update will be due from '+monthLabel(month)+'. Earlier progress and open issues are kept, and you can restore it later. Enter the reason for stopping this KR.'))?.trim()
      if(reason)change({action:'terminate',unit:g.team,label:g.title+' · 终止 · '+reason,changes:[{id:g.id,terminated:true,reason}]})
    }}><Copy en="Stop KR">终止 KR</Copy></button>}
    {g.sourceOwner&&<div className="box stack tight">
      <b><Copy en="Original owner">总表原负责人</Copy> · {english&&g.sourceOwner==='待确认'?'TBD':g.sourceOwner}</b>
      {g.note&&<p>{say(g.note)}</p>}{g.extra&&<p>{say(g.extra)}</p>}
      {g.timeline?.map(([date,label])=><p key={date}>{date} · {say(label)}</p>)}
    </div>}
    {raw(g).length>0&&<details><summary>{text('查看 Q1 英文原文','View the Q1 source text')}</summary>{raw(g).map((v,i)=><p className="whitespace-pre-line" key={i}>{v}</p>)}</details>}
    {g.personal&&g.alignedObjectiveId&&<section><h3><Copy en="Team objective">对齐的团队目标</Copy></h3>
      <p>{say((rows.find(r=>r.team===g.team&&r.objectiveId===g.alignedObjectiveId)||rows.find(r=>r.objectiveId===g.alignedObjectiveId))?.group)||<Copy en="Target changed">原目标已变更</Copy>}</p></section>}
    {g.supports.length>0&&<section><h3>{g.personal?text('对齐','Aligned with'):text('支持的目标','Supports')}</h3>{g.supports.map(id=>byId(all,id)).filter(Boolean).map(x=><Relation key={x.id} x={x}/>)}</section>}
    {related.length+stopped.length>0&&<section><h3>{g.personal?text('与这条对齐的个人 KR','Personal KRs aligned with this one'):text('支持这条的 KR · 各自验收，不计入本条完成度','Supporting KRs · Accepted separately, not part of this score')}</h3>
      {related.length>0&&<Supporters g={g} ctx={ctx}/>}{stopped.map(x=><Relation key={x.id} x={x}/>)}</section>}
    <section><h3>{text('季度进展','Quarterly progress')}</h3>
      {months.map(m=>{
        const r=history.find(h=>h.month===m)
        const asOf=byId(project(db,m).all,g.id)
        return <div className={'timeline '+(m===reported?'current':'')} key={m}><b>{monthLabel(m)}</b><div>{r?<><strong title={original(r.actual)}>{asOf?.review?text('旧口径 · ','Earlier criteria · '):''}{say(r.actual)}{r.pct!=null?' · '+r.pct+'%':''}</strong>
        {r.risk&&<p className="warning-line" title={original(r.risk)}>{text('提交时的风险','Risk when submitted')} · {say(r.risk)}</p>}{r.decision&&<p className="warning-line" title={original(r.decision)}>{text('提交时待决策','Decision needed when submitted')} · {say(r.decision)}</p>}
        <p className="muted">{r.owner&&r.by!==r.owner&&!asOf?.editors?.includes(r.by)?english?'Filed by '+r.by+' for '+r.owner:'由 '+r.by+' 代 '+r.owner+' 填写':text(r.by+' 提交','Submitted by '+r.by)} · {r.team}{r.owner&&r.owner!==asOf?.owner?(english?' · Owner then ':' · 提交时主责 ')+r.owner:''} · {r.simulated?text('演示数据','Demo data'):text('第 '+r.version+' 版','Version '+r.version)}{r.same?text(' · 无变化',' · No change'):''}</p></>:<span className="muted">{asOf?.exempt?text(monthLabel(asOf.accepted.month)+'已验收，免更新','Accepted in '+monthLabel(asOf.accepted.month)+', no update due'):asOf?.terminated?text('已终止','Stopped'):asOf&&needsTeam(asOf)?text('待分配','Unassigned'):asOf?.stage==='setting'?text('制定中','Planning'):asOf?.stage==='locked'?text('未更新','Not updated'):asOf?.startsLater?text('未开始','Not started'):asOf?text('待更新','Pending'):text('尚未生效','Not in effect yet')}</span>}
        {asOf&&<p className="muted">{text('当月负责人','Owner that month')}　{asOf.owner}</p>}</div></div>
      })}
    </section>
    {history.some(r=>r.version>1)&&<details><summary><Copy en="Past updates">历次提交</Copy></summary>{history.map((r,i)=><p key={i} title={[r.actual,r.risk,r.decision].some(original)?[r.actual,r.risk,r.decision].filter(Boolean).join(' '):undefined}>{monthLabel(r.month)} · {text('第 '+r.version+' 版','Version '+r.version)} · {r.by}　{say(r.actual)} {r.pct!=null?r.pct+'%':''} {say(r.risk)} {say(r.decision)}</p>)}</details>}
    {events.length>0&&<section><h3><Copy en="Changes">变更记录</Copy></h3>{events.map((e,i)=><div key={i} className="event">{monthLabel(e.month)} · {e.by||'—'}　{say(e.label)}<Edits fields={edits.get(e)}/></div>)}</section>}
  </div>
}
const editNames={group:['目标','Objective'],title:['标题','Title'],criterion:['标准','Criteria'],team:['团队','Team'],owner:['负责人','Owner'],
  editors:['协作人','Contributors'],weight:['权重','Weight'],supports:['对齐','Aligned with'],overrideTarget:['对齐','Aligned with']}
/** What a change did to one KR, before and after. */
function Edits({fields}){
  const {all,orgTeams,db}=useApp()
  const {text,say}=useWords()
  const title=id=>say(byId(all,id)?.title)||text('原对齐项','an earlier item')
  function shown(field,value){
    if(field==='owner')return value||text('跟随 TL','follows the team lead')
    if(field==='team')return value?(byId(orgTeams,value)||byId(planAt(db,3).orgTeams,value))?.name||'—':text('待分配','unassigned')
    if(field==='editors')return value?.length?value.join(text('、',', ')):text('无','none')
    if(field==='supports')return value?.length?value.map(title).join(' / '):text('不对齐','none')
    if(field==='overrideTarget')return !value?text('不对齐','none'):value.kind==='o'?say(all.find(r=>r.objectiveId===value.id)?.group)||text('本组目标','a team objective'):title(value.id)
    return value==null||value===''?text('空','blank'):say(String(value))
  }
  return fields?.length>0&&<div className="edits">{fields.map(({field,from,to})=><p key={field}>{text(...editNames[field])}{text('：',': ')}<s>{shown(field,from)}</s> → <b>{shown(field,to)}</b></p>)}</div>
}
function Recent(){
  const {recent,all,db,openGoal,monthLabel,thisMonth}=useApp()
  const {english,text,say}=useWords()
  return <div className="stack">
    <p>{text('你负责、协作或对齐的 KR 中，本月由其他人改过的。','KRs you own, contribute to or are aligned with that someone else changed this month.')}</p>
    {!recent.length&&<div className="empty">{text('本月没有改动','No changes this month')}</div>}
    {recent.map(({id,events})=>{
      const edits=changesOf(db,id)
      return <div className="box stack tight changed" key={id}><button className="link" onClick={()=>openGoal(id)}>{say(byId(all,id)?.title)||id}</button>
        {events.map((e,i)=>{
          const stopped=e.changes.find(c=>c.id===id)||{}
          return <div key={i}><p className="muted">{e.by} · {new Date(e.at).toLocaleDateString(english?'en-US':'zh-CN')}{e.month!==thisMonth&&text(' · '+monthLabel(e.month)+'起',' · from '+monthLabel(e.month))}
            {Object.hasOwn(stopped,'terminated')&&' · '+(stopped.terminated?text('已终止：','Stopped: ')+say(stopped.reason||''):text('已恢复','Restored'))}</p><Edits fields={edits.get(e)}/></div>
        })}</div>
    })}</div>
}
/** Everything one person answers for. Progress can be filed right here, for those who never open My actions. */
function Person({name}){
  const {rows,allPersonal,actor,mayFill,reportable,reportMonth,monthLabel,editable,memberUnits,meeting,modal,db,open}=useApp()
  const {text}=useWords()
  const team=rows.filter(r=>r.owner===name||r.editors.includes(name)), own=allPersonal.filter(r=>r.owner===name)
  const me=name===actor, readonly=meeting||modal.back?.kind==='meeting'
  const mine=me?[...team,...own].filter(r=>canWrite(r,actor)&&required(r)):[], left=mine.filter(due).length
  const list=items=>items.map(r=><Relation key={r.id} x={r} fill={!readonly&&reportable&&mayFill(r)}/>)
  return <div className="stack">
    {me&&!readonly&&<div className="row justify-between">
      <span>{db.stage==='setting'?text('季度开始执行后，每月进展在这里填写。','Once the quarter starts, file your monthly progress here.'):
        left?text(monthLabel(reportMonth)+'还有 '+left+' 条进展待填',left+(left===1?' update':' updates')+' due for '+monthLabel(reportMonth)):
        mine.length?text(monthLabel(reportMonth)+'进展已全部更新','All updated for '+monthLabel(reportMonth)):''}</span>
      {editable&&memberUnits.length>0&&<button className="link" onClick={()=>open('personal')}>{text('制定个人 OKR','Plan personal OKRs')}</button>}
    </div>}
    <h3><Copy en="Team results owned or supported">负责或协作的结果</Copy></h3>{list(team)}
    {!team.length&&<p><Copy en="None this month.">本月暂无直接负责的结果</Copy></p>}
    {own.length>0&&<><h3><Copy en="Personal OKRs">个人 OKR</Copy></h3>{list(own)}</>}
  </div>
}
function Relation({x,fill=false}){
  const ctx=useApp(), {teams,actor,openGoal,open}=ctx
  const words=useWords(), {english,text,say}=words
  const body=<div><b>{say(x.title)}</b><p>{[x.personal&&x.owner,!needsTeam(x)&&tname(teams,x.team,english),
    latestLine(x,ctx)].filter(Boolean).join(' · ')}{attention(x)&&<span className="warning-line"> · {openText(x,x.decision?'decision':'risk',words)}</span>}</p></div>
  if(!fill)return <button className="option" onClick={()=>openGoal(x.id)}>{body}<ChevronRight size={15}/></button>
  return <div className="option"><button className="min-w-0 flex-1 text-left" onClick={()=>openGoal(x.id)}>{body}</button>
    <button className={'btn small'+(due(x)&&canWrite(x,actor)?' primary':'')} aria-label={fillLabel(x,ctx)+text('：',': ')+say(x.title)} onClick={()=>open('quick',x.id)}>{fillLabel(x,ctx)}</button></div>
}
function Info(){
  const {modal,open,go,db,all,rows,allPersonal,teams,actor,period,canPlan,monthLabel,english,notify,close}=useApp()
  const {text,say}=useWords()
  const [q,setQ]=useState('')
  if(modal.kind==='source')return <div className="stack">
    {(db.importedMaster?db.events[0].changes:rows).filter(g=>g.sourceText).map(g=>
      <div className="box stack tight" key={g.id}><b>{g.id} · {g.groupEn||say(g.group)}</b>
        <p className="whitespace-pre-line">{g.sourceText}</p></div>)}
  </div>
  if(modal.kind==='held')return <div className="stack"><p><Copy en="Read-only draft · Copy to keep">只读草稿，可复制保存</Copy></p>{modal.saved.groups.map(o=><div key={o.key}><b>{o.title}</b>{o.rows.map(r=><p key={r.key}>{r.title}　{r.criterion}</p>)}</div>)}
    {modal.discard&&<button className="link" onClick={async()=>{
      if(!window.confirm(english?'Discard this draft?':'放弃这份草稿？'))return
      try{await discardDraft(modal.scope||'personal',modal.discard,1);close();notify(english?'Draft discarded':'草稿已放弃')}catch(e){notify(e.message,true)}
    }}><Copy en="Discard draft">放弃草稿</Copy></button>}</div>
  if(modal.kind==='teamReview')return <div className="stack">{teams.filter(t=>t.id!=='eng'&&(canPlan||t.lead===actor||teams.find(s=>s.id===t.parent)?.lead===actor)).map(t=>{
    const assigned=rows.filter(r=>r.team===t.id&&!r.terminated)
    const drafts=currentWorkspace().drafts['team:'+t.id]
    // A reminder only. Nobody has to write personal OKRs.
    const members=teamMembers({teams},t.id).filter(n=>n!==t.lead)
    const missing=members.filter(n=>!allPersonal.some(g=>g.owner===n&&!g.terminated))
    return <div className="option" key={t.id}><div><b>{t.name}</b><p>{t.lead} · {text(assigned.length+' KR',plural(assigned.length,'KR'))} · {assigned.filter(r=>r.master).length} <Copy en="shared">条共用</Copy></p>
      {members.length>0&&<p>{text('个人 OKR ','Personal OKRs ')}{members.length-missing.length}/{members.length}{text(' 人','')}
        {missing.length>0&&<>　<button className="link" title={missing.join(text('、',', '))} onClick={async()=>{
          try{await navigator.clipboard.writeText(missing.join(text('、',', ')));notify(text('已复制 '+missing.length+' 位还没写的成员','Copied '+plural(missing.length,'name')))}
          catch{notify(missing.join(text('、',', ')))}
        }}>{text('复制还没写的名单','Copy who has not written yet')}</button></>}</p>}</div>
     <span>{drafts?.body?(assigned.some(r=>!r.master)?<Copy en="Published · pending edits">已发布，有未发布修改</Copy>:<Copy en="Draft">草稿中</Copy>):assigned.some(r=>!r.master)?<Copy en="Published">已发布</Copy>:assigned.length?<Copy en="Assigned">已承接</Copy>:<Copy en="No plan">未制定</Copy>}</span>
     <button className="link" onClick={()=>go('team',{team:t.id})}><Copy en="View">查看</Copy></button></div>
  })}</div>
  if(modal.kind==='prior')return <PreviousIssues/>
  if(modal.kind==='moved')return <div className="stack">
    <p>{text('原稿列为下放团队的事项。未确认归属的项目暂不计入团队应更新数。','KRs that the source plan moves to teams. Those without a confirmed team do not count as due for any team yet.')}</p>
    {all.filter(g=>g.moved).map(g=><div className="box stack tight" key={g.id}><b>{say(g.title)}</b><p>{say(g.criterion)}</p><div className="row"><span className="muted">{tname(teams,g.team,english)}</span>
    {g.team==='pending'?canPlan&&<button className="link" onClick={()=>open('assign',g.id)}><Copy en="Assign team">分配团队</Copy></button>:<button className="link" onClick={()=>open('detail',g.id)}><Copy en="Details">查看详情</Copy></button>}</div></div>)}</div>
  if(modal.kind==='log'){
    const known=new Map(), edits=(id,e)=>{if(!known.has(id))known.set(id,changesOf(db,id));return known.get(id).get(e)}
    const entries=[...db.events.map(e=>({...e,label:say(e.label),event:e})),...db.reports.filter(r=>r.at&&byId(all,r.id)).map(r=>({...r,label:r.by+text(' 更新了 ',' updated ')+say(byId(all,r.id)?.title||r.id),desc:say(r.actual)}))].sort((a,b)=>b.at-a.at)
    return <div className="stack"><p>{text('团队变更按操作时间倒序排列。','Team changes, newest first.')}</p>
      {db.importedMaster&&<details><summary><Copy en="Before import">接入前的修订记录</Copy> · {db.importedMaster.changes.length}</summary>
        {db.importedMaster.changes.map(c=><div className="event" key={c.id}>
          <b>{say(byId(db.events[0].changes,c.id)?.title)}</b>
          {c.before&&<p><Copy en="Before">原</Copy> · {say(c.from)}</p>}<p>{say(c.to).replaceAll('**','')}</p>
          {c.before&&<p className="whitespace-pre-line">{c.before}</p>}
        </div>)}
      </details>}
      {!entries.length&&<div className="empty">{text('暂无变更','No changes yet')}</div>}
      {entries.map((e,i)=><div className="event" key={i}><b>{e.label}</b>
        <p>{monthLabel(e.month)} · {new Date(e.at).toLocaleString(text('zh-CN','en-US'))}</p>
        {e.desc&&<p>{e.desc}</p>}
        {clean([...(e.affected||[]),...(e.changes||[]).map(c=>c.id),e.id]).map(id=><button className="link" key={id} onClick={()=>open('detail',id)} disabled={!byId(all,id)}>{say(byId(all,id)?.title)||text('查看结果','View result')}　</button>)}
        {(e.event?.changes||[]).filter(c=>edits(c.id,e.event)?.length).map(c=><div key={c.id} className="edits"><b>{say(byId(all,c.id)?.title)||c.id}</b><Edits fields={edits(c.id,e.event)}/></div>)}
      </div>)}
    </div>
  }
  return <div className="stack">
    <h3><Copy en="Where to start">本季度从哪里开始？</Copy></h3>
    <div className="box stack tight">
      <b>{text('CTO/VP · 工程总表','CTO/VP · Engineering master')}</b>
      <p>{text('新建季度后，进入「制定 OKR」。可以直接分组填写多个目标，也可以批量导入，核对草稿后一次发布。指定主责团队后自动进入团队页，未分配的由 TL 承接。','After creating the quarter, open "Plan OKRs". Enter several objectives at once or import them in bulk, check the draft, then publish everything together. A KR with a lead team appears on that team\'s page. Team leads claim the unassigned ones.')}</p>
      <button className="link" onClick={()=>open('period')}><Copy en="Switch quarter">切换季度</Copy> <ArrowRight size={14}/></button>
    </div>
    <div className="box stack tight">
      <b>{text('团队 TL · 团队 OKR','Team lead · Team OKRs')}</b>
      <p>{text('同一交付直接承接，独立交付可关联总表。团队有自己的目标时，点「制定 OKR」直接填写即可。','If your team makes the same delivery, claim the KR. A separate delivery can be linked to the master. For your team\'s own objectives, select "Plan OKRs" and enter them.')}</p>
      <button className="link" onClick={()=>go('team')}><Copy en="Team page">查看团队</Copy> <ArrowRight size={14}/></button>
    </div>
    <div className="box stack tight">
      <b>{text('成员 · 我的行动','Member · My actions')}</b>
      <p>{text('团队已分给你的 KR 直接更新。自己的成果点「新增个人 OKR」，可以直接写或批量导入，优先对齐本组目标，也可以对齐总表、其他团队或同事的 KR。个人进展单独记录，不影响团队完成度。','Update the KRs your team has assigned to you. For your own results, select "New personal OKR", then write them or import them in bulk. Align them with your team first. The master, other teams and colleagues are available too. Personal progress is recorded separately and does not affect team completion.')}</p>
      <button className="link" onClick={()=>go('my')}><Copy en="My actions">查看我的行动</Copy> <ArrowRight size={14}/></button>
    </div>
    <p>{text('所有 KR 按月更新。交付验收后，在 KR 详情点击「确认验收完成」，次月起免更新。仅填写 100% 不会停止月更。未解决的风险和待决策事项会持续保留。','Every KR is updated monthly. Once a delivery is accepted, select "Accept delivery" in the KR details and no update is due from the next month. Entering 100% does not stop monthly updates. Open risks and decisions stay until they are resolved.')}</p>
    <p>{text('按月份填写实际结果，单条或批量提交均可。草稿不计入更新数，确认无变化或填入 0% 都算已更新。完成度另看验收标准。','Enter the actual result for each month, one KR at a time or in bulk. Drafts do not count as updated. Confirming no change or entering 0% does. Completion is judged against the acceptance criteria.')}</p>
    <p className="hint">{text('新季度计划发布后，由 CTO/VP 或管理员在工程总表点击「开始执行」。','After the plan for a new quarter is published, the CTO, a VP or an administrator selects "Start quarter" on the Engineering page.')}</p>
    <div className="row"><button hidden={!currentWorkspace().simulated} className="btn" onClick={()=>open('identity')}><Copy en="Switch role">切换模拟身份</Copy></button>
    {period==='2027-q1'&&<button className="btn" onClick={()=>open('source')}><FileText/>{text('查看 Q1 原文','View Q1 source')}</button>}</div>
  </div>
}
function PreviousIssues(){
  const {priorIssues,follow,monthLabel,calendarMonth}=useApp()
  const {english,text,say}=useWords()
  return <div className="stack">
    <p className="muted"><Copy en="Open issues only. They do not add to the current reporting workload.">仅跟进未解决的事项，不增加本季度的更新任务。</Copy></p>
    {!priorIssues.length&&<p><Copy en="No open issues from past quarters.">往季事项已全部解决。</Copy></p>}
    {priorIssues.map(({key,g,issue,period,mayResolve})=><div className="option" key={key}>
      <div><b>{say(g.title)}</b><p>{periodName(period)} · {monthLabel(3*(Number(period.at(-1))-1)+issue.month-calendarMonth(0))} · {g.owner}</p><p>{kindName(issue.kind,english)} · {say(issue.text)}</p></div>
      {mayResolve&&<button className="link" onClick={()=>{
        if(window.confirm(text('确认已解决这条'+kindLabel(issue.kind)+'？',issue.kind==='risk'?'Mark this risk as resolved?':'Mark this decision as resolved?')+'\n'+say(issue.text)))follow(g,'prior',key)
      }}><Copy en="Resolve">确认解决</Copy></button>}
    </div>)}
  </div>
}
function Meeting(){
  const {scopeRows:list,teams,month,openGoal,monthLabel}=useApp()
  const words=useWords(), {english,text,say,original}=words
  const missing=list.filter(due)
  const decisions=list.filter(g=>g.decision)
  const risk=list.filter(g=>g.risk&&!g.decision)
  const carry=list.filter(g=>g.review&&!attention(g))
  const rest=missing.filter(g=>!watch(g))
  const ok=list.filter(g=>filed(g)&&!attention(g))
  const groups=[['待决策',decisions,'Decision needed'],['待复核',carry,'Needs review'],['有风险',risk,'At risk'],['待更新',rest,'Pending'],['已更新',ok,'Updated']]
  return <div className="meeting stack">
    <div className="meeting-info"><strong><Copy en="Updated this month">本月已更新</Copy> {count(list,english)}</strong><span>{text('本月报告 · 只读','This month · Read-only')}</span>
    {!total(list)&&!!list.length?<b>{text('尚未评估，'+list.length+' 项待更新','Not assessed yet, '+plural(list.length,'KR')+' pending')}</b>:<span>{text(decisions.length+' 项需决策　'+risk.length+' 项其他风险　'+missing.length+' 项待更新','Decision needed: '+decisions.length+'　Other risks: '+risk.length+'　Pending: '+missing.length)}</span>}</div>
    {!list.length&&<div className="empty">{text('当前筛选无对应结果，关闭后可以调整范围。','No results match the current filters. Close this view to change the scope.')}</div>}
    {groups.map(([title,items,titleEn])=>items.length?<details key={title} open={title!=='已更新'||ok.length===list.length}>
      <summary>{text(title,titleEn)}　{text(items.length+' 项',items.length)}</summary>
      {items.map(g=>{
        const report=g.report||g.previous
        return <button className="meet-row" key={g.id} onClick={()=>openGoal(g.id)}>
          <span><b>{say(g.title)}</b><small>{unitLabel(teams,scopeTeam(g),english)} · {g.owner}</small></span>
          <span title={original(report?.actual)}>{g.review?text('口径变化，请复核旧值 · ','Criteria changed, review the earlier result · '):!g.report&&report?monthLabel(report.month)+' · ':''}{say(report?.actual)||text('尚未提交','Not submitted yet')}{report?.pct!=null?' · '+report.pct+'%':''}
            {g.decision&&<small className="decision">{text('待决策','Decision needed')} · {openText(g,'decision',words)}</small>}
            {g.risk&&<small className="decision">{text('风险','Risk')} · {openText(g,'risk',words)}</small>}
          </span><ChevronRight size={15}/>
        </button>})}
    </details>:null)}
  </div>
}
export function Overlay(){
  const ctx=useApp()
  const {modal,close,all,month,teams,people,rows,change,openGoal,transfer,team,manager,actor,chooseTeam,scopeTitle}=ctx
  const {text}=useWords()
  const {kind,id}=modal
  const g=byId(all,id)
  const labels={recent:'本月有改动的 KR',teamReview:'团队发布情况',held:'只读草稿',prior:'往季未解决事项',period:'季度总表',personal:'新增个人 OKR',overview:'团队执行情况',feedback:'本地反馈',person:modal.person||'成员',identity:'切换模拟身份',guide:'使用指南',detail:'关键结果详情',log:'变更历史',place:g?.home==='eng'?'下放至团队':'移出总表',assign:'确认归属',source:'2027 Q1 英文原文',moved:'下放至团队',new:'新增 OKR',edit:'编辑 OKR',transfer:'主责交接',pick:'从总表承接',claim:'确认团队承接',batch:'批量更新',meeting:'月会视图',quick:ctx.monthLabel(month)+'进展',drafts:'进展草稿'}
  if(ctx.english)Object.assign(labels,{recent:'KRs changed this month',teamReview:'Team publishing',held:'Read-only draft',prior:'Open issues from past quarters',period:'Quarterly master',personal:'New personal OKR',overview:'Team progress',feedback:'Local feedback',person:modal.person||'Member',identity:'Switch role',guide:'How to use OKRs',detail:'Key result',log:'Change history',place:g?.home==='eng'?'Move to team':'Remove from master',assign:'Assign team',source:'2027 Q1 source text',moved:'Moved to teams',new:'Plan OKRs',edit:'Edit OKR',transfer:'Hand over',pick:'Claim from master',claim:'Claim for team',batch:'Bulk update',meeting:'Monthly review',quick:ctx.monthLabel(month)+' progress',drafts:'Monthly drafts'})
  const wide=['overview','batch','meeting','drafts'].includes(kind)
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
      <div className="drawer-top"><div><h2>{labels[kind]}</h2>{wide&&<p className="muted">{kind==='overview'?text('工程总表与团队 OKR · 按主责统计','Engineering master and team OKRs · Counted by lead team'):kind==='drafts'?actor+text(' · 当前月份所有范围',' · Everything this month'):kind==='batch'?scopedBatch(ctx).scopeTitle:scopeTitle}</p>}</div>
        <div className="row">{wide&&<MonthPicker/>}<button className="icon" aria-label={ctx.english?"Close":"关闭"} onClick={close}><X size={19}/></button></div></div>
      <div className="drawer-body" key={month}>
        {['quick','batch','drafts'].includes(kind)?<Monthly ctx={kind==='batch'?scopedBatch(ctx):ctx} quickId={kind==='quick'?id:undefined}/>:
          kind==='period'?<Quarter ctx={ctx}/>:kind==='meeting'?<Meeting/>:kind==='overview'?<Overview/>:
          kind==='identity'?<Identity ctx={ctx}/>:kind==='feedback'?<Feedback/>:
          kind==='person'?<Person name={modal.person}/>:kind==='recent'?<Recent/>:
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
      const role=english&&a==='管理视角'?'Admin view':a
      if(!(a+' '+role+' '+unit+' '+(alt||'')).toLowerCase().includes(q.trim().toLowerCase()))return null
      return <button className="option" key={a} data-actor={a} onClick={()=>switchActor(a)}>
        <span><b>{role}</b>{alt&&alt!==a?' · '+alt:''}{unit==='Engineering'?(ctx.db.orgRevision?'':english?' · Engineering lead':' · 工程负责人'):unit?' · '+unit+(english?' team lead':' TL'):''}</span>
        {actor===a?<CheckCircle2 size={17}/>:<ChevronRight size={16}/>}
      </button>
    })}
  </div>
}
function Feedback(){
  const {close,notify}=useApp()
  const {text}=useWords()
  const key='okr.lab.feedback'
  const [value,setValue]=useState(()=>{try{return localStorage.getItem(key)||''}catch{return ''}})
  return <div className="stack"><p>{text('意见仅保存到当前浏览器，不会发送给任何人。','Your feedback is saved in this browser only. It is not sent to anyone.')}</p>
    <textarea rows={6} aria-label={text('本地反馈','Local feedback')} value={value} onChange={e=>setValue(e.target.value)}/>
    <button className="btn primary" onClick={()=>{try{localStorage.setItem(key,value);notify(text('反馈已保存在本地','Feedback saved in this browser'));close()}catch{notify(text('无法写入浏览器存储','Could not write to browser storage'),true)}}}>{text('保存到本地','Save in this browser')}</button></div>
}
