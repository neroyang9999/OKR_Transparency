import {afterEach,expect,it,vi} from "vitest"

const page=vi.hoisted(()=>({subscribe:null as null|((redraw:()=>void)=>()=>void),read:null as null|(()=>unknown)}))
vi.mock("react",async original=>({...await original<typeof import("react")>(),useSyncExternalStore:(subscribe:NonNullable<typeof page.subscribe>,read:()=>unknown)=>{
  Object.assign(page,{subscribe,read})
  return read()
}}))
const {send,saveDraft,useDraftBody,useDraftStatus}=await import("../../local/client.jsx")

afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers()})

// A controlled field falls back to its old value when the page is not told what was just typed.
it("shows the very first change to a new draft as soon as it is made",async()=>{
  vi.useFakeTimers()
  vi.stubGlobal("sessionStorage",{getItem:()=>null,setItem:()=>{}})
  vi.stubGlobal("fetch",async()=>Response.json({state:{period:"2027-q1",actor:"Me",simulated:true,drafts:{}}}))
  await send({type:"load",period:"2027-q1"})
  const typed={kr:{actual:"F"}}, seen:unknown[]=[]
  for(const read of [useDraftBody,useDraftStatus]){
    read("progress:1")
    const shown=page.read!
    page.subscribe!(()=>seen.push(shown()))
  }
  saveDraft("progress","team",1,typed)
  expect(seen).toEqual([typed,"pending"])
})
