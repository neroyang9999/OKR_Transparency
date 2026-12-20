import Copy from './Copy'
import React, { useRef, useState } from "react"
import { Download, Upload } from "lucide-react"
import { parsePlan, readPlanFile, resolveOwner } from "./import-plan.mjs"
import { needsTeam, normalize, teamMembers } from "./model.mjs"

const fields = "目标,关键结果,验收标准,主责团队,负责人"
const template = english => "data:text/csv;charset=utf-8," + encodeURIComponent("\uFEFF" + (english?"Objective,Key Result,Criteria,Team,Owner":fields) + "\r\n")
const secondary = "inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-sm font-medium hover:text-blue-600 disabled:opacity-50"
const primary = "inline-flex h-9 items-center rounded-md bg-blue-600 px-3 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40"
const control = "h-9 w-full min-w-0 rounded-md border border-slate-300 bg-white px-2 text-sm disabled:bg-slate-50"
const key = value => (value || "").normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase()
const flatten = groups => groups.flatMap(o => o.rows.map(r => ({ ...r, objective:o.title })))
const master = ctx => ctx.planUnit === "eng" && !ctx.planPersonal
const lead = (ctx, unit) => ctx.teams.find(t => t.id === unit)?.lead
const members = (ctx, unit) => ctx.planPersonal ? [ctx.actor] : unit ? teamMembers(ctx, unit) : []

function resolveAssignment(ctx, team, value) {
  if (!value) return ctx.planPersonal ? ctx.actor : ""
  const eligible=members(ctx,team)
  const person = resolveOwner(eligible,value) ?? eligible.find(n=>ctx.db.names?.[n]&&key(ctx.db.names[n])===key(value)) ?? null
  return !ctx.planPersonal && person && person === lead(ctx, team) ? "" : person
}

function mapRow(ctx, row) {
  const teams = ctx.teams.filter(t => !t.virtual && (key(t.name) === key(row.team) || key(t.id) === key(row.team)))
  const team = !row.team ? (master(ctx) ? "" : ctx.planUnit) :
    teams.length === 1 && (master(ctx) || teams[0].id === ctx.planUnit) ? teams[0].id : null
  const owner = resolveAssignment(ctx,team,row.owner)
  return { ...row, sourceTeam:row.team, sourceOwner:row.owner, team, owner, choice:"" }
}

