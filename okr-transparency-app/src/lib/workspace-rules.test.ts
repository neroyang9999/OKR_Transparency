import {afterEach,beforeEach,describe,expect,it,vi} from "vitest"
import {NextRequest} from "next/server"
import {POST as post} from "../app/api/workspace/route"
import {GET as calendar,POST as periods} from "../app/api/periods/route"
import {GET as translations} from "../app/api/workspace/translations/route"
import {GET as roster,POST as organize} from "../app/api/admin/organization/route"
import {canFill,canWrite,due,filed,needsTeam,project,reportingMonth,reporterOf,required,supporters,withReportsOf} from "../../local/model.mjs"
import {settleEarlierPeriods} from "./period-stages"

type User={email:string;displayName:string;enabled:boolean;role:string;teams:string[];ownerAliases:string[];leaderTeams:string[]}
const person=(name:string,teams:string[]=[],role="user",leaderTeams:string[]=[]):User=>
  ({email:name.toLowerCase()+"@example.org",displayName:name,enabled:true,role,teams,ownerAliases:[name],leaderTeams})
const mock=vi.hoisted(()=>({
  user:"",docs:new Map<string,{value:Record<string,unknown>,updateTime:string}>(),clock:0,reads:0,conflicts:0,
  events:[] as {actor:string;message:string}[],
  cfg:{} as {revision:number;periods:{id:string;status:string;shortLabel:string}[];teams:object[];users:User[]}
}))
vi.mock("./admin/config",()=>({
  readAdminConfig:async()=>mock.cfg,
  prepareAdminConfigWrite:async(update:(c:typeof mock.cfg)=>typeof mock.cfg)=>({path:"okrAdmin/config",value:update(mock.cfg),currentDocument:{}}),
  writeAdminConfig:async(value:typeof mock.cfg)=>{mock.cfg=value},
  appendAdminEvent:async(event:{actor:string;message:string})=>{mock.events.push(event)},
  AdminConfigConflictError:class extends Error{}
}))
vi.mock("./admin/permissions",()=>{
  const access=(cfg:typeof mock.cfg,user:{email:string}|null)=>{
    if(!user)return null
    const known=cfg.users.find(u=>u.email===user.email)
    if(known)return known.enabled?{email:known.email,displayName:known.displayName,role:known.role,teams:known.teams}:null
    return user.email.endsWith("@company.example")?{email:user.email,role:"user",teams:[]}:null
  }
  return {
    getCurrentSessionUser:async()=>mock.user?{email:mock.user}:null,getAccessForSessionUser:access,
    resolveRequestAccess:async(_:unknown,cfg:typeof mock.cfg)=>access(cfg,{email:mock.user}),
    canManageAdmin:(a:{role:string}|null)=>a?.role==="super_admin"
  }
})
vi.mock("./engineering/preview",()=>({snapshotDir:()=>"/test-quarters",previewDir:"/test-quarters",previewEnabled:()=>false,engineeringLive:()=>false}))
vi.mock("node:fs",async original=>({...await original<typeof import("node:fs")>(),readFileSync:(name:string)=>{
  if(!String(name).endsWith("history.json"))throw Error("Unexpected fixture read")
  return '[{"period":"2026-q4"},{"period":"2026-q3"}]'
}}))
vi.mock("./storage/firestore",()=>{
  class FirestorePreconditionError extends Error{}
  return {
    FirestorePreconditionError,
    readFirestoreDocument:async(key:string)=>{mock.reads++;return mock.docs.get(key)?.value},
    queryFirestoreCollection:async()=>[],
    mergeFirestoreFields:async(key:string,fields:Record<string,unknown>)=>{
      mock.docs.set(key,{value:{...mock.docs.get(key)?.value,...fields},updateTime:String(++mock.clock)})
    },
    readFirestoreDocumentWithMetadata:async(key:string)=>mock.docs.get(key)??null,
    commitFirestoreDocuments:async(updates:{path:string,value:Record<string,unknown>}[])=>{
      if(mock.conflicts-->0)throw new FirestorePreconditionError()
      return updates.map(({path,value})=>{
        mock.docs.set(path,{value,updateTime:String(++mock.clock)})
        if(path==="okrAdmin/config")mock.cfg=value as typeof mock.cfg
        return String(mock.clock)
      })
    }
  }
})
vi.mock("./okr/translation",()=>({createGoogleCloudTranslator:()=>({warnings:[],translate:async(text:string,lang:string)=>lang+": "+text})}))

const period="2027-q2"
const as=(name:string)=>{mock.user=name.includes("@")?name:name.toLowerCase()+"@example.org"}
const send=(data:object,url="https://review.example.org/api/workspace")=>new NextRequest(url,{method:"POST",
  headers:{host:"review.example.org",origin:"https://review.example.org","content-type":"application/json"},body:JSON.stringify(data)})
const call=async(name:string,data:object)=>{as(name);const r=await post(send({period,month:1,actor:name,...data}));return {status:r.status,...await r.json()}}
const load=async(name="Admin")=>(await call(name,{type:"load"})).state
const live=async()=>(await load()).catalog[period]
const change=async(name:string,data:object)=>call(name,{type:"change",rev:(await live()).rev,...data})
const start=async()=>{as("Admin");const r=await periods(send({period,rev:(await live()).rev,to:"active"}));expect(r.status).toBe(200);return r}
const finish=async()=>{as("Admin");expect((await periods(send({period,rev:(await live()).rev,to:"closing"}))).status).toBe(200)}
const team=(db:{startTeams:{id:string;name:string}[]},name:string)=>db.startTeams.find(t=>t.name===name)!.id
const kr=(id:string,unit:string,more:object={})=>({id,group:"Goal "+id,title:"Deliver "+id,criterion:"10 units "+id,team:unit,home:unit,master:false,personal:false,
  mode:"lead",owner:"",supports:[],editors:[],...more})
const report=(id:string,db:Parameters<typeof project>[0],more:object={},month=1)=>{
  const row=project(db,month).all.find((g:{id:string})=>g.id===id)
  return {id,criteriaKey:row.criteriaKey,version:row.report?.version??0,actual:"Half done",pct:50,...more}
}
let a="",b=""
beforeEach(async()=>{
  for(const [key,value] of Object.entries({OKR_INTEGRATION:"",K_SERVICE:"service",IAP_EXPECTED_AUDIENCE:"audience",OKR_STORAGE:"firestore",NODE_ENV:"production"}))vi.stubEnv(key,value)
  vi.useFakeTimers({toFake:["Date"],now:new Date("2027-04-20T04:00:00Z")})
  mock.docs.clear();mock.conflicts=0;mock.events=[]
  mock.cfg={revision:1,periods:[{id:"2026-q3",shortLabel:"2026 Q3",status:"active"}],
    teams:["A","B"].map(name=>({id:"team-"+name.toLowerCase(),name,enabled:true,owner:"Lead"+name,ownerEmail:"lead"+name.toLowerCase()+"@example.org",parentTeam:"",color:"blue"})),
    users:[person("Admin",[],"super_admin"),person("Chief"),person("LeadA",["A"],"team_leader",["A"]),person("LeadB",["B"],"team_leader",["B"]),
      person("A1",["A"]),person("A2",["A"]),person("B1",["B"]),person("B2",["B"])]}
  as("Admin")
  expect((await periods(send({id:period,period:"2027-q1"}))).status).toBe(200)
  const db=await live()
  a=team(db,"A");b=team(db,"B")
})
afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs()})

const publish=(name:string,...changes:object[])=>change(name,{action:"plan",changes})
const withMaster=async()=>{expect((await publish("Admin",kr("m",a,{home:"eng",master:true}),kr("n",b,{home:"eng",master:true,mode:"person",owner:"B1"}))).status).toBe(200)}
const teams=async()=>project(await live(),1).teams as {id:string;name:string;lead:string;members:string[];parent:string;color?:string}[]
const reorganize=async(edit:(list:Awaited<ReturnType<typeof teams>>)=>object[],more:object={})=>change("Admin",{action:"org",changes:[],teams:edit(await teams()),label:"org",...more})

describe("filing on someone's behalf",()=>{
  it("lets the current lead and administrators file, keeps the owner, and records who filed",async()=>{
    await withMaster();await start()
    const db=await live()
    expect((await call("A1",{type:"report",items:[report("n",db)]})).result.ok).toEqual([])
    expect((await call("LeadA",{type:"report",items:[report("n",db)]})).result.ok).toEqual([])
    expect((await call("LeadB",{type:"report",items:[report("n",db)]})).result.ok).toEqual(["n"])
    expect((await call("Admin",{type:"report",items:[report("n",await live(),{pct:60})]})).result.ok).toEqual(["n"])
    expect((await live()).reports.map((r:{by:string;owner:string;pct:number})=>[r.by,r.owner,r.pct])).toEqual([["LeadB","B1",50],["Admin","B1",60]])
  })
  it("does not turn a lead's team into the lead's own to-do list",async()=>{
    const {canWrite,canFill}=await import("../../local/model.mjs")
    await withMaster();await start()
    const row=project(await live(),1).rows.find((g:{id:string})=>g.id==="n")
    expect([canWrite(row,"LeadB"),canFill(row,"LeadB"),canFill(row,"LeadA"),canFill(row,"Admin",{admin:true})]).toEqual([false,true,false,true])
  })
  it("rejects a month that has not started",async()=>{
    await withMaster();await start()
    const db=await live()
    const early=await call("LeadA",{type:"report",month:2,items:[report("m",db,{},2)]})
    expect([early.status,early.error]).toEqual([409,"该月份还没开始，请选择已开始的月份"])
  })
  it("lets a closing quarter change who reports, but not the plan",async()=>{
    await withMaster();await start();await finish()
    expect((await publish("LeadB",{id:"n",title:"Something else"})).status).toBe(409)
    expect((await publish("LeadB",{id:"n",team:a})).status).toBe(409)
    expect((await change("LeadB",{changes:[{id:"n",team:b,mode:"person",owner:"B2",editors:["A1"]}]})).status).toBe(200)
    expect((await call("B2",{type:"report",items:[report("n",await live())]})).result.ok).toEqual(["n"])
  })
})

