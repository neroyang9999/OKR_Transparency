import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { latestReport, latestReports, reportNotes, reportTrend } from "./latest-report";
import { monthKey, type Entry, type Q4Plan } from "./model";

const row = { owner: "Owner", title: "Title", short: "Title", goal: "Goal", original: "Goal" };
const entry = (score: number, note: string): Entry => ({ score, note, flag: false });
const october = entry(100, "October report");
const november = entry(62.5, "November report");
const december = entry(0, "December report");
const data: Q4Plan = {
  groups: [{ id: "O1", cn: "", en: "", rows: ["a", "b", "c", "d"].map(id => ({ ...row, id })) }],
  entries: {
    "a@10": october, "a@11": november, "a@12": december,
    "b@10": october, "b@11": november, "c@10": october,
    "d@1": entry(100, "Next quarter"), "other@12": december
  },
  references: { d: { date: "12/17", note: "Reference", source: "source" } },
  reports: {}, actuals: {}, changes: {}
};

describe("latest Q4 report", () => {
  it("selects a whole entry per KR, preserving zero and ignoring references and unrelated records", () => {
    expect(latestReports(data)).toStrictEqual({
      a: { month: 12, entry: december }, b: { month: 11, entry: november },
      c: { month: 10, entry: october }, d: undefined
    });
  });

  it("falls back to a complete earlier report instead of mixing months", () => {
    for (const invalid of [
      ...[-1, 101, NaN, Infinity].map(score => entry(score, "Invalid")),
      entry(70, "   "), { ...december, simulated: true }
    ]) {
      const entries = { ...data.entries, "a@12": invalid };
      expect(latestReport({ ...data, entries }, "a")).toEqual({ month: 11, entry: november });
    }
  });

  it("never reuses October for a changed target and ignores post-handoff entries", () => {
    for (const kind of ["改写", "替换", "移交"] as const) {
      const change = { kind, note: "Changed in November" };
      const reports = latestReports({ ...data, changes: { a: change, b: change, c: change } });
      expect(reports.a?.entry).toBe(kind === "移交" ? november : december);
      expect(reports.b?.entry).toBe(november);
      expect(reports.c).toBeUndefined();
    }
  });
});

const snapshot = ".local-preview/q4-plan.json";
it.skipIf(!existsSync(snapshot))("matches the published Q4 average and updates only the submitted KR", () => {
  const plan: Q4Plan = JSON.parse(readFileSync(snapshot, "utf8"));
  const reports = latestReports(plan);
  const all = Object.values(reports);
  expect(all).toHaveLength(12);
  expect(all.every(report => report?.month === 11)).toBe(true);
  expect((all.reduce((sum, report) => sum + report!.entry.score, 0) / all.length).toFixed(1)).toBe("37.8");

  const id = plan.groups[0].rows[0].id;
  const entries = { ...plan.entries, [monthKey(id, 12)]: december };
  const mixed = latestReports({ ...plan, entries });
  expect(mixed[id]).toEqual({ month: 12, entry: december });
  expect(Object.values(mixed).filter(report => report?.month === 11)).toHaveLength(11);
});

describe("Q4 month trend", () => {
  it("shows all three months and marks a comparable drop", () => {
    expect(reportTrend(data, "a", false)).toBe("100 → 62.5 → 0");
    expect(reportNotes(data, "a", false)).toEqual(["比 11 月低 62.5 分"]);
    expect(reportTrend(data, "b", true)).toBe("100 → 62.5 → due");
    expect(reportNotes(data, "b", true)).toEqual(["37.5 pts below Oct"]);
    expect(reportNotes(data, "c", false)).toEqual([]);
    expect(reportNotes(data, "d", false)).toEqual([]);
  });
  it("leaves October out once the target changed and stops at a handoff", () => {
    const changed: Q4Plan = { ...data, changes: { b: { kind: "改写", note: "" }, a: { kind: "移交", note: "" } } };
    expect(reportTrend(changed, "b", false)).toBe("— → 62.5 → 待填");
    expect(reportNotes(changed, "b", false)).toEqual([]);
    expect(reportTrend(changed, "a", false)).toBe("— → 62.5 → 移交");
  });
  it("says when nothing moved for three months", () => {
    const zero = entry(0, "No result");
    const flat: Q4Plan = { ...data, entries: { "a@10": zero, "a@11": zero, "a@12": zero } };
    expect(reportNotes(flat, "a", false)).toEqual(["连续三个月为 0"]);
  });
});
