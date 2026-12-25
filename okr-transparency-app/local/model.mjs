import {resolveAlignment} from './alignment.mjs'
import {directEngineering, engineeringRoster, isSoftware} from './team-structure.mjs'

export const storageKey='unitx.local.v0101.unified.v1'
export const initialPeriod='2027-q2'
export const periodKey=id=>storageKey+'.quarter.'+id
export const planKey=(db,unit,actor,personal)=>[periodKey(db.period),'plan',db.generation||0,personal?'personal':'unit',unit,actor].join('.')
export const periodName=id=>id.toUpperCase().replace('-',' ')
export const admin='管理视角'
export const months=[1,2,3]
export const clean=list=>[...new Set(list.filter(Boolean))]
export const byId=(items,id)=>items.find(i=>i.id===id)
// Shown to the person as written. Any other error is reported as a generic failure.
export function fail(message,code){throw Object.assign(Error(message),{name:'WorkflowError',...(code?{code}:{})})}
const day=86400000
// Both offices share one reporting calendar, so a month never differs by browser.
function monthOf(period,time){
  const [year,quarter]=period.split('-q').map(Number)
  const today=new Date(time+8*3600000)
  return Math.min(3,Math.max(1,(today.getUTCFullYear()-year)*12+today.getUTCMonth()-3*(quarter-1)+1))
}
export const currentMonth=(period,now=Date.now())=>monthOf(period,now)
/** The month a quarter is in. Whoever leads a team or owns a KR in it decides, whatever is entered for later months. */
export const presentMonth=db=>!db.period||db.archive||db.stage==='locked'?3:db.stage==='setting'?1:currentMonth(db.period)
// Results are written at month end or in the first days of the next month.
export const reportingMonth=(period,now=Date.now())=>monthOf(period,now-10*day)
/** False while the quarter's first month has only just begun, when nothing can be late yet. */
export function reportsExpected(period,now=Date.now()){
  const [year,quarter]=period.split('-q').map(Number)
  return now-10*day>=Date.UTC(year,3*(quarter-1),1)-8*3600000
}
const legacyIssue=(r,kind)=>({id:[r.id,r.month,r.version,kind].join(':'),kind,text:r[kind].trim(),month:r.month,by:r.by})
// A backfill of the same issue must use the ID that later resolutions already reference.
export function laterIssue(db,id,month,kind,text){
  const match=i=>i.kind===kind&&i.text===text
  for(const n of months){
    if(n<=month)continue
    const report=db.reports.find(r=>!r.tracked&&r.id===id&&r.month===n&&r[kind]?.trim()===text)
    if(report)return legacyIssue(report,kind)
    const issue=db.events.filter(e=>e.month===n&&e.follow?.id===id).flatMap(e=>e.follow.add||[]).find(match)
    if(issue)return issue
  }
}
// The reports and events of each KR, in their order. Searching the whole quarter for every single one takes long with many KRs.
function historyOf(db,changes){
  const found=new Map()
  const of=id=>{
    if(!found.has(id))found.set(id,{reports:[],changes:[]})
    return found.get(id)
  }
  for(const r of db.reports)of(r.id).reports.push(r)
  for(const e of changes)for(const id of new Set([...(e.changes||[]).map(x=>x.id),e.follow?.id]))of(id).changes.push(e)
  return of
}
// Preserve old local reports: missing text has never been explicit confirmation of closure.
function followState({reports,changes},g,month,criteriaKey){
  const open=new Map()
  const canonical=new Map()
  let accepted=null
  const add=item=>{
    if(canonical.has(item.id))return
    const same=[...open.values()].find(i=>i.kind===item.kind&&i.text===item.text)
    canonical.set(item.id,same?.id||item.id)
    if(!same)open.set(item.id,item)
  }
  for(const n of months){
    if(n>month)break
    for(const r of reports){
      if(r.month!==n||r.tracked)continue
      for(const kind of ['risk','decision'])if(r[kind]?.trim())add(legacyIssue(r,kind))
    }
    for(const e of changes){
      if(e.month!==n)continue
      if(e.changes?.some(x=>x.id===g.id&&(x.criteriaRevision&&x.criteriaRevision!==accepted?.criteriaKey||x.cadence==='monthly')))accepted=null
      if(e.follow?.id!==g.id)continue
      for(const id of e.follow.close||[])open.delete(canonical.get(id)||id)
      for(const issue of e.follow.add||[])add(issue)
      if(e.follow.accepted!==undefined)accepted=e.follow.accepted
    }
  }
  const issues=[...open.values()].sort((a,b)=>Number(b.kind==='decision')-Number(a.kind==='decision'))
  const risks=issues.filter(i=>i.kind==='risk'), decisions=issues.filter(i=>i.kind==='decision')
  if(accepted?.criteriaKey!==criteriaKey)accepted=null
  const exempt=!!accepted&&accepted.month<month
  return {issues,cadence:'monthly',accepted,exempt,
    risk:risks.map(i=>i.text).join('；'),riskMonth:risks[0]?.month,
    decision:decisions.map(i=>i.text).join('；'),decisionMonth:decisions[0]?.month,
    followKey:JSON.stringify([g.cadence||'monthly',accepted?.at,...issues.map(i=>i.id)])}
}
/** Teams and KRs as planned for a month, without reports, scores and open issues. */
export function planAt(db,month){
  const teams=(db.startTeams||[]).map(x=>({...x}))
  const plans=[]
  const objectiveTargets=new Map()
  const changes=db.events.filter(e=>e.month<=month).sort((a,b)=>a.month-b.month)
  for (const e of changes){
    for(const link of e.objectiveLinks||[])objectiveTargets.set(link.objectiveId,link.target)
    const joining=[]
    for(const [target,list] of [[teams,e.teams],[plans,e.changes]]) for(const diff of list||[]){
      const current=byId(target,diff.id)
      const before=current&&target===teams?[current.lead,...(current.members||[])]:[]
      if(current) Object.assign(current,diff)
      else target.push({...diff})
      if(target===teams&&current?.mergedInto&&current.membersMoved){
        joining.push([current.id,[current.lead,...(current.members||[])].filter(n=>diff.mergedInto||!before.includes(n))])
      }
    }
    // People move with their team when it merges, and so does anyone who joins it afterwards.
    // Later changes to the receiving team still decide, so a merged member can move on.
    for(const [id,names] of joining){
      const target=byId(teams,destination(id))
      target.members=clean([...(target.members||[]),...names]).filter(n=>n!==target.lead)
    }
  }
  function destination(id){
    const seen=new Set()
    let node=byId(teams,id)
    while(node?.mergedInto){
      if(seen.has(node.id))fail('团队不能循环合并')
      seen.add(node.id)
      node=byId(teams,node.mergedInto)
      if(!node)fail('找不到合并后的团队')
    }
    return node?.id||id
  }
  // Merges from before `membersMoved` have no date for their members, so derive the roster for them.
  for(const team of teams)if(team.mergedInto&&!team.membersMoved){
    const target=byId(teams,destination(team.id))
    target.members=clean([...(target.members||[]),team.lead,...(team.members||[])]).filter(n=>n!==target.lead)
  }
  for(const item of plans){
    if(item.personal)Object.assign(item,resolveAlignment(item,objectiveTargets.get(item.objectiveId)))
    item.team=destination(item.team)
    item.home=destination(item.home)
    if(item.suggest)item.suggest=destination(item.suggest)
  }
  for(const team of teams)team.parent=destination(team.parent)
  if (directEngineering(db.period)) {
    const retired = new Set(teams.filter(t=>isSoftware(t.name)).map(t=>t.id))
    const orgTeams = engineeringRoster(teams)
    // Keep a master KR in the unassigned pool until its actual team claims it.
    const visible = plans.filter(g=>g.master || !retired.has(g.team))
    for (const g of visible) {
      if (retired.has(g.team)) Object.assign(g,{team:'eng',awaiting:true})
      if (retired.has(g.home)) g.home='eng'
      if (retired.has(g.suggest)) g.suggest=''
    }
    return {teams:orgTeams.filter(t=>!t.mergedInto&&!t.retired),orgTeams,plans:visible,changes}
  }
  return {teams:teams.filter(t=>!t.mergedInto),orgTeams:teams,plans,changes}
}
export function project(db,month,privateOwner){
  const current=planAt(db,month)
  const {teams,plans,changes}=current
  // Who answers for a KR today. A handover entered for a later month takes nothing away before then.
  const today=presentMonth(db), until=Math.max(month,today), latest=until===month?current:planAt(db,until)
  const latestPlans=new Map(latest.plans.map(g=>[g.id,g]))
  const latestDirectors=teamMembers(latest,'eng')
  const history=historyOf(db,changes)
  const rows=plans.map(g=>{
    const last=latestPlans.get(g.id)
    const latestLead=byId(latest.teams,last.team)?.lead
    const latestOwner=last.mode==='lead'?(needsTeam(last)?'':latestLead):last.owner
    const own=history(g.id)
    const report=own.reports.findLast(u=>u.month===month)
    const previous=[...months].reverse().filter(m=>m<month).map(m=>own.reports.findLast(u=>u.month===m)).find(Boolean)
    const criteriaKey=g.criteriaRevision||(g.criterion||g.title).trim()
    const review=!!report&&report.criteriaKey!==criteriaKey
    const state=followState(own,g,month,criteriaKey)
    const canReuse=!state.accepted&&!report&&!!previous&&previous.month===month-1&&previous.criteriaKey===criteriaKey
    const result=state.accepted||report||previous
    const finalScore=result?.criteriaKey===criteriaKey?result.pct:null
    return {...g,...state,stage:db.stage,archived:!!db.archive,...(month>today&&db.stage==='active'?{startsLater:true}:{}),last:result,finalScore,owner:g.mode==='lead'?(needsTeam(g)?'':byId(teams,g.team)?.lead||''):g.owner,report,previous,criteriaKey,review,canReuse,
      latestOwner,latestLead,latestTeam:last.team,latestDirectors}
  })
  const active=rows.filter(g=>!g.candidate&&g.team!=='pending')
  const people=clean([...(db.people||[]),...teams.map(t=>t.lead),...rows.flatMap(g=>[g.owner,...g.editors]),...changes.flatMap(e=>e.people||[])])
  const latestMonth=Math.max(1,...latest.changes.filter(e=>!e.personal||e.by===privateOwner).map(e=>e.month),
    ...db.reports.filter(r=>!latestPlans.get(r.id)?.personal||r.owner===privateOwner).map(r=>r.month))
  return {teams,orgTeams:current.orgTeams,latestMonth,rows:active.filter(g=>!g.personal),personalRows:active.filter(g=>g.personal),all:rows,people,candidates:rows.filter(g=>g.candidate&&!rows.some(r=>r.sharedFrom===g.id))}
}
/**
 * Today's plan with the progress of an earlier month that is still being written up.
 * People and teams come from `now`. What was filed, and by whom it was due, comes from `then`.
 */