describe("CTO and VPs",()=>{
  const chiefs=async(lead:string,...members:string[])=>{
    as("Admin")
    const url="https://review.example.org/api/admin/organization?period="+period
    const {chiefs:before,revision,workspaceRevision}=await (await roster(new NextRequest(url))).json()
    const email=(name:string)=>name.toLowerCase()+"@example.org"
    const saved=await organize(send({team:{...before,lead:email(lead),members:members.map(email)},retire:false,revision,workspaceRevision},url))
    return {before,status:saved.status,...await saved.json()}
  }
  it("are the lead and the members of Engineering, and all act alike",async()=>{
    await withMaster()
    mock.cfg.users.push(person("Vice"))
    expect((await publish("Vice",kr("x",a,{home:"eng",master:true}))).status).toBe(409)
    expect(await chiefs("Chief","Vice")).toMatchObject({status:200,before:{lead:"admin@example.org",members:[]},summary:"CTO/VP 名单 · Chief、Vice"})
    expect((await chiefs("Chief","Vice")).status).toBe(422)
    for(const name of ["Chief","Vice"]){
      expect((await load(name)).catalog[period].supervisor).toBe(true)
      expect((await publish(name,kr("x"+name,a,{home:"eng",master:true}))).status).toBe(200)
      expect((await call(name,{type:"draft",scope:"team",unit:"eng",rev:name==="Chief"?0:1,body:{groups:[]}})).status).toBe(200)
      expect((await publish(name,{id:"m",title:"Reworded by "+name})).status).toBe(200)
      expect((await change(name,{action:"org",changes:[],teams:await teams()})).status).toBe(409)
      expect((await publish(name,kr("own"+name,a))).status).toBe(409)
    }
    expect((await call("A1",{type:"draft",scope:"team",unit:"eng",rev:2,body:null})).status).toBe(409)
    expect((await chiefs("Chief")).status).toBe(200)
    expect((await publish("Vice",{id:"m",title:"No longer"})).status).toBe(409)
  })
  it("own master KRs themselves, without any team",async()=>{
    mock.cfg.users.push(person("Vice"))
    await chiefs("Chief","Vice")
    expect((await publish("Chief",kr("free","eng",{master:true,awaiting:true}),kr("m",a,{home:"eng",master:true,suggest:a}))).status).toBe(200)
    const row=async(id:string)=>project(await live(),1).rows.find((g:{id:string})=>g.id===id)
    expect((await change("Chief",{action:"claim",changes:[{id:"free",team:"eng",mode:"person",owner:"Vice",suggest:"eng",awaiting:false}]})).status).toBe(200)
    expect(needsTeam(await row("free"))).toBe(false)
    // Handed over from a team that had claimed it, the KR stays with Engineering instead of waiting for a team again.
    expect((await change("Admin",{changes:[{id:"m",team:"eng",mode:"lead",owner:"Chief",editors:[]}]})).status).toBe(200)
    expect([needsTeam(await row("m")),(await row("m")).owner]).toEqual([false,"Chief"])
    await start()
    expect((await call("Vice",{type:"report",items:[report("free",await live())]})).result.ok).toEqual(["free"])
    const accept=await call("Vice",{type:"follow",action:"accept",id:"free",acceptNote:"Good enough",rev:(await live()).rev})
    expect(accept.status).toBe(200)
  })
  it("create a quarter and start it, while closing and archiving stay with administrators",async()=>{
    await chiefs("Chief");await withMaster()
    const phase=async(name:string,to:string)=>(await call(name,{type:"phase",to,rev:(await live()).rev})).status
    expect(await phase("LeadA","active")).toBe(409)
    expect(await phase("Chief","active")).toBe(200)
    for(const to of ["closing","setting"])expect(await phase("Chief",to)).toBe(409)
    expect((await call("LeadA",{type:"create",id:"2027-q3"})).status).toBe(409)
    expect((await call("Chief",{type:"create",id:"2027-q3"})).status).toBe(200)
    await finish()
    for(const to of ["active","locked"])expect(await phase("Chief",to)).toBe(409)
  })
  it("apply a list from the month it is entered for, with the same rights for drafts and publishing",async()=>{
    mock.cfg.users.push(person("Vice"))
    await chiefs("Chief");await withMaster()
    expect((await reorganize(list=>list.map(t=>t.id==="eng"?{...t,lead:"Vice"}:t),{month:2})).status).toBe(200)
    const can=async(name:string,id:string)=>[(await publish(name,kr(id,a,{home:"eng",master:true}))).status,
      (await call(name,{type:"draft",scope:"team",unit:"eng",rev:(await load("Admin")).drafts["team:eng"]?.rev??0,body:{groups:[]}})).status]
    expect([await can("Chief","c1"),await can("Vice","v1")]).toEqual([[200,200],[409,409]])
    await start();vi.setSystemTime(new Date("2027-05-20T04:00:00Z"))
    expect([await can("Chief","c2"),await can("Vice","v2")]).toEqual([[409,409],[200,200]])
  })
  it("decide about a new quarter by the latest list, and leave a trace of starting one",async()=>{
    mock.cfg.users.push(person("Vice"))
    await chiefs("Chief","Vice");await withMaster()
    expect((await call("Vice",{type:"phase",to:"active",rev:(await live()).rev})).status).toBe(200)
    expect(mock.events.map(e=>[e.actor,e.message])).toEqual([["Vice","2027 Q2 → 进行中"]])
    expect((await call("Chief",{type:"create",id:"2027-q3"})).status).toBe(200)
    const next=async()=>(await load()).catalog["2027-q3"]
    const edit=async(lead:string,members:string[])=>{const db=await next();return (await call("Admin",{type:"change",period:"2027-q3",rev:db.rev,action:"org",label:"org",changes:[],
      teams:project(db,1).teams.map((t:{id:string})=>t.id==="eng"?{...t,lead,members}:t)})).status}
    expect(await edit("Chief",[])).toBe(200)
    expect((await call("Vice",{type:"create",id:"2027-q4"})).status).toBe(409)
    // A later quarter with its own list keeps everybody on it when the lead changes in an earlier one.
    expect(await edit("Chief",["Admin"])).toBe(200)
    expect((await reorganize(list=>list.map(t=>t.id==="eng"?{...t,lead:"Vice",members:["Chief"]}:t))).status).toBe(200)
    expect(project(await next(),1).teams.find((t:{id:string})=>t.id==="eng")).toMatchObject({lead:"Chief",members:["Admin"]})
  })
  it("maintain the master plan without administrator rights",async()=>{
    await withMaster()
    expect((await publish("Chief",kr("x",a,{home:"eng",master:true}))).status).toBe(409)
    expect((await reorganize(list=>list.map(t=>t.id==="eng"?{...t,lead:"Chief"}:t))).status).toBe(200)
    expect((await load("Chief")).catalog[period].supervisor).toBe(true)
    expect((await publish("Chief",kr("x",a,{home:"eng",master:true}))).status).toBe(200)
    expect((await publish("Chief",{id:"m",title:"Deliver m, reworded"})).status).toBe(200)
    expect((await publish("LeadA",kr("own",a))).status).toBe(200)
    expect((await publish("Chief",{id:"own",title:"Not yours"})).status).toBe(409)
    expect((await change("Chief",{action:"org",changes:[],teams:await teams()})).status).toBe(409)
  })
})

