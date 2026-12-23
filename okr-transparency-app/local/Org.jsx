import Copy from './Copy'
import React, { useState } from 'react'
import { ArrowRight, ArrowRightLeft, ChevronDown, GitBranch, Pencil, Plus, UserRound } from 'lucide-react'
import { needsTeam } from './model.mjs'
import { directEngineering, isSoftware } from './team-structure.mjs'


export default function Org({ teams, people, rows, month, applyOrg, openGoal, transfer, initialTeam, onSelectTeam, manager, actor, period, english, tr, monthLabel }) {
  const text = (zh, en) => english ? en : zh
  const start = initialTeam || teams.find(t => t.lead === actor)?.id || 'hw'
  const [selected, setSelected] = useState(start)
  const [checked, setChecked] = useState([])
  const [action, setAction] = useState('')
  const [origin,setOrigin]=useState({month,start})
  if(origin.month!==month||origin.start!==start){
    setOrigin({month,start});setSelected(start);setAction('');setChecked([])
  }
  if (!manager) return null

  const byId = id => teams.find(t => t.id === id)
  const team = byId(selected) || byId('eng') || teams[0]
  const assigned = rows.filter(r => r.team === team.id)
  const movable = assigned.filter(r => !needsTeam(r) && !r.terminated)
  const pending = assigned.filter(r => needsTeam(r) && !r.terminated).length
  const picked = movable.filter(r => checked.includes(r.id))

  function selectTeam(id) {
    setSelected(id)
    setChecked([])
    setAction('')
    onSelectTeam(id)
  }

  function branch(node, depth = 0) {
    const children = teams.filter(t => t.parent === node.id)
    return <li key={node.id}>
      <button type="button" className="org-node" aria-current={node.id === team.id ? 'true' : undefined}
        style={{ paddingLeft: 10 + depth * 16 }} onClick={() => selectTeam(node.id)}>
        {children.length ? <ChevronDown size={14} /> : <span className="org-leaf" />}
        <span>{node.name}</span>
        <small>{rows.filter(r => r.team === node.id && !needsTeam(r)).length}</small>
      </button>
      {children.length > 0 && <ul>{children.map(child => branch(child, depth + 1))}</ul>}
    </li>
  }

  return <div className="org-layout">
    <aside className="panel org-tree">
      <div className="org-bar">
        <h3><Copy en="Organization">组织架构</Copy></h3>
        <button className="btn small" onClick={() => setAction('create')}><Plus size={14} /><Copy en="New team">新建团队</Copy></button>
      </div>
      <ul>{branch(byId('eng') || teams[0])}</ul>
      <div className="org-caption muted">{text('数字为各团队直接主责的 KR 数量', 'Numbers show the KRs each team leads directly')}</div>
    </aside>
    {action ? <OrgChange flat={directEngineering(period)} key={[month, team.id, action].join('-')} {...{ action, team, teams, assigned, picked, pending, people, applyOrg, english, tr, monthLabel }}
      cancel={() => setAction('')} finish={selectTeam} /> :
      <section className="panel org-main">
        <div className="org-heading">
          <div className="org-bar">
            <h2>{team.name}</h2>
            {team.id!=='eng'&&<button className="btn small" onClick={()=>setAction('merge')}><Copy en="Merge team">合并团队</Copy></button>}
            <button className="btn small" onClick={() => setAction('edit')}><Pencil size={14} /><Copy en="Edit team">调整团队</Copy></button>
          </div>
          <div className="org-meta">
            <span><UserRound size={15} /><Copy en="Team lead">团队负责人</Copy> <b>{team.lead || text('待指定', 'Not assigned')}</b></span>
            <span><GitBranch size={15} /><Copy en="Parent team">上级团队</Copy> <b>{byId(team.parent)?.name || text('无', 'None')}</b></span>
            <span>{monthLabel}</span>
          </div>
        </div>
        <div className="org-bar org-tools">
          <h3>{text('主责 KR', 'KRs led')} · {movable.length}{pending > 0 && <span className="badge amber">{text('另有 ' + pending + ' 项待承接', pending + ' more to claim')}</span>}</h3>
          {movable.length > 0 && <button className="btn small" disabled={!picked.length || teams.length < 2}
            onClick={() => setAction('move')}><ArrowRightLeft size={14} /><Copy en="Transfer selected">批量转交</Copy>{picked.length > 0 && ' (' + picked.length + ')'}</button>}
        </div>
        {assigned.length === 0 ? <div className="empty">{text('本月没有由该团队主责的 KR', 'This team leads no KRs this month')}</div> : <>
          {pending > 0 && <div className="org-note">{text('待承接项需逐条核对团队草案，不能批量转交。', 'Unclaimed KRs cannot be transferred in bulk. Check each one against the team draft.')}</div>}
          {movable.length > 0 && <label className="org-select-all">
            <input type="checkbox" checked={picked.length === movable.length}
              ref={el => { if (el) el.indeterminate = picked.length > 0 && picked.length < movable.length }}
              onChange={e => setChecked(e.target.checked ? movable.map(r => r.id) : [])} />
            {text('全选', 'Select all')}{pending > 0 && text('可转交项', ' transferable KRs')}
            <span className="muted">{text('换 TL 时随岗项自动交接，指定人员默认不变', 'When the team lead changes, KRs that follow the team lead go to the new lead. Assigned owners stay by default')}</span>
          </label>}
          {assigned.map(r => <div className="org-row" key={r.id}>
            <input type="checkbox" disabled={needsTeam(r) || r.terminated} aria-label={text('选择 ', 'Select ') + tr(r.title)} checked={checked.includes(r.id)}
              onChange={() => setChecked(toggle(checked, r.id))} />
            <button className="org-title" onClick={() => openGoal(r.id)}>
              {r.terminated ? <span className="badge">{text('已终止', 'Stopped')}</span> : needsTeam(r) ? <span className="badge amber">{text('待承接', 'To claim')}</span> : r.master && <span className="badge blue"><Copy en="Master">总表</Copy></span>}{tr(r.title)}
            </button>
            <div className="org-owner" style={english ? { flexWrap: 'wrap' } : undefined}><span>{r.owner || text('待指定', 'Not assigned')}</span>
              <span className={'badge ' + (r.mode === 'lead' ? 'blue' : '')}>{r.mode === 'lead' ? text('随岗', 'Follows team lead') : text('指定', 'Assigned')}</span>
            </div>
            {!r.terminated && <button className="btn small ghost" onClick={() => transfer(r.id)}>{needsTeam(r) ? text('核对', 'Review') : text('转交', 'Transfer')}</button>}
          </div>)}
        </>}
      </section>}
  </div>
}

