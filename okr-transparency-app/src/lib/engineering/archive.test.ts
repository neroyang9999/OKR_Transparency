import { existsSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flagDiscrepancies, quarterChoices, readArchive, readPastProgress } from "./archive";
import { comparableChange, reportDelta, reportSummary, type PastKr } from "./past-progress";
import { quarterStatus } from "../../app/engineering/model";

const archive = [
  { period: "2026-q4", source: "master", teams: [{ name: "System & Infra", objectives: [] }] },
  { period: "2026-q3", source: "master", teams: [{ name: "System & Infra", objectives: [] }] },
  { period: "2026-q2", source: "master", teams: [{ name: "Hardware", objectives: [] }] }
];

describe("Engineering quarter picker", () => {
  it("keeps the phase separate from the snapshot's read-only access", () => {
    expect(quarterStatus("2026-q4", false)).toBe("进行中");
    expect(quarterStatus("2027-q1", false)).toBe("规划中");
    expect(quarterStatus("2027-q1", true)).toBe("Planning");
    expect(quarterStatus("2026-q3", false)).toBe("已归档");
    expect(quarterStatus("2026-q4", true, true)).toBe("In progress");
  });

  it("carries the selected group between matching archives but never into a standalone Engineering board", () => {
    expect(quarterChoices(archive, true, "System & Infra").map(item => item.href)).toEqual([
      "/engineering?period=2027-q1&lang=en",
      "/engineering?period=2026-q4&lang=en",
      "/engineering?period=2026-q3&group=System+%26+Infra&lang=en",
      "/engineering?period=2026-q2&lang=en"
    ]);
  });

  it("keeps the current board available without an archive", () => {
    expect(quarterChoices([], false)).toEqual([{ id: "2027-q1", href: "/engineering?period=2027-q1" }]);
  });

  it("preserves a team across known name variants", () => {
    expect(quarterChoices(archive,false,"Hardware Engineering").at(-1)).toEqual({
      id:"2026-q2", teams:["Hardware"], href:"/engineering?period=2026-q2&group=Hardware"
    });
  });
});

it("detects only matched source discrepancies without relying on a private snapshot", () => {
  const entry = (score: number, actual: string, target = "80%") => ({score, actual, target, analysis:"", note:""});
  const row = { o:1, kr:1, title:"Test", goal:"Sample", owner:"A" };
  const items: PastKr[] = [
    {...row, entries:[null, entry(40,"2/5"), entry(50,"40%")]},
    {...row, kr:2, entries:[null, entry(40,"2/5"), entry(50,"50%")]},
    {...row, kr:3, entries:[null, entry(10,""), entry(20,"","Target [B]")]},
    {...row, kr:4, owner:"B", entries:[null, entry(30,""), entry(60,"")]}
  ];
  const team = { name:"Example", label:"Example", items, objectives:[], sources:[] };
  const results = [{text:"[70%]KR4: Sample"}, {text:"[70%]KR2: Unrelated"}];
  flagDiscrepancies("2024-q3", {start:7,teams:[team]}, [{name:team.name,objectives:[{title:"O1",results}]}]);
  expect(items.map(item => item.entries[2]?.review?.kind)).toEqual(["basis",undefined,"owner","score"]);
  expect(items[3].entries[2]?.review?.zh).toContain("Master 标注 [70%]，9 月月报为 60%");
  expect(items.map(item => reportDelta(item,2))).toEqual([null,10,10,null]);
  expect(reportSummary(items,2).mean).toBe(45);
});

