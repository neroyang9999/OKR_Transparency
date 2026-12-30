import {afterEach,beforeEach,describe,expect,it,vi} from "vitest"
import {NextRequest} from "next/server"
import {POST as post} from "../app/api/workspace/route"
import {GET as calendar,POST as periods} from "../app/api/periods/route"
import {GET as translations} from "../app/api/workspace/translations/route"
import {GET as roster,POST as organize} from "../app/api/admin/organization/route"
import {GET as openSplit,POST as split} from "../app/api/admin/organization/handoff/route"
import {canFill,canWrite,due,filed,needsTeam,project,reportingMonth,reporterOf,required,supporters,withReportsOf} from "../../local/model.mjs"
import {settleEarlierPeriods} from "./period-stages"

type User={email:string;displayName:string;enabled:boolean;role:string;teams:string[];ownerAliases:string[];leaderTeams:string[]}
const person=(name:string,teams:string[]=[],role="user",leaderTeams:string[]=[]):User=>
  ({email:name.toLowerCase()+"@example.org",displayName:name,enabled:true,role,teams,ownerAliases:[name],leaderTeams})
const mock=vi.hoisted(()=>({
  user:"",docs:new Map<string,{value:Record<string,unknown>,updateTime:string}>(),clock:0,reads:0,conflicts:0,
  // Someone else saves after an admin page request has read the quarter and before it writes.
  meanwhile:null as null|(()=>Promise<unknown>),heads:0,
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
    readFirestoreDocument:async(key:string)=>{
      mock.reads++
      const found=mock.docs.get(key)?.value, run=mock.meanwhile, user=mock.user
      // The calendar reads the index first, then the roster does.
      if(run&&found?.pointers&&++mock.heads===2){mock.meanwhile=null;mock.heads=0;await run();mock.user=user}
      return found
    },
    queryFirestoreCollection:async()=>[],
    mergeFirestoreFields:async(key:string,fields:Record<string,unknown>)=>{
      mock.docs.set(key,{value:{...mock.docs.get(key)?.value,...fields},updateTime:String(++mock.clock)})
    },
    readFirestoreDocumentWithMetadata:async(key:string)=>mock.docs.get(key)??null,
    queryFirestoreDocuments:async(name:string,field:string,values:string[])=>[...mock.docs].filter(([key,d])=>key.startsWith(name+"/")&&values.includes(d.value[field] as string)).map(([,d])=>structuredClone(d)),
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
const teams=async(month=1)=>project(await live(),month).teams as {id:string;name:string;lead:string;members:string[];parent:string;color?:string}[]
const reorganize=async(edit:(list:Awaited<ReturnType<typeof teams>>)=>object[],more:{month?:number;[key:string]:unknown}={})=>change("Admin",{action:"org",changes:[],teams:edit(await teams(more.month)),label:"org",...more})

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
    // In April both are still with the people before, who can go on working.
    expect((await publish("LeadA",{id:"t",title:"Still mine"})).status).toBe(200)
    expect((await personal("A1",a,{id:"p",title:"Still mine"})).status).toBe(200)
    expect((await publish("LeadB",{id:"t",title:"Too early"})).status).toBe(409)
    expect((await personal("A2",a,{id:"p",title:"Too early"})).status).toBe(409)
    vi.setSystemTime(new Date("2027-05-20T04:00:00Z"))
    // From May on they are not, also when somebody goes back to April.
    expect((await stop("LeadA","t")).status).toBe(409)
    expect((await stop("A1","p")).status).toBe(409)
    expect((await personal("A1",a,{id:"p",title:"Taken back"})).status).toBe(409)
    const issue=(await row("p")).issues[0].id
    expect((await call("A1",{type:"follow",action:"resolve",id:"p",issueId:issue,rev:(await live()).rev})).status).toBe(409)
    expect((await call("A1",{type:"follow",action:"accept",id:"p",acceptNote:"Fine",rev:(await live()).rev})).status).toBe(409)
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
    // A lead entered for June leaves April and May open.
    expect((await reorganize(list=>list.map(t=>t.id===b?{...t,lead:"B2"}:t))).status).toBe(200)
    const db=await live()
    expect([1,2,3].map(m=>project(db,m).teams.find((t:{id:string})=>t.id===b).lead)).toEqual(["B2","B2","B1"])
    await publish("LeadA",kr("k",a))
    expect((await change("LeadA",{action:"plan",month:3,changes:[{id:"k",title:"In June"}]})).status).toBe(200)
    const earlier=await publish("LeadA",{id:"k",title:"In April"})
    expect([earlier.status,earlier.error]).toEqual([409,"Deliver k：6 月起已有同一项调整，请切换到该月修改"])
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
  const forms=[basis("edit","x"),basis("claim","y"),basis("pick","")], then=forms.map(f=>f(before))
  const changed=async()=>{const now=await live();return forms.map((f,i)=>f(now)!==then[i])}
  expect((await call("LeadA",{type:"report",items:[report("x",before)]})).result.ok).toEqual(["x"])
  await publish("LeadB",kr("z",b))
  expect(await changed()).toEqual([false,false,false])
  expect((await publish("LeadA",{id:"x",criterion:"25 units x"})).status).toBe(200)
  expect(await changed()).toEqual([true,false,false])
  expect((await reorganize(list=>list.map(t=>t.id===a?{...t,lead:"A1",members:["LeadA","A2"]}:t))).status).toBe(200)
  expect(await changed()).toEqual([true,true,false])
})

describe("people and work that move",()=>{
  const personal=(id:string,unit:string,owner:string,more:object={})=>kr(id,unit,{personal:true,mode:"person",owner,...more})
  const own=(name:string,unit:string,...changes:object[])=>change(name,{action:"personal",unit,changes})
  const row=async(id:string,month=1)=>project(await live(),month).all.find((g:{id:string})=>g.id===id)
  const members=(more:Record<string,string[]>)=>(list:Awaited<ReturnType<typeof teams>>)=>list.map(t=>more[t.id]?{...t,members:more[t.id]}:t)
  const q3="2027-q3", later=async()=>(await call("Admin",{type:"load",period:q3})).state.catalog[q3]
  const plan=async()=>{as("Admin");expect((await periods(send({id:q3,period}))).status).toBe(200)}
  const next=async(name:string,data:object)=>call(name,{type:"change",period:q3,rev:(await later()).rev,...data})
  // v0.16.0 refuses every save of a quarter in which one team has the same KR twice.
  const tellable=(db:Parameters<typeof project>[0])=>[1,2,3].every(m=>{
    const {rows,personalRows}=project(db,m), keys=[...rows,...personalRows].map((g:{personal:boolean;owner:string;team:string;title:string;criterion:string})=>JSON.stringify([g.personal?g.owner:null,g.team,g.title,g.criterion]))
    return new Set(keys).size===keys.length
  })
  it("tells what changed in weights, alignment and teams, and nothing that did not",async()=>{
    const {changesOf}=await import("../../local/model.mjs")
    await withMaster()
    expect((await publish("LeadA",kr("x",a,{mode:"person",owner:"A1"}))).status).toBe(200)
    expect((await own("A1",a,personal("p",a,"A1",{group:"Mine",objectiveTarget:{kind:"kr",id:"m"}}))).status).toBe(200)
    expect((await own("A1",a,{id:"p",objectiveTarget:{kind:"kr",id:"n"}})).status).toBe(200)
    expect((await publish("LeadA",{id:"x",weight:0})).status).toBe(200)
    expect((await reorganize(list=>list.map(t=>t.id===a?{...t,mergedInto:b}:t))).status).toBe(200)
    expect((await change("LeadB",{changes:[{id:"x",team:b,mode:"person",owner:"A1",editors:["B1"]}]})).status).toBe(200)
    const db=await live(), steps=(id:string)=>[...changesOf(db,id).values()].slice(1)
    expect(steps("x")).toEqual([[{field:"weight",from:null,to:0}],[{field:"editors",from:null,to:["B1"]}]])
    expect(steps("p")).toEqual([[{field:"overrideTarget",from:{kind:"kr",id:"m"},to:{kind:"kr",id:"n"}}]])
  })
  it("takes personal OKRs along to the only team someone is left with, in this quarter and the next",async()=>{
    expect((await own("A1",a,personal("p",a,"A1",{group:"Mine"}),personal("old",a,"A1"))).status).toBe(200)
    expect((await change("A1",{action:"terminate",changes:[{id:"old",terminated:true,reason:"x"}]})).status).toBe(200)
    expect((await own("A2",a,personal("stay",a,"A2"))).status).toBe(200)
    await plan()
    expect((await next("A1",{action:"personal",unit:a,changes:[personal("n",a,"A1")]})).status).toBe(200)
    // In two teams the person decides. Nothing moves until one is left.
    expect((await reorganize(members({[b]:["B1","B2","A1"]}))).status).toBe(200)
    expect((await row("p")).team).toBe(a)
    expect((await own("A1",b,personal("other",b,"A1",{group:"Mine"}))).status).toBe(200)
    expect((await reorganize(members({[a]:["A2"]}),{month:2})).status).toBe(200)
    expect([(await row("p",1)).team,(await row("p",2)).team,(await row("p",2)).home,(await row("old",2)).team,(await row("stay",2)).team]).toEqual([a,b,b,b,a])
    // Under the same name it is one objective again.
    expect((await row("p",2)).objectiveId).toBe((await row("other",2)).objectiveId)
    expect(project(await later(),1).all.find((g:{id:string})=>g.id==="n").team).toBe(b)
    expect((await next("A1",{action:"personal",unit:b,changes:[{id:"n",title:"Goes on"}]})).status).toBe(200)
    await withMaster();await start();vi.setSystemTime(new Date("2027-05-20T04:00:00Z"))
    expect((await change("A1",{action:"personal",unit:b,month:2,changes:[{id:"p",title:"Goes on"}]})).status).toBe(200)
  })
  it("gives the receiving lead full control over a KR a team wrote, and the master keeps its own",async()=>{
    await withMaster()
    expect((await publish("LeadA",kr("t",a,{group:"Shared goal"}))).status).toBe(200)
    expect((await publish("LeadB",kr("u",b,{group:"Shared goal"}))).status).toBe(200)
    expect((await change("Admin",{changes:[{id:"t",team:b,mode:"lead",owner:"LeadB",editors:[]},{id:"m",team:b,mode:"lead",owner:"LeadB",editors:[]}]})).status).toBe(200)
    expect([(await row("t")).home,(await row("m")).home,(await row("t")).objectiveId===(await row("u")).objectiveId]).toEqual([b,"eng",true])
    expect((await publish("LeadB",{id:"t",title:"Better"})).status).toBe(200)
    expect((await publish("LeadA",{id:"t",title:"Mine again"})).status).toBe(409)
  })
  it("lets the present lead and members go on while a change is entered for later",async()=>{
    const {canFill,leads}=await import("../../local/model.mjs")
    expect((await publish("LeadA",kr("t",a),kr("named",a,{mode:"person",owner:"A2"}))).status).toBe(200)
    expect((await own("A2",a,personal("p",a,"A2"))).status).toBe(200)
    expect((await reorganize(list=>list.map(t=>t.id===a?{...t,lead:"A1",members:["LeadA"]}:t.id===b?{...t,members:[...t.members,"A2"]}:t),{month:3})).status).toBe(200)
    expect((await publish("LeadA",{id:"t",title:"By the lead of today"})).status).toBe(200)
    expect((await publish("A1",{id:"t",title:"Too early"})).status).toBe(409)
    const draft=(name:string,rev:number)=>call(name,{type:"draft",scope:"team",unit:a,rev,body:{groups:[]}})
    expect([(await draft("LeadA",0)).status,(await draft("A1",1)).status]).toEqual([200,409])
    expect(Object.keys((await load("LeadA")).drafts)).toContain("team:"+a)
    expect((await own("A2",a,{id:"p",title:"Still in A"})).status).toBe(200)
    // Someone who joins now is still there in June.
    mock.cfg.users.push(person("Hire"))
    expect((await reorganize(list=>list.map(t=>t.id===a?{...t,members:["A1","A2","Hire"]}:t))).status).toBe(200)
    const june=project(await live(),3).teams.find((t:{id:string})=>t.id===a)
    expect([june.lead,june.members]).toEqual(["A1",["LeadA","Hire"]])
    await withMaster();await start()
    expect([canFill(await row("named"),"LeadA"),canFill(await row("named"),"A1")]).toEqual([true,false])
    vi.setSystemTime(new Date("2027-06-20T04:00:00Z"))
    expect([canFill(await row("named",3),"LeadA"),canFill(await row("named",3),"A1"),leads(project(await live(),3).teams,"A1",a)]).toEqual([false,true,true])
    expect((await change("A1",{action:"plan",month:3,changes:[{id:"t",title:"Now by me"}]})).status).toBe(200)
    expect((await change("LeadA",{action:"plan",month:1,changes:[{id:"t",title:"Back in April"}]})).status).toBe(409)
  })
  it("merges teams that have the same KR and says where each came from",async()=>{
    expect((await publish("LeadA",kr("x",a,{title:"Ship it",criterion:"By June"}),kr("y",a,{title:"No criterion",criterion:""}))).status).toBe(200)
    expect((await publish("LeadB",kr("v",b,{title:"Ship it",criterion:"By June"}),kr("w",b,{title:"No criterion",criterion:""}))).status).toBe(200)
    await withMaster();await start()
    expect((await call("LeadA",{type:"report",items:[report("y",await live())]})).result.ok).toEqual(["y"])
    expect((await reorganize(list=>list.map(t=>t.id===a?{...t,mergedInto:b}:t))).status).toBe(200)
    expect([(await row("x")).title,(await row("v")).title,(await row("y")).title]).toEqual(["Ship it（原 A）","Ship it","No criterion（原 A）"])
    // The note is not a new target. What was filed stays valid.
    expect([(await row("y")).finalScore,(await row("y")).review]).toEqual([50,false])
    expect(tellable(await live())).toBe(true)
    expect((await publish("LeadB",{id:"v",title:"Ship it now"})).status).toBe(200)
  })
  it("says so in a quarter that is planned already, too",async()=>{
    await plan()
    expect((await next("LeadA",{action:"plan",changes:[kr("x",a,{title:"Ship it",criterion:"By June"})]})).status).toBe(200)
    expect((await next("LeadB",{action:"plan",changes:[kr("v",b,{title:"Ship it",criterion:"By June"})]})).status).toBe(200)
    expect((await reorganize(list=>list.map(t=>t.id===a?{...t,mergedInto:b}:t))).status).toBe(200)
    const quarter=await later()
    expect(["x","v"].map(id=>project(quarter,1).all.find((g:{id:string})=>g.id===id).title)).toEqual(["Ship it（原 A）","Ship it"])
    expect((await next("LeadB",{action:"plan",changes:[kr("w",b)]})).status).toBe(200)
  })
  it("names a stopped KR instead of the running one, also when a merge only meets it next month",async()=>{
    expect((await publish("LeadA",kr("x",a,{title:"Ship it",criterion:"By June"}))).status).toBe(200)
    expect((await reorganize(list=>list.map(t=>t.id===a?{...t,mergedInto:b}:t),{month:2})).status).toBe(200)
    expect((await publish("LeadB",kr("v",b,{title:"Ship it",criterion:"By June"}))).status).toBe(200)
    expect([(await row("v",1)).title,(await row("x",1)).title,(await row("x",2)).title]).toEqual(["Ship it","Ship it","Ship it（原 A）"])
    expect(tellable(await live())).toBe(true)
    expect((await publish("LeadB",kr("z",b))).status).toBe(200)
    expect((await change("LeadB",{action:"terminate",changes:[{id:"z",terminated:true,reason:"Cancelled"}]})).status).toBe(200)
    const again=await publish("LeadB",kr("z2",b,{title:"Deliver z",criterion:"10 units z"}))
    expect([again.status,again.error]).toEqual([409,"这条 KR 之前已终止，请直接恢复：Deliver z"])
    expect((await publish("Admin",kr("mz",a,{home:"eng",master:true,title:"Deliver z",criterion:"10 units z"}))).status).toBe(200)
    expect((await change("Admin",{changes:[{id:"mz",team:b,mode:"lead",owner:"LeadB"}]})).status).toBe(200)
    expect([(await row("z")).title,(await row("mz")).title]).toEqual(["Deliver z（已终止）","Deliver z"])
  })
  it("leaves work with the former lead when teams merge, if asked to",async()=>{
    expect((await publish("LeadA",kr("r1",a),kr("n",a,{mode:"person",owner:"A1"}))).status).toBe(200)
    await plan()
    expect((await next("LeadA",{action:"plan",changes:[kr("s1",a)]})).status).toBe(200)
    expect((await reorganize(list=>list.map(t=>t.id===a?{...t,mergedInto:b}:t),{keepOwners:true})).status).toBe(200)
    for(const m of [1,3])expect([(await row("r1",m)).owner,(await row("r1",m)).mode,(await row("n",m)).owner,(await row("r1",m)).team]).toEqual(["LeadA","person","A1",b])
    expect(project(await later(),1).all.find((g:{id:string})=>g.id==="s1").owner).toBe("LeadA")
  })
  it("says what a change did, and tells those it concerns",async()=>{
    const {changesOf,changedSince,monthStart}=await import("../../local/model.mjs")
    await withMaster()
    expect((await own("A1",a,personal("p",a,"A1",{objectiveTarget:{kind:"kr",id:"m"}}))).status).toBe(200)
    await publish("Admin",{id:"m",title:"Before the start"});await start()
    vi.setSystemTime(new Date("2027-05-20T04:00:00Z"))
    expect((await change("Admin",{action:"plan",month:2,changes:[{id:"m",criterion:"30 units"}]})).status).toBe(200)
    expect((await change("Admin",{month:2,changes:[{id:"m",mode:"person",owner:"A2",team:a}]})).status).toBe(200)
    const db=await live(), done=[...changesOf(db,"m").values()]
    expect(done).toEqual([null,[{field:"title",from:"Deliver m",to:"Before the start"}],[{field:"criterion",from:"10 units m",to:"30 units"}],[{field:"owner",from:null,to:"A2"}]])
    const since=monthStart(db)
    expect(new Date(since).toISOString()).toBe("2027-04-30T16:00:00.000Z")
    expect(changedSince(db,["m","n","p"],"A1",since).map((x:{id:string;events:object[]})=>[x.id,x.events.length])).toEqual([["m",2]])
    expect(changedSince(db,["m"],"Admin",since)).toEqual([])
  })
  describe("with something entered for a later month",()=>{
    const lineup=async(month:number)=>Object.fromEntries((await teams(month)).filter(t=>t.id!=="eng").map(t=>[t.name,[t.lead,...[...t.members||[]].sort()].join()]))
    const team=(id:string,edit:object)=>(list:Awaited<ReturnType<typeof teams>>)=>list.map(t=>t.id===id?{...t,...edit}:t)
    const now=async(edit:Parameters<typeof reorganize>[0],more={})=>expect((await reorganize(edit,more)).status).toBe(200)
    it("keeps everyone in the team when the lead changes now",async()=>{
      await now(team(a,{members:["A1"]}),{month:3})
      await now(team(a,{lead:"A1",members:["A2","LeadA"]}))
      expect([await lineup(1),await lineup(3)]).toEqual([{A:"A1,A2,LeadA",B:"LeadB,B1,B2"},{A:"A1,LeadA",B:"LeadB,B1,B2"}])
      // LeadB leaves when A2 takes over in June. Whoever leads the team until then stays in it.
      await now(team(b,{lead:"A2"}),{month:3})
      await now(team(b,{lead:"B1",members:["B2","LeadB"]}))
      expect([(await lineup(2)).B,(await lineup(3)).B]).toEqual(["B1,B2,LeadB","A2,B1,B2"])
      // Someone due to leave cannot take over for good.
      await now(team(b,{lead:"B1",members:["LeadB"]}),{month:3})
      await now(team(b,{lead:"B2",members:["B1","LeadB"]}))
      expect([(await lineup(1)).B,(await lineup(3)).B]).toEqual(["B2,B1,LeadB","B1,LeadB"])
    })
    it("takes people of a merged team into the later roster, and into a planned quarter with its own",async()=>{
      await plan()
      const quarter=await later()
      expect((await call("Admin",{type:"change",period:q3,rev:quarter.rev,action:"org",label:"org",changes:[],teams:quarter.startTeams.map((t:{id:string})=>t.id===b?{...t,members:["B1"]}:t)})).status).toBe(200)
      expect((await next("A1",{action:"personal",unit:a,changes:[personal("n",a,"A1")]})).status).toBe(200)
      await now(team(b,{lead:"B1",members:["LeadB"]}),{month:3})
      await now(team(a,{mergedInto:b}))
      expect([await lineup(1),await lineup(3)]).toEqual([{B:"LeadB,A1,A2,B1,B2,LeadA"},{B:"B1,A1,A2,LeadA,LeadB"}])
      const planned=project(await later(),1)
      expect(planned.teams.find((t:{id:string})=>t.id===b).members.toSorted()).toEqual(["A1","A2","LeadA","LeadB"])
      expect(planned.all.find((g:{id:string})=>g.id==="n").team).toBe(b)
    })
    it("moves someone in a planned quarter that has its own roster as well",async()=>{
      await plan()
      expect((await next("A1",{action:"personal",unit:a,changes:[personal("n",a,"A1")]})).status).toBe(200)
      const quarter=await later()
      expect((await call("Admin",{type:"change",period:q3,rev:quarter.rev,action:"org",label:"org",changes:[],teams:quarter.startTeams.map((t:{id:string})=>t.id===a?{...t,members:["A1","A2","Admin"]}:t)})).status).toBe(200)
      await now(members({[a]:["A2"],[b]:["A1","B1","B2"]}))
      const planned=project(await later(),1)
      expect([a,b].map(id=>planned.teams.find((t:{id:string})=>t.id===id).members.toSorted().join())).toEqual(["A2,Admin","A1,B1,B2"])
      expect(planned.all.find((g:{id:string})=>g.id==="n").team).toBe(b)
    })
    it("leaves the months before a merge open, and covers what is added until then",async()=>{
      expect((await publish("LeadA",kr("r1",a),kr("x",a,{title:"Ship it",criterion:"By June"}))).status).toBe(200)
      expect((await publish("LeadB",kr("v",b,{title:"Ship it",criterion:"By June"}))).status).toBe(200)
      expect((await own("A1",a,personal("p1",a,"A1"))).status).toBe(200)
      await now(list=>list.map(t=>t.id===a?{...t,mergedInto:b}:t),{month:3,keepOwners:true})
      const june=async(...ids:string[])=>Promise.resolve(project(await live(),3).all).then(all=>ids.map(id=>all.find((g:{id:string})=>g.id===id)).map(g=>[g.title,g.owner,g.team].join()))
      expect(await june("r1","x","v","p1")).toEqual(["Deliver r1,LeadA,"+b,"Ship it（原 A）,LeadA,"+b,"Ship it,LeadB,"+b,"Deliver p1,A1,"+b])
      const entered=(await live()).events.filter((e:{derived?:boolean})=>e.derived).map((e:{at:number;by:string})=>[e.by,e.at])
      vi.setSystemTime(new Date("2027-04-21T04:00:00Z"))
      expect((await change("LeadA",{action:"plan",changes:[{id:"r1",mode:"person",owner:"A1"},{id:"x",title:"Ship it now"},kr("r2",a)]})).status).toBe(200)
      expect((await own("A1",a,personal("p2",a,"A1"))).status).toBe(200)
      expect(await june("r1","r2","x","p2")).toEqual(["Deliver r1,A1,"+b,"Deliver r2,LeadA,"+b,"Ship it now,LeadA,"+b,"Deliver p2,A1,"+b])
      // The history keeps saying who entered it and when.
      expect((await live()).events.filter((e:{derived?:boolean})=>e.derived).map((e:{at:number;by:string})=>[e.by,e.at])).toEqual(entered.slice(0,1))
      // Decided after the merge, for the month of the merge.
      expect((await change("Admin",{month:3,changes:[{id:"r2",mode:"lead",owner:"LeadB"}]})).status).toBe(200)
      expect((await publish("LeadA",kr("r3",a))).status).toBe(200)
      expect(await june("r2","r3")).toEqual(["Deliver r2,LeadB,"+b,"Deliver r3,LeadA,"+b])
    })
    it("goes along to the other team with everything written until then",async()=>{
      expect((await own("A1",a,personal("p1",a,"A1"))).status).toBe(200)
      await now(members({[a]:["A2"],[b]:["A1","B1","B2"]}),{month:3})
      expect((await own("A1",a,personal("p2",a,"A1"))).status).toBe(200)
      expect([(await row("p1",2)).team,(await row("p1",3)).team,(await row("p2",2)).team,(await row("p2",3)).team]).toEqual([a,b,a,b])
      vi.setSystemTime(new Date("2027-06-20T04:00:00Z"));await withMaster();await start()
      expect((await change("A1",{action:"personal",unit:b,month:3,changes:[{id:"p2",title:"Goes on"}]})).status).toBe(200)
    })
    it("leaves a personal KR with a colleague who stays",async()=>{
      expect((await own("A1",a,personal("p",a,"A1"))).status).toBe(200)
      await now(members({[a]:["A2"],[b]:["A1","B1","B2"]}),{month:3})
      expect((await change("Admin",{changes:[{id:"p",mode:"person",owner:"A2",editors:[]}]})).status).toBe(200)
      expect([(await row("p",3)).owner,(await row("p",3)).team]).toEqual(["A2",a])
    })
    it("lets the lead decide who does a KR until it is handed over, and use names the other team has as well",async()=>{
      expect((await publish("LeadA",kr("t",a,{group:"Shared goal"}),kr("u",a))).status).toBe(200)
      expect((await change("Admin",{month:3,changes:[{id:"t",team:b,mode:"lead",owner:"LeadB",editors:[]}]})).status).toBe(200)
      expect((await publish("LeadA",{id:"t",mode:"person",owner:"A1"},{id:"u",title:"Reworded"})).status).toBe(200)
      expect((await publish("LeadB",kr("w",b,{group:"Shared goal"}))).status).toBe(200)
      expect([(await row("t",2)).owner,(await row("t",3)).owner,(await row("t",3)).objectiveId===(await row("w",3)).objectiveId,(await row("t",1)).objectiveId===(await row("w",1)).objectiveId]).toEqual(["A1","LeadB",true,false])
      // Something else that June decides is still pointed out.
      expect((await change("Admin",{month:3,changes:[{id:"u",title:"For June"}]})).status).toBe(200)
      expect((await publish("LeadA",{id:"u",title:"For now"})).error).toBe("Reworded：6 月起已有同一项调整，请切换到该月修改")
    })
    it("keeps a team draft for its author when the team is merged",async()=>{
      await now(list=>list.map(t=>t.id===a?{...t,mergedInto:b}:t),{month:2})
      const body={groups:[{key:"g",title:"Plan",rows:[{key:"r",title:"Not published yet",criterion:"",team:a,owner:"",supports:[]}]}]}
      const draft=(name:string,data:object)=>call(name,{type:"draft",scope:"team",unit:a,rev:0,body,...data})
      expect((await draft("LeadA",{})).status).toBe(200)
      vi.setSystemTime(new Date("2027-05-20T04:00:00Z"));await withMaster();await start()
      const key="team:"+a
      expect([(await load("LeadA")).drafts[key]?.body.groups[0].rows[0].title,(await load("LeadB")).drafts[key]]).toEqual(["Not published yet",undefined])
      expect((await draft("LeadB",{rev:1,body:null,month:2})).status).toBe(409)
      expect((await draft("LeadA",{rev:1,month:2})).status).toBe(409)
      expect((await draft("LeadA",{rev:1,body:null,month:2})).status).toBe(200)
    })
    it("points to a KR that is planned for later, and says when a team ends",async()=>{
      expect((await change("LeadA",{action:"plan",month:3,changes:[kr("j",a,{title:"Ship it",criterion:"x"})]})).status).toBe(200)
      expect((await publish("LeadA",kr("k",a,{title:"Ship it",criterion:"x"}))).error).toBe("本组已有相同的结果和验收标准，请使用已有 KR：Ship it")
      await now(list=>[...list,{id:"c",name:"C",lead:"Admin",members:[],parent:"eng"}])
      await now(list=>list.map(t=>t.id==="c"?{...t,retired:true}:t),{month:3})
      expect((await publish("Admin",kr("late",a,{home:"c",team:"c"}))).error).toBe("C 从 6 月起撤销，不能再新增 KR，请联系管理员")
    })
    it("adds no new target and no wrong note",async()=>{
      expect((await publish("LeadA",kr("x",a,{title:"Ship 10 units",criterion:""}))).status).toBe(200)
      expect((await publish("LeadB",kr("v",b,{title:"Ship 10 units",criterion:""}),kr("s",b,{title:"Same",criterion:"c"}))).status).toBe(200)
      expect((await publish("LeadA",kr("s2",a,{title:"Same",criterion:"c"}))).status).toBe(200)
      expect((await change("LeadB",{action:"terminate",changes:[{id:"s",terminated:true,reason:"x"}]})).status).toBe(200)
      expect((await change("LeadA",{action:"plan",month:2,changes:[{id:"x",title:"Ship 20 units"}]})).status).toBe(200)
      await withMaster();await start()
      expect((await call("LeadA",{type:"report",items:[report("x",await live(),{pct:100})]})).result.ok).toEqual(["x"])
      await now(list=>list.map(t=>t.id===a?{...t,mergedInto:b}:t))
      expect([(await row("x",1)).title,(await row("x",1)).finalScore,(await row("x",2)).title,(await row("x",2)).finalScore]).toEqual(["Ship 10 units（原 A）",100,"Ship 20 units",null])
      expect((await row("s")).title).toBe("Same（已终止）")
      expect((await change("LeadB",{action:"restore",changes:[{id:"s",terminated:false}]})).status).toBe(200)
      expect([(await row("s")).title,(await row("s2")).title]).toEqual(["Same（已恢复）","Same"])
    })
    it("keeps the lead of each month when a merge is entered for an earlier one",async()=>{
      expect((await publish("LeadA",kr("x",a))).status).toBe(200)
      await now(team(a,{lead:"A1",members:["LeadA","A2"]}),{month:2})
      await withMaster();await start();vi.setSystemTime(new Date("2027-06-20T04:00:00Z"))
      await now(list=>list.map(t=>t.id===a?{...t,mergedInto:b}:t),{keepOwners:true})
      expect([(await row("x",1)).owner,(await row("x",2)).owner,(await row("x",3)).owner]).toEqual(["LeadA","A1","A1"])
    })
  })
  describe("with several entries for later months",()=>{
    type List=Awaited<ReturnType<typeof teams>>
    const c="c", spot=async(id:string,...months:number[])=>{const db=await live();return months.map(m=>{const g=project(db,m).all.find((g:{id:string})=>g.id===id);return g.owner+"@"+g.team})}
    const now=async(edit:(list:List)=>object[],month=1,more={})=>expect(await reorganize(edit,{month,...more}).then(r=>[r.status,r.error])).toEqual([200,undefined])
    const put=(...edits:[string,object][])=>(list:List)=>list.map(t=>({...t,...edits.find(([id])=>id===t.id)?.[1]}))
    const into=(from:string,to:string)=>put([from,{mergedInto:to}]), kept={keepOwners:true}
    const third=()=>now(list=>[...list,{id:c,name:"C",lead:"Admin",members:[],parent:"eng"}])
    const team=async(id:string,month:number)=>{const t=(await teams(month)).find(t=>t.id===id);return t?[t.lead,...[...t.members].sort()].join():""}
    // Saves that have nothing to do with it must not change anything.
    let round=0
    const unrelated=async()=>{expect((await publish("LeadB",kr("any"+round++,b))).status).toBe(200);expect((await reorganize(put([b,{color:"c"+round}]))).status).toBe(200)}
    const unrelatedBy=async(name:string)=>{expect((await publish(name,kr("any"+round++,"eng",{master:true,awaiting:true}))).status).toBe(200)}
    it("keeps personal OKRs where they went, whatever is saved afterwards",async()=>{
      await third()
      expect((await own("A1",a,personal("p",a,"A1"))).status).toBe(200)
      await now(put([a,{members:["A2"]}],[c,{members:["A1"]}]),2)
      await now(put([c,{members:[]}],[b,{members:["B1","B2","A1"]}]),3)
      await unrelated()
      expect(await spot("p",1,2,3)).toEqual(["A1@"+a,"A1@"+c,"A1@"+b])
      // In two teams again: it stays where it is. In a team that ends, it goes along with the owner.
      await now(put([c,{members:["A1"]}]),3);await unrelated()
      expect(await spot("p",3)).toEqual(["A1@"+b])
    })
    it("never leaves a personal KR in a team that is gone",async()=>{
      await third()
      expect((await own("A1",a,personal("p",a,"A1"))).status).toBe(200)
      await now(put([b,{members:["B1","B2","A1","LeadA","A2"]}],[a,{members:[]}]),3)
      await now(put([c,{members:["A1"]}]),3)
      await now(put([a,{lead:"Admin"}]),3)
      await unrelated()
      expect(await spot("p",3)).toEqual(["A1@"+b])
    })
    it("lets a later entry stand when an earlier one is brought forward",async()=>{
      await now(put([a,{lead:"A1",members:["LeadA","A2"]}]),2)
      await now(put([a,{lead:"LeadA",members:["A1","A2"]}]),3)
      await now(put([a,{lead:"A1",members:["LeadA","A2"]}]))
      expect([await team(a,1),await team(a,2),await team(a,3)]).toEqual(["A1,A2,LeadA","A1,A2,LeadA","LeadA,A1,A2"])
      const without=await team("eng",3)
      await now(put(["eng",{members:["A2"]}]),2)
      await now(put(["eng",{members:[]}]),3)
      await now(put(["eng",{members:["A2"]}]))
      expect([await team("eng",1),await team("eng",3)]).toEqual([without+",A2",without])
    })
    it("keeps the former lead in the team when the new one is due to leave it",async()=>{
      await now(put([a,{members:["A2"]}],[b,{members:["B1","B2","A1"]}]),3)
      await now(put([a,{lead:"A1",members:["LeadA","A2"]}]))
      expect([await team(a,1),await team(a,3),await team(b,3)]).toEqual(["A1,A2,LeadA","LeadA,A2","LeadB,A1,B1,B2"])
    })
    it("keeps owners after a merge for KRs that start later or have a new lead by then",async()=>{
      await third()
      expect((await publish("LeadA",kr("x",a))).status).toBe(200)
      expect((await change("LeadA",{action:"plan",month:2,changes:[kr("r2",a)]})).status).toBe(200)
      await now(put([a,{lead:"A1",members:["LeadA","A2"]}]),3)
      await now(into(a,b),1,kept)
      const want=[["LeadA@"+b,"LeadA@"+b,"A1@"+b],["LeadA@"+b,"A1@"+b]]
      expect([await spot("x",1,2,3),await spot("r2",2,3)]).toEqual(want)
      await unrelated()
      expect([await spot("x",1,2,3),await spot("r2",2,3)]).toEqual(want)
    })
    it("keeps them through two merges entered in any order, and when only the contributors change",async()=>{
      await third()
      expect((await publish("LeadA",kr("x",a))).status).toBe(200)
      await now(into(b,c),3,kept);await now(into(a,b),2,kept)
      expect(await spot("x",1,2,3)).toEqual(["LeadA@"+a,"LeadA@"+b,"LeadA@"+c])
      expect((await change("LeadB",{month:2,changes:[{id:"x",team:b,editors:["B1"]}]})).status).toBe(200)
      expect((await change("Admin",{month:2,action:"terminate",changes:[{id:"x",terminated:true,reason:"Later"}]})).status).toBe(200)
      await unrelated()
      expect(await spot("x",2,3)).toEqual(["LeadA@"+b,"LeadA@"+c])
    })
    it("keeps them in the planned quarter as well, and follows a new lead there",async()=>{
      await plan()
      expect((await next("LeadA",{action:"plan",changes:[kr("s1",a)]})).status).toBe(200)
      expect((await next("LeadA",{action:"plan",month:2,changes:[kr("s2",a)]})).status).toBe(200)
      const quarter=await later()
      expect((await call("Admin",{type:"change",period:q3,rev:quarter.rev,action:"org",label:"org",month:3,keepOwners:true,changes:[],teams:quarter.startTeams.map((t:{id:string})=>t.id===a?{...t,mergedInto:b}:t)})).status).toBe(200)
      await now(put([a,{lead:"A1",members:["LeadA","A2"]}]))
      const owners=async()=>{const db=await later();return ["s1","s2"].map(id=>project(db,3).all.find((g:{id:string})=>g.id===id).owner)}
      expect(await owners()).toEqual(["A1","A1"])
      await now(into(a,b),1,kept)
      expect(await owners()).toEqual(["A1","A1"])
    })
    it("keeps reports, origins and objectives as they were",async()=>{
      expect((await publish("LeadA",kr("x",a,{title:"Ship it",criterion:""}),kr("t",a,{group:"Quality"}))).status).toBe(200)
      expect((await publish("LeadB",kr("v",b,{title:"Ship it",criterion:""}),kr("k",b,{group:"Better quality"}))).status).toBe(200)
      await withMaster();await start()
      expect((await call("LeadA",{type:"report",items:[report("x",await live(),{pct:70})]})).result.ok).toEqual(["x"])
      expect((await change("Admin",{month:3,changes:[{id:"t",team:b,mode:"lead",owner:"LeadB",editors:[]}]})).status).toBe(200)
      expect((await change("LeadB",{action:"edit",changes:[{id:"k",group:"Quality"}]})).status).toBe(200)
      expect((await publish("LeadB",kr("k2",b,{group:"Quality"}))).status).toBe(200)
      expect(new Set([(await row("t",3)).objectiveId,(await row("k",3)).objectiveId,(await row("k2",3)).objectiveId]).size).toBe(1)
      await now(into(a,b),2)
      expect((await change("Admin",{month:2,changes:[{id:"x",title:"Ship the release"}]})).status).toBe(200)
      await unrelated()
      expect([(await row("x",2)).title,(await row("x",2)).finalScore,(await row("v",2)).title]).toEqual(["Ship the release",70,"Ship it"])
    })
    it("keeps the note of a KR that starts later",async()=>{
      for(const [who,id,unit] of [["LeadA","x",a],["LeadB","v",b]])expect((await change(who,{action:"plan",month:2,changes:[kr(id,unit,{title:"Ship it",criterion:"c"})]})).status).toBe(200)
      await now(into(a,b));await unrelated()
      expect([(await row("x",2)).title,(await row("v",2)).title]).toEqual(["Ship it（原 A）","Ship it"])
    })
    it("lets a new lead take over for good when one person led both merged teams",async()=>{
      await third()
      await now(put([c,{lead:"LeadB"}]))
      expect((await publish("LeadB",kr("x",c),kr("y",b))).status).toBe(200)
      await now(into(c,b),2,kept)
      await now(put([b,{lead:"B1",members:["LeadB","B2"]}]),2)
      expect([await spot("x",1,2,3),await spot("y",1,2,3)]).toEqual([["LeadB@"+c,"B1@"+b,"B1@"+b],["LeadB@"+b,"B1@"+b,"B1@"+b]])
      await now(put([b,{lead:"B2",members:["LeadB","B1"]}]),3)
      expect(await spot("x",2,3)).toEqual(["B1@"+b,"B2@"+b])
      await unrelatedBy("Admin")
      expect(await spot("x",2,3)).toEqual(["B1@"+b,"B2@"+b])
    })
    it("keeps several moves for one month apart, each with whoever entered it",async()=>{
      await third()
      mock.cfg.users.push(person("Admin2",[],"super_admin"))
      expect((await own("A1",a,personal("p1",a,"A1"))).status).toBe(200)
      expect((await own("B1",b,personal("p2",b,"B1"))).status).toBe(200)
      await now(put([a,{members:["A2"]}],[c,{members:["A1"]}]),2)
      vi.setSystemTime(new Date("2027-04-22T04:00:00Z"))
      expect((await change("Admin2",{action:"org",changes:[],month:2,label:"org",teams:put([b,{members:["B2"]}],[a,{members:["A2","B1"]}])(await teams(2))})).status).toBe(200)
      await now(put([c,{members:["A1","B1"]}]),2)
      vi.setSystemTime(new Date("2027-04-25T04:00:00Z"));await unrelated()
      expect([await spot("p1",1,2,3),await spot("p2",1,2,3)]).toEqual([["A1@"+a,"A1@"+c,"A1@"+c],["B1@"+b,"B1@"+a,"B1@"+a]])
      expect((await live()).events.filter((e:{derived?:boolean})=>e.derived).map((e:{by:string;at:number;changes:{id:string}[]})=>[e.by,new Date(e.at).getUTCDate(),e.changes.map(x=>x.id).join()]))
        .toEqual([["Admin",20,"p1"],["Admin2",22,"p2"]])
    })
    it("keeps everyone's personal OKRs in the planned quarter where they went",async()=>{
      await third();await plan()
      for(const [who,id,unit] of [["A1","s1",a],["B1","s2",b]])expect((await next(who,{action:"personal",unit,changes:[personal(id,unit,who)]})).status).toBe(200)
      const organize=async(edit:(list:List)=>object[])=>{const q=await later();expect((await next("Admin",{action:"org",label:"org",changes:[],teams:edit(project(q,1).teams)})).status).toBe(200)}
      const where=async()=>{const {all}=project(await later(),1);return ["s1","s2"].map(id=>all.find((g:{id:string})=>g.id===id).team)}
      await organize(put([a,{members:["A2"]}],[b,{members:["B1","B2","A1"]}]))
      await organize(put([b,{members:["B2","A1"]}],[c,{members:["B1"]}]))
      expect(await where()).toEqual([b,c])
      await unrelated()
      expect(await where()).toEqual([b,c])
      // Out of every team it stays there, too. What an administrator decides afterwards stands.
      await organize(put([c,{members:[]}]));await unrelated()
      expect(await where()).toEqual([b,c])
      await organize(put([c,{members:["B1"]}],[a,{members:["A2","B1"]}]))
      vi.setSystemTime(new Date("2027-04-21T04:00:00Z"))
      expect((await next("Admin",{changes:[{id:"s2",team:a,home:a,mode:"person",owner:"B1",editors:[]}]})).status).toBe(200)
      await unrelated()
      expect(await where()).toEqual([b,a])
    })
    it("keeps a personal OKR with the team it went to when that one is merged",async()=>{
      await third()
      const d="d";await now(list=>[...list,{id:d,name:"D",lead:"Admin",members:[],parent:"eng"}])
      expect((await own("A1",a,personal("p",a,"A1"))).status).toBe(200)
      await now(put([a,{members:["A2"]}],[b,{members:["B1","B2","A1"]}]),3)
      await now(put([d,{members:["A1"]}]),3);await now(into(b,c),3)
      expect(await spot("p",1,3)).toEqual(["A1@"+a,"A1@"+c])
      await unrelatedBy("Admin")
      expect(await spot("p",1,3)).toEqual(["A1@"+a,"A1@"+c])
    })
    it("names each team of origin when the same KR meets through two merges",async()=>{
      await third()
      for(const [who,id,unit] of [["LeadA","x",a],["LeadB","y",b],["Admin","z",c]])expect((await publish(who,kr(id,unit,{title:"Ship it",criterion:"c"}))).status).toBe(200)
      await now(into(a,b),2);await now(into(b,c))
      const titles=async()=>{const db=await live();return ["x","y","z"].map(id=>project(db,2).all.find((g:{id:string})=>g.id===id).title)}
      expect(await titles()).toEqual(["Ship it（原 A）","Ship it（原 B）","Ship it"])
      await unrelatedBy("Admin")
      expect(await titles()).toEqual(["Ship it（原 A）","Ship it（原 B）","Ship it"])
    })
    it("says which team ends in the planned quarter",async()=>{
      await third();await plan()
      expect((await next("LeadA",{action:"plan",changes:[kr("s1",a)]})).status).toBe(200)
      expect((await next("Admin",{action:"org",label:"org",changes:[],teams:put([c,{retired:true}])(project(await later(),1).teams)})).status).toBe(200)
      expect((await reorganize(into(a,c))).error).toBe("C 从 7 月起撤销，请选择其他团队，或先调整该月的安排")
    })
    it("leaves a personal KR where it is given to a colleague, wherever the former owner goes",async()=>{
      await third()
      for(const [id,first] of [["p",true],["q",false]] as const){
        const from=await team(a,1)
        expect((await own("A1",a,personal(id,a,"A1"))).status).toBe(200)
        if(!first)await now(put([a,{members:["A2"]}],[b,{members:["B1","B2","A1"]}]),2)
        if(first)await now(put([c,{members:["A2"]}]))
        // The form sends the new owner only.
        expect((await change("Admin",{month:first?2:1,changes:[{id,mode:"person",owner:"A2"}]})).status).toBe(200)
        if(first)await now(put([a,{members:["A2"]}],[b,{members:["B1","B2","A1"]}]))
        expect(await spot(id,2,3)).toEqual(["A2@"+a,"A2@"+a])
        if(first){await now(put([a,{members:["A1","A2"]}],[b,{members:["B1","B2"]}]));expect(await team(a,1)).toBe(from)}
      }
    })
    it("makes one objective of two with the same name, however they meet, and lets their owner go on",async()=>{
      await third();await now(put([c,{members:["A1"]}]))
      expect((await own("A1",a,personal("p",a,"A1",{group:"Quality"}))).status).toBe(200)
      expect((await own("A1",c,personal("q",c,"A1",{group:"Quality"}))).status).toBe(200)
      await now(put([c,{members:[]}]));await now(into(a,c))
      expect((await row("p")).objectiveId).toBe((await row("q")).objectiveId)
      expect((await own("A1",c,{id:"p",weight:10},personal("r",c,"A1",{group:"Quality"}))).status).toBe(200)
    })
    it("keeps the alignment someone chose after changing teams",async()=>{
      expect((await publish("LeadB",kr("k",b))).status).toBe(200)
      await now(put([b,{members:["B1","B2","A1"]}]))
      expect((await own("A1",a,personal("p",a,"A1",{group:"Quality"}))).status).toBe(200)
      expect((await own("A1",b,personal("q",b,"A1",{group:"Quality"}))).status).toBe(200)
      await now(put([a,{members:["A2"]}]))
      expect((await own("A1",b,{id:"p",objectiveTarget:{kind:"kr",id:"k"}})).status).toBe(200)
      await now(put([a,{color:"rose"}]))
      expect([(await row("p")).supports,(await row("q")).supports]).toEqual([["k"],["k"]])
      expect((await change("Admin",{changes:[{id:"p",mode:"person",owner:"B1"}]})).status).toBe(200)
      await now(put([a,{color:"blue"}]))
      expect((await row("p")).supports).toEqual(["k"])
    })
    it("passes work on to a new lead who also leads the receiving team",async()=>{
      await third()
      expect((await publish("Admin",kr("k",c))).status).toBe(200)
      await now(put([c,{lead:"LeadA"}]),2);await now(into(c,a),1,kept)
      expect(await spot("k",1,2,3)).toEqual(["Admin@"+a,"LeadA@"+a,"LeadA@"+a])
    })
    it("adds one entry for each save, whatever is planned",async()=>{
      await third();await now(put([b,{members:["B1","B2","A1"]}]))
      expect((await own("A1",a,personal("p",a,"A1",{group:"Quality"}))).status).toBe(200)
      expect((await own("A1",b,personal("q",b,"A1",{group:"Quality"}))).status).toBe(200)
      await now(put([a,{members:["A2"]}]),2);await now(into(a,b),3);await now(into(b,c),3)
      const size=async()=>(await live()).events.length, before=await size()
      for(let i=0;i<4;i++)await unrelatedBy("Admin")
      expect(await size()).toBe(before+4)
    })
    it("parts objectives that a planned handover brings together, for whoever is aligned with them",async()=>{
      expect((await publish("LeadA",kr("t",a,{group:"Speed"}))).status).toBe(200)
      expect((await publish("LeadB",kr("k",b,{group:"Speed"}))).status).toBe(200)
      const goal=async(id:string,month:number)=>(await row(id,month)).objectiveId
      expect((await own("B1",b,personal("p",b,"B1",{objectiveTarget:{kind:"o",id:await goal("k",1)}}))).status).toBe(200)
      expect((await change("Admin",{month:3,changes:[{id:"t",team:b,mode:"lead",owner:"LeadB",editors:[]}]})).status).toBe(200)
      expect([await goal("t",3)===await goal("k",3),(await row("p",3)).alignedObjectiveId===await goal("k",3)]).toEqual([true,true])
      expect((await publish("LeadA",{id:"t",group:"Pace"})).status).toBe(200)
      expect([await goal("t",3)===await goal("k",3),(await row("p",3)).alignedObjectiveId===await goal("k",3)]).toEqual([false,true])
      // The rename of another team changes nothing here.
      const {changesOf}=await import("../../local/model.mjs")
      expect([...changesOf(await live(),"p").values()].flat().filter(Boolean)).toEqual([])
    })
    it("lets what is decided now hold when a later handover was called off",async()=>{
      expect((await publish("LeadA",kr("t",a),kr("u",a))).status).toBe(200)
      expect((await own("A2",a,personal("p",a,"A2",{objectiveTarget:{kind:"kr",id:"t"}}))).status).toBe(200)
      for(const [team,owner] of [[b,"LeadB"],[a,"LeadA"]])expect((await change("Admin",{month:3,changes:[{id:"t",team,mode:"lead",owner,editors:[]}]})).status).toBe(200)
      for(const owner of ["A1","A2"])expect((await change("Admin",{month:3,changes:[{id:"p",mode:"person",owner}]})).status).toBe(200)
      expect((await publish("LeadA",{id:"t",mode:"person",owner:"A2"})).status).toBe(200)
      expect((await own("A2",a,{id:"p",objectiveTarget:{kind:"kr",id:"u"}})).status).toBe(200)
      expect([await spot("t",1,2,3),(await row("p",3)).supports]).toEqual([["A2@"+a,"A2@"+a,"A2@"+a],["u"]])
      // A handover that stands is not touched.
      expect((await change("Admin",{month:3,changes:[{id:"u",team:b,mode:"lead",owner:"LeadB",editors:[]}]})).status).toBe(200)
      expect((await publish("LeadA",{id:"u",mode:"person",owner:"A1"})).status).toBe(200)
      expect(await spot("u",2,3)).toEqual(["A1@"+a,"LeadB@"+b])
    })
    it("lets someone join a team that ends later, and says which team ends when work would be left there",async()=>{
      await third()
      expect((await own("A1",a,personal("p",a,"A1"))).status).toBe(200)
      await now(put([c,{retired:true}]),3)
      await now(put([a,{members:["A2"]}],[c,{members:["A1"]}]))
      expect(await spot("p",1,2,3)).toEqual(["A1@"+c,"A1@"+c,"A1@"+a])
      expect((await publish("LeadA",kr("x",a))).status).toBe(200)
      expect((await change("Admin",{changes:[{id:"x",team:c,mode:"lead",owner:"Admin",editors:[]}]})).error).toBe("C 从 6 月起撤销，请选择其他团队，或先调整该月的安排")
    })
    it("follows the KRs through two merges, whichever takes effect first",async()=>{
      await third()
      expect((await publish("LeadA",kr("x",a))).status).toBe(200)
      await now(into(a,b),3,kept);await now(into(b,c),2,kept)
      expect(await spot("x",1,2,3)).toEqual(["LeadA@"+a,"LeadA@"+a,"LeadA@"+c])
      await unrelatedBy("Admin")
      expect(await spot("x",3)).toEqual(["LeadA@"+c])
    })
    it("gives work in the planned quarter to whoever leads the team until it merges",async()=>{
      await plan()
      expect((await next("LeadA",{action:"plan",changes:[kr("s1",a)]})).status).toBe(200)
      await now(into(a,b),3,kept)
      const owner=async()=>project(await later(),1).all.find((g:{id:string})=>g.id==="s1").owner
      expect(await owner()).toBe("LeadA")
      await now(put([a,{lead:"A1",members:["LeadA","A2"]}]))
      expect(await owner()).toBe("A1")
    })
    it("parts two objectives again when one is renamed before they meet",async()=>{
      expect((await publish("LeadA",kr("t",a,{group:"Quality"}))).status).toBe(200)
      expect((await publish("LeadB",kr("k",b,{group:"Quality"}))).status).toBe(200)
      const goal=async(id:string,month:number)=>(await row(id,month)).objectiveId, target={kind:"o",id:await goal("t",1)}
      expect((await own("A1",a,personal("p",a,"A1",{objectiveTarget:target}))).status).toBe(200)
      await now(into(a,b),2)
      expect([await goal("t",2)===await goal("k",2),(await row("p",2)).alignedObjectiveId===await goal("k",2)]).toEqual([true,true])
      expect((await publish("LeadA",{id:"t",group:"Speed"})).status).toBe(200)
      expect([await goal("t",2)===await goal("k",2),(await row("p",2)).alignedObjectiveId===await goal("t",2)]).toEqual([false,true])
      // A name that only a later month brings blocks nobody either.
      expect((await change("LeadA",{action:"edit",month:2,changes:[{id:"t",group:"Pace"}]})).status).toBe(409)
      expect((await change("LeadB",{action:"edit",month:3,changes:[{id:"k",group:"Care"}]})).status).toBe(200)
      expect((await publish("LeadB",kr("k3",b,{group:"Care"}))).status).toBe(200)
      expect([await goal("k",1)===await goal("k3",1),await goal("k",3)===await goal("k3",3)]).toEqual([false,true])
    })
    it("gives a KR back its objective when a handover is taken back",async()=>{
      expect((await publish("LeadA",kr("t",a,{group:"Quality"}))).status).toBe(200)
      expect((await publish("LeadB",kr("k",b,{group:"Quality"}))).status).toBe(200)
      const goal=async(id:string,month:number)=>(await row(id,month)).objectiveId, before=await goal("t",1)
      expect((await own("A1",a,personal("p",a,"A1",{objectiveTarget:{kind:"o",id:before}}))).status).toBe(200)
      const hand=async(team:string,owner:string,month:number)=>expect((await change("Admin",{month,changes:[{id:"t",team,mode:"lead",owner,editors:[]}]})).status).toBe(200)
      for(const month of [1,3]){
        await hand(b,"LeadB",month)
        expect(await goal("t",month)).toBe(await goal("k",month))
        await hand(a,"LeadA",month)
        expect([await goal("t",month),(await row("p",month)).alignedObjectiveId]).toEqual([before,before])
        expect((await publish("LeadA",kr("more"+month,a,{group:"Quality"}))).status).toBe(200)
      }
    })
    it("shows at once what the next save would make of it",async()=>{
      await now(into(a,b),2,kept)
      await now(put([b,{lead:"LeadA",members:["A1","A2","B1","B2","LeadB"]}]),2)
      await third()
      expect((await publish("LeadA",kr("x",a,{title:"Ship it",criterion:"c"}))).status).toBe(200)
      expect((await publish("Admin",kr("z",c,{title:"Ship it",criterion:"c"}))).status).toBe(200)
      await now(into(b,c),3)
      const june=async()=>["x","z"].map(id=>{return (g=>[g.title,g.owner,g.team])(project(db,3).all.find((g:{id:string})=>g.id===id))})
      let db=await live();const then=await june()
      expect(then).toEqual([["Ship it（原 B）","LeadA",c],["Ship it","Admin",c]])
      await unrelatedBy("Admin");db=await live()
      expect(await june()).toEqual(then)
    })
    it("refuses to hand a KR to another team while a later month names its owner",async()=>{
      expect((await own("A1",a,personal("p",a,"A1"))).status).toBe(200)
      expect((await change("Admin",{month:3,changes:[{id:"p",mode:"person",owner:"A2"}]})).status).toBe(200)
      expect((await change("Admin",{changes:[{id:"p",mode:"person",owner:"B1",team:b,home:b}]})).error).toBe("Deliver p：6 月起已有同一项调整，请切换到该月修改")
      expect(await spot("p",1,3)).toEqual(["A1@"+a,"A2@"+a])
    })
  })
  describe("from the admin console",()=>{
    type Team={id:string;name:string;color:string;lead:string;members:string[]}
    const at=(m=1)=>"https://review.example.org/api/admin/organization?period="+period+"&month="+m
    const read=async(m=1)=>{as("Admin");return await (await roster(new NextRequest(at(m)))).json() as {teams:Team[];upcoming:{id:string;month:number;summary:string}[];workload:Record<string,object>;history:{summary:string}[]}}
    const save=async(base:Team|null,edit:object,m=1)=>{as("Admin");const r=await organize(send({team:{...base,...edit},base,retire:false},at(m)));return {status:r.status,...await r.json()}}
    const mail=(name:string)=>name.toLowerCase()+"@example.org"
    it("only minds the team in the form, whatever else happens meanwhile",async()=>{
      await withMaster();await start()
      const open=await read(), [ta,tb]=[a,b].map(id=>open.teams.find(t=>t.id===id)!)
      expect((await call("LeadA",{type:"report",items:[report("m",await live())]})).result.ok).toEqual(["m"])
      expect(await save(ta,{color:"rose"})).toMatchObject({status:200,summary:"A · 调整颜色"})
      // Another team was saved since the form was opened.
      expect((await save(tb,{members:[mail("B1")]})).status).toBe(200)
      expect((await teams()).map(t=>[t.name,t.color,t.members]).slice(1)).toEqual([["A","rose",["A1","A2"]],["B","blue",["B1"]]])
      expect(await save(tb,{color:"amber"})).toEqual({status:409,error:"该团队刚被其他人调整，请刷新后重试"})
      // A report that is saved at the same moment only makes the change start over.
      as("Admin")
      const now=(await read()).teams.find(t=>t.id===a)!, item=report("n",await live())
      let filed:{ok:string[]}|undefined
      mock.meanwhile=async()=>{filed=(await call("Admin",{type:"report",items:[item]})).result}
      expect([(await save(now,{color:"violet"})).status,filed?.ok]).toEqual([200,["n"]])
      // The same team changed at that moment is a conflict.
      const again=(await read()).teams.find(t=>t.id===a)!
      mock.meanwhile=()=>save(again,{color:"blue"})
      expect(await save(again,{color:"amber"})).toEqual({status:409,error:"该团队刚被其他人调整，请刷新后重试"})
      expect((await teams()).find(t=>t.id===a)!.color).toBe("blue")
    })
    it("shows what is entered for later months, and in the history from when it applies",async()=>{
      const june=(await read(3)).teams.find(t=>t.id===a)!
      expect(await save(june,{lead:mail("A1"),members:[mail("LeadA"),mail("A2")]},3)).toMatchObject({status:200,summary:"A · 负责人 LeadA → A1，成员 +1 / −1 · 6 月起"})
      const now=await read()
      expect(now.upcoming).toEqual([{id:a,month:3,summary:"负责人改为 A1"}])
      expect([now.teams.find(t=>t.id===a)!.lead,(await read(3)).upcoming,now.history[0].summary]).toEqual([mail("LeadA"),[],"A · 负责人 LeadA → A1，成员 +1 / −1 · 6 月起"])
    })
    it("merges teams and leaves the former lead in charge of the own work unless told otherwise",async()=>{
      const merge=async(id:string,data:object)=>{as("Admin");const team=(await read()).teams.find(t=>t.id===id)!;const r=await organize(send({team,base:team,retire:false,merge:data},at()));return {status:r.status,...await r.json()}}
      expect((await publish("LeadA",kr("x",a),kr("y",a,{mode:"person",owner:"A1"}))).status).toBe(200)
      expect((await read()).workload[a]).toEqual({krs:2,led:1,personal:0})
      expect(await merge(a,{into:a})).toEqual({status:422,error:"请选择接收团队"})
      expect(await merge(a,{into:b})).toMatchObject({status:200,summary:"A 并入 B"})
      expect([(await row("x")).owner,(await row("x")).team,(await row("y")).owner,(await teams()).length]).toEqual(["LeadA",b,"A1",2])
      expect((await read()).teams.map(t=>t.id)).toEqual([b])
    })
    it("lets a split go on after a report, and asks for a new preview when the team changed",async()=>{
      await withMaster();await publish("LeadB",kr("k",b,{mode:"person",owner:"B2"}));await start()
      const url="https://review.example.org/api/admin/organization/handoff?period="+period+"&month=1&team="+b
      as("Admin")
      const {source}=await (await openSplit(new NextRequest(url))).json()
      const input={mode:"partial",teams:[{name:"C",lead:mail("B2")}],people:{[mail("LeadB")]:b,[mail("B1")]:b,[mail("B2")]:"new-0"},results:{n:b,k:"new-0"}}
      const post=async(data:object)=>{as("Admin");const r=await split(send({version:source.version,input,...data},url));return {status:r.status,...await r.json()}}
      const file=async(id:string)=>expect((await call("Admin",{type:"report",items:[report(id,await live())]})).result.ok).toEqual([id])
      await file("n")
      const preview=await post({operation:"preview"})
      expect(preview.status).toBe(200)
      await file("k")
      expect((await post({operation:"apply",token:"other"})).error).toBe("数据已变更，请重新预览")
      const quarter=await live()
      mock.meanwhile=()=>call("Admin",{type:"report",items:[report("n",quarter)]})
      expect((await post({operation:"apply",token:preview.token})).status).toBe(200)
      expect(mock.meanwhile).toBe(null)
      expect((await row("k")).owner).toBe("B2")
      expect((await post({operation:"apply",token:preview.token})).error).toBe("组织或 OKR 已更新，请重新打开向导")
    })
  })
  it("does not ask for a month that has not started",async()=>{
    await withMaster();await start()
    const [now,june]=[await row("m"),await row("m",3)]
    expect([due(now),due(june),canWrite(june,"LeadA"),required(june)]).toEqual([true,false,false,false])
  })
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
  // The last month can still be filed until the quarter is archived.
  const file=async()=>(await call("LeadA",{type:"report",month:3,items:[report("m",await live(),{},3)]}))
  expect((await file()).result.ok).toEqual(["m"])
  expect((await workspacePending())!.closing[0].items.map((g:{id:string})=>g.id)).toEqual(["n"])
  as("Admin")
  expect((await periods(send({period,rev:(await live()).rev,to:"locked"}))).status).toBe(200)
  expect((await workspacePending())!.closing).toEqual([])
  expect((await file()).status).toBe(409)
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
