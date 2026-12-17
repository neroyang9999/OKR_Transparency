"use client";

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { ChevronDown, ExternalLink, LockKeyhole, Presentation, Users } from "lucide-react";
import { comparableChange, matchingTeam, reportDelta, reportSummary, selectHistoryTeam, splitObjectives, type PastKr, type PastQuarter, type PastTeam } from "@/lib/engineering/past-progress";
import { Overlay } from "./board";
import { Wording, wording } from "./wording";
import { ProgressTrack } from "./monthly";
import { monthLabel, quarterLabel, quarterStatus } from "./model";
import { QuarterPicker, type QuarterChoice } from "./quarter-picker";
import s from "./board.module.css";
import m from "./monthly.module.css";
import h from "./past-board.module.css";

type Props = {
  period: string; data: PastQuarter; choices: (QuarterChoice & { teams?: string[] })[];
  source: string; english: boolean; children: ReactNode;
};
type Selection = { team: PastTeam; item: PastKr };
const pct = (v?: number | null) => v == null ? "—" : Number(v.toFixed(1)) + "%";
const signed = (v: number) => (v > 0 ? "+" : "") + Number(v.toFixed(1));

function labels(english: boolean, data: PastQuarter) {
  return {
    t: (zh: string, en: string) => english ? en : zh,
    title: (text: string) => english ? data.english?.[text] ?? text : text,
    month: (n: number) => monthLabel(n, english),
    label: (team: PastTeam) => english ? team.name.replace(" Engineering", "").replace("Advanced Technologies", "Advanced Technology") : team.label
  };
}

type PanelProps = {data: PastQuarter; index: number; english: boolean; close: () => void};

function RecordDetail({data, selection, index, english, close}: PanelProps & {selection: Selection}) {
  const {team,item} = selection;
  const {t,title,month,label} = labels(english, data);
  const entry = item.entries[index];
  const change = item.entries.find(e => e?.change);
  const review = entry?.review ?? item.entries.find(e => e?.review)?.review;
  return <Overlay title={title(entry?.title ?? item.title)} close={close} side>
    <p className={s.subtitle}>{label(team)}　O{item.o} · KR{item.kr}　{item.owner && t("Master 负责人　", "Master owner · ") + item.owner}</p>
    <h3>{t("季度目标", "Quarterly target")}</h3>
    <div className={s.original}><Wording original={item.goal} translation={item.goalTranslation} english={english}/></div>
    {(change || item.difference || review) && <div className={s.revisionNote}>
      {review && <p>{t(review.zh, review.en)}</p>}
      {change?.change && <p>{month(data.start + item.entries.indexOf(change))}{t("口径调整　", " · Target revised · ")}{title(change.change)}</p>}
      {item.difference && <p>{title(item.difference)}</p>}
    </div>}
    <h3>{t("月度记录", "Monthly records")}</h3>
    {item.entries.map((e, i) => <section key={i} className={s.record} data-selected={i === index}>
      <b>{month(data.start + i)}　{!e ? t("暂无记录","No record") : e.score === null ? e.raw : pct(e.score)}{e?.conflict && t(" · 参考"," · Reference")}</b>
      {team.sources[i] && <a className={s.originalLink} href={team.sources[i]!} target="_blank" rel="noopener noreferrer">
        {e?.conflict ? t("10/9 工程周报","Oct 9 weekly update") : t("月报原文","Monthly report")} ↗
      </a>}
      {e ? <>
        {!english && <p>{e.note}</p>}
        {e.actual && <p className={s.actual}>{t("实绩　", "Actual · ")}{e.actual}</p>}
        {english && e.analysis && <p>{e.analysis}</p>}
        {e.conflict && <div className={h.caution}>
          <a href={data.conflictSource} target="_blank" rel="noopener noreferrer">{t("同期公司月报","Company report")} ↗</a>　{pct(e.conflict.score)}
          {e.conflict.score === item.entries[0]?.score && t(`。该月报分数与 ${month(data.start)} 一致`, `. This score matches ${month(data.start)}`)}
          {t("。月报分数待核，周报仅供参考。", ". The monthly score is under review. The weekly score is for reference only.")}
          {e.conflict.actual && <p>{t("月报实绩　","Reported actual · ")}{e.conflict.actual}</p>}
          {e.conflict.analysis && <p>{e.conflict.analysis}</p>}
        </div>}
        <details className={h.original} open={i === index}>
          <summary>{t("当月验收标准","Monthly criteria")}</summary>
          <Wording original={e.target} translation={e.targetTranslation} english={english}/>
          {!english && e.analysis && <details><summary>偏差说明原文</summary><p>{e.analysis}</p></details>}
        </details>
      </> : <p>{item.omitted ? t("Master 有该目标，月报未列出对应成绩。","Only the master lists this goal.") :
        t("未找到该月结项记录，未沿用前一个月的分数。","No closing record. The previous score was not carried forward.")}</p>}
    </section>)}
  </Overlay>;
}

