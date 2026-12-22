"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ListCollapse, Search } from "lucide-react";
import type { ArchiveTeam } from "../../lib/engineering/archive";
import { archiveRows, closingMean, matchingTeam, reportDelta, type ArchiveRow, type PastQuarter, type PastTeam, type ReportEntry } from "../../lib/engineering/past-progress";
import { Overlay } from "./board";
import { Overview, scoreStatus, type ScoreStatus } from "./overview";
import { Notes, Quarter } from "./quarter";
import { Wording, wording } from "./wording";
import { monthLabel, monthSpan, type Group } from "./model";
import s from "./board.module.css";
import h from "./past-board.module.css";
import q from "./quarter.module.css";

type Props = {
  teams: ArchiveTeam[];
  selected?: string;
  data?: PastQuarter | null;
  english: boolean;
};
type TeamRows = ReturnType<typeof archiveRows>;

const pct = (value?: number | null) => value == null ? "—" : Number(value.toFixed(1)) + "%";

function rowStatus(row: ArchiveRow): ScoreStatus {
  if (row.final?.reportedScore != null || row.status === "basis" || row.status === "score") return "unverified";
  return scoreStatus(row.score);
}

function criterion(row: ArchiveRow, english: boolean) {
  let text = wording(row.kr.goal, row.result.summary, english).replace(/^\[\d+(?:\.\d+)?%\]\s*/, "");
  const suffix = "[" + row.owner + "]";
  if (row.owner && text.endsWith(suffix)) text = text.slice(0,-suffix.length).trim();
  return text;
}

// Some reports gave only a figure. On its own in the table it needs a label.
function entryText(e: ReportEntry, english: boolean) {
  if (!english) return e.note || wording(e.actual, e.actualTranslation, false) || e.raw || "";
  const text = wording(e.analysis, e.analysisTranslation, true) || wording(e.actual, e.actualTranslation, true) || e.raw || "";
  return /^[\d\s.,%/:]+$/.test(text) ? "Reported result: " + text.trim() : text;
}

