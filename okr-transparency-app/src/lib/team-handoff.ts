import type { AdminConfig } from "./admin/config";
import { applyRosterChange, rosterColors, type RosterTeam } from "./organization-versions";
import { directEngineering } from "../../local/team-structure.mjs";

export type HandoffMode = "full" | "partial" | "transfer";
/** A receiving team: an existing one when it has an id, otherwise one to create. */
export type HandoffTeam = { id?: string; name: string; lead: string };
export type HandoffInput = {
  mode: HandoffMode;
  teams: HandoffTeam[];
  people: Record<string, string>;
  results: Record<string, string>;
};
export type HandoffKr = {
  id: string; title: string; owner: string; score: number | null; risk: boolean; decision: boolean;
  /** The owner's account, empty when no enabled account matches. */
  email: string;
  /** Assigned to that person rather than to whoever leads the team. */
  named: boolean;
};
export type HandoffSource = {
  team: RosterTeam; results: HandoffKr[]; personal: number; month: number; version: string;
  /** A workspace quarter. Older quarters only split into two new teams and hand every KR to the lead. */
  native: boolean;
};
export type HandoffPreview = {
  summary: string; teams: { name: string; lead: string; members: number; results: number }[];
  moved: number; personal: number; risks: number; decisions: number;
  /** KRs whose present owner does not run them afterwards, so the receiving lead takes over. */
  toLead: number;
  moves: { id: string; title: string; destination: string; owner: string; previous: string; changed: boolean }[];
};

export const maxDestinations = 4;
export const destinationKey = (team: HandoffTeam, index: number) => team?.id || "new-" + index;

/** Who runs a KR afterwards: its named owner when they are in the receiving team, otherwise that team's lead. */
export function handoffOwner(kr: HandoffKr, from: RosterTeam, to: RosterTeam) {
  const belongs = (team: RosterTeam) => !!kr.email && (team.lead === kr.email || team.members.includes(kr.email));
  if (kr.named && belongs(to)) return kr.email;
  // A KR that stays only changes hands when its named owner is one of the people leaving.
  if (to.id === from.id && !(kr.named && belongs(from))) return kr.email;
  return to.lead;
}

/** Where a KR goes until the administrator picks a team for it. Empty means that somebody has to decide. */
export function defaultDestination(kr: HandoffKr, source: HandoffSource, input: Pick<HandoffInput, "mode" | "people">) {
  return (source.native && input.people[kr.email]) || (input.mode === "full" ? "" : source.team.id);
}

