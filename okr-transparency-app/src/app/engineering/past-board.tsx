"use client";

import { useSearchParams } from "next/navigation";
import { ChevronRight } from "lucide-react";
import type { ArchiveTeam } from "../../lib/engineering/archive";
import { archiveRows, closingMean, matchingTeam, type ArchiveRow, type PastQuarter, type PastTeam } from "../../lib/engineering/past-progress";
import { Overlay } from "./board";
import { Wording, wording } from "./wording";
import { monthLabel } from "./model";
import s from "./board.module.css";
import h from "./past-board.module.css";

type Props = {
  team: ArchiveTeam;
  visible: ArchiveTeam["objectives"];
  data?: PastQuarter | null;
  english: boolean;
};

const pct = (value?: number | null) => value == null ? "—" : Number(value.toFixed(1)) + "%";

function statusText(row: ArchiveRow, english: boolean) {
  switch (row.status) {
    case "score": return english ? "Conflicting scores" : "分数待核";
    case "basis": return english ? "Check scoring" : "口径待核";
    case "owner": return english ? "Check owner" : "署名待核";
    default: return "";
  }
}

function criterion(row: ArchiveRow, english: boolean) {
  let text = wording(row.kr.goal, row.result.summary, english).replace(/^\[\d+(?:\.\d+)?%\]\s*/, "");
  const suffix = "[" + row.owner + "]";
  if (row.owner && text.endsWith(suffix)) text = text.slice(0,-suffix.length).trim();
  return text;
}

function outcome(row: ArchiveRow, english: boolean) {
  const e = row.final;
  if (!e || e.reportedScore != null) return "—";
  return (english ? e.analysis || e.actual : e.note || e.actual) || e.raw || "—";
}

function RecordDetail({row, team, report, data, english, close}: Omit<Props,"visible"> & {
  row: ArchiveRow; report?: PastTeam; close: () => void;
}) {
  const {item, final} = row;
  const t = (zh: string, en: string) => english ? en : zh;
  const title = (text: string) => english ? data?.english?.[text] ?? text : text;
  const name = item ? title(item.title) : row.id.replace("-", " · ");
  const review = final?.review;
  return <Overlay title={name} close={close} side>
    <div className={h.meta}>{team.name}{item && " · " + row.id.replace("-", " · ")}{row.owner && " · " + row.owner}</div>
    <h3>{t("季度验收标准","Quarterly target")}</h3>
    <div className={s.original}><Wording original={row.kr.body} translation={row.result.summary} english={english}/></div>
    {(review || item?.difference) && <div className={s.revisionNote}>
      {review && <p>{t(review.zh,review.en)}</p>}
      {item?.difference && <p>{title(item.difference)}</p>}
    </div>}
    <h3>{t("月度记录", "Monthly records")}</h3>
    {item && report && data && item.entries.some(Boolean) ? item.entries.map((e,i) => (
      <section key={i} className={s.record} data-selected={i === 2 && !!e}>
        <b>{monthLabel(data.start + i, english)}　{!e ? t("暂无记录","No record") : e.score == null ? e.raw || pct(e.reportedScore) : pct(e.score)}
          {e?.reportedScore != null && t(" · 月报分数待核"," · Unverified monthly score")}</b>
        {report.sources[i] && <a className={s.originalLink} href={report.sources[i]!} target="_blank" rel="noopener noreferrer">
          {t("月报原文","Monthly report")} ↗
        </a>}
        {e && <>
          {e.change && <p className={h.caution}>{t("目标调整　","Target changed · ")}{title(e.change)}</p>}
          {e.review && e.review.zh !== review?.zh && <p className={h.caution}>{t(e.review.zh,e.review.en)}</p>}
          {e.actual && <div className={h.field}>
            <b>{t("实绩","Actual")}</b>
            <Wording original={e.actual} translation={e.actualTranslation} english={english}/>
          </div>}
          {!english && e.note && !e.analysisTranslation && <p>{e.note}</p>}
          {e.analysis && <div className={h.field}>
            <b>{t("偏差说明","Variance analysis")}</b>
            <Wording original={e.analysis} translation={e.analysisTranslation} english={english}/>
          </div>}

          {e.target && <details className={h.original}>
            <summary>{t("当月验收标准","Monthly criteria")}</summary>
            <Wording original={e.target} translation={e.targetTranslation} english={english}/>
          </details>}
        </>}
      </section>
    )) : <p className={h.meta}>{t("暂无月度记录","No monthly records available")}</p>}

  </Overlay>;
}