describe("aligning a personal OKR",()=>{
  const goal=(id:string,owner:string,unit:string,more:object={})=>kr(id,unit,{personal:true,mode:"person",owner,...more})
  const save=(name:string,unit:string,...changes:object[])=>change(name,{action:"personal",unit,changes})
  const link=(id:string)=>({kind:"kr",id})
  const colleague=(id:string)=>({kind:"personal",id})
  const mine=async(id:string)=>project(await live(),1).personalRows.find((g:{id:string})=>g.id===id)
  it("reaches the master, other teams and colleagues, one KR at a time",async()=>{
    await withMaster()
    expect((await publish("Admin",kr("free","eng",{master:true,awaiting:true}))).status).toBe(200)
    expect((await publish("LeadB",kr("other",b))).status).toBe(200)
    expect((await save("B1",b,goal("theirs","B1",b))).status).toBe(200)
    for(const [i,id] of ["m","free","n","other","theirs"].entries()){
      const target=id==="theirs"?colleague(id):link(id)
      expect((await save("A1",a,goal("p"+i,"A1",a,{objectiveTarget:target}))).status).toBe(200)
      expect((await mine("p"+i)).supports).toEqual([id])
    }
    const objective=async(id:string)=>project(await live(),1).rows.find((g:{id:string})=>g.id===id).objectiveId
    expect((await save("A1",a,goal("own","A1",a,{objectiveTarget:{kind:"o",id:await objective("m")}}))).status).toBe(200)
    expect((await save("A1",a,goal("far","A1",a,{objectiveTarget:{kind:"o",id:await objective("other")}}))).status).toBe(409)
    // v0.14.1 cannot save a quarter where a personal KR supports another one directly, so that form is never stored.
    expect((await save("A1",a,goal("raw","A1",a,{overrideTarget:link("theirs")}))).status).toBe(409)
    expect((await save("A1",a,goal("raw","A1",a,{supports:["theirs"]}))).status).toBe(409)
    expect((await save("A1",a,goal("none","A1",a,{objectiveTarget:link("gone")}))).error).toBe("对齐项已失效，请重新选择")
  })
  it("does not let two people align with each other in a circle",async()=>{
    expect((await save("B1",b,goal("theirs","B1",b))).status).toBe(200)
    expect((await save("A1",a,goal("mine","A1",a,{overrideTarget:colleague("theirs")}))).status).toBe(200)
    expect((await save("B1",b,goal("theirs","B1",b,{overrideTarget:colleague("mine")}))).status).toBe(409)
    expect((await save("B1",b,goal("second","B1",b,{overrideTarget:colleague("mine")}))).status).toBe(409)
    // The same circle through an objective is refused with the name of the KR.
    expect((await save("A1",a,goal("loose","A1",a,{group:"Goal mine",objectiveTarget:colleague("theirs"),overrideTarget:{kind:"none"}}))).status).toBe(200)
    expect((await save("B1",b,{id:"theirs",overrideTarget:colleague("loose")})).status).toBe(200)
    expect((await save("A1",a,{id:"loose",overrideTarget:null})).error).toMatch(/^「Deliver \w+」会形成互相对齐的循环/)
  })
  it("keeps a plan editable after the item it supports was stopped",async()=>{
    expect((await publish("LeadA",kr("t",a))).status).toBe(200)
    expect((await save("A1",a,goal("p","A1",a,{objectiveTarget:link("t")}),goal("q","A1",a,{overrideTarget:link("t")}))).status).toBe(200)
    expect((await change("LeadA",{action:"terminate",changes:[{id:"t",terminated:true,reason:"Dropped"}]})).status).toBe(200)
    const same={home:a,team:a,personal:true,master:false,mode:"person",owner:"A1",supports:[]}
    expect((await save("A1",a,{...same,id:"p",title:"Still going",overrideTarget:null},{...same,id:"q",title:"This too",overrideTarget:link("t")})).status).toBe(200)
    expect((await save("A1",a,goal("more","A1",a,{group:"Goal p",objectiveTarget:link("t")}))).status).toBe(200)
    expect((await save("A1",a,{id:"p",group:"Reworded goal"},{id:"more",group:"Reworded goal"},goal("third","A1",a,{group:"Reworded goal",objectiveTarget:link("t")}))).status).toBe(200)
    expect((await save("A1",a,{...same,id:"p",title:"Picks it again",overrideTarget:link("t")})).status).toBe(409)
  })
})

