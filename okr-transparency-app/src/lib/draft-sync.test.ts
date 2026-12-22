import {afterEach,beforeEach,describe,expect,it,vi} from "vitest"
import {combineRows,createDraftSync} from "../../local/draft-sync.mjs"

type Payload={type:string;rev:number;body:unknown;scope:string}
const failure=(code?:string)=>Object.assign(Error(code||"refused"),{code})
/** A server that keeps one draft the way local/store.mjs does. */
function server(latency=0){
  const state={rev:0,body:null as unknown,author:"me",saves:0,lose:0,down:"" as string}
  const send=async(p:Payload)=>{
    if(latency)await new Promise(r=>setTimeout(r,latency))
    if(state.down)throw failure(state.down)
    if(p.type==="draftState")return {rev:state.rev,author:state.author,body:state.body}
    if(p.rev!==state.rev)throw failure("draft-conflict")
    state.rev++;state.saves++;state.body=p.body
    if(state.lose-->0)throw failure("offline")
    return {rev:state.rev}
  }
  return {state,sync:createDraftSync({send})}
}
const target={scope:"team",unit:"a"}, me="2027-q1|Me", key="team:a"
const body=(text:string)=>({groups:[{title:text}]})
beforeEach(()=>{vi.useFakeTimers()})
afterEach(()=>{vi.useRealTimers()})

describe("draft saving",()=>{
  it("sends one save for a burst of typing and still saves during a long one",async()=>{
    const {state,sync}=server(300)
    for(let i=0;i<20;i++){sync.edit(me,key,target,body("x".repeat(i+1)));await vi.advanceTimersByTimeAsync(200)}
    expect(state.saves).toBe(0)
    await vi.advanceTimersByTimeAsync(1200)
    expect([state.saves,state.body,sync.unsaved()]).toEqual([1,body("x".repeat(20)),false])
    for(let i=0;i<60;i++){sync.edit(me,key,target,body("y".repeat(i+1)));await vi.advanceTimersByTimeAsync(200)}
    expect(state.saves).toBeGreaterThanOrEqual(3)
    expect(state.saves).toBeLessThan(8)
    await vi.advanceTimersByTimeAsync(2000)
    expect(state.body).toEqual(body("y".repeat(60)))
  })
  it("saves at once before publishing and hands over the matching version",async()=>{
    const {state,sync}=server(300)
    sync.edit(me,key,target,body("one"))
    const done=sync.flush(me,key)
    await vi.advanceTimersByTimeAsync(100)
    sync.edit(me,key,target,body("two"))
    await vi.advanceTimersByTimeAsync(700)
    await done
    expect([state.body,sync.get(me,key)!.rev,state.rev]).toEqual([body("two"),2,2])
  })
  it("carries on after a save whose answer was lost",async()=>{
    const {state,sync}=server()
    state.lose=1
    sync.edit(me,key,target,body("one"))
    await vi.advanceTimersByTimeAsync(900)
    expect([sync.get(me,key)!.status,sync.unsaved(),state.saves]).toEqual(["saved",false,1])
    sync.edit(me,key,target,body("two"))
    await vi.advanceTimersByTimeAsync(900)
    expect([state.body,sync.get(me,key)!.status]).toEqual([body("two"),"saved"])
  })
  it("recognises its own earlier save after typing on while offline",async()=>{
    const {state,sync}=server()
    state.lose=1
    const send=state
    sync.edit(me,key,target,body("one"))
    await vi.advanceTimersByTimeAsync(799)
    setTimeout(()=>{send.down="offline"},0)
    await vi.advanceTimersByTimeAsync(5)
    sync.edit(me,key,target,body("two"))
    await vi.advanceTimersByTimeAsync(3000)
    send.down=""
    await vi.advanceTimersByTimeAsync(20000)
    expect([state.body,sync.get(me,key)!.status]).toEqual([body("two"),"saved"])
  })
  it("keeps the text and repeats the save until the connection or login is back",async()=>{
    const {state,sync}=server()
    for(const reason of ["offline","signin","server","busy"]){
      state.down=reason
      sync.edit(me,key,target,body(reason))
      await vi.advanceTimersByTimeAsync(1000)
      expect([sync.get(me,key)!.status,sync.unsaved()]).toEqual([reason,true])
      await expect(sync.flush(me,key)).rejects.toMatchObject({code:reason})
      state.down=""
      await vi.advanceTimersByTimeAsync(16000)
      expect([state.body,sync.unsaved()]).toEqual([body(reason),false])
    }
  })
  it("reports a real conflict once and lets the person choose",async()=>{
    const {state,sync}=server()
    sync.edit(me,key,target,body("one"))
    await vi.advanceTimersByTimeAsync(900)
    Object.assign(state,{rev:7,body:body("theirs"),author:"Other"})
    sync.edit(me,key,target,body("mine"))
    await vi.advanceTimersByTimeAsync(900)
    const entry=sync.get(me,key)!
    expect([entry.status,entry.remote.author,entry.body]).toEqual(["conflict","Other",body("mine")])
    await expect(sync.flush(me,key)).rejects.toMatchObject({code:"draft-conflict"})
    sync.edit(me,key,target,body("mine 2"))
    await vi.advanceTimersByTimeAsync(9000)
    expect(state.body).toEqual(body("theirs"))
    sync.resolve(me,key,true)
    await vi.advanceTimersByTimeAsync(100)
    expect([state.body,state.rev,entry.status]).toEqual([body("mine 2"),8,"saved"])
    Object.assign(state,{rev:9,body:body("theirs")})
    sync.edit(me,key,target,body("mine 3"))
    await vi.advanceTimersByTimeAsync(900)
    sync.resolve(me,key,false)
    expect([entry.body,entry.rev,sync.unsaved()]).toEqual([body("theirs"),9,false])
  })
  it("stops on a refusal instead of repeating it",async()=>{
    const send=vi.fn(async()=>{throw failure()})
    const sync=createDraftSync({send})
    sync.edit(me,key,target,body("one"))
    await vi.advanceTimersByTimeAsync(60000)
    expect(send).toHaveBeenCalledTimes(1)
    expect(sync.get(me,key)!.status).toBe("failed")
    await expect(sync.flush(me,key)).rejects.toThrow("refused")
  })
})

