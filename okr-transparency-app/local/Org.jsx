import Copy from './Copy'
import React, { useState } from 'react'
import { ArrowRight, ArrowRightLeft, ChevronDown, GitBranch, Pencil, Plus, UserRound } from 'lucide-react'
import { needsTeam } from './model.mjs'
import { directEngineering, isSoftware } from './team-structure.mjs'


export default function Org({ teams, people, rows, month, applyOrg, openGoal, transfer, initialTeam, onSelectTeam, manager, actor, period }) {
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
  const movable = assigned.filter(r => !needsTeam(r))
  const pending = assigned.length - movable.length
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
      <div className="org-caption muted">数字为各团队直接主责的 KR 数量</div>
    </aside>
    {action ? <OrgChange flat={directEngineering(period)} key={[month, team.id, action].join('-')} {...{ action, team, teams, assigned, picked, pending, people, month, applyOrg }}
      cancel={() => setAction('')} finish={selectTeam} /> :
      <section className="panel org-main">
        <div className="org-heading">
          <div className="org-bar">
            <h2>{team.name}</h2>
            {team.id!=='eng'&&<button className="btn small" onClick={()=>setAction('merge')}><Copy en="Merge team">合并团队</Copy></button>}
            <button className="btn small" onClick={() => setAction('edit')}><Pencil size={14} /><Copy en="Edit team">调整团队</Copy></button>
          </div>
          <div className="org-meta">
            <span><UserRound size={15} /><Copy en="Team lead">团队负责人</Copy> <b>{team.lead || '待指定'}</b></span>
            <span><GitBranch size={15} /><Copy en="Parent team">上级团队</Copy> <b>{byId(team.parent)?.name || '无'}</b></span>
            <span>{month} 月</span>
          </div>
        </div>
        <div className="org-bar org-tools">
          <h3>主责 KR · {movable.length}{pending > 0 && <span className="badge amber">另有 {pending} 项待承接</span>}</h3>
          {movable.length > 0 && <button className="btn small" disabled={!picked.length || teams.length < 2}
            onClick={() => setAction('move')}><ArrowRightLeft size={14} /><Copy en="Transfer selected">批量转交</Copy>{picked.length > 0 && ' (' + picked.length + ')'}</button>}
        </div>
        {assigned.length === 0 ? <div className="empty">本月没有由该团队主责的 KR</div> : <>
          {pending > 0 && <div className="org-note">待承接项需逐条核对团队草案，不能批量转交。</div>}
          {movable.length > 0 && <label className="org-select-all">
            <input type="checkbox" checked={picked.length === movable.length}
              ref={el => { if (el) el.indeterminate = picked.length > 0 && picked.length < movable.length }}
              onChange={e => setChecked(e.target.checked ? movable.map(r => r.id) : [])} />
            全选{pending > 0 && '可转交项'}
            <span className="muted">换 TL 时随岗项自动交接，指定人员默认不变</span>
          </label>}
          {assigned.map(r => <div className="org-row" key={r.id}>
            <input type="checkbox" disabled={needsTeam(r)} aria-label={'选择 ' + r.title} checked={checked.includes(r.id)}
              onChange={() => setChecked(toggle(checked, r.id))} />
            <button className="org-title" onClick={() => openGoal(r.id)}>
              {needsTeam(r) ? <span className="badge amber">待承接</span> : r.master && <span className="badge blue"><Copy en="Master">总表</Copy></span>}{r.title}
            </button>
            <div className="org-owner"><span>{r.owner || '待指定'}</span>
              <span className={'badge ' + (r.mode === 'lead' ? 'blue' : '')}>{r.mode === 'lead' ? '随岗' : '指定'}</span>
            </div>
            <button className="btn small ghost" onClick={() => transfer(r.id)}>{needsTeam(r) ? '核对' : '转交'}</button>
          </div>)}
        </>}
      </section>}
  </div>
}

function toggle(ids, id) {
  return ids.includes(id) ? ids.filter(item => item !== id) : [...ids, id]
}