describe("every step has a way back",()=>{
  const row=async(id:string,month=1)=>project(await live(),month).all.find((g:{id:string})=>g.id===id)
  const stop=(name:string,id:string)=>change(name,{action:"terminate",changes:[{id,terminated:true,reason:"By mistake"}]})
  const restore=(name:string,id:string)=>change(name,{action:"restore",changes:[{id,terminated:false}]})
  const mine=()=>kr("p",a,{personal:true,mode:"person",owner:"A1"})
  it("lets whoever may stop a KR restore it",async()=>{
    await withMaster()
    expect((await publish("LeadA",kr("t",a))).status).toBe(200)
    expect((await change("A1",{action:"personal",unit:a,changes:[mine()]})).status).toBe(200)
    for(const [id,allowed,refused] of [["m",["Admin"],["LeadA","A1"]],["t",["LeadA","Admin"],["LeadB","A1"]],["p",["A1","Admin"],["LeadA","A2"]]] as const){
      for(const name of refused)expect((await stop(name,id)).status).toBe(409)
      for(const name of allowed){
        expect((await stop(name,id)).status).toBe(200)
        expect((await row(id)).terminated).toBe(true)
        expect((await publish("Admin",{id,title:"Edited while stopped"})).status).toBe(409)
        for(const other of refused)expect((await restore(other,id)).status).toBe(409)
        expect((await change(name,{action:"restore",changes:[{id,terminated:false,title:"Changed as well"}]})).status).toBe(409)
        expect((await restore(name,id)).status).toBe(200)
        expect(!!(await row(id)).terminated).toBe(false)
        expect((await restore(name,id)).status).toBe(409)
      }
    }
  })
  it("leaves a KR to whoever has it now",async()=>{
    const personal=(name:string,unit:string,...changes:object[])=>change(name,{action:"personal",unit,changes})
    await withMaster()
    expect((await publish("LeadA",kr("t",a))).status).toBe(200)
    expect((await personal("A1",a,mine())).status).toBe(200)
    await start()
    expect((await call("A1",{type:"report",items:[report("p",await live(),{risk:"Late parts"})]})).result.ok).toEqual(["p"])
    expect((await change("Admin",{month:2,changes:[{id:"t",team:b,mode:"lead",owner:"LeadB",editors:[]}]})).status).toBe(200)
    expect((await change("Admin",{month:2,changes:[{id:"p",mode:"person",owner:"A2"}]})).status).toBe(200)
    // Read as of April, both still belong to the people before.
    expect((await stop("LeadA","t")).status).toBe(409)
    expect((await stop("A1","p")).status).toBe(409)
    expect((await personal("A1",a,{id:"p",title:"Taken back"})).status).toBe(409)
    const issue=(await row("p")).issues[0].id
    expect((await call("A1",{type:"follow",action:"resolve",id:"p",issueId:issue,rev:(await live()).rev})).status).toBe(409)
    expect((await call("A1",{type:"follow",action:"accept",id:"p",acceptNote:"Fine",rev:(await live()).rev})).status).toBe(409)
    vi.setSystemTime(new Date("2027-05-20T04:00:00Z"))
    expect((await call("A2",{type:"report",month:2,items:[report("p",await live(),{},2)]})).result.ok).toEqual(["p"])
  })
  it("keeps an objective whole around stopped KRs",async()=>{
    const personal=(...changes:object[])=>change("A1",{action:"personal",unit:a,changes})
    expect((await publish("LeadA",kr("t",a),kr("u",a))).status).toBe(200)
    expect((await personal(mine(),{...mine(),id:"q",title:"Second"})).status).toBe(200)
    expect((await stop("A1","q")).status).toBe(200)
    // The stopped KR follows a new name, so nothing is left under the old one and it returns to the right place.
    expect((await personal({id:"p",group:"New name"})).status).toBe(200)
    expect((await row("q")).group).toBe("New name")
    expect((await restore("A1","q")).status).toBe(200)
    expect((await personal({id:"p",objectiveTarget:{kind:"kr",id:"t"}})).status).toBe(200)
    expect([(await row("p")).supports,(await row("q")).supports]).toEqual([["t"],["t"]])
    // Handing a KR over and back next to a stopped one leaves the objective usable.
    expect((await stop("A1","q")).status).toBe(200)
    for(const owner of ["A2","A1"])expect((await change("Admin",{changes:[{id:"p",mode:"person",owner}]})).status).toBe(200)
    expect((await personal({...mine(),id:"r",title:"Third",group:"New name"})).status).toBe(200)
    // Only the spelling changes. The stopped KR takes it over, or the plan would show the objective twice.
    expect((await personal({id:"p",group:"New Name."},{id:"r",group:"New Name."})).status).toBe(200)
    expect((await row("q")).group).toBe("New Name.")
  })
  it("moves a stopped KR only when its whole objective is renamed",async()=>{
    const goal={group:"Goal"}, master={...goal,home:"eng",master:true}
    expect((await publish("Admin",kr("m",a,master),kr("n",a,master))).status).toBe(200)
    expect((await publish("LeadA",kr("t",a,goal),kr("u",a,goal),kr("v",a,goal))).status).toBe(200)
    expect((await stop("Admin","n")).status).toBe(200)
    expect((await stop("LeadA","v")).status).toBe(200)
    // Down to the team: the master keeps its objective for what stays there.
    expect((await change("Admin",{action:"place",changes:[{id:"m",master:false,home:a,group:"Other results",boardGroup:"Goal"}]})).status).toBe(200)
    expect((await row("n")).group).toBe("Goal")
    // One KR gets another objective, the rest stay.
    expect((await change("LeadA",{action:"edit",unit:a,changes:[{id:"t",group:"Elsewhere"}]})).status).toBe(200)
    expect((await row("v")).group).toBe("Goal")
    expect((await restore("LeadA","v")).status).toBe(200)
    expect((await row("v")).group).toBe("Goal")
    // Also for a KR that came down from the master, and when an owner changes in the same step.
    expect((await publish("LeadA",kr("w",a,{group:"Other results"}))).status).toBe(200)
    expect((await stop("LeadA","m")).status).toBe(200)
    expect((await publish("LeadA",{id:"w",group:"Real name",mode:"person",owner:"A1"})).status).toBe(200)
    expect((await row("m")).group).toBe("Real name")
  })
  it("gives part of a personal objective its own alignment once it has its own name",async()=>{
    const personal=(...changes:object[])=>change("A1",{action:"personal",unit:a,changes})
    const to=(id:string)=>({kind:"kr",id})
    expect((await publish("LeadA",kr("t",a),kr("u",a))).status).toBe(200)
    expect((await personal({...mine(),objectiveTarget:to("t")},{...mine(),id:"q",title:"Second",objectiveTarget:to("t")})).status).toBe(200)
    expect((await personal({id:"p",group:"Apart"},{...mine(),id:"r",title:"Third",group:"Apart"},{id:"q",objectiveTarget:to("u")})).status).toBe(200)
    expect([(await row("p")).supports,(await row("r")).supports,(await row("q")).supports]).toEqual([["t"],["t"],["u"]])
    expect((await row("r")).objectiveId).toBe((await row("p")).objectiveId)
    // The same with an alignment that has gone stale since, next to a KR that is about to leave.
    expect((await change("Admin",{month:2,changes:[{id:"p",mode:"person",owner:"A2"}]})).status).toBe(200)
    expect((await stop("LeadA","t")).status).toBe(200)
    expect((await personal({id:"r",group:"Once more"},{...mine(),id:"s",title:"Fourth",group:"Once more",objectiveTarget:to("t")})).status).toBe(200)
    expect((await row("s")).supports).toEqual(["t"])
  })
  it("keeps two personal objectives apart when one takes over the other's name",async()=>{
    const personal=(name:string,...changes:object[])=>change(name,{action:"personal",unit:a,changes})
    const learn={group:"Learn",personal:true,mode:"person"}
    expect((await personal("A1",kr("l",a,{...learn,owner:"A1"}),kr("g",a,{...learn,owner:"A1",group:"Grow"}))).status).toBe(200)
    expect((await personal("A2",kr("h",a,{...learn,owner:"A2"}))).status).toBe(200)
    expect((await change("Admin",{changes:[{id:"h",mode:"person",owner:"A1"}]})).status).toBe(200)
    expect((await personal("A1",{id:"g",group:"Apart"},{id:"l",group:"Grow"})).status).toBe(200)
    expect(new Set([(await row("l")).objectiveId,(await row("g")).objectiveId,(await row("h")).objectiveId]).size).toBe(3)
  })
  it("does not hand the alignment of stopped KRs to an objective that is written again",async()=>{
    const personal=(...changes:object[])=>change("A1",{action:"personal",unit:a,changes})
    const to=(id:string)=>({kind:"kr",id})
    expect((await publish("LeadA",kr("t",a),kr("u",a))).status).toBe(200)
    expect((await personal({...mine(),objectiveTarget:to("t")},{...mine(),id:"q",title:"Second",objectiveTarget:to("t")})).status).toBe(200)
    expect((await stop("A1","p")).status).toBe(200)
    // Renamed, and the old name used again for something else in the same step.
    expect((await personal({id:"q",group:"Renamed"},{...mine(),id:"n",title:"New one",objectiveTarget:to("u")})).status).toBe(200)
    expect([(await row("q")).supports,(await row("n")).supports]).toEqual([["t"],["u"]])
    for(const id of ["q","n"])expect((await stop("A1",id)).status).toBe(200)
    expect((await personal({...mine(),id:"o",title:"Without alignment"})).status).toBe(200)
    expect((await row("o")).supports).toEqual([])
    // Going on under the old card keeps its alignment, even when that item is stopped.
    expect((await stop("LeadA","u")).status).toBe(200)
    expect((await stop("A1","o")).status).toBe(200)
    expect((await personal({...mine(),id:"l",title:"Goes on",objectiveTarget:to("u")})).status).toBe(200)
    // Also when that card gets a new name in the same step.
    expect((await personal({...mine(),id:"k",title:"Under a new name",group:"Goal later",objectiveTarget:to("u")})).status).toBe(200)
    expect((await restore("A1","n")).status).toBe(200)
    expect((await row("n")).objectiveId).toBe((await row("l")).objectiveId)
  })
  it("keeps a team objective for those aligned with it when all its KRs are replaced",async()=>{
    expect((await publish("LeadA",kr("t",a,{group:"Speed"}))).status).toBe(200)
    const objective=(await row("t")).objectiveId
    expect((await change("A1",{action:"personal",unit:a,changes:[{...mine(),objectiveTarget:{kind:"o",id:objective}}]})).status).toBe(200)
    expect((await stop("LeadA","t")).status).toBe(200)
    expect((await publish("LeadA",kr("t2",a,{group:"Speed"}))).status).toBe(200)
    expect((await row("t2")).objectiveId).toBe(objective)
    // Renamed and written again in one step, the two are different objectives.
    expect((await publish("LeadA",{id:"t2",group:"Speed of delivery"},kr("t3",a,{group:"Speed"}))).status).toBe(200)
    expect((await row("t3")).objectiveId).not.toBe((await row("t2")).objectiveId)
  })
  it("keeps a handed over KR apart from the former objective in every month",async()=>{
    expect((await publish("LeadA",kr("t",a),kr("u",a))).status).toBe(200)
    expect((await change("A1",{action:"personal",unit:a,changes:[{...mine(),objectiveTarget:{kind:"kr",id:"t"}},{...mine(),id:"q",title:"Second",objectiveTarget:{kind:"kr",id:"t"}}]})).status).toBe(200)
    expect((await change("Admin",{action:"edit",unit:a,month:3,changes:[{id:"p",title:"Corrected from June"}]})).status).toBe(200)
    expect((await change("Admin",{changes:[{id:"p",mode:"person",owner:"A2"}]})).status).toBe(200)
    expect((await change("A1",{action:"personal",unit:a,changes:[{id:"q",objectiveTarget:{kind:"kr",id:"u"}}]})).status).toBe(200)
    for(const month of [1,2,3])expect([(await row("p",month)).supports,(await row("q",month)).supports]).toEqual([["t"],["u"]])
  })
  it("restores in an earlier month what a later one already restored, and keeps an owner when only contributors change",async()=>{
    expect((await publish("LeadA",kr("t",a,{mode:"person",owner:"A1"}))).status).toBe(200)
    expect((await stop("LeadA","t")).status).toBe(200)
    expect((await change("LeadA",{action:"restore",month:2,changes:[{id:"t",terminated:false}]})).status).toBe(200)
    expect((await restore("LeadA","t")).status).toBe(200)
    // A stop planned for later can be brought forward.
    expect((await change("LeadA",{action:"terminate",month:3,changes:[{id:"t",terminated:true,reason:"Ends in June"}]})).status).toBe(200)
    expect((await change("LeadA",{action:"terminate",month:2,changes:[{id:"t",terminated:true,reason:"Ended early"}]})).status).toBe(200)
    for(const month of [3,2])expect((await change("LeadA",{action:"restore",month,changes:[{id:"t",terminated:false}]})).status).toBe(200)
    expect((await reorganize(list=>list.map(t=>t.id===a?{...t,members:["A2"]}:t))).status).toBe(200)
    expect((await change("LeadA",{changes:[{id:"t",team:a,editors:["A2"]}]})).status).toBe(200)
    expect(await row("t")).toMatchObject({owner:"A1",editors:["A2"]})
  })
  it("refuses changes without content and fields that are worked out",async()=>{
    for(const data of [{action:"note",changes:[]},{action:"note",changes:[],label:{x:1}},{changes:[{id:"x"}],people:{x:1}},{changes:{}}])expect((await change("A1",data)).status).toBe(409)
    expect((await change("B1",{action:"personal",unit:b,changes:[kr("theirs",b,{personal:true,mode:"person",owner:"B1"})]})).status).toBe(200)
    for(const more of [{directSupports:["theirs"]},{objectiveId:"theirs"}])expect((await change("A1",{action:"personal",unit:a,changes:[{...mine(),...more}]})).status).toBe(409)
    as("Admin")
    expect((await roster(new NextRequest("https://review.example.org/api/admin/organization?period="+period))).status).toBe(200)
  })
  it("brings a KR back under an objective that was written again meanwhile",async()=>{
    expect((await publish("LeadA",kr("t",a,{group:"Shared goal"}))).status).toBe(200)
    expect((await stop("LeadA","t")).status).toBe(200)
    expect((await publish("LeadA",kr("u",a,{group:"Shared goal"}))).status).toBe(200)
    expect((await restore("LeadA","t")).status).toBe(200)
    expect((await row("t")).objectiveId).toBe((await row("u")).objectiveId)
  })
  it("lets a lead give back a master KR until there is progress, and the CTO or an administrator at any time",async()=>{
    await withMaster()
    const back=(name:string,id:string)=>change(name,{action:"return",changes:[{id,team:"eng",awaiting:true,suggest:"",mode:"lead",owner:"",editors:[]}]})
    expect((await back("LeadB","m")).status).toBe(409)
    expect((await back("LeadA","m")).status).toBe(200)
    expect([needsTeam(await row("m")),(await row("m")).owner]).toEqual([true,""])
    expect((await change("LeadA",{action:"claim",unit:a,changes:[{id:"m",team:a,owner:"A1",mode:"person",suggest:a,awaiting:false}]})).status).toBe(200)
    await start()
    expect((await call("A1",{type:"report",items:[report("m",await live())]})).result.ok).toEqual(["m"])
    expect((await back("LeadA","m")).error).toBe("这条 KR 已有进展，请由 CTO/VP 或管理员退回")
    expect((await back("Admin","m")).status).toBe(200)
    expect((await publish("LeadA",kr("t",a))).status).toBe(200)
    expect((await back("LeadA","t")).status).toBe(409)
  })
  it("gives administrators full control over a member's personal OKR, and nobody else",async()=>{
    expect((await publish("LeadA",kr("t",a))).status).toBe(200)
    const objective=(await row("t")).objectiveId
    expect((await change("A1",{action:"personal",unit:a,changes:[{...mine(),objectiveTarget:{kind:"o",id:objective}},{...mine(),id:"q",title:"Second",objectiveTarget:{kind:"o",id:objective}}]})).status).toBe(200)
    const edit=(name:string,patch:object)=>change(name,{action:"edit",unit:a,changes:[{id:"p",...patch}]})
    for(const name of ["LeadA","A2"])expect((await edit(name,{title:"Not yours"})).status).toBe(409)
    expect((await edit("Admin",{title:"Corrected",overrideTarget:{kind:"kr",id:"t"}})).status).toBe(200)
    expect(await row("p")).toMatchObject({title:"Corrected",owner:"A1",supports:["t"]})
    expect((await edit("Admin",{overrideTarget:null})).status).toBe(200)
    // Only its own team can take it, and the rest of the objective stays with its author.
    const hand=(owner:string,unit=a)=>change("Admin",{changes:[{id:"p",team:unit,home:unit,mode:"person",owner,editors:[]}]})
    expect((await hand("B1")).status).toBe(409)
    // A direct alignment that means nothing to the new owner is dropped, not left broken.
    expect((await change("A1",{action:"personal",unit:a,changes:[{...mine(),id:"d",title:"Direct",group:"Direct goal",overrideTarget:{kind:"o",id:objective}}]})).status).toBe(200)
    expect((await change("Admin",{changes:[{id:"d",team:b,home:b,mode:"person",owner:"B1"}]})).status).toBe(200)
    expect(await row("d")).toMatchObject({alignedObjectiveId:null,supports:[],overrideTarget:{kind:"none"}})
    expect((await hand("A2")).status).toBe(200)
    const [moved,stayed]=[await row("p"),await row("q")]
    expect([moved.owner,stayed.owner,moved.objectiveId===stayed.objectiveId]).toEqual(["A2","A1",false])
    expect([moved.alignedObjectiveId,stayed.alignedObjectiveId]).toEqual([objective,objective])
    // B1 plans an objective of the same name from the second month on. The KR joins it instead of being refused.
    expect((await change("B1",{action:"personal",unit:b,month:2,changes:[kr("z",b,{personal:true,mode:"person",owner:"B1",group:"Goal p"})]})).status).toBe(200)
    expect((await hand("B1",b)).status).toBe(200)
    expect((await row("p",2)).objectiveId).toBe((await row("z",2)).objectiveId)
    expect(await row("p")).toMatchObject({owner:"B1",team:b,home:b,alignedObjectiveId:null,supports:[]})
  })
})

