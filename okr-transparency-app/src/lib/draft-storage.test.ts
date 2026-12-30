import {afterEach,beforeEach,describe,expect,it,vi} from "vitest"
import {draftId} from "../../local/draft-storage.mjs"

type Update={path:string;value:Record<string,unknown>;currentDocument?:{updateTime?:string;exists?:boolean}}
const db=vi.hoisted(()=>({
  docs:new Map<string,{value:Record<string,unknown>;updateTime:string}>(),clock:0,commits:[] as string[][],
  // Runs once, after a request has read everything and before it is written.
  meanwhile:null as null|(()=>Promise<unknown>),
  cfg:{revision:1,periods:[{id:"2026-q3",shortLabel:"2026 Q3",status:"locked"}],
    teams:["A","B"].map(name=>({name,enabled:true,owner:"Lead"+name,parentTeam:"",color:"blue"})),
    users:[["Admin","",""],["LeadA","A","A"],["LeadB","B","B"],["Mia","A",""],["Bo","B",""]].map(([name,team,leads])=>({email:name.toLowerCase()+"@example.org",
      displayName:name,enabled:true,role:name==="Admin"?"super_admin":leads?"team_leader":"user",teams:team?[team]:[],ownerAliases:[name],leaderTeams:leads?[leads]:[]}))}
}))
vi.mock("./admin/config",()=>({readAdminConfig:async()=>db.cfg,prepareAdminConfigWrite:async()=>null,appendAdminEvent:async()=>{}}))
vi.mock("./admin/permissions",()=>({getCurrentSessionUser:async()=>null,getAccessForSessionUser:()=>null}))
vi.mock("./engineering/preview",()=>({snapshotDir:()=>"/test-quarters",previewEnabled:()=>false}))
vi.mock("node:fs",async original=>({...await original<typeof import("node:fs")>(),readFileSync:()=>'[{"period":"2026-q4"}]'}))
vi.mock("./storage/firestore",()=>{
  class FirestorePreconditionError extends Error{}
  const read=async(path:string)=>structuredClone(db.docs.get(path))??null
  return {FirestorePreconditionError,readFirestoreDocumentWithMetadata:read,readFirestoreDocument:async(path:string)=>(await read(path))?.value??null,
    queryFirestoreCollection:async()=>[],listFirestoreCollection:async(name:string)=>[...db.docs].filter(([path])=>path.startsWith(name+"/")).map(([,d])=>d.value),
    queryFirestoreDocuments:async(name:string,field:string,values:string[])=>[...db.docs].filter(([path,d])=>path.startsWith(name+"/")&&values.includes(d.value[field] as string)).map(([,d])=>structuredClone(d)),
    // Like the real one: all writes or none, each compared with the version it was based on.
    commitFirestoreDocuments:async(updates:Update[])=>{
      const run=db.meanwhile;db.meanwhile=null
      if(run)await run()
      for(const {path,currentDocument:c} of updates)if(c?.exists===false&&db.docs.has(path)||c?.updateTime&&db.docs.get(path)?.updateTime!==c.updateTime)throw new FirestorePreconditionError()
      db.commits.push(updates.map(u=>u.path.split("/")[0]))
      return updates.map(({path,value})=>{db.docs.set(path,{value:JSON.parse(JSON.stringify(value)),updateTime:String(++db.clock)});return String(db.clock)})
    }}
})

