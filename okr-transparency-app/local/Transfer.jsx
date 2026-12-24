import Copy from './Copy'
import React,{useState} from 'react'
import {ArrowRight,X} from 'lucide-react'
import {needsTeam,teamMembers} from './model.mjs'
import {alignmentTargets,validTarget} from './alignment.mjs'

export default function Transfer({ctx,g}){
  return g.personal?<PersonalTransfer ctx={ctx} g={g}/>:<ResultTransfer ctx={ctx} g={g}/>
}
/** A personal KR belongs to one person. Only an administrator can give it to someone else. */
function PersonalTransfer({ctx,g}){
  const t=(zh,en)=>ctx.english?en:zh
  const [unit,setUnit]=useState(g.team)
  const [owner,setOwner]=useState('')
  if(!ctx.manager)return <p>{t('个人 KR 只能由管理员转交。','Only an administrator can hand over a personal KR.')}</p>
  const teams=ctx.teams.filter(team=>team.id!=='eng'&&(ctx.editable||team.id===g.team))
  const members=teamMembers(ctx,unit).filter(name=>unit!==g.team||name!==g.owner)
  // An objective of the former team, or a KR of the new owner, cannot be kept as the alignment.
  const aligned=g.inherited?g.objectiveTarget:g.overrideTarget
  const loses=owner&&aligned&&aligned.kind!=='none'&&!validTarget(aligned,alignmentTargets(ctx.rows,ctx.allPersonal,unit,owner))
  function confirm(){
    ctx.change({label:g.title+' · 个人 KR 由 '+g.owner+' 转给 '+owner,
      changes:[{id:g.id,mode:'person',owner,...(unit===g.team?{}:{team:unit,home:unit})}]})
  }
  return <div className="stack">
    <div><b>{ctx.tr(g.title)}</b></div>
    <div>{t('当前负责人　','Current owner: ')}<b>{g.owner}</b>　<span className="muted">{ctx.teams.find(team=>team.id===g.team)?.name}</span></div>
    <label className="field"><Copy en="Team">所属团队</Copy><select aria-label={t('所属团队','Team')} value={unit} onChange={e=>{setUnit(e.target.value);setOwner('')}}>
      {teams.map(team=><option key={team.id} value={team.id}>{team.name}</option>)}</select></label>
    <label className="field">{t('新负责人','New owner')}<select aria-label={t('新负责人','New owner')} value={owner} onChange={e=>setOwner(e.target.value)}>
      <option value="">{t('选择成员','Choose a member')}</option>{members.map(name=><option key={name} value={name}>{name}</option>)}</select></label>
    <p className="muted">{t('从 '+ctx.monthLabel(ctx.month)+'起由新负责人更新。之前的进展保留，同一目标下的其他 KR 不变。','The new owner files updates from '+ctx.monthLabel(ctx.month)+'. Earlier progress is kept, and other KRs under the same objective stay.')}</p>
    {loses&&<p className="hint">{t('现在的对齐项不适用于新负责人，转交后变为不对齐，由新负责人重新选择。','The current alignment does not apply to the new owner. It is removed, and the new owner can choose another one.')}</p>}
    <div className="footer"><button type="button" className="btn" onClick={ctx.close}><Copy en="Cancel">取消</Copy></button>
      <button type="button" className="btn primary" disabled={!owner} onClick={confirm}>{t('确认转交','Hand over')}</button></div>
  </div>
}
function ResultTransfer({ctx,g}){
  const {teams,people,month,manager,actor}=ctx
  const t=(zh,en)=>ctx.english?en:zh
  const [target,setTarget]=useState(g.team)
  const [person,setPerson]=useState(null)
  const [selected,setSelected]=useState(g.editors)
  const [preview,setPreview]=useState(false)
  const current=teams.find(t=>t.id===g.team)
  if(!manager&&!(ctx.canPlan&&g.master)&&(current.lead!==actor||!ctx.leadsNow(g.team)||g.latestTeam!==g.team||g.latestLead!==actor))
    return <div className="muted">{t('请由现任主责团队负责人或管理员交接这条 KR。','Ask the current team lead or an administrator to hand over this KR.')}</div>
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
  // The saved label keeps the wording above.
  const shown=(name,kind)=>t(describe(name,kind),name+(kind==='lead'?' (follows the team lead)':' (assigned)'))

  function claim(){
    if(changed&&!window.confirm(t('将先核对团队草案，未保存的人员调整会丢失。继续吗？','You will review the team draft first. Changes to people that are not saved will be lost. Continue?')))return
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
    <div><b>{ctx.tr(g.title)}</b></div>
    <div className="stack tight">
      {pending?<div>{t('主责团队待确认','No lead team yet')}{g.mode==='person'&&g.owner?t(' · 原指定负责人 ',' · Previously assigned owner: ')+g.owner:''}</div>:
        <div>{t('当前负责人　','Current owner: ')}<b>{shown(g.owner,g.mode)}</b>　<span className="muted">{current.name} · {t('TL','Team lead')} {current.lead}</span></div>}
      <div className="muted">{t('从 '+ctx.monthLabel(month)+'起生效。此前月份的主责和已提交的进展记录不变。','Applies from '+ctx.monthLabel(month)+'. The lead team and submitted progress of earlier months stay as they are.')}</div>
    </div>
    {pending&&<div className="box stack tight">
      <div className="row">
        <span className="badge amber">{t('主责团队待确认','No lead team yet')}</span>
        {(ctx.canPlan||manager)&&!preview&&<button type="button" className="btn primary small" onClick={claim}>{t('确认主责团队','Confirm lead team')}</button>}
      </div>
      <span>{t('确认主责团队后即可选择该团队的负责人。当前只能调整协作人。','Once the lead team is confirmed, you can choose an owner from it. For now you can only change contributors.')}</span>
    </div>}
    {preview?<div className="box stack">
      <div><b>{t('交接后继续跟进','Still open after the handover')}</b>　{t('风险 ','Risks: ')}{g.issues.filter(i=>i.kind==='risk').length}{t(' 项 · 待决策 ',' · Decisions needed: ')}{g.issues.filter(i=>i.kind==='decision').length}{t(' 项','')}</div>
      {g.issues.map(i=><div key={i.id} className="muted">{ctx.monthLabel(i.month)} {i.kind==='risk'?t('风险','· Risk'):t('待决策','· Decision needed')} · {ctx.tr(i.text)}</div>)}
      {g.accepted&&<div className="hint">{t(ctx.monthLabel(g.accepted.month)+'已验收，次月起免更新。未解决事项仍需跟进。','Accepted in '+ctx.monthLabel(g.accepted.month)+'. No update due from the next month on. Open items still need a follow-up.')}</div>}
      {[
        [t('主责团队','Lead team'),pending?t('待确认','TBD'):current.name,pending?t('待确认','TBD'):next.name],
        ...(!pending?[[t('负责人','Owner'),shown(g.owner,g.mode),shown(owner,mode)]]:[]),
        [t('月报协作人','Contributors'),g.editors.join(t('、',', '))||t('无','None'),editors.join(t('、',', '))||t('无','None')]
      ].map(([label,before,after])=><div className="field" key={label}>
        <span className="muted">{label}</span>
        <div className="row">{before===after?<>{before}{t('（不变）',' (no change)')}</>:<>
          {before}<ArrowRight size={15}/><b>{after}</b>
        </>}</div>
      </div>)}
    </div>:<>
      {canMove&&<label className="field"><Copy en="Lead team">主责团队</Copy>
        <select aria-label={t('主责团队','Lead team')} value={team} onChange={e=>{setTarget(e.target.value);setPerson('')}}>
          {teams.filter(t=>!t.virtual).map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </label>}
      {!manager&&!ctx.canPlan&&!pending&&<span className="muted">{t('你可调整本组的负责人和协作人。跨组转交请联系管理层。','You can change the owner and contributors in your team. To transfer a KR to another team, contact management.')}</span>}
      {!pending&&<label className="field">{t('新负责人','New owner')}
        <select aria-label={t('指定负责人','Assign an owner')} value={displayOwner} onChange={e=>setPerson(e.target.value)}>
          <option value="">{t('跟随 TL','Follows the team lead')} · {next.lead}</option>
          {displayOwner&&(displayOwner===next.lead||!members.includes(displayOwner))&&<option value={displayOwner} disabled>{t('保留原指定负责人','Keep the assigned owner')}</option>}
          {members.filter(p=>p!==next.lead).map(p=><option key={p} value={p}>{p}</option>)}
        </select>
        {g.mode==='person'&&team===g.team&&<span className="muted">{t('仅调整协作人时保留原指定负责人。','The assigned owner stays if you only change contributors.')}</span>}
      </label>}
      <div className="field">
        <label className="field">{t('月报协作人（可选）','Contributors (optional)')}
          <select value="" onChange={e=>setSelected([...selected,e.target.value])}>
            <option value="" disabled>{t('从所有团队添加协作人','Add a contributor from any team')}</option>
            {available.map(p=><option key={p} value={p}>{p}</option>)}
          </select>
        </label>
        {selected.length>0&&<div className="row">{selected.filter(p=>p!==editorOwner).map(p=><button type="button" key={p} className="btn small"
          aria-label={t('移除协作人 ','Remove contributor ')+p} onClick={()=>setSelected(selected.filter(item=>item!==p))}>
          {p}<X size={13}/>
        </button>)}</div>}
        <span className="muted">{t('协作人可以更新同一条 KR 的月报，无需重复更新。','Contributors can file the monthly update of this KR. One update is enough.')}</span>
      </div>
    </>}
    <div className="footer">
      <button type="button" className="btn" onClick={ctx.close}><Copy en="Cancel">取消</Copy></button>
      {preview&&<button type="button" className="btn" onClick={()=>setPreview(false)}>{t('返回修改','Back to edit')}</button>}
      <button type="button" className={pending&&!preview?'btn':'btn primary'} disabled={!allowed} onClick={preview?confirm:()=>setPreview(true)}>
        {preview?(pending?t('确认协作人调整','Confirm contributors'):t('确认生效','Confirm')):t('预览调整','Preview changes')}
      </button>
    </div>
  </div>
}