describe("visibility",()=>{
  it("shows personal OKRs to everyone and drafts to their author only",async()=>{
    const goal=kr("p",a,{personal:true,mode:"person",owner:"A1"})
    expect((await change("A1",{action:"personal",unit:a,changes:[goal]})).status).toBe(200)
    expect((await call("A2",{type:"draft",scope:"personal",unit:a,rev:0,body:{groups:[{title:"Secret",rows:[{team:a,title:"x"}]}]}})).status).toBe(200)
    const other=await load("B1")
    expect(project(other.catalog[period],1).personalRows.map((g:{id:string})=>g.id)).toEqual(["p"])
    expect(other.drafts).toEqual({})
  })
  it("gives colleagues without an account the live quarter, read-only",async()=>{
    await withMaster()
    const guest="someone@company.example"
    const state=await load(guest)
    expect(state.catalog[period].events).toHaveLength(2)
    expect([state.isAdmin,state.catalog[period].supervisor,state.drafts]).toEqual([false,false,{}])
    as(guest)
    expect((await calendar(send({}))).status).toBe(200)
    for(const data of [{type:"change",rev:1,changes:[]},{type:"draft",scope:"team",unit:a,rev:0,body:{}},{type:"report",items:[]},{type:"draftState",scope:"team",unit:a}]){
      expect((await call(guest,data)).status).toBe(409)
    }
    expect((await call("stranger@elsewhere.example",{type:"load"})).status).toBe(403)
  })
})

