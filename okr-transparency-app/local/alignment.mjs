// A direct objective link never expands into links to all of its key results.
export function teamTargets(rows, unit){
  const groups=new Map()
  for(const row of rows){
    if(row.personal||row.candidate||row.terminated||row.team!==unit||row.awaiting)continue
    const id=row.objectiveId
    if(!groups.has(id))groups.set(id,{id,title:row.group,rows:[]})
    groups.get(id).rows.push(row)
  }
  return [...groups.values()]
}

// What a personal goal can support. The own team comes first, with its objectives
// and KRs. Everything else is offered one KR at a time: an objective of another
// team changes its identity when teams merge, a KR never does.
export function alignmentTargets(rows,personalRows,unit,owner){
  const own=teamTargets(rows,unit).map(g=>({...g,scope:'team'}))
  const offered=new Set(own.flatMap(g=>g.rows.map(r=>r.id)))
  const open=r=>!r.candidate&&!r.terminated&&!offered.has(r.id)
  const rest=[
    {id:'scope:master',scope:'master',rows:rows.filter(r=>r.master&&open(r))},
    {id:'scope:teams',scope:'teams',rows:rows.filter(r=>!r.master&&!r.personal&&open(r))},
    {id:'scope:people',scope:'people',rows:personalRows.filter(r=>r.owner!==owner&&open(r)&&!leadsBackTo(r,personalRows,owner))}
  ]
  return [...own,...rest.filter(g=>g.rows.length)]
}
/** Whether a colleague's KR already supports, directly or through others, a KR of this person. */
function leadsBackTo(row,personalRows,owner,seen=new Set()){
  if(seen.has(row.id))return false
  seen.add(row.id)
  return (row.supports||[]).some(id=>{
    const next=personalRows.find(r=>r.id===id)
    return !!next&&(next.owner===owner||leadsBackTo(next,personalRows,owner,seen))
  })
}
// A colleague's personal KR is stored as its own kind. Versions up to v0.14.1 refuse to save a quarter in which a
// personal KR supports another one. They read this kind as "not aligned", so going back to them stays possible.
export const targetOf=row=>({kind:row.personal?'personal':'kr',id:row.id})
export const sameTarget=(a,b)=>(a?.kind??null)===(b?.kind??null)&&(a?.id??null)===(b?.id??null)

export function targetLabel(target,groups,en,tr=text=>text,rows=[]){
  if(!target||target.kind==='none')return en?'Independent':'不对齐'
  const row=target.kind==='o'?groups.find(g=>g.title!==undefined&&g.id===target.id):groups.flatMap(g=>g.rows).find(g=>g.id===target.id)
  // Someone who changed teams can still be aligned with an objective of the former one.
  const former=!row&&target.kind==='o'&&rows.find(r=>r.objectiveId===target.id)
  if(former)return 'O · '+tr(former.group)
  if(!row)return en?'Aligned item changed':'原对齐项已变更'
  return (target.kind==='o'?'O · ':'KR · ')+tr(row.title)
}

export function validTarget(target,groups,allowNone=false){
  if(target===null||target===undefined)return true
  if(target.kind==='none')return allowNone&&!target.id
  if(typeof target.id!=='string'||!target.id)return false
  if(target.kind==='o')return groups.some(g=>g.title!==undefined&&g.id===target.id)
  return ['kr','personal'].includes(target.kind)&&groups.some(g=>g.rows.some(r=>sameTarget(targetOf(r),target)))
}

// Old plans used supports[] for explicit KR links. Preserve them until the user
// chooses a different target or explicitly opts back into inheritance.
export function resolveAlignment(row,objectiveTarget){
  const direct=row.directSupports??row.supports??[]
  const inherited=!row.overrideTarget&&!direct.length
  const target=inherited?objectiveTarget:row.overrideTarget
  return {
    objectiveTarget:objectiveTarget??null,
    inherited, directSupports:direct,
    alignedObjectiveId:target?.kind==='o'?target.id:null,
    supports:['kr','personal'].includes(target?.kind)?[target.id]:target?[]:direct
  }
}