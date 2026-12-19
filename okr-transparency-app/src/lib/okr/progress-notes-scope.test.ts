import { expect, it, vi } from "vitest";
import type { AdminConfig } from "../admin/config";
import { readProgressNotesForObjective, readProgressNotesInPeriod } from "./progress-notes";

const query = vi.hoisted(() => vi.fn());
vi.mock("../storage/mode", () => ({ isFirestoreStorageEnabled: () => true }));
vi.mock("../storage/firestore", () => ({ queryFirestoreCollection: query }));
vi.mock("../admin/config", () => ({ readAdminConfig: vi.fn(() => { throw new Error("Repeated config read"); }) }));

it("limits weekly reads and isolates repeated IDs across quarters and teams", async () => {
  const config = { teams: [{name: "QA", aliases: ["Legacy QA"]}] } as AdminConfig;
  const base = { periodId: "2026-q3", team: "QA", objectiveId: "O1", weekStart: "2026-09-07" };
  query.mockResolvedValueOnce([base]);
  expect(await readProgressNotesInPeriod(base.periodId, { config })).toEqual([base]);
  expect(query).toHaveBeenCalledWith("okrProgressNotes", "periodId", "2026-q3");
  query.mockResolvedValueOnce([
    { ...base, team: "Legacy QA" }, { ...base, team: "Hardware" }, { ...base, periodId: "2026-q4" }
  ]);
  expect(await readProgressNotesForObjective("QA", base.periodId, "O1", { config })).toEqual([base]);
  expect(query).toHaveBeenLastCalledWith("okrProgressNotes", "objectiveId", "O1");
});
