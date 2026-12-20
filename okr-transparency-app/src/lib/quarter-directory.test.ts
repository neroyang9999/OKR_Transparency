import {describe,expect,it} from "vitest"
import {buildCalendar,periodCaption,nextId,canActivate} from "../../local/calendar.mjs"
const legacy = [{id:"2026-q3",status:"active",shortLabel:"2026 Q3"}]
const open = {id:"2027-q4",status:"active",hasMaster:true}
const draft = {id:"2028-q1",status:"setting",hasMaster:false}
describe("shared local calendar",()=>{
  it("separates historical write scope from the current execution quarter",()=>{
    const result=buildCalendar(legacy,["2026-q3","2026-q4"],[draft,open])
    expect(result.periods.filter(p=>p.status==="active").map(p=>p.id)).toEqual([open.id])
    expect(result.defaultId).toBe(open.id)
    expect(result.periods.map(p=>p.id)).toEqual([draft.id,open.id,"2026-q4","2026-q3"])
    const prior=result.periods.at(-1)
    expect(prior.teamStatus).toBe("active")
    expect(periodCaption(prior,false,true)).toBe("工程归档")
    expect(periodCaption(prior)).toBe("原团队填报开放")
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