const period="2027-q2", index="quarterWorkspace/index"
/** A server with a memory of its own. */
async function server(){
  vi.resetModules()
  const {execute,backupWorkspace}=await import("../../local/store.mjs")
  const call=async(name:string,data:object)=>{
    try{return await execute("",{period,month:1,actor:name,...data},name.toLowerCase()+"@example.org") as unknown as {result:{rev:number;author?:string;body?:unknown;ok?:string[]};state:{catalog:Record<string,{rev:number;startTeams:{id:string;name:string;members:string[]}[]}>;drafts:Record<string,{rev:number;author:string;body:unknown}>}}}
    catch(e){return {refused:(e as {code?:string}).code??(e as Error).message}}
  }
  const load=async(name:string)=>(await call(name,{type:"load"}) as Exclude<Awaited<ReturnType<typeof call>>,{refused:string}>).state
  const save=async(name:string,rev:number,body:object|null,more:object={})=>{
    const answer=await call(name,{type:"draft",scope:"personal",unit:a,rev,body,...more})
    return "refused" in answer?answer.refused:answer.result.rev
  }
  return {call,load,save,backupWorkspace}
}
type Server=Awaited<ReturnType<typeof server>>
let one:Server,two:Server,a="",b=""
const plan=(title:string,unit=a)=>({groups:[{key:"o-"+title,title:"Goal",rows:[{key:title,title,team:unit}]}]})
const mine=async(s:Server,name="Mia",key="personal:"+a)=>{const d=(await s.load(name)).drafts[key];return d&&[d.rev,d.body]}
const kr=(id:string,more:object={})=>({id,group:"Goal "+id,title:"Deliver "+id,criterion:"10 units",team:a,home:a,master:false,personal:false,mode:"lead",owner:"",supports:[],editors:[],...more})
const personal=(id:string)=>kr(id,{personal:true,mode:"person",owner:"Mia"})

beforeEach(async()=>{
  for(const [key,value] of Object.entries({OKR_INTEGRATION:"",K_SERVICE:"service",IAP_EXPECTED_AUDIENCE:"audience",OKR_STORAGE:"firestore",NODE_ENV:"production"}))vi.stubEnv(key,value)
  vi.useFakeTimers({toFake:["Date"],now:new Date("2027-04-20T04:00:00Z")})
  db.docs.clear();db.commits=[];db.meanwhile=null
  one=await server();two=await server()
  await one.call("Admin",{type:"create",id:period,adminCommand:true})
  const teams=(await one.load("Admin")).catalog[period].startTeams
  a=teams.find(t=>t.name==="A")!.id;b=teams.find(t=>t.name==="B")!.id
})
afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs()})

describe("saving drafts",()=>{
  it("leaves the shared index alone, whichever server a save reaches",async()=>{
    const before=db.docs.get(index)!.updateTime
    db.commits=[]
    expect([await one.save("Mia",0,plan("a")),await two.save("Mia",1,plan("ab")),await one.save("Mia",2,plan("abc")),await two.save("Mia",3,plan("abcd"))]).toEqual([1,2,3,4])
    expect(await one.save("Bo",0,{x:{actual:"1"}},{scope:"progress"})).toBe(1)
    expect(db.commits).toEqual(Array(5).fill(["quarterDrafts"]))
    expect(db.docs.get(index)!.updateTime).toBe(before)
    for(const s of [one,two])expect(await mine(s)).toEqual([4,plan("abcd")])
    expect((await two.load("Bo")).drafts).toMatchObject({"progress:1":{rev:1,author:"Bo",body:{x:{actual:"1"}}}})
  })
  it("goes on while a plan is being published, and neither has to be repeated",async()=>{
    db.commits=[]
    db.meanwhile=async()=>{expect(await two.save("Mia",0,plan("typing"))).toBe(1)}
    expect(await one.call("LeadB",{type:"change",action:"plan",rev:0,changes:[kr("b1",{team:b,home:b})]})).toHaveProperty("state")
    expect(db.commits.map(names=>names.length)).toEqual([1,2])
    expect(await mine(one)).toEqual([1,plan("typing")])
  })
  it("tells the second of two people who changed the same draft, and keeps the first text",async()=>{
    const team={scope:"team"}, seen=async(s:Server)=>(await s.call("LeadA",{type:"draftState",scope:"team",unit:a}) as {result:object}).result
    expect(await one.save("LeadA",0,plan("start"),team)).toBe(1)
    // Both have read the first version when the other one is written.
    db.meanwhile=async()=>{expect(await two.save("Admin",1,plan("first"),team)).toBe(2)}
    expect(await one.save("LeadA",1,plan("second"),team)).toBe("draft-conflict")
    for(const s of [one,two])expect(await seen(s)).toEqual({rev:2,author:"Admin",body:plan("first")})
    // Whoever keeps the own text saves it over the version that was shown.
    expect(await one.save("LeadA",2,plan("second"),team)).toBe(3)
    expect(await seen(two)).toEqual({rev:3,author:"LeadA",body:plan("second")})
  })
  it("creates a draft only once when two windows start it at the same time",async()=>{
    db.meanwhile=async()=>{expect(await two.save("Mia",0,plan("first"))).toBe(1)}
    expect(await one.save("Mia",0,plan("second"))).toBe("draft-conflict")
    expect(await mine(two)).toEqual([1,plan("first")])
  })
  it("includes every draft in the backup",async()=>{
    await one.save("Mia",0,plan("mine"))
    expect((await two.backupWorkspace()).drafts).toMatchObject([{period,scope:"personal",author:"Mia",body:JSON.stringify(plan("mine"))}])
  })
})

