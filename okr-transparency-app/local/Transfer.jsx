import Copy from './Copy'
import React,{useState} from 'react'
import {ArrowRight,X} from 'lucide-react'
import {needsTeam,teamMembers} from './model.mjs'

export default function Transfer({ctx,g}){
  const {teams,people,month,manager,actor}=ctx
  const [target,setTarget]=useState(g.team)
  const [person,setPerson]=useState(null)
  const [selected,setSelected]=useState(g.editors)
  const [preview,setPreview]=useState(false)
  const current=teams.find(t=>t.id===g.team)
  if(!manager&&!(ctx.canPlan&&g.master)&&(current.lead!==actor||g.latestTeam!==g.team||g.latestLead!==actor))
    return <div className="muted">请由现任主责团队负责人或管理员交接这条 KR。</div>
  const pending=needsTeam(g)
  // Once a quarter is closing, only the people change. The KR stays with its team.
  const canMove=ctx.editable&&(manager||ctx.canPlan&&g.master)&&!pending
  const team=canMove?target:g.team
  const next=teams.find(t=>t.id===team)
  const members=pending?[]:teamMembers(ctx,team)
  const editingCollaborators=selected.length!==g.editors.length||selected.some(p=>!g.editors.includes(p))
  const keepOwner=pending||(team===g.team&&person===null&&editingCollaborators)
  const mode=keepOwner?g.mode:person?'person':'lead'
  const owner=pending&&g.mode!=='person'?'':keepOwner?g.owner:person||next.lead
  const displayOwner=mode==='person'?owner:''
  const editors=selected.filter(p=>p!==owner)
  const editorOwner=!pending&&team===g.team&&person===null?g.owner:owner
  const available=people.filter(p=>p!==editorOwner&&!selected.includes(p))
  const reassigned=!keepOwner&&(team!==g.team||mode!==g.mode||owner!==g.owner)
  const changed=reassigned||editors.length!==g.editors.length||editors.some(p=>!g.editors.includes(p))
  const allowed=changed&&(keepOwner||members.includes(owner))
  const describe=(name,kind)=>name+(kind==='lead'?'（随岗）':'（指定）')

  function claim(){
    if(changed&&!window.confirm('将先核对团队草案，未保存的人员调整会丢失。继续吗？'))return
    ctx.open('claim',g.id,{unit:g.suggest||''})
  }

  function confirm(){
    if(!allowed)return
    ctx.change({
      label:reassigned?g.title+' 交给 '+next.name+' · '+describe(owner,mode):g.title+' 更新月报协作人',
      changes:[{id:g.id,team,...(reassigned?{mode,owner}:{}),editors}]
    })
  }

  return <div className="stack">
    <div><b>{g.title}</b></div>
    <div className="stack tight">
      {pending?<div>主责团队待确认{g.mode==='person'&&g.owner?' · 原指定负责人 '+g.owner:''}</div>:
        <div>当前负责人　<b>{describe(g.owner,g.mode)}</b>　<span className="muted">{current.name} · TL {current.lead}</span></div>}
      <div className="muted">从 {ctx.monthLabel(month)}起生效。此前月份的主责和已提交的进展记录不变。</div>
    </div>
    {pending&&<div className="box stack tight">
      <div className="row">
        <span className="badge amber">主责团队待确认</span>
        {(ctx.canPlan||manager)&&!preview&&<button type="button" className="btn primary small" onClick={claim}>确认主责团队</button>}
      </div>
      <span>确认主责团队后即可选择该团队的负责人。当前只能调整协作人。</span>
    </div>}
    {preview?<div className="box stack">
      <div><b>交接后继续跟进</b>　风险 {g.issues.filter(i=>i.kind==='risk').length} 项 · 待决策 {g.issues.filter(i=>i.kind==='decision').length} 项</div>
      {g.issues.map(i=><div key={i.id} className="muted">{ctx.monthLabel(i.month)} {i.kind==='risk'?'风险':'待决策'} · {i.text}</div>)}
      {g.accepted&&<div className="hint">{ctx.monthLabel(g.accepted.month)}已验收，次月起免更新。未解决事项仍需跟进。</div>}
      {[
        ['主责团队',pending?'待确认':current.name,pending?'待确认':next.name],
        ...(!pending?[['负责人',describe(g.owner,g.mode),describe(owner,mode)]]:[]),
        ['月报协作人',g.editors.join('、')||'无',editors.join('、')||'无']
      ].map(([label,before,after])=><div className="field" key={label}>
        <span className="muted">{label}</span>
        <div className="row">{before===after?<>{before}（不变）</>:<>
          {before}<ArrowRight size={15}/><b>{after}</b>
        </>}</div>
      </div>)}
    </div>:<>
      {canMove&&<label className="field"><Copy en="Lead team">主责团队</Copy>
        <select aria-label="主责团队" value={team} onChange={e=>{setTarget(e.target.value);setPerson('')}}>
          {teams.filter(t=>!t.virtual).map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </label>}
      {!manager&&!ctx.canPlan&&!pending&&<span className="muted">你可调整本组的负责人和协作人。跨组转交请联系管理层。</span>}
      {!pending&&<label className="field">新负责人
        <select aria-label="指定负责人" value={displayOwner} onChange={e=>setPerson(e.target.value)}>
          <option value="">跟随 TL · {next.lead}</option>
          {displayOwner&&(displayOwner===next.lead||!members.includes(displayOwner))&&<option value={displayOwner} disabled>保留原指定负责人</option>}
          {members.filter(p=>p!==next.lead).map(p=><option key={p} value={p}>{p}</option>)}
        </select>
        {g.mode==='person'&&team===g.team&&<span className="muted">仅调整协作人时保留原指定负责人。</span>}
      </label>}
      <div className="field">
        <label className="field">月报协作人（可选）
          <select value="" onChange={e=>setSelected([...selected,e.target.value])}>
            <option value="" disabled>从所有团队添加协作人</option>
            {available.map(p=><option key={p} value={p}>{p}</option>)}
          </select>
        </label>
        {selected.length>0&&<div className="row">{selected.filter(p=>p!==editorOwner).map(p=><button type="button" key={p} className="btn small"
          aria-label={'移除协作人 '+p} onClick={()=>setSelected(selected.filter(item=>item!==p))}>
          {p}<X size={13}/>
        </button>)}</div>}
        <span className="muted">协作人可以更新同一条 KR 的月报，无需重复更新。</span>
      </div>
    </>}
    <div className="footer">
      <button type="button" className="btn" onClick={ctx.close}><Copy en="Cancel">取消</Copy></button>
      {preview&&<button type="button" className="btn" onClick={()=>setPreview(false)}>返回修改</button>}
      <button type="button" className={pending&&!preview?'btn':'btn primary'} disabled={!allowed} onClick={preview?confirm:()=>setPreview(true)}>
        {preview?(pending?'确认协作人调整':'确认生效'):'预览调整'}
      </button>
    </div>
  </div>
}
