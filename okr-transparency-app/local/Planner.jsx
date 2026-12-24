import PersonalAlignment from './PersonalAlignment'
import {alignmentTargets,resolveAlignment,sameTarget,validTarget} from './alignment.mjs'
import {clashes,mergePlan,ownEdits,settleRow} from './plan-merge.mjs'
import {current as workspace,saveDraft,discardDraft,publishDraft,settleDraft,draftConflict,draftReplaced,useDraftStatus,draftKey} from './client'
import React,{useState} from 'react'
import {ArrowLeft,Check,ChevronDown,Link2,Plus,Upload,X} from 'lucide-react'
import {byId,clean,leads,needsTeam,normalize,retargets,rewords,scopeTeam,teamMembers} from './model.mjs'
import PlannerImport from './PlannerImport'
import styles from './Planner.module.css'

const uid=()=>crypto.randomUUID()
const input="min-w-0 w-full rounded-md border border-slate-200 bg-white px-2.5 py-2 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
const btn="inline-flex h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
const action="inline-flex items-center gap-1 text-sm font-medium text-blue-700 hover:underline"
const primary="inline-flex h-9 items-center justify-center gap-1.5 rounded-md bg-blue-600 px-4 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
const same=(a,b)=>normalize(a)===normalize(b)
const groupName=(g,master)=>master?g.boardGroup||g.group:g.group
function published(g,master){
  return {id:g.id,key:g.id,title:g.title,criterion:g.criterion||'',team:needsTeam(g)?'':g.team,
    ...(g.personal&&g.objectiveTarget?{objectiveTarget:g.objectiveTarget}:{}),
    ...(g.personal&&g.overrideTarget?{overrideTarget:g.overrideTarget}:{}),
    weight:g.weight??'',owner:g.mode==='lead'?'':g.owner,supports:g.directSupports??g.supports,group:groupName(g,master),home:g.home,...(g.terminated?{terminated:true}:{})}
}
function emptyRow(team,owner=''){
  return {key:uid(),title:'',criterion:'',team,owner,supports:[]}
}
// Never filled in. A row with only an owner, a weight or an alignment still asks for its key result.
const unfilled=v=>v===undefined||v===null||v===''
const blank=(r,personal)=>!r.id&&!r.title.trim()&&!r.criterion.trim()&&!r.supports.length&&!r.overrideTarget&&unfilled(r.weight)&&(personal||!r.owner)
const stamp=g=>JSON.stringify([g.title,g.criterion,g.team,g.mode,g.owner,g.cadence,g.group,g.boardGroup,g.master,g.awaiting,g.sharedFrom,g.candidate,g.supports])

// Runs once the page has rendered with the newly loaded plan.
function AfterReload({run}){
  React.useEffect(()=>{
    const timer=setTimeout(run,0)
    return ()=>clearTimeout(timer)
  },[run])
  return null
}

/** What the other person published, next to the choice between the two versions. */
function Clash({ctx,clash,latest,settle}){
  const lang=(zh,en)=>ctx.english?en:zh
  const names={title:['标题','Title'],criterion:['验收标准','Criteria'],group:['目标','Objective'],owner:['负责人','Owner'],weight:['权重','Weight'],supports:['对齐','Alignment'],overrideTarget:['对齐','Alignment']}
  const shown=f=>f==='supports'||f==='overrideTarget'?'':f==='owner'?latest.owner||lang('跟随 TL','follows the team lead'):
    f==='weight'?latest.weight===''?lang('等权','equal'):latest.weight+'%':latest[f]?ctx.tr(String(latest[f])):lang('空','empty')
  return <div className={styles.hint}>
    <span>{lang('最新内容','Latest')} · {clash.map(f=>[lang(...names[f]||[f,f]),shown(f)].filter(Boolean).join(lang('：',': '))).join(lang('；','; '))}</span>
    <button className={action} onClick={()=>settle(true)}>{lang('用最新内容','Use the latest')}</button>
    <button className={action} onClick={()=>settle(false)}>{lang('保留我的修改','Keep mine')}</button>
  </div>
}

