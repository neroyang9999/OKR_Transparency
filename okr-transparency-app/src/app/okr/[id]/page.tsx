import {opensWorkspace} from "@/lib/quarter-workspace";
import Link from "next/link";
import { MemberName } from "@/components/member-name";
import { memberLinks } from "@/lib/okr/member-links";
import { redirect } from "next/navigation";
import { ArrowLeft, CalendarDays } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { engineeringTargets } from "@/lib/engineering/team-targets";
import { quarterHref } from "@/app/engineering/model";
import { previewEnabled } from "@/lib/engineering/preview";
import { LoginPanel } from "@/components/login-panel";
import { ConfidenceBadge, Score, TypeBadge } from "@/components/okr-status";
import { Badge } from "@/components/ui/badge";
import { getTeamPageAccess } from "@/lib/team-quarters";
import { visibleQuarterRecords } from "@/lib/team-organization";
import { loadPersonNames } from "@/lib/admin/person-names";
import { hrefWithLang, t, translateText, type Lang } from "@/lib/i18n";
import { requestLanguage } from "@/lib/request-language";
import { getPopulatedOkrDetailFields } from "@/lib/okr/detail-fields";
import { readPeriodRecords } from "@/lib/okr/drafts";
import { readProgressNotesForObjective, type ProgressNote } from "@/lib/okr/progress-notes";
import type { ConfidenceLevel, LocalizedText } from "@/lib/okr/types";
import { okrDetailHref } from "@/lib/periods";
import { periodsForViewer, resolveViewerPeriod } from "@/lib/period-stages";

