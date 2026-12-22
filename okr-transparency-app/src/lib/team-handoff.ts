import type { AdminConfig } from "./admin/config";
import { applyRosterChange, type RosterTeam } from "./organization-versions";
import { directEngineering } from "../../local/team-structure.mjs";

export type HandoffMode = "full" | "partial" | "transfer";
export type HandoffInput = {
  mode: HandoffMode;
  teams: { name: string; lead: string }[];
  people: Record<string, string>;
  results: Record<string, string>;
};
export type HandoffKr = {
  id: string; title: string; owner: string; score: number | null; risk: boolean; decision: boolean;
};
export type HandoffSource = {
  team: RosterTeam; results: HandoffKr[]; personal: number; month: number; version: string;
};
export type HandoffPreview = {
  summary: string; teams: { name: string; lead: string; members: number; results: number }[];
  moved: number; personal: number; risks: number; decisions: number;
  moves: { id: string; title: string; destination: string; lead: string }[];
};

export function planHandoff(config: AdminConfig, period: string, roster: RosterTeam[], source: HandoffSource,
  input: HandoffInput, actor: string) {
  const { mode, teams, people, results } = input;
  const old = source.team;
  if (!directEngineering(period) || !["full", "partial", "transfer"].includes(mode)) throw Error("请核对操作和生效季度");
  if (!Array.isArray(teams) || teams.length !== (mode === "full" ? 2 : mode === "partial" ? 1 : 0)) throw Error("请核对拆分方式和新团队数量");
  if (new Set(teams.map(t=>t?.lead)).size !== teams.length) throw Error("请分别指定新团队负责人");
  const staff = [...new Set([old.lead, ...old.members].filter(Boolean))];
  const destinations = new Map<string, RosterTeam>();
  if (mode !== "full") destinations.set(old.id, old);
  if (mode === "transfer") {
    for (const team of roster) destinations.set(team.id, team);
  } else {
    if (!old.lead || !people || Object.keys(people).length !== staff.length) throw Error("请为每位成员分配团队");
    if (mode === "partial" && people[old.lead] !== old.id) throw Error("部分拆分须保留原团队负责人");
  }
  let next = config;
  const created: RosterTeam[] = [];
  for (const [index, team] of teams.entries()) {
    const key = "new-" + index;
    if (typeof team?.name !== "string" || !team.name.trim() || !team.lead) throw Error("请填写团队名称并指定负责人");
    if (staff.includes(team.lead) && people[team.lead] !== key) throw Error("新团队负责人须分配到对应团队");
    const newTeam = { id: "", name: team.name, lead: team.lead, color: index ? "emerald" : "blue",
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
    const target = destinations.get(results[kr.id]);
    if (!target?.lead || !config.users.some(u=>u.enabled&&u.email===target.lead)) throw Error("请为每条 KR 指定唯一的主责团队和有效负责人");
    return target.id === old.id ? [] : [{ ...kr, target }];
  });
  if (mode === "transfer" && !moves.length) throw Error("请至少选择一条要交接的 KR");
  const moved = mode === "transfer" ? 0 : staff.filter(email => people[email] !== old.id).length;
  const touched = mode === "transfer" ? [...new Set(moves.map(m => m.target))] : [...destinations.values()];
  const name = mode === "transfer" ? "批量交接" : mode === "full" ? "完全拆分" : "部分拆分";
  const summary = `${name} · ${old.name} → ${touched.filter(t=>t.id!==old.id).map(t=>t.name).join("、")} · ${moved} 人 · ${moves.length} 条 KR`;
  const preview: HandoffPreview = {
    summary, moved, personal: source.personal, risks: moves.filter(m=>m.risk).length, decisions: moves.filter(m=>m.decision).length,
    teams: touched.map(t => ({ name:t.name, lead:t.lead, members:t.members.length + 1,
      results:source.results.filter(kr=>destinations.get(results[kr.id])?.id===t.id).length })),
    moves: moves.map(m => ({ id:m.id, title:m.title, destination:m.target.name, lead:m.target.lead }))
  };
  return { next, moves, destinations, created, preview };
}

export type HandoffPlan = ReturnType<typeof planHandoff>;
