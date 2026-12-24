import React, { useEffect, useState } from 'react'
import { fillLabel, ProgressPicker, owedBy, progressSummary, scoredShare, startLabel, supportLabel, Supporters } from './Progress'
import { CalendarDays, ChartNoAxesColumn, ChevronDown, ChevronRight, CircleHelp, FilePenLine, Flag, History, ListCollapse, ListFilter, Minimize2, PencilLine, Plus, Presentation, TrendingUp, TriangleAlert, UserRound, UsersRound, X } from 'lucide-react'
import { MemberName } from "@lab/local"
import {Quarter} from '@/app/engineering/quarter'
import {Overview,scoreStatus} from '@/app/engineering/overview'
import { ProgressTrack } from '@/app/engineering/monthly'
import b from '@/app/engineering/board.module.css'
import q from '@/app/engineering/quarter.module.css'
import s from '@/app/engineering/monthly.module.css'
import local from './Engineering.module.css'
import { canWrite, filed, required, due, scopeTeam, needsTeam, planOwner, clean, watch } from './model.mjs'

// The published table requires a score. Here a written report can have no percentage.
const pct = n => n == null ? '—' : Number(n.toFixed(1)) + '%'
const signed = n => (n > 0 ? '+' : '') + Number(n.toFixed(1))
function average(items, read) {
  const scores = items.map(read).filter(Number.isFinite)
  return scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null
}
// Compare months at their closing dates, using the actual length of the selected quarter.
function monthEnd(ctx) {
  const year = Number(ctx.period.slice(0, 4))
  const start = Date.UTC(year, ctx.calendarMonth(1) - 1, 1)
  const end = Date.UTC(year, ctx.calendarMonth(3), 1)
  const through = Date.UTC(year, ctx.calendarMonth(ctx.reportMonth), 1)
  const date = new Date(through - 1)
  return { elapsed: Math.round(100 * (through - start) / (end - start)), asOf: (date.getUTCMonth() + 1) + '/' + date.getUTCDate() }
}
function meanLabel(items, t) {
  if (!items.length) return t('免更新', 'No updates required')
  const n = items.filter(g => Number.isFinite(g.score)).length
  const title = !n ? t('暂无计分', 'No scores') : n < items.length
    ? t('已计分项均值', 'Scored average') : t('平均完成度', 'Avg completion')
  return title + ' · ' + n + '/' + items.length
}
function coverage(items, t) {
  return items.length ? t('已更新 ', 'Updated ') + items.filter(filed).length + '/' + items.length
    : t('已验收，无需更新', 'Accepted · no update due')
}
// Each open issue was written on its own, so it is also translated on its own.
const openText = (g, kind, tr) => g.issues.filter(i => i.kind === kind).map(i => tr(i.text)).join(' / ')
function reportNote(g, ctx) {
  const t = (zh, en) => ctx.english ? en : zh
  const accepted = g.accepted && ctx.monthLabel(g.accepted.month) + t('已验收', ' accepted')
  const issues = g.issues.map(i => ctx.monthLabel(i.month) +
    (i.kind === 'decision' ? t('待决策', ' decision needed') : t('风险', ' risk')) + ' · ' + ctx.tr(i.text))
  const result = g.terminated ? ctx.tr(g.reason) : needsTeam(g)?t('待分配','Unassigned'):g.exempt ? ctx.tr((g.accepted || g.last)?.actual || '') : g.startsLater ? startLabel(ctx) : g.review ? t('验收标准有变，需复核', 'Criteria changed. Review required.') :
    filed(g) ? ctx.tr(g.report.actual) : t('待更新', 'Pending') + owedBy(g, ctx.english)
  return [accepted, ...issues, result].filter(Boolean).join(' · ')
}
function weighted(rows,read) {
  const scored=rows.filter(r=>Number.isFinite(read(r)))
  const sum=scored.reduce((n,r)=>n+(r.weight??1),0)
  return sum?scored.reduce((n,r)=>n+read(r)*(r.weight??1),0)/sum:null
}
function groupMean(rows) {
  const active = rows.filter(required)
  return weighted(active, r => r.score)
}
const groupOf = g => g.boardGroup || g.group
// A stopped KR no longer waits for a team.
const unassigned = g => needsTeam(g) && !g.terminated
function displayGroups(ctx, master) {
  const visible = new Set(ctx.scopeRows.map(g => g.id))
  return clean(master.map(groupOf)).map((name, i) => ({
    id: 'O' + (i + 1), name, label:ctx.tr(name),
    rows: master.filter(g => groupOf(g) === name).map((g, index) => {
      // The criteria can have changed since the month on show.
      const score = required(g) && filed(g) && g.report.criteriaKey === g.criteriaKey ? g.report.pct : null
      const prior = g.previous?.month === ctx.reportMonth - 1 && g.previous.criteriaKey === g.criteriaKey ? g.previous.pct : null
      return { ...g, number: index + 1, title:ctx.tr(g.title),
        goal:ctx.tr(g.criterion),
        score, prior, delta: score != null && prior != null ? score - prior : null,
        watch: watch(g) }
    }).filter(g => visible.has(g.id))
  }))
}