// Recompute against the draft and earlier accepted rows whenever a selection changes.
function review(ctx, entries) {
  const tr=(zh,en)=>ctx.english?en:zh
  const existing = flatten(ctx.planGroups)
  const published = ctx.rows.filter(g => master(ctx) ? g.master : !ctx.planPersonal || g.team === ctx.planUnit)
  const groups = new Map()
  let pending = 0, skipped = 0, count = 0
  const items = entries.map(row => {
    const { title, criterion, team, objective, choice } = row
    const owner = row.owner === null ? null : resolveAssignment(ctx,team,row.owner)
    const matches = r => normalize(r.title) === normalize(title)
    const sameName = existing.filter(matches)
    const sameStandard = r => !criterion || normalize(r.criterion) === normalize(criterion)
    const others = published.filter(r => matches(r) && !existing.some(x => x.id === r.id))
    const candidates = !master(ctx) && !ctx.planPersonal ? others.filter(g => needsTeam(g) && sameStandard(g)) : []
    const shared = candidates.length === 1 ? candidates[0] : null
    const duplicate = sameName.find(sameStandard) || (!shared && others.find(sameStandard))
    const conflict = duplicate && (duplicate.team !== team || (duplicate.owner || "") !== owner)
    const distinct = !!(sameName.length || others.length) && !duplicate && !shared
    const unresolved = team == null || owner == null
    const reset = row.changedTeam && row.sourceOwner && owner === "" && key(row.sourceOwner) !== key(lead(ctx,team))
    let note = ""
    if (choice === "skip") skipped++
    else if (unresolved) {
      pending++
      note = team == null ? tr("请核对主责团队，或跳过此行。","Choose the responsible team or skip this row.") : !team ? tr("未指定团队时不能指定个人。请选择团队、清空负责人或跳过。","Choose a team, clear the owner or skip this row.") :
        ctx.planPersonal ? tr("个人目标只可由本人负责。请确认归本人或跳过。","Personal KRs must belong to you. Confirm or skip this row.") : tr("负责人不在本组名单中，请选择本组成员、跟随 TL 或跳过。","Choose a team member, follow the TL or skip this row.")
    } else if (duplicate) {
      skipped++
      note = candidates.length > 1 ? tr("总表有多项同名结果，请从总表逐项核对。","Multiple matching results in the master. Review each one.") :
        conflict ? tr("与已有条目同名，团队或负责人不同。已跳过，请核对原条目。","Skipped a duplicate with a different owner or team. Check the existing result.") :
        ctx.english?"Skipped a duplicate KR in "+(duplicate.objective||duplicate.group):"与「" + (duplicate.objective || duplicate.group) + "」中的 KR 重复，已跳过。"
    } else if (shared && choice !== "share") {
      pending++
      note = tr("总表待承接。请选择共用原 KR 或跳过，不会新增第二份月报。","Share the existing KR to avoid duplicate reporting, or skip it.")
    } else if (distinct && choice !== "keep") {
      pending++
      note = ctx.english?"This title already exists. Confirm whether the criteria are independent.":"同名 KR 的原验收标准为「" + ((sameName[0] || others[0]).criterion || "未填写") + "」。请确认是否独立验收。"
    } else {
      const group = shared?.group || existing.find(r => key(r.objective) === key(objective))?.objective || objective
      if (!groups.has(group)) groups.set(group, { title:group, rows:[] })
      const entry = {title, criterion, team, owner, independent:distinct}
      if(shared)Object.assign(entry,{ claimId:shared.id, criterion:shared.criterion || "" })
      groups.get(group).rows.push(entry)
      existing.push({...entry,objective:group})
      count++
    }
    return { note, blocked:!!duplicate && !unresolved && choice !== "skip", distinct, conflict, shared, owner, reset:!!reset && choice !== "skip" }
  })
  return { items, groups:[...groups.values()], pending, skipped, count }
}

export default function PlannerImport(props) {
  const { period, planUnit, planPersonal, actor } = props.ctx
  return <ImportPanel key={[period, planUnit, planPersonal, actor].join("/")} {...props}/>
}

