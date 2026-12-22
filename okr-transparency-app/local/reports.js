import { acceptanceConflict } from './model.mjs'

// Drafts capture the versions the author actually saw, including any copied source.
// After a change of criteria the previous answer is the starting point, not a blank form.
export function startDraft(row) {
  const value = row.report
  return {
    title: row.title, criterion: row.criterion, criteriaKey: row.criteriaKey,
    version: row.report?.version || 0, sourceVersion: null, same: false,
    actual: value?.actual || '', pct: value?.pct ?? '',
    risk: '', decision: '', resolved: [], accept: false, acceptNote: '', followKey: row.followKey
  }
}

export function carryOver(row) {
  const { actual, pct, version } = row.previous
  return { ...startDraft(row), actual, pct: pct ?? '',
    same: true, sourceVersion: version }
}

export function conflict(row, draft) {
  if (!draft) return ''
  if (draft.criteriaKey !== row.criteriaKey) return '验收标准有变，请按新标准核对草稿。'
  if (draft.version !== (row.report?.version || 0)) return '本月已有其他提交，请核对两个版本。'
  if (draft.followKey !== undefined && draft.followKey !== row.followKey) return '跟进事项或验收状态已变化，请重新核对。'
  if (draft.same && (!row.canReuse || draft.sourceVersion !== row.previous?.version))
    return '沿用的上月记录已变化，请重新核对。'
  return ''
}

export function progressOnly(draft) {
  if (!draft.accept && !draft.resolved?.length && !draft.acceptNote) return draft
  return { ...draft, resolved: [], accept: false, acceptNote: '' }
}

export function prepare(row, draft, mayConfirm = true) {
  if (!mayConfirm) draft = progressOnly(draft)
  const error = conflict(row, draft)
  if (error) return { error }
  const { actual, risk, decision, same, version, criteriaKey, sourceVersion, resolved, accept, followKey } = draft
  if (!actual.trim()) return { error: '请填写本月实际结果' }
  const pct = draft.pct === '' || draft.pct == null ? null : Number(draft.pct)
  if (pct !== null && (!Number.isFinite(pct) || pct < 0 || pct > 100))
    return { error: '完成度须在 0 到 100 之间' }
  const acceptNote = accept && acceptanceConflict(pct) ? draft.acceptNote?.trim() : ''
  if (accept && acceptanceConflict(pct) && !acceptNote)
    return { error: '完成度低于 100%，请说明验收例外原因' }
  return { item: { id: row.id, actual: actual.trim(), pct, risk: risk.trim(), decision: decision.trim(),
    same, version, criteriaKey, sourceVersion, resolved, accept, acceptNote, followKey } }
}