export default async function OkrDetailPage({
  params,
  searchParams
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ lang?: string; period?: string }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  if(query.period && await opensWorkspace(query)) redirect("/?"+new URLSearchParams({period:query.period,detail:id,...(query.lang?{lang:query.lang}:{})}))
  const pageAccess = await getTeamPageAccess(query.period);
  const lang = await requestLanguage(query.lang, pageAccess.adminConfig.settings.defaultLanguage);
  if (!pageAccess.access) {
    return (
      <AppShell active="teams" hideNavigation>
        <LoginPanel variant={pageAccess.sessionUser ? "denied" : "login"} email={pageAccess.sessionUser?.email} />
      </AppShell>
    );
  }

  const { adminConfig } = pageAccess;
  const okrId = decodeURIComponent(id);
  const viewerPeriods = periodsForViewer(adminConfig, pageAccess.access.role);
  const period = resolveViewerPeriod(query.period, adminConfig, pageAccess.access.role);
  if (okrId.startsWith(`ENG-${period}-`) && (await engineeringTargets(period, false)).some(row => row.okr_id === okrId)) {
    redirect(quarterHref(period));
  }
  const records = visibleQuarterRecords(period, await readPeriodRecords(period) ?? []);
  const record = records.find((item) => item.okr_id === okrId);

  if (!record) {
    // Links shared before they carried a period have none, and stop resolving
    // once the default period moves on; send them to the period that has the OKR.
    if (!query.period) {
      for (const candidate of viewerPeriods.filter((item) => item.id !== period)) {
        if (visibleQuarterRecords(candidate.id, await readPeriodRecords(candidate.id) ?? []).some(item => item.okr_id === okrId)) {
          redirect(okrDetailHref(okrId, candidate.id, lang));
        }
      }
    }
    redirect(hrefWithLang(`/teams?period=${encodeURIComponent(period)}`, lang));
  }

  const parent = record.parent_id ? records.find((item) => item.okr_id === record.parent_id) : null;
  const children = records.filter((item) => item.parent_id === record.okr_id);
  const showProgressNotes = adminConfig.settings.allowProgressNotes;
  const [progressNotes, names] = await Promise.all([
    showProgressNotes ? readProgressNotesForObjective(record.team, period, record.okr_id) : [],
    loadPersonNames(adminConfig)
  ]);
  const owner = names.record(record);
  const ownerHref = memberLinks(adminConfig, period, lang)(record);
  const title = record.kr || record.objective;
  const populatedDetailFields = getPopulatedOkrDetailFields(record);
  const fromEngineering = previewEnabled() && period === "2027-q1" && record.team === "Engineering";

  return (
    <AppShell active={fromEngineering ? "engineering" : "teams"} teamScope={{ team: record.team, period }}>
      <div className="mb-4">
        <Link
          href={hrefWithLang(fromEngineering ? `/engineering?period=${period}` : `/?team=${encodeURIComponent(record.team)}&period=${encodeURIComponent(period)}`, lang)}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-blue-700"
        >
          <ArrowLeft className="h-4 w-4" />
          {fromEngineering ? (lang === "en" ? "Back to engineering" : "返回工程总表") : lang === "en" ? "Back to team overview" : "返回团队概览"}
        </Link>
      </div>

      <section className="rounded-lg border border-border bg-white p-5 shadow-subtle">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="blue">{record.kr ? "KR" : "Objective"}</Badge>
          <Badge tone="gray">{record.team}</Badge>
          <TypeBadge value={record.type} />
          <ConfidenceBadge value={record.confidence} />
        </div>
        <h1 className="mt-4 text-2xl font-semibold leading-9 text-slate-950">{translateText(title, lang, record.kr ? record.localized?.kr : record.localized?.objective)}</h1>
        {fromEngineering && record.kr && <div className="mt-3 flex flex-wrap gap-4 text-sm">
          <Link className="text-blue-700" prefetch={false} href={hrefWithLang(`/engineering?period=${period}&tab=monthly&detail=${encodeURIComponent(record.okr_id.slice(4))}`, lang)}>
            {lang === "en" ? "View monthly records" : "查看逐月记录"}
          </Link>
        </div>}
        <div className="mt-4 grid gap-3 text-sm text-slate-600 md:grid-cols-4">
          <Field label={t(lang, "owner")} value={<span title={lang === "zh" ? owner.en : owner.zh}><MemberName href={ownerHref}>{owner[lang]}</MemberName></span>} />
          <Field label={fromEngineering ? "完成度（模拟）" : t(lang, "score")} value={fromEngineering
            ? (record.score === null ? "待填" : Number((record.score * 100).toFixed(1)) + "%")
            : <Score value={record.score} />} />
          <Field label={t(lang, "updated")} value={record.last_update || t(lang, "notUpdated")} />
          <Field label={lang === "en" ? "OKR ID" : "OKR ID"} value={record.okr_id} />
        </div>
        {parent && (
          <div className="mt-4 rounded-md border border-border bg-slate-50 px-3 py-2 text-sm text-slate-600">
            <span className="font-medium text-slate-900">{t(lang, "parent")}：</span>
            <Link href={okrDetailHref(parent.okr_id, period, lang)} className="hover:text-blue-700">
              {translateText(parent.kr || parent.objective, lang, parent.kr ? parent.localized?.kr : parent.localized?.objective)}
            </Link>
          </div>
        )}
      </section>

      <div className={`mt-5 grid gap-5 ${populatedDetailFields.length > 0 ? "xl:grid-cols-[1fr_360px]" : ""}`}>
        <section className="space-y-5">
          {showProgressNotes && (
            <DetailSection title={lang === "en" ? "Weekly Progress History" : "周进展完整历史"}>
              {progressNotes.length === 0 ? (
                <div className="rounded-md border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                  {lang === "en" ? "No weekly progress records yet." : "还没有周进展记录。"}
                </div>
              ) : (
                <WeeklyHistory notes={progressNotes} lang={lang} authorName={(raw) => names.owner(raw)[lang]} />
              )}
            </DetailSection>
          )}

          {children.length > 0 && (
            <DetailSection title={record.kr ? (lang === "en" ? "Linked Items" : "关联项") : "KR"}>
              <div className="divide-y divide-border rounded-md border border-border">
                {children.map((child, index) => (
                  <Link
                    key={child.okr_id}
                    href={okrDetailHref(child.okr_id, period, lang)}
                    className="block p-3 hover:bg-slate-50"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="blue">KR {index + 1}</Badge>
                      <ConfidenceBadge value={child.confidence} />
                      <span className="text-xs text-muted-foreground">{t(lang, "score")} <Score value={child.score} /></span>
                    </div>
                    <div className="mt-2 text-sm font-semibold leading-5 text-slate-900">
                      {translateText(child.kr || child.objective, lang, child.kr ? child.localized?.kr : child.localized?.objective)}
                    </div>
                  </Link>
                ))}
              </div>
            </DetailSection>
          )}
        </section>

        {populatedDetailFields.length > 0 && (
          <aside className="space-y-5">
            <DetailSection title={lang === "en" ? "Current Fields" : "当前字段"}>
              <div className="space-y-3 text-sm">
                {populatedDetailFields.includes("baseline") && <SideField label={t(lang, "baseline")} value={record.baseline} lang={lang} />}
                {populatedDetailFields.includes("target") && <SideField label={t(lang, "target")} value={record.target} lang={lang} />}
                {populatedDetailFields.includes("actual") && <SideField label={t(lang, "actual")} value={record.actual} lang={lang} />}
                {populatedDetailFields.includes("dependencies") && <SideField label={t(lang, "dependencies")} value={record.dependencies} lang={lang} />}
                {populatedDetailFields.includes("risks") && <SideField label={t(lang, "risks")} value={record.risks} lang={lang} localized={record.localized?.risks} />}
                {populatedDetailFields.includes("decisions_needed") && <SideField label={t(lang, "decisionsNeeded")} value={record.decisions_needed} lang={lang} localized={record.localized?.decisionsNeeded} />}
              </div>
            </DetailSection>
          </aside>
        )}
      </div>
    </AppShell>
  );
}

