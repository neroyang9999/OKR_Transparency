"use client";

import { CriteriaText } from "./criteria";
import { isScoreStatus, Overview, scoreStatus, statusLabel, type ScoreStatus } from "./overview";
import { MemberName } from "../../components/member-name";
import { useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, ListCollapse, ListFilter, UserRound } from "lucide-react";
import { monthLabel, type Change, type Group, type Kr, type Q4Plan } from "./model";
import type { latestReports } from "./latest-report";
import { changeLabel } from "./monthly";
import b from "./board.module.css";
import s from "./quarter.module.css";

import {Fragment} from 'react'
type Props = {
  slots?: {owner:(id:string)=>ReactNode;progress:(id:string)=>ReactNode;editor:(id:string)=>ReactNode;mean:(id:string)=>string|null};
  groups: Group[];
  owner: string;
  filter: string;
  english: boolean;
  revision: boolean;
  changes: Change[];
  updates?: Updates;
  collapsed: string[];
  onToggle: (groupId: string) => void;
  onDetail: (id: string) => void;
  onReset: () => void;
  statusOf?: (kr: Kr) => ScoreStatus;
  /** Shown above the column names when the quarter has a level above objectives. */
  heading?: ReactNode;
  /** Earlier quarters were planned without named owners. */
  owners?: boolean;
};

function pending(kr: Kr) {
  return !kr.owner || kr.owner === "待确认";
}

export function visibleGroups(groups: Group[], owner: string, filter: string, statusOf?: Props["statusOf"]): Group[] {
  return groups.map(group => ({
    ...group,
    rows: group.rows.filter(kr => {
      if (owner && (kr.owner || "待确认") !== owner) return false;
      if (filter === "pending") return pending(kr);
      if (filter === "dates") return !!kr.timeline?.length;
      if (isScoreStatus(filter)) return statusOf?.(kr) === filter;
      return !filter || filter === group.id;
    })
  })).filter(group => group.rows.length > 0);
}

// Keep a metric and its unit together when narrower columns wrap.
function readable(text: string) {
  return text.replace(/P[012] (?:为|≤) \d|\d+ 月 \d+ 日前|\d+ 月 0\.\d+|[\d.–]+ (?:次|台|个|小时|份|cm)|P0 缺陷|DVT 设备/g,
    token => token.replaceAll(" ", "\u00a0"));
}

function Milestones({ kr, english }: { kr: Kr; english: boolean }) {
  if (!kr.timeline?.length) return <span className={s.note}>{readable(kr.extra ?? "")}</span>;
  return (
    <span className={s.timeline}>
      {kr.timeline.map(([date, label, short]) => (
        <span key={date} title={date + " · " + label} className={s.step}>
          <b>{date}</b>
          <i aria-hidden />
          <span>{english && short ? short : label}</span>
          <span className={s.short}>{short || label}</span>
        </span>
      ))}
    </span>
  );
}

type Updates = {
  latest: ReturnType<typeof latestReports>;
  changes: Q4Plan["changes"];
  months?: string;
  outcome?: string;
  trend?: Record<string, string>;
  notes?: Record<string, string[]>;
};

export function Notes({ items }: { items?: string[] }) {
  return items?.length ? <span className={s.notes}>{items.map(item => <small key={item}>{item}</small>)}</span> : null;
}

