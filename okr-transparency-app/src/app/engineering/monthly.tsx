"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { CalendarDays, ChartNoAxesColumn, Check, ChevronRight, CircleHelp, Flag, ListFilter, PencilLine, TrendingUp, TriangleAlert, X } from "lucide-react";
import { monthKey, monthLabel, type Entry, type Group, type Q4Plan, type GoalChange } from "./model";
import { MemberName } from "../../components/member-name";
import { useUnsavedWarning } from "./month-editor";
import { filedBy, monthRow, meanOf, quarterTime, reviewRows, summarize, type Row } from "./monthly-model";
import s from "./monthly.module.css";

type Props = {
  q4?: Q4Plan;
  production?: boolean;
  english: boolean;
  rawEntries: Record<string, Entry>;
  stale: boolean;
  planTeam?: string | null;
  groups: Group[];
  month: number;
  entries: Record<string, Entry>;
  person: string;
  fillAll?: boolean;
  mine: boolean;
  meeting: boolean;
  editing: string | null;
  onEdit: (id: string | null) => void;
  onDetail: (id: string) => void;
  onSave: (id: string, entry: Entry, previous: Entry | null) => Promise<void>;
};

const fmt = (n: number) => Number(n.toFixed(1));
const pct = (n: number | undefined | null) => n == null ? "—" : fmt(n) + "%";
const signed = (n: number) => (n > 0 ? "+" : "") + fmt(n);

export function changeLabel(kind: GoalChange["kind"], english: boolean) {
  if (kind === "移交") return english ? "To SA" : "移交 SA";
  return english ? (kind === "改写" ? "Revised" : "Replaced") : "目标" + kind;
}

export function ProgressTrack({ current, prior, changed, elapsed }: {
  current?: number | null; prior?: number | null; changed?: boolean; elapsed?: number;
}) {
  if (current == null && (prior == null || changed)) return <span aria-hidden className={s.pending} />;
  // Historical scores can exceed 100%. Only the drawn width is capped.
  const previous = changed ? 0 : Math.min(prior ?? 0, 100);
  const now = Math.min(current ?? previous, 100);
  return (
    <span className={s.track} aria-hidden>
      <i className={s.past} style={{ width: pct(Math.min(now, previous)) }} />
      <i className={changed ? s.changedTrack : now < previous ? s.loss : s.rise} style={{ width: pct(Math.abs(now - previous)) }} />
      {elapsed !== undefined && <i className={s.marker} style={{ left: pct(elapsed) }} />}
    </span>
  );
}