function WeeklyHistory({ notes, lang, authorName }: { notes: ProgressNote[]; lang: Lang; authorName: (raw: string) => string }) {
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 rounded-md border border-border bg-slate-50 px-3 py-2">
        <CalendarDays className="h-4 w-4 text-blue-500" />
        <span className="text-sm font-medium text-slate-700">{lang === "en" ? "Status trend" : "状态趋势"}</span>
        <div className="flex items-center gap-1">
          {[...notes].reverse().map((note) => (
            <span
              key={note.weekStart}
              title={`${note.weekStart} ${statusLabel(note.status, lang)}`}
              className={statusDotClass(note.status)}
            />
          ))}
        </div>
      </div>

      {notes.map((note) => (
        <article key={note.weekStart} className="rounded-md border border-border bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm font-semibold text-slate-950">
              {lang === "en" ? "Week of" : "周起始"} {note.weekStart}
            </div>
            <StatusPill status={note.status} lang={lang} />
          </div>
          <p className="mt-3 text-sm leading-6 text-slate-700">{note.summary}</p>
          <div className="mt-3 grid gap-3 text-sm md:grid-cols-2">
            {note.risks && <SideField label={lang === "en" ? "Risks / blockers" : "风险 / Blocker"} value={note.risks} lang={lang} />}
            {note.nextSteps && <SideField label={lang === "en" ? "Next steps" : "下周计划"} value={note.nextSteps} lang={lang} />}
          </div>
          <div className="mt-3 text-xs text-muted-foreground">
            {authorName(note.updatedBy)} · {note.updatedAt.slice(0, 10)}
          </div>
        </article>
      ))}
    </div>
  );
}

function DetailSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-border bg-white p-5 shadow-subtle">
      <h2 className="text-base font-semibold text-slate-950">{title}</h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 font-medium text-slate-900">{value}</div>
    </div>
  );
}

function SideField({ label, value, lang, localized }: { label: string; value: string; lang: Lang; localized?: LocalizedText }) {
  return (
    <div>
      <div className="text-xs font-medium text-muted-foreground">{label}</div>
      <div className="mt-1 leading-5 text-slate-800">{translateText(value, lang, localized) || t(lang, "noneListed")}</div>
    </div>
  );
}

function StatusPill({ status, lang }: { status: ConfidenceLevel; lang: Lang }) {
  return (
    <span className={[
      "inline-flex h-6 items-center rounded-full px-2.5 text-xs font-semibold",
      status === "Green" ? "bg-emerald-50 text-emerald-700" : "",
      status === "Yellow" ? "bg-amber-50 text-amber-700" : "",
      status === "Red" ? "bg-rose-50 text-rose-700" : ""
    ].join(" ")}>
      {statusLabel(status, lang)}
    </span>
  );
}

function statusDotClass(status: ConfidenceLevel) {
  return [
    "h-2.5 w-2.5 rounded-full",
    status === "Green" ? "bg-emerald-400" : "",
    status === "Yellow" ? "bg-amber-400" : "",
    status === "Red" ? "bg-rose-400" : ""
  ].join(" ");
}

function statusLabel(status: ConfidenceLevel, lang: Lang) {
  if (lang === "en") return status;
  if (status === "Green") return "正常";
  if (status === "Red") return "风险";
  return "关注";
}
