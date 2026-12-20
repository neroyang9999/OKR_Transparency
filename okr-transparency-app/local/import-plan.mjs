// Parse only. Team and person names are resolved against the selected quarter by the editor.
const empty = error => ({ groups: [], warnings: [], errors: error ? [error] : [] })
export function resolveOwner(people, value) {
  const name = value.trim().normalize('NFKC').toLowerCase()
  if (!name) return ''
  const matches = people.filter(p => p.trim().normalize('NFKC').toLowerCase() === name)
  return matches.length === 1 ? matches[0] : null
}

const useful = value => /[\p{L}\p{N}]/u.test(value)
const aliases = {
  objective: ['目标', '季度目标', '目标o', 'o', 'objective', 'objectives', 'o目标', 'oobjective'],
  title: ['关键结果', '关键成果', '关键结果kr', 'kr', 'keyresult', 'keyresults', 'kr关键结果', 'krkeyresult'],
  criterion: ['验收标准', '验收条件', '衡量标准', 'criterion', 'criteria', 'acceptancecriteria', 'successcriteria'],
  team: ['主责团队', '负责团队', '所属团队', '团队', 'team', 'ownerteam', 'responsibleteam'],
  owner: ['负责人', '主责人', '责任人', 'owner', 'dri', '负责人dri', '负责人owner', 'assignee'],
  cadence: ['更新方式', 'cadence']
}
function column(value) {
  const label = value.normalize('NFKC').toLowerCase().replace(/[\s()"_-]/g, '')
  return Object.keys(aliases).find(key => aliases[key].includes(label))
}

function addRow(group, row, line, result) {
  const bracket = row.title.match(/[\[【]([^\]】]+)[\]】]$/u)
  if (bracket) {
    const note = bracket[1].replace(/^(?:负责人|owner|dri)\s*[:：]\s*/i, '').trim()
    const handoff = note.match(/^(.+?)[.。]\s*(?:switch to|handover to|移交|交接)/i)
    const name = handoff ? handoff[1].trim() : note
    if (/^[\p{L}][\p{L}\p{M} ·'’&-]*$/u.test(name) && !/^(stretch|optional|tbd|待定|挑战项)$/i.test(name)) {
      if (row.owner && row.owner !== name) result.errors.push(`第 ${line} 行的负责人和方括号内姓名不一致。`)
      row.owner ||= name
      if (handoff) result.warnings.push(`第 ${line} 行已保留交接说明，请核对负责人 ${name}。`)
      else row.title = row.title.slice(0, bracket.index).trim()
    } else result.warnings.push(`第 ${line} 行的括注已保留在原文，请核对负责人。`)
  }
  if (!useful(row.title)) result.errors.push(`第 ${line} 行缺少关键结果。`)
  else if (group) group.rows.push(row)
}

// A quote may contain both column and row separators. Keep physical line numbers for review.
function cells(text, delimiter, result) {
  const records = []
  let row = [], value = '', quoted = false, closed = false, start = 1, line = 1
  for (let i = 0; i <= text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === undefined) result.errors.push(`第 ${start} 行的引号未闭合。`)
      else if (ch === '"' && text[i + 1] === '"') { value += '"'; i++ }
      else if (ch === '"') { quoted = false; closed = true }
      else value += ch
    } else if (ch === delimiter || ch === '\n' || ch === undefined) {
      row.push(value.trim())
      value = ''
      closed = false
      if (ch !== delimiter) {
        if (row.some(Boolean)) records.push({ line:start, values:row })
        row = []
        start = line + 1
      }
    } else if (ch === '"' && !closed && !value.trim()) {
      quoted = true
      value = ''
    } else if ((closed && ch !== ' ') || (ch === '"' && delimiter === ',')) {
      result.errors.push(`第 ${line} 行引号格式有误，请检查分隔符或双引号。`)
      break
    } else value += ch
    if (ch === '\n') line++
  }
  return records
}

function parseTable(text, delimiter, result) {
  const [header, ...data] = cells(text, delimiter, result)
  if (!header || result.errors.length) return
  const fields = header.values.map(column)
  if (!fields.includes('objective') || !fields.includes('title')) {
    result.errors.push('首行需包含「目标」和「关键结果」两列。')
    return
  }
  const unused = []
  fields.forEach((field, i) => {
    const name = header.values[i] || `第 ${i+1} 列`
    if (!field) unused.push(name)
    else if (fields.indexOf(field) !== i) result.errors.push(`表头「${name}」与前面的列重复。`)
  })
  if (unused.length) result.warnings.push(`未采用列：${unused.join('、')}。`)
  if (result.errors.length) return
  const groups = new Map()
  let objective = ''
  for (const { line, values } of data) {
    if (values.length > fields.length && values.slice(fields.length).some(Boolean)) {
      result.errors.push(`第 ${line} 行超出表头列数，请检查逗号和引号。`)
      continue
    }
    const get = key => values[fields.indexOf(key)] || ''
    objective = get('objective') || objective
    if (!useful(objective)) {
      result.errors.push(`第 ${line} 行缺少目标，请先填写所属目标。`)
      continue
    }
    if (!groups.has(objective)) {
      const group = { title:objective, rows:[] }
      groups.set(objective, group)
      result.groups.push(group)
    }
    addRow(groups.get(objective), {
      title:get('title'), criterion:get('criterion'), team:get('team'), owner:get('owner')
    }, line, result)
  }
}