function Editor({ row, month, onEdit, onSave, english, rawEntries }: Pick<Props, "month" | "onEdit" | "onSave" | "english" | "rawEntries"> & { row: Row }) {
  // Keep the exact original entry for the entire edit, including across background refreshes.
  const latest = rawEntries[monthKey(row.kr.id,month)] ?? null;
  const [initial] = useState(latest);
  const [score, setScore] = useState(String(initial?.score ?? ""));
  const [note, setNote] = useState(initial?.note ?? "");
  const [flag, setFlag] = useState(initial?.flag ?? false);
  const dirty = (score === "" ? undefined : Number(score)) !== initial?.score ||
    note !== (initial?.note ?? "") || flag !== !!initial?.flag;
  const outdated = latest?.score !== initial?.score || latest?.note !== initial?.note || latest?.flag !== initial?.flag;
  useUnsavedWarning(dirty, english);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus({ preventScroll: true });
    input.current?.select();
    input.current?.form?.scrollIntoView({ block: "nearest" });
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    if (!score || !input.current?.validity.valid) {
      setError(english ? "Enter 0–100% with up to one decimal place." : "请填写 0 到 100 的累计完成度，最多一位小数。");
      input.current?.focus();
      return;
    }
    if (!note.trim()) {
      setError(english ? "Summarize this month’s progress in one sentence." : "请用一句话说明本月进展。");
      return;
    }
    setError("");
    setSaving(true);
    try {
      await onSave(row.kr.id, { score: Number(score), note: note.trim(), flag }, initial);
    } catch (err) {
      setError(err instanceof Error ? err.message : english ? "Save failed. Try again." : "保存失败，请重试。");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className={s.editor} data-okr-dirty={dirty} onSubmit={submit} noValidate onChange={() => setError("")}>
      <div className={s.amount}>
        <label htmlFor="monthly-score">{english ? monthLabel(month,true) + " completion" : month + " 月末累计完成度"}</label>
        <div>
          <input ref={input} id="monthly-score" type="number" min={0} max={100} step={0.1} required disabled={saving}
            inputMode="decimal" placeholder="0–100" value={score} onChange={event => setScore(event.target.value)} />
          <span>%</span>
          {row.prior && !row.exception && <button type="button" disabled={saving} onClick={() => {
            setScore(String(row.prior?.score)); setError(""); input.current?.focus();
          }}>{english ? "Use prior" : "同上月"} {pct(row.prior.score)}</button>}
        </div>
      </div>
      <div className={s.story}>
        <div>
          <label htmlFor="monthly-note">{english ? "Progress" : "本月进展"}</label>
          <label><input type="checkbox" checked={flag} disabled={saving} onChange={event => setFlag(event.target.checked)} />{english ? "Discuss" : "会上讨论"}</label>
        </div>
        <input id="monthly-note" placeholder={english ? "What changed this month?" : "用一句话说明本月做了什么、结果如何"} value={note} required
          disabled={saving} maxLength={200} onChange={event => setNote(event.target.value)} />
      </div>
      <div className={s.actions}>
        <button type="button" disabled={saving} onClick={() => onEdit(null)}>{english ? "Cancel" : "取消"}</button>
        <button type="submit" disabled={saving}><Check size={15} />{saving ? (english ? "Saving…" : "保存中…") : english ? "Save" : "保存"}</button>
      </div>
      {row.reference && <div className={s.referenceBox}>
        <a href={row.reference.source} target="_blank" rel="noopener noreferrer">{row.reference.date} {english ? "Source" : "参考"} ↗</a>
        <span>{row.reference.note}</span>
        <button type="button" disabled={saving || !!note.trim()} onClick={() => {setNote(row.reference!.note);setError("");}}>{english ? "Use note" : "采用参考"}</button>
      </div>}
      {outdated && <div role="status" className={s.error}>{english
        ? "Updated in another tab. Copy your draft and reopen this entry to compare."
        : "其他窗口已更新，请先复制草稿，重新打开填报核对。"}</div>}
      {error && <div role="alert" className={s.error}>{error}</div>}
    </form>
  );
}

function Rollup({ title, rows, discussion, onDetail, english }: {
  title: string; rows: Row[]; english: boolean; discussion?: boolean; onDetail: Props["onDetail"];
}) {
  const summary = (row: Row) => row.kr.short + (discussion ? "" : row.change ? " " + signed(row.change) + " pp" : english ? " flat" : " 持平");
  const heading = <><b>{title}</b><span>{rows.length}{english ? "" : " 项"}</span></>;
  if (!rows.length) return <div className={s.rollup}>{heading}</div>;
  return (
    <details className={s.rollup}>
      <summary>{heading}<span>{rows.map(summary).join("　·　")}</span><ChevronRight size={15} /></summary>
      {rows.map(row => (
        <button key={row.kr.id} onClick={() => onDetail(row.kr.id)}>
          <b>{summary(row)}</b><span>{row.current?.note || (english ? "No note" : "未填写进展说明")}</span>
        </button>
      ))}
    </details>
  );
}

