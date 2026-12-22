import Copy from './Copy'
import React,{useState} from 'react'
import {Search,Plus,X} from 'lucide-react'
import {byId,clean,needsTeam,retargets,rewords,teamMembers} from './model.mjs'

const other='团队其他成果'
const name=(ctx,id)=>byId(ctx.teams,id)?.name||'待确认'
const leads=(ctx,id)=>ctx.manager||(id==='eng'?ctx.canPlan:byId(ctx.teams,id)?.lead===ctx.actor)
const owns=(ctx,g)=>ctx.manager||g.home==='eng'&&ctx.canPlan||g.home===g.team&&leads(ctx,g.home)
const norm=value=>(value||'').normalize('NFKC').replace(/[^。]*到岗后接手。/g,'').replace(/[\s，。、,；;]+/g,'').toLowerCase()
const equal=(a,b)=>!!norm(a)&&norm(a)===norm(b)
const similar=(a,b)=>equal(a.title,b.title)||equal(a.criterion,b.criterion)
const duplicate=(a,b)=>equal(a.title,b.title)&&norm(a.criterion)===norm(b.criterion)
const matches=(g,q)=>[g.id,g.title,g.criterion,g.group,g.owner,g.sourceOwner].join(' ').toLowerCase().includes(q.trim().toLowerCase())
const original=g=>g.sourceText?[g.sourceText]:[]
const shortId=g=>/^K[a-z0-9-]{8,}$/i.test(g.id)?'':g.id
const groups=rows=>clean(rows.filter(g=>g.master).map(g=>g.boardGroup||g.group))

function SearchBox({q,setQ}){
  return <label className="search"><Search size={16}/><input type="search" placeholder="搜索编号、标题或验收条件" aria-label="搜索 KR" value={q} onChange={e=>setQ(e.target.value)}/></label>
}
function Footer({ctx,disabled,save,children}){
  return <div className="footer"><button className="btn" onClick={ctx.close}><Copy en="Cancel">取消</Copy></button>
    <button className="btn primary" disabled={disabled} onClick={save}>{children}</button></div>
}
function Person({ctx,unit,value,set}){
  const team=byId(ctx.teams,unit)
  if(!team)return null
  return <label className="field"><Copy en="Owner">负责人</Copy>
    <select aria-label="指定负责人" value={value} onChange={e=>set(e.target.value)}>
      <option value="">跟随 TL · {team.lead}</option>
      {teamMembers(ctx,unit).filter(person=>person!==team.lead).map(person=><option key={person} value={person}>{person}</option>)}
    </select>
  </label>
}
function Summary({g,label}){
  return <div className="box stack tight"><span className="eyebrow">{label}{shortId(g)&&' · '+shortId(g)}</span><h3>{g.title}</h3>
    {g.criterion&&<p>{g.criterion}</p>}{g.report&&<p>本月已更新 · {g.report.actual}</p>}</div>
}
function Pick({ctx}){
  const {modal,rows,candidates,open}=ctx
  const unit=modal.unit||ctx.team?.id
  const [q,setQ]=useState('')
  if(!unit||unit==='eng'||!leads(ctx,unit))return <p>请先选择负责承接的团队。</p>
  const list=rows.filter(g=>g.master&&matches(g,q)).sort((a,b)=>Number(b.suggest===unit&&needsTeam(b))-Number(a.suggest===unit&&needsTeam(a)))
  return <div className="stack"><p>为 <b>{name(ctx,unit)}</b> 选择总表 KR。{modal.stage?'加入草稿后，发布计划时统一生效。':'确认承接后立即更新总表。'}已有其他团队主责时，可关联独立支持项。</p>
    <SearchBox q={q} setQ={setQ}/>
    {list.map(g=>{
      const draft=candidates.find(r=>r.match===g.id&&r.home===unit)
      const supporting=rows.filter(r=>r.team===unit&&r.supports.includes(g.id))
      return <div className="option" key={g.id}>
        <div><b>{g.title}</b><p>{needsTeam(g)?(g.suggest?'建议 '+name(ctx,g.suggest)+' 承接':'待承接'):name(ctx,g.team)+' · '+g.owner}
          {needsTeam(g)&&g.sourceOwner&&' · 原负责人 '+g.sourceOwner}</p>
          {supporting.map(r=><button className="link" key={r.id} onClick={()=>open('detail',r.id)}>已支持 · {r.title}</button>)}</div>
        {modal.staged?.includes(g.id)?<span className="muted">已加入草稿</span>:
          draft||needsTeam(g)?<button className="btn small primary" onClick={()=>open('claim',g.id,{unit,draft:draft?.id,stage:modal.stage})}>{draft?'核对草案':'承接'}</button>:
          g.team===unit?<button className="link" onClick={()=>open('detail',g.id)}>本组已承接</button>:
          <button className="btn small" onClick={()=>open('new','',{unit,support:g.id,stage:modal.stage})}>关联支持项</button>}
      </div>
    })}
    {!list.length&&<p>没有匹配的总表 KR。无需对齐时，可直接新增团队 OKR。</p>}
  </div>
}

