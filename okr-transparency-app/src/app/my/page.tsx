import {workspaceEnabled} from "@/lib/quarter-access";
import {HistoricalPicker} from "@/components/quarter-calendar";
import Workspace from "@lab/Workspace";
import {opensWorkspace} from "@/lib/quarter-workspace";
import Link from "next/link";
import { Fragment } from "react";
import { ArrowDownUp, ArrowRight, ArrowUpRight, ChartNoAxesColumn, ChevronDown, GitBranch, PenLine } from "lucide-react";
import s from "./actions.module.css";
import { MemberRoster } from "./member-roster";
import { previewObjectives } from "@/lib/okr/member-preview";
import { teamColor, teamInitials } from "@/lib/team-colors";
import { AppShell } from "@/components/app-shell";
import { engineeringLive, englishCopy, previewEnabled } from "@/lib/engineering/preview";
import { previewSession } from "@/lib/engineering/session";
import { activePeriod, quarterLabel } from "../engineering/model";
import { EngineeringActions } from "../engineering/my-actions";
import { LoginPanel } from "@/components/login-panel";
import { Badge } from "@/components/ui/badge";
import { loadPersonNames } from "@/lib/admin/person-names";
import { buildActionCenter, teamPublications, type ActionCenterData, type ActionCenterKr, type AlignmentUpdate } from "@/lib/action-center";
import { canPromptForMyKrs } from "@/lib/action-center-entry";
import { getPageAccess } from "@/lib/admin/page-access";
import { getTeamEditPolicy } from "@/lib/admin/permissions";
import { hrefWithLang, normalizeLang, translateText, type Lang } from "@/lib/i18n";
import { readStoredDraft, readPeriodRecords } from "@/lib/okr/drafts";
import { isMemberScopedRecord } from "@/lib/okr/owner-scope";
import { readProgressNotesInPeriod, type ProgressNote } from "@/lib/okr/progress-notes";
import { allowsOkrEdits, allowsProgressUpdates, isOpenPeriod, periodsForViewer, periodStageLabel, sortNewestFirst } from "@/lib/period-stages";
import { okrDetailHref, periodHref, type Period } from "@/lib/periods";

/** One open period's slice of the action center. */
type PeriodSection = {
  period: Period;
  data: ActionCenterData;
  publications: ReturnType<typeof teamPublications>;
  progressNotes: ProgressNote[];
  priorityKrs: ActionCenterKr[];
  updateDueIds: Set<string>;
  attentionIds: Set<string>;
  /** The period takes OKRs and nothing of this person's is in it yet. */
  needsOkrs: boolean;
};