describe("publishing",()=>{
  const publish=(s:Server,rev:number,draftRev:number)=>s.call("Mia",{type:"change",action:"personal",unit:a,rev,changes:[personal("p")],draft:{scope:"personal",rev:draftRev}})
  it("clears the draft together with the plan, on every server",async()=>{
    await one.save("Mia",0,plan("p"))
    db.commits=[]
    expect(await publish(two,0,1)).toHaveProperty("state")
    expect(db.commits).toEqual([["quarterDrafts","quarterRevisions","quarterWorkspace"]])
    for(const s of [one,two])expect(await mine(s)).toEqual([2,null])
    expect(await one.save("Mia",1,plan("late"))).toBe("draft-conflict")
  })
  it("does not publish over a draft that was saved in the meantime",async()=>{
    await one.save("Mia",0,plan("p"))
    db.meanwhile=()=>one.save("Mia",1,plan("newer"))
    expect(await publish(two,0,1)).toEqual({refused:"他人已更新草稿，请重新核对"})
    expect((await one.load("Mia")).catalog[period].rev).toBe(0)
    expect(await mine(two)).toEqual([2,plan("newer")])
  })
})

describe("a change of teams",()=>{
  const move=async(s:Server,from:string,to:string)=>{
    const {rev,startTeams}=(await s.load("Admin")).catalog[period]
    return s.call("Admin",{type:"change",action:"org",rev,label:"org",changes:[],teams:startTeams.map(t=>t.id===from?{...t,members:t.members.filter(n=>n!=="Mia")}:t.id===to?{...t,members:[...t.members,"Mia"]}:t)})
  }
  it("takes a personal draft along, and clears the original once it is saved in the new team",async()=>{
    await one.save("Mia",0,plan("mine"))
    expect(await move(two,a,b)).toHaveProperty("state")
    const {drafts}=await one.load("Mia")
    expect(drafts).toEqual({["personal:"+b]:{rev:0,author:"Mia",body:plan("mine",b)}})
    db.commits=[]
    expect(await two.save("Mia",0,drafts["personal:"+b].body as object,{unit:b})).toBe(1)
    expect(db.commits).toEqual([["quarterDrafts","quarterDrafts"]])
    expect((await one.load("Mia")).drafts).toMatchObject({["personal:"+a]:{rev:2,body:null},["personal:"+b]:{rev:1,body:plan("mine",b)}})
  })
  it("waits for a team plan that is not published, wherever it was saved",async()=>{
    await one.save("LeadB",0,plan("team",b),{scope:"team",unit:b})
    const {rev,startTeams}=(await two.load("Admin")).catalog[period]
    const merge={type:"change",action:"org",rev,label:"org",changes:[],teams:startTeams.map(t=>t.id===b?{...t,mergedInto:a}:t)}
    expect(await two.call("Admin",merge)).toMatchObject({refused:expect.stringContaining("有未发布的计划草稿（LeadB 最后编辑）")})
    await one.save("LeadB",1,null,{scope:"team",unit:b})
    expect(await two.call("Admin",merge)).toHaveProperty("state")
  })
})

