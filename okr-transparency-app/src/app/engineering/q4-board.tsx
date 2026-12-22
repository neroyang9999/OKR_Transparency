"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronDown, ExternalLink, FilePenLine, Minimize2, Presentation } from "lucide-react";
import { MemberName } from "../../components/member-name";
import { Overlay } from "./board";
import { activePeriod, isHandedOff, monthKey, monthLabel, monthSpan, type Entry, type Kr, type Q4Plan } from "./model";
import { periodStageLabel } from "../../lib/period-stages";
import type { AdminPeriodStatus } from "../../lib/admin/config";
import { changeLabel, Monthly } from "./monthly";
import { confirmLeave, useMonthEntries } from "./month-editor";
import { localizedQ4 } from "./q4-english";
import { latestReports, reportNotes, reportTrend } from "./latest-report";
import { filedBy } from "./monthly-model";
import { QuarterPlan } from "./quarter";
import type { ArchiveTeam } from "../../lib/engineering/archive";
import { Wording, wording } from "./wording";
import { QuarterPicker, type QuarterChoice } from "./quarter-picker";
import s from "./board.module.css";

type Props = {
  data: Q4Plan;
  production?: boolean;
  choices: QuarterChoice[];
  initialPerson: string;
  /** An administrator may file for every owner. The server checks this again on save. */
  fillAll?: boolean;
  english: boolean;
  stage?: AdminPeriodStatus;
  master?: ArchiveTeam;
};

function rememberPerson(name: string) {
  document.cookie = "okr-q4-person=" + encodeURIComponent(name) + "; Path=/; SameSite=Lax";
}