describe.skipIf(!existsSync(".local-preview/history-progress.json"))("local historical reports", () => {
  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("OKR_STORAGE", "file");
    vi.stubEnv("OKR_ENGINEERING_PREVIEW", "1");
    vi.stubEnv("K_SERVICE", "");
  });
  afterEach(() => vi.unstubAllEnvs());

  async function quarter(id: string) {
    const master = (await readArchive()).find(q => q.period === id)!;
    const data = (await readPastProgress(id, master.teams))!;
    return {data, all:data.teams.flatMap(t => t.items)};
  }

  it("retains reported scores but excludes conflicting measurements from changes", async () => {
    const {all} = await quarter("2026-q2");
    const disputed = all.filter(item => item.entries[2]?.review?.kind === "basis");
    expect(disputed).toHaveLength(1);
    const [,prior,final] = disputed[0].entries;
    for (const entry of [prior!, final!]) {
      expect(final!.review?.zh).toContain(entry.actual);
      expect(final!.review?.zh).toContain(entry.score + "%");
    }
    expect(reportDelta(disputed[0],2)).toBeNull();
    const scores = all.filter(item => !item.omitted).map(item => item.entries[2]!.score!);
    expect(reportSummary(all,2).mean).toBeCloseTo(scores.reduce((a,b) => a+b,0) / scores.length);
    for (const index of [1,2]) {
      const pairs = all.filter(item => !item.omitted && !item.entries[index]?.change &&
        !item.entries[index]?.review && item.entries[index-1]?.score != null && item.entries[index]?.score != null);
      const total = pairs.reduce((sum,item) => sum + item.entries[index]!.score! - item.entries[index-1]!.score!,0);
      expect(comparableChange(all,index)).toEqual({count:pairs.length,delta:expect.closeTo(total / pairs.length,3)});
    }
  });

  it("preserves both bylines and compares the scores for owner-only differences", async () => {
    const {all} = await quarter("2026-q1");
    for (const index of [0,1,2]) {
      const rows = all.filter(item => item.entries[index]?.review?.kind === "owner");
      expect(rows).toHaveLength(2);
      for (const item of rows) {
        const entry = item.entries[index]!;
        expect(entry.review!.zh).toContain(`Master 署名 ${item.owner}，月报署名 ${entry.target.match(/\[([^\]]+)\]\s*$/)?.[1]}`);
        if (index) expect(reportDelta(item,index)).toBe(entry.score! - item.entries[index-1]!.score!);
      }
    }
  });

  it("excludes unlisted goals and conflicting closing scores from the comparison", async () => {
    const {all} = await quarter("2025-q4");
    const listed = all.filter(item => !item.omitted);
    expect(listed.length).toBeLessThan(all.length);
    expect(reportSummary(all,2)).toMatchObject({
      listed:listed.length, count:listed.length, reviews:[{kind:"score"}]
    });
    expect(comparableChange(all,2).count).toBe(listed.length - 1);
  });

  it("shows only the three primary teams in the two historical quarters", async () => {
    const archive = await readArchive();
    for (const id of ["2026-q2","2026-q3"]) {
      const q = archive.find(item => item.period === id)!;
      expect(q.teams.map(t => t.name)).toEqual(id === "2026-q2"
        ? ["Software","Hardware Engineering","Advanced Technologies"]
        : ["Software","Hardware","Advanced Technology"]);
      expect(q.source).toBeFalsy();
      expect(q.teams.some(t => t.source)).toBe(false);
    }
    expect(archive.find(q => q.period === "2026-q4")!.teams).toHaveLength(12);
  });

  it("only displays the disputed Q3 Hardware monthly scores inside details", async () => {
    const {data,all} = await quarter("2026-q3");
    const hardware = data.teams.find(t => t.name === "Hardware")!;
    expect(hardware.sources[2]).toBe(data.conflictSource);
    expect(hardware.items).toHaveLength(9);
    for (const item of hardware.items) {
      expect(item.entries[2]?.conflict).toBeUndefined();
      expect(item.entries[2]?.reportedScore).toBeTypeOf("number");
      expect(item.entries[2]?.score).toBeNull();
    }
    expect(reportSummary(all,2)).toMatchObject({mean:null,references:0});
  });

  it("has an English heading for each Chinese archive heading and each monthly card", async () => {
    for (const master of await readArchive()) {
      for (const team of master.teams) for (const o of team.objectives) {
        if (/\p{Script=Han}/u.test(o.title)) expect(o.summary).toBeTruthy();
        for (const r of o.results) if (/\p{Script=Han}/u.test(r.text)) expect(r.summary).toBeTruthy();
      }
      const data = await readPastProgress(master.period, master.teams);
      if (!data) continue;
      for (const team of data.teams) {
        for (const objective of team.objectives) expect(data.english?.[objective.title]).toBeTruthy();
        for (const item of team.items) {
          expect(data.english?.[item.title]).toBeTruthy();
          for (const e of item.entries) {
            if (e?.title) expect(data.english?.[e.title]).toBeTruthy();
            if (e) expect(e.analysis || e.actual).toBeTruthy();
          }
        }
      }
    }
  });
});
