import {afterEach,describe,expect,it,vi} from "vitest"
import {NextRequest} from "next/server"
import {bindAccounts,initialRoster} from "../../local/accounts.mjs"
import {POST as post} from "../app/api/workspace/route"
import {GET as periods,POST as phase} from "../app/api/periods/route"
import {opensWorkspace} from "./quarter-workspace"
import {teamQuarterConfig} from "./team-quarters"
import {project,needsTeam,planOwner,scopeTeam,canWrite} from "../../local/model.mjs"
import {importQ1Master} from "../../local/q1-master.mjs"

function fixture(){
 return {groups:[3,4,3,2,2].map((count,i)=>({
   id:"O"+(i+1),cn:"目标"+i,en:"Objective "+i,rows:Array.from({length:count},(_,j)=>({
     id:(i+1)+"-"+(j+1),title:"Result "+i+j,goal:"Goal "+i+j,owner:i?"Member":"待确认",
     original:"Source "+i+j,note:"Note",extra:"Baseline",timeline:[["1/01","Start","S"]]
   }))
 })),changes:[{id:"2-1",from:"Old",before:"Old",to:"New"}]}
}

const mock=vi.hoisted(()=>({
 user:"",docs:new Map<string,{value:Record<string,unknown>,updateTime:string}>(),revision:0,
 conflict:"",
 cfg:{revision:1,periods:[{id:"2026-q3",shortLabel:"2026 Q3",status:"active"}],
 teams:[{name:"Test Team",enabled:true,owner:"Lead",parentTeam:"",color:"blue"}],
 users:["Admin","Lead","Member","Other","Former"].map((name,i)=>({
   email:name.toLowerCase()+"@example.org",displayName:name,enabled:i!==4,role:i===0?"super_admin":i===1?"team_leader":"user",
   teams:i===1||i===2?["Test Team"]:[],ownerAliases:[name],leaderTeams:[] as string[]
 }))},
}))
vi.mock("./admin/config",()=>({
 readAdminConfig:async()=>mock.cfg,
 prepareAdminConfigWrite:async(update:(c:typeof mock.cfg)=>typeof mock.cfg)=>{
   const value=update(mock.cfg)
   return JSON.stringify(value)===JSON.stringify(mock.cfg)?null:{path:"okrAdmin/config",value:{...value,revision:value.revision+1},currentDocument:{}}
 },
 writeAdminConfig:async(value:typeof mock.cfg)=>{mock.cfg={...value,revision:value.revision+1}},
 appendAdminEvent:async()=>{}
}))
vi.mock("./admin/permissions",()=>({
 getCurrentSessionUser:async()=>mock.user?{email:mock.user}:null,
 getAccessForSessionUser:(cfg:typeof mock.cfg,user:{email:string}|null)=>{
   const known=cfg.users.find(u=>u.email===user?.email)
   return user&&(known?known.enabled:user.email.endsWith("@company.example"))?{email:user.email}:null
 }
}))
vi.mock("./engineering/preview",()=>({snapshotDir:()=>"/test-quarters",previewEnabled:()=>false}))
vi.mock("node:fs",async importOriginal=>({...await importOriginal<typeof import('node:fs')>(),readFileSync:(name:string)=>{
 if(name.endsWith("plan.json"))return JSON.stringify(fixture())
 if(name.endsWith("q1-en.json"))return '{"目标0":"Objective 0"}'
 if(!name.endsWith("history.json"))throw Error("Unexpected fixture read")
 return '[{"period":"2026-q4"},{"period":"2026-q3"}]'
}}))
vi.mock("./storage/firestore",()=>({
 FirestorePreconditionError:class extends Error{},
 readFirestoreDocument:async(key:string)=>mock.docs.get(key)?.value,
 queryFirestoreCollection:async(key:string)=>key===mock.conflict?[{}]:[],
 readFirestoreDocumentWithMetadata:async(key:string)=>mock.docs.get(key),
 queryFirestoreDocuments:async(name:string,field:string,values:string[])=>[...mock.docs].filter(([key,d])=>key.startsWith(name+"/")&&values.includes(d.value[field] as string)).map(([,d])=>structuredClone(d)),
 commitFirestoreDocuments:async(updates:{path:string,value:Record<string,unknown>}[])=>{
   return updates.map(update=>{
     mock.docs.set(update.path,{value:update.value,updateTime:String(++mock.revision)})
     if(update.path==="okrAdmin/config")mock.cfg=update.value as typeof mock.cfg
     return String(mock.revision)
   })
 }
}))
const initial=structuredClone(mock.cfg)
afterEach(()=>{
 mock.cfg=structuredClone(initial)
 mock.docs.clear()
 mock.conflict=""
 vi.unstubAllEnvs()
})
function request(data:object){
 return new NextRequest("https://review.example.org/api/workspace",{method:"POST",headers:{host:"review.example.org",origin:"https://review.example.org","content-type":"application/json","x-test-session":"ignored"},body:JSON.stringify(data)})
}
describe("Quarter API with production identity and isolated storage",()=>{
 it("never loads demo records or grants access based on the browser's role",async()=>{
   vi.stubEnv("OKR_INTEGRATION","")
   vi.stubEnv("K_SERVICE","service")
   vi.stubEnv("IAP_EXPECTED_AUDIENCE","audience")
   vi.stubEnv("OKR_STORAGE","firestore")
   vi.stubEnv("NODE_ENV","production")
   for(const email of ["","unknown@example.org","former@example.org"]){
    mock.user=email
    expect((await post(request({type:"load"}))).status).toBe(403)
   }
   mock.user="member@example.org"
   expect((await post(request({type:"login",name:"Admin"}))).status).toBe(403)
   expect(await opensWorkspace({})).toBe(false)
   expect(await opensWorkspace({period:"2026-q3"})).toBe(false)
   expect(await opensWorkspace({period:"2026-q4"})).toBe(false)
   const effective=await teamQuarterConfig(mock.cfg as never)
   expect(effective.periods.map(p=>[p.id,p.status])).toEqual([["2027-q1","setting"],["2026-q4","active"],["2026-q3","locked"]])
   expect(mock.cfg.periods[0].status).toBe("active")
   expect(mock.cfg.periods).toHaveLength(1)
   expect((await periods(request({}))).status).toBe(200)
   expect(mock.docs.size).toBe(0)
   const create={id:"2027-q2",period:"2027-q1"}
   expect((await phase(request(create))).status).toBe(403)
   mock.user="admin@example.org"
   expect((await phase(request(create))).status).toBe(200)
   const period="2027-q2"
   const load=async()=> (await (await post(request({type:"load",period}))).json()).state
   const state=await load()
   expect(state.simulated).toBe(false)
   expect(state.isAdmin).toBe(true)
   expect(state.catalog[period].reports).toHaveLength(0)
   expect(state.catalog[period].events).toHaveLength(1)
   const unit=state.catalog[period].startTeams[1].id
   const plan={id:"a",group:"A",title:"Deliver",team:unit,home:"eng",master:true,personal:false,mode:"person",owner:"Member",supports:[],editors:[],criterion:""}
   const change={type:"change",period,month:1,unit:"eng",action:"plan",rev:0,actor:"Admin",changes:[plan]}
   mock.user="lead@example.org"
   expect((await post(request(change))).status).toBe(409)
   expect((await post(request({...change,actor:"Lead"}))).status).toBe(409)
   mock.user="admin@example.org"
   expect((await post(request(change))).status).toBe(200)
   expect((await phase(request({period,rev:1,to:"active"}))).status).toBe(200)
   expect(await opensWorkspace({})).toBe(true)
   mock.user="lead@example.org"
   expect((await post(request({...change,rev:2,actor:"Lead",unit,changes:[{...plan,master:false,home:unit,id:"b",title:"Support",supports:["a"]}]}))).status).toBe(200)
   mock.user="member@example.org"
   const report={type:"report",actor:"Member",period,month:1,items:[{id:"a",criteriaKey:"Deliver",actual:"Done",version:0,pct:90}]}
   const saved=await (await post(request(report))).json()
   expect(saved.result.ok).toEqual(["a"])
   mock.user="other@example.org"
   const rejected=await (await post(request({...report,actor:"Other",items:[{...report.items[0],version:1}]}))).json()
   expect(rejected.result.ok).toHaveLength(0)
   expect((await load()).catalog[period].reports).toHaveLength(1)
 })
 it("imports Q1 once and shares a single claimed result and report across views",async()=>{
   vi.stubEnv("OKR_INTEGRATION","")
   vi.stubEnv("K_SERVICE","service")
   vi.stubEnv("IAP_EXPECTED_AUDIENCE","audience")
   vi.stubEnv("OKR_STORAGE","firestore")
   vi.stubEnv("NODE_ENV","production")
   const period="2027-q1"
   const connect=()=>phase(request({period,importQ1:true}))
   const load=async()=> (await (await post(request({type:"load",period}))).json()).state.catalog[period]
   mock.user="lead@example.org"
   expect((await connect()).status).toBe(403)
   expect((await post(request({type:"importQ1",period,adminCommand:true}))).status).toBe(403)
   mock.user="admin@example.org"
   expect(await opensWorkspace({period})).toBe(false)
   for(const collection of ["okrDrafts","okrProgressNotes"]){
     mock.conflict=collection
     expect((await connect()).status).toBe(409)
     expect(mock.docs.size).toBe(0)
   }
   mock.conflict=""
   const response=await connect()
   expect(response.status).toBe(200)
   expect((await response.json()).periods.filter(p=>p.id===period)).toMatchObject([{source:"workspace",status:"setting",hasMaster:true}])
   expect(await opensWorkspace({period})).toBe(true)
   expect(await opensWorkspace({period:"2026-q4"})).toBe(false)
   expect((await teamQuarterConfig(mock.cfg as never)).periods.some(p=>p.id===period)).toBe(false)
   const db=await load()
   expect(db.importedMaster.changes).toEqual(fixture().changes)
   const rows=project(db,1).rows
   expect(rows).toHaveLength(14)
   expect(new Set(rows.map(r=>r.objectiveId)).size).toBe(5)
   expect(rows.every(needsTeam)).toBe(true)
   for(const original of fixture().groups.flatMap(o=>o.rows)){
     const r=rows.find(g=>g.id===original.id)
     expect(planOwner(r)).toBe(original.owner)
     expect(r).toMatchObject({sourceText:original.original,criterion:original.goal,timeline:original.timeline,note:original.note,extra:original.extra})
   }
   const unit=db.startTeams[1].id,id="2-1"
   const claim={type:"change",action:"claim",actor:"Lead",unit,period,rev:0,month:1,
     changes:[{id,team:unit,mode:"person",owner:"Member",suggest:unit,awaiting:false}]}
   mock.user="member@example.org"
   expect((await post(request({...claim,actor:"Member"}))).status).toBe(409)
   mock.user="lead@example.org"
   expect((await post(request(claim))).status).toBe(200)
   expect((await post(request(claim))).status).toBe(409)
   const report={type:"report",actor:"Member",period,month:1,items:[{id,criteriaKey:"Goal 10",actual:"Delivered",version:0,pct:40,risk:"Delay"}]}
   mock.user="member@example.org"
   expect((await post(request(report))).status).toBe(409)
   mock.user="admin@example.org"
   expect((await phase(request({period,rev:1,to:"active"}))).status).toBe(200)
   mock.user="member@example.org"
   expect((await (await post(request(report))).json()).result.ok).toEqual([id])
   expect((await (await post(request(report))).json()).result.ok).toEqual([])
   mock.user="admin@example.org"
   expect((await connect()).status).toBe(409)
   const saved=await load()
   const view=project(saved,1).rows
   const master=view.filter(g=>g.master)
   const team=view.filter(g=>scopeTeam(g)===unit)
   expect(master).toHaveLength(14)
   expect(team).toHaveLength(1)
   expect(team[0]).toBe(master.find(g=>g.id===id))
   expect(view.filter(g=>canWrite(g,"Member"))).toEqual(team)
   expect(saved.reports).toHaveLength(1)
   expect(team[0]).toMatchObject({finalScore:40,risk:"Delay",report:{actual:"Delivered"}})
 })
 it("rejects incomplete or duplicate Q1 snapshot rows",()=>{
   const plan=fixture()
   plan.groups[0].rows[0].id="1-2"
   expect(()=>importQ1Master(plan,{},{},"Admin")).toThrow(/快照/)
 })
 it("does not reuse a person's identity after renaming or disabling an account",()=>{
  const {bindings}=bindAccounts(mock.cfg)
  const changed={...mock.cfg,users:mock.cfg.users.map(u=>({...u,displayName:"Member"}))}
  const bound=bindAccounts(changed,bindings)
  expect(bound.bindings).toEqual(bindings)
  const roster=initialRoster(mock.cfg,bindings,"Admin")
  expect(roster.startTeams[1].members).toEqual(["Member"])
 })
})
