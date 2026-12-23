import {ActionQuarterPicker} from "../my/quarter-picker";
import Workspace from "@lab/Workspace";
import {opensWorkspace} from "@/lib/quarter-workspace";
import { AppShell } from "@/components/app-shell";
import { LoginPanel } from "@/components/login-panel";
import { OkrAlignmentMap } from "@/components/okr-alignment-map";
import { loadPersonNames } from "@/lib/admin/person-names";
import { memberLinks } from "@/lib/okr/member-links";
import { resolveTeamOwner, teamOwnerDisplayNames } from "@/lib/admin/team-owners";
import { getTeamPageAccess } from "@/lib/team-quarters";
import { engineeringTargets, referencesMaster } from "@/lib/engineering/team-targets";
import { readPeriodRecords } from "@/lib/okr/drafts";
import { hrefWithLang, t, type Lang } from "@/lib/i18n";
import { requestLanguage } from "@/lib/request-language";
import { periodLabel } from "@/lib/periods";
import { periodsForViewer, resolveViewerPeriod } from "@/lib/period-stages";
import { PeriodStageTag } from "@/components/period-switcher";
import { cn } from "@/lib/utils";
import Link from "next/link";
import { buildAlignmentMapModel } from "@/lib/okr/alignment-map";
import { buildMapTeamScope } from "@/lib/okr/map-team-scope";

