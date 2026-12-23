import {sameTarget} from './alignment.mjs'

// A plan being edited is compared field by field with the published one. What a
// colleague changed elsewhere, such as a team claiming the KR, joins the draft.
// Only a field that both sides changed differently needs a decision.
const fields=['title','criterion','team','owner','weight','supports','overrideTarget','home']
function value(row,field){
  const v=row[field]
  if(field==='supports')return JSON.stringify(v||[])
  if(field==='overrideTarget')return v?v.kind+':'+(v.id??''):''
  if(field==='weight')return v==null||v===''?'':String(Number(v))
  return (v||'').trim()
}
const equal=(a,b,field)=>value(a,field)===value(b,field)

/** What the author changed since the row was opened. */
export function ownEdits(row,group,before){
  return [...fields.filter(f=>!equal(row,before,f)),...(group===before.group?[]:['group'])]
}
/** The fields that somebody else has meanwhile published with a different value. */
export function clashes(row,group,before,now){
  return ownEdits(row,group,before).filter(f=>f==='group'?now.group!==before.group&&now.group!==group:
    !equal(now,before,f)&&!equal(now,row,f))
}
const untouched=(before,now)=>before.group===now.group&&sameTarget(before.objectiveTarget,now.objectiveTarget)&&fields.every(f=>equal(before,now,f))
/** Brings a draft up to date with the published plan. `named` turns the title of a group into the objective it is saved under. */
export function mergePlan(groups,base,published,newKey,named=title=>title.trim()){
  const known=new Map(base.map(b=>[b.id,b])), latest=new Map(published.map(g=>[g.id,g]))
  const tracked=o=>o.rows.filter(r=>r.id&&!r.stage&&known.has(r.id)&&latest.has(r.id))
  // The group that holds this published objective. One that only has the same title is a different objective.
  const holding=(list,title)=>list.find(o=>{
    if(named(o.title)!==title)return false
    const live=o.rows.filter(r=>r.id&&!r.stage&&latest.has(r.id))
    return !live.length||live.some(r=>latest.get(r.id).group===title)
  })
  const place=(list,row,g)=>{
    const dest=holding(list,g.group)
    if(dest){
      // A card that only had stopped KRs shows what the running one is aligned with.
      const old=dest.rows.filter(r=>r.id&&!r.stage&&latest.has(r.id)).map(r=>latest.get(r.id))
      if(!g.terminated&&old.length&&old.every(x=>x.terminated)&&old.some(x=>sameTarget(x.objectiveTarget,dest.target)))dest.target=g.objectiveTarget??null
      dest.rows.push(row)
    }
    else list.push({key:newKey(),title:g.group,...(g.objectiveTarget?{target:g.objectiveTarget}:{}),rows:[row]})
  }
  let changed=false
  const next=[]
  for(const o of groups){
    const rows=[], moving=new Map()
    const siblings=tracked(o).filter(r=>!latest.get(r.id).terminated)
    // One KR went to another objective while the rest stayed. That is no new name for the whole objective.
    // The name that most of them have now is the name of the objective.
    const usual=before=>{
      const now=siblings.filter(r=>known.get(r.id).group===before).map(r=>latest.get(r.id).group)
      return now.includes(before)?before:now.reduce((best,name)=>now.filter(n=>n===name).length>now.filter(n=>n===best).length?name:best,now[0])
    }
    const alone=new Set(siblings.filter(r=>{
      const before=known.get(r.id).group, now=latest.get(r.id).group
      return now!==before&&now!==usual(before)
    }))
    let target=o.target, follow=o.target
    for(const r of o.rows){
      const before=r.id&&!r.stage&&known.get(r.id), now=before&&latest.get(r.id)
      if(!before||now&&untouched(before,now)){rows.push(r);continue}
      const group=named(o.title)
      // Without a team nobody can be chosen as owner, and an objective somebody else moved this KR to is not up for a choice.
      const given=f=>f==='owner'&&!!before.team&&!!now&&!now.team||f==='group'&&alone.has(r)
      const mine=ownEdits(r,group,before).filter(f=>!given(f))
      // It left this plan. Without own edits there is nothing to keep here.
      if(!now){
        if(mine.length)rows.push(r)
        else{known.delete(r.id);changed=true}
        continue
      }
      changed=true
      const clash=clashes(r,group,before,now).filter(f=>!given(f)), row={...r}, seen={...before,objectiveTarget:now.objectiveTarget}
      for(const f of fields)if(!clash.includes(f)){
        seen[f]=now[f]
        if(!mine.includes(f))row[f]=now[f]
      }
      if(!clash.includes('group')){
        seen.group=now.group
        if(!mine.includes('group')&&now.group!==before.group)moving.set(row,now)
      }
      if(sameTarget(o.target,before.objectiveTarget)){
        if(moving.has(row))follow=now.objectiveTarget??null
        else target=now.objectiveTarget??null
      }
      known.set(r.id,seen)
      rows.push(row)
    }
    if(!rows.length&&o.rows.length)continue
    // A renamed objective keeps its place, together with rows that are not published yet. A stopped KR keeps the old name and does not count.
    const titles=new Set(rows.filter(r=>r.id&&!r.stage&&!latest.get(r.id)?.terminated).map(r=>moving.get(r)?.group))
    const renamed=titles.size===1&&[...titles][0]
    const stays=!!renamed&&!holding(groups.filter(x=>x!==o),renamed)&&!holding(next,renamed)
    const chosen=stays?follow:target
    next.push({...o,...(chosen===o.target?{}:{target:chosen}),title:stays?renamed:o.title,rows:stays?rows:rows.filter(r=>!moving.has(r)),
      moving:stays?[]:[...moving]})
  }
  const result=next.map(({moving,...o})=>o)
  for(const {moving} of next)for(const [row,g] of moving)place(result,row,g)
  // KRs that joined this plan elsewhere.
  let added=false
  for(const g of published){
    if(known.has(g.id)||groups.some(o=>o.rows.some(r=>r.id===g.id)))continue
    known.set(g.id,g)
    place(result,g,g)
    added=changed=true
  }
  if(!changed)return {groups,base,changed,added}
  return {groups:result.filter(o=>o.rows.length||!groups.some(x=>x.key===o.key&&x.rows.length)),base:[...known.values()],changed,added}
}

