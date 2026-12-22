import { directEngineering, isSoftware } from "../../local/team-structure.mjs";
import type { AdminConfig } from "./admin/config";
import type { UserAccess } from "./admin/permissions";

export function organizationForQuarter(config: AdminConfig, period?: string): AdminConfig {
  if (!directEngineering(period)) return config;
  const changes = (config.organizationChanges ?? []).filter(change => !change.handoff?.only && period && change.period <= period);
  // In the team directory an empty parent means a direct report to Engineering.
  const teams = config.teams.filter(t => !isSoftware(t.name)).map(t => ({ ...t, parentTeam: "" }));
  const defaultId = teams.find(t => t.name === config.defaultTeam)?.id;
  let users = config.users.map(user => ({
    ...user, teams: user.teams.filter(name => !isSoftware(name)),
    leaderTeams: (user.leaderTeams?.length ? user.leaderTeams : user.role === "team_leader" && changes.length ? user.teams : [])
      .filter(name => !isSoftware(name))
  }));
  for (const change of changes) {
    const { team, retired } = change;
    const previous = teams.find(t => t.id === team.id);
    const aliases = [...(previous?.aliases ?? [])];
    if (previous && previous.name !== team.name) aliases.push(previous.name);
    const owner = users.find(u => u.email === team.lead);
    const projected = { id: team.id, name: team.name, color: team.color, enabled: !retired, parentTeam: "",
      owner: owner?.displayName ?? team.lead, ownerEmail: team.lead, aliases: aliases.filter(a => a !== team.name) };
    if (previous) Object.assign(previous, projected);
    else teams.push(projected);
    const names = new Set([team.name, ...aliases]);
    users = users.map(user => {
      const member = user.teams.filter(name => !names.has(name));
      const leads = user.leaderTeams.filter(name => !names.has(name));
      if (!retired && (team.members.includes(user.email) || user.email === team.lead)) member.push(team.name);
      if (!retired && user.email === team.lead) leads.push(team.name);
      return { ...user, teams: member, leaderTeams: leads,
        role: user.role === "super_admin" ? user.role : leads.length ? "team_leader" : "user" };
    });
  }
  const fallback = teams.find(t => t.enabled && t.id === defaultId) ?? teams.find(t => t.enabled);
  return { ...config, teams, users, defaultTeam: fallback?.name ?? "" };
}

export function quarterAccess(config: AdminConfig, access: UserAccess): UserAccess {
  if (!config.teams.some(t => t.ownerEmail)) return access;
  const user = config.users.find(u => u.enabled && u.email === access.email);
  if (!user) return access;
  return { ...access, teams: user.teams, role: user.role, leaderTeams: user.leaderTeams ?? [] };
}

export function myTeams(config: AdminConfig, access: UserAccess) {
  const user = config.users.find(u => u.enabled && u.email.toLowerCase() === access.email.toLowerCase());
  const names = new Set(config.teams.filter(team => team.enabled).map(team => team.name));
  return [...new Set([...(user?.leaderTeams ?? []), ...access.teams])].filter(name => names.has(name));
}

export function preferredTeam(config: AdminConfig, access: UserAccess, previous?: string) {
  const mine = myTeams(config, access);
  if (previous && config.teams.some(t => t.enabled && t.name === previous) &&
      (access.role === "super_admin" || mine.includes(previous))) return previous;
  return mine[0] ?? config.defaultTeam;
}

export function visibleQuarterRecords<T extends { team: string }>(period: string, records: T[]) {
  return directEngineering(period) ? records.filter(row => !isSoftware(row.team)) : records;
}