export function PastBoard({team, visible, data, english}: Props) {
  const params = useSearchParams();
  const t = (zh: string, en: string) => english ? en : zh;
  const name = matchingTeam(data?.teams.map(t => t.name) ?? [], team.name);
  const report = data?.teams.find(t => t.name === name);
  const groups = archiveRows(team, report);
  const rows = groups.flatMap(group => group.rows);
  const mean = closingMean(rows);
  const unverified = rows.some(row => row.final?.reportedScore != null);
  const recorded = rows.filter(row => row.score != null).length;
  const selected = rows.find(row => row.id === params.get("detail"));
  const hasOwners = rows.some(row => row.owner);
  const hasTitles = rows.some(row => row.item?.title);
  const end = data && monthLabel(data.start + 2,english);
  const target = t("季度验收标准","Quarterly target");
  const result = t("实际成果","Outcome");
  const completion = t("最终完成度","Completion");
  const owner = t("负责人","Owner");

  function show(id?: string) {
    const query = new URLSearchParams(window.location.search);
    for (const key of ["tab","meeting","month","scope"]) query.delete(key);
    query.set("group",team.name);
    if (id) query.set("detail", id);
    else query.delete("detail");
    window.history.replaceState(null, "", "?" + query);
  }

  return <section className={h.table} data-owners={hasOwners} data-titles={hasTitles}>
    <header className={h.header}>
      <h2>{team.name}</h2>
      <span>{groups.length} {t("个目标","objectives")} · {rows.length} KR</span>
      {mean != null ? <span className={h.average} title={t("按全部 KR 的季末月报分数等权计算","Equal weight across all KRs in the closing report")}>
        {english ? end + " average" : "季末均值"} <b>{pct(mean)}</b>
      </span> : unverified ? <span className={h.caution}>{t("季末成绩待核","Closing scores unverified")}</span>
        : recorded > 0 ? <span>{t("有记录","Recorded")} {recorded}/{rows.length}</span> : null}

    </header>
    <div className={h.columns}>
      {hasTitles && <span>{t("关键结果","Key result")}</span>}
      <span>{hasTitles ? target : t("关键结果与季度验收标准","Key result and quarterly target")}</span>
      {hasOwners && <span>{owner}</span>}<span>{completion}</span><span>{result}</span>
    </div>
    {!groups.length && <p className={h.empty}>{t("原表未填写该团队的 OKR。","No OKRs in the source document.")}</p>}
    {groups.filter(({source}) => visible.includes(source)).map(({source,objective,rows:items}) => {
      const average = closingMean(items);
      return <section className={h.group} key={objective.label}>
        <h3>
          <span className={h.code}>{objective.label}</span>
          <Wording original={objective.body} translation={source.summary} english={english}/>
          {average != null && <b title={t("目标下各项 KR 的平均完成度","Average across this objective")}>{pct(average)}</b>}
        </h3>
        {items.map(row => {
          const text = criterion(row,english);
          const short = row.item?.title;
          const label = english && short ? data?.english?.[short] : short;
          const note = outcome(row, english);
          const status = statusText(row,english);
          return <button type="button" key={row.id} className={h.row} aria-haspopup="dialog"
            aria-label={row.kr.label + " " + (label || text)} aria-describedby={row.id} onClick={() => show(row.id)}>
            <span className={h.name}><span className={h.code}>{row.kr.label}</span>
              <span>{hasTitles ? label || "—" : text}</span>
            </span>
            {hasTitles && <span className={h.target} title={text}>{text}</span>}
            {hasOwners && <span className={h.owner} data-label={owner}>{row.owner || "—"}</span>}
            <span id={row.id} className={h.score} data-label={completion}>
              <span className={h.value} data-state={row.status}>
                {row.score != null && <i aria-hidden><i style={{width: Math.min(100,Math.max(0,row.score)) + "%"}}/></i>}
                <b>{pct(row.score)}</b>
              </span>
              {status && <small>{status}</small>}
            </span>
            <span className={h.outcome} data-label={result} title={note}><span>{note}</span></span>
            <ChevronRight className={h.chevron} size={15} aria-hidden/>
          </button>;
        })}
      </section>;
    })}
    {selected && <RecordDetail row={selected} team={team} report={report} data={data} english={english} close={() => show()}/>}
  </section>;
}
