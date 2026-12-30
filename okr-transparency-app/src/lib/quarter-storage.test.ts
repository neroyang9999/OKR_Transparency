import {afterEach,describe,expect,it,vi} from "vitest"
import {packAbove,packQuarter,packedNotice,sizeWarning,unpackQuarter} from "../../local/quarter-storage.mjs"

const brotli=vi.hoisted(()=>({broken:false}))
vi.mock("node:zlib",async original=>{
 const zlib=await original<typeof import("node:zlib")>()
 return {...zlib,brotliDecompressSync:(input:Buffer)=>brotli.broken?Buffer.from("something else"):zlib.brotliDecompressSync(input)}
})
const mock=vi.hoisted(()=>({
 user:"",docs:new Map<string,{value:Record<string,unknown>,updateTime:string}>(),revision:0,
 cfg:{revision:1,periods:[{id:"2026-q3",shortLabel:"2026 Q3",status:"active"}],
  teams:[{name:"Test Team",enabled:true,owner:"Lead",parentTeam:"",color:"blue"}],
  users:["Admin","Lead","Member"].map((name,i)=>({email:name.toLowerCase()+"@example.org",displayName:name,enabled:true,
   role:["super_admin","team_leader","user"][i],teams:i?["Test Team"]:[],ownerAliases:[name],leaderTeams:[] as string[]}))}
}))
vi.mock("./admin/config",()=>({readAdminConfig:async()=>mock.cfg,prepareAdminConfigWrite:async()=>null,appendAdminEvent:async()=>{}}))
vi.mock("./admin/permissions",()=>({
 getCurrentSessionUser:async()=>mock.user?{email:mock.user}:null,
 getAccessForSessionUser:(_:unknown,user:{email:string}|null)=>user&&{email:user.email}
}))
vi.mock("./engineering/preview",()=>({snapshotDir:()=>"/test-quarters",previewEnabled:()=>false}))
vi.mock("node:fs",async original=>({...await original<typeof import("node:fs")>(),readFileSync:()=>'[{"period":"2026-q4"}]'}))
vi.mock("./storage/firestore",()=>({
 FirestorePreconditionError:class extends Error{},
 readFirestoreDocument:async(key:string)=>mock.docs.get(key)?.value,
 queryFirestoreCollection:async()=>[],
 readFirestoreDocumentWithMetadata:async(key:string)=>mock.docs.get(key),
 queryFirestoreDocuments:async(name:string,field:string,values:string[])=>[...mock.docs].filter(([key,d])=>key.startsWith(name+"/")&&values.includes(d.value[field] as string)).map(([,d])=>structuredClone(d)),
 commitFirestoreDocuments:async(updates:{path:string,value:Record<string,unknown>}[])=>updates.map(({path,value})=>{
   // The largest value a Firestore field can hold.
   const {body="",packed=""}=(value.quarter??{}) as {body?:string,packed?:string}
   if(Buffer.byteLength(body+packed)>1048487)throw Error("Document exceeds the maximum allowed size")
   mock.docs.set(path,{value,updateTime:String(++mock.revision)})
   return String(mock.revision)
 })
}))
afterEach(()=>{brotli.broken=false;mock.docs.clear();vi.unstubAllEnvs();vi.restoreAllMocks();vi.resetModules()})

const quarter=(body:string)=>({id:"2027-q1",rev:3,body})
// No two characters in a row are related, which is as hard to compress as Chinese text gets.
const text=(length:number)=>{let seed=7;return Array.from({length},()=>String.fromCharCode(0x4e00+(seed=(seed*48271)%2147483647)%6000)).join("")}

describe("storing a quarter",()=>{
 it("leaves a quarter alone that earlier versions can still read",()=>{
   const small=quarter("x".repeat(packAbove))
   expect(packQuarter(small)).toBe(small)
   expect(unpackQuarter(small)).toBe(small)
   expect(unpackQuarter(undefined)).toBeUndefined()
   expect(sizeWarning(small)).toBeUndefined()
   expect(packedNotice(small)).toBeUndefined()
 })
 it("returns exactly the same text after compressing a large one",()=>{
   const large=quarter(JSON.stringify({texts:[text(200000),"emoji 🎯 and \\ \" \n"],copy:text(200000)}))
   const stored=packQuarter(large)
   expect(stored).not.toHaveProperty("body")
   expect(Buffer.byteLength(stored.packed)).toBeLessThan(Buffer.byteLength(large.body)*.65)
   expect(unpackQuarter(stored)).toEqual(large)
 })
 it("keeps the readable text when it does not come back intact, and says so",()=>{
   brotli.broken=true
   const large=quarter("y".repeat(packAbove+1))
   expect(packQuarter(large)).toBe(large)
   expect(sizeWarning(large)).toMatchObject({severity:"WARNING",event:"quarter.size"})
 })
 it("mentions a compressed quarter once a day",()=>{
   const large=quarter("y".repeat(packAbove+1)), hour=3600000
   expect(sizeWarning(packQuarter(large))).toBeUndefined()
   expect(packedNotice(large,0)).toMatchObject({event:"quarter.packed",details:{period:"2027-q1"}})
   expect(packedNotice(large,23*hour)).toBeUndefined()
   expect(packedNotice(large,24*hour)).toBeDefined()
 })
})

