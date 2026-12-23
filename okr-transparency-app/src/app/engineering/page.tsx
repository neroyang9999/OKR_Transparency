
import Workspace from "@lab/Workspace";
import {opensWorkspace,getCalendar} from "@/lib/quarter-workspace";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { getPageAccess } from "@/lib/admin/page-access";
import { quarterChoices, readArchive, readPastProgress, reportedActuals } from "@/lib/engineering/archive";
import { localQ4Plan, readQ4Months } from "@/lib/engineering/month-store";
import { engineeringLive, englishCopy, plan, previewEnabled } from "@/lib/engineering/preview";
import { decemberAccess, readLiveMonths } from "@/lib/engineering/live-months";
import { openCurrentQuarter } from "@/lib/engineering/landing";
import { previewSession } from "@/lib/engineering/session";
import { memberLinks } from "@/lib/okr/member-links";
import { organizationForQuarter } from "@/lib/team-organization";
import { periodsForViewer } from "@/lib/period-stages";
import { requestLanguage } from "@/lib/request-language";
import { EngineeringBoard } from "./board";
import { Q4Board } from "./q4-board";
import { HistoryBrowser } from "./history-browser";
import { QuarterPicker, type QuarterChoice } from "./quarter-picker";
import { actionQuarterCaption, actionQuarterStage } from "../my/quarter";
import { activePeriod, validMonth, period, quarterHref, quarterLabel, quarterStatus, type Group } from "./model";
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
  const q = await searchParams;
  await openCurrentQuarter(q);
  if (await opensWorkspace(q)) return <Workspace/>;
  const production = engineeringLive();
  if (!previewEnabled() && !production) notFound();
  const {access, adminConfig} = await getPageAccess();
  if (!access) notFound();

  const archive = await readArchive();
  const lang = await requestLanguage(q.lang, adminConfig.settings.defaultLanguage);
  const english = lang === "en";
  const selected = q.period || activePeriod;
  const boards = quarterChoices(archive, english, selected === period || selected === activePeriod ? undefined : q.group ?? q.scope)
    .filter(({ id }) => !production || access.role === "super_admin" ||
      !adminConfig.periods.some(p => p.id === id && p.status === "planned"));
  const calendar = await getCalendar();
  const teamPeriods = periodsForViewer(adminConfig, access.role);
  const choices: QuarterChoice[] = calendar ? calendar.periods
    .filter(row => row.source !== "team" || teamPeriods.some(p => p.id === row.id))
    .map(row => ({
      id: row.id, href: boards.find(board => board.id === row.id)?.href ?? quarterHref(row.id),
      stage: row.source === "workspace" ? row.status : undefined, phase: actionQuarterStage(row), caption: actionQuarterCaption(row, english)
    })) : boards;
  if (!choices.some(option => option.id === selected)) notFound();
  // The master may cover quarters that do not exist in Team OKRs.
  const sharedPeriod = teamPeriods.some(p => p.id === selected);
  const teamScope = { period: selected };
  if (sharedPeriod && !boards.some(board => board.id === selected)) {
    return <AppShell active="engineering" teamScope={teamScope}>
      <div className={s.board}>
        <div className={s.hero}>
          <h1>{english ? "Engineering OKRs" : "工程总表"}</h1>
          <QuarterPicker current={selected} choices={choices} english={english}/>
        </div>
        <div className="rounded-lg border border-border bg-white px-5 py-16 text-center text-sm text-muted-foreground">
          {english ? "No Engineering OKRs for this quarter." : "本季度暂无工程总表。"}
        </div>
      </div>
    </AppShell>;
  }
  function linkedGroups(groups: Group[]) {
    if (!sharedPeriod) return groups;
    const memberHref = memberLinks(organizationForQuarter(adminConfig, selected), selected, lang);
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
        redirect("/?" + query);
      }
      const reports = localQ4Plan();
      if (!reports) return <AppShell active="engineering" teamScope={teamScope}>
        <div className={s.hero}>
          <h1>{english ? "Engineering OKRs" : "工程总表"}</h1>
          <QuarterPicker current={selected} choices={choices} english={english} />
          <span className={s.subtitle}>{english ? "Report unavailable" : "月报暂不可用"}</span>
        </div>
      </AppShell>;
      const entries = production ? await readLiveMonths(reports) : await readQ4Months(reports);
      let person = "";
      let fillAll = false;
      if (production) {
        ({ person, all: fillAll } = decemberAccess(access, adminConfig, reports));
      } else {
        const cookie = (await cookies()).get("okr-q4-person")?.value;
        const rows = reports.groups.flatMap(group => group.rows);
        person = rows.find(kr => kr.owner === cookie || encodeURIComponent(kr.owner) === cookie)?.owner ?? rows[0].owner;
      }
      const actuals = await reportedActuals(reports.actuals, english);
      return <AppShell active="engineering" teamScope={teamScope}>
        <Q4Board data={{...reports,groups:linkedGroups(reports.groups),entries,actuals,...englishCopy(english, "q4")}} production={production} initialPerson={person} fillAll={fillAll} english={english} choices={choices}
          stage={adminConfig.periods.find(p => p.id === selected)?.status}
          master={snapshot.teams.find(team => team.name === "Engineering")}/>
      </AppShell>;
    }
    const past = await readPastProgress(selected, snapshot.teams);
    return <AppShell active="engineering" teamScope={teamScope}>
      <div className={s.board} data-meeting={false}>
        <div className={s.hero}>
          <h1>{english ? "Engineering OKRs" : "工程总表"}</h1>
          <QuarterPicker current={selected} choices={choices} english={english}
            status={quarterStatus(selected, english) + (english ? " · Read only" : " · 只读")}/>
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
