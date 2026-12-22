import {describe,expect,it} from "vitest"
import {buildCalendar,periodCaption,nextId,canActivate} from "../../local/calendar.mjs"
import {actionQuarterCaption} from "../app/my/quarter"
const legacy = [{id:"2026-q3",status:"active",shortLabel:"2026 Q3"}]
const open = {id:"2027-q4",status:"active",hasMaster:true}
const draft = {id:"2028-q1",status:"setting",hasMaster:false}
describe("shared local calendar",()=>{
  it("shows quarter phases in My actions independently of legacy write access",()=>{
    const {periods}=buildCalendar([...legacy,{id:"2026-q2",status:"locked",shortLabel:"2026 Q2"}],
      ["2025-q4","2026-q1","2026-q3","2026-q4","2027-q1"],[])
    expect(periods.map(p=>actionQuarterCaption(p,false))).toEqual(["计划","进行中","已归档","已归档","已归档","已归档"])
    expect(periods.map(p=>actionQuarterCaption(p,true))).toEqual(["Planning","In progress","Archived","Archived","Archived","Archived"])
  })
  it("reads the last pre-workspace quarter's stage from the admin config once it has one",()=>{
    const caption=(status?:string)=>actionQuarterCaption(buildCalendar(status?[{id:"2026-q4",status,shortLabel:"2026 Q4"}]:[],["2026-q4"],[]).periods[0],false)
    expect([undefined,"active","closing","locked"].map(caption)).toEqual(["进行中","进行中","收尾中","已归档"])
  })
  it("names every stage that decides what can still be edited",()=>{
    const stages=["planned","setting","active","closing","locked"] as const
    expect(stages.map(status=>actionQuarterCaption({id:"2028-q1",source:"workspace",status},false)))
      .toEqual(["计划","计划","进行中","收尾中","已归档"])
  })
  it("separates historical write scope from the current execution quarter",()=>{
    const result=buildCalendar(legacy,["2026-q3","2026-q4"],[draft,open])
    expect(result.periods.filter(p=>p.status==="active").map(p=>p.id)).toEqual([open.id])
    expect(result.defaultId).toBe(open.id)
    expect(result.periods.map(p=>p.id)).toEqual([draft.id,open.id,"2026-q4","2026-q3"])
    const prior=result.periods.at(-1)
    expect(prior.teamStatus).toBe("active")
    expect(periodCaption(prior,false,true)).toBe("工程归档")
    expect(periodCaption(prior)).toBe("已归档")
    expect(nextId(open.id)).toBe(draft.id)
  })
  it("does not activate a draft without a master or reopen a superseded quarter",()=>{
    const result=buildCalendar([],[],[draft,open])
    expect(canActivate(draft,result.periods)).toBe(false)
    expect(canActivate({...draft,hasMaster:true},result.periods)).toBe(true)
    expect(canActivate({...open,id:"2026-q4"},result.periods)).toBe(false)
    expect(()=>buildCalendar(legacy,[],[{...open,id:"2026-q3"}])).toThrow()
  })
})
