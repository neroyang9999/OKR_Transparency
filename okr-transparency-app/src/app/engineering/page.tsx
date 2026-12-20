
import Workspace from "@lab/Workspace";
import {opensWorkspace,getCalendar} from "@/lib/quarter-workspace";
import { ExternalLink, LockKeyhole } from "lucide-react";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { getPageAccess } from "@/lib/admin/page-access";
import { quarterChoices, readArchive, readPastProgress, reportedActuals } from "@/lib/engineering/archive";
import { localQ4Plan, readQ4Months } from "@/lib/engineering/month-store";
import { engineeringLive, englishCopy, plan, previewEnabled } from "@/lib/engineering/preview";
import { liveOwner, readLiveMonths } from "@/lib/engineering/live-months";
import { previewSession } from "@/lib/engineering/session";
import { memberLinks } from "@/lib/okr/member-links";
import { periodsForViewer } from "@/lib/period-stages";
import { normalizeLang } from "@/lib/i18n";
import { EngineeringBoard } from "./board";
import { Q4Board } from "./q4-board";
import { HistoryBrowser } from "./history-browser";
import { QuarterPicker } from "./quarter-picker";
import { activePeriod, validMonth, period, quarterLabel, quarterStatus, type Group } from "./model";
import s from "./board.module.css";

type Props = {
  searchParams: Promise<{period?:string;lang?:string;tab?:string;month?:string;edit?:string;detail?:string;revision?:string;group?:string;scope?:string}>
};

export async function generateMetadata({searchParams}: Props) {
  const id = (await searchParams).period || activePeriod;
  const label = /^\d{4}-q[1-4]$/.test(id) ? " · " + quarterLabel(id) : "";
  return { title: "工程总表" + label + " | Team OKR" + (previewEnabled() ? " 本地整合版" : "") };
}

export default async function EngineeringPage({ searchParams }: Props) {
  if (await opensWorkspace(await searchParams as {period?:string},false)) return <Workspace/>;
  const production = engineeringLive();
  if (!previewEnabled() && !production) notFound();
  const [{access, adminConfig},q] = await Promise.all([getPageAccess(), searchParams]);
  if (!access) notFound();

  const archive = await readArchive();
  const lang = normalizeLang(q.lang);
  const english = lang === "en";
  const selected = q.period || activePeriod;
  const choices = quarterChoices(archive, english, selected === period || selected === activePeriod ? undefined : q.group ?? q.scope)
    .filter(({ id }) => !production || access.role === "super_admin" ||
      !adminConfig.periods.some(p => p.id === id && p.status === "planned"));
  const calendar=await getCalendar()
  if(calendar)choices.unshift(...calendar.periods.filter(p=>p.source==="workspace").map(p=>({
    id:p.id,stage:p.status,href:"/engineering?period="+p.id+(english?"&lang=en":"")
  })))
  if (!choices.some(option => option.id === selected)) notFound();
  // The master may cover quarters that do not exist in Team OKRs.
  const sharedPeriod = periodsForViewer(adminConfig, access.role).some(p => p.id === selected);
  const teamScope = { period: sharedPeriod ? selected : calendar?.defaultId || adminConfig.defaultPeriodId };
  function linkedGroups(groups: Group[]) {
    if (!sharedPeriod) return groups;
    const memberHref = memberLinks(adminConfig, selected, lang);
    return groups.map(group => ({
      ...group, rows: group.rows.map(kr => ({...kr, ownerHref: memberHref({owner:kr.owner})}))
    }));
  }
  if (selected !== period) {
    const snapshot = archive.find(item => item.period === selected);
    if (!snapshot) notFound();
    if (selected === activePeriod) {
      // Older links to a named subteam now open its read-only quarter in Team OKRs.
      if (previewEnabled() && q.tab !== "monthly" && q.group && q.group !== "Engineering" &&
          snapshot.teams.some(team => team.name === q.group)) {
        const query = new URLSearchParams({master: selected, refTeam: q.group});
        if (english) query.set("lang","en");
        redirect("/?" + query);
      }
      const reports = localQ4Plan();
      if (!reports) return <AppShell active="engineering" teamScope={teamScope}>
        <div className={s.hero}>
          <h1>{english ? "Engineering OKRs" : "工程总表"}</h1>
          <QuarterPicker current={selected} choices={choices} english={english} />
          <a className={s.source} href={snapshot.source} target="_blank" rel="noopener noreferrer">
            {english ? "Report unavailable · Open Master" : "月报暂不可用 · 查看 Master 原表"}<ExternalLink size={14}/>
          </a>
        </div>
      </AppShell>;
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
      return <AppShell active="engineering" teamScope={teamScope}>
        <Q4Board data={{...reports,groups:linkedGroups(reports.groups),entries,actuals,...englishCopy(english, "q4")}} production={production} initialPerson={person} english={english} choices={choices} source={snapshot.source}
          master={snapshot.teams.find(team => team.name === "Engineering")}/>
      </AppShell>;
    }
    const past = await readPastProgress(selected, snapshot.teams);
    return <AppShell active="engineering" teamScope={teamScope}>
      <div className={s.board} data-meeting={false}>
        <div className={s.hero}>
          <h1>{english ? "Engineering OKRs" : "工程总表"}</h1>
          <QuarterPicker current={selected} choices={choices} english={english} />
          <span className={s.archived}><LockKeyhole size={14} />{quarterStatus(selected, english)} · {english ? "Read only" : "只读"}</span>
        </div>
        <HistoryBrowser key={selected} period={selected} teams={snapshot.teams} selected={q.group ?? q.scope} lang={lang} past={past}/>
      </div>
    </AppShell>;
  }

  if (production) {
    const current = plan();
    return <AppShell active="engineering" teamScope={teamScope}>
      <EngineeringBoard data={{...current,groups:linkedGroups(current.groups),...englishCopy(english)}} choices={choices} production
        personAtStart="" startMonth={1} startMonthly={false} english={english} startRevision={false}/>
    </AppShell>;
  }
  const {data, initialPerson, initialMonth} = await previewSession();
  return <AppShell active="engineering" teamScope={teamScope}>
    <EngineeringBoard data={{...data,groups:linkedGroups(data.groups),teams:[],...englishCopy(english)}} choices={choices} personAtStart={initialPerson}
      startMonth={q.month ? validMonth(q.month) : initialMonth} startMonthly={q.tab==="monthly" || !!q.edit}
      startEdit={q.edit} startDetail={q.detail} english={english} startRevision={q.revision==="1"} />
  </AppShell>;
}