export function QuarterPlan({ groups, english, changes = [], revision = false, onDetail, updates, tabs }: {
  groups: Group[]; english: boolean; changes?: Change[]; revision?: boolean;
  onDetail: Props["onDetail"]; updates?: Updates; tabs?: ReactNode;
}) {
  const [owner, setOwner] = useState("");
  const [filter, setFilter] = useState("");
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const all = groups.flatMap(g => g.rows);
  const people = [...new Set(all.map(r => r.owner || "待确认"))];
  const unassigned = all.filter(pending).length;
  const milestones = all.filter(r => r.timeline?.length).length;
  const statusOf = (kr: Kr) => scoreStatus(updates?.latest[kr.id]?.entry.score);
  const visible = visibleGroups(groups, owner, filter, statusOf);
  const months = new Set(all.flatMap(kr => updates?.latest[kr.id]?.month ?? []));
  const folded = visible.length > 0 && visible.every(g => collapsed.includes(g.id));
  const ownerName = (person: string) => english && person === "待确认" ? "TBD" : person;
  const filterLabel = groups.find(g => g.id === filter)?.id ||
    (filter === "dates" ? (english ? "Milestones" : "有里程碑")
     : isScoreStatus(filter) ? statusLabel(filter, english)
     : filter === "pending" ? (english ? "Unassigned" : "待确认") : (english ? "Filter" : "筛选"));

  function reset() { setOwner(""); setFilter(""); setCollapsed([]); }
  function choose(value: string) {
    if (value === "pending" || isScoreStatus(value)) setOwner("");
    setFilter(value);
    setCollapsed([]);
  }

  return <>
    <div className={b.toolbar} data-report={false}>
      {tabs ?? <span className={b.planLabel}>{english ? "Quarterly plan" : "季度计划"}</span>}
      <div className={b.filters}>
        <label><UserRound size={16}/>{ownerName(owner) || (english ? "All owners" : "全部负责人")}<ChevronDown size={14}/>
          <select aria-label={english ? "Filter by owner" : "按负责人筛选"} value={owner}
            onChange={e => { setOwner(e.target.value); choose(""); }}>
            <option value="">{english ? "All owners" : "全部负责人"}</option>
            {people.map(name => <option key={name} value={name}>{ownerName(name)}</option>)}
          </select>
        </label>
        <label><ListFilter size={16}/>{filterLabel}
          <select value={filter} aria-label={english ? "Filter key results" : "筛选关键结果"} onChange={e => choose(e.target.value)}>
            <option value="">{english ? "All" : "全部"}</option>
            {unassigned > 0 && <option value="pending">{english ? "Unassigned" : "负责人待确认"}</option>}
            {milestones > 0 && <option value="dates">{english ? "Dated milestones" : "有日期里程碑"}</option>}
            {groups.map(g => <option key={g.id} value={g.id}>{g.id} {g.cn}</option>)}
          </select>
        </label>
        <button onClick={() => setCollapsed(folded ? [] : visible.map(g => g.id))}>
          <ListCollapse size={16}/>{folded ? (english ? "Expand all" : "全部展开") : (english ? "Collapse all" : "全部折叠")}
        </button>
      </div>
    </div>
    <Overview objectives={groups.length} statuses={all.map(statusOf)} english={english} picked={filter} onPick={choose}
      note={!updates ? (english ? "Planning, no scores yet" : "规划中，暂无成绩")
        : months.size === 1 ? (english ? "As of the " + monthLabel([...months][0], true) + " report" : "截至 " + monthLabel([...months][0], false) + "月报")
        : months.size ? (english ? "Latest report for each KR" : "按每条 KR 最近一次月报") : (english ? "No reports yet" : "暂无月报")}
      chips={updates ? undefined : [
        ...(unassigned ? [{ id: "pending", attention: true, label: unassigned + (english ? " unassigned" : " 条负责人待确认") }] : []),
        ...(milestones ? [{ id: "dates", label: milestones + (english ? " with milestones" : " 条有里程碑") }] : [])
      ]}/>
    <Quarter statusOf={statusOf} groups={groups} changes={changes} english={english} owner={owner} filter={filter}
      revision={revision} updates={updates} collapsed={collapsed}
      onToggle={id => setCollapsed(ids => ids.includes(id) ? ids.filter(i => i !== id) : [...ids,id])}
      onDetail={onDetail} onReset={reset}/>
  </>;
}

function groupScore(group: Group, updates: Updates) {
  let sum = 0;
  let month;
  for (const row of group.rows) {
    const report = updates.latest[row.id];
    if (!report || (month && month !== report.month)) return null;
    month = report.month;
    sum += report.entry.score;
  }
  return month ? Number((sum / group.rows.length).toFixed(1)) + "%" : null;
}

