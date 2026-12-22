import {workspaceEnabled,workspaceReader} from "./quarter-access"
import {landingPeriodId} from "./period-stages"
import {quarterStatusOf} from "../app/my/quarter"
import {localRuntime} from "./local-runtime"
import {notFound} from "next/navigation"
import {cache} from "react"

type RequestParams={period?: string;master?:string;filter?:string;sort?:string;view?:string;mode?:string;member?:string;lang?:string;team?:string}
export const getCalendar=cache(async function getCalendar(){
  if(!workspaceEnabled()||(!localRuntime()&&!await workspaceReader()))return null
  const {readCalendar}=await import("@lab/store.mjs")
  return readCalendar()
})
export function landingQuarter(calendar: NonNullable<Awaited<ReturnType<typeof getCalendar>>>){
  const id=landingPeriodId(calendar.periods.map(row=>({id:row.id,status:quarterStatusOf(row)})))
  return calendar.periods.find(row=>row.id===id)
}
export async function opensWorkspace(q: RequestParams){
  if(!workspaceEnabled()||q.master)return false
  // A saved legacy filter/sort link has no workspace identifier. Keep it in the old action center.
  if(q.period===undefined){
    if(q.filter||q.sort||q.view==="engineering"||q.mode||q.member||q.team)return false
    const calendar=await getCalendar()
    return !!calendar&&landingQuarter(calendar)?.source==="workspace"
  }
  if(!/^20\d{2}-q[1-4]$/.test(q.period)||typeof q.period!=="string")notFound()
  const calendar=await getCalendar()
  if(!calendar){
    if(q.period>"2027-q1")notFound()
    return false
  }
  const row=calendar.periods.find(p=>p.id===q.period)
  if(!row)notFound()
  return row.source==="workspace"
}
