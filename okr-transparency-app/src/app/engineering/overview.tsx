import type { ReactNode } from "react";
import s from "./overview.module.css";

export type ScoreStatus = "done" | "part" | "zero" | "unverified" | "none" | "stopped";
const order: ScoreStatus[] = ["done", "part", "zero", "unverified", "none", "stopped"];
export const isScoreStatus = (value: string): value is ScoreStatus => (order as string[]).includes(value);

export function scoreStatus(score?: number | null): ScoreStatus {
  if (score == null) return "none";
  return score >= 100 ? "done" : score > 0 ? "part" : "zero";
}

export function statusLabel(status: ScoreStatus, english: boolean, missing?: string) {
  switch (status) {
    case "done": return english ? "Done" : "达成";
    case "part": return english ? "Partial" : "部分完成";
    case "zero": return english ? "At 0%" : "为 0%";
    case "unverified": return english ? "Unverified" : "待核";
    case "stopped": return english ? "Stopped" : "已终止";
    default: return missing ?? (english ? "No score yet" : "暂无成绩");
  }
}

export type Section = { id: string; name: string; value: string; settled: boolean };

// One summary for the whole quarter. Groups above objectives, such as the teams of earlier quarters,
// are optional navigation. No overall average: a partial or disputed quarter would misstate it.
export function Overview({ objectives, statuses, missing, note, english, picked, onPick, chips, sections, onSection, tools }: {
  objectives: number; statuses: ScoreStatus[]; missing?: string; note: string; english: boolean;
  picked: string; onPick: (id: string) => void;
  chips?: { id: string; label: string; attention?: boolean }[];
  sections?: Section[]; onSection?: (id: string) => void; tools?: ReactNode;
}) {
  const counts = order.map(status => ({ status, count: statuses.filter(item => item === status).length })).filter(item => item.count);
  const toggle = (id: string) => onPick(picked === id ? "" : id);
  return <section className={s.overview} aria-label={english ? "Quarter overview" : "季度概览"}>
    <div className={s.headline}>
      <b>{english ? `${objectives} ${objectives === 1 ? "objective" : "objectives"}, ${statuses.length} ${statuses.length === 1 ? "KR" : "KRs"}`
        : `${objectives} 个目标，${statuses.length} 条 KR`}</b>
      <span>{note}</span>
      {tools && <div className={s.tools}>{tools}</div>}
    </div>
    {chips ? chips.length > 0 && <div className={s.chips}>
      {chips.map(chip => <button key={chip.id} type="button" data-attention={chip.attention || undefined}
        aria-pressed={picked === chip.id} onClick={() => toggle(chip.id)}>{chip.label}</button>)}
    </div> : <div className={s.distribution} data-picked={counts.some(item => item.status === picked) || undefined}>
      {counts.map(({ status, count }) => <button key={status} type="button" data-status={status} style={{ flexGrow: count }}
        aria-pressed={picked === status} title={english ? "Show only these KRs" : "只看这些 KR"} onClick={() => toggle(status)}>
        <i aria-hidden/><b>{count}</b> <span>{statusLabel(status, english, missing)}</span>
      </button>)}
    </div>}
    {!!sections?.length && <nav className={s.sections} aria-label={english ? "Teams" : "按团队"}>
      <span>{english ? "By team" : "按团队"}</span>
      {sections.map(section => <button key={section.id} type="button" onClick={() => onSection?.(section.id)}>
        {section.name}<b data-settled={section.settled}>{section.value}</b>
      </button>)}
    </nav>}
  </section>;
}