describe("organization changes",()=>{
  const disable=(...names:string[])=>{for(const u of mock.cfg.users)if(names.includes(u.displayName))u.enabled=false}
  it("is not blocked by people who left other teams",async()=>{
    disable("A1","B1")
    expect((await reorganize(list=>list.map(t=>t.id===a?{...t,color:"amber"}:t))).status).toBe(200)
    disable("LeadB")
    expect((await reorganize(list=>list.map(t=>t.id===a?{...t,members:["A2"]}:t))).status).toBe(200)
    const back=await reorganize(list=>list.map(t=>t.id===a?{...t,members:["A2","B1"]}:t))
    expect([back.status,back.error]).toEqual([409,"A：B1 不是在职人员，新增人员请先在管理后台建档"])
  })
  it("knows an account that was created a moment ago",async()=>{
    mock.cfg.users.push(person("New"))
    as("Admin")
    const url="https://review.example.org/api/admin/organization?period="+period
    const {teams:list,revision,workspaceRevision}=await (await roster(new NextRequest(url))).json()
    const row=list.find((t:{id:string})=>t.id===a)
    const saved=await organize(send({team:{...row,members:[...row.members,"new@example.org"]},retire:false,revision,workspaceRevision},url))
    expect(saved.status).toBe(200)
    expect((await teams()).find(t=>t.id===a)!.members).toContain("New")
  })
  it("waits for a team's unpublished plan but not for anyone's personal draft",async()=>{
    const body=(title:string)=>({groups:[{title,rows:[{team:b,title}]}]})
    const merge=()=>reorganize(list=>list.map(t=>t.id===b?{...t,mergedInto:a}:t))
    expect((await call("B1",{type:"draft",scope:"personal",unit:b,rev:0,body:body("Mine")})).status).toBe(200)
    expect((await call("LeadB",{type:"draft",scope:"team",unit:b,rev:0,body:body("Plan")})).status).toBe(200)
    const blocked=await merge()
    expect(blocked.status).toBe(409)
    expect(blocked.error).toBe("B 在 2027 Q2 有未发布的计划草稿（LeadB 最后编辑），请先发布或放弃，再合并")
    expect((await call("LeadB",{type:"draft",scope:"team",unit:b,rev:1,body:null})).status).toBe(200)
    expect((await merge()).status).toBe(200)
    const drafts=(await load("B1")).drafts
    expect(Object.keys(drafts)).toEqual(["personal:"+a])
    expect(drafts["personal:"+a]).toMatchObject({rev:0,body:{groups:[{title:"Mine",rows:[{team:a}]}]}})
    expect((await call("B1",{type:"draft",scope:"personal",unit:a,rev:0,body:drafts["personal:"+a].body})).result).toEqual({rev:1})
  })
  it("merges same-named objectives and lets members move on afterwards",async()=>{
    await publish("LeadA",kr("a1",a,{group:"Other results"}))
    await publish("LeadB",kr("b1",b,{group:"Other results"}))
    expect((await reorganize(list=>list.map(t=>t.id===b?{...t,mergedInto:a}:t))).status).toBe(200)
    const rows=project(await live(),1).rows
    expect(new Set(rows.map((g:{objectiveId:string})=>g.objectiveId)).size).toBe(1)
    expect(rows.every((g:{team:string;home:string})=>g.team===a&&g.home===a)).toBe(true)
    expect((await teams()).find(t=>t.id===a)!.members).toEqual(["A1","A2","LeadB","B1","B2"])
    expect((await reorganize(list=>list.map(t=>t.id===a?{...t,members:["A1","A2"]}:t))).status).toBe(200)
    expect((await teams()).find(t=>t.id===a)!.members).toEqual(["A1","A2"])
  })
  it("keeps merged members, objectives and alignment intact in later months and in the next quarter",async()=>{
    const q3="2027-q3"
    await publish("LeadB",kr("b1",b,{group:"Other results"}))
    await publish("LeadA",kr("a1",a,{group:"Other results"}))
    const objective=project(await live(),1).rows.find((g:{id:string})=>g.id==="b1").objectiveId
    expect((await change("B1",{action:"personal",unit:b,changes:[kr("p",b,{personal:true,mode:"person",owner:"B1",objectiveTarget:{kind:"o",id:objective}})]})).status).toBe(200)
    // A later edit of the moving KR carries its old objective and would undo the join from that month on.
    expect((await publish("LeadB",{id:"b1",title:"Deliver b1 in May"})).status).toBe(200)
    expect((await change("LeadB",{action:"plan",month:2,changes:[{id:"b1",criterion:"12 units b1"}]})).status).toBe(200)
    as("Admin")
    expect((await periods(send({id:q3,period}))).status).toBe(200)
    const next=async(name:string,data:object)=>{const db=(await call(name,{type:"load",period:q3})).state.catalog[q3];return call(name,{type:"change",period:q3,rev:db.rev,...data})}
    await next("LeadA",{action:"plan",changes:[kr("na",a,{group:"Other results"})]})
    await next("LeadB",{action:"plan",changes:[kr("nb",b,{group:"Other results"})]})
    const list=project((await call("Admin",{type:"load",period:q3})).state.catalog[q3],1).teams as Awaited<ReturnType<typeof teams>>
    expect((await next("Admin",{action:"org",changes:[],teams:list.map(t=>t.id===a?{...t,members:["A1"]}:t)})).status).toBe(200)

    expect((await reorganize(list=>list.map(t=>t.id===b?{...t,mergedInto:a}:t))).status).toBe(200)
    const now=await live()
    for(const month of [1,2,3]){
      const {rows,personalRows}=project(now,month)
      expect(new Set(rows.map((g:{objectiveId:string})=>g.objectiveId)).size).toBe(1)
      expect(personalRows[0].alignedObjectiveId).toBe(rows[0].objectiveId)
    }
    const later=(await call("Admin",{type:"load",period:q3})).state.catalog[q3]
    expect(new Set(project(later,3).rows.map((g:{objectiveId:string})=>g.objectiveId)).size).toBe(1)
    expect(project(later,3).teams.find((t:{id:string})=>t.id===a).members).toEqual(["A1","LeadB","B1","B2"])
    expect((await next("LeadA",{action:"plan",changes:[kr("nc",a)]})).status).toBe(200)
  })
  it("takes people along who join a team that is due to merge later",async()=>{
    expect((await reorganize(list=>list.map(t=>t.id===b?{...t,mergedInto:a}:t),{month:2})).status).toBe(200)
    mock.cfg.users.push(person("New"))
    expect((await reorganize(list=>list.map(t=>t.id===b?{...t,members:[...t.members,"New"]}:t))).status).toBe(200)
    const db=await live()
    expect(project(db,2).teams.find((t:{id:string})=>t.id===a).members).toContain("New")
  })
  it("does not lose people whose team changed around a merge",async()=>{
    const q3="2027-q3", members=(db:Parameters<typeof project>[0],id:string,month=3)=>project(db,month).teams.find((t:{id:string})=>t.id===id)?.members
    mock.cfg.users.push(person("Hire"),person("New"),person("Nora"))
    as("Admin")
    expect((await periods(send({id:q3,period}))).status).toBe(200)
    const later=async()=>(await call("Admin",{type:"load",period:q3})).state.catalog[q3]
    const planned=await later()
    expect((await call("Admin",{type:"change",period:q3,rev:planned.rev,action:"org",changes:[],
      teams:project(planned,1).teams.map((t:{id:string})=>t.id===b?{...t,mergedInto:a}:t)})).status).toBe(200)
    // Entered after the merge was planned, but taking effect before it.
    expect((await reorganize(list=>[...list.map(t=>t.id===a?{...t,members:[...t.members,"Hire"]}:t.id===b?{...t,members:["B1","New"]}:t),
      {id:"c",name:"C",lead:"B2",parent:"eng",members:[]}])).status).toBe(200)
    expect(members(await later(),a)).toEqual(["A1","A2","Hire","LeadB","B1","New"])
    expect((await call("Hire",{type:"change",period:q3,rev:(await later()).rev,action:"personal",unit:a,changes:[kr("h",a,{personal:true,mode:"person",owner:"Hire"})]})).status).toBe(200)
    // The merging team already had a later change of its own when the merge was entered.
    expect((await reorganize(list=>list.map(t=>t.id===b?{...t,lead:"Nora"}:t),{month:2})).status).toBe(200)
    expect((await reorganize(list=>list.map(t=>t.id===b?{...t,mergedInto:a}:t))).status).toBe(200)
    expect(members(await live(),a,2)).toEqual(expect.arrayContaining(["LeadB","Nora","New"]))
    expect(members(await live(),a,1)).not.toContain("Nora")
  })
  it("clears only the draft that moved along, not other text left behind",async()=>{
    mock.cfg.users.find(u=>u.displayName==="B1")!.teams=["B","A"]
    expect((await reorganize(list=>[...list.map(t=>t.id===a?{...t,members:[...t.members,"B1"]}:t),{id:"c",name:"C",lead:"B2",parent:"eng",members:["B1"]}])).status).toBe(200)
    const draft=(unit:string,rev:number,body:object)=>call("B1",{type:"draft",scope:"personal",unit,rev,body})
    const text=(key:string,unit:string)=>({groups:[{key,title:key,rows:[{key:key+"-1",team:unit,title:key}]}]})
    expect((await draft(b,0,text("from-b",b))).status).toBe(200)
    expect((await draft("c",0,text("from-c","c"))).status).toBe(200)
    expect((await reorganize(list=>list.map(t=>({...t,members:t.id===a?[...new Set([...t.members,"B1"])]:t.members.filter(n=>n!=="B1")})))).status).toBe(200)
    const carried=(await load("B1")).drafts, moved=carried["personal:"+a].body
    expect((await draft(a,carried["personal:"+a].rev,moved)).status).toBe(200)
    const kept=Object.values((await load("B1")).drafts).map(d=>(d as {body?:{groups:{title:string}[]}}).body?.groups[0].title).filter(Boolean)
    expect(kept.sort()).toEqual(["from-b","from-c"])
  })
  it("does not mistake a disabled account for a roster change",async()=>{
    expect((await reorganize(list=>list.map(t=>t.id===b?{...t,members:["B1"]}:t),{month:2})).status).toBe(200)
    disable("B2")
    expect((await reorganize(list=>list.map(t=>t.id===a?{...t,color:"amber"}:{...t,members:t.members.filter(n=>n!=="B2")}))).status).toBe(200)
  })
  it("continues a draft after an earlier plan of the same person, once",async()=>{
    const draft=(rev:number,unit:string,body:object|null)=>call("A1",{type:"draft",scope:"personal",unit,rev,body})
    const body=(unit:string)=>({groups:[{title:"Mine",rows:[{team:unit,title:"x"}]}]})
    mock.cfg.users.find(u=>u.displayName==="A1")!.teams=["A","B"]
    expect((await reorganize(list=>list.map(t=>t.id===b?{...t,members:[...t.members,"A1"]}:t))).status).toBe(200)
    expect((await draft(0,a,body(a))).status).toBe(200)
    expect((await draft(1,a,null)).status).toBe(200)
    expect((await draft(0,b,body(b))).status).toBe(200)
    expect((await reorganize(list=>list.map(t=>t.id===b?{...t,mergedInto:a}:t))).status).toBe(200)
    const carried=(await load("A1")).drafts
    expect(carried).toMatchObject({["personal:"+a]:{rev:2,body:{groups:[{title:"Mine",rows:[{team:a}]}]}}})
    expect((await draft(2,a,carried["personal:"+a].body)).status).toBe(200)
    expect((await draft(3,a,null)).status).toBe(200)
    expect(Object.values((await load("A1")).drafts).every(d=>!(d as {body:unknown}).body)).toBe(true)
  })
  it("moves one KR under another objective without blocking anyone else",async()=>{
    await publish("LeadA",kr("x1",a,{group:"X"}),kr("x2",a,{group:"X"}),kr("y1",a,{group:"Y"}))
    expect((await change("LeadA",{action:"edit",changes:[{id:"x1",group:"Y"}]})).status).toBe(200)
    const rows=project(await live(),1).rows as {id:string;objectiveId:string}[]
    const of=(id:string)=>rows.find(g=>g.id===id)!.objectiveId
    expect([of("x1")===of("y1"),of("x2")===of("y1")]).toEqual([true,false])
    expect((await publish("LeadA",{id:"x2",group:"Y"})).error).toBe("不同目标名称重复，请重命名后发布：Y")
  })
  it("says when a later month already decides the same thing",async()=>{
    expect((await reorganize(list=>list.map(t=>t.id===b?{...t,lead:"B1"}:t),{month:3})).status).toBe(200)
    const earlier=await reorganize(list=>list.map(t=>t.id===b?{...t,lead:"B2"}:t))
    expect([earlier.status,earlier.error]).toEqual([409,"B：6 月起已有同一项调整，请切换到该月修改"])
    expect((await reorganize(list=>list.map(t=>t.id===b?{...t,color:"rose"}:t))).status).toBe(200)
  })
  it("retires a team mid-quarter once its work has moved",async()=>{
    await publish("LeadB",kr("b1",b))
    const retire=(list:Awaited<ReturnType<typeof teams>>)=>list.map(t=>t.id===b?{...t,retired:true}:t)
    expect((await reorganize(retire,{month:2})).status).toBe(409)
    expect((await change("Admin",{month:2,changes:[{id:"b1",team:a,home:a,mode:"lead",owner:"LeadA"}]})).status).toBe(200)
    expect((await reorganize(retire,{month:2})).status).toBe(200)
    const db=await live()
    expect([1,2].map(m=>project(db,m).teams.some((t:{id:string})=>t.id===b))).toEqual([true,false])
  })
})

