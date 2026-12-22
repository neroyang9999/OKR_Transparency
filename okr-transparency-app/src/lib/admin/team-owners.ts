import type { AdminTeam, AdminUser } from "./config";

export function selectableTeamOwners(users: AdminUser[]) {
  return users.filter((user) => user.enabled && hasCompleteIdentity(user));
}

export function resolveTeamOwner(users: AdminUser[], team: Pick<AdminTeam, "name" | "owner" | "ownerEmail">) {
  const candidates = selectableTeamOwners(users);
  if (team.ownerEmail) return candidates.find(user => user.email === team.ownerEmail) ?? null;
  const configuredOwner = normalize(team.owner);
  const configured = candidates.find((user) => [user.displayName, user.email, ...user.ownerAliases]
    .some((value) => normalize(value) === configuredOwner));
  if (configured) return configured;

  return candidates.find((user) => user.role === "team_leader" && (user.leaderTeams?.length ? user.leaderTeams : user.teams).includes(team.name))
    ?? candidates.find((user) => (user.leaderTeams ?? []).includes(team.name))
    ?? null;
}

/** The name to show for a team's owner. Falls back to the configured label when no user resolves. */
export function teamOwnerDisplayName(users: AdminUser[], team: Pick<AdminTeam, "name" | "owner">, label = (user: AdminUser) => user.displayName) {
  const owner = resolveTeamOwner(users, team);
  return owner ? label(owner) : team.owner;
}

/** Owner display names keyed by team name, for views that render many teams at once. */
export function teamOwnerDisplayNames(users: AdminUser[], teams: AdminTeam[], label?: (user: AdminUser) => string): Record<string, string> {
  return Object.fromEntries(teams.map((team) => [team.name, teamOwnerDisplayName(users, team, label)]));
}

function hasCompleteIdentity(user: AdminUser) {
  const displayName = user.displayName.trim();
  const email = user.email.trim().toLowerCase();
  if (!displayName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return false;
  if (["新成员", "new member", "new user"].includes(displayName.toLowerCase())) return false;
  return !/^new-user-\d+@company\.com$/.test(email);
}

function normalize(value: string) {
  return value.trim().toLowerCase();
}