export default async function MapPage({
  searchParams
}: {
  searchParams: Promise<{ lang?: string; period?: string; team?: string }>;
}) {
  if (await opensWorkspace(await searchParams)) return <Workspace/>;
  const params = await searchParams;
  const pageAccess = await getTeamPageAccess(params.period);
  if (!pageAccess.access) {
    return (
      <AppShell active="okrMap" hideNavigation>
        <LoginPanel variant={pageAccess.sessionUser ? "denied" : "login"} email={pageAccess.sessionUser?.email} />
      </AppShell>
    );
  }

  const lang = await requestLanguage(params.lang, pageAccess.adminConfig.settings.defaultLanguage);
  const configuredPeriods = periodsForViewer(pageAccess.adminConfig, pageAccess.access.role);
  const selectedPeriod = resolveViewerPeriod(params.period, pageAccess.adminConfig, pageAccess.access.role);
  const { teams, users } = pageAccess.adminConfig;
  const [periodRecords, names] = await Promise.all([readPeriodRecords(selectedPeriod), loadPersonNames(pageAccess.adminConfig)]);
  const teamScope = buildMapTeamScope(teams, periodRecords ?? [], params.team);
  const teamOwners = teamOwnerDisplayNames(users, teams, user => names.user(user)[lang]);
  const memberHref = memberLinks(pageAccess.adminConfig, selectedPeriod, lang);
  const targets = referencesMaster(teamScope.records) ? await engineeringTargets(selectedPeriod) : [];
  const mapTeams = targets.length && !teams.some(team => team.name === "Engineering") ? [
    { id: "eng", name: "Engineering", parentTeam: "", owner: "", enabled: true, color: "blue" },
    ...teams.map(t => ({ ...t, parentTeam: "Engineering" }))
  ] : teams;
  const model = buildAlignmentMapModel([...targets, ...teamScope.records], mapTeams, teamOwners, names.record, memberHref);
  for (const band of [...model.groups, ...model.secondLevelGroups]) {
    const team = teams.find(item => item.enabled && item.name === band.team);
    const owner = team && resolveTeamOwner(users, team);
    if (owner) band.ownerHref = memberHref({team: band.team, owner: owner.email});
  }

  return (
    <AppShell active="okrMap" teamScope={{ team: teamScope.selectedTeam, period: selectedPeriod }}>
      {/* On a short viewport every row above the canvas is competing with it, so the heading block
          gives up its explainer and some of its scale — the canvas is the page. */}
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4 short:mb-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-950 short:text-xl">{t(lang, "mapTitle")}</h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground short:hidden">
            {t(lang, "mapSubtitle")}
          </p>
        </div>
        {pageAccess.quarters ? <ActionQuarterPicker path="/map" selected={selectedPeriod} periods={pageAccess.quarters} lang={lang} team={teamScope.selectedTeam}/> :
        <div className="flex h-10 items-center rounded-md border border-border bg-white shadow-subtle short:h-9">
          {configuredPeriods.map((period) => (
            <Link
              key={period.id}
              href={mapHref({ period: period.id, team: teamScope.selectedTeam, lang })}
              className={cn(
                "grid h-10 min-w-40 place-items-center border-l border-border px-5 text-sm font-medium first:border-l-0 short:h-9 short:min-w-36",
                period.id === selectedPeriod ? "bg-blue-50/70 text-blue-600" : "text-slate-700 hover:bg-slate-50"
              )}
              aria-current={period.id === selectedPeriod ? "page" : undefined}
            >
              <span className="flex items-center gap-1.5">
                {periodLabel(period, lang)}
                <PeriodStageTag period={period} lang={lang} />
              </span>
            </Link>
          ))}
        </div>}
      </div>
      {teamScope.topLevelTeams.length > 0 && (
        <div className="mb-5 space-y-2 rounded-lg border border-border bg-white p-3 shadow-subtle short:mb-3 short:p-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-1 min-w-24 text-sm font-medium text-muted-foreground">{lang === "en" ? "Organization" : "一级团队"}</span>
            <Link
              href={mapHref({ period: selectedPeriod, lang })}
              className={cn(
                "rounded-full border px-3 py-1 text-sm font-medium",
                !teamScope.selectedGroup ? "border-blue-200 bg-blue-50 text-blue-700" : "border-border bg-white text-slate-600 hover:bg-slate-50"
              )}
            >
              {t(lang, "all")}
            </Link>
            {teamScope.topLevelTeams.map((team) => (
              <Link
                key={team.id}
                href={mapHref({ period: selectedPeriod, team: team.name, lang })}
                className={cn(
                  "rounded-full border px-3 py-1 text-sm font-medium",
                  teamScope.selectedGroup === team.name ? "border-blue-200 bg-blue-50 text-blue-700" : "border-border bg-white text-slate-600 hover:bg-slate-50"
                )}
              >
                {team.name}
              </Link>
            ))}
          </div>
          {teamScope.childTeams.length > 0 && teamScope.selectedGroup && (
            <div className="flex flex-wrap items-center gap-2 border-t border-border pt-2">
              <span className="mr-1 min-w-24 text-sm font-medium text-muted-foreground">
                {lang === "en" ? `${teamScope.selectedGroup} teams` : `${teamScope.selectedGroup} 子团队`}
              </span>
              <Link
                href={mapHref({ period: selectedPeriod, team: teamScope.selectedGroup, lang })}
                className={cn(
                  "rounded-full border px-3 py-1 text-sm font-medium",
                  teamScope.selectedTeam === teamScope.selectedGroup ? "border-blue-200 bg-blue-50 text-blue-700" : "border-border bg-white text-slate-600 hover:bg-slate-50"
                )}
              >
                {lang === "en" ? `All ${teamScope.selectedGroup}` : `${teamScope.selectedGroup} 全部`}
              </Link>
              {teamScope.childTeams.map((team) => (
                <Link
                  key={team.id}
                  href={mapHref({ period: selectedPeriod, team: team.name, lang })}
                  className={cn(
                    "rounded-full border px-3 py-1 text-sm font-medium",
                    teamScope.selectedTeam === team.name ? "border-blue-200 bg-blue-50 text-blue-700" : "border-border bg-white text-slate-600 hover:bg-slate-50"
                  )}
                >
                  {team.name}
                </Link>
              ))}
            </div>
          )}
        </div>
      )}
      {teamScope.records.length ? <OkrAlignmentMap model={model} period={selectedPeriod} lang={lang} /> :
        <div className="rounded-lg border border-border bg-white px-5 py-16 text-center text-sm text-muted-foreground">
          {lang === "en" ? "No published OKRs in this view for the selected quarter." : "本季度所选范围内暂无已发布的 OKR。"}
        </div>}
    </AppShell>
  );
}


function mapHref({ period, team, lang }: { period: string; team?: string; lang: Lang }) {
  const teamQuery = team ? `&team=${encodeURIComponent(team)}` : "";
  return hrefWithLang(`/map?period=${encodeURIComponent(period)}${teamQuery}`, lang);
}