function OrgChange({ flat, action, team, teams, assigned, picked, pending, people, month, applyOrg, cancel, finish }) {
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
  const named = assigned.filter(r => r.mode === 'person' && r.owner === team.lead)
  const transfers = changingLead ? named.filter(r => handoff.includes(r.id)) : []
  const following = changingLead ? assigned.filter(r => r.mode === 'lead') : []
  const affected = move ? selectedRows : [...following, ...transfers]
  const nextOwner = r => merge&&r?.mode==='person'?r.owner:move ? destination.lead : cleanLead
  const heading = merge?'合并团队':create ? '新建团队' : (move ? '批量转交 KR' : '调整团队')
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
      <h2>{preview ? '确认调整' : heading}</h2>
      <span className="badge blue">从 {month} 月起生效</span>
    </div>
    {!preview ? <>
      {move ? <>
        {merge?<p>{team.name} 的成员、下级团队、目标和 {picked.length} 条 KR 将并入接收团队。随岗项跟随接收团队 TL，已指定负责人保持不变。</p>:<p>将 {team.name} 的 {picked.length} 条 KR 转给其他团队。转交后由接收团队的 TL 负责，可再改选本组成员。</p>}
        <label className="org-field"><Copy en="Receiving team">接收团队</Copy>
          <select value={target} onChange={e => setTarget(e.target.value)}>
            <option value="">选择接收团队</option>
            {teams.filter(t => !t.virtual && t.id !== team.id && (!merge||t.id!=='eng'&&canBeParent(t))).map(t => <option key={t.id} value={t.id}>{t.name} · {t.lead}</option>)}
          </select>
        </label>
      </> : <>
        <label className="org-field"><Copy en="Team name">团队名称</Copy>
          <input value={name} onChange={e => setName(e.target.value)} placeholder="输入团队名称" />
          {duplicate && <span className="org-warning">该团队名已存在</span>}
        </label>
        {!flat && (create || team.id !== 'eng') && <label className="org-field"><Copy en="Parent team">上级团队</Copy>
          <select value={parent} onChange={e => setParent(e.target.value)}>
            {teams.filter(canBeParent).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>}
        <label className="org-field"><Copy en="Team lead">团队负责人</Copy>
          <input list="org-people" value={lead} onFocus={e => e.target.select()} onChange={e => setLead(e.target.value)}
            placeholder="选择已启用的账号" />
        </label>
        <datalist id="org-people">{people.map(person => <option key={person} value={person} />)}</datalist>
        {cleanLead && !people.includes(cleanLead) && <span className="org-caption muted">请先在管理后台创建并启用账号</span>}
        {team.id!=='eng'&&<details className="org-field">
          <summary><Copy en="Team members ·">团队成员 ·</Copy> {members.filter(n=>n!==cleanLead).length}</summary>
          <div className="grid max-h-52 grid-cols-2 gap-1 overflow-auto">
          {people.filter(n=>n!==cleanLead).map(n=><label key={n} className="org-option">
            <input type="checkbox" checked={members.includes(n)} onChange={()=>setMembers(toggle(members,n))}/>{n}
          </label>)}</div>
          <small>仅调整团队归属。已指定的 KR 沿用原负责人，如需变更请先交接。</small>
        </details>}
        {changingLead && <div className="org-impact">
          <b>{following.length} 条随岗 KR 自动交给 {cleanLead}</b>
          <p>{assigned.length - following.length} 条指定人员的 KR 默认不变。</p>
          {named.length > 0 && <>
            <p>以下 KR 指定了原负责人 {team.lead}，可勾选转给 {cleanLead}，保留指定方式。</p>
            {named.map(r => <label key={r.id} className="org-option">
              <input type="checkbox" checked={handoff.includes(r.id)} onChange={() => setHandoff(toggle(handoff, r.id))} />{r.title}
            </label>)}
          </>}
        </div>}
      </>}
    </> : <>
      <div className="org-impact">
        {move ? <div className="org-diff"><Copy en="Lead team">主责团队</Copy> <b>{team.name}</b><ArrowRight size={14} /><b>{destination.name}</b></div> :
          [['团队成员',(team.members||[]).join('、'),members.filter(n=>n!==cleanLead).join('、')],['团队名称', team.name, cleanName], ['上级团队', lookup(team.parent)?.name, lookup(parent)?.name], ['团队负责人', team.lead, cleanLead]]
            .filter(([, before, after]) => create || before !== after)
            .map(([field, before, after]) => <div className="org-diff" key={field}>
              {field}{!create && <><span>{before || '无'}</span><ArrowRight size={14} /></>}<b>{after || '无'}</b>
            </div>)}
        {move && pending > 0 && <p>已排除 {pending} 项待承接 KR。</p>}
        {!create && <p>{merge?'原团队从生效月起并入新团队。':move ? '原团队保留。' : '未列出的 KR 负责人保持不变。'}此前月份和已提交的进展记录不变。</p>}
      </div>
      {affected.length > 0 && <>
        <h3>{affected.length} 条 KR 将调整</h3>
        {affected.map(r => <div key={r.id} className="org-preview">
          <span>{r.title}</span>
          <div className="org-diff muted">
            {r.mode === 'lead' ? '随岗' : '指定'} · {r.owner}
            <ArrowRight size={14} /><b>{nextOwner(r)}{move&&(!merge||r.mode==='lead')?'（随岗）':''}</b>
          </div>
        </div>)}
      </>}
    </>}
    <div className="org-actions">
      <button className="btn" onClick={preview ? () => setPreview(false) : cancel}>{preview ? '返回修改' : '取消'}</button>
      <button className="btn primary" disabled={!allowed} onClick={preview ? confirm : () => setPreview(true)}>
        {preview ? '确认生效' : '预览调整'}<ArrowRight size={15} />
      </button>
    </div>
  </section>
}