export function Monthly({ q4, production = false, english, rawEntries, stale, planTeam, groups, entries, month, person, fillAll = false, mine, meeting, editing, onEdit, onSave, onDetail }: Props) {
  const [today, setToday] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setToday(new Date()), 60000);
    return () => clearInterval(timer);
  }, []);
  const { elapsed, asOf } = quarterTime(month, today);
  const label = monthLabel(month, english);
  const previousLabel = monthLabel(month - 1, english);
  const pending = english ? "Due" : "待填";
  const discuss = english ? "Discuss" : "会上讨论";
  const flatLabel = english ? "Flat" : "持平";
  const downLabel = english ? "Down" : "回退";
  const published = q4 && month < 12;
  const sections = groups.map(group => ({
    group,
    rows: group.rows.flatMap((kr, i): Row[] => {
      if (mine && kr.owner !== person) return [];
      return [monthRow(kr, i + 1, month, entries, q4)];
    })
  }));
  const visible = sections.flatMap(section => section.rows);
  const publishedPair = !!q4 && month === 11 && !mine;
  const { eligible, filled, comparable, flat, lost, current, previous, diff, mixed,
    comparablePrior, comparableCurrent, comparableDiff } = summarize(visible, publishedPair);
  const transferred = visible.length - eligible.length;
  const canUpdate = !published && (!production || eligible.some(row => row.kr.owner === person && !!person && person !== "待确认"));
  const discussion = filled.filter(row => row.current?.flag);
  const changed = visible.filter(row => row.exception);
  const count = (n: number) => n + (english ? "" : " 项");
  const total = (n: number) => comparable.length ? count(n) : "—";
  const table = !!q4 && !meeting;
  const first = month === (q4 ? 10 : 1);
  const t = (zh: string, en: string) => english ? en : zh;
  const filters = reviewRows(eligible, elapsed);
  type Filter = keyof typeof filters;
  const [filter, setFilter] = useState<Filter | null>(null);
  const matched = filter && filters[filter].length ? filters[filter] : null;
  const filtered = sections.map(({group, rows}) => ({
    group, rows: matched ? rows.filter(row => matched.includes(row) || row.kr.id === editing) : rows
  }));
  const left = filtered.slice(0, 2);
  const right = filtered.slice(2);
  const hasRows = (parts: typeof filtered) => parts.some(part => part.rows.length);
  const single = mine || !!matched && (!hasRows(left) || !hasRows(right));

  function metric(key: Filter, title: string, value: string, caption: string) {
    const available = filters[key].length > 0;
    const Icon = key === "below" ? CalendarDays : key === "due" ? PencilLine : TriangleAlert;
    const selected = key === filter && available;
    return <button type="button" className={s.metric} aria-pressed={selected} disabled={!!editing || !available}
      onClick={() => setFilter(selected ? null : key)}>
      <span>{table && <Icon size={16} aria-hidden/>}{title}{available && (selected ? <X size={14}/> : <ListFilter size={14}/>)}</span>
      <strong>{value}</strong>
      <small>{selected ? t("取消筛选","Clear filter") : caption}</small>
    </button>;
  }

  function summaryBar() {
    const details = [
      lost.length && t("回退 " + lost.length, lost.length + " down"),
      flat.length && t("持平 " + flat.length, flat.length + " flat"),
      discussion.length && t("讨论 " + discussion.length, discussion.length + " flagged")
    ].filter(Boolean).join(" · ");
    const filed = filled.length + " / " + eligible.length;
    const trend = mixed ? comparableDiff : diff;
    const showDue = !published && filters.due.length > 0;
    return <section className={s.metrics} aria-label={t("本月摘要","Monthly summary")}>
      <div className={s.metric}>
        <span>{table && <ChartNoAxesColumn size={16} aria-hidden/>}{mine ? t("我的均值","My average") : published ? t("整体完成度","Completion") : t("已填均值","Filed average")}</span>
        <strong>{current == null ? pending : pct(current)}</strong>
        <small>{published ? t("共 " + eligible.length + " 项 KR",eligible.length + " KRs") : t("已填 ","Filed ") + filed}</small>
      </div>
      {!first && <div className={s.metric}>
        <span>{table && <TrendingUp size={16} aria-hidden/>}{t("较上月","Monthly change")}
          <button type="button" className={s.explain} aria-label={t("查看计算口径","Calculation details")}>
            <CircleHelp size={14}/>
            <span role="tooltip">
              {publishedPair ? t("整体均值按 12 项 KR 等权计算，包含 3 项变更和 1 项移交。","The average includes all 12 KRs, with three revised targets and one transfer.")
                : t("环比仅比较两月均已填报且目标相同的 KR。","Changes use matching targets reported in both months.")}
              <br/>{t("可比 ","Comparable ") + count(comparable.length)}
              {comparableDiff !== null && <> · {pct(comparablePrior)} → {pct(comparableCurrent)} ({signed(comparableDiff)} pp)</>}
              <br/>{t("pp 表示百分点。","pp = percentage points.")}
            </span>
          </button>
        </span>
        <strong className={trend === null ? s.neutral : trend < 0 ? s.down : s.up}>{trend === null ? "—" : <>{signed(trend)}<em> pp</em></>}</strong>
        <small>{trend === null ? t("暂无可比数据","No comparison") : previousLabel + " " + pct(previous)}</small>
      </div>}
      {metric("below",t("季度时间进度","Quarter elapsed"),pct(elapsed),t("截至 ","As of ") + asOf)}
      {showDue && metric("due",t("待填报","Due"),count(filters.due.length),transferred ? t("另有 " + transferred + " 项移交",transferred + " transferred") : t("仅看未填项","View pending"))}
      {(!first && !showDue || filters.watch.length > 0) &&
        metric("watch",t("需关注","For review"),count(filters.watch.length),details || t("暂无异常","None"))}
    </section>;
  }

  function renderRow(row: Row) {
    const { kr, current: value, prior, change } = row;
    const owner = english && kr.owner === "待确认" ? "TBD" : kr.owner;
    const editable = !row.handedOff && !published && (!q4 || !meeting) &&
      (fillAll || (kr.owner === person && !!person && person !== "待确认"));
    const active = editable && editing === kr.id;
    const score = value ? pct(value.score) : <span className={s.missing}>{row.handedOff ? "—" : pending}</span>;
    return (
      <div key={kr.id} className={active ? s.active : s.item}>
        <div className={s.row}>
          <button className={s.name} title={owner + " · " + kr.goal} onClick={() => onDetail(kr.id)}>
            <span>KR{row.number}</span>{kr.title}{value?.flag && <Flag size={13} aria-label={discuss} />}
          </button>
          {table ? <span className={s.person}><MemberName href={kr.ownerHref}>{owner}</MemberName></span> : <ProgressTrack current={value?.score} prior={prior?.score} changed={!!row.exception} elapsed={elapsed} />}
          {!first && <span>{pct(row.exception ? null : prior?.score)}</span>}
          {table && <span className={s.bar} aria-hidden>
            {value && <i style={{ width: pct(Math.min(value.score, 100)) }}/>}
          </span>}
          {editable ? (
            <button className={s.edit} onClick={() => onEdit(active ? null : kr.id)} aria-expanded={active}
              aria-label={english ? "Update " + kr.short + " for " + label : "更新" + kr.short + "的" + month + "月进展"} title={english ? "Update " + label : "更新 " + month + " 月进展"}>
              <PencilLine size={13} />{score}
            </button>
          ) : q4 && !production && !meeting && !value && !row.handedOff ? (
            <button className={s.pendingAction} title={owner + (english ? " · View update options" : " · 查看填报入口")} onClick={() => onDetail(kr.id)}>{pending}</button>
          ) : <b title={(english ? "Owner · " : "负责人 · ") + owner}>{score}</b>}
          {row.exception ? <button className={s.changed} onClick={() => onDetail(kr.id)} title={row.exception.note}>
            {changeLabel(row.exception.kind, english)}
          </button> : !first && <span className={change === null || change === 0 ? s.neutral : change < 0 ? s.down : s.up}>
            {change === null ? "—" : change === 0 ? flatLabel : signed(change)}
          </span>}
          {!active && value && <button className={s.note} title={value.note} onClick={() => onDetail(kr.id)}>
            {filedBy(value, english) && <span className={s.reference}>{filedBy(value, english)}</span>}
            {value.note || <span className={s.missing}>{english ? "No note" : "未填写进展说明"}</span>}
          </button>}
          {!active && !value && q4 && <button className={s.note} onClick={() => onDetail(kr.id)} title={row.reference?.note || kr.goal}>
            {!table && <span className={s.owner}>{owner}</span>}
            {row.handedOff ? <span className={s.changed}>{english ? "Transferred to SA · Replacement pending · No update due" : "已移交 SA · 替代目标待确认，无需填报"}</span>
              : row.reference ? <><span className={s.reference}>{english ? "Source" : "参考"}</span>{row.reference.note}</>
              : <span className={s.missing}>{english ? "No verified December progress yet" : "暂无可核实的 12 月进展"}</span>}
          </button>}
        </div>
        {active && <Editor key={month} english={english} rawEntries={rawEntries} row={row} month={month} onEdit={onEdit} onSave={onSave} />}
      </div>
    );
  }

  function board(title: string, parts: typeof sections) {
    const rows = parts.flatMap(section => section.rows).filter(row => !row.handedOff);
    const reported = rows.filter(row => row.current).length;
    return (
      <section className={s.board}>
        {!table && <div className={s.boardTitle}><h2>{title}</h2><span>{reported < rows.length ? (english ? "Filed " : "已填 ") + reported + "/" + rows.length : rows.length + (english ? " KRs" : " 项 KR")} · {english ? "Avg" : "平均"} <b>{pct(meanOf(rows))}</b></span></div>}
        {table ? <div className={s.columns}>
          <span>{t("关键结果","Key result")}</span><span>{t("负责人","Owner")}</span>
          {!first && <span>{previousLabel}</span>}
          <span className={s.current}>{label} {t("完成度","completion")}</span>
          {!first && <span>{t("变化 (pp)","Δ (pp)")}</span>}
          <span>{t("本月进展","Monthly update")}</span>
        </div> : <div className={s.columns}>
          <span>{english ? "Key results and progress" : "关键结果与本月进展"}</span>
          {q4 ? <span className={s.keys}>
            {!first && <><i className={s.past}/>{t("上月","Prior")}</>}
            <i className={s.rise}/>{first ? t("完成度","Progress") : t("本月新增","Gain")}
          </span> : <span>{english ? "Progress" : first ? "完成度" : "进度对比"}</span>}
          {!first && <span>{previousLabel}</span>}<span>{label}</span>{!first && <span>{english ? "Δ (pp)" : "变化 (pp)"}</span>}
        </div>}
        {parts.filter(part => part.rows.length).map(({ group, rows: items }) => (
          <div className={s.group} key={group.id}>
            <h3 title={group.en}><span className={table ? "okr-code" : undefined}>{group.id}</span>{group.cn}<b>{pct(meanOf(items))}</b></h3>
            {items.map(renderRow)}
          </div>
        ))}
        {!rows.length && <p className={s.empty}>{english ? "No KRs are due for this owner." : "当前负责人没有需要填报的 KR。"}</p>}
      </section>
    );
  }

  return (
    <div className={[s.report, table && s.table, q4 && s.q4, meeting && s.meeting, first && s.first, mine && s.mine].filter(Boolean).join(" ")}>
      {stale && <div role="alert" className={s.error}>{english ? "Refresh failed. Showing the last available data." : "刷新失败，当前显示上次读取的数据。"}</div>}
      {planTeam && planTeam !== "Engineering" && <p className={s.scope}>{english
        ? "Monthly reports and meetings cover all Engineering teams. The " + planTeam + " filter is off."
        : "月报和会议按 Engineering 总表展示，未按 " + planTeam + " 筛选。"}</p>}
      {q4 ? summaryBar() : <>
      <section className={s.stats} aria-label={english ? "Monthly summary" : "本月摘要"}>
        <div className={s.compare}>
          <span>{mine ? t("我的均值","My avg") : t("平均完成度","Filed avg")}</span>
          {!first && !mixed && previous !== null && <>{previousLabel} <b>{pct(previous)}</b><span>→</span></>}
          {label} <strong>{current === null ? pending : pct(current)}</strong>
          {diff !== null && !mixed && <b className={diff < 0 ? s.down : s.up}>{signed(diff)} pp</b>}
        </div>
        <div>{t("模拟进度","Simulated")} ({asOf})<b>{elapsed}%</b></div>
        <div>{english ? "Filed" : "已填报"}<b>{filled.length} / {eligible.length}</b></div>
        <div>{flatLabel}<b>{total(flat.length)}</b></div>
        <div>{downLabel}<b className={lost.length ? s.down : undefined}>{total(lost.length)}</b></div>
      </section>
      <div className={s.legend}>
        {!first && <span className={s.comparable}>
          {english ? "Comparable" : "可比"} {count(comparable.length)}
          {(publishedPair || mixed) && comparableDiff !== null && <> · {pct(comparablePrior)} → {pct(comparableCurrent)} <b>{signed(comparableDiff)} pp</b></>}
        </span>}
        {!!transferred && <span className={s.changed}>{english ? "Transferred to SA" : "另有移交 SA"} {count(transferred)}</span>}
        {!first && <span><i className={s.past} />{previousLabel}{english ? " total" : "完成"}</span>}
        <span><i className={s.rise} />{label}{english ? (first ? " total" : " gain") : first ? "完成" : "新增"}</span>
        {!!lost.length && <span><i className={s.loss} />{downLabel}</span>}
        <span><i className={s.time} />{english ? "Time elapsed" : "时间进度"}</span>
        {!!changed.length && !transferred && <span><i className={s.changedTrack} />{english ? "Changed or transferred" : "目标变更或移交"}</span>}
        {!!discussion.length && <span><Flag size={13} />{discuss}</span>}
        {!meeting && <span className={s.hint}>{canUpdate && <><PencilLine size={13} />{english ? "Update" : "填报进展"}　</>}{english ? "Select a KR for details" : "点击 KR 查看完整记录"}</span>}
      </div>
      </>}
      {filter && matched && <div className={s.selection}>
        {filter === "watch" ? t("需关注","For review") : filter === "below" ? t("低于季度时间进度，仅供对照","Below elapsed time · for reference") : t("待填报","Due")} · {count(matched.length)}
        <button type="button" disabled={!!editing} onClick={() => setFilter(null)}>{t("清除筛选","Clear filter")} <X size={13}/></button>
      </div>}
      <div className={s.boards} data-single={table || single}>
        {table ? board("", filtered) : mine ? board(person + (english ? " · My KRs" : " · 我的 KR"), filtered) : <>
          {hasRows(left) && board(q4 ? (english ? "EOL software & applications" : "EOL 软件与应用") : (english ? "Quality & DeteX" : "产品质量与 DeteX"), left)}
          {hasRows(right) && board(q4 ? (english ? "DeteX & new technology" : "DeteX 与新技术") : (english ? "EOL margin, technology & IP" : "EOL 毛利、新技术与知识产权"), right)}
        </>}
      </div>
      {!q4 && <>
      <div key={String(month) + person + mine} className={s.bottom}>
        <Rollup title={english ? "Flat or down" : "持平与回退"} rows={[...lost, ...flat]} onDetail={onDetail} english={english} />
        <Rollup title={english ? "For discussion" : "本月待讨论"} rows={discussion} discussion onDetail={onDetail} english={english} />
      </div>
      <div className={s.foot}>
        <span>{first ? t("季度首月，暂无上月数据。","First month of the quarter. No prior month to compare.")
          : t("按已填 KR 等权平均。变化按两个月均已填报的 KR 计算，pp 表示百分点。","Averages include submitted KRs. Changes use KRs filed in both months. pp = percentage points.")}</span>
        <span>{t("本地体验 · 月度进展为模拟数据","Local preview · Simulated monthly progress")}</span>
      </div>
      </>}
    </div>
  );
}
