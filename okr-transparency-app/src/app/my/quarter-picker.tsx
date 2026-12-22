"use client";

import { hrefWithLang, type Lang } from "@/lib/i18n";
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
  const href = (id: string) => hrefWithLang(path + "?" + new URLSearchParams({
    period: id, ...(team && !(directEngineering(id) && isSoftware(team)) ? { team } : {})
  }), lang);
  const choices = periods.map(p => ({ id: p.id, href: href(p.id), phase: actionQuarterStage(p), caption: actionQuarterCaption(p, english) }));
  return <div className={`${board.hero} ${s.quarter}`}>
    <QuarterPicker current={selected} choices={choices} english={english}
      onSwitch={switchQuarterAction ?? (id => location.assign(href(id)))}/>
  </div>;
}