export default async function MyActionsPage({
  searchParams
}: {
  searchParams: Promise<{ lang?: string; period?:string; view?: string; filter?: string; sort?: string }>;
}) {
  if (await opensWorkspace(await searchParams as {period?:string},true)) return <Workspace/>;
  const [query, pageAccess] = await Promise.all([searchParams, getPageAccess()]);
  const lang = normalizeLang(query.lang ?? pageAccess.adminConfig.settings.defaultLanguage);
  if (!pageAccess.access) {
    return (
      <AppShell active="myActions" hideNavigation>
        <LoginPanel variant={pageAccess.sessionUser ? "denied" : "login"} email={pageAccess.sessionUser?.email} />
      </AppShell>
    );
  }

  if (previewEnabled() && query.view === "engineering") {
    const preview = await previewSession();
    return <AppShell active="myActions"><EngineeringActions {...preview} english={lang === "en"}
      data={{...preview.data,...englishCopy(lang === "en")}} /></AppShell>;
  }
  const { adminConfig, access } = pageAccess;
  const viewerPeriods = periodsForViewer(adminConfig, access.role);
  // While one quarter closes and the next is drafted, both have work in them.
  const openPeriods = sortNewestFirst(viewerPeriods.filter((period) => isOpenPeriod(period.status)));
  const periods = query.period ? viewerPeriods.filter(p=>p.id===query.period) :
    openPeriods.length > 0 ? openPeriods : viewerPeriods.filter((period) => period.id === adminConfig.defaultPeriodId);
  const selectedId = periods[0]?.id ?? adminConfig.defaultPeriodId;
  const reviewTeams = adminConfig.teams.filter((team) =>
    team.enabled && getTeamEditPolicy(adminConfig, team.name, access).canPublish
  );
  const showTeams = reviewTeams.length > 0 && query.filter === "teams";
  const names = showTeams ? await loadPersonNames(adminConfig) : null;
  // Member editors exclude team objectives, even for the same owner.
  const editorMember = (item: ActionCenterKr) =>
    !isMemberScopedRecord(item.record) && reviewTeams.some(team => team.name === item.record.team)
      ? undefined : access.email;
  const canPromptForKrs = canPromptForMyKrs(adminConfig, access);
  const draftTeams = adminConfig.teams.filter(team =>
    team.enabled && getTeamEditPolicy(adminConfig, team.name, access).canEdit);
  const sections: PeriodSection[] = await Promise.all(periods.map(async (period) => {
    const okrOpen = allowsOkrEdits(period.status);
    const [records, saved, progressNotes] = await Promise.all([
      readPeriodRecords(period.id, adminConfig),
      okrOpen ? Promise.all(draftTeams.map(team => readStoredDraft(team.name, period.id, adminConfig))) : [],
      adminConfig.settings.allowProgressNotes ? readProgressNotesInPeriod(period.id, { config: adminConfig }) : []
    ]);
    const drafts = saved.flatMap(draft => draft ? [draft] : []);
    const data = buildActionCenter({
      config: adminConfig,
      access,
      periodId: period.id,
      records: records ?? [],
      progressNotes,
      drafts,
      okrOpen,
      progressOpen: allowsProgressUpdates(period.status)
    });
    const attentionIds = new Set(data.attentionKrs.map((item) => item.record.okr_id));
    const updateDueIds = new Set(data.updateDueKrs.map((item) => item.record.okr_id));
    return {
      period,
      data,
      progressNotes,
      publications: showTeams ? teamPublications(adminConfig, access, records ?? [], drafts) : [],
      attentionIds,
      updateDueIds,
      priorityKrs: data.ownedKrs.filter((item) => updateDueIds.has(item.record.okr_id) || attentionIds.has(item.record.okr_id)),
      needsOkrs: okrOpen && canPromptForKrs && data.ownedKrs.length === 0 && !data.pendingReviews.some(item => item.ownerEmail)
    };
  }));

  const copy = copies[lang];
  const total = (count: (section: PeriodSection) => number) => sections.reduce((sum, section) => sum + count(section), 0);
  const followUpCount = total(section => section.priorityKrs.length);
  const ownedCount = total(section => section.data.ownedKrs.length);
  const reviewCount = total((section) => section.data.pendingReviews.length);
  const fillCount = total((section) => section.needsOkrs ? 1 : 0);
  const alignmentUpdates = sections.flatMap((section) => section.data.alignmentUpdates.map((item) => ({ item, period: section.period })));
  const english = lang === "en";
  const colors = new Map(adminConfig.teams.map(team => [team.name, teamColor(team.color)]));
  const name = access.displayName || access.email;
  const multiplePeriods = sections.length > 1;
  // A KR can need both an update and a decision. Only count it once in the inbox.
  const filters = [
    { id: "followup", label: copy.followUp, count: followUpCount },
    { id: "review", label: copy.review, count: reviewCount },
    ...(fillCount ? [{ id: "fill", label: copy.fillBadge, count: fillCount }] : []),
    ...(ownedCount > followUpCount ? [{ id: "owned", label: copy.myKrs, count: ownedCount }] : []),
    ...(reviewTeams.length ? [{ id: "teams", label: english ? "Team publishing" : "团队发布情况", count: null }] : [])
  ];
  const active = filters.find(filter => filter.id === query.filter) ?? filters[0];
  const owned = active.id === "owned";
  const recent = query.sort === "recent";
  const viewHref = (filter: string, byDate: boolean) => {
    const params = new URLSearchParams({period:selectedId});
    if (filter !== "followup") params.set("filter", filter);
    if (byDate) params.set("sort", "recent");
    return hrefWithLang(`/my?${params}`, lang);
  };

  return (
    <AppShell active="myActions" teamScope={{period:selectedId}}>
      <div className={s.desk}>
        <header className={s.header}>
          <span className={s.avatar} aria-hidden>{teamInitials(name)}</span>
          <div className={s.profile}>
            <h1>{english ? "My actions" : "我的行动"}</h1>
            <p>{[name, ...access.teams].join(" · ")}</p>
          </div>
          <div className={s.links}>
            {workspaceEnabled() ? <HistoricalPicker selected={selectedId} lang={lang} path="/my"/> : sections.map(({period}) => <span key={period.id}>
              {period.shortLabel}
              <span className={`okr-stage ${period.status === "active" ? "okr-active" : ""}`}>{periodStageLabel(period.status, lang)}</span>
            </span>)}
            {(engineeringLive() || previewEnabled()) && (
              <Link href={hrefWithLang(`/engineering?period=${activePeriod}&tab=monthly&month=12`, lang)}>
                {english ? "Engineering report" : "工程月报"} · {quarterLabel(activePeriod)}<ArrowUpRight size={15}/>
              </Link>
            )}
          </div>
        </header>
        <details className={s.more}>
          <summary>{english ? "Overview & alignment" : "概览与对齐"}<ChevronDown size={15}/></summary>
          <aside className={s.sidebar}>
            {sections.map(({period, data}) => <QuarterOverview key={period.id} period={period} items={data.ownedKrs} lang={lang}/>)}
            <section className={s.panel}>
              <h2><GitBranch size={18}/>{copy.alignmentUpdates}<small>{alignmentUpdates.length}</small></h2>
              {alignmentUpdates.length === 0 ? <EmptyState text={copy.noAlignment} /> : (
                <div className="divide-y divide-border">
                  {alignmentUpdates.map(({ item, period }) => (
                    <AlignmentRow key={`${period.id}:${item.source.okr_id}`} item={item} period={period} color={colors.get(item.source.team)} showPeriod={multiplePeriods} lang={lang}/>
                  ))}
                </div>
              )}
              {sections.map(({period}) => (
                <Link key={period.id} className={s.map} href={hrefWithLang("/map?period=" + encodeURIComponent(period.id), lang)}>
                  {multiplePeriods && period.shortLabel + " · "}{english ? "Open alignment map" : "查看完整对齐视图"}<ArrowRight size={15}/>
                </Link>
              ))}
            </section>
          </aside>
          {previewEnabled() && <Link className={s.map} href={hrefWithLang("/my?view=engineering", lang)}>
            {english ? "Q1 preview" : "Q1 模拟填报"}<ArrowUpRight size={14}/>
          </Link>}
        </details>

        <section className={s.panel} aria-label={english ? "Tasks" : "我的待办"}>
          <div className={s.toolbar}>
            <nav className={s.filters} aria-label={english ? "Filter tasks" : "筛选待办"}>
              {filters.map(({id, label, count}) => (
                <Link key={id} href={viewHref(id, recent)} prefetch={false} scroll={false}
                  title={id === "followup" ? (english ? "KRs needing an update, risk follow-up or decision" : "需要更新进展、跟进风险或做决策的 KR") : undefined}
                  aria-current={active.id === id ? "page" : undefined}>
                  {label} {count !== null && <span>{count}</span>}
                </Link>
              ))}
            </nav>
            {!showTeams && <Link className={s.sort} href={viewHref(active.id, !recent)} scroll={false}
              title={recent ? (english ? "Sort by priority" : "按优先级排序") : (english ? "Sort by last activity" : "按最近活动排序")}>
              <ArrowDownUp size={15}/>{recent ? copy.lastActivity : english ? "Priority" : "按优先级"}
            </Link>}
          </div>
          {!showTeams && !active.count && <EmptyState text={owned ? copy.noOwnedKrs : active.id === "review" ? copy.noDrafts : copy.noTodo} />}
          {sections.map(section => {
            if (showTeams && names) return (
              <TeamPublicationList key={section.period.id} period={section.period} teams={section.publications}
                names={names} colors={colors} lang={lang} notes={section.progressNotes}/>
            );
            const { period, data, updateDueIds, attentionIds } = section;
            const tasks = (owned ? data.ownedKrs : active.id === "followup" ? section.priorityKrs : [])
              .map(item => ({
                key: "kr-" + item.record.okr_id,
                date: item.lastActivityAt,
                priority: attentionIds.has(item.record.okr_id),
                content: <KrActionRow item={item} period={period} lang={lang} accessEmail={editorMember(item)} recent={recent}
                  color={colors.get(item.record.team)} checkIn={adminConfig.settings.allowProgressNotes}
                  showUpdateDue={updateDueIds.has(item.record.okr_id)} showContext={attentionIds.has(item.record.okr_id)}/>
              }));
            if (section.needsOkrs && active.id === "fill") tasks.unshift({
              key: "fill", date: "", priority: false,
              content: <article className={s.row}>
                <span className={s.avatar}><PenLine size={18}/></span>
                <div><h3>{copy.fillTitle(period.shortLabel)}</h3><p>{copy.fillDescription}</p></div>
                <Link className={s.action} href={hrefWithLang(`/my/setup?period=${encodeURIComponent(period.id)}`, lang)}>{copy.fillAction}</Link>
              </article>
            });
            if (active.id === "review") for (const review of data.pendingReviews) tasks.push({
              key: JSON.stringify(["review", review.team, review.ownerEmail]), date: review.updatedAt, priority: false,
              content: <article className={s.row}>
                <TeamMark name={review.team} color={colors.get(review.team)}/>
                <div>
                  <h3>{review.team} · {review.ownerEmail ? (english ? "My OKRs" : "我的个人 OKR") : (english ? "Team OKRs" : "团队 OKR")}<Badge tone="blue">{copy.reviewBadge}</Badge></h3>
                  <p>{copy.draftObjectives(review.draftObjectiveCount)} · {formatDate(review.updatedAt, lang)}</p>
                </div>
                <Link className={s.action} href={periodHref(period.id, review.team, lang, 'edit', review.ownerEmail)}>{copy.reviewAction}</Link>
              </article>
            });
            if (!tasks.length) return null;
            tasks.sort((a, b) => recent ? b.date.localeCompare(a.date) : Number(b.priority) - Number(a.priority));
            return <section key={period.id}>
              {multiplePeriods && <PeriodGroupHeader period={period} lang={lang} />}
              {tasks.map(task => <Fragment key={task.key}>{task.content}</Fragment>)}
            </section>;
          })}
        </section>
      </div>
    </AppShell>
  );
}