function Claim({ctx,g}){
  const {modal,teams,canPlan:manager}=ctx
  const options=teams.filter(t=>t.id!=='eng'&&(ctx.canPlan||leads(ctx,t.id)))
  const proposed=modal.unit||g.suggest
  const [unit,setUnit]=useState(byId(options,proposed)?.id||(!manager&&options.length===1?options[0].id:''))
  if(!options.length)return <p>请由该团队负责人核对。</p>
  return <div className="stack">
    <Summary g={g} label={g.master?'Engineering 总表':name(ctx,g.team)}/>
    {(manager||options.length>1)&&needsTeam(g)&&!modal.draft&&!modal.stage?<label className="field"><Copy en="Receiving team">承接团队</Copy><select aria-label="承接团队" value={unit} onChange={e=>setUnit(e.target.value)}>
      <option value="">选择团队</option>{options.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>:<b>核对团队 · {name(ctx,unit)}</b>}
    {byId(options,unit)&&<Compare key={unit} ctx={ctx} g={g} unit={unit}/>}
  </div>
}
function Compare({ctx,g,unit}){
  const {candidates,rows,month,modal}=ctx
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
    ? !norm(criterion)||equal(criterion,g.criterion)||equal(criterion,draft?.criterion)
    : !!(draft||related.length)&&!checked)
  if(!draft&&(!pending||modal.draft))return <p>当前无需核对。已有主责的结果请通过交接调整。</p>
  async function confirm(){
    if(invalid||conflict)return
    const changes=distinct?[{id:draft.id,candidate:false,team:unit,mode,owner:selected,criterion:criterion.trim(),supports:clean([...draft.supports,g.id])}]:
      [{id:g.id,...(pending?{team:unit,owner:selected,mode,suggest:unit,awaiting:false}:{}),
        ...(draft?{sharedFrom:draft.id,lines:clean([...g.lines,...draft.lines])}:{})}]
    const action=distinct?'独立支持':pending?'承接':'确认共用'
    if(modal.stage)return modal.stage(changes[0])
    if(await ctx.change({action:'claim',unit,label:name(ctx,unit)+' '+action+' '+g.title,changes})){
      if(modal.claimed)modal.claimed()
      else if(!ctx.planning)ctx.go('team',{team:unit})
    }
  }
  return <>
    <p className="hint">{modal.stage?'本次只加入草稿，发布计划后生效。':'确认后立即生效，同步更新团队和总表。'}</p>
    {pending&&g.sourceOwner&&<p>总表原负责人 · {g.sourceOwner}。请确认由本组的 {selected} 填报，团队和总表共用同一条进展。</p>}
    {modal.planRow&&<p>草稿负责人 · {modal.planRow.owner||'跟随 TL'}　总表原负责人 · {g.sourceOwner||(pending&&g.mode==='lead'?'待确认':g.owner)}。共用时沿用总表的验收标准。</p>}
    {outside.map(r=><p className="hint" key={r.id}>{name(ctx,r.home)} 的「{r.title}」草案仍将保留，需由原团队另行核对。</p>)}
    {draft&&<><Summary g={draft} label="团队草案"/>
      <div className="choices">
        <label><input type="radio" name="claim" checked={!distinct} onChange={()=>{setDistinct(false);setChecked(false)}}/>同一项结果，共用总表 KR</label>
        <label><input type="radio" name="claim" checked={distinct} onChange={()=>setDistinct(true)}/>独立验收，保留团队 KR 并关联支持</label>
      </div></>}
    {related.map(r=><div key={r.id}><Summary g={r} label={r.supports.includes(g.id)?'已有独立支持项':'本组相似结果'}/>
      <button className="link" onClick={()=>ctx.open('detail',r.id)}>查看已有结果</button></div>)}
    {(pending||distinct)&&<Person ctx={ctx} unit={unit} value={owner} set={setOwner}/>}
    {pending&&!distinct&&g.mode==='person'&&g.owner&&g.owner!==selected&&<p className="hint">原指定负责人为 {g.owner}，确认承接后由 {selected} 更新。</p>}
    {distinct?<><label className="field">本组独立验收标准<textarea rows="3" value={criterion} onChange={e=>setCriterion(e.target.value)} placeholder="明确本组单独验收的范围、门槛或交付物"/></label>
      <p className="hint">保留原文，{selected} 单独更新「{draft.title}」。{pending?'总表仍待承接。':'原主责不变。'}不能沿用相同的验收条件。</p></>:
      <><p className="hint">{pending?'从 '+ctx.monthLabel(month)+'起由 '+(selected||'所选负责人')+' 更新。':'仍由 '+name(ctx,g.team)+' · '+g.owner+' 主责，不改变交付责任。'}{draft?'两份原文保留，只填一次。':''}{related.length>0?'已有独立结果保留，仍需分别更新。':''}</p>
        {!!(draft||related.length)&&<label className="row"><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/>已核对两边的验收范围、目标和截止时间{related.length>0?'，已有独立项确需分别更新':''}</label>}
      </>}
    {!!original(g).length&&<details><summary>对照英文原文</summary>{original(g).map((v,i)=><p key={i}>{v}</p>)}{draft&&<><h3>团队原文</h3>{original(draft).map((v,i)=><p key={i}>{v}</p>)}</>}</details>}
    {conflict&&<p className="warning-line">与「{conflict.title}」重复。请先核对并区分验收条件，既有进展不会被合并。</p>}
    <Footer ctx={ctx} disabled={invalid||!!conflict} save={confirm}>
      <span>{distinct?'确认独立关联':pending?'确认承接':'确认共用'}</span>
      <span aria-hidden="true"> · {modal.stage?'加入草稿':'立即生效'}</span>
    </Footer>
  </>
}

