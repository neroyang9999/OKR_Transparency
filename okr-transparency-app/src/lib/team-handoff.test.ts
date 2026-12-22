import { describe, expect, it } from "vitest";
import type { AdminConfig } from "./admin/config";
import { defaultDestination, planHandoff, type HandoffInput, type HandoffKr, type HandoffSource } from "./team-handoff";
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
const results = ["one","two"].map(id => ({id,title:id,score:60,owner:a,email:a,named:false,risk:true,decision:false}));
const source = {team,results,month:1,personal:0,version:"v1",native:true};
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

describe("workspace handoff ownership", () => {
  const kr = (id: string, email: string, named = true): HandoffKr => ({ id, title:id, score:null, owner:email, email, named, risk:false, decision:false });
  const hw = {id:"hw",name:"Hardware",lead:"d@example.org",members:["e@example.org"],color:"rose"};
  const ops = {id:"ops",name:"Ops",lead:"e@example.org",members:[],color:"amber"};
  const staff: AdminConfig = { ...config, users:[...users, ...[hw.lead, ops.lead].map(email => ({...users[0],email,displayName:email,teams:[]}))] };
  const rows = [kr("lead-run",a,false), kr("b1",b), kr("c1",c)];
  const own: HandoffSource = {...source,results:rows};
  const run = (input: Partial<HandoffInput>, from = own) => planHandoff(staff,"2027-q1",[team,hw,ops],from,
    {mode:"full",teams:[],people:{},results:{},...input} as HandoffInput,"Admin");
  const owners = (p: ReturnType<typeof run>) => Object.fromEntries(p.preview.moves.map(m=>[m.id,m.owner]));

  it("spreads a team over two existing teams, keeping their lead, name, colour and members", () => {
    const p = run({teams:[{id:"hw",name:"Renamed",lead:a},{id:"ops",name:"",lead:""}],
      people:{[a]:"hw",[b]:"hw",[c]:"ops"}, results:{"lead-run":"hw",b1:"hw",c1:"ops"}});
    expect([...p.destinations.values()]).toEqual([{...hw,members:["e@example.org",a,b]},{...ops,members:[c]}]);
    expect(p.created).toEqual([]);
    expect(owners(p)).toEqual({"lead-run":hw.lead,b1:b,c1:c});
    expect(p.preview.toLead).toBe(1);
    expect(p.preview.moves[0]).toMatchObject({id:"lead-run",changed:true,previous:a});
  });
  it("mixes new and existing teams up to four", () => {
    const p = run({teams:[{name:"C",lead:c},{id:"hw",name:"",lead:""}], people:{[a]:"hw",[b]:"new-0",[c]:"new-0"},
      results:{"lead-run":"hw",b1:"hw",c1:"new-0"}});
    expect(p.preview.teams.map(t=>[t.name,t.members,t.results])).toEqual([["C",2,1],["Hardware",3,2]]);
    expect(owners(p)).toEqual({"lead-run":hw.lead,b1:hw.lead,c1:c});
    const many = (n: number) => ({teams:Array.from({length:n},(_,i)=>({name:"T"+i,lead:staff.users[i%5].email}))});
    expect(()=>run(many(5))).toThrow("数量");
    expect(()=>run(many(0))).toThrow("数量");
  });
  it("rejects invalid destinations", () => {
    const everyone = (id: string) => ({people:{[a]:id,[b]:id,[c]:id},results:{"lead-run":id,b1:id,c1:id}});
    const to = (...ids: string[]) => ids.map(id=>({id,name:"",lead:""}));
    expect(()=>run({teams:to("qa"),...everyone("qa")})).toThrow("不存在或已撤销");
    expect(()=>run({teams:to("gone"),...everyone("gone")})).toThrow("不存在或已撤销");
    expect(()=>run({teams:to("hw","hw"),...everyone("hw")})).toThrow("重复");
    expect(()=>run({teams:to("hw","ops"),...everyone("hw")})).toThrow("Ops 没有分到成员或 KR");
    expect(()=>run({teams:to("hw"),...everyone("ops")})).toThrow();
    expect(()=>run({mode:"partial",teams:to("hw"),people:{[a]:"qa",[b]:"hw",[c]:"qa"},results:{"lead-run":"qa",b1:"hw",c1:"qa"}})).toThrow("只能拆分到新团队");
    const people = {[a]:"hw",[b]:"hw"};
    expect(()=>run({teams:to("hw"),...everyone("hw"),people})).toThrow("每位成员");
  });
  it("keeps older quarters on two new teams and hands every KR to the lead", () => {
    const old = {...own,native:false,results:rows.map(r=>({...r,named:false}))};
    expect(()=>run({teams:[{id:"hw",name:"",lead:""},{name:"B",lead:b}]},old)).toThrow("只能拆分到新团队");
    expect(()=>run({teams:[{name:"B",lead:b}]},old)).toThrow("数量");
    const p = run({teams:[{name:"A",lead:a},{name:"B",lead:b}],people:{[a]:"new-0",[b]:"new-1",[c]:"new-1"},
      results:{"lead-run":"new-0",b1:"new-1",c1:"new-1"}},old);
    expect(owners(p)).toEqual({"lead-run":a,b1:b,c1:b});
  });
  it("transfers to the owner only when they already belong to the receiving team", () => {
    const from = {...own,results:[kr("mine",hw.members[0]),kr("b1",b)]};
    const p = run({mode:"transfer",results:{mine:"hw",b1:"hw"}},from);
    expect(owners(p)).toEqual({mine:hw.members[0],b1:hw.lead});
    expect(p.preview.toLead).toBe(1);
  });
  it("gives a KR that stays to the old lead when its owner leaves, and leaves other KRs alone", () => {
    const from = {...own,results:[...rows,kr("elsewhere",hw.lead),{...kr("gone",""),owner:"Left"}]};
    const p = run({mode:"partial",teams:[{name:"B",lead:b}],people:{[a]:"qa",[b]:"new-0",[c]:"qa"},
      results:{"lead-run":"qa",b1:"qa",c1:"qa",elsewhere:"qa",gone:"qa"}},from);
    expect(owners(p)).toEqual({b1:a});
    expect(p.preview.summary).toContain("0 条 KR");
  });
  it("suggests the team of each owner and leaves the rest to the administrator", () => {
    const people = {[a]:"hw",[b]:"ops",[c]:""};
    const suggest = (mode: HandoffInput["mode"], from: HandoffSource) => [...rows,kr("gone","")].map(r=>defaultDestination(r,from,{mode,people}));
    expect(suggest("full",own)).toEqual(["hw","ops","",""]);
    expect(suggest("partial",own)).toEqual(["hw","ops","qa","qa"]);
    expect(suggest("full",{...own,native:false})).toEqual(["","","",""]);
    expect(defaultDestination(rows[1],own,{mode:"transfer",people:{}})).toBe("qa");
  });
  it("dissolves a team whose lead has left", () => {
    const from = {...own,team:{...team,lead:""}};
    const p = run({teams:[{id:"hw",name:"",lead:""}],people:{[b]:"hw",[c]:"hw"},results:{"lead-run":"hw",b1:"hw",c1:"hw"}},from);
    expect(owners(p)).toEqual({"lead-run":hw.lead,b1:b,c1:c});
    expect(()=>run({mode:"partial",teams:[{name:"B",lead:b}],people:{[b]:"new-0",[c]:"qa"}},from)).toThrow("负责人");
  });
});