export function Quarter({ groups, owner, filter, english, revision, changes, collapsed, onToggle, onDetail, onReset, updates, slots, statusOf, heading, owners = true }: Props) {
  const months = new Set(Object.values(updates?.latest ?? {}).flatMap(r => r ? [r.month] : []));
  const latestMonth = months.size === 1 ? monthLabel([...months][0], english) : null;
  const visible = visibleGroups(groups, owner, filter, statusOf);
  return (
    <section className={s.sheet} data-updates={!!updates} data-heading={!!heading} data-owners={owners} aria-label={english ? "Quarterly plan" : "季度计划"}>
      {heading && <div className={s.heading}>{heading}</div>}
      <div className={s.head}>
        <span>{english ? "Key result" : "关键结果"}</span>
        <span>{english ? "Quarterly targets and acceptance criteria" : "季度验收标准"}</span>
        {owners && <span>{english ? "Owner" : "负责人"}</span>}
        {updates ? <>
          <span>{english ? "Completion" : "完成度"}{updates.months && <small>{updates.months}</small>}</span>
          <span>{updates.outcome ?? <>{english ? "Latest progress" : "最新进展"}{latestMonth && " · " + latestMonth}</>}</span>
        </> : <span>{english ? "Baseline and milestones" : "基线与节点"}</span>}
      </div>
      {visible.map(group => {
        const open = !collapsed.includes(group.id);
        const original = groups.find(item => item.id === group.id)!;
        const average = slots ? slots.mean(group.id) : updates && !owner ? groupScore(original, updates) : null;
        return (
          <section key={group.id}>
            <button className={s.objective} aria-expanded={open} onClick={() => onToggle(group.id)}>
              <ChevronDown size={15} />
              <span className="okr-code">{group.id}</span>
              <strong title={english ? group.cn : group.en}>{english ? group.en : group.cn}</strong>
              <span>{group.rows.length} {english && group.rows.length !== 1 ? "KRs" : "KR"}
                {average && <b className={s.average} title={english ? "Average completion" : "平均完成度"}>{average}</b>}
              </span>
            </button>
            {open && group.rows.map(kr => {
              const report = updates?.latest[kr.id];
              const adjustment = updates?.changes[kr.id];
              const change = revision && changes.find(item => item.id === kr.id);
              const label = kr.label ?? "KR" + (original.rows.findIndex(row => row.id === kr.id) + 1);
              const planned = kr.timeline?.length ? <Milestones kr={kr} english={english} /> : null;
              return (
                <Fragment key={kr.id}><div className={s.row} data-id={kr.id}>
                  <button type="button" className={s.rowTarget} aria-haspopup="dialog" aria-label={kr.title || kr.goal} title={updates ? (english ? "View details and progress" : "查看目标和月度记录") : (english ? "View original OKR" : "查看原文")} onClick={() => onDetail(kr.id)}/>
                  <span className={s.name}>
                    <span>{label}</span>
                    <span>{kr.title}{change && <small className={change.before ? s.changed : s.added}>
                      {change.before ? (english ? "Revised" : "修改") : (english ? "Added" : "新增")}
                    </small>}{adjustment && <small className={s.adjustment}>{changeLabel(adjustment.kind,english)}</small>}</span>
                  </span>
                  <span className={s.goal}>
                    <CriteriaText text={kr.goal} format={english ? undefined : readable}/>
                    {kr.note && <small>{english ? kr.note : readable(kr.note)}</small>}
                    {updates && planned}
                  </span>
                  {!owners ? null : slots ? <span className={s.owner}>{slots.owner(kr.id)}</span> : pending(kr) ? <span className={s.pending}>{english ? "TBD" : "待确认"}</span> : <span className={s.owner}><MemberName href={kr.ownerHref}>{kr.owner}</MemberName></span>}
                  {slots && updates ? slots.progress(kr.id) : updates ? <>
                    <span className={s.score}>
                      {report && <i aria-hidden><i style={{width: report.entry.score + "%"}}/></i>}
                      <b>{report ? report.entry.score + "%" : "—"}</b>
                      {updates.trend?.[kr.id] && <small>{updates.trend[kr.id]}</small>}
                    </span>
                    <span className={s.progress}>
                      {report && !latestMonth && <small>{monthLabel(report.month, english)}</small>}
                      <span>{report?.entry.note ?? (english ? "No report yet" : "暂无月报记录")}</span>
                      <Notes items={updates.notes?.[kr.id]}/>
                    </span>
                  </> : <Milestones kr={kr} english={english} />}
                  <ChevronRight size={15} className={s.arrow} />
                </div>{slots?.editor(kr.id)}</Fragment>
              );
            })}
          </section>
        );
      })}
      {!visible.length && <div className={s.empty}>
        {english ? "No key results match these filters." : "没有符合条件的关键结果"}
        <button onClick={onReset}>{english ? "Clear filters" : "清除筛选"}</button>
      </div>}
    </section>
  );
}
