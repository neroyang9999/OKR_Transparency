import type { AdminConfig } from "../admin/config";
import type { Lang } from "../i18n";
import { periodHref } from "../periods";
import type { OkrRecord } from "./types";

type Owner = Pick<OkrRecord, "owner"> & Partial<Pick<OkrRecord, "team" | "owner_email" | "objective_scope" | "kr">>;

const key = (value: string) => value.trim().toLowerCase();

/** Only link an exact, unambiguous account in the selected team. Never guess from initials. */
export function memberLinks(config: AdminConfig, period: string, lang: Lang) {
  const teams = new Set(config.teams.filter(t => t.enabled).map(t => t.name));
  const accounts = config.users.filter(user => user.enabled).map(user => ({
    email: key(user.email),
    teams: user.teams.filter(team => teams.has(team)),
    aliases: new Set([user.email, user.displayName, ...user.ownerAliases].map(key))
  }));

  return (row: Owner) => {
    // KR rows inherit the parent email, even if their actual owner is different.
    const personal = !row.kr && row.objective_scope === "member";
    const email = personal ? row.owner_email?.trim() : undefined;
    if (personal && !email) return undefined;
    const name = key(email || row.owner);
    if (!name || name === "待确认") return undefined;
    const matches = accounts.filter(user => (!row.team || user.teams.includes(row.team)) &&
      (email ? user.email === name : user.aliases.has(name)));
    if (matches.length !== 1) return undefined;
    const [user] = matches;
    const team = row.team || (user.teams.length === 1 ? user.teams[0] : undefined);
    return team && user.email ? periodHref(period, team, lang, undefined, user.email) : undefined;
  };
}