describe("drafts of versions that kept them in the index",()=>{
  /** What such a version does when it saves a draft: a new revision, listed in the index. */
  function savedByOlderVersion(rev:number,body:object|null,scope="personal",unit=person+":"+a){
    const draft={period,scope,unit,rev,author:"Mia",body:JSON.stringify(body)}, path="quarterRevisions/older-"+(++db.clock), key="draft-"+draftId(draft)
    const {value}=db.docs.get(index)!, pointers=value.pointers as Record<string,string>
    db.docs.set(path,{value:{draft,previous:pointers[key]??null},updateTime:String(db.clock)})
    db.docs.set(index,{value:{...value,pointers:{...pointers,[key]:path}},updateTime:String(++db.clock)})
    return path
  }
  const {createHash}=process.getBuiltinModule("node:crypto")
  const person=createHash("sha256").update("mia@example.org").digest("hex")
  it("open and go on as before, and are left as they were",async()=>{
    const path=savedByOlderVersion(3,plan("old")), stored=structuredClone(db.docs.get(path))
    expect(await mine(one)).toEqual([3,plan("old")])
    expect(await two.save("Mia",2,plan("stale"))).toBe("draft-conflict")
    expect(await two.save("Mia",3,plan("old and new"))).toBe(4)
    for(const s of [one,two,await server()])expect(await mine(s)).toEqual([4,plan("old and new")])
    // Publishing something else writes a new index. It still lists the old draft for a version that is rolled back to.
    await one.call("LeadB",{type:"change",action:"plan",rev:0,changes:[kr("b1",{team:b,home:b})]})
    expect((db.docs.get(index)!.value.pointers as Record<string,string>)["draft-"+draftId({period,scope:"personal",unit:person+":"+a})]).toBe(path)
    expect(db.docs.get(path)).toEqual(stored)
    expect(await mine(two)).toEqual([4,plan("old and new")])
  })
  it("stay discarded or published once this version did so",async()=>{
    const listed=()=>Object.keys(db.docs.get(index)!.value.pointers as object).filter(key=>key.startsWith("draft-"))
    savedByOlderVersion(3,plan("p"))
    savedByOlderVersion(1,{x:{actual:"1"}},"progress",person+":1")
    expect(await two.save("Mia",1,null,{scope:"progress"})).toBe(2)
    expect(listed()).toHaveLength(2)
    expect(await one.call("Mia",{type:"change",action:"personal",unit:a,rev:0,changes:[personal("p")],draft:{scope:"personal",rev:3}})).toHaveProperty("state")
    // A version that is rolled back to does not offer the published plan as a draft again.
    expect(listed()).toEqual(["draft-"+draftId({period,scope:"progress",unit:person+":1"})])
    for(const s of [one,two])expect((await s.load("Mia")).drafts).toMatchObject({["personal:"+a]:{rev:4,body:null},"progress:1":{rev:2,body:null}})
    expect(await two.save("Mia",4,plan("next"))).toBe(5)
    savedByOlderVersion(1,plan("after the rollback"))
    expect(await mine(two)).toEqual([6,plan("after the rollback")])
  })
  it("follow a change of teams as well",async()=>{
    savedByOlderVersion(3,plan("old"))
    const {rev,startTeams}=(await one.load("Admin")).catalog[period]
    await one.call("Admin",{type:"change",action:"org",rev,label:"org",changes:[],teams:startTeams.map(t=>({...t,members:t.id===a?[]:t.id===b?[...t.members,"Mia"]:t.members}))})
    const {drafts}=await two.load("Mia")
    expect(drafts).toMatchObject({["personal:"+b]:{rev:0,body:plan("old",b)}})
    expect(await two.save("Mia",0,drafts["personal:"+b].body as object,{unit:b})).toBe(1)
    expect((await one.load("Mia")).drafts).toMatchObject({["personal:"+a]:{body:null},["personal:"+b]:{rev:1}})
  })
  it("count again when they were saved after a rollback, without mixing up versions",async()=>{
    savedByOlderVersion(3,plan("old"))
    expect(await one.save("Mia",3,plan("new")),"upgraded").toBe(4)
    expect(await one.save("Mia",4,plan("newer"))).toBe(5)
    savedByOlderVersion(4,plan("typed after the rollback"))
    // Upgraded again. No page can take this text for one it has seen under the same number.
    for(const s of [one,two])expect(await mine(s)).toEqual([6,plan("typed after the rollback")])
    for(const rev of [4,5])expect(await two.save("Mia",rev,plan("page left open"))).toBe("draft-conflict")
    expect(await two.save("Mia",6,plan("goes on"))).toBe(7)
    expect(await mine(one)).toEqual([7,plan("goes on")])
  })
  it("count when the older version was the first to save a draft that this one had",async()=>{
    expect(await one.save("Mia",0,plan("new"))).toBe(1)
    savedByOlderVersion(1,plan("after the rollback"))
    expect(await mine(two)).toEqual([2,plan("after the rollback")])
  })
})