function Placement({ctx,g}){
  const {teams,month,modal,open}=ctx
  const assigning=modal.kind==='assign'&&g.team==='pending'
  const native=g.home==='eng'
  const [unit,setUnit]=useState(assigning?'':g.team)
  const [person,setPerson]=useState('')
  if(!assigning&&!g.master)return <p>请在所属团队维护该结果。</p>
  if(!ctx.canPlan)return <p>请由总表维护人调整展示范围。</p>
  if(native&&unit==='eng')return <div className="stack">
    <Summary g={g} label="Engineering 总表"/>
    <p>下放前需明确接收团队。交接完成后，可移出总表并保留团队的月报。</p>
    <button className="btn primary" onClick={()=>needsTeam(g)?open('claim',g.id):ctx.transfer(g.id)}>{needsTeam(g)?'选择承接团队':'交接负责人'}</button>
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
    <Summary g={g} label={name(ctx,g.home)}/>
    {assigning&&<label className="field"><Copy en="Receiving team">接收团队</Copy><select aria-label="接收团队" value={unit} onChange={e=>{setUnit(e.target.value);setPerson('')}}>
      <option value="">选择团队</option>{teams.filter(t=>t.id!=='eng').map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
    </select></label>}
    {assigning&&<Person ctx={ctx} unit={unit} value={person} set={setPerson}/>}
    {assigning&&g.mode==='person'&&g.owner&&<span className="muted">原指定负责人 · {g.owner}</span>}
    <div className="box stack tight">
      <b>{name(ctx,unit)} · {owner||'待确认'}</b>
      <p>团队目标　{native||assigning?other:g.group}</p>
      <p>{native?'下放后由主责团队维护验收条件，原总表分组保留备查。':assigning?'归入本组，从本月开始跟踪。':'只调整总表展示，保留团队目标、主责和进展。'}</p>
    </div>
    <p className="hint">{modal.stage?'加入草稿，发布后生效。':'从 '+ctx.monthLabel(month)+'起生效。'}{!assigning&&'如需变更主责，请单独交接。'}</p>
    <Footer ctx={ctx} save={save} disabled={invalid}>确认{label}</Footer>
  </div>
}

function Write({ctx,g}){
  const {rows,teams,open,modal,actor,memberUnits,personalRows}=ctx
  const personal=!!g?.personal||modal.kind==='personal'
  const available=memberUnits.length?memberUnits:teams.filter(t=>t.id!=='eng')
  const [unit,setUnit]=useState(g?.home||modal.unit||(personal?memberUnits[0]?.id:ctx.team?.id)||'')
  const master=unit==='eng'&&!personal
  const boardEdit=ctx.canPlan&&g?.master&&!master&&ctx.master
  const canAlign=personal||(!master&&!g?.master)
  const support=canAlign&&!personal&&byId(rows,modal.support)
  const [group,setGroup]=useState(boardEdit?g.boardGroup||g.group:g?.group||'')
  const blank=()=>({title:'',criterion:'',owner:'',destination:'',supports:[],checked:false})
  const [entries,setEntries]=useState([{...blank(),title:g?.title||'',criterion:g?.criterion||'',supports:g?.supports||(support?[support.id]:[])}])
  const [panel,setPanel]=useState('')
  const [q,setQ]=useState('')
  const update=(index,patch)=>setEntries(entries.map((r,i)=>i===index?{...r,checked:false,...patch}:r))
  const toggle=key=>{setPanel(key===panel?'':key);setQ('')}
  const teamGoals=rows.filter(x=>x.team===unit&&!needsTeam(x))
  const existing=personal?personalRows:teamGoals
  const groupOptions=master||boardEdit?groups(rows):clean(existing.filter(x=>x.home===unit).map(x=>x.group))
  const targets=canAlign?(personal?teamGoals:rows).filter(x=>x.id!==g?.id):[]
  const searchPool=teamGoals.filter(x=>x.id!==support?.id)
  if(!canAlign&&modal.support)return <p>请从支持方团队关联此项。</p>
  if(personal ? ctx.manager||g&&g.owner!==actor : g ? !owns(ctx,g)&&!boardEdit : !leads(ctx,unit))return <p>请由对应的负责人编辑。</p>

  function option(x){
    const canLink=support&&!x.master&&x.team===unit&&owns(ctx,x)&&x.id!==support.id&&!x.supports.includes(support.id)&&!duplicate(x,support)
    const claim=!personal&&!master&&x.master&&needsTeam(x)&&!g
    const label=personal?'查看已有结果':!canAlign?'查看已有项':x.candidate?'核对草案':claim?'承接':canLink?'确认关联':'查看已有项'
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
    return <div className="option" key={x.id}><div><b>{x.title}</b><p>{x.personal?'个人':name(ctx,x.team)} · {x.owner}</p><p>{x.criterion}</p></div>
      <button className="link" onClick={reuse}>{label}</button></div>
  }
  const checks=entries.map((v,i)=>{
    const same=entries.some((a,j)=>i!==j&&equal(a.title,v.title)&&norm(a.criterion)===norm(v.criterion))
    const pool=personal?[...teamGoals,...personalRows]:[...rows,...ctx.candidates]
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
    <div className="eyebrow">{ctx.periodLabel} · {personal?actor+(unit?' / '+name(ctx,unit):''):name(ctx,unit)}{g?' · 从 '+ctx.monthLabel(ctx.month)+'起生效':''}</div>
    {personal&&!g&&memberUnits.length!==1&&<label className="field"><Copy en="Team">所属团队</Copy><select value={unit} onChange={e=>{setUnit(e.target.value);setEntries(entries.map(v=>({...v,supports:[],checked:false})))}}>
      {!memberUnits.length&&<option value="">请选择本季度所属团队</option>}{available.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>}
    {!g&&<p className="hint">{master?'写一个工程目标，把关键结果分给团队。指定团队后自动出现在团队页。':
      personal?'分给你的团队 KR 可在「我的行动」直接更新。只有独立成果才需创建个人 KR，不计入团队进度。':
      '可以直接创建团队目标，不必对齐总表。交付内容相同时，请从总表承接，只需更新一次。'}</p>}
    {support&&<Summary g={support} label="独立支持此项"/>}
    {!g&&!personal&&canAlign&&<button className="link" onClick={()=>toggle('reuse')}>{panel==='reuse'?'收起已有结果':support?'关联本组已有 KR':'查找本组已有 KR'}</button>}
    {panel==='reuse'&&<div className="box stack tight">
      <SearchBox q={q} setQ={setQ}/>{searchPool.filter(x=>matches(x,q)).map(option)}{!searchPool.some(x=>matches(x,q))&&<p>未找到匹配项</p>}
    </div>}
    {boardEdit&&<p className="hint">团队原目标「{g.group}」保持不变。修改标题和验收标准会同步到团队。</p>}
    <label className="field">{master||boardEdit?'总表目标 O':personal?'个人目标 O':'团队目标 O（可选）'}
      <input list="obj" value={group} placeholder={groupOptions.length?'选择已有目标或输入新目标':'本季度要实现什么？'} onChange={e=>setGroup(e.target.value)}/></label>
    <datalist id="obj">{groupOptions.map(o=><option key={o}>{o}</option>)}</datalist>
    {entries.map((item,i)=>{
      const {same,similarRows,exact,conflict}=checks[i]
      const review=g&&(item.title.trim()!==g.title||item.criterion.trim()!==g.criterion)
      const options=targets.filter(x=>!item.supports.includes(x.id)&&matches(x,q))
        .sort((a,b)=>Number(b.master)-Number(a.master))
      const designation=personal?'对齐团队 KR':'对齐总表或其他团队 KR'
      return <div key={i} className="stack border-t border-slate-200 pt-3">
        <div className="row justify-between"><b>关键结果 KR {i+1}</b>
        {entries.length>1&&<button className="link" onClick={()=>{setEntries(entries.filter((_,j)=>j!==i));setPanel('')}}>移除此行</button>}</div>
        <input aria-label={i?'关键结果 KR '+(i+1):'关键结果 KR'} value={item.title} onChange={e=>update(i,{title:e.target.value})} placeholder="一句话写清结果、数量和期限"/>
        <label className="field">{support?'独立验收标准':'验收标准'}<textarea rows="2" value={item.criterion} onChange={e=>update(i,{criterion:e.target.value})}
          placeholder={support?'说明和总表不同的验收条件':'上面已写清时，无需重复填写'}/></label>
        {review&&ctx.db.reports.some(r=>r.id===g.id)&&rewords(g,item)&&<label className="row"><input type="checkbox" checked={item.restated??retargets(g,item)} onChange={e=>update(i,{restated:e.target.checked})}/>
          <Copy en="The target itself changed. Submitted progress needs a review.">验收标准有实质变化，已填进展需要复核</Copy></label>}
        {!g&&master&&<label className="field"><Copy en="Lead team">主责团队</Copy><select value={item.destination} onChange={e=>update(i,{destination:e.target.value,owner:''})}><option value="">待团队承接</option>
          {teams.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>}
        {!g&&!personal&&<Person ctx={ctx} unit={master?item.destination:unit} value={item.owner} set={owner=>update(i,{owner})}/>}
        {same&&<p className="warning-line">与本次填写的另一条 KR 重复。</p>}
        {!!similarRows.length&&<div className="box stack tight"><b>已有相似结果，优先复用</b>
          {similarRows.map(option)}
          {exact?<p className="warning-line">已有相同结果，请使用原 KR 或明确不同的验收条件。</p>:
            <label className="row"><input type="checkbox" checked={item.checked} onChange={e=>update(i,{checked:e.target.checked})}/>已确认需要分别验收</label>}
        </div>}
        {(conflict||support&&equal(item.criterion,support.criterion))&&<p className="warning-line">独立支持需要不同的验收条件。</p>}
        {canAlign&&item.supports.map(id=>id===support?.id?null:<button key={id} className="option" onClick={()=>update(i,{supports:item.supports.filter(l=>l!==id)})}>支持 · {byId(rows,id)?.title}<X size={14}/></button>)}
        {!!targets.length&&<button className="link" onClick={()=>toggle('links'+i)}>{panel==='links'+i?'收起':designation+'（可选）'}</button>}
        {panel==='links'+i&&<div className="box stack tight"><SearchBox q={q} setQ={setQ}/>
          {options.map(x=><button className="option" key={x.id} onClick={()=>{update(i,{supports:[...item.supports,x.id]});toggle('links'+i)}}>
            <span>{x.master?'总表 · ':name(ctx,x.team)+' · '}{x.title}</span><Plus size={14}/></button>)}
          {!options.length&&<p>未找到可关联的 KR</p>}
        </div>}
      </div>
    })}
    {!g&&!support&&<button className="btn" onClick={()=>{setEntries([...entries,blank()]);setPanel('')}}><Plus size={15}/>再加一条 KR</button>}
    <Footer ctx={ctx} disabled={invalid} save={save}>{modal.stage?'加入草稿':g?'保存修改':'保存 OKR'}</Footer>
  </div>
}
export default function Relations({ctx,g}){
  const kind=ctx.modal.kind
  if(kind==='pick')return <Pick ctx={ctx}/>
  if(kind==='claim')return <Claim ctx={ctx} g={g}/>
  if(kind==='new'||kind==='personal'||kind==='edit')return <Write ctx={ctx} g={g}/>
  return <Placement ctx={ctx} g={g}/>
}