function SourceDetail({data, index, english, close}: PanelProps) {
  const {t,month,label} = labels(english, data);
  const disputed = data.teams.flatMap(team => team.items).map(item => item.entries[index]?.conflict?.score).filter(v => v != null);
  return <Overlay title={month(data.start + index) + t("数据来源"," · Sources and scoring")} close={close}>
    <p>{t("月报均值按列出的 KR 等权计算，保留超额及待核原分，不重复计入子团队。均值不代表季度签核成绩。",
      "The report average gives each listed KR equal weight, retaining scores over 100% and scores under review. Subteams are counted only once. These are not approved quarterly scores.")}</p>
    <p>{t("可比涨跌为两月同口径 KR 的平均分差（百分点），剔除改写、评分待核、分数冲突及周报参考项。仅署名不同仍可比较。月报缺项或来源混用时不汇总涨跌。",
      "Change is the mean difference in percentage points for comparable KRs. Revised targets, disputed scores and weekly references are excluded. Owner differences alone do not affect scores. No overall change is shown for incomplete or mixed reports.")}</p>
    {data.teams.map(team => {
      const summary = reportSummary(team.items, index);
      const url = team.sources[index];
      return <section className={s.record} key={team.name}>
        <b>{label(team)}　{pct(summary.mean)}{summary.reference && t("（参考）", " (reference)")}</b>
        {url && <a className={s.originalLink} href={url} target="_blank" rel="noopener noreferrer">{summary.reference ? t("工程周报","Weekly update") : t("公司月报","Monthly report")} ↗</a>}
        <p>{t(`${summary.listed} 项列入统计，${summary.count} 项有数字。`,`${summary.listed} listed, ${summary.count} scored. `)}
          {summary.listed < team.items.length && t("月报未列出的目标不计零分。","Goals absent from the report are excluded.")}</p>
        {summary.reviews.map(r => <p key={r.o + "/" + r.kr} className={h.caution}>O{r.o} KR{r.kr} · {t(r.zh,r.en)}</p>)}
      </section>;
    })}
    {data.conflictSource && index === 2 && <p className={h.caution}>
      <a href={data.conflictSource} target="_blank" rel="noopener noreferrer">{month(data.start + index)} {t("公司月报","company report")} ↗</a>
      {!!disputed.length && <> ({t("待核项原表均值","Reported average for disputed items")} {pct(disputed.reduce((a,b) => a + b,0) / disputed.length)})</>}
      {t("。上方标记为参考的团队采用 10 月 9 日工程周报，可打开两份原文核对。月报缺项或来源混用时不计算工程均值。",
        ". Teams marked as reference use the Oct 9 engineering update. Open both sources to compare. No engineering average is shown for missing or mixed reports.")}
    </p>}
  </Overlay>;
}

