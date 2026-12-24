import Copy from './Copy'
import React,{useState} from 'react'
import {Search,Plus,X} from 'lucide-react'
import {byId,clean,needsTeam,retargets,rewords,teamMembers} from './model.mjs'
import {alignmentTargets,sameTarget} from './alignment.mjs'
import PersonalAlignment from './PersonalAlignment'

const other='团队其他成果'
const name=(ctx,id)=>byId(ctx.teams,id)?.name||'待确认'
// The same names on screen. Labels that are saved use the ones above.
const known=(ctx,text)=>ctx.english&&text==='待确认'?'TBD':text
const teamName=(ctx,id)=>known(ctx,name(ctx,id))
const leads=(ctx,id)=>ctx.manager||(id==='eng'?ctx.canPlan:byId(ctx.teams,id)?.lead===ctx.actor)
const owns=(ctx,g)=>ctx.manager||g.home==='eng'&&ctx.canPlan||g.home===g.team&&leads(ctx,g.home)
const norm=value=>(value||'').normalize('NFKC').replace(/[^。]*到岗后接手。/g,'').replace(/[\s，。、,；;]+/g,'').toLowerCase()
/** A goal copied as it is shown in the other language counts as the same goal. */
function sameness({source}){
  const plain=value=>norm(source(value))
  const equal=(a,b)=>!!plain(a)&&plain(a)===plain(b)
  return {plain,equal,similar:(a,b)=>equal(a.title,b.title)||equal(a.criterion,b.criterion),
    duplicate:(a,b)=>equal(a.title,b.title)&&plain(a.criterion)===plain(b.criterion)}
}
const matches=(ctx,g,q)=>[g.id,g.title,g.criterion,g.group,g.owner,g.sourceOwner,...[g.title,g.criterion,g.group].filter(Boolean).map(text=>ctx.tr(text))].join(' ').toLowerCase().includes(q.trim().toLowerCase())
const original=g=>g.sourceText?[g.sourceText]:[]
const shortId=g=>/^K[a-z0-9-]{8,}$/i.test(g.id)?'':g.id
const groups=rows=>clean(rows.filter(g=>g.master).map(g=>g.boardGroup||g.group))

function SearchBox({ctx,q,setQ}){
  const t=(zh,en)=>ctx.english?en:zh
  return <label className="search"><Search size={16}/><input type="search" placeholder={t('搜索编号、标题或验收条件','Search by ID, title or criteria')} aria-label={t('搜索 KR','Search KRs')} value={q} onChange={e=>setQ(e.target.value)}/></label>
}
function Footer({ctx,disabled,save,children}){
  return <div className="footer"><button className="btn" onClick={ctx.close}><Copy en="Cancel">取消</Copy></button>
    <button className="btn primary" disabled={disabled} onClick={save}>{children}</button></div>
}
function Person({ctx,unit,value,set}){
  const t=(zh,en)=>ctx.english?en:zh
  const team=byId(ctx.teams,unit)
  if(!team)return null
  return <label className="field"><Copy en="Owner">负责人</Copy>
    <select aria-label={t('指定负责人','Assign an owner')} value={value} onChange={e=>set(e.target.value)}>
      <option value="">{t('跟随 TL','Follows the team lead')} · {team.lead}</option>
      {teamMembers(ctx,unit).filter(person=>person!==team.lead).map(person=><option key={person} value={person}>{person}</option>)}
    </select>
  </label>
}
function Summary({ctx,g,label,exact}){
  const t=(zh,en)=>ctx.english?en:zh
  return <div className="box stack tight"><span className="eyebrow">{label}{shortId(g)&&' · '+shortId(g)}</span><h3>{ctx.tr(g.title)}</h3>
    {g.criterion&&<p>{ctx.tr(g.criterion)}</p>}{exact&&g.criterion&&ctx.tr(g.criterion)!==g.criterion&&<p className="muted">{t('原文','Original')} · {g.criterion}</p>}
    {g.report&&<p>{t('本月已更新','Updated this month')} · {ctx.tr(g.report.actual)}</p>}</div>
}
function Pick({ctx}){
  const {modal,rows,candidates,open}=ctx
  const t=(zh,en)=>ctx.english?en:zh
  const unit=modal.unit||ctx.team?.id
  const [q,setQ]=useState('')
  if(!unit||unit==='eng'||!leads(ctx,unit))return <p>{t('请先选择负责承接的团队。','Choose the team that will claim the KR first.')}</p>
  const list=rows.filter(g=>g.master&&!g.terminated&&matches(ctx,g,q)).sort((a,b)=>Number(b.suggest===unit&&needsTeam(b))-Number(a.suggest===unit&&needsTeam(a)))
  return <div className="stack"><p>{ctx.english?<>Choose a master KR for <b>{teamName(ctx,unit)}</b>. {modal.stage?'It goes into your draft and applies when you publish the plan.':'The master updates as soon as you claim it.'} If another team already leads a KR, you can link a KR of your own that supports it.</>:
    <>为 <b>{name(ctx,unit)}</b> 选择总表 KR。{modal.stage?'加入草稿后，发布计划时统一生效。':'确认承接后立即更新总表。'}已有其他团队主责时，可关联独立支持项。</>}</p>
    <SearchBox ctx={ctx} q={q} setQ={setQ}/>
    {list.map(g=>{
      const draft=candidates.find(r=>r.match===g.id&&r.home===unit)
      const supporting=rows.filter(r=>r.team===unit&&r.supports.includes(g.id))
      return <div className="option" key={g.id}>
        <div><b>{ctx.tr(g.title)}</b><p>{needsTeam(g)?(g.suggest?t('建议 '+name(ctx,g.suggest)+' 承接','Suggested team: '+teamName(ctx,g.suggest)):t('待承接','Unassigned')):teamName(ctx,g.team)+' · '+g.owner}
          {needsTeam(g)&&g.sourceOwner&&t(' · 原负责人 ',' · Original owner: ')+known(ctx,g.sourceOwner)}</p>
          {supporting.map(r=><button className="link" key={r.id} onClick={()=>open('detail',r.id)}>{t('已支持','Supported by')} · {ctx.tr(r.title)}</button>)}</div>
        {modal.staged?.includes(g.id)?<span className="muted">{t('已加入草稿','Added to draft')}</span>:
          draft||needsTeam(g)?<button className="btn small primary" onClick={()=>open('claim',g.id,{unit,draft:draft?.id,stage:modal.stage})}>{draft?t('核对草案','Review draft'):t('承接','Claim')}</button>:
          g.team===unit?<button className="link" onClick={()=>open('detail',g.id)}>{t('本组已承接','Claimed by this team')}</button>:
          <button className="btn small" onClick={()=>open('new','',{unit,support:g.id,stage:modal.stage})}>{t('关联支持项','Link a supporting KR')}</button>}
      </div>
    })}
    {!list.length&&<p>{t('没有匹配的总表 KR。无需对齐时，可直接新增团队 OKR。','No matching master KR. If it does not need to align, add a team OKR directly.')}</p>}
  </div>
}