it("tells an open form whether the thing it edits has changed",async()=>{
  const {basisOf}=await import("../../local/model.mjs")
  await withMaster();await publish("LeadA",kr("x",a),kr("y",a));await start()
  const before=await live(), basis=(kind:string,id?:string)=>(db:typeof before)=>basisOf(db,kind,id)
  const forms=[basis("edit","x"),basis("claim","y"),basis("org"),basis("pick","")], then=forms.map(f=>f(before))
  const changed=async()=>{const now=await live();return forms.map((f,i)=>f(now)!==then[i])}
  expect((await call("LeadA",{type:"report",items:[report("x",before)]})).result.ok).toEqual(["x"])
  await publish("LeadB",kr("z",b))
  expect(await changed()).toEqual([false,false,false,false])
  expect((await publish("LeadA",{id:"x",criterion:"25 units x"})).status).toBe(200)
  expect(await changed()).toEqual([true,false,false,false])
  expect((await reorganize(list=>list.map(t=>t.id===b?{...t,members:["B1"]}:t))).status).toBe(200)
  expect(await changed()).toEqual([true,false,true,false])
})

describe("editing a KR that already has reports",()=>{
  const row=async()=>project(await live(),1).rows.find((g:{id:string})=>g.id==="m")
  it("keeps reports through rewording and asks for review when the target changes",async()=>{
    await withMaster();await start()
    await call("LeadA",{type:"report",items:[report("m",await live())]})
    await publish("Admin",{id:"m",criterion:"10 units m."})
    expect(await row()).toMatchObject({criterion:"10 units m.",finalScore:50,review:false})
    await publish("Admin",{id:"m",title:"Ship m",criterion:"10 units of m"})
    expect(await row()).toMatchObject({title:"Ship m",finalScore:50,review:false})
    await publish("Admin",{id:"m",criterion:"Ten units of m",restated:false})
    expect(await row()).toMatchObject({finalScore:50,review:false})
    await publish("Admin",{id:"m",criterion:"20 units of m"})
    expect(await row()).toMatchObject({finalScore:null,review:true})
    expect(await row()).not.toHaveProperty("restated")
  })
  it("names the KR when a duplicate is refused",async()=>{
    await publish("LeadA",kr("a1",a))
    const again=await publish("LeadA",kr("a2",a,{title:"Deliver a1",criterion:"10 units a1"}))
    expect([again.status,again.error]).toEqual([409,"本组已有相同的结果和验收标准，请使用已有 KR：Deliver a1"])
  })
})

describe("drafts and versions",()=>{
  const save=(rev:number,body:object|null,name="LeadA")=>call(name,{type:"draft",scope:"team",unit:a,rev,body})
  it("tells a client whether its lost save arrived",async()=>{
    expect((await save(0,{groups:[]})).result).toEqual({rev:1})
    expect(await save(0,{groups:[1]})).toMatchObject({status:409,code:"draft-conflict"})
    expect((await call("LeadA",{type:"draftState",scope:"team",unit:a})).result).toEqual({rev:1,author:"LeadA",body:{groups:[]}})
    expect((await call("LeadB",{type:"draftState",scope:"team",unit:a})).status).toBe(409)
  })
  it("does not announce drafts as news, and marks a superseded plan",async()=>{
    const version=async()=>(await call("B1",{type:"poll"})).result.version
    const before=await version()
    expect((await load("B1")).version).toBe(before)
    await save(0,{groups:[]})
    expect(await version()).toBe(before)
    const rev=(await live()).rev
    await publish("LeadB",kr("b1",b))
    expect(await version()).not.toBe(before)
    expect(await call("LeadA",{type:"change",rev,action:"plan",changes:[kr("a1",a)]})).toMatchObject({status:409,code:"stale"})
  })
  it("retries when another instance saved first, and reads only what is new",async()=>{
    mock.conflicts=2
    expect((await save(0,{groups:[]})).status).toBe(200)
    mock.reads=0
    expect((await save(1,{groups:[2]})).status).toBe(200)
    expect(mock.reads).toBe(0)
  })
})

describe("starting a quarter",()=>{
  it("closes the quarter kept in the admin config in the same commit",async()=>{
    await withMaster()
    const {periods:list}=await (await start()).json()
    expect(list.map((p:{id:string;teamStatus?:string;status?:string})=>[p.id,p.teamStatus??p.status])).toEqual([[period,"active"],["2027-q1","closing"],["2026-q4","locked"],["2026-q3","locked"]])
  })
  it("adds the last archived quarter as closing and locks older ones",()=>{
    const q3={id:"2026-q3",label:"Q3",labelEn:"Q3",shortLabel:"2026 Q3",status:"active" as const}
    const settled=settleEarlierPeriods([q3],"2027-q1",["2026-q3","2026-q4","2027-q1"])
    expect(settled.map(p=>[p.id,p.status,p.shortLabel])).toEqual([["2026-q4","closing","2026 Q4"],["2026-q3","locked","2026 Q3"]])
    expect(settleEarlierPeriods(settled,"2027-q2",["2026-q3","2026-q4","2027-q1"],["2027-q1","2027-q2"]).map(p=>[p.id,p.status]))
      .toEqual([["2026-q4","locked"],["2026-q3","locked"]])
    const locked=settled.map(p=>({...p,status:"locked" as const}))
    expect(settleEarlierPeriods(locked,"2027-q1",["2026-q4"])).toEqual(locked)
  })
  it("lets an administrator archive and reopen that quarter, and nobody else",async()=>{
    mock.cfg.periods=[{id:"2026-q4",shortLabel:"2026 Q4",status:"closing"}]
    const move=async(name:string,to:string)=>{as(name);return (await periods(send({period:"2026-q4",to}))).status}
    expect(await move("LeadA","locked")).toBe(403)
    expect(await move("Admin","active")).toBe(409)
    expect(await move("Admin","locked")).toBe(200)
    expect(mock.cfg.periods[0].status).toBe("locked")
    expect(await move("Admin","closing")).toBe(200)
  })
})

