import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readProgressNotesForObjective, writeProgressNote } from "../../../lib/okr/progress-notes";
import { readPeriodRecords, updatePublishedRecordProgress } from "../../../lib/okr/drafts";
import * as admin from "../../../lib/admin/config";
import { GET, PUT } from "./route";

vi.mock("../../../lib/okr/drafts", () => ({
  readPeriodRecords: vi.fn(async () => [{
    okr_id: "SW-O1",
    parent_id: "",
    level: "Team",
    team: "Software",
    objective: "Objective",
    kr: "",
    type: "Committed",
    owner: "Admin Token",
    baseline: "",
    target: "",
    actual: "",
    score: null,
    confidence: "Green",
    dependencies: "",
    risks: "",
    decisions_needed: "",
    source_doc_url: "page-edit",
    last_update: "2026-06-17"
  }]),
  updatePublishedRecordProgress: vi.fn()
}));

vi.mock("../../../lib/okr/progress-notes", async importOriginal => ({
  ...await importOriginal<typeof import("../../../lib/okr/progress-notes")>(),
  readProgressNotesForObjective: vi.fn(async () => []),
  writeProgressNote: vi.fn(async (input) => ({
    team: input.team,
    periodId: input.periodId,
    objectiveId: input.objectiveId,
    weekStart: input.weekStart ?? "2026-06-15",
    summary: input.summary,
    status: input.status ?? "Yellow",
    risks: input.risks ?? "",
    nextSteps: input.nextSteps ?? "",
    actual: input.actual ?? "",
    progress: input.progress ?? null,
    evidenceUrl: input.evidenceUrl ?? "",
    updatedBy: input.updatedBy ?? "Lead",
    updatedAt: "2026-06-17T08:00:00.000Z"
  }))
}));

