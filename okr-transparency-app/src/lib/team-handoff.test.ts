import { describe, expect, it } from "vitest";
import type { AdminConfig } from "./admin/config";
import { planHandoff, type HandoffInput } from "./team-handoff";
import { rosterFor } from "./organization-versions";
import type { OkrRecord } from "./okr/types";
import { redistributeRecords } from "./okr/team-handoff";

const [a,b,c] = ["a@example.org","b@example.org","c@example.org"];
const users: AdminConfig["users"] = [a,b,c].map(email => ({email,displayName:email,teams:["QA"],ownerAliases:[],enabled:true,role:"user"}));
const config: AdminConfig = {
  version:2,revision:1,defaultPeriodId:"2027-q1",periods:[],defaultTeam:"QA",
  settings:{defaultLanguage:"zh",allowProgressNotes:true,showEditLinks:true,backupExportEnabled:false},
  teams:[{id:"qa",name:"QA",owner:a,color:"blue",enabled:true,parentTeam:""}],users
};
const team = {id:"qa",name:"QA",lead:a,members:[b,c],color:"blue"};
const results = ["one","two"].map(id => ({id,title:id,score:60,owner:a,risk:true,decision:false}));
const source = {team,results,month:1,personal:0,version:"v1"};
const full: HandoffInput = {mode:"full",teams:[{name:"A",lead:a},{name:"B",lead:b}],
  people:{[a]:"new-0",[b]:"new-1",[c]:"new-1"},results:{one:"new-0",two:"new-1"}};
const plan = (input: HandoffInput) => planHandoff(config,"2027-q1",[team],source,input,"Admin");

describe("team handoff", () => {
  it("splits once per person and result, keeping the previous quarter", () => {
    const result = plan(full);
    expect(result.preview.teams.map(t=>[t.name,t.members,t.results])).toEqual([["A",1,1],["B",2,1]]);
    expect(result.preview.risks).toBe(2);
    expect(rosterFor(result.next,"2027-q1").map(t=>t.name)).toEqual(["A","B"]);
    expect(rosterFor(result.next,"2026-q4").map(t=>t.name)).toEqual(["QA"]);
  });
  it("keeps the old team in a partial split", () => {
    const p=plan({mode:"partial",teams:[{name:"C",lead:c}],people:{[a]:"qa",[b]:"qa",[c]:"new-0"},results:{one:"qa",two:"new-0"}});
    expect(p.preview.moved).toBe(1);
    expect(p.moves.map(m=>m.id)).toEqual(["two"]);
    expect(rosterFor(p.next,"2027-q1").find(t=>t.id==="qa")?.members).toEqual([b]);
  });
  it("rejects empty, duplicate, unassigned and stale destinations", () => {
    expect(()=>plan({...full,people:{}})).toThrow();
    expect(()=>plan({...full,results:{one:"qa",two:"new-0"}})).toThrow();
    expect(()=>plan({...full,teams:[full.teams[0],{name:"a",lead:b}]})).toThrow();
    expect(()=>plan({...full,results:{one:"new-0"}})).toThrow();
    expect(()=>plan({...full,mode:"transfer",teams:[],results:{one:"qa",two:"qa"}})).toThrow();
  });
  it("preserves individual KR IDs, scores, criteria and personal ownership when one Objective splits", () => {
    const original = [
      {okr_id:"O",parent_id:"",team:"QA",kr:"",objective:"Quality",owner:"Old"},
      {okr_id:"one",parent_id:"O",team:"QA",kr:"One",target:"10",score:0.8,kr_weight:40},
      {okr_id:"two",parent_id:"O",team:"QA",kr:"Two",target:"20",score:0.4,kr_weight:60},
      {okr_id:"personal",parent_id:"",team:"QA",kr:"",owner_email:c,owner:"C",objective_scope:"member",aligned_to_id:"two"}
    ].map(r=>({level:"Team" as const,objective:"Quality",owner:"Old",type:"Committed" as const,
      baseline:"",target:"",actual:"",score:null,confidence:"Green" as const,dependencies:"",risks:"",
      decisions_needed:"",source_doc_url:"",last_update:"", ...r})) as OkrRecord[];
    const after = redistributeRecords(original,team,full,plan(full),email=>email);
    expect(after.filter(r=>r.kr).map(r=>[r.okr_id,r.team,r.score,r.target,r.kr_weight])).toEqual([
      ["one","A",0.8,"10",100], ["two","B",0.4,"20",100]
    ]);
    for (const row of after.filter(r=>r.kr)) expect(after.find(o=>o.okr_id===row.parent_id)?.team).toBe(row.team);
    expect(after.find(r=>r.okr_id==="personal")).toMatchObject({owner:"C",team:"B",aligned_to_id:"two"});
    expect(original.every(r=>r.team==="QA")).toBe(true);
  });
  it("hands off only selected KRs without rewriting team memberships", () => {
    const target={...team,id:"hw",name:"Hardware",lead:b};
    const input: HandoffInput={mode:"transfer",teams:[],people:{},results:{one:"qa",two:"hw"}};
    const result=planHandoff(config,"2027-q1",[team,target],source,input,"Admin");
    expect(result.moves.map(m=>[m.id,m.target.id])).toEqual([["two","hw"]]);
    expect(result.next).toBe(config);
    expect(result.preview.moved).toBe(0);
  });
});