function toggle(ids, id) {
  return ids.includes(id) ? ids.filter(item => item !== id) : [...ids, id]
}

function OrgChange({ flat, action, team, teams, assigned, picked, pending, people, applyOrg, cancel, finish, english, tr, monthLabel }) {
  const text = (zh, en) => english ? en : zh
  const krs = n => n + (n === 1 ? ' KR' : ' KRs')
  const create = action === 'create'
  const merge=action==='merge'
  const move = action === 'move'||merge
  const selectedRows=merge?assigned.filter(r=>!r.terminated):picked
  const [name, setName] = useState(create ? '' : team.name)
  const [lead, setLead] = useState(create ? '' : team.lead || '')
  const [parent, setParent] = useState(create ? (flat ? 'eng' : team.id) : team.parent)
  const [members,setMembers]=useState(create?[]:team.members||[])
  const [target, setTarget] = useState('')
  const [handoff, setHandoff] = useState([])
  const [preview, setPreview] = useState(false)
  const lookup = id => teams.find(t => t.id === id)
  const cleanName = name.trim()
  const cleanLead = lead.trim()
  const destination = lookup(target)
  const changingLead = action === 'edit' && cleanLead && cleanLead !== team.lead
  const named = assigned.filter(r => r.mode === 'person' && r.owner === team.lead && !r.terminated)
  const transfers = changingLead ? named.filter(r => handoff.includes(r.id)) : []
  const following = changingLead ? assigned.filter(r => r.mode === 'lead' && !needsTeam(r)) : []
  const affected = move ? selectedRows : [...following, ...transfers]
  const nextOwner = r => merge&&r?.mode==='person'?r.owner:move ? destination.lead : cleanLead
  const heading = merge?text('合并团队','Merge team'):create ? text('新建团队', 'New team') : (move ? text('批量转交 KR', 'Transfer selected KRs') : text('调整团队', 'Edit team'))
  const duplicate = (flat && isSoftware(cleanName)) || teams.some(t => (create || t.id !== team.id) && t.name.toLowerCase() === cleanName.toLowerCase())
  const membershipChanged=JSON.stringify(members)!==JSON.stringify(create?[]:team.members||[])
  const unchanged = !membershipChanged && !create && cleanName === team.name && cleanLead === team.lead && parent === team.parent
  const allowed = move ? destination && (merge||picked.length > 0) : cleanName && cleanLead && people.includes(cleanLead) && !duplicate && !unchanged

  function canBeParent(candidate) {
    if (create) return true
    for (let node = candidate; node; node = lookup(node.parent)) {
      if (node.id === team.id) return false
    }
    return true
  }

  async function confirm() {
    const id = create ? 'org-' + crypto.randomUUID() : team.id
    const updated = { id, name: cleanName, lead: cleanLead, parent, members:members.filter(n=>n!==cleanLead) }
    const nextTeams = merge ? teams.map(t=>t.id===team.id?{...t,mergedInto:target}:t):move ? teams : create ? [...teams, updated] :
      teams.map(t => t.id === id ? { ...t, ...updated } : t)
    const changes = (merge ? [] : move ? selectedRows : transfers).map(r => ({
      id: r.id, team: move ? target : team.id, mode: move ? 'lead' : r.mode, owner: nextOwner()
    }))
    const label = merge?team.name+' 合并至 '+destination.name:move ? team.name + ' 向 ' + destination.name + ' 转交 ' + picked.length + ' 条 KR' :
      create ? '新建团队 ' + cleanName : [
        cleanName !== team.name && team.name + ' 更名为 ' + cleanName,
        parent !== team.parent && cleanName + ' 调至 ' + lookup(parent).name,
        membershipChanged && '调整组员',
        changingLead && cleanLead + ' 接任 ' + cleanName + ' 负责人'
      ].filter(Boolean).join('，')
    const added = !move && !people.includes(cleanLead) ? [cleanLead] : []
    if (await applyOrg({ label, teams: nextTeams, changes, people: added })) finish(move ? target : id)
  }

  return <section className="panel org-main org-form">
    <div className="org-bar">
      <h2>{preview ? text('确认调整', 'Confirm changes') : heading}</h2>
      <span className="badge blue">{text('从 ' + monthLabel + '起生效', 'Applies from ' + monthLabel)}</span>
    </div>
    {!preview ? <>
      {move ? <>
        {merge?<p>{text(team.name+' 的成员、下级团队、目标和 '+selectedRows.length+' 条 KR 将并入接收团队。随岗项跟随接收团队 TL，已指定负责人保持不变。','The members, sub-teams, objectives and '+krs(selectedRows.length)+' of '+team.name+' will move into the receiving team. KRs that follow the team lead will follow the lead of the receiving team. Assigned owners stay the same.')}</p>:<p>{text('将 '+team.name+' 的 '+picked.length+' 条 KR 转给其他团队。转交后由接收团队的 TL 负责，可再改选本组成员。','Transfer '+krs(picked.length)+' from '+team.name+' to another team. The lead of the receiving team becomes the owner and can then choose a team member instead.')}</p>}
        <label className="org-field"><Copy en="Receiving team">接收团队</Copy>
          <select value={target} onChange={e => setTarget(e.target.value)}>
            <option value="">{text('选择接收团队', 'Choose a team')}</option>
            {teams.filter(t => !t.virtual && t.id !== team.id && (!merge||t.id!=='eng'&&canBeParent(t))).map(t => <option key={t.id} value={t.id}>{t.name} · {t.lead}</option>)}
          </select>
        </label>
      </> : <>
        <label className="org-field"><Copy en="Team name">团队名称</Copy>
          <input value={name} onChange={e => setName(e.target.value)} placeholder={text('输入团队名称', 'Enter a team name')} />
          {duplicate && <span className="org-warning">{text('该团队名已存在', 'This team name is already in use')}</span>}
        </label>
        {!flat && (create || team.id !== 'eng') && <label className="org-field"><Copy en="Parent team">上级团队</Copy>
          <select value={parent} onChange={e => setParent(e.target.value)}>
            {teams.filter(canBeParent).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>}
        <label className="org-field"><Copy en="Team lead">团队负责人</Copy>
          <input list="org-people" value={lead} onFocus={e => e.target.select()} onChange={e => setLead(e.target.value)}
            placeholder={text('选择已启用的账号', 'Choose an active account')} />
        </label>
        <datalist id="org-people">{people.map(person => <option key={person} value={person} />)}</datalist>
        {cleanLead && !people.includes(cleanLead) && <span className="org-caption muted">{text('请先在管理后台创建并启用账号', 'Create and enable this account in the admin console first')}</span>}
        <details className="org-field" open={!create&&team.id==='eng'||undefined}>
          <summary>{!create&&team.id==='eng'?text('其他 CTO/VP ·','Other CTO/VP ·'):<Copy en="Team members ·">团队成员 ·</Copy>} {members.filter(n=>n!==cleanLead).length}</summary>
          <div className="grid max-h-52 grid-cols-2 gap-1 overflow-auto">
          {people.filter(n=>n!==cleanLead).map(n=><label key={n} className="org-option">
            <input type="checkbox" checked={members.includes(n)} onChange={()=>setMembers(toggle(members,n))}/>{n}
          </label>)}</div>
          <small>{!create&&team.id==='eng'?text('负责人和名单上的人权限相同：发布工程总表、新建和启动季度，也可以直接负责总表 KR。','The lead and everyone listed here act alike: they publish the master, create and start quarters, and can lead master KRs themselves.'):
            text('仅调整团队归属。已指定的 KR 沿用原负责人，如需变更请先交接。', 'This only changes who belongs to the team. Assigned KRs keep their owner. To change an owner, hand over the KR first.')}</small>
        </details>
        {changingLead && <div className="org-impact">
          <b>{text(following.length + ' 条随岗 KR 自动交给 ' + cleanLead, krs(following.length) + ' that ' + (following.length === 1 ? 'follows' : 'follow') + ' the team lead will move to ' + cleanLead)}</b>
          <p>{text(assigned.length - following.length + ' 条指定人员的 KR 默认不变。', krs(assigned.length - following.length) + ' with an assigned owner will not change by default.')}</p>
          {named.length > 0 && <>
            <p>{text('以下 KR 指定了原负责人 ' + team.lead + '，可勾选转给 ' + cleanLead + '，保留指定方式。', 'These KRs are assigned to ' + team.lead + ', the previous lead. Select the ones to transfer to ' + cleanLead + '. They stay assigned by name.')}</p>
            {named.map(r => <label key={r.id} className="org-option">
              <input type="checkbox" checked={handoff.includes(r.id)} onChange={() => setHandoff(toggle(handoff, r.id))} />{tr(r.title)}
            </label>)}
          </>}
        </div>}
      </>}
    </> : <>
      <div className="org-impact">
        {move ? <div className="org-diff"><Copy en="Lead team">主责团队</Copy> <b>{team.name}</b><ArrowRight size={14} /><b>{destination.name}</b></div> :
          [[text('团队成员','Team members'),(team.members||[]).join(text('、',', ')),members.filter(n=>n!==cleanLead).join(text('、',', '))],[text('团队名称', 'Team name'), team.name, cleanName], [text('上级团队', 'Parent team'), lookup(team.parent)?.name, lookup(parent)?.name], [text('团队负责人', 'Team lead'), team.lead, cleanLead]]
            .filter(([, before, after]) => create || before !== after)
            .map(([field, before, after]) => <div className="org-diff" key={field}>
              {field}{!create && <><span>{before || text('无', 'None')}</span><ArrowRight size={14} /></>}<b>{after || text('无', 'None')}</b>
            </div>)}
        {move && pending > 0 && <p>{text('已排除 ' + pending + ' 项待承接 KR。', pending + (pending === 1 ? ' unclaimed KR is' : ' unclaimed KRs are') + ' not included.')}</p>}
        {!create && <p>{merge?text('原团队从生效月起并入新团队。','The team becomes part of the receiving team from the month this applies. '):move ? text('原团队保留。', 'The original team stays. ') : text('未列出的 KR 负责人保持不变。', 'KRs not listed here keep their owner. ')}{text('此前月份和已提交的进展记录不变。', 'Earlier months and submitted progress do not change.')}</p>}
      </div>
      {affected.length > 0 && <>
        <h3>{text(affected.length + ' 条 KR 将调整', krs(affected.length) + ' will change')}</h3>
        {affected.map(r => <div key={r.id} className="org-preview">
          <span>{tr(r.title)}</span>
          <div className="org-diff muted">
            {r.mode === 'lead' ? text('随岗', 'Follows team lead') : text('指定', 'Assigned')} · {r.owner}
            <ArrowRight size={14} /><b>{nextOwner(r)}{move&&(!merge||r.mode==='lead')?text('（随岗）',' (follows team lead)'):''}</b>
          </div>
        </div>)}
      </>}
    </>}
    <div className="org-actions">
      <button className="btn" onClick={preview ? () => setPreview(false) : cancel}>{preview ? text('返回修改', 'Back') : text('取消', 'Cancel')}</button>
      <button className="btn primary" disabled={!allowed} onClick={preview ? confirm : () => setPreview(true)}>
        {preview ? text('确认生效', 'Confirm') : text('预览调整', 'Preview changes')}<ArrowRight size={15} />
      </button>
    </div>
  </section>
}