function RecordDetail({row, objective, team, report, data, english, close}: {
  row: ArchiveRow; objective: TeamRows[number]; team: ArchiveTeam; report?: PastTeam;
  data?: PastQuarter | null; english: boolean; close: () => void;
}) {
  const {item, final} = row;
  const t = (zh: string, en: string) => english ? en : zh;
  const title = (text: string) => english ? data?.english?.[text] ?? text : text;
  const name = item ? title(item.title) : row.id.replace("-", " · ");
  const review = final?.review;
  return <Overlay title={name} close={close} side>
    <div className={h.meta}>{team.name}{item && " · " + row.id.replace("-", " · ")}{row.owner && " · " + row.owner}</div>
    <h3>{t("所属目标","Objective")}</h3>
    <div className={s.original}><Wording original={objective.objective.body} translation={objective.source.summary} english={english}/></div>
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

// Archived quarters share the current quarter's table. Their teams are read from the archive,
// so a quarter without teams simply shows objectives.
export function PastBoard({teams, selected, data, english}: Props) {
  const params = useSearchParams();
  const t = (zh: string, en: string) => english ? en : zh;
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState("");
  const [folded, setFolded] = useState<string[]>([]);
  const root = useRef<HTMLDivElement>(null);

  const requested = matchingTeam(teams.map(team => team.name), params.get("group") ?? params.get("scope") ?? selected);
  const month = (index: number) => monthLabel((data?.start ?? 1) + index, english);
  const boards = teams.map(team => {
    const name = matchingTeam(data?.teams.map(item => item.name) ?? [], team.name);
    const report = data?.teams.find(item => item.name === name);
    const objectives = archiveRows(team, report);
    const rows = objectives.flatMap(item => item.rows);
    return { team, report, objectives, rows, mean: closingMean(rows) };
  });
  const all = boards.flatMap(board => board.rows);
  const owners = all.some(row => row.owner);
  const noScore = t("无 ", "No ") + month(2) + t("分数", " score");

  function summary({ rows, report, mean }: typeof boards[number]) {
    if (mean != null) return pct(mean);
    if (!data || !rows.length) return t("暂无记录", "No records");
    if (rows.some(row => row.final?.reportedScore != null)) return t("季末成绩待核", "Closing scores unverified");
    if (rows.every(row => row.score == null)) return report?.sources[2] ? noScore : t("无 ", "No ") + month(2) + t("月报", " report");
    const missing = rows.filter(row => row.score == null).length;
    return missing ? missing + t(" 条无分数", missing === 1 ? " KR without a score" : " KRs without scores") : t("均值待核", "Average unverified");
  }

  const term = query.trim().toLowerCase();
  const matches = (...values: (string | undefined)[]) => values.join(" ").toLowerCase().includes(term);
  const visible = boards.map(board => ({
    ...board, shown: board.objectives.map(objective => ({
      ...objective, rows: objective.rows.filter(row => (!picked || rowStatus(row) === picked) && (!term ||
        matches(board.team.name, objective.source.title, objective.source.summary, ...Object.values(row.result), row.owner,
          row.item?.title, row.item && data?.english?.[row.item.title], row.final?.note, row.final?.analysis, row.final?.actual)))
    })).filter(objective => objective.rows.length)
  })).filter(board => board.shown.length || !board.rows.length && !picked && (!term || matches(board.team.name)));
  const keys = boards.flatMap(board => board.objectives.map(item => board.team.name + "/" + item.objective.label));
  const allFolded = keys.length > 0 && keys.every(key => folded.includes(key));

  const detailTeam = boards.find(board => board.team.name === requested) ?? boards[0];
  const detail = detailTeam?.rows.find(row => row.id === params.get("detail"));

  function show(team: string, id?: string) {
    const next = new URLSearchParams(window.location.search);
    for (const key of ["tab","meeting","month","scope"]) next.delete(key);
    next.set("group",team);
    if (id) next.set("detail", id);
    else next.delete("detail");
    window.history.replaceState(null, "", "?" + next);
  }
  const locate = (team: string) => [...root.current?.querySelectorAll<HTMLElement>("[data-team]") ?? []].find(node => node.dataset.team === team);
  function jump(team: string) {
    setQuery("");
    setPicked("");
    show(team);
    // Wait for rows hidden by a filter to return before measuring.
    requestAnimationFrame(() => locate(team)?.scrollIntoView());
  }
  // Links to one team open at that team. The first is already in view below the overview.
  useEffect(() => {
    const team = new URLSearchParams(window.location.search).get("group") ? requested : undefined;
    if (team && team !== teams[0]?.name) locate(team)?.scrollIntoView();
    // Only the address the page was opened with moves the reader.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function trend(row: ArchiveRow) {
    return row.item?.entries.map(e => !e ? t("缺", "none") : e.score != null ? String(Number(e.score.toFixed(1)))
      : e.reportedScore != null ? t("待核", "unverified") : t("未计分", "unscored")).join(" → ");
  }
  function outcome(row: ArchiveRow) {
    const { final } = row;
    if (final?.reportedScore != null) return t("月报记 ", "Reported as ") + pct(final.reportedScore) + t("，尚未确认", ", not confirmed");
    if (final) return entryText(final, english) || "—";
    const last = row.item?.omitted ? -1 : row.item?.entries.findLastIndex(Boolean) ?? -1;
    const text = last < 0 ? "" : entryText(row.item!.entries[last]!, english);
    return text ? month(last) + t("：", ": ") + text.replaceAll("\n", t("，", ", ")) : "—";
  }
  function notes(row: ArchiveRow) {
    const items: string[] = [];
    if (row.status === "basis") items.push(t("口径待核", "Check scoring"));
    if (row.status === "score" && row.final?.reportedScore == null) items.push(t("分数待核", "Conflicting scores"));
    if (row.status === "owner") items.push(t("署名待核", "Check owner"));
    if (row.item?.difference) items.push(t("季度与月报标准不同", "Monthly criteria differ"));
    if (row.item?.entries.every(e => e?.score === 0)) items.push(t("连续三个月为 0", "0% for three months"));
    const delta = row.item ? reportDelta(row.item, 2) : null;
    if (delta != null && delta < 0) {
      const points = Number((-delta).toFixed(1));
      items.push(english ? `${points} pts below ${month(1)}` : `比 ${month(1)}低 ${points} 分`);
    }
    return items;
  }

  return <div ref={root}>
    <Overview objectives={boards.reduce((count, board) => count + board.objectives.length, 0)} statuses={all.map(rowStatus)}
      missing={noScore} english={english} picked={picked} onPick={setPicked} chips={data ? undefined : []}
      note={data ? t("以 ", "Based on the ") + month(2) + t("月报为准", " report") : t("暂无月报", "No monthly reports")}
      sections={boards.length > 1 ? boards.map(board => ({
        id: board.team.name, name: board.team.name, value: summary(board), settled: board.mean != null
      })) : undefined} onSection={jump}
      tools={<>
        <label><Search size={15} aria-hidden/><input type="search" value={query} onChange={e => setQuery(e.target.value)}
          placeholder={t("搜索团队、KR 或负责人", "Search teams, KRs or owners")} aria-label={t("搜索团队、KR 或负责人", "Search teams, KRs or owners")}/></label>
        <button type="button" onClick={() => setFolded(allFolded ? [] : keys)}>
          <ListCollapse size={15} aria-hidden className="mr-1.5 inline"/>{allFolded ? t("全部展开", "Expand all") : t("全部折叠", "Collapse all")}
        </button>
      </>}/>
    {visible.map(({ team, objectives, rows, shown, ...board }) => {
      const byId = new Map(rows.map(row => [row.id, row]));
      const groups: Group[] = shown.map(({ source, objective, rows: items }) => {
        const owner = items.length && items.every(row => row.owner === items[0].owner) ? items[0].owner : "";
        const text = (value: boolean) => {
          const title = wording(objective.body, source.summary, value);
          return owner && title.endsWith("[" + owner + "]") ? title.slice(0, -owner.length - 2).trim() : title;
        };
        return { id: objective.label, cn: text(false), en: text(true), rows: items.map(row => ({
          id: row.id, label: row.kr.label, short: "", owner: row.owner ?? "", goal: criterion(row, english), original: row.kr.goal,
          title: row.item?.title ? english ? data?.english?.[row.item.title] ?? row.item.title : row.item.title : ""
        })) };
      });
      const prefix = team.name + "/";
      return <div key={team.name} data-team={team.name} className={h.team}>
        {!rows.length ? <section className={h.blank}><h2>{team.name}</h2>
          <p>{t("原表未填写该团队的 OKR。","No OKRs in the source document.")}</p>
        </section> : <Quarter groups={groups} owner="" filter="" changes={[]} revision={false} english={english} owners={owners}
          heading={boards.length > 1 ? <>
            <h2>{team.name}</h2>
            <span>{objectives.length} {t("个目标","objectives")} · {rows.length} {english && rows.length !== 1 ? "KRs" : "KR"}</span>
            <span data-settled={board.mean != null}>{board.mean != null && t("季末均值 ", month(2) + " average ")}{board.mean != null ? <b>{pct(board.mean)}</b> : summary({ team, objectives, rows, ...board })}</span>
          </> : undefined}
          updates={{ latest: {}, changes: {}, months: data ? monthSpan(data.start, english) : undefined, outcome: t("实际成果","Outcome") }}
          slots={{
            mean: id => {
              const items = objectives.find(item => item.objective.label === id)!.rows;
              const mean = closingMean(items);
              return mean != null ? pct(mean) : items.some(row => rowStatus(row) === "unverified") ? t("待核", "Unverified") : null;
            },
            owner: id => byId.get(id)!.owner || t("未填", "Not listed"),
            progress: id => {
              const row = byId.get(id)!;
              const status = rowStatus(row);
              const reported = row.final?.reportedScore != null;
              return <>
                <span className={q.score} data-status={status}>
                  {row.score != null && <i aria-hidden><i style={{width: Math.min(100,Math.max(0,row.score)) + "%"}}/></i>}
                  <b>{row.score != null ? pct(row.score) : reported ? t("待核", "Unverified") : data ? noScore : "—"}</b>
                  {trend(row) && <small>{trend(row)}</small>}
                </span>
                <span className={q.progress}><span className={q.full}>{outcome(row)}</span><Notes items={notes(row)}/></span>
              </>;
            },
            editor: () => null
          }}
          collapsed={term || picked ? [] : folded.filter(key => key.startsWith(prefix)).map(key => key.slice(prefix.length))}
          onToggle={id => setFolded(items => items.includes(prefix + id) ? items.filter(key => key !== prefix + id) : [...items, prefix + id])}
          onDetail={id => show(team.name, id)} onReset={() => {}}/>}
      </div>;
    })}
    {!visible.length && <p className={h.blank}>{t("没有符合条件的关键结果", "No key results match")}
      <button type="button" onClick={() => { setQuery(""); setPicked(""); }}>{t("清除筛选", "Clear filters")}</button>
    </p>}
    {detail && <RecordDetail row={detail} objective={detailTeam.objectives.find(item => item.rows.includes(detail))!} team={detailTeam.team}
      report={detailTeam.report} data={data} english={english} close={() => show(detailTeam.team.name)}/>}
  </div>;
}