export function withReportsOf(now,then,month){
  const before=new Map(then.all.map(g=>[g.id,g]))
  const rows=new Map(now.all.map(g=>{
    const old=before.get(g.id)
    // New since then, or taken on since then: its first report is for the current month.
    if(!old||old.candidate||old.team==='pending'||needsTeam(old)||old.terminated&&!g.terminated)return [g.id,{...g,startsLater:true}]
    return [g.id,{...g,reportMonth:month,report:old.report,previous:old.previous,review:old.review,exempt:old.exempt,
      canReuse:false,reporter:old.owner,reporters:old.editors}]
  }))
  const shown=list=>list.map(g=>rows.get(g.id))
  return {...now,rows:shown(now.rows),personalRows:shown(now.personalRows),all:shown(now.all),candidates:shown(now.candidates)}
}
/** KRs that name this one as what they support. They are followed next to it and never add to its score. */
export const supporters=(rows,id)=>rows.filter(g=>!g.terminated&&g.supports.includes(id))
/** Who owes the report of the month on show. Someone who has just handed the KR over still does. */
export const reporterOf=g=>g.reporter??g.owner
export function teamMembers({teams},unit){
  const team=byId(teams,unit)
  return team?clean([team.lead,...(team.members||[])]):[]
}
export function memberTeams(view,actor){
  return view.teams.filter(t=>t.id!=='eng' && (teamMembers(view,t.id).includes(actor) ||
    view.personalRows.some(g=>g.team===t.id&&g.owner===actor)))
}