function PublicationBadge({ published, hasDraft, english }: {
  published: boolean; hasDraft: boolean; english: boolean;
}) {
  const label = published ? (english ? "Published" : "已发布")
    : hasDraft ? (english ? "Draft only" : "待发布") : (english ? "Not published" : "未发布");
  return <span className={s.publicationStatus}>
    <Badge tone={published ? "green" : hasDraft ? "yellow" : "gray"}>{label}</Badge>
    {published && hasDraft && <span>{english ? "Draft also saved" : "另有草稿"}</span>}
  </span>;
}

function TeamPublicationList({ teams, period, lang, colors, names, notes }: {
  notes: ProgressNote[];
  teams: ReturnType<typeof teamPublications>;
  period: Period;
  lang: Lang;
  colors: Map<string, string>;
  names: Awaited<ReturnType<typeof loadPersonNames>>;
}) {
  const english = lang === "en";
  return <section className={s.publications}>
    <h2>{period.shortLabel} <small>{english ? "Team OKRs published" : "团队 OKR 已发布"} {teams.filter(team => team.published).length} / {teams.length}</small></h2>
    <p className="px-5 pb-3 text-xs leading-5 text-slate-500">{english
      ? "Published personal OKRs / current active members with complete profiles, including leads. Counted once per team, even for past quarters. Drafts alone do not count."
      : "成员发布率按当前名单统计，含负责人，仅计已启用且资料完整的成员。每人每团队计一次，仅有个人草稿不算已发布。历史季度也使用当前名单。"}</p>
    {teams.map(({team, published, hasDraft, members, publishedCount, unmatched}) => (
      <details key={team} open>
        <summary>
          <TeamMark name={team} color={colors.get(team)}/>
          <strong>{team}</strong>
          <PublicationBadge published={published} hasDraft={hasDraft} english={english}/>
          <span className={s.memberCount}>{english ? "Members published" : "成员已发布"} <b>{publishedCount} / {members.length}</b></span>
          <ChevronDown size={16} aria-hidden/>
        </summary>
        <div className={s.roster}>
          <div className={s.rosterHeading}>
            <span>{english ? "Individual OKRs · Current team roster, including leads" : "个人 OKR · 当前团队成员（含负责人）"}</span>
            <Link href={hrefWithLang(`/?team=${encodeURIComponent(team)}&period=${encodeURIComponent(period.id)}`, lang)}>
              {english ? "View team" : "查看团队目标"}<ArrowUpRight size={14}/>
            </Link>
          </div>
          {!members.length && <EmptyState text={english ? "No members assigned." : "暂无团队成员"}/>}
          <MemberRoster team={team} period={period.shortLabel} english={english}
            members={members.map(({user, published, hasDraft, personal}) => ({
              name: names.user(user)[lang], email: user.email, hasDraft,
              href: periodHref(period.id, team, lang, hasDraft ? "edit" : undefined, user.email),
              badge: <PublicationBadge published={published} hasDraft={hasDraft} english={english}/>,
              objectives: previewObjectives(personal, notes, period.id, lang)
            }))}/>
        </div>
        {unmatched.length > 0 && <div className={s.roster}>
          <div className={s.rosterHeading}>
            {english ? "Published personal objectives outside the current roster" : "未匹配当前成员的已发布个人目标"} · {unmatched.length}
            <span>{english ? "Excluded from member counts" : "不计入成员发布率"}</span>
          </div>
          {unmatched.map(row => (
            <Link key={row.okr_id} prefetch={false} href={okrDetailHref(row.okr_id, period.id, lang)}
              className="flex items-center gap-3 border-t border-slate-100 px-4 py-3 text-sm hover:bg-slate-50">
              <span className="text-slate-500">{row.owner || (english ? "Unknown" : "归属待核对")}</span>
              <span className="flex-1 text-blue-700">{translateText(row.objective, lang, row.localized?.objective)}</span>
              <ArrowRight size={14}/>
            </Link>
          ))}
        </div>}
      </details>
    ))}
  </section>;
}

