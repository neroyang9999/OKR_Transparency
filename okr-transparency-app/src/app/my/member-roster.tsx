"use client";

import { useLayoutEffect, useId, useRef, useState, type ReactNode } from "react";
import { ArrowUpRight, ChevronLeft, ChevronRight, X } from "lucide-react";
import { Badge } from "../../components/ui/badge";
import type { ConfidenceLevel } from "@/lib/okr/types";
import { teamInitials } from "../../lib/team-colors";
import type { MemberPreview } from "../../lib/okr/member-preview";
import s from "./member-roster.module.css";

type Member = {
  email: string;
  name: string;
  href: string;
  badge: ReactNode;
  hasDraft: boolean;
  objectives: MemberPreview["objectives"];
};

export function MemberRoster({ members, team, period, english }: {
  members: Member[]; team: string; period: string; english: boolean;
}) {
  const [index, setIndex] = useState<number | null>(null);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const id = useId();
  return <>
    {members.map((person, i) => (
      <button key={person.email} className={s.member} type="button" ref={el => {buttons.current[i] = el;}}
        aria-haspopup="dialog" aria-controls={id} aria-expanded={i === index}
        title={person.email} onClick={() => setIndex(i)}>
        <span>{person.name}</span>{person.badge}<ChevronRight size={15} aria-hidden/>
      </button>
    ))}
    {index !== null && <MemberDrawer id={id} member={members[index]} team={team} period={period}
      english={english} index={index} count={members.length} select={setIndex}
      dismiss={() => {
        setIndex(null);
        buttons.current[index]?.focus({preventScroll:true});
      }}/>}
  </>;
}

export function MemberDrawer({ id, member, team, period, english, index, count, select, dismiss, error }: {
  id: string; member?: Member; team: string; period: string; english: boolean;
  index: number; count: number; select: (next: number) => void; dismiss: () => void; error?: boolean;
}) {
  const drawer = useRef<HTMLElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const t = (zh: string, en: string) => english ? en : zh;
  useLayoutEffect(() => {
    const panel = drawer.current!;
    // Clicking another roster row light-dismisses the native popover before its click fires.
    if (!panel.matches(":popover-open")) {
      panel.showPopover();
      close.current?.focus({preventScroll:true});
    }
  }, [index]);

  function status(row: { confidence: ConfidenceLevel }) {
    const green = row.confidence === "Green";
    const red = row.confidence === "Red";
    return <Badge tone={green ? "green" : red ? "red" : "yellow"}>
      {green ? t("正常","On track") : red ? t("有风险","At risk") : t("需关注","Watch")}
    </Badge>;
  }

  function progress(score: number | null) {
    const value = score === null ? null : Math.round(score * 100);
    return <div className={s.progress}>
      <span aria-hidden>{value !== null && <i style={{width: Math.min(100, Math.max(0, value)) + "%"}}/>}</span>
      <strong>{value === null ? t("未填","Not set") : value + "%"}</strong>
    </div>;
  }

  return (
    <aside id={id} ref={drawer} popover="auto" role="dialog" aria-label={t("个人 OKR","Personal OKRs")}
      className={s.drawer} onClick={event => event.stopPropagation()} onToggle={event => {
        if (!event.currentTarget.matches(":popover-open")) dismiss();
      }}>
      <div className={s.toolbar}>
        <span>{t("个人 OKR","Personal OKRs")}</span>
        {count > 1 && <>
          <button type="button" disabled={index === 0} onClick={() => select(index - 1)}
            aria-label={t("上一位","Previous member")}><ChevronLeft size={18}/></button>
          <span className={s.position}>{index + 1} / {count}</span>
          <button type="button" disabled={index === count - 1} onClick={() => select(index + 1)}
            aria-label={t("下一位","Next member")}><ChevronRight size={18}/></button>
        </>}
        <button ref={close} type="button" className={s.close} onClick={dismiss}
          aria-label={t("关闭个人 OKR","Close personal OKRs")}><X size={19}/></button>
      </div>
      {!member && <div className={s.empty} role="status">
        {error ? t("无法加载个人 OKR，请关闭后重试。","Could not load personal OKRs. Close and try again.") : t("加载中…","Loading…")}
      </div>}
      {member && <>
        <div className={s.profile} aria-live="polite">
          <span className={s.avatar} aria-hidden>{teamInitials(member.name)}</span>
          <div>
            <h2 id={id + "-title"}>{member.name} {member.badge}</h2>
            <p>{team} · {period}</p>
          </div>
          <a href={member.href} target="_blank" rel="noopener noreferrer">
            {member.hasDraft ? t("查看草稿", "View draft") : t("完整页","Full page")}<ArrowUpRight size={15}/>
          </a>
        </div>
        <div key={member.email} className={s.body}>
          {!member.objectives.length ? <div className={s.empty}>
            {member.hasDraft ? t("个人 OKR 仍是草稿，尚未发布。","These OKRs are still in draft.")
              : t("该成员本季度尚未发布个人 OKR。","No personal OKRs published for this quarter.")}
          </div> : <>
            <p className={s.count}>
              {member.objectives.length} {t("个目标","objectives")} · {member.objectives.reduce((n, o) => n + o.results.length, 0)} {t("条 KR","KRs")}
              {member.hasDraft && t(" · 仅展示已发布版本"," · Published version only")}
            </p>
            {member.objectives.map((objective, n) => (
              <article key={objective.id} className={s.objective}>
                <h3><span>O{n + 1}</span>{objective.title}{status(objective)}</h3>
                {progress(objective.score)}
                {objective.results.map((kr, i) => (
                  <section key={kr.id} className={s.result}>
                    <div><span>KR{i + 1}</span>{kr.title}{status(kr)}</div>
                    {progress(kr.score)}
                    {kr.risk && <p>{t("风险","Risk")} · {kr.risk}</p>}
                    {kr.decision && <p>{t("待决策","Decision")} · {kr.decision}</p>}
                  </section>
                ))}
                {objective.note && <p className={s.note}>{t("最近周进展","Latest weekly update")} · {objective.note}</p>}
              </article>
            ))}
          </>}
        </div>
      </>}
    </aside>
  );
}
