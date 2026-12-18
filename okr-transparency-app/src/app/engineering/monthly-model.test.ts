import { describe, expect, it } from "vitest";
import { meanOf, monthRow, quarterTime, reviewRows, summarize } from "./monthly-model";
import type { Kr, Q4Plan } from "./model";

const kr: Kr = {id:"a", owner:"A", title:"New", short:"New", goal:"New", original:"New"};
const entry = (score:number) => ({score,note:"Reported",flag:false});
const plan: Q4Plan = {
  groups: [], reports: {}, actuals: {},
  entries: {"a@10": entry(21), "a@11":entry(0), "b@10":entry(84), "b@11":entry(75)},
  references: {a:{date:"12/01",note:"A reference",source:"source"}},
  changes: {a:{kind:"替换",note:"Replaced",october:{...kr,title:"Original"}}}
};
const b = {...kr,id:"b"};

describe("Q4 reporting", () => {
  it("keeps review, elapsed-time comparisons and missing submissions separate", () => {
    const result = monthRow(b,2,11,plan.entries,plan);
    const flat = {...result, change:0, current:{...entry(25),flag:true}};
    const flagged = {...result, change:30, current:{...entry(80),flag:true}};
    const behind = {...result, change:3, current:entry(3)};
    const changed = monthRow(kr,1,11,plan.entries,plan);
    const blank = monthRow(b,2,12,plan.entries,plan);
    const rows = [result, flat, flagged, behind, changed, blank, {...blank,handedOff:true}];
    const filtered = reviewRows(rows,66);
    expect(filtered.watch).toEqual([result,flat,flagged]);
    expect(filtered.below).toEqual([flat,behind,changed]);
    expect(filtered.due).toEqual([blank]);
  });

  it("keeps the original October target and no September baseline", () => {
    expect(monthRow(kr,1,10,plan.entries,plan)).toMatchObject({kr:{title:"Original"}, prior:undefined, change:null});
  });
  it("reproduces published means without counting a replacement as a regression", () => {
    const rows = [kr,b].map((item,index)=>monthRow(item,index,11,plan.entries,plan));
    const report = summarize(rows,true);
    expect(rows[0].change).toBeNull();
    expect(report.lost).toEqual([rows[1]]);
    expect(report.flat).toHaveLength(0);
    expect(report.previous).toBe(52.5);
    expect(report.current).toBe(37.5);
    expect(report.diff).toBe(-15);
  });
  it("keeps references separate from submissions and includes an explicit zero", () => {
    const blank = monthRow(kr,1,12,plan.entries,plan);
    expect(blank.reference?.note).toBe("A reference");
    expect(summarize([blank],false)).toMatchObject({current:null,filled:[],diff:null});
    const actual = monthRow(kr,1,12,{...plan.entries,"a@12":entry(0)},plan);
    expect(actual.change).toBe(0);
    const partial = summarize([actual,monthRow(b,2,12,plan.entries,plan)],false);
    expect(partial).toMatchObject({current:0,previous:0,diff:0});
    expect(partial.filled).toHaveLength(1);
  });
  it("does not call a handoff flat or a changed goal a gain", () => {
    for (const kind of ["改写","移交"] as const) {
      const row = monthRow(kr,1,11,{"a@10":entry(0),"a@11":entry(kind==="改写"?42.5:0)},
        {...plan,changes:{a:{kind,note:kind}}});
      expect(row.change).toBeNull();
      expect(summarize([row],true).comparable).toHaveLength(0);
    }
  });
  it("does not turn a replacement into a loss when filtering to just its owner", () => {
    const only = monthRow(kr,1,11,plan.entries,plan);
    expect(summarize([only],false)).toMatchObject({current:0,previous:null,diff:null,mixed:true,lost:[]});
  });

  it("keeps 12 published KRs distinct from the eight like-for-like results and eleven December updates", () => {
    const goals = Array.from({length:12}, (_,i) => ({ ...kr, id: "kr"+i, owner: [9,10].includes(i) ? "B" : "A" }));
    const data: Q4Plan = { ...plan, changes: {
      kr8: {kind:"改写",note:""}, kr9: {kind:"改写",note:""},
      kr10: {kind:"移交",note:""}, kr11: {kind:"替换",note:""}
    }, entries: {} };
    for (const [i, goal] of goals.entries()) {
      data.entries[goal.id+"@10"] = entry(i*5);
      data.entries[goal.id+"@11"] = entry(i===9 ? 48.5 : i===10 ? 0 : (i+1)*6);
    }
    const rows = (m: number) => goals.map((goal,i) => monthRow(goal,i+1,m,data.entries,data));
    const published = summarize(rows(11),true);
    expect(published.eligible).toHaveLength(12);
    expect(published.comparable).toHaveLength(8);
    expect([published.previous,published.current,published.diff,published.comparableDiff].map(n => n?.toFixed(1)))
      .toEqual(["27.5","32.5","5.0","9.5"]);

    data.entries["kr10@12"] = entry(99);
    const december = summarize(rows(12),false);
    expect(december.eligible).toHaveLength(11);
    expect(december.eligible.filter(row => row.kr.owner === "B")).toHaveLength(1);
    expect(december.filled).toHaveLength(0);
    expect(december.previous).toBeNull();
    expect(rows(12)[10]).toMatchObject({handedOff:true,prior:entry(0),current:undefined});
    data.entries["kr9@12"] = entry(51);
    expect(summarize(rows(12),false)).toMatchObject({previous:48.5,current:51,diff:2.5});
    expect(meanOf(rows(12))).toBe(51);
  });

  it("uses the Shanghai date and caps prior reports at month end", () => {
    const today = new Date("2026-12-01T15:59:59Z");
    expect(quarterTime(12,today)).toEqual({elapsed:67,asOf:"12/1"});
    expect(quarterTime(12,new Date("2026-12-01T16:00:00Z"))).toEqual({elapsed:68,asOf:"12/2"});
    expect(quarterTime(11,today)).toEqual({elapsed:66,asOf:"11/30"});
    expect(quarterTime(12,new Date("2027-01-12"))).toEqual({elapsed:100,asOf:"12/31"});
    expect(quarterTime(1,today)).toEqual({elapsed:34,asOf:"1/31"});
  });

  it("keeps the original Q1 comparisons", () => {
    const row = monthRow(kr,1,2,{"a@1":entry(25),"a@2":entry(65)});
    expect(row.change).toBe(40);
    expect(summarize([row],false).diff).toBe(40);
  });
});