export default function Engineering({ ctx }) {
  const { rows, teams, month, english, tab, meeting, setMeeting, filter, setFilter, open, canPlan, actor } = ctx
  const t = (zh, en) => english ? en : zh
  const master = rows.filter(g => g.master)
  const groups = displayGroups(ctx, master)
  const visible = groups.filter(g => g.rows.length)
  const shown = visible.flatMap(g => g.rows)
  const people = clean(master.map(planOwner))
  const teamName = id => id === 'waiting' ? t('待确认团队', 'Unassigned') : teams.find(x => x.id === id)?.name || id
  const ownerName = name => english && name === '待确认' ? 'TBD' : name
  const folded = filter.collapsed || []
  const allClosed = !!visible.length && visible.every(g => folded.includes(g.name))
  const monthly = ctx.db.stage!=='setting' && (tab === 'monthly' || meeting)
  const choices = [['all', t('全部状态', 'All statuses')], ['done', t('已更新', 'Updated')], ['due', t('待更新', 'Pending')],
    ['risk', t('需关注', 'Needs attention')], ['stopped', t('已终止','Stopped')], ['accepted', t('已验收', 'Accepted')], ['exempt', t('免更新', 'No update due')], ['waiting', t('待确认团队', 'Unassigned team')]]
  const scope = [filter.org && teamName(filter.org), ownerName(filter.owner), ctx.tr(filter.group),
    filter.status !== 'all' && choices.find(([id]) => id === filter.status)?.[1], filter.q].filter(Boolean).join(' · ')
  const reset = () => setFilter({ q: '', org: '', owner: '', status: 'all', group: '', metric:'', collapsed: [] })
  function toggleMeeting() {
    setMeeting(!meeting)
    window.scrollTo(0, 0)
  }
  useEffect(() => {
    if (!meeting || ctx.modal) return
    function exit(e) { if (e.key === 'Escape') setMeeting(false) }
    window.addEventListener('keydown', exit)
    return () => window.removeEventListener('keydown', exit)
  }, [meeting, ctx.modal, setMeeting])

  const progressPicker = <ProgressPicker ctx={ctx} className={local.period}/>
  const options = (key, label, placeholder, items, caption) => <label>
    {key === 'owner' ? <UserRound size={16}/> : key === 'org' ? <UsersRound size={16}/> : <ListFilter size={16}/>}
    {caption || placeholder}<ChevronDown size={14}/>
    <select aria-label={label} value={filter[key] || ''} onChange={e => setFilter({ [key]: e.target.value, collapsed: [] })}>
      <option value="">{placeholder}</option>
      {items.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
    </select>
  </label>
  return <div className={b.board + ' ' + local.root} data-meeting={meeting} data-quarter="q4">
    <div className={b.hero}>
      <h1>{meeting ? t('工程 OKR 完成度', 'Engineering progress') : t('工程总表', 'Engineering OKRs')}</h1>
      {meeting ? <>
        <span className={b.subtitle}>{ctx.periodLabel}</span>
        {scope && <div className={local.scope}>
          <span>{t('仅看 ', 'Showing ')}{scope}</span>
          <button onClick={reset}>{t('查看全部', 'Show all')}</button>
        </div>}
        <div className={b.right}>
          {progressPicker}
          <button className={b.outline} onClick={toggleMeeting}><Minimize2 size={15}/>{t('退出会议', 'Exit')}</button>
        </div>
      </> : <>
        {ctx.periodControl}
        <div className={b.right + ' ' + local.actions}>
          {!monthly && <>
            {ctx.period === '2027-q1' && <button className={b.source} onClick={() => open('source')}>{t('原始文档', 'Source')}</button>}
            <button className={b.source} onClick={() => open('log')}><History size={15}/>{t('修订记录', 'History')}</button>
          </>}
          <button className={b.source} onClick={() => open('overview')}><UsersRound size={15}/>{t('团队总览', 'Teams')}</button>
          {!monthly && canPlan && ctx.editable && <button className={b.source} onClick={() => open('new', '', {unit: 'eng'})}><Plus size={15}/>{t('制定 OKR', 'Plan OKRs')}</button>}
          {scopedBatch(ctx).scopeRows.some(g => ctx.mayFill(g) && canWrite(g, actor)) && <button className={b.outline} onClick={() => open('batch')}>
            <FilePenLine size={16}/>{t('更新 ', 'Update ') + ctx.monthLabel(ctx.reportMonth) + t('进展','')}</button>}
          {ctx.db.stage==='setting'?ctx.canStart&&master.length>0?<button className={b.primary} onClick={ctx.advance}>{t('开始执行','Start quarter')}</button>:null:<button className={b.primary} onClick={toggleMeeting}><Presentation size={18}/>{t('会议模式', 'Present')}</button>}
        </div>
      </>}
    </div>
    {!meeting && (master.length>0 || monthly) && <div className={b.toolbar} data-report={monthly}>
      {ctx.db.stage==='setting'?<span className={b.planLabel}>{t('季度计划','Quarterly plan')}</span>:progressPicker}
      {master.some(unassigned)&&<button className={b.pending} onClick={()=>setFilter({org:'',group:'',owner:'',metric:'',status:filter.status==='waiting'?'all':'waiting'})}>{master.filter(unassigned).length} {t('条待分配','unassigned')}</button>}
      <div className={b.filters + ' ' + local.filters}>
        {options('org', t('按团队筛选', 'Filter by team'), t('全部团队', 'All teams'),
          clean(master.map(scopeTeam)).map(id => [id, teamName(id)]), filter.org && teamName(filter.org))}
        {options('owner', t('按负责人筛选', 'Filter by owner'), t('全部负责人', 'All owners'),
          people.map(name => [name, ownerName(name)]), ownerName(filter.owner))}
        <label><ListFilter size={16}/>{choices.find(([id]) => id === filter.status && id !== 'all')?.[1]
          || groups.find(g => g.name === filter.group)?.id || t('筛选', 'Filter')}
          <select aria-label={t('筛选关键结果', 'Filter key results')} value={filter.group || filter.status || 'all'}
            onChange={e => {
              const value = e.target.value
              const group = groups.find(g => g.name === value)
              setFilter({ status: group ? 'all' : value, group: group?.name || '', collapsed: [] })
            }}>
            {choices.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            {groups.map(g => <option key={g.name} value={g.name}>{g.id} {g.label}</option>)}
          </select>
        </label>
        <button onClick={() => setFilter({collapsed: allClosed ? [] : visible.map(g => g.name)})}>
          <ListCollapse size={16}/>{allClosed ? t('全部展开', 'Expand all') : t('全部折叠', 'Collapse all')}</button>
      </div>
    </div>}
    {!master.length ? <div className={q.empty}>
      {t('本季度暂无工程 OKR。', 'No Engineering OKRs this quarter.')}
      {canPlan && !meeting && <button onClick={() => open('new', '', {unit: 'eng'})}>{t('创建首个目标和关键结果', 'Create the first objective and key result')}</button>}
    </div> : !shown.length ? <div className={q.empty}>{filter.status === 'due' && ctx.scoped?.length
      ? t('没有待更新项', 'No updates due.') : t('没有符合条件的关键结果', 'No matching key results.')}
      <button onClick={reset}>{t('清除筛选', 'Clear filters')}</button></div>
      : monthly ? <Monthly key={ctx.reportMonth} {...{ctx, groups, shown, t}}/>
      : <QuarterPlan {...{ctx, visible, folded, t}}/>}
  </div>
}

function QuarterPlan({ctx,visible,folded,t}) {
  const [picked,setPicked]=useState('')
  const [backed,setBacked]=useState('')
  const imported=ctx.db.importedMaster
  const planning=imported&&ctx.db.stage==='setting'
  const {tr}=ctx
  const groups=visible.map(o=>{
    const source=imported&&ctx.db.events[0].changes.find(r=>r.group===o.name)
    // The second name only appears as a hint on the first.
    return {...o,cn:ctx.english?o.name:o.label,en:source?.groupEn||(ctx.english?o.label:o.name)}
  })
  const display=groups.map(o=>({...o,rows:o.rows.map(r=>({...r,short:tr(r.short),note:tr(r.note),extra:tr(r.extra),
    timeline:r.timeline?.map(([date,label,short])=>[date,tr(label),tr(short)] as [string,string,string])}))}))
  const byKey=new Map<string,(typeof groups)[number]['rows'][number]>(groups.flatMap(o=>o.rows.map(r=>[r.id,r])))
  const writable=ctx.mayFill
  const slots={
    mean:id=>{
      const counted=groups.find(o=>o.id===id).rows.filter(r=>!r.terminated&&!needsTeam(r))
      const mean=weighted(counted,r=>r.finalScore)
      return mean==null||ctx.filter.owner?null:pct(mean)+scoredShare(counted,r=>r.finalScore,ctx)
    },
    owner:id=>{
      const g=byKey.get(id)
      return <>{g.owner?<MemberName href={g.owner}>{g.owner}</MemberName>:g.sourceOwner==='待确认'?t('待确认','TBD'):planOwner(g)||t('待团队承接','Unassigned')}
        {writable(g)&&<button className={local.fill} aria-expanded={ctx.editing===id} onClick={()=>ctx.editRow(id)}>
          {fillLabel(g,ctx)}
        </button>}</>
    },
    progress:id=>{
      const g=byKey.get(id), support=supportLabel(g,ctx)
      return <><span className={q.score}>
        {g.finalScore!=null&&<i aria-hidden><i style={{width:pct(g.finalScore)}}/></i>}
        <b>{pct(g.finalScore)}</b></span><LatestResult g={g} ctx={ctx} t={t}>
          {support&&<button className={local.backing} aria-expanded={backed===id} onClick={()=>setBacked(backed===id?'':id)}>{support}<ChevronDown size={13}/></button>}
        </LatestResult></>
    },
    editor:id=><>{writable(byKey.get(id))&&ctx.progressRow(id)}{backed===id&&supportLabel(byKey.get(id),ctx)&&<div className={local.backers}><Supporters g={byKey.get(id)} ctx={ctx}/></div>}</>
  }
  const rows=groups.flatMap(o=>o.rows)
  const setting=ctx.db.stage==='setting'
  const statusOf=kr=>{
    const g=byKey.get(kr.id)
    return g.terminated?'stopped':scoreStatus(needsTeam(g)?null:g.finalScore)
  }
  const dated=rows.filter(g=>g.timeline?.length).length
  // A filter or an update can empty the chosen status. Show the remaining rows instead of a blank table.
  const pick=setting?(picked==='dates'&&dated?picked:''):rows.some(g=>statusOf(g)===picked)?picked:''
  return <>
    <Overview objectives={groups.length} statuses={rows.map(statusOf)} english={ctx.english} picked={pick} onPick={setPicked}
      note={setting?t('规划中，暂无成绩','Planning, no scores yet'):t('按每条 KR 最近一次更新','Latest update for each KR')}
      chips={setting?dated?[{id:'dates',label:dated+t(' 条有里程碑',' with milestones')}]:[]:undefined}/>
    <Quarter groups={display} owner="" filter={pick} statusOf={statusOf} changes={[]} revision={false} english={ctx.english}
    updates={planning?undefined:{latest:{},changes:{}}} slots={slots} collapsed={pick?[]:groups.filter(o=>folded.includes(o.name)).map(o=>o.id)}
    onDetail={ctx.openGoal} onReset={()=>ctx.setFilter({collapsed:[]})} onToggle={id=>{
      const {name}=groups.find(o=>o.id===id)
      ctx.setFilter({collapsed:folded.includes(name)?folded.filter(v=>v!==name):[...folded,name]})
    }}/>
  </>
}

function LatestResult({g,ctx,t,children}) {
  const {status,result:written} = progressSummary(g,ctx)
  const result = ctx.tr(written)
  const issue = g.decision ? t('待决策','Decision needed') : g.risk ? t('有风险','Risk') : ''
  return <span className={q.progress}>
    <small>{status}</small>
    {(issue||result) && <span title={[result,openText(g,'decision',ctx.tr),openText(g,'risk',ctx.tr)].filter(Boolean).join(' · ')}>
      {issue && <strong className={local.issue}>{issue}{result && ' · '}</strong>}{result}
    </span>}
    {children}
  </span>
}

// The live monthly.tsx uses one table for editing and two compact boards for meetings.
function summaryFilters(shown, elapsed) {
  const scored=shown.filter(r=>r.score!=null)
  const filters = {
    below: scored.filter(r => r.score < elapsed),
    due: shown.filter(due),
    watch: shown.filter(r => r.watch)
  }
  return filters
}
export function scopedBatch(ctx) {
  if (!ctx.master || ctx.tab !== 'monthly' || !ctx.filter.metric) return ctx
  const shown=displayGroups(ctx,ctx.rows.filter(g=>g.master)).flatMap(x=>x.rows)
  const key=ctx.filter.metric
  const scopeRows=summaryFilters(shown,monthEnd(ctx).elapsed)[key]
  const labels=ctx.english ? {below:'Below elapsed time',due:'Pending',watch:'Needs attention'} : {below:'低于时间进度',due:'待更新',watch:'需关注'}
  return {...ctx,scopeRows,scopeTitle:ctx.scopeTitle+' / '+labels[key]}
}
function Monthly({ ctx, groups, shown, t }) {
  const { reportMonth: month, english, meeting, open } = ctx
  const selected=ctx.filter.metric||''
  const select=metric=>ctx.setFilter({metric,collapsed:[]})
  const { elapsed, asOf } = monthEnd(ctx)
  const first = month === 1
  const label = ctx.monthLabel(month)
  const previous = first ? '' : ctx.monthLabel(month - 1)
  const reporting = shown.filter(required)
  const supporting = [...ctx.rows, ...ctx.allPersonal].filter(g => !g.master && watch(g) && g.supports.some(id=>shown.some(r=>r.id===id)))
  const scored = reporting.filter(r => r.score != null)
  const idle = reporting.length ? '' : shown.some(r=>r.startsLater) ? startLabel(ctx) : shown.some(needsTeam) ? t('待分配','Unassigned') : ''
  const comparable = scored.filter(r => r.delta != null)
  const trend = average(comparable, r => r.delta)
  const filters=summaryFilters(shown,elapsed)
  const matched=filters[selected]||null
  const sections = groups.map(g => ({ ...g, rows: matched ? g.rows.filter(r => matched.includes(r)) : g.rows }))
  const active = sections.filter(g => g.rows.length)
  const split = Math.floor(active.length / 2)
  const range = parts => [parts[0].id, parts.at(-1).id].filter((id, i, list) => !i || id !== list[0]).join(' – ')
  function metric(key, title, amount, hint, Icon) {
    const active = key === selected && !!matched
    return <button className={s.metric} aria-pressed={active} disabled={!filters[key].length} onClick={() => select(active ? '' : key)}>
      <span>{!meeting && <Icon size={16}/>}{title}{!!filters[key].length && (active ? <X size={14}/> : <ListFilter size={14}/>)}</span>
      <strong>{amount}</strong>
      <small>{active ? t('取消筛选', 'Clear filter') : hint}</small>
    </button>
  }
  function summaryBar() {
    const count = n => n + t(' 项', '')
    return <section className={s.metrics} aria-label={t('本月摘要', 'Monthly summary')}>
      <div className={s.metric}>
        <span>{!meeting && <ChartNoAxesColumn size={16}/>}{idle||meanLabel(reporting,t)}</span>
        <strong title={t('有完成度的 KR 数量', 'KRs with completion values') + ' ' + scored.length}>{pct(average(scored, r => r.score))}</strong>
        <small>{idle?t('暂不计入应更新','Not due'):coverage(reporting,t)}{shown.some(r=>r.exempt) && t(' · 免更新 ', ' · No update due ')+shown.filter(r=>r.exempt).length}</small>
      </div>
      {!first && <div className={s.metric}>
        <span>{!meeting && <TrendingUp size={16}/>}{t('同项环比', 'Like-for-like change')}
          <button className={s.explain} aria-label={t('查看计算口径', 'Calculation details')}><CircleHelp size={14}/>
            <span role="tooltip">{t('均值仅统计有完成度的 KR，环比仅比较相邻两月完成度与标准可比的 KR。', 'Only KRs with completion values are averaged. Changes use matching targets in both months.')}
              <br/>{t('可比 ', 'Comparable ')}{count(comparable.length)} · {pct(average(comparable, r => r.prior))} → {pct(average(comparable, r => r.score))}
              <br/>{t('pp 表示百分点。', 'pp = percentage points.')}</span>
          </button>
        </span>
        <strong className={trend == null ? s.neutral : trend < 0 ? s.down : s.up}>{trend == null ? '—' : <>{signed(trend)}<em> pp</em></>}</strong>
        <small>{trend == null ? t('暂无可比数据', 'No comparison') : t('可比 ', 'Comparable ') + count(comparable.length)}</small>
      </div>}
      {metric('below', t('季度时间进度', 'Quarter elapsed'), pct(elapsed), t('按月末 ', 'Month end ') + asOf, CalendarDays)}
      {!!filters.due.length && metric('due', t('待更新', 'Pending'), count(filters.due.length), t('仅看待更新项', 'View pending'), PencilLine)}
      {metric('watch', t('总表需关注', 'Master KRs needing attention'), filters.watch.length+(english&&filters.watch.length!==1?' KRs':' KR'), t('风险、待决策或待复核', 'Risks, decisions or reviews'), TriangleAlert)}
    </section>
  }
  function renderRow(g) {
    const editable = !meeting && ctx.mayFill(g)
    const score = g.terminated?t('已终止','Stopped'):needsTeam(g)?t('待分配','Unassigned'):g.exempt ? t('已验收', 'Accepted') : g.startsLater ? '—' : filed(g) ? pct(g.score) : <span className={s.missing}>{g.review ? t('复核', 'Review') : t('待更新', 'Pending')}</span>
    const detail = () => open('detail', g.id)
    const full = reportNote(g, ctx)
    return <div key={g.id} className={s.item} data-id={g.id}>
      <div className={s.row}>
        <button className={s.name} title={g.owner + ' · ' + g.goal} onClick={detail}>
          <span>KR{g.number}</span>{g.title}{g.watch && <Flag size={13} aria-label={t('会上讨论', 'Discuss')}/>}
        </button>
        {meeting ? <ProgressTrack current={g.score} prior={g.prior} changed={!!g.review} elapsed={elapsed}/> :
          <span className={s.person}>{g.owner?<MemberName href={'#person-' + g.owner}>{g.owner}</MemberName>:t('待团队承接','Unassigned')}</span>}
        {!first && <span>{pct(g.prior)}</span>}
        {!meeting && <span className={s.bar} aria-hidden>{g.score != null && <i style={{width:pct(g.score)}}/>}</span>}
        {editable ? <button className={s.edit} aria-expanded={ctx.editing===g.id} onClick={() => ctx.editRow(g.id)}
          aria-label={english ? 'Update ' + g.title + ' for ' + label : '更新' + g.title + '的' + ctx.calendarMonth(month) + '月进展'}>
          <PencilLine size={13}/>{score}</button> : <b title={g.owner}>{score}</b>}
        {!first && <span className={g.delta == null || g.delta === 0 ? s.neutral : g.delta < 0 ? s.down : s.up}>
          {g.delta == null ? '—' : g.delta === 0 ? t('持平', 'Flat') : signed(g.delta)}
        </span>}
        <button className={s.note} onClick={detail} title={full}>
          {meeting && <span className={s.owner}>{g.owner||t('待团队承接','Unassigned')}　</span>}
          <span className={due(g) && !g.watch ? s.missing : undefined}>{full}</span>
        </button>
      </div>
      {editable && ctx.progressRow(g.id)}
    </div>
  }
  function board(title, parts) {
    const items = parts.flatMap(g => g.rows).filter(required)
    return <section className={s.board}>
      {meeting && <div className={s.boardTitle}><h2>{title}</h2>
        <span>{!items.length && ctx.month > ctx.thisMonth ? startLabel(ctx) : coverage(items, t)}{items.length > 0 && <> · {meanLabel(items, t)} <b>{pct(average(items, r => r.score))}</b></>}</span></div>}
      <div className={s.columns}>
        <span>{meeting ? t('关键结果与当月进展', 'Key results and progress') : t('关键结果', 'Key result')}</span>
        {meeting ? <span className={s.keys}>{!first && <><i className={s.past}/>{t('上月', 'Prior')}</>}
          <i className={s.rise}/>{t(first ? '完成度' : '当月新增', first ? 'Progress' : 'Gain')}</span> : <span>{t('负责人', 'Owner')}</span>}
        {!first && <span>{previous}</span>}
        <span className={meeting ? undefined : s.current}>{label}{!meeting && t('完成度', ' completion')}</span>
        {!first && <span>{t('变化 (pp)', 'Δ (pp)')}</span>}
        {!meeting && <span>{t('当月进展', 'Monthly update')}</span>}
      </div>
      {parts.filter(g => g.rows.length).map(group => <div key={group.id} className={s.group}>
        <h3><span className={meeting ? undefined : 'okr-code'}>{group.id}</span>
          {meeting ? group.label : <button className={local.fold}
            aria-expanded={!ctx.filter.collapsed?.includes(group.name)}
            onClick={()=>{const folded=ctx.filter.collapsed||[];ctx.setFilter({collapsed:folded.includes(group.name)?folded.filter(x=>x!==group.name):[...folded,group.name]})}}>
            {group.label}<ChevronDown size={14}/></button>}
          <b title={meanLabel(group.rows.filter(required),t)}>{pct(groupMean(group.rows))}{(!meeting || active.length > 2) && scoredShare(group.rows.filter(required),r=>r.score,ctx)}</b></h3>
        {(meeting || !ctx.filter.collapsed?.includes(group.name)) && group.rows.map(renderRow)}
      </div>)}
    </section>
  }
  return <div className={[s.report, s.q4, meeting ? s.meeting : s.table, first && s.first].filter(Boolean).join(' ')}>
    {summaryBar()}
    {supporting.length>0 && <details className={local.support}>
      <summary>{t('另有支持项需关注 ', 'Supporting KRs needing attention: ')}{supporting.length}{t(' KR','')}</summary>
      {supporting.map(g=><button key={g.id} onClick={()=>open('detail',g.id)}>
        {g.owner} · {ctx.tr(g.title)} · {openText(g,'decision',ctx.tr)||openText(g,'risk',ctx.tr)||t('待复核','Review')}</button>)}
    </details>}
    {matched && <div className={s.selection}>
      {selected === 'watch' ? t('需关注', 'Needs attention') : selected === 'due' ? t('待更新', 'Pending') : t('低于季度时间进度，仅供对照', 'Below elapsed time · for reference')} · {matched.length}
      <button onClick={() => select('')}>{t('清除筛选', 'Clear filter')}<X size={13}/></button>
    </div>}
    <div className={s.boards} data-single={!meeting || active.length < 2}>
      {!active.length ? <div className={s.empty}>{selected === 'due'
        ? t('没有待更新项', 'No updates due.') : t('没有符合条件的关键结果', 'No matching key results.')}</div>
        : meeting && active.length > 1 ? <>
          {board(range(active.slice(0, split)), active.slice(0, split))}
          {board(range(active.slice(split)), active.slice(split))}
        </> : board(t('工程总表', 'Engineering OKRs'), active)}
    </div>
  </div>
}