describe("the first days of a month, while the month before is still being written up",()=>{
  const personal=(id:string,unit:string,owner:string,more:object={})=>kr(id,unit,{personal:true,mode:"person",owner,...more})
  const early=()=>vi.setSystemTime(new Date("2027-05-03T04:00:00Z"))
  type Row={id:string;title:string;owner:string;report?:{pct:number};startsLater?:boolean;reportMonth?:number;finalScore:number|null;accepted?:object;exempt?:boolean}
  // What a page shows unless a month was picked, as main.jsx puts it together.
  const shown=async()=>{const db=await live();return withReportsOf(project(db,2),project(db,1),reportingMonth(period)) as {rows:Row[];all:Row[];teams:{id:string;lead:string}[]}}
  const row=async(id:string)=>(await shown()).all.find(g=>g.id===id)!
  beforeEach(async()=>{await withMaster();await publish("LeadA",kr("t",a));await start()})

  it("asks for last month, on top of today's plan",async()=>{
    expect(reportingMonth(period)).toBe(1)
    early()
    expect(reportingMonth(period)).toBe(1)
    expect((await change("LeadA",{month:2,action:"plan",changes:[{id:"t",title:"Reworded"},kr("new",a)]})).status).toBe(200)
    expect(await row("t")).toMatchObject({title:"Reworded",reportMonth:1})
    expect([due(await row("t")),canWrite(await row("t"),"LeadA")]).toEqual([true,true])
    // A KR that starts this month is on show and owes nothing yet.
    expect([(await row("new")).startsLater,required(await row("new")),due(await row("new")),canWrite(await row("new"),"LeadA")]).toEqual([true,false,false,false])
    expect((await call("LeadA",{type:"report",month:1,items:[report("t",await live())]})).result.ok).toEqual(["t"])
    expect([filed(await row("t")),(await row("t")).finalScore]).toEqual([true,50])
    vi.setSystemTime(new Date("2027-05-11T04:00:00Z"))
    expect(reportingMonth(period)).toBe(2)
  })
  it("leaves a missing report with whoever had the KR that month",async()=>{
    early()
    expect((await change("LeadB",{month:2,changes:[{id:"n",mode:"person",owner:"B2",editors:[]}]})).status).toBe(200)
    const n=await row("n")
    expect([n.owner,reporterOf(n),due(n)]).toEqual(["B2","B1",true])
    expect([canWrite(n,"B1"),canWrite(n,"B2"),canFill(n,"LeadB")]).toEqual([true,false,true])
    // The server holds the same view, so that nobody is offered a form it will refuse.
    expect((await call("B2",{type:"report",month:1,items:[report("n",await live())]})).result.ok).toEqual([])
    expect((await call("B1",{type:"report",month:1,items:[report("n",await live())]})).result.ok).toEqual(["n"])
  })
  it("shows a new team and its lead at once",async()=>{
    early()
    expect((await reorganize(list=>[...list,{id:"team-c",name:"C",parent:"eng",lead:"B2",members:[],color:"blue"}],{month:2})).status).toBe(200)
    expect((await shown()).teams.find(t=>t.id==="team-c")?.lead).toBe("B2")
    expect((await publish("LeadB",{id:"n",team:a})).status).toBe(409)
  })
  it("accepts last month's report as of last month, and drops what was stopped or returned since",async()=>{
    early()
    await call("LeadA",{type:"report",month:1,items:[report("t",await live(),{pct:100}),report("m",await live())]})
    expect((await call("LeadA",{type:"follow",action:"accept",id:"t",month:2,rev:(await live()).rev})).status).toBe(409)
    expect((await call("LeadA",{type:"follow",action:"accept",id:"t",month:1,rev:(await live()).rev})).status).toBe(200)
    expect(await row("t")).toMatchObject({accepted:{month:1},exempt:false})
    expect(filed(await row("t"))).toBe(true)
    expect((await change("LeadB",{month:2,action:"terminate",changes:[{id:"n",terminated:true,reason:"Cancelled"}]})).status).toBe(409)
    expect((await change("Admin",{month:2,action:"terminate",changes:[{id:"n",terminated:true,reason:"Cancelled"}]})).status).toBe(200)
    expect([required(await row("n")),due(project(await live(),1).all.find((g:{id:string})=>g.id==="n"))]).toEqual([false,true])
    expect((await change("Admin",{month:2,action:"return",changes:[{id:"m",team:"eng",awaiting:true,suggest:"",mode:"lead",owner:"",editors:[]}]})).status).toBe(200)
    expect([needsTeam(await row("m")),required(await row("m"))]).toEqual([true,false])
  })
  it("does not ask for last month what was stopped then and restored since",async()=>{
    expect((await change("LeadA",{action:"terminate",changes:[{id:"t",terminated:true,reason:"Paused"}]})).status).toBe(200)
    early()
    expect((await change("LeadA",{month:2,action:"restore",changes:[{id:"t",terminated:false}]})).status).toBe(200)
    expect([(await row("t")).startsLater,due(await row("t"))]).toEqual([true,false])
  })
  it("shows no score that was measured against criteria changed since",async()=>{
    early()
    await call("LeadA",{type:"report",month:1,items:[report("t",await live())]})
    expect((await change("LeadA",{month:2,action:"plan",changes:[{id:"t",criterion:"20 units"}]})).status).toBe(200)
    const t=await row("t")
    expect([filed(t),due(t),t.finalScore]).toEqual([true,false,null])
  })
  it("keeps a report valid that is written after the same target was reworded for this month",async()=>{
    early()
    expect((await change("LeadA",{month:2,action:"plan",changes:[{id:"t",criterion:"10 units of t in total"}]})).status).toBe(200)
    expect((await call("LeadA",{type:"report",month:1,items:[report("t",await live())]})).result.ok).toEqual(["t"])
    const t=await row("t")
    expect([filed(t),t.finalScore]).toEqual([true,50])
  })
  it("keeps the report still to come valid after a slip put right, or a title with a new figure, but not after a new target",async()=>{
    const reword=async(more:object)=>expect((await change("LeadA",{month:2,action:"plan",changes:[{id:"t",...more}]})).status).toBe(200)
    early()
    await reword({criterion:"100 units t"});await reword({criterion:"10 units t",title:"Deliver t (Q2)"})
    expect((await call("LeadA",{type:"report",month:1,items:[report("t",await live(),{pct:100})]})).result.ok).toEqual(["t"])
    expect((await call("LeadA",{type:"follow",action:"accept",id:"t",month:1,rev:(await live()).rev})).status).toBe(200)
    expect(await row("t")).toMatchObject({finalScore:100,accepted:{month:1}})
    const may=project(await live(),2).all.find((g:{id:string})=>g.id==="t")
    expect([may.exempt,due(may)]).toEqual([true,false])
    // With the report in, new figures are a new target.
    await reword({criterion:"20 units t"})
    expect((await row("t")).finalScore).toBeNull()
  })
  it("measures a later month by the criterion it shows",async()=>{
    expect((await change("A1",{action:"personal",unit:a,changes:[personal("p",a,"A1")]})).status).toBe(200)
    expect((await change("Admin",{month:3,changes:[{id:"p",title:"Renamed for June"}]})).status).toBe(200)
    expect((await change("A1",{action:"personal",unit:a,changes:[{id:"p",criterion:"25 units p"}]})).status).toBe(200)
    for(const m of [1,3])expect(project(await live(),m).all.find((g:{id:string})=>g.id==="p").criteriaKey).toBe("25 units p")
  })
  it("lists personal and team KRs that support one, without stopped ones, and never scores by them",async()=>{
    expect((await change("A1",{action:"personal",unit:a,changes:[personal("p",a,"A1",{objectiveTarget:{kind:"kr",id:"m"}}),personal("q",a,"A1",{objectiveTarget:{kind:"kr",id:"m"}})]})).status).toBe(200)
    expect((await publish("LeadB",kr("s",b,{supports:["m"]}))).status).toBe(200)
    expect((await change("A1",{action:"terminate",changes:[{id:"q",terminated:true,reason:"Dropped"}]})).status).toBe(200)
    expect((await call("A1",{type:"report",items:[report("p",await live(),{pct:90})]})).result.ok).toEqual(["p"])
    const view=project(await live(),1)
    expect(supporters([...view.rows,...view.personalRows],"m").map((g:{id:string})=>g.id).sort()).toEqual(["p","s"])
    expect(view.all.find((g:{id:string})=>g.id==="m").finalScore).toBeNull()
  })
  it("reminds people of their personal KRs too, except those who have left",async()=>{
    const {workspacePending}=await import("../../local/store.mjs")
    for(const name of ["A1","A2"])expect((await change(name,{action:"personal",unit:a,changes:[personal("p"+name,a,name)]})).status).toBe(200)
    early()
    mock.cfg.users.find(u=>u.displayName==="A2")!.enabled=false
    const pending=(await workspacePending())!
    expect(pending.items.map((g:{id:string;personal?:boolean})=>[g.id,!!g.personal]).sort()).toEqual([["m",false],["n",false],["pA1",true],["t",false]])
    expect(pending.inactiveOwners).toBe(0)
  })
})

it("lists what is still missing for administrators, across the turn of a quarter",async()=>{
  const {workspacePending}=await import("../../local/store.mjs")
  await withMaster()
  await publish("Admin",kr("free","eng",{home:"eng",master:true,awaiting:true}))
  vi.setSystemTime(new Date("2027-04-02T04:00:00Z"))
  await start()
  expect(await workspacePending()).toMatchObject({period,month:1,unassigned:1,items:[],closing:[]})
  vi.setSystemTime(new Date("2027-05-03T04:00:00Z"))
  await call("LeadA",{type:"report",items:[report("m",await live())]})
  mock.cfg.users.find(u=>u.displayName==="B1")!.enabled=false
  expect(await workspacePending()).toMatchObject({period,month:1,calendarMonth:4,unassigned:1,inactiveOwners:1,inactive:[{id:"n",owner:"B1"}],items:[{owner:"B1",team:"B",id:"n"}]})
  vi.setSystemTime(new Date("2027-07-05T04:00:00Z"))
  as("Admin")
  expect((await periods(send({id:"2027-q3",period}))).status).toBe(200)
  await finish()
  expect(await workspacePending()).toMatchObject({period,calendarMonth:6,closing:[]})
  expect((await call("Admin",{type:"change",period:"2027-q3",rev:0,action:"plan",changes:[kr("z",a,{home:"eng",master:true})]})).status).toBe(200)
  as("Admin")
  expect((await periods(send({period:"2027-q3",rev:1,to:"active"}))).status).toBe(200)
  const turn=await workspacePending()
  expect(turn).toMatchObject({period:"2027-q3",items:[],closing:[{period,calendarMonth:6}]})
  expect(turn!.closing[0].items.map((g:{id:string})=>g.id).sort()).toEqual(["m","n"])
})

describe("content in the reader's language",()=>{
  const read=async(name:string,query:string)=>{as(name);const r=await translations(new NextRequest("https://review.example.org/api/workspace/translations?"+query));return {status:r.status,body:r.ok?await r.json():null}}
  it("translates what is published, also for people who can only read",async()=>{
    expect((await publish("Admin",kr("m",a,{home:"eng",master:true,title:"降低误检率"}))).status).toBe(200)
    expect((await call("LeadA",{type:"draft",scope:"team",unit:a,month:1,rev:0,body:{note:"还没想好"}})).status).toBe(200)
    const {status,body}=await read("reader@company.example","period="+period+"&lang=en")
    expect(status).toBe(200)
    expect(body.texts["降低误检率"]).toBe("en: 降低误检率")
    expect(JSON.stringify(body)).not.toContain("还没想好")
    expect(Object.values(mock.docs.get("quarterTranslations/"+period)!.value)).toContain("en: 降低误检率")
    // Saving goes on from the original.
    expect((await publish("Admin",{id:"m",title:"降低误检率到 1%"})).status).toBe(200)
    expect((await read("LeadA","period="+period+"&lang=en")).body.texts).toHaveProperty("降低误检率到 1%")
  })
  it("takes a quarter and a language, never a text",async()=>{
    expect((await read("Admin","period="+period+"&lang=fr")).status).toBe(400)
    expect((await read("Admin","period=../okrAdmin&lang=en")).status).toBe(400)
    expect((await read("Admin","period=2031-q1&lang=en")).status).toBe(404)
    expect((await read("someone@elsewhere.example","period="+period+"&lang=en")).status).toBe(403)
  })
})
