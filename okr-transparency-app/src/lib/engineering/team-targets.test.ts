import { describe, expect, it, vi } from "vitest";
import { engineeringTargets } from "./team-targets";
import { engineeringLive } from "./preview";
import { readLiveMonths } from "./live-months";

const groups = vi.hoisted(() => [{
  id: "O1", cn: "可靠性", en: "Reliability",
  rows: [{id:"K1", title:"现场问题", original:"Issues", owner:"Team", goal:"per IPC"}]
}]);
vi.mock("./preview", () => ({
  previewDir: ".",
  engineeringLive: vi.fn(() => true),
  plan: () => ({groups, teams:[{team:"Preview only"}]}),
  q4Plan: () => ({groups, changes:{}, entries:{}})
}));
vi.mock("./live-months", () => ({readLiveMonths: vi.fn(async () => ({}))}));

describe("read-only Engineering targets", () => {
  it("namespaces IDs by quarter, without reading progress for validation or including preview teams", async () => {
    for (const period of ["2026-q4","2027-q1"]) {
      const [o, kr, extra] = await engineeringTargets(period, false);
      expect(o.okr_id).toBe(`ENG-${period}-O1`);
      expect(kr).toMatchObject({okr_id:`ENG-${period}-K1`, parent_id:o.okr_id, target:"per IPC", team:"Engineering"});
      expect(extra).toBeUndefined();
    }
    expect(readLiveMonths).not.toHaveBeenCalled();
  });
  it("retains the catalog without reporting stale progress if monthly data is unavailable", async () => {
    vi.mocked(readLiveMonths).mockRejectedValueOnce(new Error("unavailable"));
    const [, kr] = await engineeringTargets("2026-q4");
    expect(kr).toMatchObject({okr_id:"ENG-2026-q4-K1", score:null});
  });

  it("never substitutes a different quarter or a disabled board", async () => {
    expect(await engineeringTargets("2026-q3")).toEqual([]);
    vi.mocked(engineeringLive).mockReturnValueOnce(false);
    expect(await engineeringTargets("2026-q4")).toEqual([]);
  });
});