function Claim({ctx,g}){
  const {modal,teams,canPlan:manager}=ctx
  const t=(zh,en)=>ctx.english?en:zh
  // The CTO and the VPs can also keep a master KR themselves.
  const options=[...teams.filter(t=>t.id!=='eng'&&(ctx.canPlan||leads(ctx,t.id))),...(ctx.canPlan&&g.master?teams.filter(t=>t.id==='eng'):[])]
  const proposed=modal.unit||g.suggest
  const [unit,setUnit]=useState(byId(options,proposed)?.id||(!manager&&options.length===1?options[0].id:''))
  if(!options.length)return <p>{t('请由该团队负责人核对。','Ask the lead of this team to review it.')}</p>
  return <div className="stack">
    <Summary ctx={ctx} g={g} exact label={g.master?t('Engineering 总表','Engineering master'):teamName(ctx,g.team)}/>
    {(manager||options.length>1)&&needsTeam(g)&&!modal.draft&&!modal.stage?<label className="field"><Copy en="Receiving team">承接团队</Copy><select aria-label={t('承接团队','Receiving team')} value={unit} onChange={e=>setUnit(e.target.value)}>
      <option value="">{t('选择团队','Choose a team')}</option>{options.map(o=><option key={o.id} value={o.id}>{o.id==='eng'?t('Engineering · 由 CTO/VP 直接负责','Engineering · Led by the CTO or a VP'):o.name}</option>)}</select></label>:<b>{t('核对团队','Reviewing for')} · {teamName(ctx,unit)}</b>}
    {byId(options,unit)&&<Compare key={unit} ctx={ctx} g={g} unit={unit}/>}
  </div>
}
function Compare({ctx,g,unit}){
  const {candidates,rows,month,modal}=ctx
  const {plain,equal,similar,duplicate}=sameness(ctx)
  const t=(zh,en)=>ctx.english?en:zh
  const draft=candidates.find(r=>r.home===unit&&r.match===g.id&&(!modal.draft||r.id===modal.draft))
  const outside=candidates.filter(r=>r.match===g.id&&r.home!==unit)
  const related=rows.filter(r=>r.id!==g.id&&r.team===unit&&(r.match===g.id||r.supports.includes(g.id)||similar(r,g)))
  const [distinct,setDistinct]=useState(false)
  const [checked,setChecked]=useState(false)
  const [criterion,setCriterion]=useState('')
  const members=teamMembers(ctx,unit)
  const stagedOwner=(modal.planRow?.team===unit&&modal.planRow.owner)||g.sourceOwner
  const [owner,setOwner]=useState(members.includes(stagedOwner)&&stagedOwner!==byId(ctx.teams,unit).lead?stagedOwner:'')
  const pending=needsTeam(g)
  const mode=owner?'person':'lead'
  const selected=owner||byId(ctx.teams,unit).lead
  const conflict=related.find(r=>duplicate(r,distinct?{...draft,criterion}:g))
  const invalid=(pending||distinct)&&!members.includes(selected)||(distinct
    ? !plain(criterion)||equal(criterion,g.criterion)||equal(criterion,draft?.criterion)
    : !!(draft||related.length)&&!checked)
  if(!draft&&(!pending||modal.draft))return <p>{t('当前无需核对。已有主责的结果请通过交接调整。','Nothing to review right now. If a KR already has a lead team, hand it over to change that.')}</p>
  async function confirm(){
    if(invalid||conflict)return
    const changes=distinct?[{id:draft.id,candidate:false,team:unit,mode,owner:selected,criterion:criterion.trim(),supports:clean([...draft.supports,g.id])}]:
      [{id:g.id,...(pending?{team:unit,owner:selected,mode,suggest:unit,awaiting:false}:{}),
        ...(draft?{sharedFrom:draft.id,lines:clean([...g.lines,...draft.lines])}:{})}]
    const action=distinct?'独立支持':pending?'承接':'确认共用'
    if(modal.stage)return modal.stage(changes[0])
    if(await ctx.change({action:'claim',unit,label:name(ctx,unit)+' '+action+' '+g.title,changes})){
      if(modal.claimed)modal.claimed()
      else if(!ctx.planning)unit==='eng'?ctx.go('master'):ctx.go('team',{team:unit})
    }
  }
  return <>
    <p className="hint">{modal.stage?t('本次只加入草稿，发布计划后生效。','This only goes into your draft. It applies once you publish the plan.'):t('确认后立即生效，同步更新团队和总表。','This applies as soon as you confirm, for both the team and the master.')}</p>
    {pending&&g.sourceOwner&&<p>{ctx.english?<>Original owner in the master: {known(ctx,g.sourceOwner)}. Please confirm that {selected} from this team will file the updates. The team and the master share the same progress.</>:<>总表原负责人 · {g.sourceOwner}。请确认由本组的 {selected} 填报，团队和总表共用同一条进展。</>}</p>}
    {modal.planRow&&<p>{ctx.english?<>Owner in the draft: {modal.planRow.owner||'follows the team lead'}. Original owner in the master: {known(ctx,g.sourceOwner||(pending&&g.mode==='lead'?'待确认':g.owner))}. A shared KR keeps the acceptance criteria of the master.</>:
      <>草稿负责人 · {modal.planRow.owner||'跟随 TL'}　总表原负责人 · {g.sourceOwner||(pending&&g.mode==='lead'?'待确认':g.owner)}。共用时沿用总表的验收标准。</>}</p>}
    {outside.map(r=><p className="hint" key={r.id}>{ctx.english?<>The draft “{ctx.tr(r.title)}” from {teamName(ctx,r.home)} stays as it is. That team has to review it separately.</>:<>{name(ctx,r.home)} 的「{ctx.tr(r.title)}」草案仍将保留，需由原团队另行核对。</>}</p>)}
    {draft&&<><Summary ctx={ctx} g={draft} exact label={t('团队草案','Team draft')}/>
      <div className="choices">
        <label><input type="radio" name="claim" checked={!distinct} onChange={()=>{setDistinct(false);setChecked(false)}}/>{t('同一项结果，共用总表 KR','Same result, share the master KR')}</label>
        <label><input type="radio" name="claim" checked={distinct} onChange={()=>setDistinct(true)}/>{t('独立验收，保留团队 KR 并关联支持','Accepted separately, keep the team KR and link it as support')}</label>
      </div></>}
    {related.map(r=><div key={r.id}><Summary ctx={ctx} g={r} exact label={r.supports.includes(g.id)?t('已有独立支持项','Existing supporting KR'):t('本组相似结果','Similar KR in this team')}/>
      <button className="link" onClick={()=>ctx.open('detail',r.id)}>{t('查看已有结果','View existing KR')}</button></div>)}
    {(pending||distinct)&&<Person ctx={ctx} unit={unit} value={owner} set={setOwner}/>}
    {pending&&!distinct&&g.mode==='person'&&g.owner&&g.owner!==selected&&<p className="hint">{ctx.english?<>The assigned owner was {g.owner}. Once you claim this KR, {selected} updates it.</>:<>原指定负责人为 {g.owner}，确认承接后由 {selected} 更新。</>}</p>}
    {distinct?<><label className="field">{t('本组独立验收标准','Separate acceptance criteria for this team')}<textarea rows="3" value={criterion} onChange={e=>setCriterion(e.target.value)} placeholder={t('明确本组单独验收的范围、门槛或交付物','The scope, threshold or deliverable this team is accepted on')}/></label>
      <p className="hint">{ctx.english?<>The original text stays. {selected} updates “{ctx.tr(draft.title)}” separately. {pending?'The master KR stays unassigned.':'The lead team does not change.'} The acceptance criteria must be different.</>:
        <>保留原文，{selected} 单独更新「{ctx.tr(draft.title)}」。{pending?'总表仍待承接。':'原主责不变。'}不能沿用相同的验收条件。</>}</p></>:
      <><p className="hint">{ctx.english?[pending?'From '+ctx.monthLabel(month)+', '+(selected||'the selected owner')+' updates it.':teamName(ctx,g.team)+' · '+g.owner+' still leads this KR. Who delivers it does not change.',
        draft&&'Both original texts are kept, with only one update to file.',related.length>0&&'Existing separate KRs stay and still need their own updates.'].filter(Boolean).join(' '):
        <>{pending?'从 '+ctx.monthLabel(month)+'起由 '+(selected||'所选负责人')+' 更新。':'仍由 '+name(ctx,g.team)+' · '+g.owner+' 主责，不改变交付责任。'}{draft?'两份原文保留，只填一次。':''}{related.length>0?'已有独立结果保留，仍需分别更新。':''}</>}</p>
        {!!(draft||related.length)&&<label className="row"><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/>{t('已核对两边的验收范围、目标和截止时间','I checked the scope, target and deadline on both sides')}{related.length>0?t('，已有独立项确需分别更新',', and the existing KRs do need separate updates'):''}</label>}
      </>}
    {!!original(g).length&&<details><summary>{t('对照英文原文','Compare with the English original')}</summary>{original(g).map((v,i)=><p key={i}>{v}</p>)}{draft&&<><h3>{t('团队原文','Team original')}</h3>{original(draft).map((v,i)=><p key={i}>{v}</p>)}</>}</details>}
    {conflict&&<p className="warning-line">{ctx.english?<>Duplicates “{ctx.tr(conflict.title)}”. Review it and make the acceptance criteria different. Existing progress is not merged.</>:<>与「{ctx.tr(conflict.title)}」重复。请先核对并区分验收条件，既有进展不会被合并。</>}</p>}
    <Footer ctx={ctx} disabled={invalid||!!conflict} save={confirm}>
      <span>{distinct?t('确认独立关联','Link as support'):pending?t('确认承接','Claim'):t('确认共用','Share KR')}</span>
      <span aria-hidden="true"> · {modal.stage?t('加入草稿','Add to draft'):t('立即生效','Applies now')}</span>
    </Footer>
  </>
}

