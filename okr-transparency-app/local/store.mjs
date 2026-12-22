import {bindAccounts,initialRoster,personKey} from "./accounts.mjs"
import {directEngineering,isSoftware} from "./team-structure.mjs"
import {organizationForQuarter} from "@/lib/team-organization"
import {snapshotDir} from "@/lib/engineering/preview"
import {workspaceEnabled} from "@/lib/quarter-access"
import {teamTargets,validTarget} from './alignment.mjs'
import {buildCalendar} from './calendar.mjs'
import {importQ1Master,q1Period} from './q1-master.mjs'
import {documentIdFromParts} from '@/lib/storage/document-ids'
import {readFirestoreDocument,readFirestoreDocumentWithMetadata,commitFirestoreDocuments,FirestorePreconditionError,queryFirestoreCollection} from "@/lib/storage/firestore"
import {readAdminConfig} from "@/lib/admin/config"
import {localRuntime} from "@/lib/local-runtime"
import {DatabaseSync} from 'node:sqlite'
import {randomUUID,createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {admin,byId,clean,normalize,project,newQuarter,needsTeam,saveReports,canConfirm,confirmChange,validate,teamMembers} from './model.mjs'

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
CREATE TABLE IF NOT EXISTS versions(period TEXT,rev INTEGER,actor TEXT,stamp INTEGER,body TEXT,PRIMARY KEY(period,rev));
CREATE TABLE IF NOT EXISTS drafts(period TEXT,scope TEXT,unit TEXT,rev INTEGER,author TEXT,body TEXT,PRIMARY KEY(period,scope,unit));
CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,actor TEXT,stamp INTEGER);
CREATE TABLE IF NOT EXISTS feedback(id TEXT PRIMARY KEY,actor TEXT,body TEXT,stamp INTEGER);
CREATE TABLE IF NOT EXISTS people(name TEXT PRIMARY KEY,id TEXT UNIQUE);`)
const sql=q=>(q.includes('sessions')?sessions:store).prepare(q)
const remember=n=>{if(n)sql("INSERT OR IGNORE INTO people VALUES(?,?)").run(n,members.get(n)||hash('preview:'+n))}
if(simulated)for(const n of [admin,lead,...names])remember(n)
const uid=n=>sql("SELECT id FROM people WHERE name=?").get(n)?.id
for(const d of Object.values(snapshots))if(!d.archive){
  sql('INSERT OR IGNORE INTO quarters VALUES(?,?,?)').run(d.period,d.rev,JSON.stringify(d))
}
const check=(ok,msg='该操作不在当前身份或季度的权限内')=>{if(!ok)throw Object.assign(Error(msg),{name:'WorkflowError'})}
const all=()=>Object.fromEntries(sql('SELECT body FROM quarters ORDER BY id').all().map(r=>{const d=JSON.parse(r.body);return [d.period,d]}))
const administrator=actor=>simulated?actor===admin:users.get(actor)?.enabled&&users.get(actor)?.role==='super_admin'
const manager=(actor,d)=>administrator(actor)||(simulated&&actor===byId(project(d,3).teams,'eng').lead)
const direct=(d,actor,unit,month=3)=>byId(project(d,month).teams,unit)?.lead===actor
const hasTeam=(d,actor,unit)=>manager(actor,d)||direct(d,actor,unit)
const currentLead=(d,actor,unit,m)=>direct(d,actor,unit,m)&&direct(d,actor,unit)
const revision=(d,n)=>check(n===d.rev,'其他人已修改计划或组织，请重新核对。草稿仍保留。')
const active=d=>['active','closing'].includes(d.stage)
function commit(d,actor){
  validate(d)
  sql('INSERT INTO versions VALUES(?,?,?,?,(SELECT body FROM quarters WHERE id=?))').run(d.period,d.rev,uid(actor),Date.now(),d.period)
  d.rev++
  check(sql('UPDATE quarters SET rev=?,body=? WHERE id=? AND rev=?').run(d.rev,JSON.stringify(d),d.period,d.rev-1).changes===1,'版本已变化')
}
function visible(d,actor){
  const supervisor=manager(actor,d)
  const canSeePerson=(who,team)=>actor===who||administrator(actor)||direct(d,actor,team)
  const ids=new Set(project(d,3).personalRows.filter(g=>!canSeePerson(g.owner,g.team)).map(g=>g.id))
  const hiddenObjectives=new Set(project(d,3).personalRows.filter(g=>ids.has(g.id)).map(g=>g.objectiveId))
  const events=d.events.filter(e=>!e.personal||e.by===actor||(e.follow?.id&&!ids.has(e.follow.id))||e.changes.some(c=>!ids.has(c.id))).map(e=>({...e,...(e.objectiveLinks?{objectiveLinks:e.objectiveLinks.filter(x=>!hiddenObjectives.has(x.objectiveId))}:{}),changes:e.changes.filter(c=>!ids.has(c.id))}))
  return {...d,events,reports:d.reports.filter(r=>!ids.has(r.id)),supervisor}
}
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
 return items
}
function state(actor,period){
 const live=all()
 const catalog={}
 for(const d of Object.values(snapshots))if(d.archive){
   catalog[d.period]={...d,archive:{...d.archive,records:d.archive.records?.filter(r=>r.objective_scope!=='member'||administrator(actor)||r.member===actor||directory.groups.some(t=>t.name===r.team&&t.lead===actor))}}
 }
 for(const d of Object.values(live))catalog[d.period]=visible(d,actor)
 if(period)check(Object.hasOwn(catalog,period),'季度不存在，请从季度菜单重新选择')
 else period=buildCalendar([],[],Object.values(live).map(summarize)).defaultId
 const d=live[period]
 return {actor,simulated,isAdmin:administrator(actor),catalog,drafts:d?draftsFor(d,actor):{},people:sql('SELECT name FROM people').all().map(x=>x.name).filter(enabled),
   version:version(),period,history:old?{count:old.records.length,digest:hash(old)}:null}
}
const version=()=>sql('SELECT sum(rev)+count(*) AS v FROM quarters').get().v+':'+sql('SELECT coalesce(sum(rev),0) AS v FROM drafts').get().v
function draft(d,a,actor){
 const team=a.scope==='team'
 const unit=team?a.unit:a.scope==='progress'?uid(actor)+':'+a.month:personalDraftUnit(d,actor,a.unit)
 if(a.scope==='personal')check(teamMembers(project(d,a.month),a.unit).includes(actor)&&teamMembers(project(d,3),a.unit).includes(actor),'所属团队已变化，请核对后再保存')
 if(team)check(manager(actor,d)||currentLead(d,actor,unit,a.month),'请由当前 TL 管理团队草稿')
 check(d.stage!=='locked'&&(a.scope==='progress'||d.stage!=='closing'))
 check(['team','personal','progress'].includes(a.scope))
 const r=sql('SELECT rev FROM drafts WHERE period=? AND scope=? AND unit=?').get(d.period,a.scope,unit)
 check((r?.rev||0)===a.rev,'草稿已被他人更新，请重新打开并核对。')
 sql('INSERT OR REPLACE INTO drafts VALUES(?,?,?,?,?,?)').run(d.period,a.scope,unit,a.rev+1,actor,JSON.stringify(a.body))
 return {rev:a.rev+1}
}
// Only the server-side handoff planner can create this marker. The ordinary
// workspace endpoint accepts JSON and cannot opt out of retirement checks.
const handoff=Symbol('organization handoff')
function change(d,actor,m,a){
 const {teams,all:rows}=project(d,m)
 const boss=manager(actor,d)
 check(['active','setting'].includes(d.stage))
 check(!a.teams||administrator(actor))
 check(!a.people?.length||administrator(actor))
 if(a.teams){
  check(a.teams.every(t=>(t.members||[]).every(n=>uid(n)&&enabled(n))&&t.name?.trim()&&uid(t.lead)&&enabled(t.lead)),'请选择在职人员，新增人员请先在管理后台建档')
  for(const team of a.teams){
    if(directEngineering(d.period))check(!isSoftware(team.name)&&(team.id==='eng'?!team.parent:team.parent==='eng'),'所有团队须直属 Engineering，Software 已取消')
    const seen=new Set([team.id])
    let p=team.parent
    while(p){check(!seen.has(p),'团队不能循环隶属');seen.add(p);const x=byId(a.teams,p);check(x,'上级团队不存在');p=x.parent}
  }
 }
 const diffs=(a.teams||[]).map(t=>Object.fromEntries(Object.entries(t).filter(([k,v])=>k==='id'||byId(teams,t.id)?.[k]!==v&&JSON.stringify(byId(teams,t.id)?.[k])!==JSON.stringify(v)))).filter(t=>Object.keys(t).length>1)
 for(const t of diffs)if(t.retired&&!a[handoff]){
   check(t.id!=='eng'&&byId(teams,t.id)&&teams.length>2&&!t.mergedInto,'不能撤销 Engineering 或最后一个团队')
   for(const q of Object.values(all()).filter(x=>x.period>=d.period)){
     check(q.stage!=='locked','后续季度已归档，不能追溯撤销')
     const used=[1,2,3].some(month=>project(q,month).all.some(g=>[g.team,g.home,g.suggest].includes(t.id)))
     const drafts=sql('SELECT scope,unit,body FROM drafts WHERE period=?').all(q.period)
     const pending=drafts.some(r=>{const body=JSON.parse(r.body);return body&&(r.unit===t.id||body.groups?.some(o=>o.rows.some(x=>x.team===t.id)))})
     check(!used&&!pending&&!q.events.some(e=>e.teams?.some(x=>x.id===t.id)&&(q.period>d.period||e.month>m)),q.period+' 有目标、草稿或后续组织变更，请先处理')
   }
 }
 for(const t of diffs)if(t.mergedInto){
   check(t.id!=='eng'&&t.mergedInto!=='eng'&&byId(teams,t.mergedInto),'请选择接收团队')
   for(const q of Object.values(all()).filter(x=>x.period>=d.period&&x.stage!=='locked')){
     const draft=sql("SELECT body FROM drafts WHERE period=? AND scope='team' AND unit=?").get(q.period,t.id)
     const busy=sql("SELECT body FROM drafts WHERE period=? AND scope='personal'").all(q.period).some(r=>JSON.parse(r.body)?.groups?.some(o=>o.rows.some(x=>x.team===t.id)))
     check(!busy&&(!draft||!JSON.parse(draft.body)),'请先处理 '+q.period+' 的团队草稿，再合并')
   }
 }
 const updated=a.teams||teams
 if(a[handoff]){
   const {source,targets,personal}=a[handoff]
   check(administrator(actor)&&byId(teams,source),'请核对管理员和来源团队')
   const involved=new Set([source,...targets])
   const affected=new Set([...a.changes,...personal].map(g=>g.id))
   for(const q of Object.values(all()).filter(q=>q.period>=d.period)){
     const future=q.period>d.period
     if(future&&!diffs.length)continue
     check(!future||q.stage!=='locked','已有后续归档季度，请核对组织版本')
     const later=q.events.filter(e=>future||e.month>m)
     check(!later.some(e=>e.teams?.some(t=>involved.has(t.id))||e.changes?.some(g=>
       (future||diffs.length)&&[g.home,g.team,g.suggest].includes(source)||!future&&affected.has(g.id))),
       q.period+' 存在后续组织或 KR 调整，请先核对')
     const drafts=sql('SELECT scope,unit,body FROM drafts WHERE period=?').all(q.period)
     check(!drafts.some(r=>{
       const body=JSON.parse(r.body)
       return body&&(involved.has(r.unit)||body.groups?.some(o=>o.rows?.some(x=>involved.has(x.team)))||
         r.scope==='progress'&&[...affected].some(id=>Object.hasOwn(body,id)))
     }),q.period+' 有未提交草稿，请先处理再交接')
   }
   for(const item of personal){
     const prior=byId(rows,item.id)
     check(prior?.personal&&prior.team===source&&teamMembers({teams:updated},item.team).includes(prior.owner),'个人目标归属已变更')
   }
 }
 for(const t of diffs)if(t.lead)remember(t.lead)
 const changes=a.changes||[]
 if(a.action==='terminate')check(changes.every(x=>x.terminated&&x.reason?.trim()))
 check(changes.every(c=>!Object.hasOwn(c,'accepted')&&!Object.hasOwn(c,'exempt')&&!Object.hasOwn(c,'report')),'进展需通过月报提交')
 if(a.action==='personal')check(changes.every(c=>c.personal))
 check(new Set(changes.map(c=>c.id)).size===changes.length,'一条 KR 只能变更一次')
 const identity=g=>JSON.stringify([g.home,g.personal?g.owner:null,g.group])
 const keys=new Map(rows.map(g=>[identity({...g,...byId(changes,g.id)}),g.objectiveId]))
 const defaults=new Map()
 const patches=changes.map(c=>{
   const prev=byId(rows,c.id)
   if(!prev)check(!byId(project(d,3).all,c.id),'该 KR 已存在')
   const g={...prev,...c}
   const unit=g.team
   if(!prev)check(g.home&&g.id&&g.title?.trim()&&g.group?.trim()&&Array.isArray(g.supports)&&Array.isArray(g.editors),'请补全目标及 KR')
   check(!prev||!!prev.personal===!!g.personal,'目标范围不可改写')
   if(g.personal||prev?.personal){
      check(a.action==='personal'&&(!prev||prev.personal))
      check(teamMembers(project(d,3),unit).includes(actor)&&g.personal&&!g.master&&g.owner===actor&&(!prev||prev.owner===actor)&&g.home===unit&&teamMembers({teams},unit).includes(actor))
      const targets=teamTargets(rows,unit)
      check(validTarget(c.objectiveTarget,targets)&&validTarget(g.overrideTarget,targets,true),'请从本季度所属团队选择有效的目标或 KR')
      check(!g.overrideTarget||!g.supports.length,'单独设置时请选择一个对齐项')
      check(g.supports.every(id=>targets.some(o=>o.rows.some(r=>r.id===id))),'请核对团队 KR')
      check(!a.unit||unit===a.unit,'个人目标必须属于所选团队')
   }else if(!boss){
      check(currentLead(d,actor,unit,m),'只有当前主责团队的 TL 可修改团队计划')
      if(prev?.master){
        check(needsTeam(prev)||prev.team===unit&&prev.latestTeam===unit)
        check(Object.keys(c).every(k=>['id','team','owner','mode','editors','suggest','awaiting'].includes(k)))
      }else check((!prev||prev.team===unit&&prev.latestTeam===unit)&&g.home===unit&&!g.master)
   }
   if(g.mode==='lead'&&!needsTeam(g)&&(!prev||prev.team!==unit||c.mode))check(enabled(byId(updated,unit)?.lead),'团队负责人已停用，请先交接')
   if(!boss&&g.master&&!prev)throw Error('仅工程负责人可新增总表 KR')
   if(!boss&&!g.personal&&c.editors?.length)check(c.editors.every(x=>teamMembers({teams},unit).includes(x)),'请从本组选择协作人')
   check(!prev||!prev.master||g.master||boss,'总表范围只能由工程负责人调整')
   check(!g.master||!g.supports?.length,'工程总表不能向下对齐')
   check(!g.supports?.some(id=>rows.some(x=>x.personal&&x.id===id)))
   check(!prev||!prev.terminated,'已终止的 KR 保留历史记录')
   if(prev&&prev.team!==unit&&!needsTeam(prev))check(administrator(actor)||boss&&prev.master)
   if(g.mode==='person'&&(!prev||c.owner!==undefined||c.team!==undefined)){
     check(enabled(g.owner)&&!g.awaiting&&teamMembers({teams:updated},unit).includes(g.owner),'请从主责团队选择负责人')
   }
   if(c.weight!=null)check(Number.isFinite(c.weight)&&c.weight>=0&&c.weight<=100,'权重必须在 0 到 100 之间')
   if(c.terminated)check(prev&&c.reason?.trim()&&(administrator(actor)||prev.master&&boss||!prev.master&&currentLead(d,actor,prev.team,m)),'请核对终止权限和原因')
   const key=identity(g)
   if(!keys.has(key))keys.set(key,randomUUID())
   if(!prev||c.owner!==undefined||c.mode||c.team){
      check(g.mode==='lead'||g.mode==='person'&&uid(g.owner),'未匹配有效负责人')
   }
   const patch={...c,objectiveId:prev?.objectiveId||keys.get(key)}
   if(!g.personal)check(!Object.hasOwn(c,'overrideTarget')&&!Object.hasOwn(c,'objectiveTarget'))
   if(g.personal && Object.hasOwn(c,'objectiveTarget')){
     const id=patch.objectiveId, target=c.objectiveTarget
     const previous=defaults.get(id)
     check(!defaults.has(id)||(previous?.kind===target?.kind&&previous?.id===target?.id),'同一个目标只能有一个默认对齐项')
     defaults.set(id,target?{kind:target.kind,id:target.id}:null)
     delete patch.objectiveTarget
   }
   if(!prev||c.mode||c.owner)patch.ownerId=g.mode==='person'?uid(g.owner):null
   if(prev&&['criterion','title'].some(k=>c[k]!==undefined&&normalize(prev[k])!==normalize(c[k])))patch.criteriaRevision='v'+(d.rev+1)
   return patch
 })
 const event={month:m,at:Date.now(),by:actor,byId:uid(actor),changes:patches,teams:diffs,people:a.people||[],label:a.label,
  affected:rows.filter(r=>r.mode==='lead'&&diffs.some(t=>t.id===r.team&&t.lead)).map(r=>r.id),personal:a.action==='personal'}
 if(defaults.size)event.objectiveLinks=Array.from(defaults,([objectiveId,target])=>({objectiveId,target}))
 d.events.push(event)
 if(a[handoff]){
   const {personal,source}=a[handoff]
   event.affected=patches.map(c=>c.id)
   if(personal.length)d.events.push({month:m,at:event.at,by:actor,byId:uid(actor),personal:true,changes:personal,affected:[],label:'个人目标随成员调整归属'})
   if(byId(updated,source)?.retired){
     for(let month=m;month<=3;month++)check(!project(d,month).all.some(g=>[g.team,g.home,g.suggest].includes(source)),'原团队仍有未分配的目标或待承接项')
   }
 }
 const titles=new Map()
 for(const row of project(d,m).all){
   if(row.terminated)continue
   const k=identity({...row,group:normalize(row.group)})
   check(!titles.has(k)||titles.get(k)===row.objectiveId,'不同目标名称重复，请重命名后发布')
   titles.set(k,row.objectiveId)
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
 const boss=manager(actor,d)
 if(a.type==='create'){
   check(boss&&/^20\d{2}-q[1-4]$/.test(a.id)&&a.id>Object.keys(live).sort()[0]&&!live[a.id]&&!snapshots[a.id],'季度无效或已存在')
   const prev=Object.keys(live).filter(q=>q<a.id).sort().at(-1)
   const next=newQuarter(a.id,live[prev],actor)
   sql('INSERT INTO quarters VALUES(?,?,?)').run(next.period,0,JSON.stringify(next))
   return
 }
 check(!d.archive,'历史快照只读')
 if(a.type==='draft')return draft(d,a,actor)
 if(a.type!=='report')revision(d,a.rev)
 if(a.type==='phase'){
   const transitions={setting:['active'],active:['closing'],closing:['locked','active'],locked:['closing']}
   check(boss&&transitions[d.stage].includes(a.to))
   if(a.to==='active'){
     check(project(d,3).rows.some(r=>r.master&&!r.terminated),'请先发布工程总表')
     for(const prev of Object.values(live))if(prev.period!==d.period&&prev.stage==='active'){
       check(prev.period<d.period,'新季度已开始，旧季度只能收尾')
       prev.stage='closing'
       prev.events.push({label:'下一季度已启动，自动进入收尾',month:3,by:actor,at:Date.now(),changes:[],affected:[]})
       commit(prev,actor)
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
       future.startTeams=project(prior,3).orgTeams
       future.people=clean([...future.people,...future.startTeams.map(t=>t.lead)])
       future.events.push({label:'继承 '+d.period+' 的组织调整',month:1,by:actor,at:Date.now(),affected:[],changes:[]})
       commit(future,actor)
       prior=future
     }
   }
 }else if(a.type==='report'){
   check(active(d))
   const result=saveReports(d,m,a.items,actor)
   if(result.ok.length)commit(d,actor)
   return result
 }else if(a.type==='follow'){
   check(active(d))
   if(a.action==='prior'){
     const [period,,issue]=a.issueId.split('/')
     const source=live[period]
     check(source&&period<d.period)
     const g=project(source,3).all.find(r=>r.issues.some(i=>i.id===issue))
     check(g&&canConfirm({...g,stage:'closing'},project(d,m).teams,actor))
     check(!Object.values(live).some(q=>q.events.some(e=>e.resolvedPrior===a.issueId)),'事项已解决')
     d.events.push({label:period+' · '+g.title+' 已解决',month:m,resolvedPrior:a.issueId,by:actor,personal:!!g.personal,at:Date.now(),changes:[],affected:[]})
   }else check(confirmChange(d,m,a.id,actor,a.action,a.issueId,a.acceptNote),'请核对进展、验收和交接权限')
 }else throw Error('未知操作')
 commit(d,actor)
}
function evaluate(token,input,account,config,bindings){
 store.exec('BEGIN IMMEDIATE')
 try{
   let actor=simulated?sql('SELECT actor FROM sessions WHERE id=?').get(token)?.actor:bindings[personKey(account)]
   const a=input||{type:'load'}
   if(!simulated){
     check(actor&&enabled(actor)&&users.get(actor)?.email.toLowerCase()===account.toLowerCase(),'当前账号未配置或已停用')
     check(a.type!=='login'&&(!a.adminCommand||administrator(actor)))
   }
   if(!actor&&simulated){
     check(a.type==='load','本地身份已变化，请刷新')
     token=randomUUID();actor=lead
     sql('INSERT INTO sessions VALUES(?,?,?)').run(token,actor,Date.now())
   }
   if(!enabled(actor)&&a.type!=='login')throw Error('当前账号已停用')
   let result
   if(a.type==='login'){
     check(uid(a.name)&&enabled(a.name))
     actor=a.name
     sql('UPDATE sessions SET actor=? WHERE id=?').run(actor,token)
   }else if(a.type==='poll'){
     result={version:version(),actor}
   }else if(a.type!=='load'){
     check(actor===a.actor||!simulated&&a.adminCommand&&administrator(actor),'身份已变化，请刷新')
     result=act(a,actor,config,bindings)
   }
   const response={token:simulated?token:undefined,result,saved:false}
   if(a[handoff]?.preview){store.exec('ROLLBACK');return response}
   if(!['draft','poll'].includes(a.type))response.state=state(actor,a.type==='create'?a.id:a.period)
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
function summarize(d){
 const view=project(d,3)
 const assigned=view.rows.filter(r=>!r.terminated&&!needsTeam(r))
 const submitted=d.events.filter(e=>e.changes?.length&&!e.personal).map(e=>e.at).filter(Number.isFinite)
 return {id:d.period,status:d.stage,rev:d.rev,hasMaster:view.rows.some(r=>r.master&&!r.terminated),
   ...(d.importedMaster?{importedMaster:true}:{}),
   teams:view.teams.filter(t=>t.id!=='eng').length,covered:new Set(assigned.filter(r=>r.team!=='eng').map(r=>r.team)).size,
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
  .filter(([id])=>id.startsWith("quarter-")).map(async([,path])=>summarize(JSON.parse((await readFirestoreDocument(path)).quarter.body)))):seed.map(d=>summarize(JSON.parse(d.body))))
 return catalogFor(cfg,entries)
}

// Admin read model. Do not open a simulated session or write a workspace on GET.
export async function workspaceRoster(period,config,month=1){
 const head=await readFirestoreDocument(indexKey)
 const pointer=head?.pointers['quarter-'+period]
 const quarter=pointer?(await readFirestoreDocument(pointer))?.quarter:seed.find(q=>q.id===period)
 check(quarter,'未找到季度，请刷新')
 const db=JSON.parse(quarter.body)
 const people=new Map(config.users.filter(u=>u.enabled).map(u=>{
   const label=simulated?roster.get(u.email.toLowerCase())||u.displayName:head?.bindings[personKey(u.email)]
   return [u.email,label]
 }))
 const emails=new Map([...people].map(([email,label])=>[label,email]))
 const view=project(db,month)
 const current=view.teams
 const teams=current.filter(t=>t.id!=='eng').map(t=>({
   id:t.id,name:t.name,color:t.color||'blue',lead:emails.get(t.lead)||'',
   members:(t.members||[]).map(m=>emails.get(m)).filter(Boolean)
 }))
 const history=db.events.filter(e=>e.teams?.length||e.label?.startsWith('继承 ')||e.label?.startsWith('批量交接')).map(e=>({
   period,actor:e.by,at:new Date(e.at).toISOString(),summary:e.label
 }))
 return {teams,history,current,people,rev:db.rev,stage:db.stage,view,emails,month,headRevision:head?.revision??0}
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
   teams,changes,label:summary,[handoff]:{source,targets:changes.map(c=>c.team),personal,head:workspace.headRevision,preview}},account)
}
const seed=Object.values(snapshots).filter(d=>!d.archive).map(d=>({id:d.period,rev:d.rev,body:JSON.stringify(d)}))
function unpack(){
 const output=new Map()
 for(const r of sql('SELECT * FROM quarters').all())output.set('quarter-'+r.id,{quarter:r})
 for(const r of sql('SELECT * FROM drafts').all())output.set('draft-'+hash([r.period,r.scope,r.unit]),{draft:r})
 return output
}
let loaded,queue=Promise.resolve()
async function projectVersion(head){
 const pointers=head?.value?.pointers||{}
 const docs=await Promise.all(Object.values(pointers).map(path=>readFirestoreDocument(path)))
 if(docs.some(d=>!d))throw Error('数据版本不完整，已停止写入')
 store.exec('DELETE FROM quarters;DELETE FROM versions;DELETE FROM drafts')
 const quarter=sql("INSERT INTO quarters VALUES(?,?,?)"), draft=sql("INSERT INTO drafts VALUES(?,?,?,?,?,?)")
 if(!head)for(const q of seed)quarter.run(q.id,q.rev,q.body)
 for(const {quarter:q,draft:d} of docs){
   if(q)quarter.run(q.id,q.rev,q.body)
   if(d)draft.run(d.period,d.scope,d.unit,d.rev,d.author,d.body)
 }
 loaded=head?.updateTime||null
}
async function operate(token,input,account){
 const cfg=simulated?await directoryNow():await readAdminConfig()
 if(!simulated)check(typeof account==='string'&&account,'需要已验证的账号')
 for(let attempt=0;attempt<4;attempt++){
  const head=await readFirestoreDocumentWithMetadata(indexKey)
  if(input[handoff])check((head?.value.revision??0)===input[handoff].head,'工作台已更新，请重新预览')
  if(loaded!==(head?.updateTime||null))await projectVersion(head)
  const prev=head?unpack():new Map()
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
  const response=evaluate(token,input,account,cfg,bindings)
  if(input[handoff]?.preview)return response
  const pointers={...head?.value?.pointers}
  const writes=[]
  for(const [key,row] of unpack()){
    if(JSON.stringify(prev.get(key))===JSON.stringify(row))continue
    const path='quarterRevisions/'+randomUUID()
    writes.push({path,value:{...row,previous:pointers[key]||null,modifiedAt:new Date().toISOString(),by:simulated?uid(input.actor||lead):personKey(account)},currentDocument:{exists:false}})
    pointers[key]=path
  }
  if(writes.length||simulated&&!head){
    loaded=undefined
    writes.push({path:indexKey,value:{pointers,...(simulated?{}:{bindings}),quarters:Object.values(all()).map(summarize),revision:(head?.value.revision||0)+1},currentDocument:head?{updateTime:head.updateTime}:{exists:false}})
    try{await commitFirestoreDocuments(writes);response.saved=true}catch(e){
      if(e instanceof FirestorePreconditionError&&attempt<3)continue
      throw e
    }
  }
  if(input.type==='poll')response.result.configRevision=cfg.revision
  if(response.state){
   response.state.configRevision=cfg.revision
   response.state.calendar=catalogFor(cfg,Object.values(all()).map(summarize))
   response.state.staff=Array.from(users.entries()).filter(([n,u])=>u.enabled&&uid(n)).map(([n])=>n)
  }
  return response
 }
 throw Error('更新冲突，请重新核对')
}
export function execute(token,input,account){
 const run=queue.then(()=>operate(token,input,account))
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