function TeamMark({name, color}: {name: string; color?: string}) {
  return <span className={s.avatar} aria-hidden style={{backgroundColor:color}}>{teamInitials(name)}</span>;
}

function QuarterOverview({period, items, lang}: {period:Period; items:ActionCenterKr[]; lang:Lang}) {
  const english = lang === "en";
  const filled = items.filter(item => item.record.score !== null).length;
  const coverage = items.length ? Math.round(100 * filled / items.length) : 0;
  const states = [
    {value:"Green", label:english ? "On track" : "正常"},
    {value:"Yellow", label:english ? "Watch" : "需关注"},
    {value:"Red", label:english ? "At risk" : "有风险"}
  ];
  return <section className={s.panel}>
    <h2><ChartNoAxesColumn size={18}/>{english ? "Quarter overview" : "季度概览"}<span>{period.shortLabel}</span></h2>
    {items.length === 0 ? <EmptyState text={copies[lang].noOwnedKrs}/> : (
      <div className={s.overview}>
        <div>{english ? "KRs with a score" : "KR 填报覆盖率"}</div>
        <div className={s.coverage}>
          <strong>{coverage}%</strong>
          <span>{english ? "Scored" : "已填进度"} {filled} / {items.length}</span>
        </div>
        <div className={s.track} aria-hidden><span style={{width:coverage+"%"}}/></div>
        <dl>
          {states.map(({value, label}) => (
            <div key={value} data-state={value}>
              <dt className="okr-stage">{label}</dt>
              <dd>{items.filter(item => item.record.confidence === value).length}</dd>
            </div>
          ))}
        </dl>
      </div>
    )}
  </section>;
}