describe("/api/progress-notes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects unauthorized GET requests", async () => {
    const response = await GET(new NextRequest("http://localhost/api/progress-notes"));
    await expect(response.json()).resolves.toEqual({ error: "Login required" });
    expect(response.status).toBe(401);
  });

  it("rejects authorized GET requests without required identifiers", async () => {
    const response = await GET(new NextRequest("http://localhost/api/progress-notes", {
      headers: {
        "x-admin-token": "dev-admin-token"
      }
    }));
    await expect(response.json()).resolves.toEqual({ error: "team, period, and objective are required" });
    expect(response.status).toBe(400);
  });

  it("blocks both reads and writes when weekly progress is disabled", async () => {
    const config = await admin.readAdminConfig();
    const mock = vi.spyOn(admin, "readAdminConfig").mockResolvedValue({
      ...config, settings: { ...config.settings, allowProgressNotes: false }
    });
    try {
      const headers = { "x-admin-token": "dev-admin-token" };
      const url = "http://localhost/api/progress-notes?team=Software&period=2026-q3&objective=SW-O1";
      expect((await GET(new NextRequest(url, { headers }))).status).toBe(403);
      expect((await PUT(new NextRequest(url, { headers, method: "PUT",
        body: JSON.stringify({ team: "Software", periodId: "2026-q3", objectiveId: "SW-O1", summary: "test" })
      }))).status).toBe(403);
      expect(readProgressNotesForObjective).not.toHaveBeenCalled();
      expect(writeProgressNote).not.toHaveBeenCalled();
    } finally {
      mock.mockRestore();
    }
  });

  it.each(["team=Software&period=unknown&objective=SW-O1", "team=Software&period=2026-q3&objective=missing",
    "team=Unknown&period=2026-q3&objective=SW-O1"])("does not serve unrelated notes for %s", async query => {
    const response = await GET(new NextRequest("http://localhost/api/progress-notes?" + query, {
      headers: { "x-admin-token": "dev-admin-token" }
    }));
    expect(response.status).toBe(404);
    expect(readProgressNotesForObjective).not.toHaveBeenCalled();
  });

  it("returns objective weekly notes", async () => {
    vi.mocked(readProgressNotesForObjective).mockResolvedValueOnce([
      {
        team: "Software",
        periodId: "2026-q3",
        objectiveId: "SW-O1",
        weekStart: "2026-06-15",
        summary: "Weekly update",
        status: "Yellow",
        risks: "",
        nextSteps: "",
        actual: "",
        progress: null,
        evidenceUrl: "",
        updatedBy: "Lead",
        updatedAt: "2026-06-17T08:00:00.000Z"
      }
    ]);

    const response = await GET(new NextRequest("http://localhost/api/progress-notes?team=Software&period=2026-q3&objective=SW-O1", {
      headers: {
        "x-admin-token": "dev-admin-token"
      }
    }));
    await expect(response.json()).resolves.toEqual({
      notes: [expect.objectContaining({ objectiveId: "SW-O1", summary: "Weekly update" })]
    });
    expect(response.status).toBe(200);
  });

  it("rejects unauthorized PUT requests", async () => {
    const response = await PUT(new NextRequest("http://localhost/api/progress-notes", {
      method: "PUT",
      body: JSON.stringify({ team: "Software", periodId: "2026-q3", objectiveId: "SW-O1", summary: "Update" })
    }));

    await expect(response.json()).resolves.toEqual({ error: "Login required" });
    expect(response.status).toBe(401);
  });

  async function submitKr(patch: Record<string, unknown>) {
    const [row] = (await readPeriodRecords("2026-q3"))!;
    vi.mocked(readPeriodRecords).mockResolvedValueOnce([{...row,kr:"KR",risks:"existing risk",score:0.4}]);
    return PUT(new NextRequest("http://localhost/api/progress-notes", {
      method:"PUT", headers:{"content-type":"application/json","x-admin-token":"dev-admin-token"},
      body:JSON.stringify({team:"Software",periodId:"2026-q3",objectiveId:"SW-O1",summary:"Updated",status:"Green",progress:60,...patch})
    }));
  }

  it.each([{}, {risks:""}, {risks:"   "}])("does not clear a risk on an ordinary check-in %o", async patch => {
    const response = await submitKr(patch);
    expect(response.status).toBe(200);
    expect((await response.json()).note.risks).toBe("existing risk");
  });

  it("clears a risk only when its previous value is confirmed", async () => {
    const response = await submitKr({risks:"",clearRisks:true,previousRisks:"existing risk"});
    expect(response.status).toBe(200);
    expect((await response.json()).note.risks).toBe("");
    expect(updatePublishedRecordProgress).toHaveBeenCalledWith(expect.objectContaining({risks:""}));
  });

  it("rejects stale risk clears and invalid notes before writing progress", async () => {
    expect((await submitKr({risks:"",clearRisks:true,previousRisks:"older"})).status).toBe(409);
    expect((await submitKr({summary:""})).status).toBe(422);
    expect((await submitKr({evidenceUrl:"invalid"})).status).toBe(422);
    expect(updatePublishedRecordProgress).not.toHaveBeenCalled();
    expect(writeProgressNote).not.toHaveBeenCalled();
  });

  it("writes weekly progress for authorized PUT requests", async () => {
    const response = await PUT(new NextRequest("http://localhost/api/progress-notes", {
      method: "PUT",
      headers: {
        "content-type": "application/json",
        "x-admin-token": "dev-admin-token"
      },
      body: JSON.stringify({
        team: "Software",
        periodId: "2026-q3",
        objectiveId: "SW-O1",
        weekStart: "2026-06-15",
        summary: "Final weekly update",
        status: "Green",
        risks: "None",
        nextSteps: "Continue"
      })
    }));

    await expect(response.json()).resolves.toEqual({
      note: expect.objectContaining({
        objectiveId: "SW-O1",
        weekStart: "2026-06-15",
        summary: "Final weekly update",
        status: "Green"
      })
    });
    expect(response.status).toBe(200);
    expect(writeProgressNote).toHaveBeenCalledWith(expect.objectContaining({
      objectiveId: "SW-O1",
      summary: "Final weekly update",
      status: "Green"
    }), { previousNoteAt: null });
  });
});
