"use client";

import { useEffect, useEffectEvent, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronDown, ExternalLink, FilePenLine, Presentation } from "lucide-react";
import { Overlay } from "./board";
import { activePeriod, isHandedOff, monthKey, monthLabel, quarterStatus, type Entry, type Kr, type Q4Plan } from "./model";
import { changeLabel, Monthly } from "./monthly";
import { confirmLeave, useMonthEntries } from "./month-editor";
import { localizedQ4 } from "./q4-english";
import { QuarterPicker, type QuarterChoice } from "./quarter-picker";
import s from "./board.module.css";

type Props = {
  data: Q4Plan;
  production?: boolean;
  choices: QuarterChoice[];
  initialPerson: string;
  english: boolean;
  source: string;
  children: ReactNode;
};

function rememberPerson(name: string) {
  document.cookie = "okr-q4-person=" + encodeURIComponent(name) + "; Path=/; SameSite=Lax";
}

export function Q4Board({data: initial, choices, initialPerson, english, source, children, production = false}: Props) {
  const router = useRouter();
  const params = useSearchParams();
  const monthly = params.get("tab") === "monthly";
  const [lastMonth, setLastMonth] = useState(11);
  const month = params.get("month") === "10" ? 10 : params.get("month") === "12" ? 12
    : monthly ? 11 : lastMonth;
  const [previewPerson, setPerson] = useState(initialPerson);
  const person = production ? initialPerson : previewPerson;
  const [mine, setMine] = useState(false);
  const [meeting, setMeeting] = useState(false);
  const { entries: rawEntries, saveEntry, stale } = useMonthEntries(activePeriod, initial.entries, meeting, english, production);
  const sourceData = { ...initial, entries: rawEntries };
  const data = localizedQ4(sourceData, english);
  const { entries } = data;
  const [detailId, setDetail] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const all = data.groups.flatMap(group => group.rows);
  const detail = all.find(kr => kr.id === detailId);
  const people = [...new Set(all.map(kr => kr.owner))];
  const owned = all.filter(kr => person && person !== "待确认" && kr.owner === person);
  const due = owned.filter(kr => !isHandedOff(data, kr.id, 12));
  const editing = monthly && month === 12 && !meeting
    ? due.find(kr => kr.id === params.get("edit"))?.id ?? null : null;

  function view(nextMonth: number | null, edit: string | null = null, confirm = true) {
    if (confirm && editing && editing !== edit && !confirmLeave(english)) return false;
    const query = new URLSearchParams(window.location.search);
    query.set("period", activePeriod);
    query.delete("scope");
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
    else setMeeting(false);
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
    return !meeting && !isHandedOff(data, kr.id, 12) && (!production || owned.includes(kr));
  }

  function fill(kr: Kr) {
    if (!canFill(kr) || !view(12, kr.id)) return;
    selectPerson(kr.owner);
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
    if (!view(month)) return;
    setMine(false);
    setMeeting(!meeting);
    window.scrollTo(0,0);
  }

  const months = <div className={s.months} aria-label={english ? "Choose month" : "选择月份"}>
    {[10,11,12].map(m => <button key={m} aria-pressed={month === m} onClick={() => {
      if (m !== month && view(m)) setMine(false);
    }}>{monthLabel(m, english)}</button>)}
  </div>;
  const published = month !== 12;
  const sourceLabel = published ? (english ? "Report · Read only" : "公司月报 · 只读")
    : !production ? (english ? "Local updates" : "本地填报")
    : person ? (english ? "Owner updates" : "负责人填报") : (english ? "Read only" : "只读");
  return <div className={s.board} data-meeting={meeting}>
    <div className={s.hero}>
      <h1>{meeting ? (english ? "Engineering progress" : "工程 OKR 完成度") : (english ? "Engineering OKRs" : "Engineering 总表")}</h1>
      {meeting ? <>
        <span className={s.subtitle}>2026 Q4 · {sourceLabel}</span>
        <div className={s.right}>{months}<button className={s.outline} onClick={toggleMeeting}>{english ? "Exit" : "退出会议"}</button></div>
      </> : <>
        <QuarterPicker current={activePeriod} choices={choices} english={english}/>
        <span className={s.phase}>{quarterStatus(activePeriod,english)}</span>
        <div className={s.right}>
          {(!production || due.length > 0) && <button className={s.outline} disabled={!due.length} onClick={() => fill(due.find(kr => !entries[monthKey(kr.id,12)]) ?? due[0])}>
            <FilePenLine size={16}/>{english ? "Update Dec" : "填报 12 月"}
          </button>}
          <button className={s.primary} onClick={toggleMeeting}><Presentation size={18}/>{english ? "Present" : "会议模式"}</button>
        </div>
      </>}
    </div>
    {!meeting && <div className={s.toolbar} data-report={monthly}>
      <div className={s.tabs}>
        <button aria-pressed={!monthly} onClick={() => { if (monthly && view(null)) setMine(false); }}>{english ? "Quarterly plan" : "季度计划"}</button>
        <button aria-pressed={monthly} onClick={() => { if (!monthly) view(month); }}>{english ? "Monthly progress" : "月度进展"}</button>
      </div>
      {monthly ? <>
        {months}
        <span className={s.subtitle}>{sourceLabel}</span>
        {(!production || owned.length > 0) && <div className={s.filters}>
          <button aria-pressed={!mine} onClick={() => { if (mine && view(month)) setMine(false); }}>{english ? "All KRs" : "全部 KR"}</button>
          <button aria-pressed={mine} onClick={() => { if (!mine && view(month)) setMine(true); }}>{english ? "My KRs" : "我的 KR"} {published ? owned.length : due.length}</button>
          {!production && <label title={english ? "Local owner" : "本地切换负责人"}>{person}<ChevronDown size={14}/>
            <select aria-label={english ? "Switch owner" : "切换负责人"} value={person} onChange={e => { if (view(month)) selectPerson(e.target.value); }}>
              {people.map(name => <option key={name}>{name}</option>)}
            </select>
          </label>}
        </div>}
      </> : <a className={s.source} href={source} target="_blank" rel="noopener noreferrer">
        {english ? "Open master document" : "查看 Master 原表"}<ExternalLink size={14}/>
      </a>}
    </div>}
    {monthly ? <Monthly q4={data} production={production} english={english} rawEntries={rawEntries} stale={stale} planTeam={params.get("group")} groups={data.groups} entries={entries} month={month} person={person}
      mine={mine} meeting={meeting} editing={editing} onSave={save} onEdit={id => view(12,id)}
      onDetail={setDetail}/>
      : <div className={s.plan}>{children}</div>}
    {message && <div role="status" className={s.toast}>{message}</div>}
    {detail && <Q4Detail english={english} kr={detail} data={data} rawEntries={rawEntries} month={month} person={person}
      close={() => setDetail(null)} edit={canFill(detail) ? () => fill(detail) : undefined}/>}
  </div>;
}