function parseLine(raw, i) {
  const prefix = raw.match(/^\s*/)[0].replace(/\t/g, '    ')
  const stripped = raw.trim().replace(/^#{1,6}\s*/, '').replace(/^(?:>\s*)+/, '')
    .replace(/(\*\*|__)(.+?)\1/g, '$2').trim()
  const bullet = /^([-+*•●▪◦])(?:\s+|(?=[^\x00-\x7f])|$)/.exec(stripped)
  const body = stripped.slice(bullet?.[0].length || 0).trim().replace(/^\[[xX ]\]\s+/, '')
  const token = body.replace(/^\d+[.)、]\s*/, '').replace(/[ＯＫＲｏｋｒ０-９]/g, v => v.normalize('NFKC'))
  const mark = /^(objective|目标|o|key\s*result|关键结果|关键成果|kr)\s*(?:[一二三四五六七八九十]+|\d+(?:[.．]\d+)*)?(?:\s*[:：、.．)）-]\s*|\s+|$)(.*)$/i.exec(token)
  const kind = mark ? /^(o|目标)/i.test(mark[1]) ? 'O' : 'KR' : ''
  const title = mark && body.slice(body.length - mark[2].length).trim()
  return { line:i+1, indent:prefix.length, kind, bullet:!!bullet, body, title, raw:stripped }
}

function parseOutline(text, result) {
  const blocks = []
  for (const line of text.split('\n').map(parseLine)) {
    if (!line.raw) continue
    if (line.kind === 'O') {
      if (!useful(line.title)) result.errors.push(`第 ${line.line} 行缺少目标标题。`)
      blocks.push({ heading:line, lines:[] })
    } else if (blocks.length) blocks.at(-1).lines.push(line)
    else if (!line.kind && /\bOKRs?\b/i.test(line.raw)) result.warnings.push(`第 ${line.line} 行已按文档标题跳过：${line.raw}`)
    else result.errors.push(`第 ${line.line} 行没有所属目标，请先写 O1: 目标。`)
  }
  for (const {heading, lines} of blocks) {
    const group = { title:heading.title, rows:[] }
    const numbered = lines.some(line => line.kind === 'KR')
    const first = lines[0]
    if (!numbered && !first?.bullet) {
      result.errors.push(`第 ${heading.line} 行的目标缺少明确的 KR。请标出 KR1:，或每条用 - 开头。`)
      continue
    }
    let row, continued = 0
    for (const line of lines) {
      const {body, raw} = line
      const milestone = /^(?:里程碑|milestone|\d+\s*月\s*\d+\s*日|\d+[/-]\d+(?:[/-]|\s*[:：])|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\w*\s*\d+)/i.test(body)
      if (line.kind === 'KR' || (!numbered && line.bullet && line.indent === first.indent && !milestone)) {
        row = { title:line.title ?? body, criterion:'', team:'', owner:'' }
        addRow(group, row, line.line, result)
      } else if (!row) {
        result.errors.push(`第 ${line.line} 行没有对应的 KR，请标明 KR1:。`)
      } else {
        const meta = /^(验收标准|验收条件|criteria|acceptance criteria|主责团队|team|负责人|owner|dri|更新方式|cadence)\s*[:：]\s*(.*)$/i.exec(body)
        const field = meta && column(meta[1])
        if (field === 'cadence') continue // Ignore the retired column in older templates.
        if (field && !meta[2]) result.errors.push(`第 ${line.line} 行缺少${meta[1]}内容。`)
        else if (field === 'owner' || field === 'team') {
          if (row[field] && row[field] !== meta[2]) result.errors.push(`第 ${line.line} 行的${meta[1]}与前文不一致。`)
          else row[field] = meta[2]
        } else {
          row.criterion += (row.criterion ? '\n' : '') + (meta?.[2] || raw)
          if (!meta) continued++
        }
      }
    }
    if (continued) result.warnings.push(`「${group.title}」有 ${continued} 行续文已保留在上一条 KR 的验收标准，请核对。`)
    if (group.rows.length) result.groups.push(group)
  }
}

function parse(text, delimiter) {
  if (typeof text !== 'string' || !text.trim()) return empty('请输入目标和关键结果。')
  if (text.includes('\0') || text.includes('\uFFFD')) return empty('请使用 UTF-8 编码的文本或表格。')
  const result = empty()
  const input = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const header = input.trimStart().split('\n', 1)[0]
  if (!delimiter) {
    if (header.includes('\t') && header.split('\t').some(column)) delimiter = '\t'
    else if (header.includes(',') && header.split(',').some(column) && !parseLine(header, 0).kind) delimiter = ','
  }
  if (delimiter) parseTable(input, delimiter, result)
  else parseOutline(input, result)
  if (!result.errors.length && !result.groups.length) result.errors.push('至少需要一个目标和一条关键结果。')
  return result
}

export function parsePlan(text) {
  return parse(text)
}

export async function readPlanFile(file) {
  const ext = file?.name?.split('.').pop().toLowerCase()
  if (!['csv','tsv','txt','md'].includes(ext)) return empty('支持 TXT、MD、CSV、TSV。Excel 请复制表格粘贴或另存为 UTF-8 CSV。')
  try {
    const text = new TextDecoder('utf-8', {fatal:true}).decode(await file.arrayBuffer())
    return parse(text, ext === 'csv' ? ',' : ext === 'tsv' ? '\t' : undefined)
  } catch {
    return empty('读取失败，请检查文件并另存为 UTF-8 编码。')
  }
}
