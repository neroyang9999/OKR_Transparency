"use client";

import { hrefWithLang, type Lang } from "@/lib/i18n";
import { LockKeyhole } from "lucide-react";
import { QuarterPicker } from "../engineering/quarter-picker";
import board from "../engineering/board.module.css";
import { actionQuarterCaption, actionQuarterStage, type ActionQuarter } from "./quarter";
import s from "./actions.module.css";
import { directEngineering, isSoftware } from "@lab/team-structure.mjs";

export function ActionQuarterPicker({ selected, periods, lang, switchQuarterAction, path = "/my", team }: {
  selected: string; periods: ActionQuarter[]; lang: Lang; switchQuarterAction?: (id: string) => void;
  path?: "/my" | "/" | "/map"; team?: string;
}) {
  const english = lang === "en";
  const current = periods.find(p => p.id === selected);
  const stage = current && actionQuarterStage(current);
  const href = (id: string) => hrefWithLang(path + "?" + new URLSearchParams({
    period: id, ...(team && !(directEngineering(id) && isSoftware(team)) ? { team } : {})
  }), lang);
  const choices = periods.map(p => ({ id: p.id, href: href(p.id), caption: actionQuarterCaption(p, english) }));
  return <div className={`${board.hero} ${s.quarter}`}>
    <QuarterPicker current={selected} choices={choices} english={english}
      onSwitch={switchQuarterAction ?? (id => location.assign(href(id)))}/>
    {current && <span className={stage === "archived" ? board.archived : board.phase}
      data-revision={stage === "planning" ? false : undefined} data-stage={stage}>
      {stage === "archived" && <LockKeyhole size={14}/>}
      {actionQuarterCaption(current, english)}
    </span>}
  </div>;
}