export function Q4Board({data: initial, choices, initialPerson, english, stage = "active", master, production = false, fillAll = false}: Props) {
  const router = useRouter();
  const params = useSearchParams();
  const monthly = params.get("tab") === "monthly";
  const [lastMonth, setLastMonth] = useState(11);
  const month = params.get("month") === "10" ? 10 : params.get("month") === "12" ? 12
    : monthly ? 11 : lastMonth;
  const [previewPerson, setPerson] = useState(initialPerson);
  const person = production ? initialPerson : previewPerson;
  const [mine, setMine] = useState(false);
  const meeting = monthly && params.get("meeting") === "1";
  const { entries: rawEntries, saveEntry, stale } = useMonthEntries(activePeriod, initial.entries, meeting, english, production);
  const sourceData = { ...initial, entries: rawEntries };
  const data = localizedQ4(sourceData, english);
  // Monthly reports may use a revised target. Only the plan uses the full master wording.
  const planGroups = monthly ? data.groups : data.groups.map((group, i) => {
    const objective = master?.objectives[i];
    if (!objective) return group;
    return {
      ...group, cn: wording(objective.title, objective.summary, false), en: wording(objective.title, objective.summary, true),
      rows: group.rows.map((kr, j) => {
        const result = objective.results[j];
        if (!result || result.owner !== kr.owner) return kr;
        return { ...kr, goal: wording(result.text, result.summary, english) };
      })
    };
  });
  const { entries } = data;
  const latest = latestReports(data);
  const [detailId, setDetail] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const all = data.groups.flatMap(group => group.rows);
  const detail = all.find(kr => kr.id === detailId);
  const detailGroup = data.groups.findIndex(group => group.rows.some(row => row.id === detailId));
  const detailIndex = data.groups[detailGroup]?.rows.findIndex(row => row.id === detailId);
  const sourceRow = master?.objectives[detailGroup]?.results[detailIndex];
  const people = [...new Set(all.map(kr => kr.owner))];
  const owned = all.filter(kr => person && person !== "待确认" && kr.owner === person);
  const due = owned.filter(kr => !isHandedOff(data, kr.id, 12));
  const fillable = fillAll ? all.filter(kr => !isHandedOff(data, kr.id, 12)) : due;
  const unfiled = (kr: Kr) => !entries[monthKey(kr.id,12)];
  const editing = monthly && month === 12 && !meeting
    ? fillable.find(kr => kr.id === params.get("edit"))?.id ?? null : null;

  function view(nextMonth: number | null, edit: string | null = null, confirm = true, present = meeting) {
    if (confirm && editing && editing !== edit && !confirmLeave(english)) return false;
    const query = new URLSearchParams(window.location.search);
    query.set("period", activePeriod);
    query.delete("scope");
    query.delete("group");
    if (nextMonth && present) query.set("meeting", "1");
    else query.delete("meeting");
    if (nextMonth) {
      query.set("tab", "monthly");
      query.set("month", String(nextMonth));
    } else {
      setLastMonth(month);
      query.delete("tab");
      query.delete("month");
    }
    if (edit) query.set("edit", edit);
    else query.delete("edit");
    window.history.replaceState(null, "", "?" + query);
    return true;
  }

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(""), 2300);
    return () => clearTimeout(timer);
  }, [message]);

  const escape = useEffectEvent((e: KeyboardEvent) => {
    if (e.key !== "Escape" || detailId) return;
    if (editing) view(month);
    else if (meeting) toggleMeeting();
  });
  useEffect(() => {
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, []);

  function selectPerson(name: string) {
    if (production) return;
    rememberPerson(name);
    setPerson(name);
  }

  function canFill(kr: Kr) {
    return !meeting && !isHandedOff(data, kr.id, 12) && (!production || fillable.includes(kr));
  }

  function fill(kr: Kr) {
    if (!canFill(kr) || !view(12, kr.id)) return;
    selectPerson(kr.owner);
    // An administrator may be filing for someone the "My KRs" filter hides.
    if (production && kr.owner !== person) setMine(false);
    setDetail(null);
  }

  async function save(id: string, entry: Entry, previous: Entry | null) {
    const saved = await saveEntry(id, 12, entry, previous);
    if (new URLSearchParams(window.location.search).get("edit") === id) view(12, null, false);
    setMessage(production && !saved.noteLocalized
      ? (english ? "Original saved. Save again to retry translation." : "原文已保存，翻译暂不可用，可再次保存重试。")
      : production ? (english ? "December progress saved" : "12 月进展已保存")
      : (english ? "December progress saved locally" : "12 月进展已保存到本机"));
    router.refresh();
  }

  function toggleMeeting() {
    if (!view(month, null, true, !meeting)) return;
    setMine(false);
    window.scrollTo(0,0);
  }

  const months = [10,11,12].map(m => <button key={m} aria-pressed={monthly && month === m} onClick={() => {
    if ((!monthly || m !== month) && view(m)) setMine(false);
  }}>{monthLabel(m, english)}{!meeting && (english ? " progress" : "进展")}</button>);
  const published = month !== 12;
  const tabs = <div className="okr-segments">
    <button aria-pressed={!monthly} onClick={() => { if (monthly && view(null)) setMine(false); }}>{english ? "Quarterly plan" : "季度计划"}</button>
    {months}
  </div>;
  return <div className={s.board} data-meeting={meeting} data-quarter="q4">
    <div className={s.hero}>
      <h1>{meeting ? (english ? "Engineering progress" : "工程 OKR 完成度") : (english ? "Engineering OKRs" : "工程总表")}</h1>
      {meeting ? <>
        <span className={s.subtitle}>2026 Q4</span>
        <div className={s.right}>
          <div className={s.months} aria-label={english ? "Choose month" : "选择月份"}>{months}</div>
          <button className={s.outline} onClick={toggleMeeting}><Minimize2 size={15}/>{english ? "Exit" : "退出会议"}</button>
        </div>
      </> : <>
        <QuarterPicker current={activePeriod} choices={choices} english={english} status={periodStageLabel(stage, english ? "en" : "zh")}/>
        <div className={s.right}>
          {(!monthly || !published) && (!production || fillable.length > 0) && <button className={s.outline} disabled={!fillable.length} onClick={() => fill(due.find(unfiled) ?? fillable.find(unfiled) ?? due[0] ?? fillable[0])}>
            <FilePenLine size={16}/>{english ? "Update Dec" : "填报 12 月"}
          </button>}
          <button className={s.primary} onClick={toggleMeeting}><Presentation size={18}/>{english ? "Present" : "会议模式"}</button>
        </div>
      </>}
    </div>
    {monthly && !meeting && <div className={s.toolbar} data-report={true}>
      {tabs}
        {!published && <span className={s.subtitle}>{!production ? (english ? "Local updates" : "本地填报")
          : !fillable.length ? (english ? "No December updates available for your account" : "当前账号暂无可填报的 12 月 KR") : null}</span>}
        {published && <a href={data.reports[month]} className={s.source} target="_blank" rel="noopener noreferrer">
          {english ? "Source report" : "月报原文"}<ExternalLink size={13}/>
        </a>}
        {(!production || owned.length > 0) && <div className={s.filters}>
          <button aria-pressed={!mine} onClick={() => { if (mine && view(month)) setMine(false); }}>{english ? "All KRs" : "全部 KR"}</button>
          <button aria-pressed={mine} onClick={() => { if (!mine && view(month)) setMine(true); }}>{english ? "My KRs" : "我的 KR"} {published ? owned.length : due.length}</button>
          {!production && <label title={english ? "Local owner" : "本地切换负责人"}>{person}<ChevronDown size={14}/>
            <select aria-label={english ? "Switch owner" : "切换负责人"} value={person} onChange={e => { if (view(month)) selectPerson(e.target.value); }}>
              {people.map(name => <option key={name}>{name}</option>)}
            </select>
          </label>}
        </div>}
    </div>}
    {monthly ? <Monthly key={[month, mine, meeting, person].join("-")} q4={data} production={production} english={english} rawEntries={rawEntries} stale={stale} planTeam={params.get("group")} groups={data.groups} entries={entries} month={month} person={person} fillAll={fillAll}
      mine={mine} meeting={meeting} editing={editing} onSave={save} onEdit={id => view(12,id)}
      onDetail={setDetail}/>
      : <>
        {stale && <p role="alert" className={s.revisionNote}>{english ? "Refresh failed. Showing the last available data." : "刷新失败，当前显示上次读取的数据。"}</p>}
        <QuarterPlan tabs={tabs} groups={planGroups} updates={{
          latest, changes: data.changes, months: monthSpan(10, english),
          trend: Object.fromEntries(all.map(kr => [kr.id, reportTrend(data, kr.id, english)])),
          notes: Object.fromEntries(all.map(kr => [kr.id, [...reportNotes(data, kr.id, english), filedBy(latest[kr.id]?.entry, english)].filter(Boolean)]))
        }} english={english} onDetail={setDetail}/>
      </>}
    {message && <div role="status" className={s.toast}>{message}</div>}
    {detail && <Q4Detail english={english} kr={detail} data={data} rawEntries={rawEntries} month={monthly ? month : latest[detail.id]?.month ?? 11} person={person} fillAll={fillAll}
      master={sourceRow}
      close={() => setDetail(null)} edit={canFill(detail) && (!monthly || month === 12) ? () => fill(detail) : undefined}/>}
  </div>;
}

