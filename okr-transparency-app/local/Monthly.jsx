import React, { useEffect, useState } from 'react'
import { Check, ChevronDown, ChevronUp, Copy, Equal, Pencil, RotateCcw, Search, Send } from 'lucide-react'
import { canWrite, canConfirm, required, due, acceptanceConflict, laterIssue } from './model.mjs'
import { carryOver, conflict, prepare, progressOnly, startDraft } from './reports.js'
import { useDraftStatus } from './client'


const flagged = r => !!(r?.risk || r?.decision)
const errorsEn = {
  '完成度低于 100%，请说明验收例外原因': 'Explain why this is accepted below 100% completion.',
  '跟进事项或验收状态已变化，请重新核对。': 'The follow-up items or acceptance status have changed. Check them again.',
  '当前身份不能确认解决或验收': 'Only the person in charge or a lead may confirm this change.',
  '请在最新进展月确认验收': 'Please accept the deliverable in its latest reported month.',
  '验收标准有变，请按新标准核对草稿。': 'Review your draft against the new acceptance criteria.',
  '这个月已有其他提交，请核对两个版本。': 'Another update was submitted for this month. Compare both versions.',
  '沿用的上月记录已变化，请重新核对。': 'Last month’s update changed. Check the values before submitting.',
  '请填写实际结果': 'Enter the actual result.',
  '完成度须在 0 到 100 之间': 'Completion must be between 0 and 100%.',
  '责任已调整，请重新核对': 'The owner changed. Check access before submitting.',
  '此行已被更新，请核对最新内容': 'Review the latest changes to this KR.',
  '验收口径有变化，请核对后再提交': 'Review the new criteria before submitting.',
  '上月结果已变更，请重新核对后再沿用': 'Check last month’s results before reusing them.',
  '请核对实际值和百分比': 'Check the result and percentage.',
  '记录已变化，请重新核对': 'This update changed. Check it again.',
  '该项已验收，请先恢复月度更新': 'This KR is accepted. Resume updates first.',
  '跟进事项有变化，请重新核对': 'The follow-up items have changed. Check them again.',
  '单项内容请控制在 2000 字以内': 'Keep each entry within 2,000 characters.'
}
const manual = { same: false, sourceVersion: null }

function Result({ report, label, t, tr, monthLabel, issues = [] }) {
  if (!report) return <span className="muted">{t('暂无上次记录', 'No previous update')}</span>
  return <div className="mon-result">
    <div className="mon-meta">{label || monthLabel(report.month)}
      {report.pct != null && <strong>{report.pct}%</strong>}
      {report.same && <span>{t('无变化', 'Unchanged')}</span>}
    </div>
    <div>{report.actual && tr(report.actual)}</div>
    {issues.map(i => <div key={i.id} className={i.kind==='risk'?'mon-risk':'mon-decision'}>
      {monthLabel(i.month)} {i.kind==='risk'?t('风险','Risk'):t('待决策','Decision needed')} · {tr(i.text)}
    </div>)}
  </div>
}

function ReadOnlyDraft({ draft, reset, notify, t, tr, accepted }) {
  const [fallback, setFallback] = useState(false)
  const text = [draft.title, draft.actual, draft.pct !== '' && draft.pct != null && draft.pct + '%',
    draft.risk && t('风险 · ', 'Risk · ') + draft.risk, draft.decision && t('待决策 · ', 'Decision needed · ') + draft.decision].filter(Boolean).join('\n')
  async function copy() {
    try { await navigator.clipboard.writeText(text); notify(t('已复制草稿', 'Draft copied')) }
    catch { setFallback(true) }
  }
  return <div className="mon-locked">
    <strong>{draft.title && tr(draft.title)}</strong>
    <div role="alert" className="mon-error">{accepted?t('该项已验收，草稿可复制或撤销。','Already accepted. Copy or discard this draft.'):t('更新权限已变化，草稿仍可复制或撤销，无法提交。', 'Your access changed. You may copy or discard this draft, but cannot submit it.')}</div>
    <textarea readOnly rows={3} aria-label={t('只读草稿','Read-only draft')} value={text} onFocus={e => e.target.select()}/>
    <div className="mon-tools">
      <button className="btn small" onClick={copy}><Copy/>{t('复制草稿', 'Copy draft')}</button>
      <button className="mon-text" onClick={reset}>{t('撤销草稿', 'Discard draft')}</button>
      {fallback && <span>{t('请选中上方内容手动复制', 'Select the text above to copy it manually.')}</span>}
    </div>
  </div>
}

