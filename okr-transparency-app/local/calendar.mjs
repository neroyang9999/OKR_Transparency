import {landingPeriodId} from "../src/lib/period-stages"

// Older team snapshots and engineering archives have separate write policies.
// Only a workspace quarter can become the default for the integrated routes.
export function buildCalendar(legacy, archives, workspace) {
  const items=new Map()
  for(const id of archives){
    items.set(id,{id,source:"engineering",status:"locked",shortLabel:id.toUpperCase().replace("-"," ")})
  }
  for(const p of legacy){
    items.set(p.id,{id:p.id,shortLabel:p.shortLabel,teamStatus:p.status,source:"team",hasBoard:items.has(p.id)})
  }
  for(const p of workspace){
    if(items.has(p.id)) throw new Error("Quarter already managed by a legacy source")
    items.set(p.id,{...p,source:"workspace",shortLabel:p.id.toUpperCase().replace("-"," ")})
  }
  const periods=[...items.values()].sort((a,b)=>b.id.localeCompare(a.id))
  return {periods,defaultId:landingPeriodId(workspace)}
}
export function periodCaption(p,en=false,board=false) {
  if(p.source==="engineering"||(p.source==="team"&&board)){
    if(p.id==="2026-q4")return en?"Engineering report":"工程月报"
    if(p.id==="2027-q1")return en?"Engineering plan":"工程计划"
    return en?"Engineering archive":"工程归档"
  }
  const labels=en?{setting:"Planning",active:"In progress",closing:"Closing",locked:"Locked",planned:"Planned"}:
    {setting:"制定中",active:"进行中",closing:"收尾中",locked:"已锁定",planned:"计划中"}
  if(p.source==="team"){
    // Quarters with an Engineering archive stay read-only whatever the old setting says. See actionQuarterStage.
    if(p.hasBoard&&p.id!=="2026-q4")return en?"Archived":"已归档"
    if(p.teamStatus==="active")return en?"Legacy team updates open":"原团队填报开放"
    return (en?"Team · ":"团队 · ")+labels[p.teamStatus]
  }
  return labels[p.status]
}
export function nextId(id){
 const [y,q]=id.split("-q").map(Number)
 return (y+Number(q===4))+"-q"+(q%4+1)
}
export function canActivate(row, periods){
 return row.hasMaster && !periods.some(q=>q.source==="workspace"&&q.status==="active"&&q.id>row.id)
}