function periodBadge(period: Period, withStage: boolean, lang: Lang) {
  return withStage ? `${period.shortLabel} · ${periodStageLabel(period.status, lang)}` : period.shortLabel;
}

function PeriodGroupHeader({ period, lang }: { period: Period; lang: Lang }) {
  const copy = copies[lang];
  const hint = period.status === "setting" ? copy.settingHint : period.status === "closing" ? copy.closingHint : "";
  return (
    <div className="flex flex-wrap items-center gap-2 bg-slate-50 px-5 py-2 text-xs">
      <span className="font-semibold text-slate-700">{periodBadge(period, true, lang)}</span>
      {hint && <span className="text-slate-500">{hint}</span>}
    </div>
  );
}

function AlignmentRow({ item, period, showPeriod, lang, color }: { color?: string; item: AlignmentUpdate; period: Period; showPeriod: boolean; lang: Lang }) {
  const copy = copies[lang];
  const sourceTitle = translateText(item.source.objective, lang, item.source.localized?.objective);
  const targetTitle = item.target.kr
    ? translateText(item.target.kr, lang, item.target.localized?.kr)
    : translateText(item.target.objective, lang, item.target.localized?.objective);
  return (
    <article className="px-5 py-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <TeamMark name={item.source.team} color={color}/><strong className="text-sm">{item.source.team}</strong>
          {showPeriod && <Badge tone="gray">{period.shortLabel}</Badge>}
        </div>
        <span className="shrink-0 text-xs text-muted-foreground">{item.lastActivityAt ? formatDate(item.lastActivityAt, lang) : ""}</span>
      </div>
      <p className="mt-2 text-sm font-semibold leading-6 text-slate-950">{sourceTitle}</p>
      <p className="mt-1 text-xs leading-5 text-muted-foreground">{copy.alignedTo(targetTitle)}</p>
      <Link
        href={alignmentHref(item.source.team, period.id, lang)}
        className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-900"
      >
        {copy.viewAlignment}<ArrowRight className="h-3.5 w-3.5" />
      </Link>
    </article>
  );
}