function Editor({ row, draft, error, change, reset, reuse, quick, t, tr, monthLabel, mayConfirm, db, month, actor, stillValid }) {
  const value = draft || startDraft(row)
  const [expanded, setExpanded] = useState(null)
  const more = expanded ?? flagged(value)
  const resolved = value.resolved || []
  const issue = conflict(row, draft)
  const existing = ['risk','decision'].some(kind => value[kind]?.trim() && laterIssue(db,row.id,month,kind,value[kind].trim()))
  const fields = (key, placeholder) => ({
    value: value[key], placeholder, onChange: e => change({ [key]: e.target.value })
  })
  return <div className="mon-editor">
    {!canWrite(row, actor) && <div className="mon-caption">{t('代 '+row.owner+' 填写，负责人不变，记录会注明由你提交。','Filing for '+row.owner+'. The owner stays the same and the record shows you submitted it.')}</div>}
    {row.review && <div className="mon-risk">{t('验收标准已变，请核对原内容是否仍然有效。', 'The criteria changed. Check whether this result still holds.')}
      {!draft && <button className="mon-text" onClick={stillValid}><Check size={14}/>{t('仍然有效','Still valid')}</button>}</div>}
    <div className="mon-inputs">
      <textarea rows={quick ? 3 : 2} autoFocus={quick} aria-label={tr(row.title) + t(' 实际结果', ' Actual result')} placeholder={t('一句话说明 ' + monthLabel(month) + '实际结果','Summarize results for ' + monthLabel(month))}
        value={value.actual} onChange={e => change({ actual: e.target.value, ...manual })}/>
      <label className="mon-pct"><input aria-label={tr(row.title) + t(' 完成度（选填）', ' Completion (optional)')} type="number" min="0" max="100" step="any"
        placeholder={t('选填','Opt.')} value={value.pct} onChange={e => change({ pct: e.target.value, ...manual })}/><span>%</span></label>
    </div>
    <div className="mon-tools">
      {reuse && <button className="mon-text" onClick={reuse}><Equal size={14}/>{t('沿用 ', 'Reuse ')}{monthLabel(row.previous.month)}</button>}
      {reuse && flagged(row) && <span>{t('上月事项需人工核对', 'Review last month’s concerns')}</span>}
      {draft?.same && row.previous && <span className="mon-same"><Check size={14}/>{t('已沿用 ', 'Reused ')}{monthLabel(row.previous.month)}</span>}
      <button className="mon-text" aria-expanded={more} onClick={() => setExpanded(!more)}>
        {more ? <ChevronUp size={14}/> : <ChevronDown size={14}/>}{t('风险 / 待决策', 'Risk / decision')}{!more && flagged(value) ? t(' · 有内容',' · Added') : ''}</button>
      {draft && <button className="mon-text" onClick={reset}><RotateCcw size={13}/>{t('撤销草稿', 'Discard draft')}</button>}
    </div>
    {draft?.same && flagged(row) && <div className="mon-risk">{t('请核对是否仍需跟进，未确认解决的事项会继续保留。', 'Unresolved items will stay open.')}</div>}
    {row.issues.map(item=>{
      const checked=resolved.includes(item.id)
      const label=item.kind==='risk'?t('风险','Risk'):t('待决策','Decision needed')
      return <div key={item.id} className="flex flex-wrap items-center justify-between gap-1.5 border-t border-slate-200 py-1.5 text-xs">
        <span className={checked?'text-slate-500 line-through':'text-amber-800'}>{monthLabel(item.month)} {label} · {tr(item.text)}</span>
        {mayConfirm&&<button type="button" className="mon-text" aria-pressed={checked}
          onClick={()=>change({resolved:checked?resolved.filter(id=>id!==item.id):[...resolved,item.id]})}>
          {checked?t('提交后解决 · 撤销','Will resolve · Undo'):t('标为已解决','Mark resolved')}</button>}
      </div>
    })}
    {/* Keep an explicit acceptance on an older draft visible and reversible. */}
    {value.accept&&mayConfirm&&<label className="mt-1 inline-flex items-center gap-1.5 text-xs text-slate-700">
      <input type="checkbox" checked={!!value.accept} onChange={e=>change({accept:e.target.checked,acceptNote:''})}/>
      {t('确认验收完成，次月起免更新','Confirm acceptance. No more reports from next month.')}
    </label>}
    {mayConfirm && value.accept && acceptanceConflict(value.pct) && <label className="mon-risk mon-exception">
      {t('完成度低于 100%。请核对数值，如按例外验收，请说明原因。','Completion is below 100%. Check the value or explain the exception.')}
      <input aria-label={t('验收例外原因','Acceptance exception reason')} value={value.acceptNote || ''}
        placeholder={t('说明验收例外原因','Reason for acceptance')} onChange={e=>change({acceptNote:e.target.value})}/>
    </label>}
    {more && <div className="mon-extra">
      <label>{row.risk?t('补充风险','New risk'):t('风险','Risk')}<input {...fields('risk',t('可能影响交付的事项','What could affect delivery?'))}/></label>
      <label>{row.decision?t('新增待决策','New decision needed'):t('待决策','Decision needed')}<input {...fields('decision',t('需要谁决定什么','Who needs to decide what?'))}/></label>
    </div>}
    {existing && <div className="mon-caption">{t('后续月份已有同名事项，将沿用原处理记录。若为不同问题，请区分描述。','A later month has the same item. Its resolution will be kept. Use different wording for a separate issue.')}</div>}
    {issue ? <div className="mon-error" role="alert">{t(issue, errorsEn[issue] || issue)}
      {draft.criteriaKey !== row.criteriaKey && <p>{t('当前标准 · ', 'Current criteria · ')}{row.criterion && tr(row.criterion)}</p>}
      {draft.version !== (row.report?.version || 0) && <Result {...{t, tr, monthLabel}} report={row.report} label={t('最新提交','Latest update')}/>}
      {draft.same && <Result {...{t, tr, monthLabel}} report={row.previous} label={t('最新上月记录','Latest prior result')}/>}
      <div className="mon-tools">
        <button className="btn small" onClick={reset}>{t('放弃草稿', 'Discard draft')}</button>
        <button className="btn small" onClick={() => change({ ...manual, version: row.report?.version || 0,
          criteriaKey: row.criteriaKey, title: row.title, criterion: row.criterion, followKey:row.followKey, resolved:[], accept:false, acceptNote:'' })}>{t('已核对，保留我的填值', 'Keep my values')}</button>
      </div>
    </div> : error && <div className="mon-error" role="alert">{t(error, errorsEn[error] || error)}</div>}
  </div>
}

