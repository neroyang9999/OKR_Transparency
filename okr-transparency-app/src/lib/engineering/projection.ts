import type { AdminConfig } from "../admin/config";
import type { OkrRecord } from "../okr/types";
import { currentEntry, period, teamObjectiveId, type Plan, type Entry, type Group } from "../../app/engineering/model";
import { plan } from "./preview";
import { readMonths } from "./month-store";

export function previewConfig(): AdminConfig {
  const names = ["Engineering", ...plan().teams.map(t => t.team), "Application", "Robotics", "Hardware & Optics", "NA Ops"];
  return {
    version: 2, revision: 1, defaultTeam: names[1], defaultPeriodId: period,
    periods: [{ id: period, shortLabel: "2027 Q1", label: "2027 年 1 月 - 3 月", labelEn: "2027 Q1", status: "setting" }],
    teams: names.map((name, index) => ({
      name, id: "preview-" + index, enabled: true, color: "#4868a9",
      owner: "待确认", parentTeam: index ? "Engineering" : ""
    })),
    users: [{email: "preview@example.invalid", displayName:"本地体验", role:"user", ownerAliases:[], teams:[], enabled:true}],
    settings: { defaultLanguage:"zh", showEditLinks:false, allowProgressNotes:false, backupExportEnabled:false }
  };
}

function row(team: string, id: string, objective: string, fields: Partial<OkrRecord> = {}): OkrRecord {
  return {
    team, okr_id: id, objective, parent_id:"", kr:"", owner:"待确认",
    level: team === "Engineering" ? "Engineering" : "Team", objective_scope:"team",
    baseline:"",target:"",actual:"",score:null,confidence:"Yellow",type:"Committed",
    dependencies:"",risks:"",decisions_needed:"",source_doc_url:"",last_update:"",
    ...fields
  };
}

export function projectMaster(groups: Group[], prefix: string, entry: (id: string) => Entry | undefined) {
  const rows: OkrRecord[] = [];
  for (const group of groups) {
    const children = group.rows.map(kr => {
      const current = entry(kr.id);
      return row("Engineering", prefix+kr.id, group.cn, {
        kr:kr.title, owner:kr.owner, parent_id:prefix+group.id,
        target:kr.goal, actual:current?.note || "", score:current ? current.score / 100 : null,
        decisions_needed: current?.flag ? current.note : "",
        localized:{objective:{zh:group.cn,en:group.en},kr:{zh:kr.title,en:kr.original}}
      });
    });
    const scores = children.flatMap(k => k.score === null ? [] : [k.score]);
    rows.push(row("Engineering",prefix+group.id,group.cn, {
      score: scores.length ? scores.reduce((a,b)=>a+b,0)/scores.length : null,
      localized:{objective:{zh:group.cn,en:group.en}}
    }), ...children);
  }
  return rows;
}

// Only local previews include simulated team assignments.
export function projectPreview(data: Plan): OkrRecord[] {
  const rows = projectMaster(data.groups, "ENG-", id => currentEntry(data.entries, id));
  // Explicit examples for previewing the existing map, never inferred by text similarity.
  const examples: Record<string,string> = {"System & Infra/1":"O1","QA/1":"O1","AI/2":"O3","AP OPS/1":"O1"};
  data.teams.forEach(({team,objectives},ti)=>objectives.forEach((o,oi)=>{
    const objective=o.title.replace(/^O\d+[:：]?\s*/i,"");
    const id=teamObjectiveId(ti,oi);
    const target=examples[team+"/"+(oi+1)];
    rows.push(row(team,id,objective,{aligned_to_id:target?"ENG-"+target:undefined}));
    o.rows.forEach((r,i)=>rows.push(row(team,id+"-KR"+(i+1),objective,{
      kr:r.title.replace(/^KR\d+[:：]?\s*/i,""), parent_id:id, owner:r.owner||"待确认"
    })));
  }));
  return rows;
}

export async function previewData(): Promise<Plan> {
  return {...plan(), entries:await readMonths()};
}
