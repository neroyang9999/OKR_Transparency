"use client";

import { ChevronDown, ChevronRight } from "lucide-react";
import type { Change, Group, Kr } from "./model";
import s from "./quarter.module.css";

type Props = {
  groups: Group[];
  owner: string;
  filter: string;
  english: boolean;
  revision: boolean;
  changes: Change[];
  collapsed: string[];
  onToggle: (groupId: string) => void;
  onDetail: (id: string) => void;
  onReset: () => void;
};

function pending(kr: Kr) {
  return !kr.owner || kr.owner === "待确认";
}

export function visibleGroups(groups: Group[], owner: string, filter: string): Group[] {
  return groups.map(group => ({
    ...group,
    rows: group.rows.filter(kr => {
      if (owner && (kr.owner || "待确认") !== owner) return false;
      if (filter === "pending") return pending(kr);
      if (filter === "dates") return !!kr.timeline?.length;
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

export function Quarter({ groups, owner, filter, english, revision, changes, collapsed, onToggle, onDetail, onReset }: Props) {
  const visible = visibleGroups(groups, owner, filter);
  return (
    <section className={s.sheet} aria-label={english ? "Quarterly plan" : "季度计划"}>
      <div className={s.head}>
        <span>{english ? "Key result" : "关键结果"}</span>
        <span>{english ? "Quarterly targets and acceptance criteria" : "季度验收标准"}</span>
        <span>{english ? "Owner" : "负责人"}</span>
        <span>{english ? "Baseline and milestones" : "基线与节点"}</span>
      </div>
      {visible.map(group => {
        const open = !collapsed.includes(group.id);
        const original = groups.find(item => item.id === group.id)!;
        return (
          <section key={group.id}>
            <button className={s.objective} aria-expanded={open} onClick={() => onToggle(group.id)}>
              <ChevronDown size={15} />
              <span>{group.id}</span>
              <strong title={english ? group.cn : group.en}>{english ? group.en : group.cn}</strong>
              <span>{group.rows.length} {english && group.rows.length !== 1 ? "KRs" : "KR"}</span>
            </button>
            {open && group.rows.map(kr => {
              const change = revision && changes.find(item => item.id === kr.id);
              const number = original.rows.findIndex(row => row.id === kr.id) + 1;
              return (
                <button className={s.row} key={kr.id} title={english ? "View original OKR" : "查看原文"} onClick={() => onDetail(kr.id)}>
                  <span className={s.name}>
                    <span>KR{number}</span>
                    <span>{kr.title}{change && <small className={change.before ? s.changed : s.added}>
                      {change.before ? (english ? "Revised" : "修改") : (english ? "Added" : "新增")}
                    </small>}</span>
                  </span>
                  <span className={s.goal}>
                    {english ? kr.goal : readable(kr.goal)}
                    {kr.note && <small>{english ? kr.note : readable(kr.note)}</small>}
                  </span>
                  {pending(kr) ? <span className={s.pending}>{english ? "TBD" : "待确认"}</span> : <span className={s.owner}>{kr.owner}</span>}
                  <Milestones kr={kr} english={english} />
                  <ChevronRight size={15} className={s.arrow} />
                </button>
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
