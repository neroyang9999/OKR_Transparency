"use client";

import Link from "@lab/local";
import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Search, UserRound } from "lucide-react";
import { directEngineering } from "@lab/team-structure.mjs";
import { guardNavigation } from "@/app/engineering/month-editor";
import { periodHref } from "@/lib/periods";
import { MemberName } from "@lab/local";
import { t, type Lang } from "@/lib/i18n";
import { matchesPersonName, type PersonName } from "@/lib/person-names";
import { teamColor, teamMark } from "@/lib/team-colors";
import { cn } from "@/lib/utils";

type TeamNavPerson = {
  email: string;
  displayName: PersonName;
};

export type TeamNavMember = TeamNavPerson & { role: string };

export type TeamNavChild = {
  name: string;
  owner: TeamNavPerson | null;
  ownerIsMember?: boolean;
  color: string;
  members: TeamNavMember[];
};

export type TeamNavItem = TeamNavChild & { children: TeamNavChild[] };

export function TeamSidebar({
  items,
  period,
  selectedTeam,
  selectedMemberEmail,
  mine = [],
  self,
  teamId,
  rememberKey,
  lang
}: {
  items: TeamNavItem[];
  period: string;
  selectedTeam: string;
  selectedMemberEmail?: string;
  mine?: string[];
  /** The person reading, by the name their page opens with. */
  self?: string;
  teamId?: string;
  rememberKey?: string;
  lang: Lang;
}) {
  const flat = directEngineering(period);
  useEffect(() => {
    if (rememberKey && teamId) document.cookie = `${rememberKey}=${encodeURIComponent(teamId)}; Path=/; SameSite=Lax`;
  }, [rememberKey, teamId]);
  const initialOpen = items
    .filter(() => !flat || !!selectedMemberEmail)
    .filter((item) =>
      item.name === selectedTeam ||
      item.members.some((member) => member.email === selectedMemberEmail) ||
      item.children.some((child) => child.name === selectedTeam || child.members.some((member) => member.email === selectedMemberEmail))
    )
    .map((item) => item.name);
  const [openTeams, setOpenTeams] = useOpenTeams(initialOpen);
  const [openMemberGroups, setOpenMemberGroups] = useOpenTeams(selectedMemberEmail ? [selectedTeam] : []);
  const [visible, setVisible] = useState(false);
  const [query, setQuery] = useState("");
  const [collapsedResults, setCollapsedResults] = useOpenTeams([]);
  const searching = Boolean(query.trim());
  const visibleItems = useMemo(() => filterTeamItems(items, query), [items, query]);

  function toggleGroup(name: string, child = false) {
    const update = searching ? setCollapsedResults : child ? setOpenMemberGroups : setOpenTeams;
    update((current) => {
      const next = new Set(current);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }

  return (
    <aside className="min-w-0 rounded-lg border border-border bg-white p-3 shadow-subtle lg:p-4">
      <button type="button" className="flex w-full items-center justify-between text-sm font-semibold lg:hidden"
        aria-expanded={visible} onClick={() => setVisible(!visible)}>{selectedTeam} <ChevronDown size={16}/></button>
      <div className={visible ? "mt-3 lg:mt-0" : "hidden lg:block"}>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            aria-label={t(lang, "searchTeam")}
            placeholder={t(lang, "searchTeam")}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setCollapsedResults(new Set());
            }}
            className="h-10 w-full rounded-md border border-border bg-slate-50 pl-9 pr-3 text-sm outline-none focus:border-blue-400 focus:bg-white"
          />
        </div>

        {flat && !searching && mine.length > 0 && <div className="mt-4 border-b border-slate-100 pb-3">
          <div className="mb-1.5 px-2 text-xs font-medium text-slate-500">{lang === "zh" ? "我的团队" : "My teams"}</div>
          {mine.map(name => <Link key={name} href={periodHref(period, name, lang)} prefetch={false} onNavigate={guardNavigation(lang === "en")}
            className="flex items-center gap-2 rounded-md px-2 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50">
            <UserRound size={15}/><span className="min-w-0 flex-1 truncate">{name}</span><ChevronRight size={14}/>
          </Link>)}
          {self && <MemberName href={periodHref(period, mine[0], lang, undefined, self)}
            className="w-full rounded-md py-2 pl-[31px] pr-2 text-left text-sm font-medium text-blue-700 hover:bg-blue-50">{lang === "zh" ? "我的 OKR 与进展" : "My OKRs and progress"}</MemberName>}
        </div>}
        <div className="mt-4">
          {flat ? <div className="flex items-center justify-between px-2 text-xs font-medium text-slate-500">
            <span>Engineering</span><span>{visibleItems.length} {lang === "zh" ? "个团队" : "teams"}</span>
          </div> : <div className="px-2 text-sm font-medium text-slate-500">{t(lang, "teamOkrs")}</div>}
          <div className="mt-2 space-y-0.5">
            {visibleItems.map((item) => {
              const selected = selectedTeam === item.name;
              const expanded = searching ? !collapsedResults.has(item.name) : openTeams.has(item.name);
              const hasNestedItems = item.children.length > 0 || item.members.length > 0;

              return (
                <div key={item.name}>
                  <div
                    className={cn(
                      "flex items-center rounded-md text-sm hover:bg-slate-50",
                      selected && "bg-blue-50 text-slate-950"
                    )}
                  >
                    <TeamLinks team={item} period={period} lang={lang} selected={selected && !selectedMemberEmail}/>
                    {hasNestedItems && (
                      <button
                        type="button"
                        aria-label={`${expanded ? "Collapse" : "Expand"} ${item.name}`}
                        aria-expanded={expanded}
                        onClick={() => toggleGroup(item.name)}
                        className="mr-2 grid h-8 w-8 shrink-0 place-items-center rounded-md text-slate-400 hover:bg-white hover:text-slate-700"
                      >
                        <ChevronDown className={cn("h-4 w-4 transition-transform", !expanded && "-rotate-90")} />
                      </button>
                    )}
                  </div>

                  {expanded && hasNestedItems && (
                    <div className="ml-5 mt-1 space-y-0.5 border-l border-slate-200 pl-2">
                      {item.members.length > 0 && (
                        <MemberList
                          teamName={item.name}
                          period={period}
                          members={item.members}
                          selectedMemberEmail={selectedMemberEmail}
                          lang={lang}
                        />
                      )}
                      {item.children.map((child) => {
                        const selectedChild = selectedTeam === child.name;
                        const childMembersOpen = searching ? !collapsedResults.has(child.name) : openMemberGroups.has(child.name);
                        return (
                          <div key={child.name}>
                            <div
                              className={cn(
                                "flex items-center rounded-md text-sm hover:bg-slate-50",
                                selectedChild && !selectedMemberEmail && "bg-blue-50 text-slate-950"
                              )}
                            >
                              <TeamLinks team={child} period={period} lang={lang} selected={selectedChild && !selectedMemberEmail}/>
                              {child.members.length > 0 && (
                                <button
                                  type="button"
                                  aria-label={`${childMembersOpen ? "Collapse" : "Expand"} ${child.name} members`}
                                  aria-expanded={childMembersOpen}
                                  onClick={() => toggleGroup(child.name, true)}
                                  className="mr-1 grid h-7 w-7 shrink-0 place-items-center rounded-md text-slate-400 hover:bg-white hover:text-slate-700"
                                >
                                  <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", !childMembersOpen && "-rotate-90")} />
                                </button>
                              )}
                            </div>
                            {childMembersOpen && (
                              <div className="ml-7 mt-1 space-y-0.5 border-l border-slate-100 pl-3">
                                <MemberList
                                  teamName={child.name}
                                  period={period}
                                  members={child.members}
                                  selectedMemberEmail={selectedMemberEmail}
                                  lang={lang}
                                />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </aside>
  );
}

function filterTeamItems(items: TeamNavItem[], query: string) {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) return items;
  const matches = (value: string) => value.toLowerCase().includes(normalizedQuery);
  const matchesPerson = (person: TeamNavPerson) => matchesPersonName(person.displayName, normalizedQuery) || matches(person.email);

  return items.flatMap((item) => {
    const parentMatches = matches(item.name) || (item.owner && matchesPerson(item.owner));
    const members = parentMatches ? item.members : item.members.filter(matchesPerson);
    const children = item.children.flatMap((child) => {
      const childMatches = matches(child.name) || (child.owner && matchesPerson(child.owner));
      const childMembers = childMatches ? child.members : child.members.filter(matchesPerson);
      return parentMatches || childMatches || childMembers.length > 0 ? [{ ...child, members: childMembers }] : [];
    });
    return parentMatches || members.length > 0 || children.length > 0 ? [{ ...item, members, children }] : [];
  });
}

function TeamLinks({team, period, lang, selected}: {
  team: TeamNavChild; period: string; lang: Lang; selected: boolean;
}) {
  const owner = team.owner;
  const flat = directEngineering(period);
  return (
    <div className="relative flex min-w-0 flex-1 items-center gap-2 px-2 py-2">
      <TeamAvatar name={team.name} color={team.color} selected={selected} period={period} />
      <div className="min-w-0 flex-1">
        <Link href={periodHref(period, team.name, lang)} prefetch={false} onNavigate={guardNavigation(lang === "en")}
          className={cn("block font-semibold after:absolute after:inset-0", flat ? "leading-5" : "truncate")} title={team.name}>{team.name}</Link>
        <span className="line-clamp-2 break-words text-xs text-muted-foreground" title={personTitle(owner, lang)}>
          {owner && team.ownerIsMember ? <>
            {!flat && (lang === "zh" ? "负责人 · " : "Owner · ")}
            <MemberName className="member-link relative" href={periodHref(period, team.name, lang, undefined, owner.email)}>
              {owner.displayName[lang]}
            </MemberName>
          </> : flat && owner ? owner.displayName[lang] : teamOwnerLabel(lang, owner)}
        </span>
      </div>
    </div>
  );
}

function teamOwnerLabel(lang: Lang, owner: TeamNavPerson | null) {
  if (!owner) return lang === "zh" ? "未配置负责人" : "Owner not configured";
  return lang === "zh" ? `负责人 · ${owner.displayName.zh}` : `Owner · ${owner.displayName.en}`;
}

function personTitle(person: TeamNavPerson | null, lang: Lang) {
  if (!person) return undefined;
  const name = person.displayName;
  return name.zh === name.en ? name[lang] : `${name[lang]} · ${name[lang === "zh" ? "en" : "zh"]}`;
}

function useOpenTeams(initialOpen: string[]) {
  return useState<Set<string>>(() => new Set(initialOpen));
}

function MemberList({
  teamName,
  period,
  members,
  selectedMemberEmail,
  lang
}: {
  teamName: string;
  period: string;
  members: TeamNavMember[];
  selectedMemberEmail?: string;
  lang: Lang;
}) {
  return (
    <div className="space-y-0.5">
      {members.map((member) => {
        const selected = member.email === selectedMemberEmail;
        return (
          <MemberName
            key={`${teamName}-${member.email}`}
            href={periodHref(period, teamName, lang, undefined, member.email)}
            className={cn(
              "flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-left text-xs hover:bg-slate-50 aria-expanded:bg-blue-50 aria-expanded:text-blue-700",
              selected && "bg-blue-50 text-slate-950"
            )}
          >
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-slate-100 text-slate-500">
              <UserRound className="h-3.5 w-3.5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2 break-words font-medium" title={personTitle(member, lang)}>{member.displayName[lang]}</span>
              <span className="block truncate text-[11px] text-muted-foreground" title={member.email}>{member.email}</span>
            </span>
          </MemberName>
        );
      })}
    </div>
  );
}

function TeamAvatar({ name, color, selected, period }: { name: string; color?: string; selected?: boolean; period: string }) {
  const mark = teamMark(name, period, color);
  return (
    <span className={cn(
      "pointer-events-none grid h-8 w-8 shrink-0 place-items-center rounded-full text-xs font-semibold text-white shadow-sm ring-2 ring-white",
      selected && "ring-blue-100"
    )}
    style={{ backgroundColor: mark.color ?? teamColor(color), fontSize: mark.initials.length === 3 ? 11 : undefined }}>
      {mark.initials}
    </span>
  );
}