function Placement({ctx,g}){
  const {teams,month,modal,open}=ctx
  const t=(zh,en)=>ctx.english?en:zh
  const assigning=modal.kind==='assign'&&g.team==='pending'
  const native=g.home==='eng'
  const [unit,setUnit]=useState(assigning?'':g.team)
  const [person,setPerson]=useState('')
  if(!assigning&&!g.master)return <p>{t('请在所属团队维护该结果。','Edit this KR in its own team.')}</p>
  if(!ctx.canPlan)return <p>{t('请由总表维护人调整展示范围。','Only the people who maintain the master can change what it shows.')}</p>
  if(native&&unit==='eng')return <div className="stack">
    <Summary ctx={ctx} g={g} label={t('Engineering 总表','Engineering master')}/>
    <p>{t('下放前需明确接收团队。交接完成后，可移出总表并保留团队的月报。','Choose the receiving team before you move this KR. Once it is handed over, you can remove it from the master and the team keeps its monthly updates.')}</p>
    <button className="btn primary" onClick={()=>needsTeam(g)?open('claim',g.id):ctx.transfer(g.id)}>{needsTeam(g)?t('选择承接团队','Choose receiving team'):t('交接负责人','Hand over')}</button>
  </div>
  const label=assigning?'分配团队':native?'下放至团队':'移出总表'
  const owner=assigning?person||byId(teams,unit)?.lead:g.owner
  const invalid=!unit||assigning&&!teamMembers(ctx,unit).includes(owner)
  function save(){
    if(invalid)return
    const fields=assigning?{home:unit,team:unit,group:other,owner,mode:person?'person':'lead'}:
      native?{master:false,home:unit,group:other,boardGroup:g.boardGroup||g.group}:{master:false}
    if(modal.stage)return modal.stage({id:g.id,...fields})
    ctx.change({action:modal.kind,unit,label:g.title+' · '+label,changes:[{id:g.id,...fields}]})
  }
  return <div className="stack">
    <Summary ctx={ctx} g={g} label={teamName(ctx,g.home)}/>
    {assigning&&<label className="field"><Copy en="Receiving team">接收团队</Copy><select aria-label={t('接收团队','Receiving team')} value={unit} onChange={e=>{setUnit(e.target.value);setPerson('')}}>
      <option value="">{t('选择团队','Choose a team')}</option>{teams.filter(t=>t.id!=='eng').map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
    </select></label>}
    {assigning&&<Person ctx={ctx} unit={unit} value={person} set={setPerson}/>}
    {assigning&&g.mode==='person'&&g.owner&&<span className="muted">{t('原指定负责人','Previously assigned owner')} · {g.owner}</span>}
    <div className="box stack tight">
      <b>{teamName(ctx,unit)} · {owner||t('待确认','TBD')}</b>
      <p>{t('团队目标　','Team objective: ')}{native||assigning?t(other,'Other team results'):g.group&&ctx.tr(g.group)}</p>
      <p>{native?t('下放后由主责团队维护验收条件，原总表分组保留备查。','The lead team then maintains the acceptance criteria. The master objective is kept for reference.'):assigning?t('归入本组，从本月开始跟踪。','It joins this team and is tracked from this month.'):t('只调整总表展示，保留团队目标、主责和进展。','Only the master changes. The team objective, lead team and progress stay.')}</p>
    </div>
    <p className="hint">{modal.stage?t('加入草稿，发布后生效。','Goes into your draft and applies once published.'):t('从 '+ctx.monthLabel(month)+'起生效。','Applies from '+ctx.monthLabel(month)+'.')}{!assigning&&t('如需变更主责，请单独交接。',' To change the lead team, hand the KR over separately.')}</p>
    <Footer ctx={ctx} save={save} disabled={invalid}>{t('确认'+label,assigning?'Assign team':native?'Move to team':'Remove from master')}</Footer>
  </div>
}

function Write({ctx,g}){
  const {rows,teams,open,modal,actor,memberUnits,personalRows}=ctx
  const t=(zh,en)=>ctx.english?en:zh
  const personal=!!g?.personal||modal.kind==='personal'
  // Members plan their own OKRs in the planner. This form is how an administrator corrects someone else's.
  const behalf=!!g?.personal&&g.owner!==actor
  const available=memberUnits.length?memberUnits:teams.filter(t=>t.id!=='eng')
  const [unit,setUnit]=useState(g?.home||modal.unit||(personal?memberUnits[0]?.id:ctx.team?.id)||'')
  const master=unit==='eng'&&!personal
  const boardEdit=ctx.canPlan&&g?.master&&!master&&ctx.master
  const canAlign=!behalf&&(personal||(!master&&!g?.master))
  const [override,setOverride]=useState({target:g?.overrideTarget??null,supports:g?.directSupports??[]})
  const support=canAlign&&!personal&&byId(rows,modal.support)
  const [group,setGroup]=useState(boardEdit?g.boardGroup||g.group:g?.group||'')
  const blank=()=>({title:'',criterion:'',owner:'',destination:'',supports:[],checked:false})
  const [entries,setEntries]=useState([{...blank(),title:g?.title||'',criterion:g?.criterion||'',supports:g?.supports||(support?[support.id]:[])}])
  const [panel,setPanel]=useState('')
  const [q,setQ]=useState('')
  const update=(index,patch)=>setEntries(entries.map((r,i)=>i===index?{...r,checked:false,...patch}:r))
  const toggle=key=>{setPanel(key===panel?'':key);setQ('')}
  const teamGoals=rows.filter(x=>x.team===unit&&!needsTeam(x))
  const theirs=behalf?ctx.allPersonal.filter(x=>x.owner===g.owner):personalRows
  const existing=personal?theirs:teamGoals
  const groupOptions=master||boardEdit?groups(rows):clean(existing.filter(x=>x.home===unit).map(x=>x.group))
  const targets=canAlign?(personal?teamGoals:rows).filter(x=>x.id!==g?.id):[]
  const {equal,similar,duplicate}=sameness(ctx)
  const searchPool=teamGoals.filter(x=>x.id!==support?.id)
  if(!canAlign&&modal.support)return <p>{t('请从支持方团队关联此项。','Link this KR from the team that supports it.')}</p>
  if(personal ? !behalf||!ctx.manager : g ? !owns(ctx,g)&&!boardEdit : !leads(ctx,unit))return <p>{t('请由对应的负责人编辑。','Only the person responsible can edit this.')}</p>

  function option(x){
    const canLink=support&&!x.master&&x.team===unit&&owns(ctx,x)&&x.id!==support.id&&!x.supports.includes(support.id)&&!duplicate(x,support)
    const claim=!personal&&!master&&x.master&&needsTeam(x)&&!x.terminated&&!g
    const label=personal?t('查看已有结果','View existing KR'):!canAlign?t('查看已有项','View existing KR'):x.candidate?t('核对草案','Review draft'):claim?t('承接','Claim'):canLink?t('确认关联','Link'):t('查看已有项','View existing KR')
    function reuse(){
      if(personal||!canAlign)return open('detail',x.id)
      if(x.candidate)return open('claim',x.match,{unit:x.home,draft:x.id})
      if(claim)return open('claim',x.id,{unit,stage:modal.stage})
      if(canLink){
        const patch={id:x.id,supports:[...x.supports,support.id]}
        if(modal.stage)return modal.stage(patch)
        return ctx.change({action:'edit',unit,label:x.title+' 支持 '+support.title,changes:[patch]})
      }
      open('detail',x.id)
    }
    return <div className="option" key={x.id}><div><b>{ctx.tr(x.title)}</b><p>{x.personal?t('个人','Personal'):teamName(ctx,x.team)} · {x.owner}</p><p>{x.criterion&&ctx.tr(x.criterion)}</p></div>
      <button className="link" onClick={reuse}>{label}</button></div>
  }
  const checks=entries.map((v,i)=>{
    const same=entries.some((a,j)=>i!==j&&duplicate(a,v))
    const pool=personal?[...teamGoals,...theirs]:[...rows,...ctx.candidates]
    const similarRows=pool.filter(x=>x.id!==g?.id&&similar(v,x)&&(!g||!duplicate(g,v)))
    const exact=similarRows.some(x=>(duplicate(x,v)||!v.criterion.trim()&&equal(x.title,v.title))&&
      (personal||x.team===(v.destination||unit)||master&&x.master||master&&!v.destination||x.id===support?.id||x.master&&needsTeam(x)))
    const conflict=canAlign&&v.supports.some(id=>{
      const target=byId(rows,id)
      return target&&(duplicate(target,v)||!v.criterion.trim()&&equal(target.title,v.title))
    })
    const responsibleTeam=master?v.destination:unit
    const invalidOwner=!g&&!personal&&v.owner&&(!responsibleTeam||!teamMembers(ctx,responsibleTeam).includes(v.owner))
    return {same,similarRows,exact,conflict,invalid:!v.title.trim()||invalidOwner||same||exact||conflict||similarRows.length&&!v.checked||
      support&&(!v.criterion.trim()||equal(v.criterion,support.criterion))}
  })
  const invalid=!unit||(!group.trim()&&(master||boardEdit||personal))||checks.some(c=>c.invalid)
  function save(){
    if(invalid)return
    if(behalf){
      const {title,criterion,restated}=entries[0], name=group.trim()
      const patch={id:g.id,...(title.trim()!==g.title?{title:title.trim()}:{}),...(criterion.trim()!==(g.criterion||'')?{criterion:criterion.trim()}:{}),
        ...(restated===undefined?{}:{restated}),...(name!==g.group?{group:name}:{}),
        ...(!sameTarget(override.target,g.overrideTarget)||override.supports.length!==(g.directSupports??[]).length?{overrideTarget:override.target,supports:override.supports}:{})}
      // An objective has one name, so its other KRs follow.
      const others=name===g.group?[]:theirs.filter(x=>x.id!==g.id&&x.objectiveId===g.objectiveId&&x.home===g.home&&!x.terminated).map(x=>({id:x.id,group:name}))
      return ctx.change({action:'edit',unit,label:'修改 '+g.owner+' 的个人 OKR · '+title.trim(),changes:[patch,...others]})
    }
    const changes=entries.map((item,i)=>{
      const fields={title:item.title.trim(),criterion:item.criterion.trim(),...(canAlign||!g?{supports:item.supports}:{}),
        ...(boardEdit?{boardGroup:group.trim()}:{group:group.trim()||other})}
      if(g&&!personal)return {id:g.id,...fields,...(item.restated===undefined?{}:{restated:item.restated})}
      const owner=personal?actor:item.owner
      return {id:g?.id||'K'+Date.now().toString(36)+'-'+i,home:unit,team:item.destination||unit,awaiting:master&&!item.destination,
        mode:owner?'person':'lead',owner,editors:[],master,personal,lines:[],...fields}
    })
    const label=(g?'修改 ':'新增 ')+(personal?'个人':name(ctx,unit))+' OKR · '+(group.trim()||changes[0].title)
    if(modal.stage)return modal.stage(changes[0])
    ctx.change({action:personal?'personal':g?'edit':'new',unit,label,changes})
  }
  return <div className="stack">
    <div className="eyebrow">{ctx.periodLabel} · {personal?(behalf?g.owner:actor)+(unit?' / '+teamName(ctx,unit):''):teamName(ctx,unit)}{g?t(' · 从 '+ctx.monthLabel(ctx.month)+'起生效',' · Applies from '+ctx.monthLabel(ctx.month)):''}</div>
    {personal&&!g&&memberUnits.length!==1&&<label className="field"><Copy en="Team">所属团队</Copy><select value={unit} onChange={e=>{setUnit(e.target.value);setEntries(entries.map(v=>({...v,supports:[],checked:false})))}}>
      {!memberUnits.length&&<option value="">{t('请选择本季度所属团队','Choose your team for this quarter')}</option>}{available.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>}
    {!g&&<p className="hint">{master?t('写一个工程目标，把关键结果分给团队。指定团队后自动出现在团队页。','Write one Engineering objective and give its key results to teams. Once a KR has a team, it shows on the page of that team.'):
      personal?t('分给你的团队 KR 可在「我的行动」直接更新。只有独立成果才需创建个人 KR，不计入团队进度。','Update the team KRs assigned to you in My actions. Create a personal KR only for a separate result. It does not count towards team progress.'):
      t('可以直接创建团队目标，不必对齐总表。交付内容相同时，请从总表承接，只需更新一次。','You can create a team objective without aligning it to the master. If the deliverable is the same, claim the KR from the master so that it only needs one update.')}</p>}
    {support&&<Summary ctx={ctx} g={support} label={t('独立支持此项','Supports this KR separately')}/>}
    {!g&&!personal&&canAlign&&<button className="link" onClick={()=>toggle('reuse')}>{panel==='reuse'?t('收起已有结果','Hide existing KRs'):support?t('关联本组已有 KR','Link an existing team KR'):t('查找本组已有 KR','Find an existing team KR')}</button>}
    {panel==='reuse'&&<div className="box stack tight">
      <SearchBox ctx={ctx} q={q} setQ={setQ}/>{searchPool.filter(x=>matches(ctx,x,q)).map(option)}{!searchPool.some(x=>matches(ctx,x,q))&&<p>{t('未找到匹配项','No matches')}</p>}
    </div>}
    {boardEdit&&<p className="hint">{ctx.english?<>The team objective “{g.group&&ctx.tr(g.group)}” does not change. Edits to the title and acceptance criteria also show in the team.</>:<>团队原目标「{g.group&&ctx.tr(g.group)}」保持不变。修改标题和验收标准会同步到团队。</>}</p>}
    <label className="field">{master||boardEdit?t('总表目标 O','Master objective'):personal?t('个人目标 O','Personal objective'):t('团队目标 O（可选）','Team objective (optional)')}
      <input list="obj" value={group} placeholder={groupOptions.length?t('选择已有目标或输入新目标','Choose an objective or type a new one'):t('本季度要实现什么？','What should this quarter achieve?')} onChange={e=>setGroup(e.target.value)}/></label>
    {behalf&&group.trim()!==g.group&&<p className="hint">{t('目标改名会同步到这个目标下的其他 KR。','The other KRs under this objective get the new name too.')}</p>}
    <datalist id="obj">{groupOptions.map(o=><option key={o} value={o}>{ctx.tr(o)}</option>)}</datalist>
    {entries.map((item,i)=>{
      const {same,similarRows,exact,conflict}=checks[i]
      const review=g&&(item.title.trim()!==g.title||item.criterion.trim()!==g.criterion)
      const options=targets.filter(x=>!item.supports.includes(x.id)&&matches(ctx,x,q))
        .sort((a,b)=>Number(b.master)-Number(a.master))
      const designation=personal?t('对齐团队 KR','Align with a team KR'):t('对齐总表或其他团队 KR','Align with a KR in the master or another team')
      return <div key={i} className="stack border-t border-slate-200 pt-3">
        <div className="row justify-between"><b>{t('关键结果 KR','Key result')} {i+1}</b>
        {entries.length>1&&<button className="link" onClick={()=>{setEntries(entries.filter((_,j)=>j!==i));setPanel('')}}>{t('移除此行','Remove this KR')}</button>}</div>
        <input aria-label={t('关键结果 KR','Key result')+(i?' '+(i+1):'')} value={item.title} onChange={e=>update(i,{title:e.target.value})} placeholder={t('一句话写清结果、数量和期限','One sentence with the result, the number and the deadline')}/>
        <label className="field">{support?t('独立验收标准','Separate acceptance criteria'):t('验收标准','Acceptance criteria')}<textarea rows="2" value={item.criterion} onChange={e=>update(i,{criterion:e.target.value})}
          placeholder={support?t('说明和总表不同的验收条件','How this differs from the criteria in the master'):t('上面已写清时，无需重复填写','Leave blank if the key result already says it')}/></label>
        {review&&ctx.db.reports.some(r=>r.id===g.id)&&rewords(g,item)&&<label className="row"><input type="checkbox" checked={item.restated??retargets(g,item)} onChange={e=>update(i,{restated:e.target.checked})}/>
          <Copy en="The target itself changed. Submitted progress needs a review.">验收标准有实质变化，已填进展需要复核</Copy></label>}
        {behalf&&byId(teams,unit)&&<div className="field">{t('对齐','Aligned with')}<PersonalAlignment team={byId(teams,unit)} teams={teams} groups={alignmentTargets(rows,ctx.allPersonal,unit,g.owner)} rows={rows} english={ctx.english} tr={ctx.tr}
          parent={g.objectiveTarget} row={{overrideTarget:override.target,supports:override.supports}} expanded={panel==='align'} toggle={show=>setPanel(show?'align':'')} choose={target=>setOverride({target,supports:[]})}/></div>}
        {!g&&master&&<label className="field"><Copy en="Lead team">主责团队</Copy><select value={item.destination} onChange={e=>update(i,{destination:e.target.value,owner:''})}><option value="">{t('待团队承接','Unassigned')}</option>
          {teams.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>}
        {!g&&!personal&&<Person ctx={ctx} unit={master?item.destination:unit} value={item.owner} set={owner=>update(i,{owner})}/>}
        {same&&<p className="warning-line">{t('与本次填写的另一条 KR 重复。','Duplicates another KR you are adding here.')}</p>}
        {!!similarRows.length&&<div className="box stack tight"><b>{t('已有相似结果，优先复用','Similar KRs exist. Reuse one if you can')}</b>
          {similarRows.map(option)}
          {exact?<p className="warning-line">{t('已有相同结果，请使用原 KR 或明确不同的验收条件。','This KR already exists. Use it, or set different acceptance criteria here.')}</p>:
            <label className="row"><input type="checkbox" checked={item.checked} onChange={e=>update(i,{checked:e.target.checked})}/>{t('已确认需要分别验收','I confirm these need to be accepted separately')}</label>}
        </div>}
        {(conflict||support&&equal(item.criterion,support.criterion))&&<p className="warning-line">{t('独立支持需要不同的验收条件。','A KR that supports another needs different acceptance criteria.')}</p>}
        {canAlign&&item.supports.map(id=>id===support?.id?null:<button key={id} className="option" onClick={()=>update(i,{supports:item.supports.filter(l=>l!==id)})}>{t('支持','Supports')} · {byId(rows,id)&&ctx.tr(byId(rows,id).title)}<X size={14}/></button>)}
        {!!targets.length&&<button className="link" onClick={()=>toggle('links'+i)}>{panel==='links'+i?t('收起','Hide'):designation+t('（可选）',' (optional)')}</button>}
        {panel==='links'+i&&<div className="box stack tight"><SearchBox ctx={ctx} q={q} setQ={setQ}/>
          {options.map(x=><button className="option" key={x.id} onClick={()=>{update(i,{supports:[...item.supports,x.id]});toggle('links'+i)}}>
            <span>{x.master?t('总表 · ','Master · '):teamName(ctx,x.team)+' · '}{ctx.tr(x.title)}</span><Plus size={14}/></button>)}
          {!options.length&&<p>{t('未找到可关联的 KR','No KR to link')}</p>}
        </div>}
      </div>
    })}
    {!g&&!support&&<button className="btn" onClick={()=>{setEntries([...entries,blank()]);setPanel('')}}><Plus size={15}/>{t('再加一条 KR','Add another KR')}</button>}
    <Footer ctx={ctx} disabled={invalid} save={save}>{modal.stage?t('加入草稿','Add to draft'):g?t('保存修改','Save changes'):t('保存 OKR','Save OKR')}</Footer>
  </div>
}
export default function Relations({ctx,g}){
  const kind=ctx.modal.kind
  if(kind==='pick')return <Pick ctx={ctx}/>
  if(kind==='claim')return <Claim ctx={ctx} g={g}/>
  if(kind==='new'||kind==='personal'||kind==='edit')return <Write ctx={ctx} g={g}/>
  return <Placement ctx={ctx} g={g}/>
}