export function PastBoard({period, data, source, choices, english, children}: Props) {
  const params = useSearchParams();
  const [meeting, setMeeting] = useState(false);
  const [panel, setPanel] = useState<Selection | "sources" | null>(null);
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const {t,title,month,label} = labels(english, data);
  const monthly = params.get("tab") === "monthly" || (!params.get("group") && params.get("tab") !== "plan");
  const request = monthly ? params.get("scope") ?? params.get("group") : params.get("group") ?? params.get("scope");
  const names = choices.find(choice => choice.id === period)?.teams ?? data.teams.map(team => team.name);
  const group = matchingTeam(names, request) ?? (monthly ? request ?? "" : names[0]);
  const scope = matchingTeam(data.teams.map(team => team.name), group);
  const uncovered = !!group && !scope;
  const months = [data.start, data.start + 1, data.start + 2];
  const requested = Number(params.get("month"));
  const index = months.includes(requested) ? requested - data.start : 2;
  const teams = scope ? data.teams.filter(t => t.name === scope) : data.teams;
  const all = teams.flatMap(team => team.items);
  const summary = reportSummary(all, index);
  const comparison = comparableChange(all, index);
  const changes = all.filter(kr => kr.entries[index]?.change).length;
  const omitted = all.length - summary.listed;
  const columns = splitObjectives(teams);
  const groupIds = columns.flat().map(g => g.team.name + g.number);
  const folded = groupIds.every(id => collapsed.includes(id));
  const incomplete = summary.mean === null;
  const conflict = summary.references > 0;

  useEffect(() => {
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape" && !panel) setMeeting(false);
    }
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [panel]);

  function view(report: boolean, selected = months[index]) {
    const q = new URLSearchParams(window.location.search);
    selectHistoryTeam(q, group, report);
    q.set("month", String(selected));
    window.history.replaceState(null, "", "?" + q);
    window.scrollTo(0, 0);
  }

  function filter(name: string) {
    const q = new URLSearchParams(window.location.search);
    selectHistoryTeam(q, name, true);
    window.history.replaceState(null, "", "?" + q);
    setCollapsed([]);
  }

  function toggleMeeting() {
    if (!meeting) {
      view(true);
      setCollapsed([]);
    }
    setMeeting(!meeting);
    window.scrollTo(0, 0);
  }

  const selector = <div className={s.months} aria-label={t("选择月份","Select month")}>
    {months.map((n,i) => <button key={n} aria-pressed={i === index} onClick={() => view(true,n)}>{month(n)}</button>)}
  </div>;
  const choicesForView = choices.map(choice => {
    if (!choice.teams) return choice;
    const next = matchingTeam(choice.teams, group);
    const q = new URLSearchParams(choice.href.split("?")[1]);
    selectHistoryTeam(q, next ?? (monthly ? group : ""), monthly);
    return { ...choice, href: "/engineering?" + q };
  });

  function row(team: PastTeam, item: PastKr) {
    const current = item.entries[index];
    const prev = item.entries[index - 1];
    const diff = reportDelta(item, index);
    const review = current?.review;
    const mark = current?.change ? t("目标调整","Revised") : current?.conflict ? t("周报参考","Weekly") :
      review?.kind === "basis" ? t("待核","Review") : review?.kind === "score" ? t("分数冲突","Conflict") : "";
    const note = current && t(current.note, [current.actual && "Actual · " + current.actual, current.analysis].filter(Boolean).join(" · ").replaceAll("\n"," · "));
    const missing = !current ? t("暂无记录","No data") : current.raw === "TBD" ? t("待确认","TBD") : t("分区记录","Regional");
    return <button type="button" key={item.kr} className={h.row} title={current?.target
      ? wording(current.target, current.targetTranslation, english) : wording(item.goal, item.goalTranslation, english)}
      onClick={() => setPanel({team,item})}>
      <span className={h.name}><small>KR{item.kr}</small>{title(current?.title ?? item.title)}</span>
      <ProgressTrack current={current?.score} prior={prev?.score} changed={!!mark || current?.score == null}/>
      {index > 0 && <span>{current?.change ? "—" : pct(prev?.score)}</span>}
      {current?.score != null ? <b>{pct(current.score)}</b> : <span className={h.noScore}>{missing}</span>}
      {index > 0 && <span className={mark ? h.caution : diff == null || !diff ? m.neutral : diff < 0 ? m.down : m.up}>
        {mark || (diff == null ? "—" : diff === 0 ? t("持平","Flat") : signed(diff))}
      </span>}
      {note && <span className={h.note}>
        {review && <span className={h.caution}>{review.kind === "basis" ? t("评分口径待核","Check scoring") :
          review.kind === "owner" ? t("署名待核","Check owner") : t("分数冲突","Score conflict")} · </span>}
        {note}
      </span>}
    </button>;
  }

  return <div className={s.board} data-meeting={meeting}>
    <div className={s.hero}>
      <h1>{meeting ? t("工程 OKR 完成度","Engineering OKR progress") : t("Engineering 总表","Engineering overview")}</h1>
      {meeting ? <>
        <span className={s.subtitle}>{quarterLabel(period)} · {quarterStatus(period, english)}</span>
        <div className={s.right}>{selector}<button className={s.outline} onClick={toggleMeeting}>{t("退出会议","Exit")}</button></div>
      </> : <>
        <QuarterPicker current={period} choices={choicesForView} english={english}/>
        <span className={s.archived}><LockKeyhole size={14}/>{quarterStatus(period,english)} · {english ? "Read only" : "只读"}</span>
        <div className={s.right}>
          <a className={s.source} href={source} target="_blank" rel="noopener noreferrer">{english ? "Open master" : "查看 Master 原表"}<ExternalLink size={14}/></a>
          <button className={s.primary} onClick={toggleMeeting}><Presentation size={17}/>{english ? "Present" : "会议模式"}</button>
        </div>
      </>}
    </div>
    {!meeting && <div className={s.toolbar + " " + h.tools + (!monthly ? " " + h.planBar : "")} data-report={monthly}>
      <div className={s.tabs}>
        <button aria-pressed={!monthly} onClick={() => view(false)}>{english ? "Quarterly plan" : "季度计划"}</button>
        <button aria-pressed={monthly} onClick={() => view(true)}>{english ? "Monthly progress" : "月度进展"}</button>
      </div>
      {monthly && <>
        {selector}
        <span className={s.subtitle}>{index === 2 ? t("季末月报","Quarter end") : t("月报快照","Snapshot")}</span>
        <div className={s.filters}>
          <label><Users size={15}/>{scope ? label(teams[0]) : t("全部团队","All teams")}<ChevronDown size={14}/>
            <select aria-label={t("筛选团队","Filter by team")} value={scope ?? ""} onChange={e => filter(e.target.value)}>
              <option value="">{t("全部团队","All teams")}</option>
              {data.teams.map(t=><option key={t.name} value={t.name}>{label(t)}</option>)}
            </select>
          </label>
          <button onClick={() => setPanel("sources")}>{t("来源与口径","Sources")}</button>
          <button onClick={() => setCollapsed(folded ? [] : groupIds)}>{folded ? t("全部展开","Expand all") : t("全部折叠","Collapse all")}</button>
        </div>
      </>}
    </div>}
    {!monthly ? <div className={s.plan}>{children}</div> :
      <div className={[m.report, h.report, meeting && m.meeting, meeting && h.meeting, index === 0 && h.first].filter(Boolean).join(" ")}>
        {uncovered && <div className={h.coverage} role="status">
          {t(`${group} 在本季度没有独立月报。下方展示软件、硬件和先进技术三个团队。`,
            `${group} has no separate report this quarter. Showing Software, Hardware and Advanced Technology.`)}
          <button onClick={() => filter("")}>{t("清除筛选","Clear filter")}</button>
        </div>}
        <section aria-label={t("本月摘要","Monthly summary")} className={m.stats + " " + h.stats}>
          <div className={m.compare + " " + h.compare}>
            <span>{month(months[index])} {summary.reference ? t("周报均值","Weekly avg") : t("月报均值","Report avg")}</span>
            <strong>{incomplete ? t("暂不汇总","N/A") : pct(summary.mean)}</strong>
            {summary.reference && t("参考","Reference")}
            {index > 0 && <span className={h.comparison}>
              {t("较","vs ")}{month(months[index - 1])} · {t("可比","Matched")} {comparison.count}/{summary.listed}
              {comparison.delta === null ? t(" · 不汇总涨跌"," · No total") :
                <b className={comparison.delta < 0 ? m.down : m.up}>{signed(comparison.delta)} pp</b>}
            </span>}
          </div>
          {data.teams.map(team => {
            const result = reportSummary(team.items,index);
            return <div key={team.name}>
              <button className={h.team} aria-pressed={scope === team.name} onClick={() => filter(scope === team.name ? "" : team.name)}>
                {label(team)}<b>{result.mean === null ? result.count ? t("部分数据","Partial") : t("暂无记录","No data") : pct(result.mean)}</b>
                {result.reference && <small>{t("参考","Ref.")}</small>}
              </button>
            </div>;
          })}
        </section>
        <div className={m.legend + " " + h.key}>
          {index > 0 && <span><i className={m.past}/>{month(months[index-1])} {t("完成","score")}</span>}
          <span><i className={m.rise}/>{month(months[index])} {index ? t("新增","gain") : t("完成","score")}</span>
          {index > 0 && <span><i className={m.loss}/>{t("回退","Loss")}</span>}
          {!!changes && <span><i className={m.changedTrack}/>{t("目标调整","Revised")} {changes}</span>}
          {!!summary.reviews.length && <span className={h.caution}>
            {summary.reviews[0].kind === "owner" ? t("署名待核","Owner review") :
              summary.reviews[0].kind === "basis" ? t("评分口径待核","Scoring review") : t("分数冲突","Score conflict")} {summary.reviews.length}
          </span>}
          <span>{summary.count} / {summary.listed} {t("项有数值","scored")}</span>
          <button onClick={() => setPanel("sources")} className={m.hint + " " + h.hint}>
            {conflict ? t("月报分数待核，采用 10/9 周报作参考 ↗","Scores under review · Oct 9 weekly reference ↗") :
              incomplete ? t("数据不全，查看原因 ↗","Incomplete results ↗") :
              omitted ? t("月报未列目标不计零分","Unlisted goals excluded") :
              t("月报原分等权，涨跌仅比较同口径项 ↗","Equal weights · Changes use comparable KRs ↗")}
          </button>
        </div>
        <div className={m.boards}>
          {columns.map((column,c) => <section key={c} className={m.board} style={{
            "--goals":column.length, "--rows":column.reduce((n,g)=>n+g.items.length,0)
          } as CSSProperties}>
            <div className={h.columns}>
              <span>{t("关键结果与本月进展","Key results and progress")}</span><span>{t("完成度","Score")}</span>
              {index > 0 && <span>{month(months[index-1])}</span>}<span>{month(months[index])}</span>{index > 0 && <span>{t("变化","Δ")} (pp)</span>}
            </div>
            {column.map(({team,number,objective,items}) => {
              const id = team.name + number;
              const closed = collapsed.includes(id);
              const result = reportSummary(items,index);
              return <section key={id}>
                <h2><button className={h.group} aria-expanded={!closed} title={objective.original}
                  onClick={() => setCollapsed(ids=>closed ? ids.filter(key=>key!==id) : [...ids,id])}>
                  <ChevronDown size={14}/><span>{label(team)} · O{number}</span>
                  <b>{title(objective.title)}</b><strong>{result.reference && t("参考 ","Ref. ")}{pct(result.mean)}</strong>
                </button></h2>
                {!closed && items.map(item=>row(team,item))}
              </section>;
            })}
          </section>)}
        </div>
      </div>}
    {panel === "sources" ? <SourceDetail data={data} english={english} index={index} close={()=>setPanel(null)}/> :
      panel && <RecordDetail data={data} english={english} index={index} selection={panel} close={()=>setPanel(null)}/>}
  </div>;
}