export default function Planner({ctx}){
  const {planning,actor,periodLabel,teams,rows,personalRows,memberUnits,notify,leavePlanner,month,db,manager}=ctx
  const lang=(zh,en)=>ctx.english?en:zh
  const personal=!!planning.personal, unit=planning.unit, master=!personal&&unit==='eng'
  const team=byId(teams,unit)
  const editable=personal?(!manager||!workspace().simulated)&&memberUnits.some(t=>t.id===unit):master?ctx.canPlan:manager||leads(teams,actor,unit)
  const scope=personal?(ctx.english?'Personal':'个人'):master?'Engineering':team?.name
  const fresh=()=>emptyRow(master?'':unit,personal?actor:'')
  const freshGroup=()=>({key:uid(),title:'',rows:[fresh()]})
  const source=personal?personalRows.filter(g=>g.team===unit):rows.filter(g=>master?g.master:scopeTeam(g)===unit)
  const stopped=r=>!!r.id&&!!byId(ctx.all,r.id)?.terminated
  // A KR that goes to another person or team in a later month is no longer planned here. Administrators still can.
  const leaving=r=>{
    const g=r.id&&!r.stage&&byId(source,r.id)
    return !!g&&!master&&(personal?g.latestOwner!==actor:!manager&&g.team===unit&&g.latestTeam!==unit)
  }
  const shared=r=>!!r.stage||r.id&&r.home!==unit
  const readOnly=r=>stopped(r)||leaving(r)||shared(r)
  const publishedGroups=()=>{
    const names=clean(source.map(g=>groupName(g,master)))
    return names.length?names.map(title=>({title,key:uid(),target:personal?(source.find(g=>g.group===title&&!g.terminated)??source.find(g=>g.group===title))?.objectiveTarget:null,rows:source.filter(g=>groupName(g,master)===title).map(g=>published(g,master))})):[freshGroup()]
  }
  const scopeKey=personal?'personal':'team'
  const key=draftKey(scopeKey,unit)
  const [saved]=useState(()=>{
    try{
      const draft=structuredClone(workspace().drafts[key]?.body)
      if(draft)for(const r of [...(draft.base||[]),...draft.groups.flatMap(o=>o.rows)]){
        if(master&&!r.id){
          r.supports=[]
          if(!r.team)r.owner=''
        }
      }
      return draft
    }catch{return null}
  })
  const [groups,setGroups]=useState(()=>saved?.groups||publishedGroups())
  const [dirty,setDirty]=useState(!!saved)
  const status=useDraftStatus(key)
  const unsaved=['offline','signin','server','busy','conflict','failed'].includes(status)
  const [publishing,setPublishing]=useState(false)
  const [again,setAgain]=useState(null)
  const [collapsed,setCollapsed]=useState([])
  const [importing,showImport]=useState(false)
  const [confirming,confirm]=useState(false)
  const [lookup,setLookup]=useState('')
  const [query,search]=useState('')
  const [warning,setWarning]=useState('')
  const [base,setBase]=useState(()=>saved?.base||source.map(g=>published(g,master)))
  const teamName=id=>byId(teams,id)?.name||lang('待团队承接','Unassigned')
  const count=groups.reduce((n,g)=>n+g.rows.filter(r=>r.title.trim()).length,0)
  const numO=groups.filter(o=>o.title.trim()||o.rows.some(r=>r.title.trim())).length

  // A plan takes effect from now on, or from the later month it was prepared for, whatever month was on screen.
  const starts=Math.max(saved?.month||1,ctx.thisMonth)
  React.useLayoutEffect(()=>{
    if(month===starts)return
    ctx.setMonth(starts)
    notify(lang('计划从 '+ctx.monthLabel(starts)+'起生效，已切换到该月','This plan applies from '+ctx.monthLabel(starts)))
  },[])
  React.useEffect(()=>{ctx.reload()},[])
  // Someone else saved or published this shared draft. Everything typed here was saved before, so continue from theirs.
  const [opened]=useState(()=>draftReplaced(key))
  const superseded=draftReplaced(key)!==opened&&!publishing
  function restart(){
    const {author}=workspace().drafts[key]||{}
    ctx.setPlanning({...planning,reset:(planning.reset||0)+1})
    if(dirty)notify(author&&author!==actor?lang(author+' 刚更新了这份草稿，已显示最新内容',author+' just changed this draft. Showing the latest version.'):lang('这份草稿刚在别处更新，已显示最新内容','This draft was just changed elsewhere. Showing the latest version.'))
  }
  function persist(next,baseline=base){
    if(draftReplaced(key)!==opened)return restart()
    setGroups(next);setDirty(true);setWarning('');confirm(false)
    saveDraft(scopeKey,unit,month,{month,groups:next,base:baseline})
  }
  const objectiveName=title=>title.trim()||(!master&&!personal?'团队其他成果':'')
  // Colleagues claim, hand over and publish while this plan is open. Their changes join it without undoing anything typed here.
  React.useEffect(()=>{
    if(month!==starts||superseded)return
    const merged=mergePlan(groups,base,source.map(g=>published(g,master)),uid,objectiveName)
    if(!merged.changed)return
    let mounted=true
    queueMicrotask(()=>{if(mounted){setBase(merged.base);if(dirty&&merged.added)persist(merged.groups,merged.base);else setGroups(merged.groups)}})
    return ()=>{mounted=false}
  },[db.rev,month])
  function settle(row,theirs){
    const {groups:next,base:known}=settleRow(groups,base,row.key,published(byId(source,row.id),master),theirs,uid,objectiveName)
    setBase(known);persist(next,known)
  }
  function modify(index,patch){
    persist(groups.map((o,i)=>i===index?{...o,...patch}:o))
  }
  function changeRow(i,j,patch){
    const o=groups[i]
    modify(i,{rows:o.rows.map((r,k)=>k===j?{...r,...patch}:r)})
  }
  const canAssign=r=>!stopped(r)&&!leaving(r)&&(!readOnly(r)||!master&&!personal&&r.team===unit&&(!r.stage||r.stage.team===unit))
  const toggle=id=>setCollapsed(prev=>prev.includes(id)?prev.filter(x=>x!==id):[...prev,id])
  function focus(id){
    setCollapsed(prev=>prev.filter(x=>x!==id))
    requestAnimationFrame(()=>document.getElementById(id)?.scrollIntoView({block:'center'}))
  }
  function addGroup(){
    const next=freshGroup()
    persist([...groups,next]);focus(next.key)
  }
  function addRow(i){
    const r=fresh()
    modify(i,{rows:[...groups[i].rows,r]});focus(groups[i].key)
    requestAnimationFrame(()=>document.getElementById(r.key)?.focus())
  }
  function sharedRow(patch){
    const original=byId(ctx.all,patch.id)
    return {...published({...original,...patch},master),stage:patch,stamp:stamp(original)}
  }
  // Also the same: a goal as it is shown in the other language.
  const alike=(a,b)=>same(ctx.source(a),ctx.source(b))
  function append(incoming,replaceKey){
    const next=groups.flatMap(o=>{
      const kept=o.rows.filter(r=>r.key!==replaceKey&&!blank(r,personal))
      if(kept.length)return [{...o,rows:kept}]
      return o.title.trim()&&!o.rows.some(r=>r.key===replaceKey)?[o]:[]
    })
    for(const o of incoming){
      let dest=next.find(x=>alike(x.title,o.title))
      if(!dest){dest={key:uid(),title:o.title,rows:[]};next.push(dest)}
      dest.rows=dest.rows.filter(r=>!blank(r,personal))
      for(const r of o.rows){
        if(r.claimId && !ctx.candidates.some(c=>c.home===unit && c.match===r.claimId)
          && !rows.some(g=>g.team===unit&&g.supports.includes(r.claimId))){
          dest.rows.push(sharedRow({id:r.claimId,team:unit,mode:r.owner?'person':'lead',owner:r.owner||team.lead,suggest:unit,awaiting:false}))
        }else dest.rows.push({...fresh(),...r})
      }
    }
    persist(next);showImport(false);setCollapsed([]);setLookup('')
    notify(lang('已追加到草稿，确认发布后才会进入季度计划','Added to the draft. It joins the quarter plan once you publish.'))
    window.scrollTo(0,0)
    return true
  }
  function stage(patch,replaceKey){
    const original=byId(ctx.all,patch.id)
    const row=groups.flatMap(o=>o.rows).find(r=>r.id===patch.id)
    if(row && patch.supports && !readOnly(row)){
      const links=clean([...row.supports,...patch.supports])
      persist(groups.map(o=>({...o,rows:o.rows.map(r=>r===row?{...r,supports:links}:r)})))
    }else if(row){
      notify(lang('该条目已在草稿中，请先核对原行','This KR is already in the draft. Check that row first.'),true)
      return
    }else if(original){
      const shared=sharedRow(patch)
      append([{title:shared.group,rows:[shared]}],replaceKey)
    }else{
      const {title,criterion,owner,supports,group}=patch
      append([{title:group,rows:[{title,criterion,owner,supports}]}])
    }
    ctx.close()
  }
  async function removeDraft(){
    if(!window.confirm(lang('放弃本次未发布的修改，恢复当前已发布的内容？','Discard your unpublished changes and go back to the published plan?')))return
    try{await discardDraft(scopeKey,unit,month)}catch(e){notify(e.message,true);return}
    ctx.setPlanning({...planning,reset:(planning.reset||0)+1})
  }
  function back(){
    if(unsaved&&!window.confirm(lang('草稿还没保存到服务器。关闭浏览器前内容仍在本页，确认返回？','This draft is not saved yet. It stays in this tab until you close it. Go back?')))return
    leavePlanner()
  }
  const targetList=master?[]:personal?rows.filter(g=>scopeTeam(g)===unit):rows
  const options=personal?alignmentTargets(rows,ctx.allPersonal,unit,actor):[]
  const potential=master?source:personal?[...targetList,...personalRows]:[...rows,...ctx.candidates]
  const changes=[],issues=[],hints=new Map(),notes=new Map()
  let created=0,edited=0,changedStandards=0,staged=0
  const check=(o,r,reason,more)=>issues.push({group:o.key,row:r?.key,reason,...more})
  const seen=[],seenObjectives=new Set()
  // KRs this draft claims from the master belong to the team as soon as it is published.
  const claimed=groups.flatMap(o=>o.rows.filter(r=>r.stage).map(r=>({...byId(ctx.all,r.id),...r.stage})))
  const reported=new Set(db.reports.map(r=>r.id))
  for(const o of groups){
    const group=objectiveName(o.title)
    const named=normalize(ctx.source(group))
    // A card with only stopped KRs is history. It takes up no name.
    const idle=o.rows.length>0&&o.rows.every(r=>!r.stage&&stopped(r))
    if(idle)continue
    // Rows and cards that were never filled in are left out.
    const filled=o.rows.filter(r=>r.stage||!blank(r,personal))
    if(!filled.length&&!o.title.trim())continue
    if(seenObjectives.has(named))check(o,null,lang('同一计划中目标名称重复。请区分名称或合并后再发布。','Two objectives in this plan share a name. Rename or merge them before publishing.'))
    seenObjectives.add(named)
    if(!group)check(o,null,lang('请填写目标 O','Enter the objective'))
    // What was aligned before stays valid for this plan, even when that item has been stopped or moved since.
    // A running KR says what that is. A stopped one with the same name may belong to an earlier objective.
    const aligned=[...o.rows].sort((x,y)=>stopped(x)-stopped(y)).map(r=>r.id&&byId(base,r.id)).find(Boolean)?.objectiveTarget
    if(personal&&!sameTarget(o.target,aligned)&&!validTarget(o.target,options))check(o,null,lang('对齐项已失效，请重新选择目标或 KR','The aligned item is no longer available. Choose an objective or KR again.'))
    const weighted=filled.filter(r=>!readOnly(r)&&!byId(ctx.all,r.id)?.terminated)
    // Weights that nobody touched here are left alone, for example after one of the KRs was stopped.
    const given=weighted.filter(r=>!unfilled(r.weight)), sum=given.reduce((n,r)=>n+Number(r.weight),0)
    const reweighed=weighted.some(r=>!byId(base,r.id)||ownEdits(r,group,byId(base,r.id)).includes('weight'))
    if(reweighed&&given.length&&(given.length<weighted.length||sum===0||given.some(r=>Number(r.weight)<0||Number(r.weight)>100)))check(o,null,lang('请给每条 KR 都填权重，或全部留空等权','Give every KR a weight from 0 to 100, or leave them all blank for equal weights.'))
    else if(given.length&&Math.abs(sum-100)>0.001)notes.set(o.key,lang('权重合计 '+Number(sum.toFixed(1))+'%，均值按比例计算','Weights add up to '+Number(sum.toFixed(1))+'%. The mean uses them in proportion.'))
    if(!filled.length)check(o,null,lang('每个目标至少需要一条 KR','Each objective needs at least one KR'))
    for(const r of filled){
      const title=r.title.trim(),criterion=r.criterion.trim()
      if(r.stage){
        const original=byId(ctx.all,r.id)
        if(master)check(o,r,lang('旧草稿中的团队项不会加入总表，请移除此行后由团队承接。','Team items from an older draft do not join the master. Remove this row and let the team claim the KR.'))
        else if(!original||original.terminated||stamp(original)!==r.stamp)check(o,r,lang('被引用的结果已变化，请移除此行并重新核对','The shared KR has changed. Remove this row and check it again.'))
        else if(r.stage.mode==='person'&&!teamMembers(ctx,unit).includes(r.stage.owner))check(o,r,lang('请移除此行并重新承接，改选本组成员。','Remove this row, then claim the KR again with an owner from this team.'))
        else {changes.push(r.stage);staged++}
        continue
      }
      // Stopped KRs keep their text. The server renames them together with their objective.
      if(stopped(r)||leaving(r))continue
      const before=r.id?byId(base,r.id):null
      if(personal&&readOnly(r)&&r.id)continue
      const edits=before?ownEdits(r,group,before):[]
      if(before&&!edits.length&&(!personal||sameTarget(o.target,before.objectiveTarget)))continue
      const current=byId(source,r.id)
      if(before&&!current){check(o,r,lang('这条 KR 已不在本计划中，请移除此行','This KR is no longer part of this plan. Remove the row.'),{gone:true});continue}
      const clash=before?clashes(r,group,before,published(current,master)):[]
      if(clash.length){check(o,r,lang('其他人也改了这条 KR，请选择保留哪一版。','Someone else changed this KR too. Choose which version to keep.'),{clash});continue}
      if(!title){check(o,r,lang('请补充关键结果，或移除空行','Enter the key result or remove the empty row'));continue}
      if(readOnly(r)){
        if(canAssign(r)&&before&&r.owner!==before.owner&&(!r.owner||teamMembers(ctx,unit).includes(r.owner))){
          changes.push({id:r.id,mode:r.owner?'person':'lead',owner:r.owner})
          edited++
        }else check(o,r,lang('共用项归属不能在这里改动，请使用原目标','A shared KR cannot be moved here. Keep it under its original objective.'))
        continue
      }
      const matches=[...claimed,...potential.filter(x=>!byId(claimed,x.id)),...seen].filter(x=>(!r.id||x.id!==r.id)&&alike(x.title,title))
      const similar=matches.find(x=>alike(x.criterion,criterion))||matches[0]
      seen.push(r)
      if(similar&&(!before||!same(before.title,title)||!same(before.criterion,criterion))){
        // Only the same text twice in one team, or for one person, cannot be published. The rest is worth a look.
        const twin=matches.find(x=>same(x.title,title)&&same(x.criterion,criterion)&&(personal?(x.personal&&x.owner===actor||seen.includes(x))&&(x.team||unit)===unit:!x.personal&&(x.team||'eng')===(master?r.team||'eng':unit)))
        const refused=twin&&(twin.terminated?lang('这条 KR 之前已终止，请直接恢复。','This KR was stopped before. Restore it instead.'):lang('已有相同的 KR，请使用原来那条。','The same KR exists already. Use that one.'))
        hints.set(r.key,{similar:twin||similar,refused})
        if(refused)check(o,r,refused)
      }
      const owner=personal?actor:r.owner
      if(!personal&&owner&&owner!==before?.owner&&!teamMembers(ctx,r.team).includes(owner))check(o,r,lang('请重新选择主责团队内的负责人','Choose an owner from the lead team'))
      if(personal&&!sameTarget(r.overrideTarget,before?.overrideTarget)&&!validTarget(r.overrideTarget,options,true))check(o,r,lang('对齐项已失效，请重新选择','The aligned item is no longer available. Choose it again.'))
      const alignment=personal&&(!before||edits.includes('overrideTarget'))?{overrideTarget:r.overrideTarget??null}:{}
      // A new KR also says so when the alignment of its objective was removed here.
      if(personal&&(!sameTarget(before?.objectiveTarget,o.target)||!before&&!sameTarget(aligned,o.target))){
        alignment.objectiveTarget=o.target??null
      }
      if(!master&&r.supports.some(id=>!byId(targetList,id)&&!before?.supports.includes(id)))check(o,r,lang('对齐目标已变更，请重新选择','The aligned KR has changed. Choose it again.'))
      if(r.id){
        // Only what was edited here. Anything else may have been changed by a colleague in the meantime.
        const patch={id:r.id}
        if(edits.includes('group'))patch.group=group
        if(edits.includes('title'))patch.title=title
        if(edits.includes('criterion'))patch.criterion=criterion
        if(edits.includes('weight'))patch.weight=r.weight==null||r.weight===''?null:Number(r.weight)
        if(!master&&edits.includes('supports'))patch.supports=r.supports
        if(!personal&&owner!==before.owner)Object.assign(patch,{mode:owner?'person':'lead',owner})
        // v0.14.1 asks for the marker. A page that stays open keeps working if that version comes back.
        if(personal)Object.assign(patch,{personal:true},alignment)
        if(reported.has(r.id)&&rewords(before,{title,criterion})){
          patch.restated=r.restated??retargets(before,{title,criterion})
          if(patch.restated)changedStandards++
        }
        changes.push(patch);edited++
      }else{
        changes.push({...alignment,id:'K'+r.key,group,title,criterion,weight:r.weight==null||r.weight===''?null:Number(r.weight),master,personal,home:unit,team:master?r.team||'eng':unit,
          awaiting:master&&!r.team,mode:owner?'person':'lead',owner,editors:[],supports:master?[]:r.supports,lines:[]})
        created++
      }
    }
  }
  function locate(first){
    setWarning(first.reason)
    focus(first.group)
    requestAnimationFrame(()=>document.getElementById(first.row||first.group)?.scrollIntoView({block:'center'}))
  }
  async function publish(attempt=0){
    if(draftReplaced(key)!==opened)return restart()
    if(issues.length)return locate(issues[0])
    if(!changes.length){notify(lang('没有需要发布的变更','Nothing to publish'));return}
    if(!confirming&&!attempt){confirm(true);window.scrollTo(0,0);return}
    setPublishing(true)
    let draft
    try{draft=await publishDraft(scopeKey,unit,month)}catch(e){notify(e.message,true);setPublishing(false);return}
    const ok=await ctx.change({draft,action:personal?'personal':'plan',unit,changes,label:(personal?'个人':scope)+' 发布 '+periodLabel+' 计划 · 新增 '+created+' 条，修改 '+edited+' 条'+(staged?'，共用或承接 '+staged+' 条':'')})
    setPublishing(false)
    if(ok.stale)return attempt<3?setAgain({from:db.rev,attempt:attempt+1}):notify(lang('计划更新频繁，请稍后再发布。草稿已保留。','The plan keeps changing. Your draft is kept, publish it again shortly.'),true)
    if(ok){

      leavePlanner()
      if(!personal)ctx.go(master?'master':'team',master?{org:''}:{team:unit})
    }
  }
  // Someone else published first. With their version loaded, publish again unless it touches the same KRs.
  function resume(){
    setAgain(null)
    if(draftReplaced(key)!==opened)return restart()
    if(issues.length)notify(lang('其他人刚更新了计划，请核对标出的内容后再发布','Someone else just updated the plan. Check the marked rows, then publish.'),true)
    publish(again.attempt)
  }
  const conflict=status==='conflict'&&draftConflict(key)
  function keepDraft(keepMine){
    if(keepMine)saveDraft(scopeKey,unit,month,{month,groups,base})
    settleDraft(key,keepMine)
    if(!keepMine)ctx.setPlanning({...planning,reset:(planning.reset||0)+1})
  }

  const enrolled=personal?memberUnits:[]

  const title=personal?lang('个人 OKR','Personal OKRs'):master?lang('工程总表','Engineering OKRs'):team?.name+' OKR'
  const canAdd=!!team&&editable
  const stagedIds=groups.flatMap(o=>o.rows.filter(r=>r.stage).map(r=>r.id))
  const allFolded=groups.every(o=>collapsed.includes(o.key))
  return <section data-planner className={styles.editor}>
    {superseded?<AfterReload run={restart}/>:again&&db.rev!==again.from&&<AfterReload run={resume}/>}
    <header className={styles.toolbar}>
      <div className="flex flex-wrap items-center gap-3"><button className={btn} onClick={back}><ArrowLeft size={15}/>{lang('返回','Back')}</button>
        <h1 className="text-xl font-semibold text-slate-950">{title}</h1>
        <span className="text-sm text-slate-500">{ctx.periodLabel} · {numO} {lang('个目标',numO===1?'objective':'objectives')} · {count} {ctx.english&&count!==1?'KRs':'KR'} · {lang('生效月份','Effective')} {ctx.monthLabel(month)}</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span role="status" className={unsaved?"text-sm text-red-700":"text-sm text-slate-500"}>{publishing||again?lang('正在发布','Publishing…'):{pending:lang('正在保存','Saving…'),saving:lang('正在保存','Saving…'),
          conflict:lang('草稿有冲突','Draft conflict'),signin:lang('登录已过期，内容还在本页','Signed out, text kept on this page'),failed:lang('草稿未保存','Draft not saved')}[status]||
          (unsaved?lang('网络中断，内容还在本页，恢复后自动保存','Offline. Saves when the connection is back'):dirty?lang('草稿已自动保存','Draft saved'):lang('季度制定','Planning'))}</span>
        {!importing&&canAdd&&<>
          {dirty&&issues.length>0&&<button className="text-sm font-medium text-amber-800 hover:underline" onClick={()=>locate(issues[0])}>{lang('待核对','Review')} {issues.length}</button>}
          <button className={btn} onClick={()=>{showImport(true);confirm(false);window.scrollTo(0,0)}}><Upload size={15}/>{lang('批量导入','Import')}</button>
          <button className={btn} onClick={addGroup}><Plus size={16}/>{lang('添加目标','Add objective')}</button>
          <button className={primary} disabled={!dirty||confirming||publishing} onClick={()=>publish()}>{lang('发布计划','Publish plan')}</button>
        </>}
      </div>
    </header>
    <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-slate-600">
      <span>{ctx.english?(personal?'Align each objective with your team first. The master, other teams and colleagues are available too. Its KRs follow by default unless overridden.':master?'Select the lead team and optionally a member. Teams align after publication.':'Use the shared result for the same delivery, or link an independent result.'):personal?'优先对齐本组的 O 或 KR，也可以对齐工程总表、其他团队或同事的 KR。下方 KR 默认跟随目标，也可以单独设置。':
        master?'选择主责团队后默认由该组 TL 负责，可改选组员。发布后，团队在「团队 OKR」中承接或对齐。':'可独立制定，也可关联已有结果。同一项交付直接从总表承接，不用重填。'}</span>
      {personal&&enrolled.length>1&&<label>{lang('所属团队','Team')} <select aria-label={lang('所属团队','Team')} className={btn} value={unit} onChange={e=>ctx.setPlanning({...planning,unit:e.target.value})}>
        <option value="" disabled>{lang('选择团队','Choose team')}</option>{enrolled.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>}
      {canAdd&&!importing&&<div className="flex items-center gap-4">
        {!master&&!personal&&<button className={action} onClick={()=>ctx.open('pick','',{unit,stage,staged:stagedIds})}>{lang('从总表承接','From master')}</button>}
        {groups.length>1&&<button onClick={()=>setCollapsed(allFolded?[]:groups.map(o=>o.key))}>{allFolded?lang('全部展开','Expand all'):lang('全部折叠','Collapse all')}</button>}
      </div>}
    </div>
    {conflict&&<div role="alert" className={styles.review}>
      <div><h2>{conflict.author&&conflict.author!==actor?lang(conflict.author+' 更新了这份草稿',conflict.author+' changed this draft'):lang('这份草稿在另一个窗口里改过','This draft was changed in another window')}</h2>
        <p>{lang('两边内容不同，请选择保留哪一份。另一份将被替换。','The two versions differ. Choose the one to keep. The other will be replaced.')}</p></div>
      <div className="flex flex-wrap gap-2"><button className={btn} onClick={()=>keepDraft(false)}>{lang('改用最新草稿','Use their version')}</button>
        <button className={primary} onClick={()=>keepDraft(true)}>{lang('保留本页内容','Keep this page')}</button></div>
    </div>}
    {status==='signin'&&<p role="alert" className="text-sm text-red-700">{lang('登录已过期。请在新标签页打开本站登录，再回到这里，草稿会自动保存。','Your sign-in expired. Sign in on a new tab of this site, then return here. The draft saves itself.')}</p>}
    {!canAdd?<p className="rounded-lg border border-border bg-white p-6">{unit?lang('当前没有编辑此计划的权限，请返回查看。','You cannot edit this plan. Go back to view it.'):lang('请先选择目标所属团队。','Choose a team first.')}</p>:
    importing?<PlannerImport ctx={{...ctx,planPersonal:personal,planUnit:unit,planGroups:groups}} onAppend={append} onCancel={()=>showImport(false)}/>:
    <>
      {confirming&&<div role="dialog" aria-label={lang('确认发布季度计划','Confirm publishing the quarter plan')} className={styles.review}>
        <div><h2>{lang('发布到','Publish to')} {ctx.periodLabel} · {scope}</h2>
          {ctx.english?<p>{created} new, {edited} changed, effective {ctx.monthLabel(month)}. {personal?'Only your own plan changes.':'Other results and previous updates are kept.'}</p>:<p>新增 {created} 条，修改 {edited} 条，从 {ctx.monthLabel(month)}起生效。{personal?'只更新本人计划。':'其他结果和已有月报保留。'}</p>}
          {groups.flatMap(o=>o.rows.filter(r=>r.stage).map(r=><p key={r.key}>{r.stage.candidate===false?lang('确认独立支持','Supports'):lang('确认承接或共用','Claims or shares')} · {ctx.tr(r.title)} · {teamName(r.team)} / {r.owner||byId(teams,r.team)?.lead}</p>))}
          {!!changedStandards&&<p>{ctx.english?(changedStandards===1?'1 title or criteria change. ':changedStandards+' title or criteria changes. ')+'KRs with earlier updates need a review.':'有 '+changedStandards+' 条标题或验收标准变更，有旧进展的条目需重新复核。'}</p>}
          {master&&changes.some(r=>r.awaiting)&&<p>{ctx.english?'Unassigned: ':'其中 '}{changes.filter(r=>r.awaiting).length}{ctx.english?' · Team leads can claim them from the master.':' 条暂未指定团队，可由 TL 从总表承接。'}</p>}</div>
        <div className="flex flex-wrap gap-2"><button className={btn} onClick={()=>confirm(false)}>{lang('继续编辑','Continue editing')}</button><button className={primary} disabled={publishing||!!again} onClick={()=>publish()}><Check size={15}/>{lang('确认发布','Confirm publish')}</button></div>
      </div>}
      {warning&&<div role="alert" className="text-sm text-red-700">{warning}</div>}
      {groups.map((o,i)=>{
        const folded=collapsed.includes(o.key)
        const fixed=o.rows.some(shared)
        const problems=issues.filter(x=>x.group===o.key)
        return <section key={o.key} id={o.key} className={styles.card}>
          <div className={styles.heading}>
            <button className="okr-code" onClick={()=>toggle(o.key)} aria-label={lang((folded?'展开':'折叠')+'目标 '+(i+1),(folded?'Expand':'Collapse')+' objective '+(i+1))}>O{i+1}</button>
            {folded?<button className="text-left font-semibold" onClick={()=>toggle(o.key)}>{o.title?ctx.tr(o.title):lang('未填写目标','No objective yet')}</button>:
              <input className={input+' font-semibold'} list="objectives" aria-label={lang('目标 O','Objective')} placeholder={master||personal?lang('本季度要实现什么目标？','What do you want to achieve?'):lang('团队目标（可选，留空归入团队其他成果）','Team objective (optional, blank goes to other team results)')} value={fixed?ctx.tr(o.title):o.title}
                readOnly={fixed} title={fixed?lang('共用目标沿用原名称，可另建本组目标','A shared objective keeps its name. You can add a separate team objective.'):lang('目标 O','Objective')} onChange={e=>modify(i,{title:e.target.value})}/>}
            <small className="whitespace-nowrap text-slate-500">{o.rows.length} {ctx.english&&o.rows.length!==1?'KRs':'KR'}</small>
            {dirty&&problems.length>0&&<button className="shrink-0 text-xs text-amber-800" onClick={()=>locate(problems[0])}>{lang('待核对','Review')} {problems.length}</button>}
            {!o.rows.some(r=>r.id)&&groups.length>1&&<button className="text-slate-500" aria-label={lang('移除未发布目标 '+(i+1),'Remove unpublished objective '+(i+1))} onClick={()=>{
              if((!o.title&&!o.rows.some(r=>r.title))||window.confirm(lang('移除这组未发布的草稿？','Remove this unpublished objective and its KRs?')))persist(groups.filter(x=>x!==o))
            }}><X size={16}/></button>}
            <button className="text-slate-500" aria-label={folded?lang('展开','Expand'):lang('收起','Collapse')} aria-expanded={!folded} onClick={()=>toggle(o.key)}><ChevronDown className={folded?'rotate-180':''} size={17}/></button>
          </div>
          {!folded&&<>
            {notes.has(o.key)&&<p className="text-xs text-slate-500">{notes.get(o.key)}</p>}
            {personal&&<PersonalAlignment team={team} teams={teams} groups={options} rows={rows} english={ctx.english} tr={ctx.tr} parent={o.target}
              expanded={lookup===o.key} toggle={show=>setLookup(show?o.key:'')}
              choose={target=>modify(i,{target})}/>}
            {!!o.rows.length&&<div className={styles.labels} data-master={master} data-personal={personal}>
              <span>{lang('关键结果','Key results')}</span>{master&&<span>{lang('主责团队','Lead team')}</span>}{!personal&&<span>{lang('负责人','Owner')}</span>}{!master&&<span>{lang('对齐','Align')}</span>}
            </div>}
            {o.rows.map((r,j)=>{
              const change=patch=>changeRow(i,j,patch)
              const locked=readOnly(r)
              const hint=hints.get(r.key)
              const issue=problems.find(x=>x.row===r.key)
              const g=byId(ctx.all,r.id)
              const lead=byId(teams,r.team)?.lead
              const members=teamMembers(ctx,r.team)
              const outside=r.owner&&!members.includes(r.owner)
              const links=targetList.filter(x=>x.id!==r.id&&!r.supports.includes(x.id)&&[x.title,x.group,x.owner,teamName(x.team),ctx.tr(x.title),ctx.tr(x.group||'')].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
              const ownTarget=personal&&targetList.find(x=>resolveAlignment(r,o.target).supports.includes(x.id)&&x.owner===actor)
              return <div data-plan-row key={r.key} data-invalid={dirty&&!!issue} className={styles.result}>
                <div className={styles.line} data-master={master} data-personal={personal}>
                  <div className="flex min-w-0 items-start gap-2">
                    <span className="shrink-0 whitespace-nowrap pt-2 text-xs font-medium text-slate-500">KR{j+1}</span>
                    <div className="min-w-0 flex-1">
                      {locked?<button id={r.key} className="pt-2 text-left text-sm font-medium text-blue-700" onClick={()=>ctx.openGoal(r.id)}>{ctx.tr(r.title)} · {g?.terminated?lang('已终止','Stopped'):leaving(r)?lang('将转给 ','Going to ')+(personal?g.latestOwner:teamName(g.latestTeam)):r.stage?(r.stage.candidate===false?lang('独立支持待发布','Independent draft'):lang('共用待发布','Shared draft')):lang('共用','Shared')}</button>:
                        <textarea rows={1} className={input} id={r.key} aria-label={lang('关键结果 KR','Key result')} placeholder={lang('写清交付结果、数量和期限','Result, target and deadline')} value={r.title} onChange={e=>change({title:e.target.value})}/>}
                      {locked?<p className="mt-1 text-xs text-slate-500">{r.criterion?ctx.tr(r.criterion):lang('沿用原验收标准','Original criteria')}</p>:
                        <details className={styles.criterion} data-empty={!r.criterion}>
                          <summary title={ctx.tr(r.criterion)}>{r.weight!==''&&r.weight!=null?lang('权重 ','Weight ')+r.weight+'% · ':''}{r.criterion?lang('验收标准 · ','Criteria · ')+ctx.tr(r.criterion):lang('标准与权重','Criteria & weight')}</summary>
                          <textarea rows={1} className={input} aria-label={lang('验收标准','Acceptance criteria')} placeholder={lang('KR 已写清时留空','Optional if already clear')} value={r.criterion} onChange={e=>change({criterion:e.target.value})}/>
                          <label className="flex items-center gap-2 text-xs">{lang('权重','Weight')} %<input className={input} type="number" min="0" max="100" step="0.1" aria-label={lang('KR 权重','KR weight')} value={r.weight??''} placeholder={lang('默认等权','Equal by default')} onChange={e=>change({weight:e.target.value})}/></label>
                        </details>}
                    </div>
                  </div>
                  {master&&(r.id?<span className="pt-2">{teamName(r.team)}</span>:<select aria-label={lang('主责团队','Lead team')} className={input} value={r.team} onChange={e=>change({team:e.target.value,owner:''})}>
                    <option value="">{lang('待团队承接','Unassigned')}</option>{teams.filter(t=>!t.virtual).map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>)}
                  {!personal&&(!canAssign(r)?<button className="pt-2 text-left text-slate-600" title={lang('查看责任与交接','View ownership and handover')} onClick={()=>ctx.openGoal(r.id)}>{r.stage?r.owner||lead:g?.owner}</button>:
                    <select aria-label={lang('指定负责人','Assign an owner')} className={input} disabled={!lead} value={outside?'invalid':r.owner}
                      aria-invalid={!!outside&&!r.id} onChange={e=>{
                        const owner=e.target.value
                        change(r.stage?{owner,stage:{...r.stage,owner:owner||lead,mode:owner?'person':'lead'}}:{owner})
                      }}>
                      {outside&&<option value="invalid" disabled>{r.id?r.owner+lang('（原负责人）',' (former owner)'):lang('请重选本组成员','Choose a team member')}</option>}
                      <option value="">{lead?lead+lang('（TL）',' (team lead)'):lang('待团队承接','Unassigned')}</option>
                      {members.filter(p=>p!==lead).map(p=><option value={p} key={p}>{p}</option>)}
                      {r.owner===lead&&<option value={lead} disabled>{lead}{lang('（已指定）',' (assigned)')}</option>}
                    </select>)}
                  <div className="flex items-center justify-between gap-2 py-2">
                    {personal&&!locked?<PersonalAlignment team={team} teams={teams} groups={options} rows={rows} english={ctx.english} tr={ctx.tr} parent={o.target} row={r}
                      expanded={lookup===r.key} toggle={show=>setLookup(show?r.key:'')}
                      choose={overrideTarget=>change({overrideTarget,supports:[]})}/>:!master&&(!locked?<button className={action} onClick={()=>{setLookup(lookup===r.key?'':r.key);search('')}}><Link2 size={14}/>{lang('对齐','Align')}{r.supports.length||''}</button>:<span className="text-slate-500">{r.stage?lang('待发布','Draft'):stopped(r)?'':lang('已共用','Shared')}</span>)}
                    {(!r.id||r.stage)&&<button aria-label={lang('移除 KR '+(j+1),'Remove KR '+(j+1))} className="text-slate-500" onClick={()=>{
                      const nextRows=o.rows.filter(k=>k!==r)
                      if(r.stage&&!nextRows.length)persist(groups.length>1?groups.filter(k=>k!==o):[freshGroup()])
                      else modify(i,{rows:nextRows})
                    }}><X size={16}/></button>}
                  </div>
                </div>
                {r.id&&reported.has(r.id)&&!locked&&byId(base,r.id)&&rewords(byId(base,r.id),r)&&<label className="mt-1 flex items-center gap-2 text-xs text-slate-600">
                  <input type="checkbox" checked={r.restated??retargets(byId(base,r.id),r)} onChange={e=>change({restated:e.target.checked})}/>
                  {lang('验收标准有实质变化，已填进展需要复核','The target itself changed. Submitted progress needs a review')}</label>}
                {dirty&&issue&&!hint?.refused&&<p className="mt-1 text-xs text-amber-800">{issue.reason}</p>}
                {dirty&&stopped(r)&&!!byId(base,r.id)&&ownEdits(r,byId(base,r.id).group,byId(base,r.id)).length>0&&<p className="mt-1 text-xs text-amber-800">{lang('这条 KR 已终止，草稿里对它的修改不会发布。','This KR was stopped. The changes to it in this draft are not published.')}</p>}
                {dirty&&issue?.clash&&<Clash ctx={ctx} clash={issue.clash} latest={published(byId(source,r.id),master)} settle={theirs=>settle(r,theirs)}/>}
                {dirty&&issue?.gone&&<button className={action+' mt-1'} onClick={()=>{
                  const nextRows=o.rows.filter(k=>k!==r), known=base.filter(b=>b.id!==r.id)
                  setBase(known);persist(nextRows.length||groups.length===1?groups.map(x=>x===o?{...o,rows:nextRows.length?nextRows:[fresh()]}:x):groups.filter(x=>x!==o),known)
                }}>{lang('移除此行','Remove this row')}</button>}
                {!master&&!personal&&r.supports.map(id=><span className="mr-3 inline-flex items-center gap-1 text-xs text-blue-700" key={id}>{lang('支持','Supports')} · {ctx.tr(byId(targetList,id)?.title||'')||lang('目标已变更','KR changed')}
                  {!locked&&<button aria-label={lang('取消对齐','Remove alignment')} onClick={()=>change({supports:r.supports.filter(x=>x!==id)})}><X size={13}/></button>}</span>)}
                {ownTarget&&!r.id&&<div className={styles.hint}><span>{lang('你已负责此团队 KR。若是同一项交付，直接更新原项即可。','You own this KR. Update it directly for the same deliverable.')}</span>
                  <button className={action} onClick={()=>ctx.open('quick',ownTarget.id)}>{lang('更新团队 KR','Update team KR')}</button></div>}
                {!master&&!personal&&lookup===r.key&&<div className={styles.links}>
                  <b>{personal?lang('对齐本组 KR','Align with a team KR'):lang('选择支持的结果','Choose a KR to support')} · {lang('可选','optional')}</b>
                  <input className={input} type="search" placeholder={lang('搜索目标、团队、负责人','Search objectives, teams or owners')} value={query} onChange={e=>search(e.target.value)}/>
                  {links.map(x=><button className={styles.option} key={x.id} onClick={()=>{change({supports:[...r.supports,x.id]});setLookup('')}}>
                    <span>{x.master?lang('总表 · ','Master · '):''}{teamName(x.team)} · {ctx.tr(x.title)}</span><Plus size={15}/></button>)}
                  {!links.length&&<p>{lang('暂无匹配项，允许不对齐。','No matches. Alignment is optional.')}</p>}
                </div>}
                {hint&&<div className={styles.hint}>
                  <span>{hint.refused||lang('与'+teamName(hint.similar.team)+'的「'+ctx.tr(hint.similar.title)+'」同名。同一项交付请用原来那条，不是同一件事可以照常发布。','“'+ctx.tr(hint.similar.title)+'” ('+teamName(hint.similar.team)+') has the same name. For the same delivery use that one. If it is something else, publish as usual.')}</span>
                  {needsTeam(hint.similar)&&!hint.similar.terminated&&!personal&&!master&&!r.id?
                    <button className={action} onClick={()=>ctx.open('claim',hint.similar.id,{unit,planRow:r,stage:patch=>stage(patch,r.key)})}>{lang('核对并承接','Check and claim')}</button>:
                    hint.similar.id&&<button className={action} onClick={()=>ctx.openGoal(hint.similar.id)}>{lang('查看已有结果','View existing KR')}</button>}
                </div>}
              </div>
            })}
            <button className={action+' mt-3'} onClick={()=>addRow(i)}><Plus size={16}/>{lang('添加 KR','Add KR')}</button>
          </>}
        </section>
      })}
      <datalist id="objectives">{clean(source.map(g=>groupName(g,master))).map(label=><option key={label} value={label}>{ctx.tr(label)}</option>)}</datalist>
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-slate-500">
        <button className={btn} onClick={addGroup}><Plus size={16}/>{lang('添加目标','Add objective')}</button>
        <span>{lang('仅发布后更新正式计划 · 生效月份','Only published changes take effect · From')} {ctx.monthLabel(month)}</span>
        {dirty&&!conflict&&<button className="text-slate-600 hover:underline" onClick={removeDraft}>{lang('放弃草稿','Discard draft')}</button>}
      </div>
    </>}
  </section>
}
