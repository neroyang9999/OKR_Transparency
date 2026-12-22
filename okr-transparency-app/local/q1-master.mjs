import {newQuarter,validate} from './model.mjs'

export const q1Period='2027-q1'

// Only the reviewed Engineering snapshot supplies the opening plan. Names on the
// document are labels, not account bindings or permission to submit a report.
export function importQ1Master(plan,translations,roster,actor){
  const {groups,changes}=plan
  const ids=new Set()
  const text=s=>typeof s==='string'&&!!s.trim()
  const valid=Array.isArray(groups)&&groups.length===5&&groups.every((o,i)=>
    o.id==='O'+(i+1)&&text(o.cn)&&text(o.en)&&Array.isArray(o.rows)&&o.rows.length>0&&
    o.rows.every((r,j)=>{
      ids.add(r.id)
      return r.id===(i+1)+'-'+(j+1)&&[r.title,r.goal,r.original,r.owner].every(text)&&
        (!r.timeline||Array.isArray(r.timeline)&&r.timeline.every(t=>Array.isArray(t)&&t.length===3&&t.every(text)))
    }))
  if(!valid||ids.size!==14||new Set(groups.map(o=>o.cn)).size!==5||
    !Array.isArray(changes)||!changes.every(c=>ids.has(c.id)&&text(c.to))||
    !translations||!Object.values(translations).every(v=>typeof v==='string')||
    Object.keys(plan.entries||{}).length||plan.teams?.length){
    throw Object.assign(Error('请核对 Q1 总表快照、修订记录和月报，未接入工作台'),{name:'WorkflowError'})
  }
  const db=newQuarter(q1Period,roster,actor)
  db.importedMaster={changes,translations}
  const opening=db.events[0]
  opening.label='接入 2027 Q1 工程总表'
  opening.changes=groups.flatMap(o=>o.rows.map(r=>({
    id:r.id,objectiveId:o.id,group:o.cn,groupEn:o.en,title:r.title,criterion:r.goal,
    short:r.short,sourceText:r.original,sourceOwner:r.owner,note:r.note,extra:r.extra,timeline:r.timeline,
    master:true,personal:false,home:'eng',team:'eng',awaiting:true,mode:'lead',owner:'',
    supports:[],editors:[],lines:[]
  })))
  validate(db)
  return db
}