function Q4Detail({kr,data,rawEntries,month,person,close,edit,english}: {
  english: boolean;
  kr: Kr; data: Q4Plan; rawEntries: Record<string,Entry>; month: number; person: string;
  close: () => void; edit?: () => void;
}) {
  const change = data.changes[kr.id];
  const ref = data.references[kr.id];
  const current = month === 10 && change?.october ? change.october : kr;
  return <Overlay title={current.title} close={close}>
    <p className={s.subtitle}>2026 Q4　/　{monthLabel(month,english)}　　{english ? "Owner" : "负责人"}　{kr.owner}</p>
    <p>{current.goal}</p>
    <details><summary className={s.changeLink}>{english ? "Original KR for this month" : "查看当月 KR 原文"}</summary><p className={s.original}>{current.original}</p></details>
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
        {entry && original && original !== entry.note && <details>
          <summary className={s.changeLink}>{english ? "View original update" : "查看填报原文"}</summary>
          <p className={s.original}>{original}</p>
        </details>}
        {data.actuals[key] && <p className={s.actual}>{english ? "Reported result" : "月报实绩"}　{data.actuals[key].replaceAll("\n"," · ")}</p>}
        {m === 12 && !transferred && ref && <p><a className={s.changeLink} href={ref.source} target="_blank" rel="noopener noreferrer">{ref.date} {english ? "Source" : "参考"} ↗</a>　{ref.note}</p>}
      </div>;
    })}
    {edit && month === 12 && <button className={s.primary} onClick={edit}>
      {english ? "Update December" + (kr.owner === person ? "" : " as " + kr.owner)
        : (kr.owner === person ? "" : "以 " + kr.owner + " 身份") + "填报 12 月进展"}
    </button>}
  </Overlay>;
}