function KrActionRow({ item, accessEmail, period, lang, color, showContext, showUpdateDue, checkIn, recent }: {
  item: ActionCenterKr;
  accessEmail?: string;
  period: Period;
  lang: Lang;
  color?: string;
  showContext: boolean;
  showUpdateDue: boolean;
  checkIn: boolean;
  recent: boolean;
}) {
  const copy = copies[lang];
  const { record } = item;
  const english = lang === "en";
  const action = krAction(record.team, record.okr_id, period, accessEmail, lang, checkIn);
  const href = okrDetailHref(record.okr_id, period.id, lang);
  const red = record.confidence === "Red";
  const watch = showContext || record.confidence === "Yellow";
  const value = record.score === null ? null : Math.round(record.score * 100);
  const decision = showContext && !!record.decisions_needed;
  const lastActivity = item.lastActivityAt ? copy.lastActivity + " " + formatDate(item.lastActivityAt, lang) : copy.neverUpdated;
  const stale = showUpdateDue && checkIn && item.isStale && item.lastActivityAt;
  const status = red ? (english ? "At risk" : "有风险") : decision ? copy.decisionLabel
    : watch ? (english ? "Watch" : "需关注") : null;
  return (
    <article className={s.row}>
      <TeamMark name={record.team} color={color}/>
      <div>
        <h3>
          <Link href={href}>{translateText(record.kr, lang, record.localized?.kr)}</Link>
          {status && <Badge tone={red ? "red" : decision ? "blue" : "yellow"}>{status}</Badge>}
        </h3>
        <p>{record.team} {record.objective && <> / {translateText(record.objective, lang, record.localized?.objective)}</>}</p>
        {showContext && record.risks && <p className={s.reason}>{copy.riskLabel} · {translateText(record.risks, lang, record.localized?.risks)}</p>}
        {showContext && record.decisions_needed && <p className={s.reason}>{copy.decisionLabel} · {translateText(record.decisions_needed, lang, record.localized?.decisionsNeeded)}</p>}
      </div>
      <div className={s.meta}>
        <div className={s.progress}>
          {value === null ? (english ? "Not set" : "未填进度") : <>
            <span className={s.track} aria-hidden><span style={{width:Math.max(0, Math.min(100,value))+"%"}}/></span>
            <strong>{value}%</strong>
          </>}
        </div>
        <span title={lastActivity}>
          {stale && !recent ? (english ? "No update in 7+ days" : "超过 7 天未更新") : lastActivity}
        </span>
      </div>
      <Link className={s.action} data-urgent={red || !!record.decisions_needed} href={action?.href ?? href}>
        {action?.label ?? (english ? "Details" : "查看详情")}
      </Link>
    </article>
  );
}

