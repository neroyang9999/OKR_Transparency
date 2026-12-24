import {bindAccounts,initialRoster,personKey} from "./accounts.mjs"
import {directEngineering,isSoftware} from "./team-structure.mjs"
import {organizationForQuarter} from "@/lib/team-organization"
import {snapshotDir} from "@/lib/engineering/preview"
import {workspaceEnabled} from "@/lib/quarter-access"
import {alignmentTargets,sameTarget,validTarget} from './alignment.mjs'
import {buildCalendar} from './calendar.mjs'
import {importQ1Master,q1Period} from './q1-master.mjs'
import {packQuarter,packedNotice,sizeWarning,unpackQuarter} from './quarter-storage.mjs'
import {documentIdFromParts} from '@/lib/storage/document-ids'
import {readFirestoreDocument,readFirestoreDocumentWithMetadata,commitFirestoreDocuments,FirestorePreconditionError,queryFirestoreCollection} from "@/lib/storage/firestore"
import {appendAdminEvent,readAdminConfig,prepareAdminConfigWrite} from "@/lib/admin/config"
import {landingPeriodId,periodStageLabel,settleEarlierPeriods} from "@/lib/period-stages"
import {localRuntime} from "@/lib/local-runtime"
import {DatabaseSync} from 'node:sqlite'
import {randomUUID,createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {admin,byId,clean,normalize,project,newQuarter,needsTeam,saveReports,canConfirm,confirmChange,validate,teamMembers,currentMonth,reportingMonth,reportsExpected,due,fail,rewords,retargets} from './model.mjs'

const simulated=localRuntime()
if(!workspaceEnabled())throw Error('Quarter workspace is unavailable')
const base=join(process.cwd(),'db')
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex')
const readFile=f=>JSON.parse(readFileSync(join(base,f),'utf8'))
const directory=simulated?readFile('online-org.json'):{people:{},groups:[]}
const legacy=simulated?new DatabaseSync(join(base,'legacy.sqlite'),{readOnly:true}):null
const original=path=>{
  const x=legacy.prepare('SELECT raw,digest FROM originals WHERE path=?').get(path)
  const value=JSON.parse(x.raw)
  if(hash(value)!==x.digest)throw Error('历史快照校验失败')
  return value
}
const originalUsers=simulated?original('roster').users:[]
const names=Object.keys(directory.people)
const roster=new Map(originalUsers.map(u=>[u.email.toLowerCase(),names.find(n=>[directory.people[n],n].some(x=>x.toLowerCase()===u.displayName.toLowerCase()))]))
const members=new Map([...roster].filter(([,n])=>n).map(([email,n])=>[n,hash(email)]))
const snapshots=simulated?readFile('periods.json'):{}
const old=simulated?original('2026-q3-typed'):null
if(old){
const archive=snapshots[old.periodId].archive
archive.updatedAt=old.updatedAt
archive.records=old.records.map(({owner_email,source_doc_url,...row})=>({...row,member:roster.get(owner_email?.trim().toLowerCase())||''}))
archive.weekly=[] // Never mix local sample notes with the official snapshot.
archive.official=true
}
const lead='工程负责人（模拟）'
const sessions=new DatabaseSync(simulated?join(base,process.env.OKR_LAB_TEST==='1'?'validation-sessions.sqlite':'workspace-sessions.sqlite'):':memory:')
sessions.exec('PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,actor TEXT,stamp INTEGER)')
// In-memory tables are transaction-local projections. Only the emulator holds workflow data.
const store=new DatabaseSync(':memory:')
store.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS quarters(id TEXT PRIMARY KEY,rev INTEGER,body TEXT);
CREATE TABLE IF NOT EXISTS drafts(period TEXT,scope TEXT,unit TEXT,rev INTEGER,author TEXT,body TEXT,PRIMARY KEY(period,scope,unit));
CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,actor TEXT,stamp INTEGER);
CREATE TABLE IF NOT EXISTS feedback(id TEXT PRIMARY KEY,actor TEXT,body TEXT,stamp INTEGER);
CREATE TABLE IF NOT EXISTS people(name TEXT PRIMARY KEY,id TEXT UNIQUE);`)
const sql=q=>(q.includes('sessions')?sessions:store).prepare(q)
const remember=n=>{if(n)sql("INSERT OR IGNORE INTO people VALUES(?,?)").run(n,members.get(n)||hash('preview:'+n))}
if(simulated)for(const n of [admin,lead,...names])remember(n)
const uid=n=>typeof n==='string'?sql("SELECT id FROM people WHERE name=?").get(n)?.id:undefined
for(const d of Object.values(snapshots))if(!d.archive){
  sql('INSERT OR IGNORE INTO quarters VALUES(?,?,?)').run(d.period,d.rev,JSON.stringify(d))
}
const check=(ok,msg='该操作不在当前身份或季度的权限内',code)=>{if(!ok)fail(msg,code)}
const all=()=>Object.fromEntries(sql('SELECT body FROM quarters ORDER BY id').all().map(r=>{const d=JSON.parse(r.body);return [d.period,d]}))
const administrator=actor=>simulated?actor===admin:users.get(actor)?.enabled===true&&users.get(actor).role==='super_admin'
// The lead and the members of Engineering itself are the CTO and the VPs. They act alike.
const direct=(d,actor,unit,month=3)=>unit==='eng'?teamMembers(project(d,month),unit).includes(actor):byId(project(d,month).teams,unit)?.lead===actor
// They maintain the master plan, create quarters and start them. Accounts, organization, closing
// and archiving stay with administrators, other teams' plans with their leads.
// A list entered for a later month applies from that month, for publishing, drafts and starting a quarter alike.
const director=(actor,d)=>direct(d,actor,'eng',d.stage==='setting'?1:currentMonth(d.period))
const steward=(actor,d)=>administrator(actor)||simulated&&director(actor,d)
const powers=(actor,d)=>({admin:administrator(actor),director:director(actor,d)})
const hasTeam=(d,actor,unit)=>steward(actor,d)||(unit==='eng'?director(actor,d):direct(d,actor,unit))
const currentLead=(d,actor,unit,m)=>direct(d,actor,unit,m)&&direct(d,actor,unit)
const revision=(d,n)=>check(n===d.rev,'其他人已修改计划或组织，请重新核对。草稿仍保留。','stale')
const active=d=>['active','closing'].includes(d.stage)
function commit(d){
  validate(d)
  d.rev++
  check(sql('UPDATE quarters SET rev=?,body=? WHERE id=? AND rev=?').run(d.rev,JSON.stringify(d),d.period,d.rev-1).changes===1,'版本已变化')
}
// Published OKRs are open to everyone, personal ones included. Drafts are not part of this.
const visible=(d,actor)=>({...d,supervisor:steward(actor,d)||director(actor,d)})
function personalDraftUnit(d,actor,unit){
 const old=sql("SELECT body FROM drafts WHERE period=? AND scope='personal' AND unit=?").get(d.period,uid(actor))
 if(old&&JSON.parse(old.body)?.groups?.some(o=>o.rows.some(r=>r.team===unit)))return uid(actor)
 return uid(actor)+':'+unit
}
function draftsFor(d,actor){
 const items={}
 for(const r of sql('SELECT * FROM drafts WHERE period=?').all(d.period)){
   const key=uid(actor)
   if(r.scope==='team'?!hasTeam(d,actor,r.unit):r.unit!==key&&!r.unit.startsWith(key+':'))continue
   const body=JSON.parse(r.body)
   const unit=r.scope==='team'?r.unit:r.unit===key?body?.groups?.flatMap(o=>o.rows).find(x=>x.team)?.team:r.unit.slice(key.length+1)
   if(!unit)continue
   const label=r.scope+':'+unit
   if(!items[label]||body)items[label]={rev:r.rev,author:r.author,body}
 }
 return carryPersonalDrafts(d,actor,items)
}
// Reorganizing a team no longer waits for its members' unpublished personal
// plans. A draft left under a former team continues under the person's only one.
function onlyTeam(d,actor){
 const view=project(d,3)
 const mine=view.teams.filter(t=>t.id!=='eng'&&teamMembers(view,t.id).includes(actor)).map(t=>t.id)
 const leftBehind=unit=>!mine.includes(unit)&&!view.personalRows.some(g=>g.owner===actor&&g.team===unit&&byId(view.teams,unit))
 return {team:mine.length===1?mine[0]:null,leftBehind}
}
function carryPersonalDrafts(d,actor,items){
 const {team,leftBehind}=onlyTeam(d,actor)
 for(const [label,item] of Object.entries(items)){
   if(!label.startsWith('personal:')||!item.body||!leftBehind(label.slice(9)))continue
   const target='personal:'+team
   // With a plan already under way there, the old text stays listed for its author to copy.
   if(!team||items[target]?.body)continue
   const move=r=>({...r,team,...(r.home?{home:team}:{})})
   items[target]={rev:items[target]?.rev||0,author:item.author,
     body:{...item.body,base:item.body.base?.map(move),groups:item.body.groups?.map(o=>({...o,rows:o.rows.map(move)}))}}
   delete items[label]
 }
 return items
}
function state(actor,period){
 const live=all()
 const catalog={}
 for(const d of Object.values(snapshots))if(d.archive){
   catalog[d.period]={...d,archive:d.archive}
 }
 for(const d of Object.values(live))catalog[d.period]=visible(d,actor)
 if(period)check(Object.hasOwn(catalog,period),'季度不存在，请从季度菜单重新选择')
 else period=buildCalendar([],[],Object.values(live).map(summarize)).defaultId
 const d=live[period]
 return {actor,simulated,isAdmin:administrator(actor),catalog,drafts:d?draftsFor(d,actor):{},people:sql('SELECT name FROM people').all().map(x=>x.name).filter(enabled),
   version:version(),period,history:old?{count:old.records.length,digest:hash(old)}:null}
}
// Only published changes make other pages reload. Drafts are checked when they are opened or saved.
const versionOf=quarters=>quarters.reduce((n,q)=>n+q.rev,0)+':'+quarters.length
const version=()=>versionOf(Object.values(all()))
const draftUnit=(d,a,actor)=>a.scope==='team'?a.unit:a.scope==='progress'?uid(actor)+':'+a.month:personalDraftUnit(d,actor,a.unit)
const storedDraft=(d,a,actor)=>sql('SELECT rev,author,body FROM drafts WHERE period=? AND scope=? AND unit=?').get(d.period,a.scope,draftUnit(d,a,actor))
// Lets a client that lost a response find out whether its save arrived.
function draftState(d,a,actor){
 check(d&&['team','personal','progress'].includes(a.scope)&&(a.scope!=='team'||hasTeam(d,actor,a.unit)))
 const r=storedDraft(d,a,actor)
 return {rev:r?.rev||0,author:r?.author||'',body:r?JSON.parse(r.body):null}
}
const rowKeys=body=>(body?.groups||[]).flatMap(o=>[o.key||o.title,...(o.rows||[]).map(r=>r.key||r.title)]).filter(Boolean)
function draft(d,a,actor){
 const team=a.scope==='team'
 const unit=draftUnit(d,a,actor)
 if(a.scope==='personal'&&a.body!==null)check(teamMembers(project(d,a.month),a.unit).includes(actor)&&teamMembers(project(d,3),a.unit).includes(actor),'所属团队已变化，请核对后再保存')
 if(team)check(steward(actor,d)||(unit==='eng'?director(actor,d):currentLead(d,actor,unit,a.month)),'请由当前 TL 管理团队草稿')
 check(d.stage!=='locked'&&(a.scope==='progress'||d.stage!=='closing'))
 check(['team','personal','progress'].includes(a.scope))
 const r=storedDraft(d,a,actor)
 check((r?.rev||0)===a.rev,'草稿已在其他窗口或由他人更新，请核对。','draft-conflict')
 check(JSON.stringify(a.body??null).length<300000,'草稿内容过长，请精简后再保存')
 if(a.scope==='personal'&&!JSON.parse(r?.body||'null')){
   // What was just saved may be a draft carried over from a former team. Its original has served its purpose.
   // Any other text left under a former team is still the only copy.
   const {team:only,leftBehind}=onlyTeam(d,actor), saved=rowKeys(a.body)
   if(only===a.unit)for(const old of sql("SELECT unit,body FROM drafts WHERE period=? AND scope='personal' AND body<>'null'").all(d.period)){
     if(old.unit.startsWith(uid(actor)+':')&&leftBehind(old.unit.slice(uid(actor).length+1))&&rowKeys(JSON.parse(old.body)).some(k=>saved.includes(k)))sql("UPDATE drafts SET rev=rev+1,body='null' WHERE period=? AND scope='personal' AND unit=?").run(d.period,old.unit)
   }
 }
 sql('INSERT OR REPLACE INTO drafts VALUES(?,?,?,?,?,?)').run(d.period,a.scope,unit,a.rev+1,actor,JSON.stringify(a.body))
 return {rev:a.rev+1}
}
// Only the server-side handoff planner can create this marker. The ordinary
// workspace endpoint accepts JSON and cannot opt out of retirement checks.
const handoff=Symbol('organization handoff')
const written=body=>body?.groups?.some(o=>o.title?.trim()||o.rows?.some(r=>r.title?.trim()))
// Only shared team plans hold up a reorganization. A personal plan follows its
// author, a progress draft its KR.
function openTeamDraft(q,units){
 for(const r of sql("SELECT unit,author,body FROM drafts WHERE period=? AND scope='team'").all(q.period)){
   const body=JSON.parse(r.body)
   if(written(body)&&(units.has(r.unit)||body.groups.some(o=>o.rows?.some(x=>units.has(x.team)))))return r
 }
}
function checkTeamDrafts(q,units,todo){
 const r=openTeamDraft(q,units)
 check(!r,r&&(byId(project(q,3).orgTeams,r.unit)?.name||'团队')+' 在 '+q.period.toUpperCase().replace('-',' ')+' 有未发布的计划草稿（'+r.author+' 最后编辑），请先发布或放弃，再'+todo)
}
// A KR keeps the name of the team that claimed it. That only counts while it is still being offered.
const belongsTo=(g,unit)=>g.team===unit||g.home===unit||needsTeam(g)&&g.suggest===unit
// Closing keeps the plan frozen, but a KR still needs someone to finish its report.
const reassignment=(a,rows)=>!a.teams&&!a.people?.length&&!!a.changes?.length&&a.changes.every(c=>{
 const prev=byId(rows,c.id)
 return prev&&!needsTeam(prev)&&(c.team===undefined||c.team===prev.team)&&Object.keys(c).every(k=>['id','team','mode','owner','editors'].includes(k))
})
// People who join a team through a merge also belong in months or quarters whose roster was set separately.
function joinRoster(d,from,unit,names,by){
 for(let month=from;month<=3;month++){
   const view=project(d,month), target=byId(view.teams,unit)
   if(!target)continue
   const missing=names.filter(n=>n&&enabled(n)&&!view.teams.some(t=>t.id!=='eng'&&teamMembers(view,t.id).includes(n)))
   if(missing.length)d.events.push({label:'合并成员并入 '+target.name,month,by,at:Date.now(),affected:[],changes:[],teams:[{id:unit,members:[...(target.members||[]),...missing]}]})
 }
}
const objectiveKey=g=>JSON.stringify([g.home,g.personal?g.owner:null,normalize(g.group)])
// KRs that arrive under an objective name already in use join that objective, in
// every month from the change on. A clash nobody touched here blocks nobody.
function joinObjectives(d,event,arriving,touched){
 for(let month=event.month;month<=3;month++){
   const open=()=>project(d,month).all.filter(g=>!g.terminated)
   const kept=new Map(),renamed=new Map(),patches=new Map()
   for(const row of open().sort((x,y)=>arriving.has(x.id)-arriving.has(y.id))){
     const first=kept.get(objectiveKey(row))
     if(!first){kept.set(objectiveKey(row),row);continue}
     if(first.objectiveId===row.objectiveId)continue
     if(!arriving.has(row.id)){
       check(!touched.has(row.id)&&!touched.has(first.id),'不同目标名称重复，请重命名后发布：'+row.group)
       continue
     }
     renamed.set(JSON.stringify([row.objectiveId,row.home]),first.objectiveId)
     patches.set(row.id,{objectiveId:first.objectiveId,
       // A personal KR that followed its old objective keeps what it was aligned with.
       ...(row.personal&&row.inherited&&!same(row.objectiveTarget,first.objectiveTarget)?{overrideTarget:row.objectiveTarget??{kind:'none'}}:{})})
   }
   if(!patches.size)continue
   let target=event
   if(month>event.month){
     target={label:'同名目标归并',month,by:event.by,at:event.at,changes:[],affected:[]}
     d.events.push(target)
   }
   const apply=(id,patch)=>{
     const existing=byId(target.changes,id)
     if(existing)Object.assign(existing,patch)
     else target.changes.push({id,...patch})
   }
   for(const [id,patch] of patches)apply(id,patch)
   // One objective can end up in several teams. Each personal goal follows the part its own team received.
   const left=new Set(open().map(g=>JSON.stringify([g.objectiveId,g.home])))
   const moved=(link,home)=>{
     const key=JSON.stringify([link?.id,home])
     return link?.kind==='o'&&!left.has(key)&&renamed.has(key)?{kind:'o',id:renamed.get(key)}:null
   }
   for(const g of project(d,month).personalRows){
     const goal=moved(g.objectiveTarget,g.home),own=moved(g.overrideTarget,g.home)
     if(own)apply(g.id,{overrideTarget:own})
     if(goal&&!target.objectiveLinks?.some(l=>l.objectiveId===g.objectiveId&&same(l.target,goal)))(target.objectiveLinks??=[]).push({objectiveId:g.objectiveId,target:goal})
   }
 }
}
const same=(a,b)=>a===b||JSON.stringify(a??null)===JSON.stringify(b??null)
function change(d,actor,m,a){
 const {teams,all:rows}=project(d,m)
 const chief=steward(actor,d), planner=chief||director(actor,d)
 check(['active','setting'].includes(d.stage)||d.stage==='closing'&&reassignment(a,rows),'季度已收尾，仅可调整负责人和协作人')
 // An empty or malformed change would stay in the history for good.
 check([a.teams,a.people,a.changes].every(list=>list===undefined||list===null||Array.isArray(list))&&(a.label===undefined||typeof a.label==='string'&&a.label.length<=5000)&&!!(a.teams||a.changes?.length))
 check(!a.teams||administrator(actor))
 check(!a.people?.length||administrator(actor))
 if(a.teams){
  // Forms leave out people whose account is disabled. That alone is not a change to a team.
  for(const t of a.teams){
    const old=byId(teams,t.id)?.members
    if(old&&t.members&&same([...t.members].sort(),old.filter(enabled).sort()))t.members=old
  }
  // Only what this change adds has to be valid. Someone who left another team must not block it.
  for(const t of a.teams){
    const old=byId(teams,t.id)
    check(t.name?.trim(),'请填写团队名称')
    check(t.lead,t.name+'：请指定团队负责人')
    const invalid=[t.lead,...(t.members||[])].filter(n=>!n||n!==old?.lead&&!old?.members?.includes(n)&&!(uid(n)&&enabled(n)))
    check(!invalid.length,t.name+'：'+(invalid[0]||'所选人员')+' 不是在职人员，新增人员请先在管理后台建档')
  }
  // The roster itself is not stored: people added to either team before the merge would be missing from it.
  for(const t of a.teams)if(t.mergedInto&&!byId(teams,t.id)?.mergedInto)t.membersMoved=true
  for(const team of a.teams){
    if(directEngineering(d.period))check(!isSoftware(team.name)&&(team.id==='eng'?!team.parent:team.parent==='eng'),'所有团队须直属 Engineering，Software 已取消')
    const seen=new Set([team.id])
    let p=team.parent
    while(p){check(!seen.has(p),'团队不能循环隶属');seen.add(p);const x=byId(a.teams,p);check(x,'上级团队不存在');p=x.parent}
  }
 }
 const diffs=(a.teams||[]).map(t=>Object.fromEntries(Object.entries(t).filter(([k,v])=>k==='id'||byId(teams,t.id)?.[k]!==v&&JSON.stringify(byId(teams,t.id)?.[k])!==JSON.stringify(v)))).filter(t=>Object.keys(t).length>1)
 // The CTO/VP list is stored whole. A later quarter with its own list would otherwise lose whoever stopped being its lead.
 for(const t of diffs)if(t.id==='eng'&&(t.lead||t.members)){
   const {lead,members}=byId(a.teams,'eng')
   Object.assign(t,{lead,members:members||[]})
 }
 for(const t of diffs)if(t.retired&&!a[handoff]){
   check(t.id!=='eng'&&byId(teams,t.id)&&teams.length>2&&!t.mergedInto,'不能撤销 Engineering 或最后一个团队')
   for(const q of Object.values(all()).filter(x=>x.period>=d.period)){
     check(q.stage!=='locked','后续季度已归档，不能追溯撤销')
     // Months before the change keep showing the team as it was.
     const used=[1,2,3].some(month=>(q.period>d.period||month>=m)&&project(q,month).all.some(g=>belongsTo(g,t.id)))
     checkTeamDrafts(q,new Set([t.id]),'撤销')
     check(!used&&!q.events.some(e=>e.teams?.some(x=>x.id===t.id)&&(q.period>d.period||e.month>m)),q.period+' 有目标（含已终止的）或后续组织变更，请先处理，或改用「合并团队」')
   }
 }
 for(const t of diffs)if(t.mergedInto){
   check(t.id!=='eng'&&t.mergedInto!=='eng'&&byId(teams,t.mergedInto),'请选择接收团队')
   for(const q of Object.values(all()).filter(x=>x.period>=d.period&&x.stage!=='locked'))checkTeamDrafts(q,new Set([t.id]),'合并')
 }
 const updated=a.teams||teams
 if(a[handoff]){
   const {source,targets,personal}=a[handoff]
   check(administrator(actor)&&byId(teams,source),'请核对管理员和来源团队')
   const involved=new Set([source,...targets])
   const affected=new Set(a.changes.map(g=>g.id))
   for(const q of Object.values(all()).filter(q=>q.period>=d.period)){
     const future=q.period>d.period
     if(future&&!diffs.length)continue
     check(!future||q.stage!=='locked','已有后续归档季度，请核对组织版本')
     const later=q.events.filter(e=>future||e.month>m)
     check(!later.some(e=>e.teams?.some(t=>involved.has(t.id)||byId(diffs,t.id))||e.changes?.some(g=>
       (future||diffs.length)&&[g.home,g.team,g.suggest].includes(source)||!future&&(affected.has(g.id)||Object.hasOwn(g,'owner')&&byId(personal,g.id)))),
       q.period+' 存在后续组织或 KR 调整，请先核对')
     checkTeamDrafts(q,involved,'交接')
   }
   for(const item of personal){
     const prior=byId(rows,item.id)
     // Goals of someone who already left cannot follow them. They stay readable with a receiving team.
     const gone=prior&&(!enabled(prior.owner)||!teamMembers({teams},source).includes(prior.owner))
     check(prior?.personal&&prior.team===source&&(gone||teamMembers({teams:updated},item.team).includes(prior.owner)),'个人目标归属已变更')
   }
 }
 for(const t of diffs)if(t.lead)remember(t.lead)
 // A master KR handed to Engineering itself has an owner there. It does not go back to waiting for a team.
 const changes=(a.changes||[]).map(c=>{
   const prev=byId(rows,c.id)
   return prev?.master&&!needsTeam(prev)&&c.team==='eng'&&!c.awaiting?{...c,awaiting:false,suggest:''}:c
 })
 // A later month already decides this field, so an earlier edit would look saved and change nothing.
 if(!a[handoff]){
   const fields=(item)=>Object.keys(item).filter(k=>!['id','ownerId','objectiveId','criteriaRevision','restated'].includes(k))
   // Stopping or restoring is also possible when the later month already is in that state.
   const settled=(month,item)=>!!byId(project(d,month).all,item.id)?.terminated===!!item.terminated
   for(const [kind,list] of [['teams',diffs],['changes',changes]])for(const item of list){
     const current=byId(kind==='teams'?teams:rows,item.id)
     const later=d.events.find(e=>e.month>m&&e[kind]?.some(x=>x.id===item.id&&fields(item).some(k=>Object.hasOwn(x,k)&&!same(current?.[k],item[k])&&!(['terminated','reason'].includes(k)&&Object.hasOwn(item,'terminated')&&settled(e.month,item)))))
     check(!later,later&&(current?.name||current?.title||'该项')+'：'+(3*(Number(d.period.at(-1))-1)+later.month)+' 月起已有同一项调整，请切换到该月修改')
   }
 }
 if(a.action==='terminate')check(changes.every(x=>x.terminated&&x.reason?.trim()))
 if(a.action==='restore')check(changes.every(x=>x.terminated===false))
 check(changes.every(c=>!Object.hasOwn(c,'accepted')&&!Object.hasOwn(c,'exempt')&&!Object.hasOwn(c,'report')),'进展需通过月报提交')
 // Worked out from the fields that are sent, never sent themselves.
 check(changes.every(c=>!['directSupports','inherited','alignedObjectiveId','objectiveId','ownerId','criteriaRevision'].some(k=>Object.hasOwn(c,k))))
 if(a.action==='personal')check(changes.every(c=>c.personal||byId(rows,c.id)?.personal))
 check(new Set(changes.map(c=>c.id)).size===changes.length,'一条 KR 只能变更一次')
 // Whoever maintains the master decides on its KRs, not on a team's own.
 const bossOf=(prev,g)=>chief||planner&&!g.personal&&!!(prev?prev.master:g.master)
 // Objectives under the names they have after this change. Running KRs decide. A team objective whose KRs were all
 // replaced stays the same one for those aligned with it. A personal one that is written again starts afresh.
 const holds=g=>!g.terminated||!g.personal&&!rows.some(x=>!x.terminated&&x.objectiveId===g.objectiveId)
 const keys=new Map(rows.filter(holds).sort((x,y)=>!!y.terminated-!!x.terminated).map(g=>[objectiveKey({...g,...byId(changes,g.id)}),g.objectiveId]))
 const defaults=new Map()
 const handed=new Map()
 const personalRows=rows.filter(x=>x.personal)
 // Part of a personal objective that gets a name of its own becomes an objective of its own, aligned as before.
 // Under one identity, aligning one of the two would silently change the other.
 const split=new Map(), chosen=new Set()
 for(const c of changes){
   const prev=byId(personalRows,c.id), key=prev&&c.group!==undefined&&!(c.owner&&c.owner!==prev.owner)&&!prev.terminated&&objectiveKey({...prev,...c})
   if(!key||key===objectiveKey(prev))continue
   const rest=personalRows.some(x=>x.id!==c.id&&!x.terminated&&x.objectiveId===prev.objectiveId&&x.owner===prev.owner&&x.home===prev.home&&objectiveKey({...x,...byId(changes,x.id)})!==key)
   if(!rest||personalRows.some(x=>!x.terminated&&x.objectiveId!==prev.objectiveId&&objectiveKey({...x,...byId(changes,x.id)})===key))continue
   if(!split.has(key)){
     split.set(key,randomUUID());keys.set(key,split.get(key))
     if(prev.objectiveTarget)defaults.set(split.get(key),{kind:prev.objectiveTarget.kind,id:prev.objectiveTarget.id})
   }
 }
 // Only what this change picks has to be valid. An alignment that went stale earlier is shown to its owner, not refused.
 function checkAlignment(prev,g,c){
   const targets=alignmentTargets(rows,personalRows,g.team,g.owner)
   const direct=c.supports??prev?.directSupports??[]
   // A new KR may keep what its objective is aligned with already, also when only stopped KRs are left of it.
   const known=keys.get(objectiveKey(g)), had=prev?[prev.objectiveTarget]:[personalRows.find(x=>known&&x.objectiveId===known)?.objectiveTarget,
     defaults.get(known),...personalRows.filter(x=>x.terminated&&x.owner===g.owner&&x.home===g.home).map(x=>x.objectiveTarget)]
   if(Object.hasOwn(c,'objectiveTarget')&&!had.some(t=>sameTarget(c.objectiveTarget,t)))check(validTarget(c.objectiveTarget,targets),'对齐项已失效，请重新选择')
   if(!sameTarget(g.overrideTarget,prev?.overrideTarget))check(validTarget(g.overrideTarget,targets,true),'对齐项已失效，请重新选择')
   check(!g.overrideTarget||!direct.length,'单独设置时请选择一个对齐项')
   check(direct.every(id=>prev?.directSupports?.includes(id)||validTarget({kind:'kr',id},targets)),'对齐项已失效，请重新选择')
 }
 // Someone else's KR keeps its own objective. It joins one of the same name if the new owner has it, and keeps what it supported.
 function handOver(prev,g,patch){
   const key=objectiveKey(g)
   const joined=rows.find(x=>x.personal&&!x.terminated&&!byId(changes,x.id)&&objectiveKey(x)===key)
   if(!joined&&!handed.has(key))handed.set(key,randomUUID())
   patch.objectiveId=joined?.objectiveId??handed.get(key)
   // Later months may repeat the objective it had before.
   for(const e of d.events)if(e.month>m)for(const x of e.changes||[])if(x.id===prev.id)delete x.objectiveId
   const targets=alignmentTargets(rows,personalRows,g.team,g.owner)
   if(!prev.inherited){
     // An objective of the former team, or a KR of the new owner, means nothing here.
     if(prev.overrideTarget&&!validTarget(prev.overrideTarget,targets,true))patch.overrideTarget={kind:'none'}
     return
   }
   const kept=prev.objectiveTarget&&validTarget(prev.objectiveTarget,targets)?prev.objectiveTarget:null
   if(joined){if(!sameTarget(kept,joined.objectiveTarget))patch.overrideTarget=kept??{kind:'none'}}
   else if(kept)defaults.set(patch.objectiveId,{kind:kept.kind,id:kept.id})
 }
 const patches=changes.map(c=>{
   const prev=byId(rows,c.id)
   if(!prev)check(!byId(project(d,3).all,c.id),'该 KR 已存在')
   const g={...prev,...c}
   const unit=g.team, boss=bossOf(prev,g)
   check([c.title,c.group].every(v=>!v||v.length<=1000)&&(!c.criterion||c.criterion.length<=5000),'内容过长，请精简标题或验收标准')
   if(!prev)check(g.home&&g.id&&g.title?.trim()&&g.group?.trim()&&Array.isArray(g.supports)&&Array.isArray(g.editors),'请补全目标及 KR')
   check(!prev||!!prev.personal===!!g.personal,'目标范围不可改写')
   // Whoever may change a KR may stop it and bring it back. Nothing else changes in the same step.
   const stopping=!!prev&&Object.hasOwn(c,'terminated')
   const returning=!!prev?.master&&!needsTeam(prev)&&c.team==='eng'&&c.awaiting===true
   if(stopping){
      check(Object.keys(c).every(k=>['id','terminated','reason'].includes(k)))
      check(c.terminated?c.reason?.trim()&&!prev.terminated:c.terminated===false&&prev.terminated,'请核对终止权限和原因')
      check(administrator(actor)||(prev.personal?prev.owner===actor&&prev.latestOwner===actor:prev.master?boss:currentLead(d,actor,prev.team,m)&&prev.latestTeam===prev.team),'请核对终止权限和原因')
   }else if(g.personal&&prev&&a.action!=='personal'){
      check(administrator(actor)&&!g.master&&g.mode==='person'&&unit!=='eng'&&g.home===unit)
      check(Object.keys(c).every(k=>['id','title','criterion','group','weight','supports','overrideTarget','restated','team','home','mode','owner','editors'].includes(k))&&!c.editors?.length)
      checkAlignment(prev,g,c)
   }else if(g.personal){
      check(a.action==='personal')
      check(teamMembers(project(d,3),unit).includes(actor)&&g.personal&&!g.master&&g.owner===actor&&(!prev||prev.owner===actor&&prev.latestOwner===actor)&&g.home===unit&&teamMembers({teams},unit).includes(actor))
      checkAlignment(prev,g,c)
      check(!a.unit||unit===a.unit,'个人目标必须属于所选团队')
   }else if(returning){
      check(prev.home==='eng'&&g.mode==='lead','这条 KR 由团队制定，请改用「移出总表」')
      check(boss||currentLead(d,actor,prev.team,m)&&prev.latestTeam===prev.team,'只有当前主责团队的 TL 可以退回')
      check(boss||!d.reports.some(r=>r.id===c.id),'这条 KR 已有进展，请由 CTO/VP 或管理员退回')
      check(boss||Object.keys(c).every(k=>['id','team','owner','mode','editors','suggest','awaiting'].includes(k)))
   }else if(!boss){
      check(currentLead(d,actor,unit,m),'只有当前主责团队的 TL 可修改团队计划')
      if(prev?.master){
        check(needsTeam(prev)||prev.team===unit&&prev.latestTeam===unit)
        check(Object.keys(c).every(k=>['id','team','owner','mode','editors','suggest','awaiting'].includes(k)))
      }else check((!prev||prev.team===unit&&prev.latestTeam===unit)&&g.home===unit&&!g.master)
   }
   if(g.mode==='lead'&&!needsTeam(g)&&(!prev||prev.team!==unit||c.mode))check(enabled(byId(updated,unit)?.lead),'团队负责人已停用，请先交接')
   check(boss||!g.master||prev,'仅 CTO/VP 或管理员可新增总表 KR')
   if(!g.personal&&c.editors?.length)check(c.editors.every(x=>prev?.editors.includes(x)||uid(x)&&enabled(x)),'请选择在职的月报协作人')
   check(!prev||!prev.master||g.master||boss,'总表范围只能由 CTO/VP 或管理员调整')
   check(!g.master||!g.supports?.length,'工程总表不能向下对齐')
   check(g.personal||!g.supports?.some(id=>personalRows.some(x=>x.id===id)))
   check(stopping||!prev?.terminated,'已终止的 KR 请先恢复再修改')
   if(prev&&prev.team!==unit&&!needsTeam(prev))check(administrator(actor)||returning||boss&&prev.master)
   // Changing only the contributors keeps an owner who has left the team meanwhile.
   if(g.mode==='person'&&(!prev||g.owner!==prev.owner||unit!==prev.team||g.mode!==prev.mode)){
     check(enabled(g.owner)&&!g.awaiting&&teamMembers({teams:updated},unit).includes(g.owner),'请从主责团队选择负责人')
   }
   if(c.weight!=null)check(Number.isFinite(c.weight)&&c.weight>=0&&c.weight<=100,'权重必须在 0 到 100 之间')
   check(prev||!c.terminated)
   const key=objectiveKey(g)
   if(!keys.has(key))keys.set(key,randomUUID())
   if(!prev||c.owner!==undefined||c.mode||c.team){
      check(g.mode==='lead'||g.mode==='person'&&uid(g.owner),'未匹配有效负责人')
   }
   // The objective is stored once. Repeating it would bring it back in a month where the KR has moved on.
   const apart=prev&&c.group!==undefined&&key!==objectiveKey(prev)?split.get(key):undefined
   const patch={...c,...(apart?{objectiveId:apart}:prev?.objectiveId?{}:{objectiveId:keys.get(key)})}
   if(!g.personal)check(!Object.hasOwn(c,'overrideTarget')&&!Object.hasOwn(c,'objectiveTarget'))
   if(g.personal && Object.hasOwn(c,'objectiveTarget')){
     const id=patch.objectiveId??prev.objectiveId, target=c.objectiveTarget
     const previous=defaults.get(id)
     check(!chosen.has(id)||(previous?.kind===target?.kind&&previous?.id===target?.id),'同一个目标只能有一个默认对齐项')
     defaults.set(id,target?{kind:target.kind,id:target.id}:null)
     chosen.add(id)
     delete patch.objectiveTarget
   }
   if(g.personal&&prev&&(g.owner!==prev.owner||unit!==prev.team))handOver(prev,g,patch)
   if(!prev||c.mode||c.owner)patch.ownerId=g.mode==='person'?uid(g.owner):null
   delete patch.restated
   if(prev&&['title','criterion'].some(k=>c[k]!==undefined&&c[k]!==prev[k])&&(m>1||d.reports.some(r=>r.id===c.id))){
     // Rewording keeps reports valid, those still to come for earlier months included. Different figures are taken as a new target unless the editor says otherwise.
     // Until something is filed the criterion itself is the measure, so a slip that is put right again leaves no trace.
     if(rewords(prev,c)&&(c.restated??retargets(prev,c))){
       if(prev.criteriaRevision||d.reports.some(r=>r.id===c.id))patch.criteriaRevision='v'+(d.rev+1)
     }else if(!prev.criteriaRevision&&(g.criterion||g.title).trim()!==prev.criteriaKey)patch.criteriaRevision=prev.criteriaKey
   }
   return patch
 })
 // A stopped KR goes along when its objective gets a new name. Otherwise the old name would stay behind with it.
 // A KR that leaves for another team or person takes no name along.
 for(const x of rows)if(x.terminated&&!byId(patches,x.id)){
   const names=rows.filter(y=>!y.terminated&&objectiveKey(y)===objectiveKey(x)).map(y=>{const p=byId(patches,y.id);return p&&!(p.home&&p.home!==y.home)&&!(y.personal&&p.owner&&p.owner!==y.owner)?p.group:undefined})
   if(names.length&&names.every(n=>n===names[0])&&names[0]&&names[0]!==x.group)patches.push({id:x.id,group:names[0]})
 }
 const event={month:m,at:Date.now(),by:actor,byId:uid(actor),changes:patches,teams:diffs,people:a.people||[],label:a.label,
  affected:rows.filter(r=>r.mode==='lead'&&!needsTeam(r)&&diffs.some(t=>t.id===r.team&&t.lead)).map(r=>r.id),personal:changes.length?changes.every(c=>(byId(rows,c.id)??c).personal):a.action==='personal'}
 if(defaults.size)event.objectiveLinks=Array.from(defaults,([objectiveId,target])=>({objectiveId,target}))
 d.events.push(event)
 if(a[handoff]){
   const {personal,source}=a[handoff]
   event.affected=patches.map(c=>c.id)
   if(personal.length)d.events.push({month:m,at:event.at,by:actor,byId:uid(actor),personal:true,changes:personal,affected:[],label:'个人目标随成员调整归属'})
   if(byId(updated,source)?.retired){
     for(let month=m;month<=3;month++)check(!project(d,month).all.some(g=>belongsTo(g,source)),'原团队仍有未分配的目标或待承接项')
   }
 }
 const merged=new Set(diffs.filter(t=>t.mergedInto).map(t=>t.id))
 const arriving=new Set(rows.filter(g=>merged.has(g.home)).map(g=>g.id))
 for(const c of [...patches,...(a[handoff]?.personal||[])]){
   const prev=byId(rows,c.id)
   // Moving one KR under another objective of the same team counts as well. Renaming a whole objective does not.
   if(prev&&(prev.terminated||prev.personal&&c.owner&&c.owner!==prev.owner||c.home&&prev.home!==c.home||a.action==='edit'&&c.group!==undefined&&normalize(c.group)!==normalize(prev.group)))arriving.add(c.id)
 }
 joinObjectives(d,event,arriving,new Set(patches.map(c=>c.id)))
 // Someone added to a team that is already due to merge later goes along with it.
 for(const t of diffs)for(const e of t.mergedInto?[]:d.events.filter(e=>e.month>m)){
   const merge=e.teams?.find(x=>x.id===t.id&&x.mergedInto)
   if(merge)joinRoster(d,e.month,merge.mergedInto,[t.lead,...(t.members||[])].filter(n=>n&&!teamMembers({teams},t.id).includes(n)),actor)
 }
 return diffs
}
function act(a,actor,config,bindings){
 const live=all(),d=live[a.period],m=a.month
 if(a.type==='importQ1'){
   check(!simulated&&administrator(actor)&&a.adminCommand&&a.period===q1Period)
   check(!d&&!config.periods.some(p=>p.id===q1Period),'Q1 已存在，请刷新并核对季度')
   const read=name=>JSON.parse(readFileSync(join(snapshotDir(),name),'utf8'))
   const roster=initialRoster(organizationForQuarter(config,q1Period),bindings,actor,q1Period)
   const first=importQ1Master(read('plan.json'),read('q1-en.json'),roster,actor)
   sql('INSERT INTO quarters VALUES(?,?,?)').run(first.period,first.rev,JSON.stringify(first))
   return
 }
 if(!simulated&&a.type==='create'&&!Object.keys(live).length){
   check(administrator(actor)&&/^20\d{2}-q[1-4]$/.test(a.id)&&a.id>archiveIds.at(-1),'请选择最后一个历史季度之后的季度')
   const first=newQuarter(a.id,initialRoster(organizationForQuarter(config,a.id),bindings,actor,a.id),actor)
   validate(first)
   sql('INSERT INTO quarters VALUES(?,?,?)').run(first.period,0,JSON.stringify(first))
   return
 }
 check(d&&[1,2,3].includes(m),'所选周期或月份不可写')
 const stages=steward(actor,d)
 if(a.type==='create'){
   check(/^20\d{2}-q[1-4]$/.test(a.id)&&a.id>Object.keys(live).sort()[0]&&!live[a.id]&&!snapshots[a.id],'季度无效或已存在')
   const prev=Object.keys(live).filter(q=>q<a.id).sort().at(-1)
   // Whoever is on the list in the quarter it continues, not in the one on screen.
   check(stages||director(actor,live[prev]))
   const next=newQuarter(a.id,live[prev],actor)
   sql('INSERT INTO quarters VALUES(?,?,?)').run(next.period,0,JSON.stringify(next))
   return
 }
 check(!d.archive,'历史快照只读')
 if(a.type==='draft')return draft(d,a,actor)
 if(a.type!=='report')revision(d,a.rev)
 if(a.type==='phase'){
   const transitions={setting:['active'],active:['closing'],closing:['locked','active'],locked:['closing']}
   check((stages||d.stage==='setting'&&director(actor,d))&&transitions[d.stage].includes(a.to))
   if(a.to==='active'){
     check(project(d,3).rows.some(r=>r.master&&!r.terminated),'请先发布工程总表')
     for(const prev of Object.values(live))if(prev.period!==d.period&&prev.stage==='active'){
       check(prev.period<d.period,'新季度已开始，旧季度只能收尾')
       prev.stage='closing'
       prev.events.push({label:'下一季度已启动，自动进入收尾',month:3,by:actor,at:Date.now(),changes:[],affected:[]})
       commit(prev)
     }
   }
   d.stage=a.to
   d.events.push({label:'季度状态 · '+({active:'进行中',closing:'收尾中',locked:'已归档'})[a.to],month:m,by:actor,at:Date.now(),changes:[],affected:[]})
 }else if(a.type==='change'){
   if(a.draft){
      const x=draftsFor(d,actor)[a.draft.scope+':'+a.unit]
      check(x?.rev===a.draft.rev,'他人已更新草稿，请重新核对')
   }
   const diffs=change(d,actor,m,a)
   if(a.draft)draft(d,{...a.draft,unit:a.unit,body:null},actor)
   if(diffs.length){
     // Rebase future opening rosters, retaining each quarter's own dated changes.
     let prior=d
     for(const future of Object.values(live).filter(x=>x.period>d.period)){
       if(future.stage==='locked'){prior=future;continue}
       const merges=diffs.filter(t=>t.mergedInto)
       const before=[1,2,3].map(month=>project(future,month))
       const event={label:'继承 '+d.period+' 的组织调整',month:1,by:actor,at:Date.now(),affected:[],changes:[]}
       future.startTeams=project(prior,3).orgTeams
       future.people=clean([...future.people,...future.startTeams.map(t=>t.lead)])
       future.events.push(event)
       for(const t of merges)joinRoster(future,1,t.mergedInto,clean(before.flatMap(view=>teamMembers(view,t.id))),actor)
       const arriving=new Set(before.flatMap(view=>view.all).filter(g=>merges.some(t=>t.id===g.home)).map(g=>g.id))
       joinObjectives(future,event,arriving,arriving)
       commit(future)
       prior=future
     }
   }
 }else if(a.type==='report'){
   check(active(d))
   check(m<=currentMonth(d.period),'该月份还没开始，请选择已开始的月份')
   const result=saveReports(d,m,a.items,actor,powers(actor,d))
   if(result.ok.length)commit(d)
   return result
 }else if(a.type==='follow'){
   check(active(d))
   if(a.action==='prior'){
     const [period,,issue]=a.issueId.split('/')
     const source=live[period]
     check(source&&period<d.period)
     const g=project(source,3).all.find(r=>r.issues.some(i=>i.id===issue))
     check(g&&canConfirm({...g,stage:'closing'},project(d,m).teams,actor,powers(actor,d)))
     check(!Object.values(live).some(q=>q.events.some(e=>e.resolvedPrior===a.issueId)),'事项已解决')
     d.events.push({label:period+' · '+g.title+' 已解决',month:m,resolvedPrior:a.issueId,by:actor,personal:!!g.personal,at:Date.now(),changes:[],affected:[]})
   }else check(confirmChange(d,m,a.id,actor,a.action,a.issueId,a.acceptNote,powers(actor,d)),'请核对进展、验收和交接权限')
 }else fail('未知操作')
 commit(d)
}
function evaluate(token,input,account,config,bindings,viewer){
 store.exec('BEGIN IMMEDIATE')
 try{
   let actor=simulated?sql('SELECT actor FROM sessions WHERE id=?').get(token)?.actor:viewer?account:bindings[personKey(account)]
   const a=input||{type:'load'}
   // A colleague without an account reads the same live quarter. An address never equals a person's display key.
   if(viewer)check(['load','poll'].includes(a.type),'当前账号仅可查看，如需填写请联系管理员开通')
   else if(!simulated){
     check(actor&&enabled(actor)&&users.get(actor)?.email.toLowerCase()===account.toLowerCase(),'当前账号未配置或已停用')
     check(a.type!=='login'&&(!a.adminCommand||administrator(actor)))
   }
   if(!actor&&simulated){
     check(a.type==='load','本地身份已变化，请刷新')
     token=randomUUID();actor=lead
     sql('INSERT INTO sessions VALUES(?,?,?)').run(token,actor,Date.now())
   }
   check(viewer||enabled(actor)||a.type==='login','当前账号已停用')
   let result
   if(a.type==='login'){
     check(uid(a.name)&&enabled(a.name))
     actor=a.name
     sql('UPDATE sessions SET actor=? WHERE id=?').run(actor,token)
   }else if(a.type==='poll'){
     result={version:version(),actor}
   }else if(a.type==='draftState'){
     check(actor===a.actor,'身份已变化，请刷新')
     result=draftState(all()[a.period],a,actor)
   }else if(a.type!=='load'){
     check(actor===a.actor||!simulated&&a.adminCommand&&administrator(actor),'身份已变化，请刷新')
     result=act(a,actor,config,bindings)
   }
   const response={token:simulated?token:undefined,result,saved:false}
   if(a[handoff]?.preview){store.exec('ROLLBACK');return response}
   if(!['draft','poll','draftState'].includes(a.type))response.state=state(actor,a.type==='create'?a.id:a.period)
   store.exec('COMMIT')
   return response
 }catch(e){
   store.exec('ROLLBACK')
   throw e
 }
}

const users=new Map()
const enabled=actor=>simulated&&(actor===admin||actor===lead)||users.get(actor)?.enabled===true
async function directoryNow(){
 const cfg=await readAdminConfig()
 users.clear()
 for(const u of cfg.users){
   const email=u.email.toLowerCase()
   const name=roster.get(email)||u.displayName
   if(!name||name===admin||name===lead||!roster.get(email)&&members.has(name)&&members.get(name)!==hash(email))continue
   if(users.has(name)&&users.get(name).email!==u.email){users.set(name,{enabled:false});continue}
   users.set(name,u)
   if(u.enabled){members.set(name,hash(email));remember(name)}
 }
 return cfg
}
export async function identity(token){
 if(!simulated)return null
 const actor=sql("SELECT actor FROM sessions WHERE id=?").get(token||'')?.actor||lead
 const config=await directoryNow()
 const u=actor===admin?config.users.find(u=>u.role==='super_admin'&&u.enabled):users.get(actor)
 if(actor===lead)return {email:'preview@example.invalid',name:lead}
 return u?.enabled?{email:u.email,name:u.displayName}:null
}
const indexKey=simulated&&process.env.OKR_LAB_TEST==='1'?'quarterWorkspace/acceptance':'quarterWorkspace/index'
// Every stored quarter is read through here, compressed or not.
const readable=doc=>doc?.quarter?{...doc,quarter:unpackQuarter(doc.quarter)}:doc
const readRevision=async path=>readable(await readFirestoreDocument(path))
function summarize(d){
 const view=project(d,3)
 const assigned=view.rows.filter(r=>!r.terminated&&!needsTeam(r))
 const unassigned=view.rows.filter(r=>r.master&&!r.terminated&&needsTeam(r)).length
 const submitted=d.events.filter(e=>e.changes?.length&&!e.personal).map(e=>e.at).filter(Number.isFinite)
 return {id:d.period,status:d.stage,rev:d.rev,hasMaster:view.rows.some(r=>r.master&&!r.terminated),
   ...(d.importedMaster?{importedMaster:true}:{}),
   unassigned,teams:view.teams.filter(t=>t.id!=='eng').length,covered:new Set(assigned.filter(r=>r.team!=='eng').map(r=>r.team)).size,
   latest:submitted.length?Math.max(...submitted):null}
}
const archiveIds=simulated?Object.keys(snapshots).filter(id=>snapshots[id].archive).sort():
 [...new Set([...JSON.parse(readFileSync(join(snapshotDir(),'history.json'),'utf8')).map(q=>q.period),'2027-q1'])].sort()
function catalogFor(cfg,entries){
 const imported=entries.some(q=>q.id===q1Period&&q.importedMaster)
 return buildCalendar(cfg.periods,imported?archiveIds.filter(id=>id!==q1Period):archiveIds,entries)
}
export async function readCalendar(){
 const [cfg,head]=await Promise.all([readAdminConfig(),readFirestoreDocument(indexKey)])
 const entries=head?.quarters??(head?await Promise.all(Object.entries(head.pointers)
  .filter(([id])=>id.startsWith("quarter-")).map(async([,path])=>summarize(JSON.parse((await readRevision(path)).quarter.body)))):seed.map(d=>summarize(JSON.parse(d.body))))
 return catalogFor(cfg,entries)
}

const parsed=new Map()
/** One quarter as published. Revisions never change, so the last one read of each quarter is kept. */
export async function readQuarter(period){
 const head=await readFirestoreDocument(indexKey)
 const pointer=head?.pointers['quarter-'+period]
 if(pointer&&parsed.get(period)?.pointer===pointer)return parsed.get(period).db
 const quarter=pointer?(await readRevision(pointer))?.quarter:seed.find(q=>q.id===period)
 check(quarter,'未找到季度，请刷新')
 const db=JSON.parse(quarter.body)
 if(pointer)parsed.set(period,{pointer,db})
 return db
}

// Admin read model. Do not open a simulated session or write a workspace on GET.
export async function workspaceRoster(period,config,month=1){
 const head=await readFirestoreDocument(indexKey)
 const pointer=head?.pointers['quarter-'+period]
 const quarter=pointer?(await readRevision(pointer))?.quarter:seed.find(q=>q.id===period)
 check(quarter,'未找到季度，请刷新')
 const db=JSON.parse(quarter.body)
 // Resolve accounts exactly as the write will, so one created a moment ago is already known here.
 const bindings=simulated?{}:bindAccounts(config,head?.bindings).bindings
 const people=new Map(config.users.filter(u=>u.enabled).map(u=>{
   const label=simulated?roster.get(u.email.toLowerCase())||u.displayName:bindings[personKey(u.email)]
   return [u.email,label]
 }))
 const emails=new Map([...people].map(([email,label])=>[label,email]))
 const view=project(db,month)
 const current=view.teams
 const listed=t=>({
   id:t.id,name:t.name,color:t.color||'blue',lead:emails.get(t.lead)||'',
   members:(t.members||[]).map(m=>emails.get(m)).filter(Boolean)
 })
 const teams=current.filter(t=>t.id!=='eng').map(listed)
 const chiefs=listed(byId(current,'eng'))
 const history=db.events.filter(e=>e.teams?.length||typeof e.label==='string'&&/^(继承 |批量交接)/.test(e.label)).map(e=>({
   period,actor:e.by,at:new Date(e.at).toISOString(),summary:e.label
 }))
 return {teams,chiefs,history,current,people,rev:db.rev,stage:db.stage,view,emails,month}
}

// What still has to be filed, for administrators to follow up: in the quarter
// people are working in, and in the last month of one that is still closing.
export async function workspacePending(){
 const [config,head]=await Promise.all([readAdminConfig(),readFirestoreDocument(indexKey)])
 const quarters=head?.quarters||[]
 const period=landingPeriodId(quarters.filter(q=>q.status!=='locked'))
 if(!period)return null
 async function missing(id){
   const month=reportingMonth(id)
   const {view,emails,stage}=await workspaceRoster(id,config,month)
   const all=view.all.filter(g=>!g.candidate&&!g.terminated)
   const rows=all.filter(g=>!g.personal)
   // Nobody can be reminded about the personal OKRs of someone who has left.
   const items=!reportsExpected(id)?[]:all.filter(g=>due(g)&&(!g.personal||emails.has(g.owner))).map(g=>({owner:g.owner,email:emails.get(g.owner)||'',
     team:byId(view.teams,g.team)?.name||'',id:g.id,title:g.title,personal:g.personal||undefined}))
   return {rows,emails,result:{period:id,month,calendarMonth:3*(Number(id.at(-1))-1)+month,stage,items}}
 }
 const {rows,emails,result}=await missing(period)
 const inactive=rows.filter(g=>g.owner&&!emails.has(g.owner)).map(g=>({id:g.id,title:g.title,owner:g.owner}))
 const closing=await Promise.all(quarters.filter(q=>q.status==='closing'&&q.id!==period).map(async q=>(await missing(q.id)).result))
 return {...result,unassigned:rows.filter(g=>g.master&&needsTeam(g)).length,inactiveOwners:inactive.length,inactive,closing}
}

export function runWorkspaceHandoff(token,account,period,workspace,source,roster,changes,personal,summary,preview){
 const teams=workspace.current.map(t=>t.id===source&&roster.length&&!roster.some(next=>next.id===source)?{...t,retired:true}:{...t})
 for(const team of roster){
   const item={id:team.id,name:team.name,parent:'eng',color:team.color,lead:workspace.people.get(team.lead),members:team.members.map(email=>workspace.people.get(email))}
   const old=byId(teams,item.id)
   if(old)Object.assign(old,item)
   else teams.push(item)
 }
 return execute(token,{type:'change',action:'org',actor:admin,adminCommand:true,rev:workspace.rev,period,month:workspace.month,
   teams,changes,label:summary,[handoff]:{source,targets:changes.flatMap(c=>c.team||[]),personal,preview}},account)
}
const seed=Object.values(snapshots).filter(d=>!d.archive).map(d=>({id:d.period,rev:d.rev,body:JSON.stringify(d)}))
function unpack(){
 const output=new Map()
 for(const r of sql('SELECT * FROM quarters').all())output.set('quarter-'+r.id,{quarter:r})
 for(const r of sql('SELECT * FROM drafts').all())output.set('draft-'+hash([r.period,r.scope,r.unit]),{draft:r})
 return output
}
let loaded,queue=Promise.resolve()
// A revision never changes once written, so only new ones have to be fetched.
let revisions=new Map()
async function projectVersion(head){
 const pointers=Object.values(head?.value?.pointers||{})
 const docs=await Promise.all(pointers.map(path=>revisions.get(path)??readRevision(path)))
 if(docs.some(d=>!d))throw Error('数据版本不完整，已停止写入')
 revisions=new Map(pointers.map((path,i)=>[path,docs[i]]))
 store.exec('DELETE FROM quarters;DELETE FROM drafts')
 const quarter=sql("INSERT INTO quarters VALUES(?,?,?)"), draft=sql("INSERT INTO drafts VALUES(?,?,?,?,?,?)")
 if(!head)for(const q of seed)quarter.run(q.id,q.rev,q.body)
 for(const {quarter:q,draft:d} of docs){
   if(q)quarter.run(q.id,q.rev,q.body)
   if(d)draft.run(d.period,d.scope,d.unit,d.rev,d.author,d.body)
 }
 loaded=head?.updateTime||null
}
const report=(...entries)=>{for(const entry of entries)if(entry)console.warn(JSON.stringify(entry))}
const attempts=6
async function operate(token,input,account,viewer){
 let cfg=simulated?await directoryNow():await readAdminConfig()
 if(!simulated)check(typeof account==='string'&&account,'需要已验证的账号')
 for(let attempt=0;attempt<attempts;attempt++){
  // Every save meets at one index document. Spread the retries of a busy moment.
  if(attempt)await new Promise(resolve=>setTimeout(resolve,40*2**attempt*Math.random()))
  const head=await readFirestoreDocumentWithMetadata(indexKey)
  if(loaded!==(head?.updateTime||null))await projectVersion(head)
  const prev=head?unpack():new Map()
  for(const {quarter} of prev.values())if(quarter)report(packedNotice(quarter))
  if(input.type==='create')check(!cfg.periods.some(p=>p.id===input.id),'该季度已存在')
  let bindings
  if(!simulated){
    const bound=bindAccounts(cfg,head?.value?.bindings)
    bindings=bound.bindings
    users.clear()
    for(const [name,u] of bound.directory){users.set(name,u);members.set(name,personKey(u.email));remember(name)}
    if(input.type==='importQ1'){
      check(input.adminCommand&&users.get(bindings[personKey(account)])?.role==='super_admin')
      const [snapshot,drafts,notes]=await Promise.all([
        readFirestoreDocument('okrPeriodSnapshots/'+documentIdFromParts([q1Period])),
        queryFirestoreCollection('okrDrafts','periodId',q1Period,1),
        queryFirestoreCollection('okrProgressNotes','periodId',q1Period,1)
      ])
      check(!snapshot&&!drafts.length&&!notes.length,'Q1 已有团队记录、草稿或进展，请先核对，未接入工作台')
    }
    check(Object.keys(all()).length||input.type==='create'||input.type==='importQ1','请管理员先在周期管理中创建季度')
  }
  const response=evaluate(token,input,account,cfg,bindings,viewer)
  if(input[handoff]?.preview)return response
  const pointers={...head?.value?.pointers}
  const writes=[]
  for(const [key,row] of unpack()){
    if(JSON.stringify(prev.get(key))===JSON.stringify(row))continue
    const path='quarterRevisions/'+randomUUID()
    const stored=row.quarter?{quarter:packQuarter(row.quarter)}:row
    if(row.quarter)report(sizeWarning(stored.quarter),packedNotice(row.quarter))
    writes.push({path,value:{...stored,previous:pointers[key]||null,modifiedAt:new Date().toISOString(),by:simulated?uid(input.actor||lead):personKey(account)},currentDocument:{exists:false}})
    pointers[key]=path
  }
  if(writes.length||simulated&&!head){
    loaded=undefined
    // Quarters from before the workspace keep their stage in the admin config. Move them in the same commit.
    const settled=!simulated&&input.type==='phase'&&input.to==='active'&&await prepareAdminConfigWrite(
      config=>({...config,periods:settleEarlierPeriods(config.periods,input.period,archiveIds,Object.keys(all()))}))
    if(settled)writes.push(settled)
    writes.push({path:indexKey,value:{pointers,...(simulated?{}:{bindings}),quarters:Object.values(all()).map(summarize),revision:(head?.value.revision||0)+1},currentDocument:head?{updateTime:head.updateTime}:{exists:false}})
    try{
      const times=await commitFirestoreDocuments(writes)
      response.saved=true
      // Whoever moved the quarter, and from whichever page, administrators find it in their log.
      if(!simulated&&input.type==='phase')await appendAdminEvent({type:'config.update',actor:users.get(bindings[personKey(account)])?.displayName||account,status:'ok',
        message:input.period.toUpperCase().replace('-',' ')+' → '+periodStageLabel(input.to,'zh'),details:['periods']}).catch(()=>{})
      if(settled)cfg=settled.value
      for(const {path,value} of writes)if(path.startsWith('quarterRevisions/'))revisions.set(path,readable(value))
      // Superseded revisions would otherwise pile up for as long as this instance lives.
      revisions=new Map(Object.values(pointers).filter(path=>revisions.has(path)).map(path=>[path,revisions.get(path)]))
      loaded=times?.at(-1)||undefined
    }catch(e){
      if(!(e instanceof FirestorePreconditionError))throw e
      check(attempt<attempts-1,'保存的人较多，请稍后再试','busy')
      continue
    }
  }
  if(input.type==='poll')response.result.configRevision=cfg.revision
  if(viewer&&response.state)response.state.viewer=true
  if(response.state){
   response.state.configRevision=cfg.revision
   response.state.calendar=catalogFor(cfg,Object.values(all()).map(summarize))
   response.state.staff=Array.from(users.entries()).filter(([n,u])=>u.enabled&&uid(n)).map(([n])=>n)
  }
  return response
 }
}
// Checking for news must not wait behind saves, nor hold them up.
async function poll(){
 const [cfg,head]=await Promise.all([readAdminConfig(),readFirestoreDocument(indexKey)])
 return head?.quarters&&{version:versionOf(head.quarters),configRevision:cfg.revision}
}
export async function execute(token,input,account,viewer=false){
 if(input?.type==='poll'&&!simulated){
   const result=await poll()
   if(result)return {result,saved:false}
 }
 const run=queue.then(()=>operate(token,input,account,viewer))
 queue=run.catch(()=>{})
 return run
}

export async function backupWorkspace(){
 const head=await readFirestoreDocument(indexKey)
 const revisions={}
 for(let path of Object.values(head?.pointers||{})){
   while(path&&!revisions[path]){
     const record=await readFirestoreDocument(path)
     if(!record)throw Error('Backup version not found')
     revisions[path]=record
     path=record.previous
   }
 }
 return {head,revisions}
}