function ImportPanel({ ctx, onAppend, onCancel }) {
  const tr=(zh,en)=>ctx.english?en:zh
  const message=msg=>{
    if(!ctx.english)return msg
    const line=msg.match(/第 (\d+) 行/)
    const prefix=line?"Row "+line[1]+": ":""
    if(msg.includes("UTF-8"))return "Paste a table or choose a UTF-8 TXT, MD, CSV or TSV file."
    if(msg.includes("负责人"))return prefix+"Check the owner against the team roster and any owner named in brackets."
    if(msg.includes("未采用列"))return "Ignored columns: "+msg.split("：").at(-1)
    if(msg.includes("表头")||msg.includes("引号")||msg.includes("列"))return prefix+"Check headers, column count and quotation marks."
    if(msg.includes("标题")||msg.includes("续文"))return prefix+"Check the objective heading and the text below each KR."
    return prefix+"Enter an objective and at least one key result. Use the CSV template for table imports."
  }
  const file = useRef(null)
  const [text, setText] = useState("")
  const [busy, setBusy] = useState(false)
  const [plan, setPlan] = useState(null)
  const [confirmed, setConfirmed] = useState(false)
  const teamName = id => ctx.teams.find(t => t.id === id)?.name
  const unit = teamName(ctx.planUnit)
  const preview = plan && !plan.errors.length ? review(ctx, plan.rows) : null
  const needsConfirmation = preview && (plan.warnings.length > 0 || preview.items.some(item => item.reset || item.blocked && item.conflict))

  async function inspect(upload) {
    setBusy(true)
    setConfirmed(false)
    try {
      const data = upload ? await readPlanFile(upload) : parsePlan(text)
      const rows=flatten(data.groups).map(row => mapRow(ctx,row))
      const initial=review(ctx,rows)
      const sections=new Map()
      rows.forEach((row,i)=>{
        if(!sections.has(row.objective))sections.set(row.objective,{title:row.objective,indices:[],number:sections.size+1})
        sections.get(row.objective).indices.push(i)
      })
      const rank=i=>initial.items[i].note ? (initial.items[i].blocked&&!initial.items[i].conflict?1:2) : 0
      for(const section of sections.values()){
        section.indices.sort((a,b)=>rank(b)-rank(a))
        section.priority=rank(section.indices[0])
      }
      setPlan({ ...data, rows, sections:[...sections.values()].sort((a,b)=>b.priority-a.priority), filename:upload?.name })
    } catch (error) {
      setPlan({ errors:[error.message || "读取失败，请检查文件内容。"] })
    } finally {
      setBusy(false)
    }
  }

  function update(index, patch) {
    setConfirmed(false)
    if ("team" in patch && !ctx.planPersonal) patch = { ...patch, owner:"", changedTeam:true }
    setPlan({ ...plan, rows:plan.rows.map((row, i) => i === index ? { ...row, ...patch } : row) })
  }

  return <section aria-label="批量导入" className="min-w-0 space-y-4 rounded-lg border border-border bg-white p-4 text-sm text-slate-700 shadow-subtle sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-base font-semibold text-slate-950"><Copy en="Import">批量导入</Copy></h2>
      <a className="inline-flex items-center gap-1.5 text-blue-600 hover:underline" href={template(ctx.english)} download={ctx.english?"OKR-template.csv":"OKR-导入模板.csv"}><Download size={15}/><Copy en="CSV template">下载 CSV 模板</Copy></a>
    </div>
    {!preview ? <>
      <div className="space-y-1 leading-6">
        <p>{tr("从 Excel 或 Google Sheets 复制含表头的区域，也可粘贴逐行的 O 和 KR。","Paste a table with headers from Excel or Google Sheets, or enter one objective or KR per line.")}</p>
        <p className="text-slate-500">{tr("表头依次为「目标、关键结果、验收标准、主责团队、负责人」。至少保留前两列，同一目标只需在首行填写。","Use Objective, Key Result, Criteria, Team and Owner. Only the first two columns are required. Enter each objective once.")}</p>
        {!ctx.planPersonal && <p className="text-slate-500">{tr("负责人留空或填 TL 姓名时跟随该岗位。指定个人仅可选择主责团队的成员。","Leave Owner blank to follow the team lead, or select someone on the responsible team.")}</p>}
        {!master(ctx) && <p><Copy en="Import to">导入到</Copy> {unit || tr("当前团队","Current team")}{ctx.planPersonal ? tr("，个人目标仅限本人 "," · Owner ")+ctx.actor : ""}</p>}
      </div>
      <textarea aria-label={tr("粘贴 OKR 内容","Paste OKRs")} rows={5} value={text} disabled={busy}
        onChange={e => { setText(e.target.value); setPlan(null) }}
        placeholder={ctx.english?"O1: Improve delivery quality\nKR1: Complete five customer sign-offs\nCriteria: Signed acceptance reports":"O1: 提高交付质量\nKR1: 完成 5 个项目验收\n验收标准: 收到客户签字的验收报告"}
        className="block w-full rounded-md border border-slate-300 p-3 leading-6 outline-none focus:border-blue-500"/>
      <div className="flex flex-wrap items-center gap-3">
        <input hidden ref={file} type="file" accept=".txt,.md,.csv,.tsv" aria-label="上传 OKR 文件"
          onChange={e => { const selected = e.target.files[0]; e.target.value = ""; if (selected) inspect(selected) }}/>
        <button type="button" className={secondary} onClick={() => file.current.click()} disabled={busy}><Upload size={15}/><Copy en="Choose file">选择文件</Copy></button>
        <span className="text-xs text-slate-500">{tr("支持 TXT、MD、CSV、TSV。Excel 文件请复制粘贴或另存为 UTF-8 CSV。","Supports TXT, MD, CSV and TSV. For Excel, paste cells or save as UTF-8 CSV.")}</span>
      </div>
      {plan?.errors.map((msg,i) => <p key={i} role="alert" className="text-red-700">{message(msg)}</p>)}
    </> : <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong><Copy en="Detected">识别到</Copy> {plan.sections.length} <Copy en={plan.sections.length===1?"objective ·":"objectives ·"}>个目标 ·</Copy> {plan.rows.length} <Copy en={plan.rows.length===1?"KR":"KRs"}>条 KR</Copy></strong>
        <button type="button" className="text-blue-600 hover:underline" onClick={() => setPlan(null)}><Copy en="Choose again">重新选择内容</Copy></button>
      </div>
      {plan.filename && <p className="break-all text-slate-500">{plan.filename}</p>}
      {plan.warnings.map((msg,i) => <p key={i} className="text-amber-800">{message(msg)}</p>)}
      <div className="max-h-[48vh] divide-y divide-slate-200 overflow-y-auto rounded-lg border border-slate-200">
        {plan.sections.map(section=>{
          const {indices,title,number,priority}=section
          const names=[...new Set(indices.map(i=>{
            const row=plan.rows[i]
            const {owner}=preview.items[i]
            return owner===null ? row.sourceOwner+tr('（待确认）',' (review)') : owner || (row.team ? lead(ctx,row.team)+tr('（随岗）',' (TL)') : tr('待确认团队','Unassigned'))
          }))]
          const checks=indices.filter(i=>preview.items[i].note&&!preview.items[i].blocked).length
          const skips=indices.filter(i=>preview.items[i].blocked||plan.rows[i].choice==="skip").length
          return <details key={title} open={priority>1} className="group">
            <summary className="cursor-pointer break-words px-4 py-3 hover:bg-slate-50">
              <span className="mr-2 font-semibold text-blue-700">O{number}</span>
              <strong>{title}</strong>
              <span className="ml-3 text-slate-600">{indices.length} <Copy en={indices.length===1?"KR":"KRs"}>条 KR</Copy></span>
              {checks>0&&<span className="ml-2 text-amber-800"><Copy en="Review">待确认</Copy> {checks}</span>}
              {skips>0&&<span className="ml-2 text-slate-500"><Copy en="Skip">跳过</Copy> {skips}</span>}
              <span className="mt-1 block text-xs leading-5 text-slate-600">{tr('负责人','Owner')} · {names.join("、")}</span>
            </summary>
            <div className="divide-y divide-slate-100 border-t border-slate-100">
            {indices.map(i => {
          const row = plan.rows[i]
          const { note, blocked, distinct, shared, owner, reset } = preview.items[i]
          const tl = lead(ctx,row.team)
          const n = i + 1
          const skip = row.choice === "skip"
          return <div key={i} className="grid min-w-0 gap-3 p-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_160px_150px_140px]">
            <div className="min-w-0 break-words sm:col-span-2 lg:col-span-1">
              <div className="mt-1 font-medium text-slate-950">{n}. {row.title}</div>
              {row.criterion && <p className="mt-1 text-slate-500">{row.criterion}</p>}
              {shared && !blocked && !skip && <p className="mt-1 text-blue-700">
                {ctx.english?"Shared with "+shared.group+" · "+shared.owner+" → "+(owner||tl):<>共用总表「{shared.group}」· {shared.criterion || "沿用原结果"}。
                原负责人 {shared.owner}，发布后由 {owner || (owner===null?"待确认人员":"本组 TL")} 更新。
                {ctx.candidates.some(c=>c.home===ctx.planUnit&&c.match===shared.id)&&"本组已有相关草案，追加后需核对。"}</>}
              </p>}
              {note && <p className="mt-1 text-amber-800">{note}</p>}
              {reset && <p className="mt-1 text-amber-800">{ctx.english?"Team changed. Check the former owner "+row.sourceOwner:<>已更换团队，{row.team?"改为跟随 "+tl:"不再指定负责人"}。请核对原负责人 {row.sourceOwner}。</>}</p>}
            </div>
            <label className="min-w-0 space-y-1 break-words"><span className="block text-xs text-slate-500"><Copy en="Lead team">主责团队</Copy></span>
              {row.sourceTeam && key(row.sourceTeam) !== key(teamName(row.team)) && <span className="block text-xs text-amber-800"><Copy en="Source ·">原文 ·</Copy> {row.sourceTeam}</span>}
              {master(ctx) || row.sourceTeam && key(row.sourceTeam) !== key(unit) ?
                <select aria-label={"第 " + n + " 条主责团队"} className={control} disabled={skip} value={row.team ?? "?"} onChange={e => update(i,{team:e.target.value})}>
                  <option disabled value="?">{tr("请选择团队","Choose a team")}</option>
                  {master(ctx) && <option value="">{tr("待确认团队","Unassigned")}</option>}
                  {ctx.teams.filter(t => !t.virtual && (master(ctx) || t.id === ctx.planUnit)).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select> : <span>{unit}</span>}
            </label>
            <label className="min-w-0 space-y-1 break-words"><span className="block text-xs text-slate-500"><Copy en="Owner">负责人</Copy></span>
              {row.sourceOwner && key(row.sourceOwner) !== key(owner===""?tl:owner) && <span className="block text-xs text-amber-800"><Copy en="Source ·">原文 ·</Copy> {row.sourceOwner}</span>}
              {ctx.planPersonal && !row.sourceOwner ? <span>{ctx.actor}</span> :
                <select aria-label={"第 " + n + " 条负责人"} className={control} disabled={skip||!row.team} value={owner ?? "?"} onChange={e => update(i,{owner:e.target.value})}>
                  <option disabled value="?">{row.team ? tr("请选择负责人","Choose owner") : tr("请先选择团队","Choose team first")}</option>
                  {!ctx.planPersonal && <option value="">{row.team ? tr("跟随 TL · ","Follow TL · ")+tl : tr("未指定","Unassigned")}</option>}
                  {members(ctx,row.team).filter(p=>ctx.planPersonal||p!==tl).map(p => <option key={p}>{p}</option>)}
                </select>}
              {!ctx.planPersonal && !skip && row.team==="" && owner===null && <button type="button" className="text-xs text-blue-700 hover:underline"
                onClick={()=>update(i,{owner:""})}>{tr("清空负责人，保留待承接","Clear owner and leave unassigned")}</button>}
            </label>
            <label className="min-w-0 space-y-1"><span className="block text-xs text-slate-500"><Copy en="Action">导入处理</Copy></span>
              {blocked ? <span><Copy en="Skipped">已跳过</Copy></span> : <select aria-label={"第 " + n + " 条导入处理"} className={control} value={row.choice} onChange={e => update(i,{choice:e.target.value})}>
                <option value="">{distinct || shared ? tr("请选择","Choose") : tr("加入草稿","Append to draft")}</option>
                {shared && <option value="share">{tr("共用总表 KR","Share master KR")}</option>}
                {distinct && <option value="keep">{tr("保留为独立 KR","Keep independent")}</option>}
                <option value="skip">{tr("跳过此行","Skip row")}</option>
              </select>}
            </label>
          </div>
            })}
            </div>
          </details>
        })}
      </div>
      {needsConfirmation && <label className="flex items-center gap-2"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)}/><Copy en="I reviewed ownership changes, warnings and skipped rows">我已核对负责人变更、提示和跳过的条目</Copy></label>}
      <p aria-live="polite"><Copy en="Ready">可追加</Copy> {preview.count} <Copy en="· Review">条 · 待确认</Copy> {preview.pending} <Copy en="· Skipped">条 · 跳过</Copy> {preview.skipped}{!ctx.english&&" 条"}</p>
    </>}
    <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-200 pt-4">
      <span className="mr-auto text-xs text-slate-500">{tr("仅追加到当前草稿，不覆盖已有内容。保存前可以继续修改。","Rows are appended to this draft without replacing existing work. Review them before publishing.")}</span>
      <button type="button" className={secondary} onClick={onCancel}><Copy en="Cancel">取消</Copy></button>
      {preview ? <button type="button" className={primary} disabled={!preview.count || !!preview.pending || needsConfirmation && !confirmed}
        onClick={() => onAppend(preview.groups)}><Copy en="Append to draft">追加到草稿</Copy></button> :
        <button type="button" className={primary} disabled={busy || !text.trim()} onClick={() => inspect()}>{busy ? tr("读取中…","Reading…") : tr("预览导入","Preview import")}</button>}
    </div>
  </section>
}
