import { ExternalLink, LockKeyhole } from "lucide-react";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { getPageAccess } from "@/lib/admin/page-access";
import { quarterChoices, readArchive, readPastProgress, reportedActuals } from "@/lib/engineering/archive";
import { reportSummary } from "@/lib/engineering/past-progress";
import { localQ4Plan, readQ4Months } from "@/lib/engineering/month-store";
import { engineeringLive, englishCopy, plan, previewEnabled } from "@/lib/engineering/preview";
import { liveOwner, readLiveMonths } from "@/lib/engineering/live-months";
import { previewSession } from "@/lib/engineering/session";
import { normalizeLang } from "@/lib/i18n";
import { EngineeringBoard } from "./board";
import { Q4Board } from "./q4-board";
import { PastBoard } from "./past-board";
import { HistoryBrowser } from "./history-browser";
import { QuarterPicker } from "./quarter-picker";
import { activePeriod, validMonth, period, quarterLabel, quarterStatus } from "./model";
import s from "./board.module.css";

type Props = {
  searchParams: Promise<{period?:string;lang?:string;tab?:string;month?:string;edit?:string;detail?:string;revision?:string;group?:string}>
};

export async function generateMetadata({searchParams}: Props) {
  const id = (await searchParams).period || activePeriod;
  const label = /^\d{4}-q[1-4]$/.test(id) ? " · " + quarterLabel(id) : "";
  return { title: "Engineering 总表" + label + " | Team OKR" + (previewEnabled() ? " 本地整合版" : "") };
}

export default async function EngineeringPage({ searchParams }: Props) {
  const production = engineeringLive();
  if (!previewEnabled() && !production) notFound();
  const [{access, adminConfig},q] = await Promise.all([getPageAccess(), searchParams]);
  if (!access) notFound();

  const archive = await readArchive();
  const lang = normalizeLang(q.lang);
  const english = lang === "en";
  const selected = q.period || activePeriod;
  const choices = quarterChoices(archive, english, selected === period ? undefined : q.group)
    .filter(({ id }) => !production || access.role === "super_admin" ||
      !adminConfig.periods.some(p => p.id === id && p.status === "planned"));
  if (!choices.some(option => option.id === selected)) notFound();
  if (selected !== period) {
    const snapshot = archive.find(item => item.period === selected);
    if (!snapshot) notFound();
    const past = selected !== activePeriod ? await readPastProgress(selected, snapshot.teams) : null;
    const results = past && Object.fromEntries(past.teams.map(team => [team.name,reportSummary(team.items,2)]));
    const history = <HistoryBrowser key={selected} period={selected} teams={snapshot.teams} selected={q.group} lang={lang} results={results} />;
    if (past) return <AppShell active="engineering">
      <PastBoard key={selected} period={selected} data={past} source={snapshot.source} choices={choices} english={english}>
        {history}
      </PastBoard>
    </AppShell>;
    const reports = selected === activePeriod ? localQ4Plan() : null;
    if (reports) {
      const entries = production ? await readLiveMonths(reports) : await readQ4Months(reports);
      let person = "";
      if (production) {
        person = liveOwner(access, adminConfig, reports);
      } else {
        const cookie = (await cookies()).get("okr-q4-person")?.value;
        const rows = reports.groups.flatMap(group => group.rows);
        person = rows.find(kr => kr.owner === cookie || encodeURIComponent(kr.owner) === cookie)?.owner ?? rows[0].owner;
      }
      const actuals = await reportedActuals(reports.actuals, english);
      return <AppShell active="engineering">
        <Q4Board data={{...reports,entries,actuals,...englishCopy(english, "q4")}} production={production} initialPerson={person} english={english} choices={choices} source={snapshot.source}>
          {history}
        </Q4Board>
      </AppShell>;
    }
    return <AppShell active="engineering">
      <div className={s.board} data-meeting={false}>
        <div className={s.hero}>
          <h1>Engineering 总表</h1>
          <QuarterPicker current={selected} choices={choices} english={english} />
          <span className={selected === activePeriod ? s.phase : s.archived}>{quarterStatus(selected, english)}</span>
          <span className={s.archived}><LockKeyhole size={14} />{english ? "Read-only snapshot" : "只读快照"}</span>
          <a className={s.source} href={snapshot.source} target="_blank" rel="noopener noreferrer">
            {english ? "Open master document" : "查看 Master 原表"}<ExternalLink size={14} />
          </a>
        </div>
        {history}
      </div>
    </AppShell>;
  }

  if (production) return <AppShell active="engineering">
    <EngineeringBoard data={{...plan(),...englishCopy(english)}} choices={choices} production
      personAtStart="" startMonth={1} startMonthly={false} english={english} startRevision={false}/>
  </AppShell>;
  const {data, initialPerson, initialMonth} = await previewSession();
  return <AppShell active="engineering">
    <EngineeringBoard data={{...data,...englishCopy(english)}} choices={choices} personAtStart={initialPerson}
      startMonth={q.month ? validMonth(q.month) : initialMonth} startMonthly={q.tab==="monthly" || !!q.edit}
      startEdit={q.edit} startDetail={q.detail} english={english} startRevision={q.revision==="1"} />
  </AppShell>;
}