function Q4Detail({kr,data,rawEntries,month,person,fillAll,close,edit,english,master}: {
  master?: ArchiveTeam["objectives"][number]["results"][number];
  english: boolean;
  kr: Kr; data: Q4Plan; rawEntries: Record<string,Entry>; month: number; person: string; fillAll: boolean;
  close: () => void; edit?: () => void;
}) {
  const change = data.changes[kr.id];
  const ref = data.references[kr.id];
  const current = month === 10 && change?.october ? change.october : kr;
  const owner = kr.owner === person || kr.owner === "待确认" ? "" : kr.owner;
  return <Overlay title={current.title} close={close} side>
    <p className={s.subtitle}>2026 Q4　/　{monthLabel(month,english)}　　{english ? "Owner" : "负责人"}　<MemberName href={kr.ownerHref}>{kr.owner}</MemberName></p>
    <p>{current.goal}</p>
    <details className={s.fullTarget}>
      <summary className={s.changeLink}>{english ? "Quarterly criteria and source" : "完整验收标准与原文"}</summary>
      {master ? <>
        <Wording original={master.text} translation={master.summary} english={english}/>
        {master.variance && <div className={s.revisionNote}>
          <b>{english ? "Master note" : "Master 补充说明"}</b>
          <Wording original={master.variance} translation={master.varianceTranslation} english={english}/>
        </div>}
      </> : <p className={s.original}>{kr.original}</p>}
      {current.original !== (master?.text ?? kr.original) && <details>
        <summary>{english ? "Report wording" : "查看月报原文"}</summary>
        <p className={s.original}>{current.original}</p>
      </details>}
    </details>
    {change && <div className={s.revisionNote}>
      <b>{monthLabel(11,english)} · {changeLabel(change.kind,english)}</b>
      <p>{change.note}</p>
      {change.october && <><p>{monthLabel(10,english)}　{change.october.goal}</p><p>{english ? "From Nov" : "11 月起"}　{kr.goal}</p></>}
    </div>}
    <h3>{english ? "Monthly history" : "月度记录"}</h3>
    {[10,11,12].map(m => {
      const key = monthKey(kr.id,m);
      const transferred = isHandedOff(data, kr.id, m);
      const entry = transferred ? undefined : data.entries[key];
      const original = rawEntries[key]?.note;
      return <div key={m} className={s.record} data-selected={m === month}>
        <b>{monthLabel(m,english)}　{transferred ? (english ? "Transferred · No update due" : "已移交 · 无需填报") : entry ? entry.score + "%" : (english ? "Due" : "待填")}</b>
        {entry?.flag && <span>{english ? "Discuss" : "会上讨论"}</span>}
        {m < 12 && <a className={s.originalLink} href={data.reports[m]} target="_blank" rel="noopener noreferrer">{english ? "Original report" : "月报原文"} ↗</a>}
        {entry && <p>{entry.note}</p>}
        {filedBy(entry, english) && <p className={s.actual}>{filedBy(entry, english)}</p>}
        {entry && original && original !== entry.note && <details>
          <summary className={s.changeLink}>{english ? "View original update" : "查看填报原文"}</summary>
          <p className={s.original}>{original}</p>
        </details>}
        {data.actuals[key] && <p className={s.actual}>{english ? "Reported result" : "月报实绩"}　{data.actuals[key].replaceAll("\n"," · ")}</p>}
        {m === 12 && !transferred && ref && <p><a className={s.changeLink} href={ref.source} target="_blank" rel="noopener noreferrer">{ref.date} {english ? "Source" : "参考"} ↗</a>　{ref.note}</p>}
      </div>;
    })}
    {edit && <button className={s.primary} onClick={edit}>
      {english ? "Update December" + (owner && (fillAll ? " for " : " as ") + owner)
        : (owner && (fillAll ? "代 " + owner + " " : "以 " + owner + " 身份")) + "填报 12 月进展"}
    </button>}
  </Overlay>;
}
