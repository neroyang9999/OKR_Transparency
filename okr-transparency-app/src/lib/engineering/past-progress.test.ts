import { describe, expect, it } from "vitest";
import { comparableChange, matchingTeam, reportDelta, reportSummary, selectHistoryTeam, splitObjectives, type PastKr, type PastTeam } from "./past-progress";

function row(values: (number | null)[], o = 1): PastKr {
  return {
    o, kr: 1, goal: "Goal", title: "Test",
    entries: values.map(score => ({ score, target: "Target", note: "", actual: "", analysis: "" }))
  };
}

describe("historical engineering results", () => {
  it("averages listed KRs equally, retaining zero and overachievement", () => {
    const masterOnly = { ...row([]), omitted: true };
    expect(reportSummary([row([0]), row([110]), row([125]), masterOnly], 0))
      .toMatchObject({ mean: 235/3, count: 3, listed: 3 });
    expect(reportSummary([masterOnly], 0).mean).toBeNull();
  });

  it("does not silently put missing or split regional results into averages", () => {
    const split = row([null, null]);
    split.entries[1]!.raw = "NA 100%, AP 0";
    expect(reportSummary([row([30, 55]), split], 1).mean).toBeNull();
    expect(reportSummary([row([30]), row([10, 20])], 1).mean).toBeNull();
    expect(reportDelta(split, 1)).toBeNull();
  });

  it("reports a weekly reference on its own, never in a mixed total or delta", () => {
    const hardware = row([86, 86]);
    hardware.entries[1]!.conflict = { score: 14, actual: "1", analysis: "" };
    expect(reportSummary([hardware], 1)).toMatchObject({mean: 86, reference: true});
    expect(reportSummary([hardware, row([50, 100])], 1).mean).toBeNull();
    expect(reportDelta(hardware, 1)).toBeNull();
  });

  it("excludes redefined targets from individual changes", () => {
    const kr = row([70, 0, 45.5]);
    kr.entries[1]!.change = "Different scope";
    expect(reportDelta(kr, 0)).toBeNull();
    expect(reportDelta(kr, 1)).toBeNull();
    expect(reportDelta(kr, 2)).toBe(45.5);
    expect(comparableChange([kr,row([40,60])], 1)).toEqual({count:1, delta:20});
    expect(comparableChange([kr,row([40,60])], 2)).toEqual({count:1, delta:null});
  });

  it("retains source scores but does not treat a disputed score as an improvement", () => {
    const kr = row([30,30,75]);
    kr.entries[2]!.review = {kind:"basis", zh:"评分口径待核", en:"Check scoring"};
    expect(reportDelta(kr, 1)).toBe(0);
    expect(reportDelta(kr, 2)).toBeNull();
    expect(reportSummary([kr], 2)).toMatchObject({mean:75, count:1, reference:false});
    expect(comparableChange([kr], 2)).toEqual({count:0, delta:null});
    expect(comparableChange([kr,row([0,80,70])], 2)).toEqual({count:1, delta:-10});
  });

  it("synchronizes the plan and report filters, including a team with no separate report", () => {
    const q = new URLSearchParams("lang=en&month=8&group=Software&scope=Hardware");
    selectHistoryTeam(q, "Software", true);
    expect(q.get("scope")).toEqual("Software");
    selectHistoryTeam(q, "Advanced Technology", true);
    selectHistoryTeam(q, q.get("scope")!, false);
    expect(Object.fromEntries(q)).toEqual({lang:"en",month:"8",tab:"plan",group:"Advanced Technology"});
    selectHistoryTeam(q, "AI Team", true);
    expect(q.get("scope")).toBe("AI Team");
    expect(matchingTeam(["Software","Hardware","Advanced Technology"],q.get("group"))).toBeUndefined();
    selectHistoryTeam(q, "", true);
    expect(Object.fromEntries(q)).toEqual({lang:"en",month:"8",tab:"monthly"});
  });

  it("splits on objective boundaries without duplicating KRs", () => {
    const team: PastTeam = { name:"Team",label:"Team",sources:[],
      objectives:[1,2,3].map(n=>({title:String(n),original:""})),
      items:[1,1,2,2,2,3,3].map(n=>row([5,10,15],n)) };
    const columns = splitObjectives([team]);
    expect(columns).toHaveLength(2);
    expect(columns.flat().map(g=>g.number)).toEqual([1,2,3]);
    expect(columns.flatMap(c=>c.flatMap(g=>g.items))).toEqual(team.items);
  });
});