export default function Monthly({ ctx, quickId, inline = false, onClose }) {
  const rows = [...ctx.rows, ...(ctx.allPersonal || ctx.personalRows || [])]
  const { actor, month, teams, scopeRows = rows, submit, close, notify, drafts, setDrafts, monthLabel, tr } = ctx
  const t = (zh, en) => ctx.english ? en : zh
  const status = useDraftStatus('progress:' + month)
  const saved = { saved: t('草稿已保留','Draft saved'), pending: t('正在保存','Saving…'), saving: t('正在保存','Saving…'),
    signin: t('登录已过期，内容还在本页。请在新标签页打开本站登录','Signed out. The text stays on this page. Sign in on a new tab.'),
    failed: t('草稿未保存','Draft not saved') }[status] || t('网络中断，内容还在本页，恢复后自动保存','Offline. Saves when the connection is back.')
  const [tab, setTab] = useState(ctx.modal?.kind === 'drafts' ? 'drafts' : 'due')
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState({})
  const [errors, setErrors] = useState({})
  const [selection, setSelection] = useState({})
  const [summary, setSummary] = useState('')
  const [sending, setSending] = useState(false)
  const finish = onClose || close
  const all = new Map(rows.map(r => [r.id, r]))
  const duplicateTitle = row => rows.some(other => other.id !== row.id && other.title === row.title)
  const writable = ctx.mayFill
  // Batches list a person's own work. Filing for someone else is one KR at a time.
  const assigned = scopeRows.filter(r => !r.accepted && canWrite(r, actor))
  const expected=scopeRows.filter(required)
  const pending = assigned.filter(due)
  const ids = Object.keys(drafts)
  useEffect(() => {
    const next = { ...drafts }
    let changed = false
    for (const id of ids) {
      const row = all.get(id)
      if (row && canConfirm(row,teams,actor,ctx.power)) continue
      next[id] = progressOnly(drafts[id])
      if (next[id] !== drafts[id]) changed = true
    }
    if (!changed) return
    setDrafts(next)
    notify(t('权限已变化，验收或解决标记已撤销，进展内容已保留。','Access changed. Sign-off and resolution selections were cleared. The draft is safe.'))
  }, [actor, teams, drafts, ctx.db])
  const locked = ids.filter(id => !writable(all.get(id)))
  const teamName = row => teams.find(t => t.id === row.team)?.name || ''
  const tabs = [
    ['due', t('待更新', 'Pending'), pending.map(r => r.id)],
    ['all', t('全部可更新', 'All editable'), assigned.map(r => r.id)],
    ['drafts', t('草稿', 'Drafts'), ids]
  ]
  const search = query.trim().toLowerCase()
  const visible = quickId ? [quickId] : tabs.find(([key]) => key === tab)[2].filter(id => {
    const row = all.get(id)
    return !search || [id, drafts[id]?.title, row?.title, row?.owner, row?.criterion, row?.group, row?.boardGroup, row && teamName(row),
      ...[row?.title, row?.criterion, row?.group, row?.boardGroup].filter(Boolean).map(tr)]
      .join(' ').toLowerCase().includes(search)
  })
  const groups = new Map()
  for (const id of visible) {
    const row = all.get(id)
    const group = (ctx.master && row?.boardGroup) || row?.group || t('其他成果', 'Other results')
    if (!groups.has(group)) groups.set(group, [])
    groups.get(group).push(id)
  }
  const eligible = visible.filter(id => {
    const r = all.get(id)
    return writable(r) && !drafts[id] && !r.report && r.canReuse && r.previous?.month === month - 1
  })
  const batch = eligible.filter(id => !flagged(all.get(id)))
  const chosen = batch.filter(id => selection[id] === all.get(id).previous.version)
  const targets = visible.filter(id => drafts[id] && writable(all.get(id)))
  const hidden = quickId ? 0 : ids.filter(id => !visible.includes(id)).length

  function change(id, fields) {
    const next = { ...drafts }
    if (!fields) delete next[id]
    else {
      const base = startDraft(all.get(id))
      const draft = { ...(drafts[id] || base), ...fields }
      if (Object.keys(base).every(key => String(base[key]) === String(draft[key]))) delete next[id]
      else next[id] = draft
    }
    setDrafts(next)
    setErrors({ ...errors, [id]: '' })
    setSummary('')
  }
  function reuse(list) {
    const next = { ...drafts }
    for (const id of list) next[id] = carryOver(all.get(id))
    setDrafts(next)
    setSelection({})
    setSummary('')
  }
  async function save(edited = drafts, list = targets) {
    const items = [], invalid = {}
    for (const id of list) {
      const row = all.get(id)
      const { item, error } = prepare(row, edited[id], canConfirm(row,teams,actor,ctx.power))
      if (error) invalid[id] = error
      else items.push(item)
    }
    setSending(true)
    const result = items.length ? await submit(items) : { ok: [], errors: {} }
    setSending(false)
    // Only what was sent is done with. Text typed meanwhile, here or in another tab, stays.
    setDrafts(now => {
      const remaining = { ...now }
      for (const id of result.ok) if (JSON.stringify(remaining[id]) === JSON.stringify(edited[id])) delete remaining[id]
      return remaining
    })
    const issues = { ...invalid, ...result.errors }
    const failed = Object.keys(issues).length
    const message = t('已提交 ' + result.ok.length + ' 条' + (failed ? '，' + failed + ' 条未提交，请核对' : ''),
      result.ok.length + ' submitted' + (failed ? ', ' + failed + (failed===1 ? ' needs review' : ' need review') : ''))
    setErrors(issues)
    setSummary(message)
    notify(message, !!failed)
    if (quickId && !failed) finish()
    else setEditing({})
  }

  return <div className={'mon-wrap' + (inline ? ' mon-inline' : quickId ? ' mon-quick' : '')}>
    {ctx.english && <style>{'.workflow .mon-quick .mon-editor::before{content:"Actual result · completion optional"}@media(max-width:940px){.workflow .mon-last .mon-meta::before{content:"Previous update"}}'}</style>}
    {!quickId && <>
      <div className="mon-head">
        <div><strong>{pending.length?t(monthLabel(month)+'还需更新 '+pending.length+' 条',pending.length+(pending.length===1?' update':' updates')+' due for '+monthLabel(month)):month>ctx.thisMonth?t(monthLabel(month)+'还没开始',monthLabel(month)+' has not started yet'):t(monthLabel(month)+'已全部更新','All updates for '+monthLabel(month)+' submitted')}</strong></div>
      </div>
      <div className="mon-tabs">{tabs.map(([key, label, list]) =>
        <button key={key} aria-pressed={tab === key} onClick={() => setTab(key)}>{label} <span>{list.length}</span></button>)}</div>
      {tab === 'drafts' && <div className="mon-caption">{t(monthLabel(month)+'的全部草稿。已失去更新权限的草稿不会提交。', 'All drafts for '+monthLabel(month)+'. Read-only drafts will not be submitted.')}</div>}
      {tab !== 'drafts' && locked.length > 0 && <button className="mon-text mon-caption" onClick={() => { setTab('drafts'); setQuery('') }}>
        {locked.length}{t(' 条草稿的权限已变化，查看并复制',(locked.length===1?' read-only draft':' read-only drafts')+' · View and copy')}</button>}
      {!!batch.length && <div className="mon-batch">
        <label><input type="checkbox" checked={chosen.length === batch.length}
          onChange={e => setSelection(e.target.checked ? Object.fromEntries(batch.map(id => [id, all.get(id).previous.version])) : {})}/>
          {t('全选可批量沿用项','Select all eligible')} ({batch.length})</label>
        <button className="btn small" disabled={!chosen.length} onClick={() => reuse(chosen)}>{t('沿用 ', 'Reuse ')}{monthLabel(month - 1)} ({chosen.length})</button>
        {batch.length < eligible.length && <span>{t('上月有风险或待决策的条目需单独核对', 'Review flagged KRs individually.')}</span>}
      </div>}
      <div className="mon-grid mon-labels"><span>{t('关键结果 / 主责人','KR / owner')}</span><span>{t('参考记录','Previous result')}</span><span>{monthLabel(month)}{t('实际结果 · 完成度选填',' result · completion optional')}</span></div>
    </>}
    {[...groups].map(([name, groupIds]) => <React.Fragment key={name}>
      {!quickId && <div className="mon-group">{tr(name)} <span>{groupIds.length} {ctx.english && groupIds.length!==1 ? 'KRs' : 'KR'}</span></div>}
      {groupIds.map(id => {
      const row = all.get(id), draft = drafts[id]
      const reset = () => change(id, null)
      if (!writable(row)) return draft ? <ReadOnlyDraft key={id} {...{ draft, reset, notify, t, tr }} accepted={row?.accepted}/> :
        quickId ? <p className="empty">{row?.accepted?t('该项已验收，无需重复更新。','Already accepted.'):t('当前无法更新此项。','Not editable.')}</p> : null
      const editingNow = quickId || due(row) || draft || editing[id]
      return <article key={id} className={'mon-grid mon-row' + (draft ? ' mon-changed' : '')}>
        {!inline && <div>
          <div className="mon-meta">
            {!quickId && batch.includes(id) && <input type="checkbox" aria-label={t('选择沿用 ', 'Reuse ') + tr(row.title)}
              checked={chosen.includes(id)} onChange={e => setSelection({ ...selection, [id]: e.target.checked ? row.previous.version : null })}/>}
            {(row.master || row.personal) && <span className="badge blue">{row.personal ? t('个人','Personal') : t('总表','Master')}</span>}
            <span className={'badge ' + (row.review || draft ? 'amber' : row.report ? 'green' : '')}>
              {row.review ? t('待复核','Needs review') : draft ? t('草稿','Draft') : row.report ? t('已更新','Updated') : t('待更新','Pending')}</span>
            <span>{teamName(row)} · {row.owner}</span>
          </div>
          <strong className="mon-title">{tr(row.title)}</strong>
          {row.criterion&&<details open={!!quickId || !!row.review || duplicateTitle(row)}><summary>{t('验收标准', 'Acceptance criteria')}</summary>{tr(row.criterion)}</details>}

        </div>}
        <div className="mon-last"><Result {...{t, tr, monthLabel}} report={row.review ? row.report : row.previous} label={row.review ? t('原标准下的提交','Previous criteria') : ''}/></div>
        {editingNow ? <Editor {...{ row, draft, reset, t, tr, monthLabel, month }} db={ctx.db} error={errors[id]} quick={!!quickId} mayConfirm={canConfirm(row,teams,actor,ctx.power)}
          actor={actor} stillValid={() => save({ [id]: startDraft(row) }, [id])}
          change={fields => change(id, fields)} reuse={eligible.includes(id) ? () => reuse([id]) : null}/> :
          <div className="mon-done"><Result {...{t, tr, monthLabel}} report={row.report} issues={row.issues}/><button className="btn small" onClick={() => setEditing({ ...editing, [id]: true })}><Pencil/>{t('修正', 'Revise')}</button></div>}
      </article>
      })}
    </React.Fragment>)}
    {!visible.length && <div className="empty mon-empty">{search ? t('没有匹配的关键结果','No matching KRs') : tab === 'drafts' ? t('暂无草稿','No drafts') :
      tab === 'due' && assigned.length ? t('我的关键结果'+monthLabel(month)+'已全部更新','All your KRs are updated for '+monthLabel(month)) : t('当前范围内没有可更新项','No editable KRs in this view')}
      {search && <button className="mon-text" onClick={() => setQuery('')}>{t('清除搜索', 'Clear search')}</button>}
      {!search && tab === 'due' && !!assigned.length && <button className="mon-text" onClick={() => setTab('all')}>{t('查看全部可更新项', 'View all editable KRs')}</button>}
    </div>}
    <div className="mon-save">
      <div aria-live="polite">{targets.length && !['saved','pending','saving'].includes(status) ? <span className="mon-error" role="alert">{saved}</span> : summary || (targets.length ? saved : '')}
        {hidden > 0 && <button className="mon-text" onClick={() => { setTab('drafts'); setQuery('') }}>{t('查看 ' + hidden + ' 条隐藏的修改','Show ' + hidden + (hidden===1 ? ' hidden change' : ' hidden changes'))}</button>}</div>
      <div>
        <button className="btn" onClick={finish}>{t('返回', 'Back')}</button>
        <button className="btn primary" disabled={!targets.length || sending} onClick={() => save()}><Send/>{sending ? t('提交中…','Submitting…') : inline ? t('提交 ' + monthLabel(month) + '进展','Submit ' + monthLabel(month) + ' update') : quickId ? t('提交','Submit') :
          t('提交当前可见修改','Submit visible changes') + ' (' + targets.length + ')'}</button>
      </div>
    </div>
  </div>
}