export function newQuarter(period,source,by){
  const base=project(source,3)
  const startTeams=directEngineering(period)?engineeringRoster(base.teams):base.teams
  return {period,stage:'setting',startTeams,people:base.people,orgRevision:source.orgRevision,names:source.names,rev:0,reports:[],
    events:[{label:'创建 '+periodName(period)+' 工程总表',by,month:1,at:Date.now(),changes:[],affected:[]}]}
}
const figures=text=>(text||'').match(/\d+(?:[.,]\d+)*/g)?.join(' ')||''
/** Whether the wording of a KR was touched at all, and whether its figures were. New figures usually mean a new target. */
export const rewords=(prev,next)=>['title','criterion'].some(k=>next[k]!==undefined&&normalize(prev[k])!==normalize(next[k]))
export const retargets=(prev,next)=>['title','criterion'].some(k=>next[k]!==undefined&&figures(prev[k])!==figures(next[k]))
const takesReports=g=>!g.startsLater&&!needsTeam(g)&&!g.terminated&&!!g.owner&&!g.archived&&['active','closing'].includes(g.stage)
/** This person's own reporting work: what they own or contribute to. */
export function canWrite(g,actor){return takesReports(g)&&(reporterOf(g)===actor||(!g.personal&&(actor===admin||(g.reporters??g.editors).includes(actor))))}
/** Who may file, including on someone's behalf. Task lists stay with canWrite so that nobody inherits a whole team's to-dos. */
export function canFill(g,actor,power={}){
  return canWrite(g,actor)||takesReports(g)&&(!!power.admin||!g.personal&&(g.latestLead===actor||!!power.director&&!!g.master))
}
export function planOwner(g){return g.owner||(needsTeam(g)?g.sourceOwner:'')||''}
export function needsTeam(g){return g.master&&g.team==='eng'&&(g.awaiting||!!g.suggest&&g.suggest!=='eng')}
export const required=g=>!g.archived && !g.startsLater && g.stage!=='setting' && !needsTeam(g) && !g.exempt && !g.terminated
export const filed=g=>required(g)&&!!g.report&&!g.review
export const due=g=>g.stage!=='locked'&&required(g)&&!filed(g)
export const attention=g=>!!(g.risk||g.decision)
export const watch=g=>Boolean(g.review||attention(g))
const planFields=['title','criterion','group','boardGroup','objectiveId','team','home','latestTeam','latestLead','mode','owner','editors','supports','terminated','suggest','awaiting','master','weight','objectiveTarget','overrideTarget']
// What a form was opened on. Progress reports and changes to other KRs or teams leave it as it was.
export function basisOf(data,kind,id){
  const view=project(data,3)
  const g=id&&byId(view.all,id)
  return g?JSON.stringify(planFields.map(k=>g[k]??null)):''
}
export const scopeTeam=g=>needsTeam(g)?'waiting':g.team
export const leads=(teams,actor,unit)=>!!unit&&byId(teams,unit)?.lead===actor&&unit!=='eng'
const shownFields=['group','title','criterion','team','owner','editors','weight','supports','overrideTarget']
const nothing=v=>v===undefined||v===''||Array.isArray(v)&&!v.length||v?.kind==='none'?null:v
// KRs that join an objective of the same name keep everything people see, so it is no news to anyone.
export const joinLabel='同名目标归并'
/** What the changes to a KR did, by event, worked out from the history: the fields with their values before and after. */
export function changesOf(db,id){
  const events=[...db.events].sort((a,b)=>a.month-b.month), result=new Map(), goals=new Map()
  // A KR keeps the team it was written in when that team is merged. Its new team is no change to the KR.
  const merges=[{month:0,teams:db.startTeams||[]},...events].flatMap(e=>(e.teams||[]).filter(t=>t.mergedInto).map(t=>({id:t.id,into:t.mergedInto,month:e.month})))
  const teamAt=(unit,month)=>{
    for(let n=0,merge;n<9&&(merge=merges.find(x=>x.id===unit&&x.month<=month));n++)unit=merge.into
    return unit
  }
  const read=(state,month)=>Object.fromEntries(shownFields.map(field=>[field,nothing(field==='owner'?state.mode==='person'?state.owner:'':
    field==='team'?state.team==='eng'&&state.awaiting?'':teamAt(state.team,month):
    field==='overrideTarget'?state.overrideTarget??(state.personal?goals.get(state.objectiveId):null):state[field])]))
  let state=null
  for(const e of events){
    const diff=e.changes?.find(x=>x.id===id)
    if(!diff&&!(state&&e.objectiveLinks?.length)){
      for(const link of e.objectiveLinks||[])goals.set(link.objectiveId,link.target)
      continue
    }
    const before=state&&read(state,e.month)
    for(const link of e.objectiveLinks||[])goals.set(link.objectiveId,link.target)
    state={...state,...diff}
    if(e.derived&&e.label===joinLabel)continue
    const after=read(state,e.month)
    const fields=before&&shownFields.filter(f=>JSON.stringify(before[f])!==JSON.stringify(after[f])).map(field=>({field,from:before[field],to:after[field]}))
    if(diff||fields.length)result.set(e,fields)
  }
  return result
}
/** KRs on the list that someone else changed since then, latest first. New KRs and pure renaming of an objective do not count. */
export function changedSince(db,ids,actor,since){
  return clean(ids).flatMap(id=>{
    const events=[...changesOf(db,id)].filter(([e,fields])=>fields&&e.by!==actor&&e.at>=since&&
      (fields.some(x=>x.field!=='group')||Object.hasOwn(e.changes?.find(x=>x.id===id)||{},'terminated'))).map(([e])=>e)
    return events.length?[{id,events,at:Math.max(...events.map(e=>e.at))}]:[]
  }).sort((a,b)=>b.at-a.at)
}
/** The running month began then in the quarter's calendar, or the quarter was started later. */
export function monthStart(db){
  const [year,quarter]=db.period.split('-q').map(Number)
  const started=db.events.findLast(e=>e.label==='季度状态 · 进行中')?.at||0
  return Math.max(started,Date.UTC(year,3*(quarter-1)+presentMonth(db)-1,1)-8*3600000)
}
// Keep numeric separators so a revised target such as 3.5% cannot match 35%.
export const normalize=s=>(s||'').toLowerCase().replace(/[\s。；：;:]|[.，,](?!\d)/gu,'')
export function canConfirm(g,teams,actor,power={}){
  if(g.archived||!['active','closing'].includes(g.stage))return false
  if(power.admin)return true
  // Someone who handed it over still files their months, but no longer closes it for the new owner.
  if(g.personal)return g.owner===actor&&g.latestOwner===actor
  if(actor===admin)return true
  // Editing the historical facts does not grant authority over a successor's tasks.
  const then=g.owner===actor||leads(teams,actor,g.team)||teamMembers({teams},'eng').includes(actor)
  return then&&(!!power.director||[g.latestOwner,g.latestLead,...g.latestDirectors].includes(actor))
}
export const kindLabel=kind=>kind==='risk'?'风险':'待决策'
function recordFollow(db,g,month,by,follow,label){
  db.events.push({label:g.title+' · '+label,by,month,at:Date.now(),personal:!!g.personal,
    changes:[],affected:[g.id],follow:{id:g.id,...follow}})
}
export const acceptanceConflict=pct=>pct!==''&&pct!=null&&Number(pct)<100
const acceptedRecord=(g,r,month,by,note)=>({month,by,at:Date.now(),criteriaKey:g.criteriaKey,actual:r.actual,pct:r.pct,
  acceptNote:acceptanceConflict(r.pct)?note.trim():''})
