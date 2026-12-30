import {bindAccounts,initialRoster,personKey} from "./accounts.mjs"
import {directEngineering,isSoftware} from "./team-structure.mjs"
import {organizationForQuarter} from "@/lib/team-organization"
import {snapshotDir} from "@/lib/engineering/preview"
import {workspaceEnabled} from "@/lib/quarter-access"
import {alignmentTargets,sameTarget,validTarget} from './alignment.mjs'
import {buildCalendar} from './calendar.mjs'
import {importQ1Master,q1Period} from './q1-master.mjs'
import {packQuarter,packedNotice,sizeWarning,unpackQuarter} from './quarter-storage.mjs'
import {draftId,draftWrite,readDrafts,shelf} from './draft-storage.mjs'
import {documentIdFromParts} from '@/lib/storage/document-ids'
import {readFirestoreDocument,readFirestoreDocumentWithMetadata,commitFirestoreDocuments,FirestorePreconditionError,listFirestoreCollection,queryFirestoreCollection} from "@/lib/storage/firestore"
import {appendAdminEvent,readAdminConfig,prepareAdminConfigWrite} from "@/lib/admin/config"
import {landingPeriodId,periodStageLabel,settleEarlierPeriods} from "@/lib/period-stages"
import {localRuntime} from "@/lib/local-runtime"
import {DatabaseSync} from 'node:sqlite'
import {randomUUID,createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {admin,byId,clean,joinLabel,normalize,planAt,project,newQuarter,needsTeam,saveReports,canConfirm,confirmChange,validate,teamMembers,currentMonth,presentMonth,reportingMonth,reportsExpected,due,fail,rewords,retargets} from './model.mjs'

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
const sql=q=>sessions.prepare(q)
const ids=new Map()
const remember=n=>{if(n)ids.set(n,members.get(n)||hash('preview:'+n))}
if(simulated)for(const n of [admin,lead,...names])remember(n)
const uid=n=>ids.get(n)
/** A quarter as it was published at one point. It never changes, so it is taken apart and summed up once for everyone. */
function published({id,rev,body},path='quarterRevisions/'+randomUUID()){
 let db,summary
 return {id,rev,body,path,get db(){return db??=JSON.parse(body)},get summary(){return summary??=summarize(this.db)}}
}
const inOrder=quarters=>[...quarters.values()].sort((a,b)=>a.id<b.id?-1:1)
// What one request sees and changes. It is put together before the request is evaluated, and evaluating never waits for
// anything, so requests that are answered at the same time cannot see what others have not saved.
let work={quarters:new Map(),drafts:new Map()}
const draftsIn=(period,scope)=>[...work.drafts.values()].filter(r=>r.period===period&&(!scope||r.scope===scope))
 .sort((a,b)=>a.scope+a.unit<b.scope+b.unit?-1:1)
const keepDraft=row=>work.drafts.set(draftId(row),row)
const check=(ok,msg='该操作不在当前身份或季度的权限内',code)=>{if(!ok)fail(msg,code)}
/** Every quarter as published, to read only. */
const all=()=>Object.fromEntries(inOrder(work.quarters).map(q=>[q.id,q.db]))
/** The same to make changes in. An archived quarter only changes when it is the one to be reopened. */
const copies=period=>Object.fromEntries(inOrder(work.quarters).map(q=>[q.id,q.id!==period&&q.db.stage==='locked'?q.db:JSON.parse(q.body)]))
const publish=d=>work.quarters.set(d.period,published({id:d.period,rev:d.rev,body:JSON.stringify(d)}))
const administrator=actor=>simulated?actor===admin:users.get(actor)?.enabled===true&&users.get(actor).role==='super_admin'
// The lead and the members of Engineering itself are the CTO and the VPs. They act alike.
const direct=(d,actor,unit,month=presentMonth(d))=>unit==='eng'?teamMembers(planAt(d,month),unit).includes(actor):byId(planAt(d,month).teams,unit)?.lead===actor
// They maintain the master plan, create quarters and start them. Accounts, organization, closing
// and archiving stay with administrators, other teams' plans with their leads.
// A list entered for a later month applies from that month, for publishing, drafts and starting a quarter alike.
const director=(actor,d)=>direct(d,actor,'eng')
const steward=(actor,d)=>administrator(actor)||simulated&&director(actor,d)
const powers=(actor,d)=>({admin:administrator(actor),director:director(actor,d)})
const hasTeam=(d,actor,unit)=>steward(actor,d)||(unit==='eng'?director(actor,d):direct(d,actor,unit))
// Leading the team now decides. Someone who takes over next month, or did until last month, does not hold up the present lead.
const currentLead=(d,actor,unit,m)=>direct(d,actor,unit,m)&&direct(d,actor,unit)
const revision=(d,n)=>check(n===d.rev,'其他人已修改计划或组织，请重新核对。草稿仍保留。','stale')
const active=d=>['active','closing'].includes(d.stage)
function commit(d){
  validate(d)
  check(work.quarters.get(d.period)?.rev===d.rev,'版本已变化')
  d.rev++
  publish(d)
}
function personalDraftUnit(d,actor,unit){
 const old=work.drafts.get(draftId({period:d.period,scope:'personal',unit:uid(actor)}))
 if(old&&JSON.parse(old.body)?.groups?.some(o=>o.rows.some(r=>r.team===unit)))return uid(actor)
 return uid(actor)+':'+unit
}
// A team plan whose team has been merged or split since stays with its author, to copy from or to discard.
const orphaned=(d,actor,r)=>r?.author===actor&&!byId(planAt(d,presentMonth(d)).teams,r.unit)
function draftsFor(d,actor){
 const items={}
 for(const r of draftsIn(d.period)){
   const key=uid(actor)
   if(r.scope==='team'?!hasTeam(d,actor,r.unit)&&!orphaned(d,actor,r):r.unit!==key&&!r.unit.startsWith(key+':'))continue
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
 const view=planAt(d,presentMonth(d))
 const mine=view.teams.filter(t=>t.id!=='eng'&&teamMembers(view,t.id).includes(actor)).map(t=>t.id)
 const leftBehind=unit=>!mine.includes(unit)&&!listed(view).some(g=>g.personal&&g.owner===actor&&g.team===unit&&byId(view.teams,unit))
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
const landing=quarters=>buildCalendar([],[],inOrder(quarters).map(q=>q.summary)).defaultId
/**
 * Published OKRs are open to everyone, personal ones included. Drafts are not part of this.
 * have: the versions of the quarters a page already holds. Those are listed, but not sent again.
 */
function state(actor,period,have){
 const catalog={}, quarters={}
 for(const d of Object.values(snapshots))if(d.archive)catalog[d.period]=d
 for(const q of inOrder(work.quarters)){
   const supervisor=steward(actor,q.db)||director(actor,q.db)
   quarters[q.id]={version:q.path,supervisor}
   if(have?.[q.id]===q.path)delete catalog[q.id]
   else catalog[q.id]={...q.db,supervisor}
 }
 if(period)check(Object.hasOwn(catalog,period)||Object.hasOwn(quarters,period),'季度不存在，请从季度菜单重新选择')
 else period=landing(work.quarters)
 const d=work.quarters.get(period)?.db
 return {actor,simulated,isAdmin:administrator(actor),catalog,quarters,drafts:d?draftsFor(d,actor):{},people:[...ids.keys()].filter(enabled).sort(),
   version:version(),period,history:old?{count:old.records.length,digest:hash(old)}:null}
}
// Only published changes make other pages reload. Drafts are checked when they are opened or saved.
const versionOf=quarters=>quarters.reduce((n,q)=>n+q.rev,0)+':'+quarters.length
const version=()=>versionOf([...work.quarters.values()])
const draftUnit=(d,a,actor)=>a.scope==='team'?a.unit:a.scope==='progress'?uid(actor)+':'+a.month:personalDraftUnit(d,actor,a.unit)
const storedDraft=(d,a,actor)=>work.drafts.get(draftId({period:d.period,scope:a.scope,unit:draftUnit(d,a,actor)}))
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
 if(a.scope==='personal'&&a.body!==null)check(teamMembers(planAt(d,a.month),a.unit).includes(actor)&&teamMembers(planAt(d,presentMonth(d)),a.unit).includes(actor),'所属团队已变化，请核对后再保存')
 if(team&&!(a.body===null&&orphaned(d,actor,{...storedDraft(d,a,actor),unit})))check(steward(actor,d)||(unit==='eng'?director(actor,d):currentLead(d,actor,unit,a.month)),'请由当前 TL 管理团队草稿')
 check(d.stage!=='locked'&&(a.scope==='progress'||d.stage!=='closing'))
 check(['team','personal','progress'].includes(a.scope))
 const r=storedDraft(d,a,actor)
 check((r?.rev||0)===a.rev,'草稿已在其他窗口或由他人更新，请核对。','draft-conflict')
 check(JSON.stringify(a.body??null).length<300000,'草稿内容过长，请精简后再保存')
 if(a.scope==='personal'&&!JSON.parse(r?.body||'null')){
   // What was just saved may be a draft carried over from a former team. Its original has served its purpose.
   // Any other text left under a former team is still the only copy.
   const {team:only,leftBehind}=onlyTeam(d,actor), saved=rowKeys(a.body)
   if(only===a.unit)for(const old of draftsIn(d.period,'personal')){
     if(old.unit.startsWith(uid(actor)+':')&&leftBehind(old.unit.slice(uid(actor).length+1))&&rowKeys(JSON.parse(old.body)).some(k=>saved.includes(k)))keepDraft({...old,rev:old.rev+1,body:'null'})
   }
 }
 keepDraft({period:d.period,scope:a.scope,unit,rev:a.rev+1,author:actor,body:JSON.stringify(a.body??null)})
 return {rev:a.rev+1}
}
// Only the server-side handoff planner can create this marker. The ordinary
// workspace endpoint accepts JSON and cannot opt out of retirement checks.
const handoff=Symbol('organization handoff')
const written=body=>body?.groups?.some(o=>o.title?.trim()||o.rows?.some(r=>r.title?.trim()))
// Only shared team plans hold up a reorganization. A personal plan follows its
// author, a progress draft its KR.
function openTeamDraft(q,units){
 for(const r of draftsIn(q.period,'team')){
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
// Who is in which team in each month, and before the first one.
const rosters=d=>[0,1,2,3].map(month=>{
 const {teams}=planAt(d,month)
 return new Map(teams.map(t=>[t.id,{lead:t.lead,people:teamMembers({teams},t.id)}]))
})
// What someone entered for a later month stays entered as the difference it makes: who takes over, joins or leaves then.
// Everything else follows the team as it is now.
function carryRosters(d,m,was){
 // Month by month, so that an entry for June still counts from what May looks like now.
 for(let month=m+1;month<=3;month++)for(const [id,t] of rosters(d)[month-1]){
   const old=was[month-1].get(id), then=was[month].get(id)
   if(!old||!then||old.lead===t.lead&&same([...old.people].sort(),[...t.people].sort()))continue
   const entries=d.events.filter(e=>e.month===month).flatMap(e=>(e.teams||[]).filter(x=>x.id===id&&(x.lead||x.members)))
   if(!entries.length)continue
   const leaves=n=>old.people.includes(n)&&!then.people.includes(n)
   const lead=then.lead!==old.lead||leaves(t.lead)&&t.people.includes(then.lead)?then.lead:t.lead
   const entry=entries.at(-1)
   entry.members=clean([...t.people.filter(n=>!leaves(n)),...then.people.filter(n=>!old.people.includes(n))]).filter(n=>n!==lead)
   if(entries.some(x=>x.lead)||lead!==t.lead)entry.lead=lead
 }
}
// Changes that follow from an organization change are marked. In later months they are worked out again with every change
// made before, so they cover what was added since and never hold up an earlier month.
const derived=(source,by,changes,label)=>({month:source.month,at:source.at??Date.now(),by:source.by??by,byId:source.byId??uid(by),changes,affected:[],label,derived:true})
// Entries are in order also when two servers disagree on the time by a moment.
const clock=(d,step=0)=>d.events.reduce((at,e)=>Math.max(at,(e.at||0)+step),Date.now())
const followLabel='个人 OKR 随成员换组'
// Personal OKRs belong to the person. Someone left with a single team takes them there.
function followPeople(d,from,names,by,known=[]){
 const start=planAt(d,from)
 for(let month=from;month<=3;month++){
   const view=planAt(d,month), before=known.filter(e=>e.month===month&&e.label===followLabel)
   // Where it went, or the team that one is part of by now.
   const joined=id=>{for(let n=0,t;n<9&&(t=byId(view.orgTeams,id)?.mergedInto);n++)id=t;return id}
   const origin=g=>before.findLast(e=>byId(e.changes,g.id)), went=g=>joined(byId(origin(g)?.changes||[],g.id)?.team)
   // Someone moved the KR to another team after that.
   const decided=g=>d.events.some(e=>!e.derived&&e.month<=month&&e.at>origin(g)?.at&&byId(e.changes||[],g.id)?.team)
   const goes=g=>{
     const own=view.teams.filter(t=>t.id!=='eng'&&teamMembers(view,t.id).includes(g.owner)).map(t=>t.id)
     if(own.length===1)return own[0]
     // In several teams since, or in none. It stays where it went, and never in a team that is gone.
     if(own.includes(g.team)&&decided(g))return ''
     if(own.includes(went(g))||!own.length&&byId(view.teams,went(g)))return went(g)
     if(byId(view.teams,g.team))return ''
     return byId(view.teams,went(g))?went(g):own[0]??byId(view.teams,byId(start.plans,g.id)?.team)?.id
   }
   const changes=listed(view).filter(g=>g.personal&&(names.includes(g.owner)||went(g)||month>from&&teamMembers(start,(byId(start.plans,g.id)??g).team).includes(g.owner)))
     .map(g=>({g,team:goes(g)})).filter(x=>x.team&&x.team!==x.g.team)
   // Each move keeps the name and time of whoever entered it, not of whoever saves next.
   const entered=month>from?d.events.findLast(e=>e.month===month&&!e.derived&&e.teams?.some(t=>t.id!=='eng')):undefined
   const moves=new Map()
   for(const {g,team} of changes){
     const source=origin(g)??before.find(e=>e.changes.some(c=>byId(view.plans,c.id)?.owner===g.owner))??entered
     moves.set(source,[...(moves.get(source)||[]),{id:g.id,team,home:team}])
   }
   for(const [source,list] of moves){
     d.events.push({...derived({at:source?.at??clock(d),by:source?.by,byId:source?.byId,month},by,list,followLabel),personal:true})
   }
 }
}
const listed=view=>view.plans.filter(g=>!g.candidate&&g.team!=='pending')
const ownerIn=(view,g)=>g.mode!=='lead'?g.owner:needsTeam(g)?'':byId(view.teams,g.team)?.lead||''
// KRs that followed the lead of a team that is merged and would now follow someone else.
const stillLed=(before,after,merged,kept=[])=>listed(before).flatMap(g=>{
 const now=byId(after.plans,g.id), owner=ownerIn(before,g)
 return g.mode==='lead'&&!g.personal&&merged.has(g.team)&&!needsTeam(g)&&now&&ownerIn(after,now)!==owner&&
   (enabled(owner)&&teamMembers(after,now.team).includes(owner)||byId(kept,g.id)?.owner===owner)?[{id:g.id,mode:'person',owner,ownerId:uid(owner)}]:[]
})
const keptLabel='合并后仍由原负责人负责'
// A merge does not take work away from the person doing it. KRs that would follow the lead of the merged team stay with
// that person by name, until someone decides otherwise after the merge.
function keepOwners(d,merge,from,known=[]){
 const merged=new Set(merge.teams.filter(t=>t.mergedInto).map(t=>t.id)), own=e=>e.derived&&e.merge===merge.keepOwners
 const without={...d,events:d.events.filter(e=>!own(e)).map(e=>e===merge?{...e,teams:e.teams.filter(t=>!t.mergedInto)}:e)}
 for(let month=Math.max(from,merge.month);month<=3;month++){
   const at=d.events.indexOf(merge)
   const decided=new Set(d.events.slice(at+1).filter(e=>!e.derived&&e.month>=merge.month&&e.month<=month)
     .flatMap(e=>(e.changes||[]).filter(c=>c.mode||c.owner||c.team).map(c=>c.id)))
   // Whoever led both teams keeps the KRs as the lead. They pass on with the team, as the merge itself changed nothing.
   const then=planAt({...d,events:d.events.filter((e,i)=>i<=at||e.month<merge.month)},merge.month)
   const after=planAt(d,month)
   const passes=c=>{const g=byId(then.plans,c.id);return !!g&&ownerIn(then,g)===c.owner&&byId(after.plans,c.id).mode==='lead'}
   const changes=stillLed(planAt(without,month),after,merged,known.filter(e=>own(e)&&e.month===month).flatMap(e=>e.changes)).filter(c=>!decided.has(c.id)&&!passes(c))
   // Right after the merge, so that whatever is decided later in the same month still counts.
   if(changes.length)d.events.splice(at+1,0,{...derived({...merge,month},merge.by,changes,keptLabel),merge:merge.keepOwners})
 }
}
// All merges, following the KRs: one into a team that is merged itself comes first, whichever takes effect earlier.
// The one just entered counts from its own month, the others from the month after this.
function keepAllOwners(d,from,known,entered){
 const merges=d.events.filter(e=>e.keepOwners).sort((x,y)=>x.month-y.month)
 const feeds=(e,next)=>e!==next&&e.teams.some(t=>t.mergedInto&&next.teams.some(x=>x.mergedInto&&x.id===t.mergedInto))
 while(merges.length){
   const [e]=merges.splice(Math.max(0,merges.findIndex(next=>!merges.some(x=>feeds(x,next)))),1)
   keepOwners(d,e,e===entered?e.month:from,known)
 }
}
const wording=g=>JSON.stringify([g.personal?g.owner:null,g.team,normalize(g.title),normalize(g.criterion)])
const measure=g=>g.criteriaRevision||(g.criterion||g.title).trim()
const placed=(d,month)=>{
 const view=planAt(d,month)
 return new Map(listed(view).map(g=>[g.id,{unit:g.team,team:byId(view.teams,g.team)?.name,owner:g.owner}]))
}
const noteLabel='相同的 KR 注明来源'
// Two KRs with the same text in one team cannot be told apart. Whoever writes one is sent to the other. KRs that only meet
// because teams or people moved say where they came from. Versions up to v0.16.0 refuse to save a quarter that has both.
function tellApart(d,from,written,before,by,known=[]){
 for(let month=from;month<=3;month++)for(let round=0;round<9;round++){
   const rows=listed(planAt(d,month))
   if(new Set(rows.map(wording)).size===rows.length)break
   const first=new Map(), changes=[]
   // Moved by this change, or by one entered earlier that takes effect this month.
   const origins=[before[month-1],...(month>1?[placed(d,month-1)]:[])]
   if(month>from)origins.reverse()
   const noted=known.filter(e=>e.month===month&&e.label===noteLabel).flatMap(e=>e.changes)
   const came=g=>origins.map(places=>{const old=places.get(g.id);return old&&old.unit!==g.team?old.team:old&&g.personal&&old.owner!==g.owner?old.owner:''}).find(Boolean)||
     byId(noted,g.id)?.title.match(/（原 (.+?)(?: \d+)?）$/)?.[1]||''
   for(const g of rows.sort((x,y)=>!!came(x)-!!came(y))){
     const other=first.get(wording(g))
     if(!other){first.set(wording(g),g);continue}
     if((month===from||!came(g)&&!came(other))&&(written.has(g.id)||written.has(other.id))){
       const existing=written.has(g.id)?other:g
       fail((existing.terminated?'这条 KR 之前已终止，请直接恢复：':'本组已有相同的结果和验收标准，请使用已有 KR：')+existing.title)
     }
     const row=!!g.terminated===!!other.terminated||g.terminated?g:other
     const note=came(row)?'原 '+came(row):row.terminated?'已终止':String(round+2)
     changes.push({id:row.id,title:row.title.slice(0,900)+'（'+note+(came(row)&&round?' '+(round+1):'')+'）',...(row.criterion?.trim()||row.criteriaRevision?{}:{criteriaRevision:measure(row)})})
   }
   // The note is no new target, and it does not hide one that is entered for a later month.
   const pinned=changes.filter(c=>c.criteriaRevision), later=[]
   if(pinned.length)for(let n=month+1;n<=3;n++){const plans=planAt(d,n).plans;later.push([n,pinned.map(c=>[c.id,measure(byId(plans,c.id))])])}
   d.events.push({...derived({...known.find(e=>e.month===month&&e.label===noteLabel),month},by,changes,noteLabel),personal:changes.every(c=>byId(rows,c.id).personal)})
   for(const [n,keys] of later)for(const [id,key] of keys){
     if(measure(byId(planAt(d,n).plans,id))===key)continue
     const entry=d.events.filter(e=>e.month===n).flatMap(e=>(e.changes||[]).filter(c=>c.id===id&&(c.title||c.criterion))).at(-1)
     if(entry)entry.criteriaRevision=key
   }
 }
}
const objectiveKey=g=>JSON.stringify([g.home,g.personal?g.owner:null,normalize(g.group)])
// The KRs of one team, or of one person in it, that share an objective name belong to one objective, however they came
// together. The ones that were there first keep it, the others join. For later months this is worked out again like
// everything else that follows, so the objectives are two again when one of them gets another name before.
function joinObjectives(d,from,by,known=[]){
 for(let month=from;month<=3;month++){
   const open=()=>planAt(d,month).plans.filter(g=>!g.terminated)
   const groups=new Map()
   for(const g of open())groups.set(objectiveKey(g),[...(groups.get(objectiveKey(g))||[]),g])
   const shared=[...groups.values()].filter(list=>list.some(g=>g.objectiveId!==list[0].objectiveId))
   if(!shared.length&&!d.events.some(e=>e.month<=month&&e.label===joinLabel))continue
   const place=g=>JSON.stringify([objectiveKey(g),g.objectiveId])
   const earlier=new Map(month>1?planAt(d,month-1).plans.map(g=>[g.id,place(g)]):[])
   // When each KR got its present team, person and objective name by an entry of its own.
   const states=new Map(), moved=new Set()
   let turn=0
   for(const e of d.events.filter(e=>e.month<=month).sort((x,y)=>x.month-y.month)){
     turn++
     for(const c of e.changes||[]){
       if(e.derived){if(c.home)moved.add(c.id);continue}
       if(c.home)moved.delete(c.id)
       const old=states.get(c.id)||{}, now={...old,home:c.home??old.home,group:c.group??old.group,owner:c.owner??old.owner,personal:c.personal??old.personal}
       if(now.home!==old.home||now.group!==old.group||now.personal&&now.owner!==old.owner)now.turn=turn
       states.set(c.id,now)
     }
   }
   const order=g=>[earlier.get(g.id)===place(g)?0:1,moved.has(g.id)||states.get(g.id)?.home!==g.home?1:0,states.get(g.id)?.turn??0]
   const before=known.filter(e=>e.month===month&&e.label===joinLabel), events=new Map()
   const entry=source=>{
     if(!events.has(source))events.set(source,derived({at:source?.at??clock(d),by:source?.by,byId:source?.byId,month},by,[],joinLabel))
     return events.get(source)
   }
   for(const list of shared){
     const [first,...rest]=list.map(g=>({g,at:order(g)})).sort((x,y)=>x.at[0]-y.at[0]||x.at[1]-y.at[1]||x.at[2]-y.at[2]).map(x=>x.g)
     for(const row of rest){
       if(row.objectiveId===first.objectiveId)continue
       entry(before.findLast(e=>byId(e.changes,row.id))).changes.push({id:row.id,objectiveId:first.objectiveId,
         // A personal KR that followed its old objective keeps what it was aligned with.
         ...(row.personal&&row.inherited&&!same(row.objectiveTarget,first.objectiveTarget)?{overrideTarget:row.objectiveTarget??{kind:'none'}}:{})})
     }
   }
   d.events.push(...events.values())
   // One objective can end up in several teams. Each personal goal follows the part its own team received, also when it
   // was written for a later month.
   const view=planAt(d,month), left=new Set(view.plans.filter(g=>!g.terminated).map(g=>JSON.stringify([g.objectiveId,g.home])))
   const ids=new Map(), became=new Map(), homes=new Map(view.plans.map(g=>[g.id,g.home]))
   for(const e of d.events.filter(e=>e.month<=month).sort((x,y)=>x.month-y.month))for(const c of e.changes||[])if(c.objectiveId){
     if(e.label===joinLabel&&ids.has(c.id)&&ids.get(c.id)!==c.objectiveId)for(const home of [homes.get(c.id),'any'])became.set(JSON.stringify([ids.get(c.id),home]),c.objectiveId)
     ids.set(c.id,c.objectiveId)
   }
   const follows=(link,home)=>{
     if(link?.kind!=='o')return null
     let id=link.id
     for(let n=0,next;n<9&&!left.has(JSON.stringify([id,home]));n++){
       // Someone who left the team stays aligned with its objective, whatever that is part of by now.
       next=became.get(JSON.stringify([id,home]))??(view.plans.some(g=>!g.terminated&&g.objectiveId===id)?undefined:became.get(JSON.stringify([id,'any'])))
       if(!next)break
       id=next
     }
     return id===link.id?null:{kind:'o',id}
   }
   for(const g of listed(view).filter(g=>g.personal)){
     const goal=follows(g.objectiveTarget,g.home), own=follows(g.overrideTarget,g.home)
     if(!goal&&!own)continue
     const target=[...events.values()].find(e=>byId(e.changes,g.id))??entry(before.findLast(e=>byId(e.changes,g.id)||e.objectiveLinks?.some(l=>l.objectiveId===g.objectiveId)))
     if(!d.events.includes(target))d.events.push(target)
     if(own){
       const patch=byId(target.changes,g.id)
       if(patch)patch.overrideTarget=own
       else target.changes.push({id:g.id,overrideTarget:own})
     }
     if(goal&&![...events.values()].some(e=>e.objectiveLinks?.some(l=>l.objectiveId===g.objectiveId)))(target.objectiveLinks??=[]).push({objectiveId:g.objectiveId,target:goal})
   }
 }
}
const same=(a,b)=>a===b||JSON.stringify(a??null)===JSON.stringify(b??null)
// What is worked out again after a month. Objectives that are one by now stay one.
const following=(d,from)=>d.events.filter(e=>e.derived&&e.month>(e.label===joinLabel?Math.max(from,presentMonth(d)):from))
// What follows from the organization is worked out again with every change. Repeating that until nothing moves any more
// shows the result at once, instead of after the next save of somebody else.
function settle(d,m,by){
 const from=d.stage==='setting'?0:Math.min(m,presentMonth(d))
 const text=list=>JSON.stringify(list.map(e=>JSON.stringify([e.month,e.label,e.merge,e.changes.map(c=>JSON.stringify(c)).sort(),e.objectiveLinks])).sort())
 for(let n=0;n<4;n++){
   const known=following(d,from), places=[1,2,3].map(month=>placed(d,month))
   d.events=d.events.filter(e=>!known.includes(e))
   keepAllOwners(d,from+1,known)
   followPeople(d,Math.max(from,1),[],by,known)
   joinObjectives(d,Math.max(from,1),by,known)
   tellApart(d,Math.max(from,1),new Set(),places,by,known)
   if(text(following(d,from))===text(known))break
 }
}
// Work cannot stay with a team that ends later. Saying which one helps more than asking for a team.
function checkPlaces(d,from){
 for(let month=from;month<=3;month++){
   const {teams,orgTeams,plans}=planAt(d,month)
   const gone=plans.flatMap(g=>[g.team,g.home]).map(id=>!byId(teams,id)&&byId(orgTeams,id)).find(t=>t?.retired)
   check(!gone,gone&&gone.name+' 从 '+(3*(Number(d.period.at(-1))-1)+month)+' 月起撤销，请选择其他团队，或先调整该月的安排')
 }
}
// The objective a team KR belonged to when it was last with this team, unless that one has another name by now.
function formerObjective(d,m,prev,g,rows){
 let home='', id
 for(const e of d.events.filter(e=>e.month<=m).sort((x,y)=>x.month-y.month)){
   const c=byId(e.changes||[],prev.id)
   if(!c)continue
   home=c.home??home
   if(c.objectiveId&&home===g.home)id=c.objectiveId
 }
 return id&&id!==prev.objectiveId&&!rows.some(x=>x.id!==prev.id&&x.objectiveId===id&&x.home===g.home&&objectiveKey(x)!==objectiveKey(g))?id:undefined
}
function change(d,actor,m,a){
 const {teams,all:rows}=project(d,m), before=[1,2,3].map(month=>placed(d,month)), was=a.teams?rosters(d):null, today=presentMonth(d)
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
     const later=q.events.filter(e=>(future||e.month>m)&&!e.derived)
     check(!later.some(e=>e.teams?.some(t=>involved.has(t.id)||byId(diffs,t.id))||e.changes?.some(g=>
       (future||diffs.length)&&[g.home,g.team,g.suggest].includes(source)||!future&&(affected.has(g.id)||Object.hasOwn(g,'owner')&&byId(personal,g.id)))),
       q.period+' 存在后续组织或 KR 调整，请先核对')
     // Work that came with an earlier merge is stored under the team it came from.
     check(!future||!byId(updated,source)?.retired||![1,2,3].some(month=>project(q,month).all.some(g=>belongsTo(g,source))),q.period+' 存在后续组织或 KR 调整，请先核对')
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
   if(prev?.master&&!needsTeam(prev)&&c.team==='eng'&&!c.awaiting)return {...c,awaiting:false,suggest:''}
   // A KR the team wrote itself goes over completely, so that the lead who receives it can change it.
   return prev&&!prev.personal&&!prev.master&&c.team&&c.team!=='eng'&&c.team!==prev.team&&c.home===undefined&&prev.home===prev.team?{...c,home:c.team}:c
 })
 // A later month already decides this field, so an earlier edit would look saved and change nothing. Teams and KRs can
 // have one person in charge now and another entered for a month still to come.
 if(!a[handoff]){
   const fields=(item,kind)=>Object.keys(item).filter(k=>kind==='teams'?['mergedInto','retired'].includes(k):!['id','ownerId','objectiveId','criteriaRevision','restated'].includes(k))
   // Stopping or restoring is also possible when the later month already is in that state.
   const settled=(month,item)=>!!byId(project(d,month).all,item.id)?.terminated===!!item.terminated
   for(const [kind,list] of [['teams',diffs],['changes',changes]])for(const item of list){
     const current=byId(kind==='teams'?teams:rows,item.id)
     const later=d.events.find(e=>e.month>m&&!e.derived&&e[kind]?.some(x=>x.id===item.id&&fields(item,kind).some(k=>Object.hasOwn(x,k)&&!(e.month>today&&['mode','owner','editors'].includes(k)&&(!item.team||item.team===current?.team||x.team))&&!same(current?.[k],item[k])&&!(['terminated','reason'].includes(k)&&Object.hasOwn(item,'terminated')&&settled(e.month,item)))))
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
   // Later months may repeat the objective it had before.
   for(const e of d.events)if(e.month>m)for(const x of e.changes||[])if(x.id===prev.id)delete x.objectiveId
   // Called off before it took effect: as if it had never been handed over.
   const then=m>today&&byId(planAt(d,m-1).plans,prev.id)
   if(then&&objectiveKey(then)===key){Object.assign(patch,{objectiveId:then.objectiveId,overrideTarget:then.overrideTarget??null});return}
   if(!handed.has(key))handed.set(key,randomUUID())
   patch.objectiveId=handed.get(key)
   const targets=alignmentTargets(rows,personalRows,g.team,g.owner)
   if(!prev.inherited){
     // An objective of the former team, or a KR of the new owner, means nothing here.
     if(prev.overrideTarget)patch.overrideTarget=validTarget(prev.overrideTarget,targets,true)?prev.overrideTarget:{kind:'none'}
     return
   }
   const kept=prev.objectiveTarget&&validTarget(prev.objectiveTarget,targets)?prev.objectiveTarget:null
   if(kept)defaults.set(patch.objectiveId,{kind:kept.kind,id:kept.id})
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
      check(teamMembers(project(d,presentMonth(d)),unit).includes(actor)&&g.personal&&!g.master&&g.owner===actor&&(!prev||prev.owner===actor&&prev.latestOwner===actor)&&g.home===unit&&teamMembers({teams},unit).includes(actor))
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
   if(!g.personal&&prev&&g.home!==prev.home){
     const former=formerObjective(d,m,prev,g,rows)
     if(former){
       patch.objectiveId=former
       // Whoever was aligned with it and went along to the other team's objective comes back as well.
       const back=t=>t?.kind==='o'&&t.id===prev.objectiveId, near=personalRows.filter(x=>x.home===g.home)
       for(const e of d.events.filter(e=>e.label===joinLabel&&e.month<=m)){
         e.objectiveLinks=e.objectiveLinks?.filter(l=>!(back(l.target)&&near.some(x=>x.objectiveId===l.objectiveId)))
         for(const x of e.changes)if(back(x.overrideTarget)&&byId(near,x.id))delete x.overrideTarget
       }
     }
   }
   if(!prev||c.mode||c.owner)patch.ownerId=g.mode==='person'?uid(g.owner):null
   delete patch.restated
   // Forms send the team along. Only a different one is a decision about it.
   if(prev&&patch.team===prev.team)delete patch.team
   // A personal KR stays where it is given to someone, wherever the former owner goes.
   if(prev?.personal&&g.owner!==prev.owner)Object.assign(patch,{team:unit,home:g.home})
   // The note that it was stopped was only there to tell it from a KR with the same text.
   if(c.terminated===false&&prev.terminated&&!c.title&&/（已终止）$/.test(prev.title)&&d.events.some(e=>e.label===noteLabel&&byId(e.changes,c.id)))patch.title=prev.title.replace(/（已终止）$/,'（已恢复）')
   if(prev&&['title','criterion'].some(k=>c[k]!==undefined&&c[k]!==prev[k])&&(m>1||d.reports.some(r=>r.id===c.id))){
     // Rewording keeps reports valid, those still to come for earlier months included. Different figures are taken as a new target unless the editor says otherwise.
     // Until something is filed the criterion itself is the measure, so a slip that is put right again leaves no trace.
     if(rewords(prev,c)&&(c.restated??retargets(prev,c))){
       if(prev.criteriaRevision||d.reports.some(r=>r.id===c.id))patch.criteriaRevision='v'+(d.rev+1)
     }else if((!prev.criteriaRevision||d.events.some(e=>e.derived&&byId(e.changes,c.id)?.criteriaRevision===prev.criteriaRevision))&&(g.criterion||g.title).trim()!==prev.criteriaKey)patch.criteriaRevision=prev.criteriaKey
   }
   return patch
 })
 // A stopped KR goes along when its objective gets a new name. Otherwise the old name would stay behind with it.
 // A KR that leaves for another team or person takes no name along.
 for(const x of rows)if(x.terminated&&!byId(patches,x.id)){
   const names=rows.filter(y=>!y.terminated&&objectiveKey(y)===objectiveKey(x)).map(y=>{const p=byId(patches,y.id);return p&&!(p.home&&p.home!==y.home)&&!(y.personal&&p.owner&&p.owner!==y.owner)?p.group:undefined})
   if(names.length&&names.every(n=>n===names[0])&&names[0]&&names[0]!==x.group)patches.push({id:x.id,group:names[0]})
 }
 const merged=new Set(diffs.filter(t=>t.mergedInto).map(t=>t.id))
 for(const c of a[handoff]?[]:changes)if(!byId(rows,c.id))for(let month=m+1;month<=3;month++){
   const team=byId(planAt(d,month).orgTeams,c.team||c.home)
   check(!team?.retired,team&&team.name+' 从 '+(3*(Number(d.period.at(-1))-1)+month)+' 月起撤销，不能再新增 KR，请联系管理员')
 }
 const known=following(d,m), upcoming=[2,3].filter(month=>month>m).map(month=>planAt(d,month).plans)
 d.events=d.events.filter(e=>!known.includes(e))
 const event={month:m,at:clock(d,1),by:actor,byId:uid(actor),changes:patches,teams:diffs,people:a.people||[],label:a.label,
  affected:rows.filter(r=>r.mode==='lead'&&!needsTeam(r)&&diffs.some(t=>t.id===r.team&&t.lead)).map(r=>r.id),personal:changes.length?changes.every(c=>(byId(rows,c.id)??c).personal):a.action==='personal'}
 if(merged.size&&a.keepOwners)event.keepOwners='v'+(d.rev+1)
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
 // Renaming a whole objective to a name in use is refused. Moving one KR under another objective of the same team is not.
 if(a.action!=='edit'){
   const now=planAt(d,m).plans.filter(g=>!g.terminated)
   for(const c of patches){
     const prev=byId(rows,c.id), g=byId(now,c.id)
     if(!prev||!g||prev.terminated||normalize(prev.group)===normalize(g.group)||prev.home!==g.home||prev.personal&&prev.owner!==g.owner)continue
     check(!now.some(x=>x.objectiveId!==g.objectiveId&&objectiveKey(x)===objectiveKey(g)),'不同目标名称重复，请重命名后发布：'+g.group)
   }
 }
 // An entry for a later month that only repeats what is true now decides nothing. It goes along with who does the KR from now on.
 for(const [i,then] of upcoming.entries()){
   const month=m+1+i, repeats=(id,k)=>d.events.some(e=>e.month===month&&!e.derived&&Object.hasOwn(byId(e.changes||[],id)||{},k))
   const list=a[handoff]?[]:patches.flatMap(p=>{
     const prev=byId(rows,p.id), next=byId(then,p.id)
     if(!prev||!next||p.team&&p.team!==prev.team||next.team!==prev.team)return []
     const person=(p.mode||p.owner)&&(repeats(p.id,'mode')||repeats(p.id,'owner'))&&next.mode===prev.mode&&(prev.mode==='lead'||next.owner===prev.owner)
     const editors=p.editors&&repeats(p.id,'editors')&&same(next.editors,prev.editors)
     return person||editors?[{id:p.id,...(person?{mode:p.mode??prev.mode,owner:p.owner??prev.owner,ownerId:p.ownerId??null,...(prev.personal&&repeats(p.id,'overrideTarget')?{overrideTarget:p.overrideTarget??null}:{})}:{}),...(editors?{editors:p.editors}:{})}]:[]
   })
   if(list.length)d.events.push({month,at:event.at,by:actor,byId:uid(actor),changes:list,affected:[],label:a.label,personal:event.personal})
 }
 if(diffs.length)carryRosters(d,m,was)
 // Someone added to a team that is already due to merge later goes along with it.
 for(const t of diffs)for(const e of t.mergedInto?[]:d.events.filter(e=>e.month>m)){
   const merge=e.teams?.find(x=>x.id===t.id&&x.mergedInto)
   if(merge)joinRoster(d,e.month,merge.mergedInto,[t.lead,...(t.members||[])].filter(n=>n&&!teamMembers({teams},t.id).includes(n)),actor)
 }
 keepAllOwners(d,m+1,known,event)
 // Everyone in a team whose people changed, before or after.
 const people=clean(diffs.filter(t=>t.id!=='eng'&&(t.lead||t.members||t.retired||t.mergedInto)).flatMap(t=>[...teamMembers({teams},t.id),...teamMembers({teams:updated},t.id)]))
 followPeople(d,m,people,actor,known)
 joinObjectives(d,m,actor,known)
 const written=new Set(changes.filter(c=>{const prev=byId(rows,c.id);return !prev||['title','criterion'].some(k=>c[k]!==undefined&&normalize(c[k])!==normalize(prev[k]))||c.terminated===false}).map(c=>c.id))
 tellApart(d,m,written,before,actor,known)
 if(diffs.length||m>today)settle(d,m,actor)
 if(diffs.length||changes.some(c=>c.team))checkPlaces(d,m)
 return {diffs,people}
}
function act(a,actor,config,bindings){
 const live=a.type==='draft'?all():copies(a.period),d=live[a.period],m=a.month
 if(a.type==='importQ1'){
   check(!simulated&&administrator(actor)&&a.adminCommand&&a.period===q1Period)
   check(!d&&!config.periods.some(p=>p.id===q1Period),'Q1 已存在，请刷新并核对季度')
   const read=name=>JSON.parse(readFileSync(join(snapshotDir(),name),'utf8'))
   const roster=initialRoster(organizationForQuarter(config,q1Period),bindings,actor,q1Period)
   const first=importQ1Master(read('plan.json'),read('q1-en.json'),roster,actor)
   publish(first)
   return
 }
 if(!simulated&&a.type==='create'&&!Object.keys(live).length){
   check(administrator(actor)&&/^20\d{2}-q[1-4]$/.test(a.id)&&a.id>archiveIds.at(-1),'请选择最后一个历史季度之后的季度')
   const first=newQuarter(a.id,initialRoster(organizationForQuarter(config,a.id),bindings,actor,a.id),actor)
   validate(first)
   publish(first)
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
   publish(next)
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
   const {diffs,people}=change(d,actor,m,a)
   if(a.draft)draft(d,{...a.draft,unit:a.unit,body:null},actor)
   if(diffs.length){
     // Rebase future opening rosters, retaining each quarter's own dated changes.
     let prior=d
     for(const future of Object.values(live).filter(x=>x.period>d.period)){
       if(future.stage==='locked'){prior=future;continue}
       const merges=diffs.filter(t=>t.mergedInto)
       const before=[1,2,3].map(month=>planAt(future,month)), places=[1,2,3].map(month=>placed(future,month)), was=rosters(future)
       const known=following(future,0)
       future.events=future.events.filter(e=>!known.includes(e))
       const event={label:'继承 '+d.period+' 的组织调整',month:1,by:actor,at:clock(future,1),affected:[],changes:[]}
       const led=new Map(future.startTeams.map(t=>[t.id,t.lead]))
       future.startTeams=project(prior,3).orgTeams
       // Work kept by the lead of a team that merges before this quarter passes on when that team gets a new lead until then.
       for(const e of future.events)for(const c of e.led?e.changes:[]){
         const lead=byId(future.startTeams,e.led[c.id])?.lead
         if(c.owner===led.get(e.led[c.id])&&lead!==c.owner&&enabled(lead))Object.assign(c,{owner:lead,ownerId:uid(lead)})
       }
       future.people=clean([...future.people,...future.startTeams.map(t=>t.lead)])
       future.events.push(event)
       carryRosters(future,0,was)
       for(const t of merges)joinRoster(future,1,t.mergedInto,clean(before.flatMap(view=>teamMembers(view,t.id))),actor)
       if(a.keepOwners){
         const merged=new Set(merges.map(t=>t.id))
         for(const month of [1,2,3]){
           const changes=stillLed(before[month-1],planAt(future,month),merged)
           if(changes.length)future.events.push({month,at:event.at,by:actor,byId:uid(actor),changes,affected:[],label:keptLabel,
             led:Object.fromEntries(changes.map(c=>[c.id,byId(before[month-1].plans,c.id).team]))})
         }
       }
       keepAllOwners(future,1,known)
       followPeople(future,1,clean([...people,...merges.flatMap(t=>before.flatMap(view=>teamMembers(view,t.id)))]),actor,known)
       joinObjectives(future,1,actor,known)
       tellApart(future,1,new Set(),places,actor,known)
       settle(future,1,actor)
       checkPlaces(future,1)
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
 if(!a[handoff]?.preview&&!['draft','poll','draftState'].includes(a.type))response.state=state(actor,a.type==='create'?a.id:a.period,a.have)
 return response
}

const users=new Map()
const enabled=actor=>simulated&&(actor===admin||actor===lead)||users.get(actor)?.enabled===true
function seatPreview(cfg){
 users.clear()
 for(const u of cfg.users){
   const email=u.email.toLowerCase()
   const name=roster.get(email)||u.displayName
   if(!name||name===admin||name===lead||!roster.get(email)&&members.has(name)&&members.get(name)!==hash(email))continue
   if(users.has(name)&&users.get(name).email!==u.email){users.set(name,{enabled:false});continue}
   users.set(name,u)
   if(u.enabled){members.set(name,hash(email));remember(name)}
 }
}
export async function identity(token){
 if(!simulated)return null
 const actor=sql("SELECT actor FROM sessions WHERE id=?").get(token||'')?.actor||lead
 const config=await readAdminConfig()
 seatPreview(config)
 const u=actor===admin?config.users.find(u=>u.role==='super_admin'&&u.enabled):users.get(actor)
 if(actor===lead)return {email:'preview@example.invalid',name:lead}
 return u?.enabled?{email:u.email,name:u.displayName}:null
}
const indexKey=simulated&&process.env.OKR_LAB_TEST==='1'?'quarterWorkspace/acceptance':'quarterWorkspace/index'
// A revision never changes once written, so each is read once, also when many ask for a new one at the same time.
// Every stored quarter is read through here, compressed or not.
const revisions=new Map()
function readRevision(path){
 if(!revisions.has(path)){
   const reading=readFirestoreDocument(path).then(doc=>{
     if(!doc)throw Error('数据版本不完整，已停止写入')
     return doc.quarter?published(unpackQuarter(doc.quarter),path):{draft:doc.draft,path}
   })
   reading.catch(()=>revisions.delete(path))
   revisions.set(path,reading)
 }
 return revisions.get(path)
}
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
  .filter(([id])=>id.startsWith("quarter-")).map(async([,path])=>(await readRevision(path)).summary)):seed.map(d=>published(d).summary))
 return catalogFor(cfg,entries)
}

async function quarterAt(head,period){
 const pointer=head?.pointers['quarter-'+period]
 const quarter=pointer?await readRevision(pointer):seed.find(q=>q.id===period)
 check(quarter,'未找到季度，请刷新')
 return quarter
}
/** One quarter as published, to read only. */
export async function readQuarter(period){
 const quarter=await quarterAt(await readFirestoreDocument(indexKey),period)
 return quarter.db??JSON.parse(quarter.body)
}

// Admin read model. Do not open a simulated session or write a workspace on GET.
export async function workspaceRoster(period,config,month=1){
 const head=await readFirestoreDocument(indexKey)
 const db=JSON.parse((await quarterAt(head,period)).body)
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
 // What is entered for the months after this one, so that a planned change does not look lost.
 const upcoming=[]
 for(let n=month+1;n<=3;n++){
   const was=project(db,n-1), then=project(db,n)
   for(const t of was.teams){
     const next=byId(then.orgTeams,t.id), before=teamMembers(was,t.id), after=teamMembers(then,t.id)
     const added=after.filter(x=>!before.includes(x)).length, removed=before.filter(x=>!after.includes(x)).length
     const parts=next?.mergedInto?['并入 '+byId(then.orgTeams,next.mergedInto)?.name]:!next||next.retired?['撤销']:
       [next.name!==t.name&&'改名为 '+next.name,next.lead!==t.lead&&'负责人改为 '+next.lead,(added||removed)&&'成员 +'+added+' / −'+removed].filter(Boolean)
     if(parts.length)upcoming.push({id:t.id,month:n,summary:parts.join('，')})
   }
   for(const t of then.teams)if(!byId(was.teams,t.id))upcoming.push({id:t.id,month:n,summary:'新增 '+t.name})
 }
 const workload=Object.fromEntries(teams.map(t=>{
   const krs=view.rows.filter(g=>g.team===t.id&&!g.terminated&&!needsTeam(g))
   return [t.id,{krs:krs.length,led:krs.filter(g=>g.mode==='lead').length,personal:view.personalRows.filter(g=>g.team===t.id&&!g.terminated).length}]
 }))
 return {teams,chiefs,history,upcoming,workload,current,people,rev:db.rev,stage:db.stage,present:presentMonth(db),view,emails,month}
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
/** The current revisions: the quarters, and the drafts that earlier versions of the app kept in the index. */
async function currentRevisions(head){
 const pointers=Object.entries(head?.value.pointers||{})
 const entries=await Promise.all(pointers.map(([,path])=>readRevision(path)))
 // Superseded revisions would otherwise pile up for as long as this instance lives.
 const paths=new Set(pointers.map(([,path])=>path))
 for(const path of revisions.keys())if(!paths.has(path))revisions.delete(path)
 const quarters=new Map(), olderDrafts=new Map()
 pointers.forEach(([key],i)=>{
   if(entries[i].draft)olderDrafts.set(key.slice('draft-'.length),entries[i])
   else quarters.set(entries[i].id,entries[i])
 })
 return {quarters,olderDrafts}
}
/** The drafts a request can need: a person's own and the team plans, those of later quarters as well when teams change. */
function shelvesFor(input,person,quarters){
 const period=input.period||input.type==='load'&&landing(quarters)
 if(!person||input.type==='poll'||!quarters.has(period))return []
 if(['draft','draftState'].includes(input.type))return [input.scope==='team'?shelf(period):shelf(period,person)]
 return [shelf(period,person),...[...quarters.keys()].filter(id=>id===period||input.type==='change'&&id>period).map(id=>shelf(id))]
}
const report=(...entries)=>{for(const entry of entries)if(entry)console.warn(JSON.stringify(entry))}
const attempts=10
async function operate(token,input,account,viewer){
 if(!simulated)check(typeof account==='string'&&account,'需要已验证的账号')
 for(let attempt=0;attempt<attempts;attempt++){
  // Whatever changes a quarter meets at one index document. Spread the retries of a busy moment.
  if(attempt)await new Promise(resolve=>setTimeout(resolve,Math.min(1000,40*2**attempt)*Math.random()))
  let [cfg,head]=await Promise.all([readAdminConfig(),readFirestoreDocumentWithMetadata(indexKey)])
  const {quarters:stored,olderDrafts}=await currentRevisions(head)
  const quarters=head?stored:new Map(seed.map(q=>[q.id,published(q)]))
  for(const q of stored.values())report(packedNotice(q))
  if(input.type==='create')check(!cfg.periods.some(p=>p.id===input.id),'该季度已存在')
  const {bindings,directory:accounts}=simulated?{}:bindAccounts(cfg,head?.value.bindings)
  // Accounts can change while this request waits for its drafts, so they are set again right before it is evaluated.
  const seat=()=>{
    if(simulated)return seatPreview(cfg)
    users.clear()
    for(const [name,u] of accounts){users.set(name,u);members.set(name,personKey(u.email));remember(name)}
  }
  seat()
  if(!simulated){
    if(input.type==='importQ1'){
      check(input.adminCommand&&users.get(bindings[personKey(account)])?.role==='super_admin')
      const [snapshot,drafts,notes]=await Promise.all([
        readFirestoreDocument('okrPeriodSnapshots/'+documentIdFromParts([q1Period])),
        queryFirestoreCollection('okrDrafts','periodId',q1Period,1),
        queryFirestoreCollection('okrProgressNotes','periodId',q1Period,1)
      ])
      check(!snapshot&&!drafts.length&&!notes.length,'Q1 已有团队记录、草稿或进展，请先核对，未接入工作台')
    }
    check(quarters.size||input.type==='create'||input.type==='importQ1','请管理员先在周期管理中创建季度')
  }
  const person=simulated?uid(input.type==='login'?input.name:sql('SELECT actor FROM sessions WHERE id=?').get(token)?.actor??lead):viewer?'':personKey(account)
  const storedDrafts=await readDrafts(shelvesFor(input,person,quarters),olderDrafts)
  seat()
  work={quarters:new Map(quarters),drafts:new Map(Array.from(storedDrafts,([id,{draft}])=>[id,draft]))}
  const response=evaluate(token,input,account,cfg,bindings,viewer)
  const after=inOrder(work.quarters), changed=after.filter(q=>q!==stored.get(q.id)), drafts=work.drafts
  if(input[handoff]?.preview)return response
  if(input.type==='poll')response.result.configRevision=cfg.revision
  if(response.state)response.state.staff=Array.from(users.entries()).filter(([n,u])=>u.enabled&&uid(n)).map(([n])=>n)
  const by=simulated?uid(input.actor||lead):personKey(account)
  const saved=[...drafts].filter(([id,draft])=>draft!==storedDrafts.get(id)?.draft)
  const writes=saved.map(([id,draft])=>draftWrite(draft,storedDrafts.get(id),by))
  let settled
  if(changed.length||simulated&&!head){
    const pointers={...head?.value.pointers}
    // A plan that is published now must not come back as a draft in an earlier version after a rollback.
    for(const [id] of saved)delete pointers['draft-'+id]
    for(const {id,rev,body,path} of changed){
      const quarter=packQuarter({id,rev,body}), key='quarter-'+id
      report(sizeWarning(quarter),packedNotice({id,body}))
      writes.push({path,value:{quarter,previous:pointers[key]||null,modifiedAt:new Date().toISOString(),by},currentDocument:{exists:false}})
      pointers[key]=path
    }
    // Quarters from before the workspace keep their stage in the admin config. Move them in the same commit.
    settled=!simulated&&input.type==='phase'&&input.to==='active'&&await prepareAdminConfigWrite(
      config=>({...config,periods:settleEarlierPeriods(config.periods,input.period,archiveIds,after.map(q=>q.id))}))
    if(settled)writes.push(settled)
    writes.push({path:indexKey,value:{pointers,...(simulated?{}:{bindings}),quarters:after.map(q=>q.summary),revision:(head?.value.revision||0)+1},currentDocument:head?{updateTime:head.updateTime}:{exists:false}})
  }
  if(writes.length){
    try{await commitFirestoreDocuments(writes)}
    catch(e){
      if(!(e instanceof FirestorePreconditionError))throw e
      check(attempt<attempts-1,'保存的人较多，请稍后再试','busy')
      continue
    }
    response.saved=true
    for(const q of changed)revisions.set(q.path,Promise.resolve(q))
    // Whoever moved the quarter, and from whichever page, administrators find it in their log.
    if(!simulated&&input.type==='phase')await appendAdminEvent({type:'config.update',actor:accounts.get(bindings[personKey(account)])?.displayName||account,status:'ok',
      message:input.period.toUpperCase().replace('-',' ')+' → '+periodStageLabel(input.to,'zh'),details:['periods']}).catch(()=>{})
    if(settled)cfg=settled.value
  }
  if(response.state){
   if(viewer)response.state.viewer=true
   response.state.configRevision=cfg.revision
   response.state.calendar=catalogFor(cfg,after.map(q=>q.summary))
  }
  return response
 }
}
// Checking for news must not wait behind saves, nor hold them up.
async function poll(){
 const [cfg,head]=await Promise.all([readAdminConfig(),readFirestoreDocument(indexKey)])
 return head?.quarters&&{version:versionOf(head.quarters),configRevision:cfg.revision}
}
let queue=Promise.resolve()
export async function execute(token,input,account,viewer=false){
 if(input?.type==='poll'&&!simulated){
   const result=await poll()
   if(result)return {result,saved:false}
 }
 // Whatever changes a quarter waits in line, which spares this server conflicts with itself. Reading and drafts go ahead.
 if(['load','draft','draftState'].includes(input?.type))return operate(token,input,account,viewer)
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
 return {head,revisions,drafts:await listFirestoreCollection('quarterDrafts')}
}
