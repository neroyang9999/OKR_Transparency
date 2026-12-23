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

export function targetLabel(target,groups,en,tr=text=>text){
  if(!target||target.kind==='none')return en?'Independent':'不对齐'
  const row=target.kind==='o'?groups.find(g=>g.id===target.id):groups.flatMap(g=>g.rows).find(g=>g.id===target.id)
  if(!row)return en?'Aligned item changed':'原对齐项已变更'
  return (target.kind==='o'?'O · ':'KR · ')+tr(row.title)
}

export function validTarget(target,groups,allowNone=false){
  if(target===null||target===undefined)return true
  if(target.kind==='none')return allowNone&&!target.id
  if(typeof target.id!=='string'||!target.id)return false
  if(target.kind==='o')return groups.some(g=>g.id===target.id)
  return target.kind==='kr'&&groups.some(g=>g.rows.some(r=>r.id===target.id))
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
    supports:target?.kind==='kr'?[target.id]:target?[]:direct
  }
}