const acceptanceLabel=r=>r.acceptNote?'已确认验收 · '+r.pct+'% · 例外原因：'+r.acceptNote:'已确认验收'
export function confirmChange(db,month,id,actor,action,issueId,acceptNote='',power={}){
  const {teams,rows,personalRows}=project(db,month)
  const g=byId(rows,id)||byId(personalRows,id)
  if(!g||!canConfirm(g,teams,actor,power)||g.terminated&&action!=='resolve')return false
  if(action==='resolve'){
    const item=byId(g.issues,issueId)
    if(!item)return false
    recordFollow(db,g,month,actor,{close:[issueId]},kindLabel(item.kind)+'已解决 · '+item.text)
  }else if(action==='accept'){
    if(g.terminated||g.accepted||!filed(g)||db.reports.some(r=>r.id===id&&r.month>month))return false
    if(acceptanceConflict(g.report.pct)&&!acceptNote?.trim())return false
    const accepted=acceptedRecord(g,g.report,month,actor,acceptNote)
    recordFollow(db,g,month,actor,{accepted},acceptanceLabel(accepted))
  }else if(action==='reopen'&&g.accepted){
    recordFollow(db,g,month,actor,{accepted:null},'已恢复月度更新')
  }else return false
  return true
}
export function saveReports(db,month,items,actor,power={}){
  const result={ok:[],errors:{}}
  const {teams,rows,personalRows}=project(db,month)
  for(const item of items){
    const {id,same,version}=item, g=byId(rows,id)||byId(personalRows,id)
    if(!g||!canFill(g,actor,power)){result.errors[id]='责任已调整，请重新核对';continue}
    if((g.report?.version||0)!==version){result.errors[id]='此行已被更新，请核对最新内容';continue}
    if(g.criteriaKey!==item.criteriaKey){result.errors[id]='验收口径有变化，请核对后再提交';continue}
    if(g.accepted){result.errors[id]='该项已验收，请先恢复月度更新';continue}
    if(item.followKey!==undefined&&item.followKey!==g.followKey){result.errors[id]='跟进事项或验收状态已变化，请重新核对。';continue}
    const close=item.resolved||[]
    if((close.length||item.accept)&&!canConfirm(g,teams,actor,power)){result.errors[id]='当前身份不能确认解决或验收';continue}
    if(close.some(key=>!byId(g.issues,key))){result.errors[id]='跟进事项有变化，请重新核对';continue}
    if(item.accept&&db.reports.some(r=>r.id===id&&r.month>month)){result.errors[id]='请在最新进展月确认验收';continue}
    const actual=item.actual?.trim()
    const pct=item.pct??null
    if(same&&(!g.canReuse||g.previous.version!==item.sourceVersion||actual!==g.previous.actual||pct!==g.previous.pct)){
      result.errors[id]='上月结果已变更，请重新核对后再沿用';continue
    }
    if(!actual||(pct!==null&&(!Number.isFinite(pct)||pct<0||pct>100))){result.errors[id]='请核对实际值和百分比';continue}
    if([actual,item.risk,item.decision].some(v=>v?.length>2000)){result.errors[id]='单项内容请控制在 2000 字以内';continue}
    if(item.accept&&acceptanceConflict(pct)&&!item.acceptNote?.trim()){result.errors[id]='完成度低于 100%，请说明验收例外原因';continue}
    const retained=g.issues.filter(i=>!close.includes(i.id))
    const add=[]
    for(const kind of ['risk','decision']){
      const text=item[kind]?.trim()
      if(!text||retained.some(i=>i.kind===kind&&i.text===text))continue
      const same=laterIssue(db,id,month,kind,text)
      add.push({id:same?.id||crypto.randomUUID(),kind,text,month,by:actor})
    }
    const body=kind=>[...retained,...add].filter(i=>i.kind===kind).map(i=>i.text).join('；')
    const report={id,actual,pct,month,risk:body('risk'),decision:body('decision'),tracked:true,same:!!same,version:version+1,
      criteriaKey:g.criteriaKey,sourceVersion:same?item.sourceVersion:null,by:actor,owner:g.owner,team:byId(teams,g.team).name,at:Date.now()}
    db.reports.push(report)
    if(add.length||close.length||item.accept){
      const follow={add,close}
      const labels=[...add.map(i=>'新增'+kindLabel(i.kind)+' · '+i.text),...close.map(key=>{
        const i=byId(g.issues,key)
        return kindLabel(i.kind)+'已解决 · '+i.text
      })]
      if(item.accept){follow.accepted=acceptedRecord(g,report,month,actor,item.acceptNote);labels.push(acceptanceLabel(follow.accepted))}
      recordFollow(db,g,month,actor,follow,labels.join(' / '))
    }
    result.ok.push(id)
  }
  return result
}
export function validate(db){
  if(db.archive)fail('历史快照只读')
  for(const m of months){
    const {rows:shared,personalRows,teams}=project(db,m)
    const rows=[...shared,...personalRows]
    for(const g of personalRows){
      if(g.master||g.mode!=='person'||g.editors.length||g.supports.some(id=>!byId(rows,id)))fail('对齐的 KR 不在本季度，请重新选择')
    }
    for(const items of [teams,rows]){
      const seen=new Set()
      function visit(node,path){
        if(node&&path.has(node.id))fail('「'+(node.title||node.name)+'」会形成互相对齐的循环，请换一个对齐项')
        if(!node)fail('调整后出现无效引用，请检查 '+(3*(Number(db.period.at(-1))-1)+m)+' 月的关系')
        if(seen.has(node.id))return
        const parents=items===teams?[node.parent].filter(Boolean):node.supports
        for(const key of parents)visit(byId(items,key),new Set([...path,node.id]))
        seen.add(node.id)
      }
      items.forEach(node=>visit(node,new Set()))
    }
    if(rows.some(g=>!byId(teams,g.team)||(!g.owner&&!needsTeam(g))))fail('请补全主责团队及负责人')
    if(teams.some(t=>t.lead===admin)||rows.some(g=>g.owner===admin))fail('请用真实姓名或演示姓名，不可使用管理视角作为姓名')
    if(clean(teams.map(t=>t.name.toLowerCase())).length!==teams.length)fail('已有同名团队')
  }
}
