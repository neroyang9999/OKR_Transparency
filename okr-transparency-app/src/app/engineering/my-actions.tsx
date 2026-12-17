"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, ArrowRight, Flag } from "lucide-react";
import { hrefWithLang } from "@/lib/i18n";
import { engineeringLink, monthKey, monthLabel, validMonth, type Plan } from "./model";
import { englishQ1 } from "./q4-english";

type Props = { data: Plan; initialPerson: string; initialMonth: number; english: boolean };

function rememberSelection(name: string, month: number) {
  document.cookie = `okr-preview-person=${encodeURIComponent(name)}; Path=/; SameSite=Lax`;
  document.cookie = `okr-preview-month=${month}; Path=/; SameSite=Lax`;
}

export function EngineeringActions({ data: initial, initialPerson, initialMonth, english }: Props) {
  const data = english ? englishQ1(initial) : initial;
  const lang = english ? "en" : "zh";
  const rows = data.groups.flatMap(group =>
    group.rows.map((kr, index) => ({ kr, ref: `${group.id} · KR${index + 1}` }))
  );
  const people = [...new Set(rows.map(({ kr }) => kr.owner).filter(name => name && name !== "待确认"))];
  const [person, setPerson] = useState(people.includes(initialPerson) ? initialPerson : people[0]);
  const [month, setMonth] = useState(validMonth(String(initialMonth)));
  const label = monthLabel(month, english);
  const mine = rows.filter(({ kr }) => kr.owner === person).map(({ kr, ref }) => ({
    kr, ref, current: data.entries[monthKey(kr.id, month)], prior: data.entries[monthKey(kr.id, month - 1)]
  }));
  const filled = mine.filter(item => item.current).length;
  const flagged = mine.filter(item => item.current?.flag).length;

  function choose(name: string, nextMonth: number) {
    rememberSelection(name, nextMonth);
    setPerson(name);
    setMonth(nextMonth);
  }

  return (
    <section className="text-slate-800">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-4">
          <h1 className="text-[28px] font-bold">{english ? "My engineering updates" : "我的工程月报"}</h1>
          <span className="text-sm text-slate-500">Engineering · 2027 Q1</span>
        </div>
        <div className="flex gap-5 text-sm">
          <Link prefetch={false} href={hrefWithLang("/my", lang)} className="flex items-center gap-2 hover:underline">
            <ArrowLeft size={16} />{english ? "Back to My Actions" : "返回我的行动"}
          </Link>
          <Link prefetch={false} href={hrefWithLang(engineeringLink(month), lang)} className="flex items-center gap-2 hover:underline">
            {english ? "View engineering OKRs" : "查看工程总表"}<ArrowRight size={16} />
          </Link>
        </div>
      </div>
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3">
          <h2 className="text-[17px] font-semibold">{english ? "My KRs" : "我的 KR"}</h2>
          <div className="flex flex-wrap items-center gap-3">
            <div role="group" aria-label={english ? "Choose month" : "选择月份"} className="flex rounded-lg border border-slate-200 p-0.5">
              {[1, 2, 3].map(m => (
                <button key={m} type="button" aria-pressed={month === m} onClick={() => choose(person, m)}
                  className="rounded-md px-3 py-1 text-sm text-slate-600 hover:bg-slate-50 aria-pressed:bg-blue-50 aria-pressed:font-semibold aria-pressed:text-blue-700">
                  {monthLabel(m, english)}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-2 text-sm text-slate-500">
              {english ? "Simulated owner" : "模拟负责人"}
              <select className="rounded-md border border-slate-200 bg-white px-2 py-1.5 text-slate-800"
                value={person} onChange={event => choose(event.target.value, month)}>
                {people.map(name => <option key={name}>{name}</option>)}
              </select>
            </label>
          </div>
        </div>
        <div aria-live="polite" className="flex flex-wrap gap-x-5 gap-y-1 bg-slate-50 px-5 py-3 text-sm text-slate-600">
          <span>{english ? "Submitted" : "已填报"} {filled}/{mine.length}</span>
          <span className={filled < mine.length ? "font-medium text-amber-700" : ""}>
            {english ? `${mine.length - filled} due` : `待填报 ${mine.length - filled} 项`}
          </span>
          <span>{english ? `${flagged} for discussion` : `会上讨论 ${flagged} 项`}</span>
        </div>
        <ul className="divide-y divide-slate-100">
          {!mine.length && <li className="px-5 py-4 text-sm text-slate-500">
            {english ? "No key results assigned." : "暂无已分配的关键结果。"}
          </li>}
          {mine.map(({ kr, ref, current, prior }) => (
            <li key={kr.id} className="grid items-center gap-3 px-5 py-4 md:grid-cols-[1fr_12rem_7rem]">
              <div>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-xs text-slate-500">{ref}</span>
                  <h3 className="text-[15px] font-semibold">{kr.title}</h3>
                  {current?.flag && <span className="flex items-center gap-1 text-xs text-slate-600"><Flag size={13} />{english ? "Discuss" : "会上讨论"}</span>}
                </div>
                <p className="mt-1 break-words text-sm leading-6 text-slate-600">{current ? current.note || (english ? "No progress note" : "未填写进展说明") : kr.goal}</p>
              </div>
              <div className="flex items-center gap-2 text-sm tabular-nums text-slate-500">
                {month > 1 && <>{monthLabel(month - 1, english)} {prior ? prior.score + "%" : "—"}<ArrowRight size={14} /></>}
                <span className={current ? "font-semibold text-slate-800" : "text-amber-700"}>
                  {label} {current ? current.score + "%" : (english ? "Due" : "待填报")}
                </span>
              </div>
              <Link prefetch={false} href={hrefWithLang(engineeringLink(month, kr.id), lang)} className="justify-self-start md:justify-self-end"
                aria-label={english ? `${current ? "Update" : "Report"} ${label} progress for ${kr.title}` : `${current ? "更新" : "填报"}${kr.title}的${month}月进展`}>
                <span className={`inline-flex rounded-md border px-3 py-2 text-sm font-medium ${current
                  ? "border-slate-200 text-slate-700 hover:bg-slate-50"
                  : "border-blue-600 bg-blue-600 text-white hover:bg-blue-700"}`}>
                  {current ? (english ? "Update" : "更新进展") : (english ? "Report" : "填报进展")}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
      <p className="mt-3 text-xs text-slate-500">{english
        ? "This local preview uses simulated progress. Use the button on each row to update that KR in the monthly report."
        : "本地体验使用模拟进展。点击行内按钮即可在工程月报中填报对应 KR。"}</p>
    </section>
  );
}
