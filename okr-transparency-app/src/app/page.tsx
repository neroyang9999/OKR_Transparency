import Workspace from "@lab/Workspace";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createHash } from "node:crypto";
import { directEngineering, isSoftware } from "@lab/team-structure.mjs";
import { myTeams, preferredTeam } from "@/lib/team-organization";
import {opensWorkspace} from "@/lib/quarter-workspace";
import { ActionQuarterPicker } from "./my/quarter-picker";
import Link from "next/link";
import {
  ChevronDown,
  FileText,
  Plus,
  CalendarDays,
  CircleDot,
  Link2
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { previewEnabled } from "@/lib/engineering/preview";
import { openCurrentQuarter } from "@/lib/engineering/landing";
import { TeamReference } from "./team-snapshot";
import { LoginPanel } from "@/components/login-panel";
import { OkrDetailDrawer, OkrDetailLink } from "@/components/okr-detail-drawer";
import { PeriodSwitcher } from "@/components/period-switcher";
import { ProgressNoteCard } from "@/components/progress-note-card";
import { TeamSidebar, type TeamNavItem } from "@/components/team-sidebar";
import { resolveTeamOwner, selectableTeamOwners } from "@/lib/admin/team-owners";
import { teamInitials, teamMark } from "@/lib/team-colors";
import { Badge } from "@/components/ui/badge";
import { ConfidenceBadge, TypeBadge } from "@/components/okr-status";
import { ObjectiveList } from "@/components/objective-list";
import styles from "./objectives.module.css";
import { OkrEditBoard } from "@/components/okr-edit-board";
import { type AdminConfig, type AdminTeam } from "@/lib/admin/config";
import { loadPersonNames } from "@/lib/admin/person-names";
import { getTeamPageAccess } from "@/lib/team-quarters";
import { getTeamEditPolicy } from "@/lib/admin/permissions";
import type { OkrRecord } from "@/lib/okr/types";
import { getOkrQualityStats } from "@/lib/okr/graph-validation";
import { filterDraftByOwner, reconcileDraftProgress } from "@/lib/okr/edit-types";
import { engineeringTargets, referencesMaster } from "@/lib/engineering/team-targets";
import { getAlignmentOptions } from "@/lib/okr/alignment-candidates";
import { readDraft, readPeriodSnapshot, readStoredDraft, recordRevision } from "@/lib/okr/drafts";
import { memberLinks } from "@/lib/okr/member-links";
import { MemberName } from "@/components/member-name";
import { memberScopedRecords, ownerScopeForTeam, ownerScopeForUser, teamScopedRecords } from "@/lib/okr/owner-scope";
import { readProgressNotesInPeriod, type ProgressNote } from "@/lib/okr/progress-notes";
import { okrDetailHref } from "@/lib/periods";
import { allowsOkrEdits, allowsProgressUpdates, okrEditsClosedReason, periodsForViewer, progressClosedReason, resolveViewerPeriod } from "@/lib/period-stages";
import { hrefWithLang, t, translateText, type Lang } from "@/lib/i18n";
import { requestLanguage } from "@/lib/request-language";


export default async function HomePage({
  searchParams
}: {
  searchParams: Promise<{ team?: string; period?: string; lang?: string; mode?: string; member?: string; detail?: string; master?: string; refTeam?: string; view?: string }>;
}) {
  const query = await searchParams;
  await openCurrentQuarter(query);
  if (await opensWorkspace(query)) return <Workspace/>;
  const { team, period, lang: rawLang, mode, member, detail, master, refTeam } = query;
  const pageAccess = await getTeamPageAccess(period);
  const { adminConfig, sessionUser, access, quarters } = pageAccess;
  const lang = await requestLanguage(rawLang, adminConfig.settings.defaultLanguage);
  const periods = periodsForViewer(adminConfig, access?.role);
  const selectedPeriod = resolveViewerPeriod(period, adminConfig, access?.role);
  const flat = directEngineering(selectedPeriod);
  const mine = flat && access ? myTeams(adminConfig, access) : [];
  const rememberKey = flat && access && (access.role === "super_admin" || mine.length > 1)
    ? "okr-team-" + createHash("sha256").update(access.email).digest("hex").slice(0, 16) : undefined;
  const previousId = rememberKey ? (await cookies()).get(rememberKey)?.value : undefined;
  const previous = adminConfig.teams.find(t => t.enabled && t.id === previousId)?.name;
  if (flat && access?.role === "super_admin" && !mine.length && !previous && !team && !member && !mode && !detail && query.view !== "team") {
    redirect(hrefWithLang("/teams?period=" + selectedPeriod, lang));
  }
  const selectedTeam = flat && access && (!team || isSoftware(team))
    ? preferredTeam(adminConfig, access, previous) : normalizeTeam(team, adminConfig);
  if (flat && access && isSoftware(team) && selectedTeam) {
    redirect(hrefWithLang(buildOverviewHref({ team: selectedTeam, period: selectedPeriod }), lang));
  }
  const selectedPeriodInfo = periods.find((item) => item.id === selectedPeriod);
  const english = lang === "en";
  const okrEditable = allowsOkrEdits(selectedPeriodInfo?.status);
  const progressReadOnlyNote = allowsProgressUpdates(selectedPeriodInfo?.status) ? undefined : progressClosedReason(selectedPeriodInfo?.status, lang);
  const selectedMember = normalizeMember(member, selectedTeam, adminConfig);
  const selectedTeamOwner = adminConfig.teams.find((item) => item.name === selectedTeam && item.enabled)?.owner ?? selectedTeam;
  const selectedOwnerScope = selectedMember
    ? ownerScopeForUser(selectedMember)
    : ownerScopeForTeam(adminConfig, selectedTeam) ?? { owner: selectedTeamOwner, aliases: [selectedTeamOwner], objectiveScope: "team" as const };
  const selectedOwner = selectedOwnerScope.owner;
  const selectedOwnerAliases = selectedOwnerScope.aliases;

  if (!access) {
    return (
      <AppShell active="overview" hideNavigation>
        <LoginPanel variant={sessionUser ? "denied" : "login"} email={sessionUser?.email} />
      </AppShell>
    );
  }

  const [periodSnapshot, rawNotes, names] = await Promise.all([
    readPeriodSnapshot(selectedPeriod),
    adminConfig.settings.allowProgressNotes ? readProgressNotesInPeriod(selectedPeriod, { config: adminConfig }) : Promise.resolve([]),
    loadPersonNames(adminConfig)
  ]);
  const teamNav = buildTeamNav(adminConfig, names, lang);
  const progressNotes = rawNotes.map(note => ({ ...note, updatedBy: names.owner(note.updatedBy)[lang] }));
  const ownerAccount = selectedMember ?? resolveTeamOwner(adminConfig.users, { name: selectedTeam, owner: selectedTeamOwner });
  const displayOwner = ownerAccount ? names.user(ownerAccount) : names.owner(selectedOwner);
  const title = selectedMember
    ? (lang === "zh" ? displayOwner.zh + " 的个人 OKR" : displayOwner.en + " · Personal OKRs")
    : selectedTeam + " OKR";
  const editPolicy = getTeamEditPolicy(adminConfig, selectedTeam, access);
  const canEditScope = member
    ? selectedMember && (editPolicy.canPublish || selectedMember.email.toLowerCase() === access.email.toLowerCase())
    : editPolicy.canPublish || periodSnapshot.records.some(row => row.team === selectedTeam && row.kr &&
        row.objective_scope !== "member" && access.ownerAliases.some(alias => alias.trim().toLowerCase() === row.owner.trim().toLowerCase()));
  const canEdit = editPolicy.canEdit && !!canEditScope && (!period || period === selectedPeriod) && (!team || team === selectedTeam);
  const baseDraft = mode === "edit" && canEdit && okrEditable ? await readDraft(selectedTeam, selectedPeriod) : null;
  // Asked for the editor on a period that takes no OKR changes: show why rather than an editor whose saves fail.
  const editClosedReason = mode === "edit" && canEdit && !okrEditable ? okrEditsClosedReason(selectedPeriodInfo?.status, lang) : "";
  const periodRecords = periodSnapshot.records;
  const targets = (baseDraft && !selectedMember) || referencesMaster(periodRecords)
    ? await engineeringTargets(selectedPeriod) : [];
  const alignmentRecords = [...periodRecords, ...targets];
  const prepared = baseDraft ? reconcileDraftProgress(
    filterDraftByOwner(baseDraft, selectedOwnerAliases, selectedOwner, selectedOwnerScope), periodRecords
  ) : null;
  const draft = prepared?.draft;
  const memberHref = memberLinks(adminConfig, selectedPeriod, lang);
  const ownerLabels = Object.fromEntries(alignmentRecords.map((record) => [record.okr_id, names.record(record)[lang]]));
  const teamRecords = periodRecords.filter((record) => record.team === selectedTeam);
  const selectedRecords = selectedMember
    ? memberScopedRecords(teamRecords, selectedMember.email)
    : teamScopedRecords(teamRecords);
  const qualityStats = getOkrQualityStats(selectedRecords);
  const recordById = new Map(periodRecords.map((record) => [record.okr_id, record]));
  const detailRecord = detail ? recordById.get(detail) : undefined;
  const rootObjectives = selectedMember
    ? selectedRecords.filter(record => !record.kr)
    : selectedRecords.filter((record) => {
        const parent = record.parent_id ? recordById.get(record.parent_id) : null;
        return !parent || parent.team !== selectedTeam;
      });
  const alignmentOptions = getAlignmentOptions(alignmentRecords, selectedTeam, adminConfig, selectedMember ? "member" : "team")
    .map(option => ({
      ...option,
      period: selectedPeriod.replace("-", " ").toUpperCase(),
      owner: ownerLabels[option.id] ?? option.owner,
      ownerNames: names.owner(option.owner)
    }));
  const detailHref = (okrId: string) => hrefWithLang(
    buildOverviewHref({
      team: selectedTeam,
      period: selectedPeriod,
      member: selectedMember?.email,
      detail: okrId
    }),
    lang
  );

  const rootIds = new Set(rootObjectives.map(record => record.okr_id));
  const krCount = selectedRecords.filter(record => record.kr && record.parent_id && rootIds.has(record.parent_id)).length;
  const editHref = adminConfig.settings.showEditLinks && canEdit && okrEditable
    ? hrefWithLang(buildOverviewHref({team: selectedTeam, period: selectedPeriod, member: selectedMember?.email, mode: "edit"}), lang)
    : undefined;
  const emptyDraft = !rootObjectives.length && !draft && editHref
    ? await readStoredDraft(selectedTeam, selectedPeriod, adminConfig) : null;
  const hasDraft = !!emptyDraft && filterDraftByOwner(emptyDraft, selectedOwnerAliases, selectedOwner, selectedOwnerScope)
    .objectives.some(objective => objective.status === "draft");
  const mark = teamMark(selectedTeam, selectedPeriod, adminConfig.teams.find(t => t.name === selectedTeam)?.color);
  const heading = (
    <>
      <div className={styles.identity}>
        <span aria-hidden style={{ background: selectedMember ? undefined : mark.color }}>
          {selectedMember ? teamInitials(displayOwner[lang]) : mark.initials}
        </span>
        <div className="min-w-0">
          <h1 title={title}>{title}</h1>
          <div className={styles.meta}>
            {selectedMember && <span>{selectedTeam} · </span>}
            {(!quarters || selectedMember) && <>{selectedPeriodInfo?.shortLabel ?? selectedPeriod} · </>}{rootObjectives.length} {english ? "objectives" : "个目标"} · {krCount} {english ? "KRs" : "条 KR"}
            {previewEnabled() && !mode && !selectedMember && !detail && (
              <TeamReference team={selectedTeam} lang={lang} master={master} requested={refTeam}
                returnHref={hrefWithLang(buildOverviewHref({team:selectedTeam, period:selectedPeriod}), lang)}/>
            )}
          </div>
        </div>
      </div>
      {quarters && !selectedMember ? <ActionQuarterPicker path="/" selected={selectedPeriod} periods={quarters} team={selectedTeam} lang={lang}/> : <>
      {periods.length <= 2 && (
        <div className={styles.periodTabs}>
          <PeriodSwitcher selectedPeriod={selectedPeriod} selectedTeam={selectedTeam} selectedMemberEmail={selectedMember?.email} lang={lang} periodsOverride={periods} />
        </div>
      )}
      <div className={periods.length <= 2 ? styles.periodMenu : undefined}>
        <PeriodSwitcher compact selectedPeriod={selectedPeriod} selectedTeam={selectedTeam} selectedMemberEmail={selectedMember?.email} lang={lang} periodsOverride={periods} />
      </div>
      </>}
      {editHref && rootObjectives.length > 0 && (
        <Link href={editHref}
          prefetch={false} className="inline-flex h-9 items-center rounded-md bg-blue-600 px-3 text-sm font-medium text-white hover:bg-blue-700">
          {t(lang, "editOkrs")}
        </Link>
      )}
    </>
  );
  return (
    <AppShell active="overview" teamScope={{team:selectedTeam,period:selectedPeriod}}>
      <div className="grid gap-4 lg:grid-cols-[clamp(270px,20%,308px)_minmax(0,1fr)] lg:gap-5">
        <TeamSidebar key={selectedPeriod} items={teamNav} selectedTeam={selectedTeam} selectedMemberEmail={selectedMember?.email}
          lang={lang} period={selectedPeriod} mine={mine} rememberKey={rememberKey}
          teamId={adminConfig.teams.find(t => t.name === selectedTeam)?.id}/>

        <section className="min-w-0">
          {draft ? (
            <OkrEditBoard
              key={JSON.stringify([selectedTeam, selectedPeriod, selectedMember?.email, lang, draft.updatedAt])}
              initialDraft={draft}
              previousProgress={prepared?.differences}
              unresolved={prepared?.unresolved}
              published={selectedRecords}
              revisions={Object.fromEntries(selectedRecords.map(row => [row.okr_id,recordRevision(row)]))}
              pendingRemoval={baseDraft?.removedIds?.filter(id => selectedRecords.some(row => row.okr_id === id))}
              lang={lang}
              alignmentOptions={alignmentOptions}
              teamOwner={selectedOwner}
              displayOwner={displayOwner[lang]}
              policy={editPolicy}
              ownerEmail={selectedMember?.email}
              title={title}
              periods={periods}
            />
          ) : (
            <>
          {editClosedReason && (
            <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">{editClosedReason}</div>
          )}

          <ObjectiveList key={selectedPeriod + title} heading={heading} english={english} empty={!rootObjectives.length}>
              {!rootObjectives.length && <EmptyTeam lang={lang} personal={!!selectedMember} editHref={editHref}
                archived={selectedPeriodInfo?.status === "locked"} hasDraft={hasDraft}/>}
              {rootObjectives.map((objective, index) => (
                <ObjectiveBlock
                  key={objective.okr_id}
                  index={index}
                  objective={objective}
                  records={selectedRecords}
                  alignmentRecords={alignmentRecords}
                  selectedPeriod={selectedPeriod}
                  progressNotes={progressNotes}
                  showProgressNotes={adminConfig.settings.allowProgressNotes}
                  progressReadOnlyNote={progressReadOnlyNote}
                  detailHref={detailHref}
                  displayOwner={displayOwner[lang]}
                  ownerLabels={ownerLabels}
                  memberHref={memberHref}
                  lang={lang}
                />
              ))}
          </ObjectiveList>
          {(qualityStats.missingOwnerCount > 0 || (adminConfig.settings.allowProgressNotes && qualityStats.staleCount > 0)) && (
            <div className="mt-5 flex flex-wrap items-center gap-2 text-sm text-amber-800">
              <span className="rounded-md bg-amber-50 px-2 py-1 font-medium">{lang === "en" ? "Data quality attention" : "数据质量待处理"}</span>
              <span className="ml-2">
                {lang === "en"
                  ? [
                      qualityStats.missingOwnerCount > 0 ? `${qualityStats.missingOwnerCount} KRs missing an owner` : "",
                      adminConfig.settings.allowProgressNotes && qualityStats.staleCount > 0 ? `${qualityStats.staleCount} stale` : ""
                    ].filter(Boolean).join(", ") + "."
                  : [
                      qualityStats.missingOwnerCount > 0 ? `${qualityStats.missingOwnerCount} 个 KR 缺少负责人` : "",
                      adminConfig.settings.allowProgressNotes && qualityStats.staleCount > 0 ? `${qualityStats.staleCount} 个超过 14 天未更新` : ""
                    ].filter(Boolean).join("，") + "。"}
              </span>
            </div>
          )}
          <OkrDetailDrawer
            records={periodRecords}
            ownerLabels={ownerLabels}
            progressNotes={progressNotes}
            showProgressNotes={adminConfig.settings.allowProgressNotes}
            progressReadOnlyNote={progressReadOnlyNote}
            selectedPeriod={selectedPeriod}
            selectedDetailId={detail}
            ownerHref={detailRecord ? memberHref(detailRecord) : undefined}
            lang={lang}
          />
            </>
          )}
        </section>
      </div>
    </AppShell>
  );
}

function ObjectiveBlock({
  index,
  objective,
  records,
  alignmentRecords,
  selectedPeriod,
  progressNotes,
  showProgressNotes,
  progressReadOnlyNote,
  detailHref,
  displayOwner,
  ownerLabels,
  memberHref,
  lang
}: {
  index: number;
  objective: OkrRecord;
  records: OkrRecord[];
  alignmentRecords: OkrRecord[];
  selectedPeriod: string;
  progressNotes: ProgressNote[];
  showProgressNotes: boolean;
  progressReadOnlyNote?: string;
  detailHref: (okrId: string) => string;
  displayOwner: string;
  ownerLabels: Record<string, string>;
  memberHref: ReturnType<typeof memberLinks>;
  lang: Lang;
}) {
  const children = records.filter((record) => record.parent_id === objective.okr_id);
  const alignmentChain = buildAlignmentChain(objective, alignmentRecords);
  const objectiveProgressNotes = progressNotes.filter((note) =>
    note.team === objective.team &&
    note.periodId === selectedPeriod &&
    note.objectiveId === objective.okr_id
  );

  return (
    <details open className={styles.group}>
      <summary>
        <span className={styles.number}>O{index + 1}</span>
        <span className={styles.meta}>
          <MemberName href={memberHref(objective)}>{ownerLabels[objective.okr_id] || displayOwner}</MemberName>
          <TypeBadge value={objective.type}/>
          <ConfidenceBadge value={objective.confidence}/>
          <ChevronDown size={16} className="ml-auto"/>
        </span>
        <OkrDetailLink href={detailHref(objective.okr_id)} className={styles.title}>
          {t(lang, "targetPrefix")}{translateText(objective.objective, lang, objective.localized?.objective)}
        </OkrDetailLink>
        <Completion record={objective} lang={lang}/>
      </summary>
      {alignmentChain.length > 0 && <AlignmentPill chain={alignmentChain} ownerLabels={ownerLabels} memberHref={memberHref} lang={lang} />}
      {children.filter(record => record.kr).map(kr => (
        <div key={kr.okr_id} className={styles.kr}>
          <CircleDot size={15} aria-hidden/>
          <span>
            <OkrDetailLink href={detailHref(kr.okr_id)} className={styles.krTitle}>
              {translateText(kr.kr, lang, kr.localized?.kr)}
            </OkrDetailLink>
            {ownerLabels[kr.okr_id] && ownerLabels[kr.okr_id] !== ownerLabels[objective.okr_id] &&
              <small className="relative ml-2 font-normal text-slate-500"><MemberName href={memberHref(kr)}>{ownerLabels[kr.okr_id]}</MemberName></small>}
          </span>
          <Completion record={kr} lang={lang}/>
        </div>
      ))}
      {showProgressNotes && (
        <details className={styles.notes}>
          <summary>
            <CalendarDays size={15}/>{lang === "zh" ? "每周进展" : "Weekly progress"}
            <span>{objectiveProgressNotes.length}</span><ChevronDown size={14}/>
          </summary>
          <ProgressNoteCard
            team={objective.team}
            periodId={selectedPeriod}
            objectiveId={objective.okr_id}
            progressNotes={objectiveProgressNotes}
            fallbackNote={objective.risks
              ? translateText(objective.risks, lang, objective.localized?.risks)
              : objective.decisions_needed
                ? translateText(objective.decisions_needed, lang, objective.localized?.decisionsNeeded)
                : t(lang, "noHighRisk")}
            defaultStatus={objective.confidence}
            fullHistoryHref={okrDetailHref(objective.okr_id, selectedPeriod, lang)}
            readOnlyNote={progressReadOnlyNote}
            lang={lang}
          />
        </details>
      )}
    </details>
  );
}

function Completion({record, lang}: {record: OkrRecord; lang: Lang}) {
  const value = record.score === null ? null : Math.round(record.score * 100);
  const label = value === null ? (lang === "zh" ? "未填" : "Not set") : value + "%";
  const tone = record.confidence === "Green" ? "green" : record.confidence === "Red" ? "red" : "yellow";
  return <>
    <span className={styles.track} aria-hidden>
      {value !== null && <span style={{width: Math.min(100, value) + "%"}}/>}
    </span>
    {record.kr
      ? <Badge className={styles.percent} title={record.confidence} tone={value === null ? "gray" : tone}>{label}</Badge>
      : <strong className={styles.percent}>{label}</strong>}
  </>;
}

function AlignmentPill({ chain, ownerLabels, memberHref, lang }: { chain: OkrRecord[]; ownerLabels: Record<string, string>; memberHref: ReturnType<typeof memberLinks>; lang: Lang }) {
  const primary = chain[0];
  const primaryKind = primary.kr ? "KR" : "O";

  return (
    <span className="group relative mt-2 inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-full bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700">
      <Link2 className="h-3.5 w-3.5 shrink-0" />
      <span>{lang === "en" ? "Aligned to" : "对齐"}</span>
      <span>{primary.team}</span>
      <span className="text-blue-300">/</span>
      <MemberName href={memberHref(primary)}>{ownerLabels[primary.okr_id]}</MemberName>
      <span className="rounded bg-white px-1">{primaryKind}</span>
      <span className="max-w-[min(360px,80vw)] truncate">{translateText(primary.kr || primary.objective, lang, primary.kr ? primary.localized?.kr : primary.localized?.objective)}</span>
      {chain.slice(1).map((record) => {
        const kind = record.kr ? "KR" : "O";
        return (
          <span key={record.okr_id} className="inline-flex min-w-0 items-center gap-1.5">
            <span className="text-blue-300">→</span>
            <span>{record.team}</span>
            <span className="text-blue-300">/</span>
            <MemberName href={memberHref(record)}>{ownerLabels[record.okr_id]}</MemberName>
            <span className="rounded bg-white px-1">{kind}</span>
            <span className="max-w-[260px] truncate">{translateText(record.kr || record.objective, lang, record.kr ? record.localized?.kr : record.localized?.objective)}</span>
          </span>
        );
      })}
      <span className="pointer-events-none absolute left-4 top-full z-40 hidden w-[min(520px,80vw)] rounded-lg border border-border bg-white p-4 text-left text-slate-700 shadow-xl group-hover:block">
        <span className="block text-xs font-semibold uppercase tracking-wide text-blue-500">
          {lang === "en" ? "Alignment Path" : "对齐路径"}
        </span>
        <span className="mt-3 block space-y-3">
          {chain.map((record, index) => {
            const progress = record.score === null ? null : Math.round(record.score * 100);
            const kind = record.kr ? "KR" : "O";
            const parent = record.kr && record.parent_id ? chain.find((item) => item.okr_id === record.parent_id) : null;
            return (
              <span key={record.okr_id} className="block rounded-md bg-slate-50 px-3 py-2">
                <span className="flex items-center justify-between gap-3">
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-slate-950">
                      {index + 1}. {record.team} / {ownerLabels[record.okr_id]}
                    </span>
                    <span className="mt-1 block text-xs text-slate-500">{record.okr_id} · {kind}</span>
                  </span>
                  <ConfidenceBadge value={record.confidence} />
                </span>
                <span className="mt-2 block text-sm font-semibold leading-6 text-slate-900">{translateText(record.kr || record.objective, lang, record.kr ? record.localized?.kr : record.localized?.objective)}</span>
                {parent && (
                  <span className="mt-2 block text-xs leading-5 text-slate-500">
                    {lang === "en" ? "Parent Objective" : "所属 Objective"}：{translateText(parent.objective, lang, parent.localized?.objective)}
                  </span>
                )}
                <span className="mt-2 block text-xs text-slate-500">
                  {lang === "en" ? "Progress" : "进度"}：{progress === null ? "N/A" : `${progress}%`}
                </span>
              </span>
            );
          })}
        </span>
      </span>
    </span>
  );
}

function buildAlignmentChain(objective: OkrRecord, records: OkrRecord[]) {
  const recordById = new Map(records.map((record) => [record.okr_id, record]));
  const chain: OkrRecord[] = [];
  const visited = new Set<string>();
  let currentId = objective.aligned_to_id;

  while (currentId && !visited.has(currentId)) {
    visited.add(currentId);
    const current = recordById.get(currentId);
    if (!current) break;

    chain.push(current);
    if (!current.kr) {
      currentId = current.aligned_to_id;
      continue;
    }

    const parentObjective = current.parent_id ? recordById.get(current.parent_id) : null;
    currentId = parentObjective?.aligned_to_id ?? "";
  }

  return chain;
}

function EmptyTeam({ lang, personal, editHref, archived, hasDraft }: {
  lang: Lang; personal: boolean; editHref?: string; archived: boolean; hasDraft: boolean;
}) {
  const en = lang === "en";
  const kind = personal ? (en ? "personal" : "个人") : (en ? "team" : "团队");
  const title = archived ? (en ? "No OKR history for this quarter" : "本季度暂无 OKR 历史记录")
    : hasDraft ? (en ? "Draft saved, pending publication" : "草稿已保存，尚未发布")
    : editHref ? (en ? `No ${kind} OKRs set for this quarter` : `本季度尚未制定${kind} OKR`)
    : en ? `No ${kind} OKRs published for this quarter` : `本季度尚未发布${kind} OKR`;
  return (
    <div className="flex flex-col items-center rounded-lg border border-border bg-white px-5 py-16 text-center shadow-subtle">
      <span className="mb-4 rounded-full bg-blue-50 p-3 text-blue-600"><FileText size={24}/></span>
      <h2 className="text-base font-semibold text-slate-800">{title}</h2>
      {editHref && <Link href={editHref} prefetch={false} className="mt-5 inline-flex h-9 items-center gap-1.5 rounded-md bg-blue-600 px-4 text-sm font-medium text-white hover:bg-blue-700">
        {!hasDraft && <Plus size={16}/>}
        {hasDraft ? (en ? "Continue editing" : "继续编辑草稿") : en ? `Create ${kind} OKRs` : `开始制定${kind} OKR`}
      </Link>}
    </div>
  );
}

function normalizeTeam(team: string | undefined, config: AdminConfig) {
  const enabledTeams = config.teams.filter((item) => item.enabled);
  const allowed = new Set(enabledTeams.map((item) => item.name));
  return team && allowed.has(team) ? team : config.defaultTeam;
}

function normalizeMember(member: string | undefined, team: string, config: AdminConfig) {
  const email = (member ?? "").trim().toLowerCase();
  if (!email) return null;
  return config.users.find((user) =>
    user.enabled &&
    user.email.toLowerCase() === email &&
    user.teams.includes(team)
  ) ?? null;
}

function buildOverviewHref({
  team,
  period,
  member,
  detail,
  mode
}: {
  team: string;
  period: string;
  member?: string;
  detail?: string;
  mode?: string;
}) {
  const params = new URLSearchParams({
    team,
    period
  });
  if (detail) params.set("detail", detail);
  if (member) params.set("member", member);
  if (mode) params.set("mode", mode);
  return `/?${params.toString()}`;
}

function buildTeamNav(config: AdminConfig, names: Awaited<ReturnType<typeof loadPersonNames>>, lang: Lang): TeamNavItem[] {
  const enabledTeams = config.teams.filter((team) => team.enabled);
  const users = selectableTeamOwners(config.users);

  function teamItem(team: AdminTeam) {
    const owner = resolveTeamOwner(config.users, team);
    const members = users
      .filter(user => user.teams.includes(team.name) && user.email !== owner?.email && !(user.leaderTeams ?? []).includes(team.name))
      .map((user) => ({ email: user.email, displayName: names.user(user), role: user.role }))
      .sort((left, right) => left.displayName[lang].localeCompare(right.displayName[lang], lang));
    return {
      name: team.name,
      owner: owner ? { email: owner.email, displayName: names.user(owner) } : null,
      ownerIsMember: owner?.teams.includes(team.name),
      color: team.color,
      members
    };
  }

  return enabledTeams
    .filter((team) => !team.parentTeam)
    .map((team) => ({
      ...teamItem(team),
      children: enabledTeams.filter((child) => child.parentTeam === team.name).map(teamItem)
    }));
}
