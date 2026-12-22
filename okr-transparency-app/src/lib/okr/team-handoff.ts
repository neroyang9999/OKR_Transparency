import { randomUUID } from "node:crypto";
import type { AdminConfig } from "../admin/config";
import { adminTeamNameCandidates } from "../admin/team-rename";
import { organizationForQuarter } from "../team-organization";
import type { RosterTeam } from "../organization-versions";
import type { HandoffInput, HandoffPlan } from "../team-handoff";
import { documentIdFromParts } from "../storage/document-ids";
import { readFirestoreDocumentWithMetadata, type commitFirestoreDocuments } from "../storage/firestore";
import { draftDocumentPath, periodDocumentPath, validatePeriodGraph } from "./drafts";
import { recordsToDraft, type OkrDraft } from "./edit-types";
import type { OkrRecord } from "./types";

export function redistributeRecords(rows: OkrRecord[], source: RosterTeam, input: HandoffInput, plan: HandoffPlan,
  ownerName: (email: string) => string) {
  const moved = new Map(plan.moves.map(m => [m.id, m.target]));
  const output = rows.filter(r => r.team !== source.name);
  const own = rows.filter(r => r.team === source.name);
  for (const parent of own.filter(r => !r.kr)) {
    const children = own.filter(r => r.parent_id === parent.okr_id);
    if (parent.objective_scope === "member") {
      const email = parent.owner_email;
      const assigned = input.mode === "transfer" ? source : email && plan.destinations.get(input.people[email]);
      if (!assigned) throw Error("有个人目标未匹配到有效成员，需先核对归属");
      output.push(...[parent, ...children].map(r => ({...r, team:assigned.name})));
      continue;
    }
    if (!children.length) {
      if (input.mode === "full") throw Error("原团队有无 KR 的目标，请先处理");
      output.push(parent);
      continue;
    }
    const groups = new Map<RosterTeam, OkrRecord[]>();
    for (const kr of children) {
      const target = moved.get(kr.okr_id) ?? source;
      const group = groups.get(target) ?? [];
      group.push(kr);
      groups.set(target, group);
    }
    // Keep the original Objective ID with the original team if it retains any KRs.
    const primary = groups.has(source) ? source : groups.keys().next().value;
    for (const [target, items] of groups) {
      const id = target === primary ? parent.okr_id : "O-" + randomUUID();
      const assigned = target.id !== source.id ? { team:target.name, owner:ownerName(target.lead) } : {};
      const objective = { ...parent, ...assigned, okr_id:id };
      const results = items.map(r => ({...r,...assigned,parent_id:id}));
      if (groups.size > 1) {
        objective.risks = [...new Set(results.map(r=>r.risks).filter(Boolean))].join("；");
        objective.decisions_needed = [...new Set(results.map(r=>r.decisions_needed).filter(Boolean))].join("；");
        if (objective.localized) objective.localized = { ...objective.localized, risks:undefined, decisionsNeeded:undefined };
        const total = results.reduce((sum,r)=>sum+(r.kr_weight ?? 1),0);
        let cumulative = 0, previous = 0;
        for (const r of results) {
          cumulative += total ? (r.kr_weight ?? 1) / total : 1 / results.length;
          const current = Math.round(cumulative * 1000);
          r.kr_weight = (current - previous) / 10;
          previous = current;
        }
        objective.score = results.every(r=>r.score === null) ? null :
          results.reduce((sum,r)=>sum + (r.score ?? 0) * (r.kr_weight ?? 0) / 100, 0);
      }
      output.push(objective, ...results);
    }
  }
  if (output.filter(r=>r.kr).length !== rows.filter(r=>r.kr).length) throw Error("KR 数量不一致，请先检查目标归属");
  if (input.mode === "full" && output.some(r=>r.team === source.name)) throw Error("原团队仍有未交接的目标");
  return output;
}

// Read the exact draft versions that will be replaced. A published draft is an
// editor cache. A pending draft is user work and must never be regenerated.
export async function preparePeriodHandoff(config: AdminConfig, period: string, state: { records: OkrRecord[] | null; revision: string },
  source: RosterTeam, input: HandoffInput, plan: HandoffPlan, actor: string) {
  const before = state.records ?? [];
  const roster = organizationForQuarter(config,period);
  const records = redistributeRecords(before,source,input,plan,email => {
    const owner = config.users.find(u=>u.email===email && u.enabled);
    if (!owner) throw Error("接收团队的负责人未启用");
    return owner.displayName;
  });
  const validation = await validatePeriodGraph(period,records);
  if (validation.errors.length) throw Error(validation.errors[0]);
  const changes = [...(plan.next.organizationChanges ?? [])];
  const only = input.mode === "transfer";
  if (only) changes.push({period,actor,at:new Date().toISOString(),team:source,retired:false,summary:plan.preview.summary});
  const last = changes.at(-1)!;
  const previousIds = new Set(before.filter(r=>r.team===source.name).map(r=>r.okr_id));
  const destinations = [...plan.destinations.values()].filter(t=>t.id!==source.id).map(t=>({
    teamId:t.id, ids:records.filter(r=>r.team===t.name && previousIds.has(r.okr_id)).map(r=>r.okr_id)
  })).filter(t=>t.ids.length);
  changes[changes.length-1] = {...last, summary:plan.preview.summary, handoff:{only,from:source.name,destinations}};
  const writes: Parameters<typeof commitFirestoreDocuments>[0] = [];
  const stamp = new Date().toISOString();
  const draftVersions: string[] = [];
  const touched = new Set([source.name, ...plan.moves.map(m=>m.target.name), ...plan.created.map(t=>t.name)]);
  for (const name of touched) {
    const path = draftDocumentPath(name, period);
    let stored = await readFirestoreDocumentWithMetadata<OkrDraft>(path);
    for (const alias of adminTeamNameCandidates(roster,name)) {
      if (stored || alias === name) continue;
      stored = await readFirestoreDocumentWithMetadata<OkrDraft>(draftDocumentPath(alias,period));
      if (stored) throw Error(`${name} 有旧名称下的草稿，请先核对并重新发布`);
    }
    if (stored?.value.objectives.some(o=>o.status==="draft") || stored?.value.removedIds?.length) {
      throw Error(`${name} 有未发布草稿，请先处理，再交接`);
    }
    draftVersions.push(stored?.updateTime ?? "missing");
    if (!destinations.length) continue;
    const draft = recordsToDraft(records,name,period);
    writes.push({path,value:{...draft,updatedAt:stamp},currentDocument:stored?{updateTime:stored.updateTime}:{exists:false}});
    const previous = before.filter(r=>r.team===name);
    if (previous.length) {
      const id = documentIdFromParts([period,name,randomUUID()]);
      writes.push({path:"okrSnapshotVersions/"+id,currentDocument:{exists:false},
        value:{id,periodId:period,team:name,actor,createdAt:stamp,records:previous}});
    }
  }
  if (destinations.length) {
    if (state.revision === "missing") throw Error("季度快照缺少修订，无法安全交接");
    writes.push({path:periodDocumentPath(period),currentDocument:{updateTime:state.revision},
      value:{periodId:period,updatedAt:stamp,authoritative:true,records}});
  }
  return {config:{ ...plan.next, organizationChanges:changes }, writes, draftVersions};
}
