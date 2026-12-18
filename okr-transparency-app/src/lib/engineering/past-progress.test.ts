import { describe, expect, it } from "vitest";
import { comparableChange, matchingTeam, reportDelta, reportSummary, archiveRows, closingMean, type PastKr } from "./past-progress";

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

  it("uses the original KR number and goal before showing a score, including unnumbered rows", () => {
    const team = { name:"Example",objectives:[{ title:"O3: Scope", results:[
      {text:"[80%]KR4: Goal"}, {text:"Other"}, {text:"KR8: New wording"}
    ] }] };
    const report = {name:team.name,label:team.name,sources:[],objectives:[],items:[
      {...row([30,80,80],3),kr:4}, {...row([40,50,0],3),kr:2,goal:"Other"}, {...row([10,20,75],3),kr:8}
    ]};
    const results = archiveRows(team,report)[0].rows;
    expect(results.map(r=>r.id)).toEqual(["O3-KR4","O3-KR2","O3-KR8"]);
    expect(results.map(r=>r.score)).toEqual([80,0,null]);
    expect(closingMean(results)).toBeNull();
    expect(closingMean(results.slice(0,2))).toBe(40);
    expect(matchingTeam(["Hardware Engineering"],"Hardware")).toBe("Hardware Engineering");
  });

  it("keeps a missing third month empty and never averages a weekly reference with a closing score", () => {
    const team = {name:"Example",objectives:[{title:"O1",results:[{text:"Goal"},{text:"Goal"},{text:"Goal"}]}]};
    const reference = row([50,80,90]);
    reference.entries[2]!.conflict = {score:50,analysis:"Verify",actual:""};
    const report = {name:team.name,label:team.name,sources:[],objectives:[],items:[
      reference, {...row([20,30,null]),kr:2}, {...row([80,96,125]),kr:3}
    ]};
    const results = archiveRows(team,report)[0].rows;
    expect(results.map(r=>r.score)).toEqual([90,null,125]);
    expect(results[0].status).toBe("reference");
    expect(results[1].item?.entries[1]?.score).toBe(30);
    expect(closingMean([results[0],results[2]])).toBeNull();
    expect(closingMean([results[2]])).toBe(125);
  });
});
