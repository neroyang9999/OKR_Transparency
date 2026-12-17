import { matchesPersonName, type PersonName } from "../person-names";
import type { AdminRole, AdminUser } from "./config";

export type AdminPersonNames = Record<string, PersonName>;

export function adminUserLabel(user: AdminUser, names: AdminPersonNames, candidates?: AdminUser[]) {
  const pair = names[user.email];
  const primary = pair?.zh || user.displayName;
  const label = pair?.en && pair.en !== primary ? `${primary} · ${pair.en}` : primary;
  const duplicate = candidates?.some((other) => other.email !== user.email && (names[other.email]?.zh || other.displayName) === primary);
  return duplicate ? `${label} · ${user.email}` : label;
}

export function filterAdminUsers(users: AdminUser[], role: AdminRole, query: string, names: AdminPersonNames = {}) {
  const normalizedQuery = query.trim().toLowerCase();
  return users
    .map((user, index) => ({ user, index }))
    .filter(({ user }) => matchesAdminRoleCategory(user, role))
    .filter(({ user }) => {
      if (!normalizedQuery) return true;
      const pair = names[user.email];
      if (pair && matchesPersonName(pair, normalizedQuery)) return true;
      return [user.displayName, user.email, ...user.teams, ...(user.leaderTeams ?? [])]
        .join(" ")
        .toLowerCase()
        .includes(normalizedQuery);
    });
}

export function matchesAdminRoleCategory(user: AdminUser, role: AdminRole) {
  if (role === "team_leader") return user.role === "team_leader" || (user.leaderTeams?.length ?? 0) > 0;
  return user.role === role;
}