describe("reloading while typing",()=>{
  it("keeps unsaved work and takes everything else from the server",async()=>{
    const {state,sync}=server(250)
    sync.adopt(me,{[key]:{rev:0,author:"",body:null},"team:b":{rev:2,author:"Other",body:body("old")}})
    let text=""
    for(let i=0;i<40;i++){
      text+="x"
      sync.edit(me,key,target,body(text))
      await vi.advanceTimersByTimeAsync(400)
      if(i%5===0){
        const drafts=sync.adopt(me,{[key]:{rev:state.rev,author:"me",body:state.body},"team:b":{rev:3,author:"Other",body:body("new")}})
        expect(drafts[key].body).toEqual(body(text))
        expect(drafts["team:b"].body).toEqual(body("new"))
      }
    }
    await vi.advanceTimersByTimeAsync(3000)
    expect([state.body,sync.unsaved(),sync.get(me,key)!.status]).toEqual([body(text),false,"saved"])
  })
  it("ignores a reply older than the local save and forgets drafts that are gone",async()=>{
    const {state,sync}=server()
    sync.edit(me,key,target,body("one"))
    await vi.advanceTimersByTimeAsync(900)
    expect(sync.adopt(me,{[key]:{rev:0,author:"",body:null}})[key].body).toEqual(body("one"))
    expect(state.rev).toBe(1)
    expect(sync.adopt(me,{})).toEqual({})
    expect(sync.adopt("2027-q2|Me",{})).toEqual({})
  })
})

describe("drafts shared by several people",()=>{
  it("tells a page that someone else's version took its place, but not after its own save",async()=>{
    const {state,sync}=server()
    sync.edit(me,key,target,body("mine"))
    await vi.advanceTimersByTimeAsync(900)
    const adopt=()=>sync.adopt(me,{[key]:{rev:state.rev,author:state.author,body:state.body}})[key]
    expect(adopt().replaced||0).toBe(0)
    Object.assign(state,{rev:5,author:"Other",body:body("theirs")})
    expect(adopt()).toMatchObject({replaced:1,body:body("theirs")})
    Object.assign(state,{rev:6,body:null})
    expect(adopt()).toMatchObject({replaced:2,body:null})
  })
  it("names the drafts that cannot be saved and lets the person give them up",async()=>{
    const send=vi.fn(async()=>{throw failure()})
    const sync=createDraftSync({send})
    sync.edit(me,key,target,body("one"))
    const open=await sync.flushAll()
    expect(open.map(e=>[e.status,e.error.message])).toEqual([["failed","refused"]])
    sync.drop(open)
    expect([sync.unsaved(),await sync.flushAll()]).toEqual([false,[]])
  })
})

it("combines progress typed in two windows by KR",async()=>{
  expect(combineRows({a:1,b:1,d:1},{a:1,b:2,c:3,d:1},{a:9,b:1})).toEqual({a:9,b:2,c:3})
  const {state,sync}=server()
  const progress={scope:"progress",unit:"a"}
  sync.edit(me,"progress:1",progress,{one:"x"})
  await vi.advanceTimersByTimeAsync(900)
  Object.assign(state,{rev:5,body:{one:"x",two:"other window"}})
  sync.edit(me,"progress:1",progress,{one:"y"})
  await vi.advanceTimersByTimeAsync(900)
  expect([state.body,sync.unsaved()]).toEqual([{one:"y",two:"other window"},false])
})