describe("a quarter past the size limit",()=>{
 function production(){
   for(const [key,value] of Object.entries({OKR_INTEGRATION:"",K_SERVICE:"service",IAP_EXPECTED_AUDIENCE:"audience",OKR_STORAGE:"firestore",NODE_ENV:"production"}))vi.stubEnv(key,value)
 }
 // A fresh module is a fresh server with its own memory. The API route would load the newest one each time, so call the store itself.
 async function server(){
   vi.resetModules()
   const store=await import("../../local/store.mjs")
   const post=(user:string,data:object)=>store.execute("",data,user+"@example.org")
   const state=async()=>(await post("member",{type:"load",period}))!.state!.catalog[period]
   return {store,post,state}
 }
 const period="2027-q2"
 const current=()=>{
   const head=mock.docs.get("quarterWorkspace/index")!.value as {pointers:Record<string,string>}
   return mock.docs.get(head.pointers["quarter-"+period])!.value.quarter as {body?:string,packed?:string}
 }
 it("still takes plans and reads the same on another server",async()=>{
   production()
   const notices=vi.spyOn(console,"warn").mockImplementation(()=>{})
   const first=await server(), second=await server()
   await first.post("admin",{type:"create",id:period,adminCommand:true,actor:"Admin"})
   const unit=(await first.state()).startTeams[1].id
   // Two plans of about 700 KB each: the first is stored as before, the second takes the quarter past the limit.
   const plan=(from:number)=>Array.from({length:60},(_,i)=>({id:"k"+(from+i),group:"目标"+(from+i),title:"结果"+(from+i),criterion:text(3900)+(from+i),
     team:unit,home:unit,master:false,personal:false,mode:"person",owner:"Member",supports:[],editors:[]}))
   const publish=async(changes:object[],s=first)=>s.post("lead",{type:"change",action:"plan",period,month:1,unit,actor:"Lead",rev:(await s.state()).rev,changes})
   await publish(plan(0))
   expect(current().packed).toBeUndefined()
   expect(notices).not.toHaveBeenCalled()
   await publish(plan(60))
   expect(current().body).toBeUndefined()
   expect(notices.mock.calls.map(([line])=>JSON.parse(line).event)).toEqual(["quarter.packed"])

   const before=await first.state()
   expect(before.events.at(-1).changes).toHaveLength(60)
   notices.mockClear()
   expect(await second.state()).toEqual(before)
   // A server that only reads says so too. The log entry of the save itself is gone after 30 days.
   expect(notices.mock.calls.map(([line])=>JSON.parse(line).event)).toEqual(["quarter.packed"])
   expect((await second.store.readQuarter(period)).events).toEqual(before.events)
   expect((await second.store.workspaceRoster(period,mock.cfg)).view.rows).toHaveLength(120)
   // A draft saved elsewhere makes the first server look again at the quarter it kept from its own save.
   await second.post("member",{type:"draft",scope:"personal",period,month:1,unit,actor:"Member",rev:0,body:{groups:[]}})
   expect(await first.state()).toEqual(before)
   // Saving goes on, from either server.
   await publish([{id:"k0",title:"改名一"}],second)
   await publish([{id:"k1",title:"改名二"}],first)
   expect((await second.state()).rev).toBe(before.rev+2)
   expect(current().packed).toBeDefined()
   // An index from before summaries were kept has every quarter opened for the calendar.
   const head=mock.docs.get("quarterWorkspace/index")!
   mock.docs.set("quarterWorkspace/index",{...head,value:{...head.value,quarters:undefined}})
   expect((await second.store.readCalendar()).periods.map((p:{id:string})=>p.id)).toContain(period)
 },30000)
})
