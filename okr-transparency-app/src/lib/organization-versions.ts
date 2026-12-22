import type { AdminConfig } from "./admin/config";
import { resolveTeamOwner, selectableTeamOwners } from "./admin/team-owners";
import { organizationForQuarter } from "./team-organization";
import { canonicalTeamName } from "./team-names";
import { directEngineering, isSoftware } from "../../local/team-structure.mjs";

export type RosterTeam = { id: string; name: string; color: string; lead: string; members: string[] };
export type OrganizationChange = {
  period: string; team: RosterTeam; retired: boolean; actor: string; at: string; summary: string;
  handoff?: { only: boolean; from: string; destinations: { teamId: string; ids: string[] }[] };
};

export function rosterFor(config: AdminConfig, period: string): RosterTeam[] {
  const { teams, users } = organizationForQuarter(config, period);
  return teams.filter(team => team.enabled).map(team => {
    const lead = resolveTeamOwner(users, team)?.email ?? "";
    const members = users.filter(u => u.enabled && u.email !== lead && u.teams.includes(team.name)).map(u => u.email);
    return { id: team.id, name: team.name, color: team.color, lead, members };
  });
}

export const rosterColors = ["blue", "emerald", "violet", "amber", "rose", "slate"];

export function applyRosterChange(config: AdminConfig, period: string, input: RosterTeam, retire: boolean, actor: string,
  roster = rosterFor(config, period)) {
  if (!directEngineering(period)) throw Error("历史组织只读");
  const old = roster.find(t => t.id === input.id);
  const log = config.organizationChanges ?? [];
  if ((input.id || retire) && !old) throw Error("团队不存在或已撤销");
  if (old && log.some(change => !change.handoff?.only && change.team.id === old.id && change.period > period)) {
    throw Error("该团队已有后续季度的调整，请先核对变更记录");
  }
  if (retire && roster.length === 1) throw Error("至少保留一个团队");
  const name = retire && old ? old.name : canonicalTeamName(input.name.trim());
  const taken = [...config.teams, ...roster, ...log.map(c => c.team)].some(t => t.id !== old?.id && t.name !== old?.name &&
    [t.name, ...("aliases" in t ? t.aliases ?? [] : [])].some(n => canonicalTeamName(n).toLowerCase() === name.toLowerCase()));
  if (!name || name.length > 80 || /[\r\n]/.test(name) || isSoftware(name) || name.toLowerCase() === "engineering" || taken) {
    throw Error("请输入未使用过的团队名称，不能使用 Software 或 Engineering");
  }
  const allowed = new Set(selectableTeamOwners(config.users).map(u => u.email));
  if (!retire && (!allowed.has(input.lead) || !Array.isArray(input.members) || input.members.some(m => !allowed.has(m)))) {
    throw Error("负责人和成员必须是已启用的有效账号");
  }
  if (!retire && !rosterColors.includes(input.color)) throw Error("请选择有效的团队颜色");
  const team = retire && old ? old : {
    id: old?.id ?? crypto.randomUUID(), name, color: input.color, lead: input.lead,
    members: [...new Set(input.members)].filter(m => m !== input.lead).sort()
  };
  const changes: string[] = [];
  if (retire) changes.push("撤销 " + name);
  else if (!old) changes.push("新增 " + name);
  else {
    if (old.name !== name) changes.push(old.name + " → " + name);
    if (old.color !== team.color) changes.push("调整颜色");
    if (old.lead !== team.lead) {
      const who = (email: string) => config.users.find(u => u.email === email)?.displayName || "未配置";
      changes.push(`负责人 ${who(old.lead)} → ${who(team.lead)}`);
    }
    const added = team.members.filter(m => !old.members.includes(m)).length;
    const removed = old.members.filter(m => !team.members.includes(m)).length;
    if (added || removed) changes.push(`成员 +${added} / −${removed}`);
  }
  if (!changes.length) throw Error("团队没有变化");
  const summary = (old && !retire && old.name === name ? name + " · " : "") + changes.join("，");
  const entry = { period, team, retired: retire, actor, at: new Date().toISOString(), summary };
  return { ...config, organizationChanges: [...log, entry] };
}
