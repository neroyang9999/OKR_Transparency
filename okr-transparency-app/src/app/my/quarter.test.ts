import { expect, it } from "vitest";
import { quarterToPlan, type ActionQuarter } from "./quarter";

const q4: ActionQuarter = { id: "2026-q4", source: "engineering", status: "locked" };
const q3: ActionQuarter = { id: "2026-q3", source: "team", teamStatus: "active", hasBoard: true };
const q1: ActionQuarter = { id: "2027-q1", source: "workspace", status: "setting" };

it("points from the quarter in progress to the one being planned", () => {
  expect(quarterToPlan([q1, q4, q3], "2026-q4")?.id).toBe("2027-q1");
  // A page that names no quarter shows the one in progress.
  expect(quarterToPlan([q1, q4, q3])?.id).toBe("2027-q1");
  expect(quarterToPlan([q1, { ...q4, teamStatus: "closing" }], "2026-q4")?.id).toBe("2027-q1");
  expect(quarterToPlan([{ ...q1, id: "2027-q2" }, q1, q4], "2026-q4")?.id).toBe("2027-q1");
});
it("stays away from archived quarters and from the workspace itself", () => {
  expect(quarterToPlan([q1, q4, q3], "2026-q3")).toBeUndefined();
  expect(quarterToPlan([q1, { ...q4, teamStatus: "locked" }], "2026-q4")).toBeUndefined();
  expect(quarterToPlan([q1, q4], "2027-q1")).toBeUndefined();
});
it("ends once a workspace quarter has started, or when there is none", () => {
  for (const status of ["active", "closing", "locked"] as const) expect(quarterToPlan([{ ...q1, status }, q4], "2026-q4")).toBeUndefined();
  expect(quarterToPlan([{ ...q1, id: "2027-q2" }, { ...q1, status: "active" }, { ...q4, teamStatus: "closing" }], "2026-q4")).toBeUndefined();
  expect(quarterToPlan([q4, q3], "2026-q4")).toBeUndefined();
});