/** Settles one row where both sides changed the same field, with either version. */
export function settleRow(groups,base,key,now,theirs,newKey,named=title=>title.trim()){
  const o=groups.find(x=>x.rows.some(r=>r.key===key)), row=o.rows.find(r=>r.key===key)
  const before=base.find(b=>b.id===row.id), clash=clashes(row,named(o.title),before,now)
  const renaming=clash.includes('group')
  // An objective has one name. Deciding it for one of its rows decides it for all that had the same one.
  const alike=b=>b.id===row.id||renaming&&b.group===before.group&&o.rows.some(r=>r.id===b.id)
  const nextBase=base.map(b=>b.id===row.id?now:alike(b)?{...b,group:now.group}:b)
  if(!theirs)return {groups,base:nextBase}
  const settled={...row}
  for(const f of clash)if(f!=='group')settled[f]=now[f]
  const next=groups.map(x=>x===o?{...x,title:renaming?now.group:x.title,rows:x.rows.map(r=>r===row?settled:r)}:x)
  if(!renaming)return {groups:next,base:nextBase}
  // The objective may already be on another card. The two then become one.
  const kept=next.find(x=>x.key===o.key), published=x=>x.rows.filter(r=>r.id&&!r.stage).map(r=>nextBase.find(b=>b.id===r.id)).filter(Boolean)
  const home=next.find(x=>x!==kept&&named(x.title)===now.group&&(!published(x).length||published(x).some(b=>b.group===now.group)))
  return {groups:home?next.filter(x=>x!==kept).map(x=>x===home?{...x,rows:[...x.rows,...kept.rows]}:x):next,base:nextBase}
}