function krAction(team: string, okrId: string, period: Period, email: string | undefined, lang: Lang, checkIn: boolean) {
  const copy = copies[lang];
  if (checkIn && allowsProgressUpdates(period.status)) {
    const params = new URLSearchParams({team, period:period.id, detail:okrId});
    if (email) params.set("member", email);
    return { href: hrefWithLang("/?" + params.toString(), lang), label:copy.updateAction };
  }
  if (allowsOkrEdits(period.status)) {
    const href = email ? memberEditHref(team, period.id, email, lang) : teamEditHref(team, period.id, lang);
    return { href, label: period.status === "active" ? copy.updateAction : copy.editAction };
  }
  return null;
}

function EmptyState({ text }: { text: string }) {
  return <div className="px-5 py-7 text-center text-sm text-muted-foreground">{text}</div>;
}

function memberEditHref(team: string, periodId: string, email: string, lang: Lang) {
  return hrefWithLang(`/?team=${encodeURIComponent(team)}&period=${encodeURIComponent(periodId)}&member=${encodeURIComponent(email)}&mode=edit`, lang);
}

function teamEditHref(team: string, periodId: string, lang: Lang) {
  return hrefWithLang(`/?team=${encodeURIComponent(team)}&period=${encodeURIComponent(periodId)}&mode=edit`, lang);
}

function alignmentHref(team: string, periodId: string, lang: Lang) {
  return hrefWithLang(`/map?team=${encodeURIComponent(team)}&period=${encodeURIComponent(periodId)}`, lang);
}

function formatDate(value: string, lang: Lang) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(lang === "en" ? "en-US" : "zh-CN", { month: "short", day: "numeric" }).format(date);
}

const copies = {
  zh: {
    myKrs: "我的 KR",
    followUp: "待跟进",
    review: "待发布",
    noTodo: "当前没有需要跟进的 KR。",
    noDrafts: "当前没有待发布的草稿。",
    alignmentUpdates: "与我对齐",
    noAlignment: "当前没有其他团队对齐到你的目标。",
    alignedTo: (target: string) => `对齐到你的「${target}」`,
    viewAlignment: "查看对齐关系",
    noOwnedKrs: "开放周期中没有匹配到你负责的 KR。",
    lastActivity: "最近活动",
    neverUpdated: "尚未更新",
    riskLabel: "风险",
    decisionLabel: "待决策",
    updateAction: "更新进展",
    editAction: "编辑 KR",
    reviewBadge: "待发布",
    reviewAction: "查看草稿",
    draftObjectives: (count: number) => `${count} 个草稿 Objective`,
    settingHint: "填写并发布 OKR，启动后才开始更新进展",
    closingHint: "补齐进展和打分，OKR 内容已冻结",
    fillBadge: "待填写",
    fillTitle: (period: string) => `填写 ${period} 的 KR`,
    fillDescription: "这个周期里还没有你负责的 KR。",
    fillAction: "去填写"
  },
  en: {
    myKrs: "My KRs",
    followUp: "Follow-up",
    review: "Pending publication",
    noTodo: "No KRs need follow-up.",
    noDrafts: "No drafts pending publication.",
    alignmentUpdates: "Aligned with me",
    noAlignment: "No other teams are currently aligned to your goals.",
    alignedTo: (target: string) => `Aligned to your “${target}”`,
    viewAlignment: "View alignment",
    noOwnedKrs: "No owned KRs were found in open periods.",
    lastActivity: "Last activity",
    neverUpdated: "Never updated",
    riskLabel: "Risk",
    decisionLabel: "Decision",
    updateAction: "Update progress",
    editAction: "Edit KRs",
    reviewBadge: "Pending publication",
    reviewAction: "View draft",
    draftObjectives: (count: number) => `${count} draft Objective${count === 1 ? "" : "s"}`,
    settingHint: "Write and publish OKRs; check-ins open once the period starts",
    closingHint: "Finish check-ins and scores; OKRs are frozen",
    fillBadge: "To write",
    fillTitle: (period: string) => `Add your ${period} KRs`,
    fillDescription: "You do not own any KRs in this period yet.",
    fillAction: "Add KRs"
  }
} as const;
