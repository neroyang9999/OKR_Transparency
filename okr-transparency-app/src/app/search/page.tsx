import {workspaceEnabled} from "@/lib/quarter-access";
import {HistoricalPicker} from "@/components/quarter-calendar";
import Workspace from "@lab/Workspace";
import {opensWorkspace} from "@/lib/quarter-workspace";
import { AppShell } from "@/components/app-shell";
import { LoginPanel } from "@/components/login-panel";
import { OkrRecordCard } from "@/components/okr-record-card";
import { getTeamPageAccess } from "@/lib/team-quarters";
import { directEngineering, isSoftware } from "@lab/team-structure.mjs";
import { loadPersonNames } from "@/lib/admin/person-names";
import { readPeriodSnapshot } from "@/lib/okr/drafts";
import { toOkrTreeResponse } from "@/lib/okr/store";
import { memberLinks } from "../../lib/okr/member-links";
import { searchOkrs } from "@/lib/okr/search";
import { confidenceLevels, okrTypes, type ConfidenceLevel, type OkrType } from "@/lib/okr/types";
import { t } from "@/lib/i18n";
import { requestLanguage } from "@/lib/request-language";
import { periodsForViewer, periodStageLabel, resolveViewerPeriod } from "@/lib/period-stages";

export default async function SearchPage({
  searchParams
}: {
  searchParams: Promise<{ q?: string; team?: string; confidence?: string; type?: string; lang?: string; period?: string }>;
}) {
  if (await opensWorkspace(await searchParams)) return <Workspace/>;
  const params = { ...await searchParams };
  const pageAccess = await getTeamPageAccess(params.period);
  if (!pageAccess.access) {
    return (
      <AppShell active="search" hideNavigation>
        <LoginPanel variant={pageAccess.sessionUser ? "denied" : "login"} email={pageAccess.sessionUser?.email} />
      </AppShell>
    );
  }

  // While a quarter closes and the next is drafted, both are worth searching.
  const periods = periodsForViewer(pageAccess.adminConfig, pageAccess.access.role);
  const selectedPeriod = resolveViewerPeriod(params.period, pageAccess.adminConfig, pageAccess.access.role);
  if (directEngineering(selectedPeriod) && isSoftware(params.team)) params.team = undefined;
  const [snapshot, names] = await Promise.all([readPeriodSnapshot(selectedPeriod), loadPersonNames(pageAccess.adminConfig)]);
  const data = toOkrTreeResponse(snapshot);
  const lang = await requestLanguage(params.lang, pageAccess.adminConfig.settings.defaultLanguage);
  const memberHref = memberLinks(pageAccess.adminConfig, selectedPeriod, lang);
  const results = searchOkrs(data.records, {
    q: params.q ?? "",
    team: params.team ?? "",
    confidence: confidenceLevels.includes(params.confidence as ConfidenceLevel) ? params.confidence as ConfidenceLevel : "",
    type: okrTypes.includes(params.type as OkrType) ? params.type as OkrType : ""
  }, names);

  return (
    <AppShell active="search" teamScope={{ team: params.team, period: selectedPeriod }}>
      <div className="mb-5">
        <h1 className="text-2xl font-semibold text-slate-950">{t(lang, "searchOkrs")}</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          {t(lang, "searchSubtitle")}
        </p>
      </div>

      <form className="mb-5 grid gap-3 rounded-lg border border-border bg-white p-4 shadow-subtle md:grid-cols-[1fr_180px_160px_160px_160px_auto]">
        <input
          name="q"
          defaultValue={params.q ?? ""}
          placeholder={t(lang, "searchPlaceholder")}
          className="h-10 rounded-md border border-border px-3 text-sm outline-none focus:border-blue-400"
        />
        {workspaceEnabled()?<><input type="hidden" name="period" value={selectedPeriod}/><HistoricalPicker selected={selectedPeriod} path="/search" lang={lang} team={params.team}/></>:<select name="period" defaultValue={selectedPeriod} aria-label={lang === "en" ? "Period" : "周期"} className="h-10 rounded-md border border-border px-3 text-sm">
          {periods.map((period) => (
            <option key={period.id} value={period.id}>
              {period.status === "setting" || period.status === "closing" || period.status === "planned"
                ? `${period.shortLabel} · ${periodStageLabel(period.status, lang)}`
                : period.shortLabel}
            </option>
          ))}
        </select>}
        <select name="team" defaultValue={params.team ?? ""} className="h-10 rounded-md border border-border px-3 text-sm">
          <option value="">{t(lang, "allTeams")}</option>
          {data.stats.teams.map((team) => <option key={team} value={team}>{team}</option>)}
        </select>
        <select name="confidence" defaultValue={params.confidence ?? ""} className="h-10 rounded-md border border-border px-3 text-sm">
          <option value="">{t(lang, "allConfidence")}</option>
          {confidenceLevels.map((level) => <option key={level} value={level}>{level}</option>)}
        </select>
        <select name="type" defaultValue={params.type ?? ""} className="h-10 rounded-md border border-border px-3 text-sm">
          <option value="">{t(lang, "allTypes")}</option>
          {okrTypes.map((type) => <option key={type} value={type}>{type}</option>)}
        </select>
        <button className="h-10 rounded-md bg-slate-950 px-4 text-sm font-medium text-white hover:bg-slate-800">
          {t(lang, "search")}
        </button>
      </form>

      <div className="mb-3 text-sm text-muted-foreground">{results.length} {t(lang, "results")}</div>
      <div className="grid gap-3 xl:grid-cols-2">
        {results.map((record) => <OkrRecordCard key={record.okr_id} record={record} owner={names.record(record)} ownerHref={memberHref(record)} period={selectedPeriod} lang={lang} />)}
      </div>
    </AppShell>
  );
}