export function planHandoff(config: AdminConfig, period: string, roster: RosterTeam[], source: HandoffSource,
  input: HandoffInput, actor: string) {
  const { mode, teams, people, results } = input;
  const { team: old, native } = source;
  if (!directEngineering(period) || !["full", "partial", "transfer"].includes(mode)) throw Error("请核对操作和生效季度");
  const count = Array.isArray(teams) ? teams.length : -1;
  if (mode === "full" && native ? count < 1 || count > maxDestinations : count !== (mode === "full" ? 2 : mode === "partial" ? 1 : 0)) {
    throw Error("请核对拆分方式和接收团队数量");
  }
  const added = teams.filter(t => !t?.id);
  if (added.length !== count && (!native || mode !== "full")) throw Error("这里只能拆分到新团队，请重新选择");
  if (new Set(added.map(t=>t?.lead)).size !== added.length) throw Error("请分别指定新团队负责人");
  if (new Set(teams.map(destinationKey)).size !== count) throw Error("接收团队不能重复");
  const staff = [...new Set([old.lead, ...old.members].filter(Boolean))];
  const destinations = new Map<string, RosterTeam>();
  if (mode !== "full") destinations.set(old.id, old);
  if (mode === "transfer") {
    for (const team of roster) destinations.set(team.id, team);
  } else {
    if (!old.lead && !(native && mode === "full")) throw Error("请先为原团队指定有效的负责人");
    if (!people || Object.keys(people).length !== staff.length) throw Error("请为每位成员分配团队");
    if (mode === "partial" && people[old.lead] !== old.id) throw Error("部分拆分须保留原团队负责人");
  }
  let next = config;
  const created: RosterTeam[] = [];
  for (const [index, team] of teams.entries()) {
    const key = destinationKey(team, index);
    if (team?.id) {
      const target = roster.find(t => t.id === key && t.id !== old.id);
      if (!target) throw Error("接收团队不存在或已撤销，请重新选择");
      if (!target.lead) throw Error(`${target.name} 没有有效的负责人，请先指定`);
      const joining = staff.filter(email => people[email] === key);
      if (!joining.length && !Object.values(results ?? {}).includes(key)) throw Error(`${target.name} 没有分到成员或 KR，请移除`);
      destinations.set(key, { ...target, members: [...new Set([...target.members, ...joining])].filter(m => m !== target.lead) });
      continue;
    }
    if (typeof team?.name !== "string" || !team.name.trim() || !team.lead) throw Error("请填写团队名称并指定负责人");
    if (staff.includes(team.lead) && people[team.lead] !== key) throw Error("新团队负责人须分配到对应团队");
    const newTeam = { id: "", name: team.name, lead: team.lead, color: rosterColors[index],
      members: staff.filter(email => people[email] === key && email !== team.lead) };
    next = applyRosterChange(next, period, newTeam, false, actor, [...roster, ...created]);
    const saved = next.organizationChanges!.at(-1)!.team;
    destinations.set(key, saved);
    created.push(saved);
  }
  if (mode !== "transfer") {
    if (staff.some(email => !destinations.has(people[email]))) throw Error("仍有成员未分配团队");
    if (mode === "partial") {
      const remaining = old.members.filter(email => people[email] === old.id);
      if (remaining.length === old.members.length) throw Error("部分拆分至少需要转出一位成员");
      const retained = { ...old, members: remaining };
      destinations.set(old.id, retained);
      next = applyRosterChange(next, period, retained, false, actor, roster);
    } else {
      next = applyRosterChange(next, period, old, true, actor, [...roster, ...created]);
    }
  }
  if (!results || Object.keys(results).length !== source.results.length || source.results.some(r=>!Object.hasOwn(results,r.id))) throw Error("KR 已变化，请重新核对");
  const moves = source.results.flatMap(kr => {
    // A KR that is not handed over needs no new decision, even while its team has no active lead.
    if (mode === "transfer" && results[kr.id] === old.id) return [];
    const target = destinations.get(results[kr.id]);
    if (!target?.lead || !config.users.some(u=>u.enabled&&u.email===target.lead)) throw Error("请为每条 KR 指定唯一的主责团队和有效负责人");
    const assignee = handoffOwner(kr, old, target), changed = assignee !== kr.email;
    return target.id === old.id && !changed ? [] : [{ ...kr, target, assignee, changed }];
  });
  if (mode === "transfer" && !moves.length) throw Error("请至少选择一条要交接的 KR");
  const moved = mode === "transfer" ? 0 : staff.filter(email => people[email] !== old.id).length;
  const touched = mode === "transfer" ? [...new Set(moves.map(m => m.target))] : [...destinations.values()];
  const name = mode === "transfer" ? "批量交接" : mode === "full" ? "拆分并撤销原团队" : "部分拆分";
  const summary = `${name} · ${old.name} → ${touched.filter(t=>t.id!==old.id).map(t=>t.name).join("、")} · ${moved} 人 · ${moves.filter(m=>m.target.id!==old.id).length} 条 KR`;
  const preview: HandoffPreview = {
    summary, moved, toLead: moves.filter(m=>m.changed).length, personal: source.personal, risks: moves.filter(m=>m.risk).length, decisions: moves.filter(m=>m.decision).length,
    teams: touched.map(t => ({ name:t.name, lead:t.lead, members:t.members.length + 1,
      results:source.results.filter(kr=>destinations.get(results[kr.id])?.id===t.id).length })),
    moves: moves.map(m => ({ id:m.id, title:m.title, destination:m.target.name, owner:m.assignee, previous:m.owner, changed:m.changed }))
      .sort((a,b) => Number(b.changed) - Number(a.changed))
  };
  return { next, moves, destinations, created, preview };
}

export type HandoffPlan = ReturnType<typeof planHandoff>;
