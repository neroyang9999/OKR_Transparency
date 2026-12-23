import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

const mocks = vi.hoisted(() => ({ authorize: vi.fn(), records: vi.fn(), notes: vi.fn(), byObjective: vi.fn(), firestore: vi.fn() }));
vi.mock("../../../../lib/admin/api-access", () => ({requireApiAccess: mocks.authorize}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock("../../../../lib/okr/drafts", () => ({readPeriodRecords: mocks.records}));
vi.mock("../../../../lib/storage/mode", () => ({isFirestoreStorageEnabled: mocks.firestore}));
vi.mock("../../../../lib/okr/progress-notes", () => ({
  readProgressNotesInPeriod: mocks.notes, readProgressNotesForObjective: mocks.byObjective
}));
vi.mock("../../../../lib/admin/person-names", () => ({
  loadPersonNames: async () => ({user: () => ({zh:"林", en:"Lin"})})
}));

const config = {
  teams:[{name:"QA", enabled:true}, {name:"AI", enabled:true}],
  users:[{email:"lin@example.org", enabled:true, teams:["QA"]}],
  defaultPeriodId:"q3",
  periods:[{id:"q3", shortLabel:"Q3", status:"active"}, {id:"q4", status:"planned"}],
  settings:{allowProgressNotes:true,defaultLanguage:"zh"}
};

const request = (team = "QA", period = "q3") => new NextRequest(
  `http://localhost/api/okrs/member-preview?team=${team}&period=${period}&member=lin%40example.org&lang=en`
);

describe("member preview", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authorize.mockResolvedValue({ok:true,config,access:{role:"user"}});
  });

  it("requires login and rejects a hidden period or a team mismatch without a fallback", async () => {
    mocks.authorize.mockResolvedValueOnce({ok:false,response:new Response(null,{status:401})});
    expect((await GET(request())).status).toBe(401);
    expect((await GET(request("QA","q4"))).status).toBe(404);
    expect((await GET(request("AI"))).status).toBe(404);
    expect(mocks.records).not.toHaveBeenCalled();
  });

  it("returns the published member's translated objectives and results only", async () => {
    const row = {okr_id:"o",kr:"",team:"QA",owner_email:"lin@example.org",objective_scope:"member",objective:"测试",localized:{objective:{en:"Test"}}};
    mocks.records.mockResolvedValue([row, {...row,okr_id:"k",kr:"Measure",parent_id:"o",score:0},
      {...row,okr_id:"other",owner_email:"other@example.org"}, {...row,okr_id:"team",objective_scope:"team"}]);
    mocks.notes.mockResolvedValue([
      {team:"AI",periodId:"q3",objectiveId:"o",summary:"Unrelated"},
      {team:"QA",periodId:"q3",objectiveId:"o",summary:"Progress"}
    ]);
    const response = await GET(request());
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    expect(await response.json()).toMatchObject({
      name:"Lin",team:"QA",period:"Q3",objectives:[{title:"Test",note:"Progress",results:[{title:"Measure",score:0}]}]
    });
    expect(mocks.notes).toHaveBeenCalledWith("q3", {config});
  });

  it("limits Firestore note reads to the selected member's published objectives", async () => {
    mocks.firestore.mockReturnValueOnce(true);
    const row = {okr_id:"o", kr:"", team:"QA", owner_email:"lin@example.org", objective_scope:"member", objective:"Live"};
    mocks.records.mockResolvedValue([row, {...row, okr_id:"other", owner_email:"other@example.org"}]);
    mocks.byObjective.mockResolvedValue([{team:"QA", periodId:"q3", objectiveId:"o", summary:"Latest"}]);
    const response = await GET(request());
    expect((await response.json()).objectives[0].note).toBe("Latest");
    expect(mocks.notes).not.toHaveBeenCalled();
    expect(mocks.byObjective).toHaveBeenCalledExactlyOnceWith("QA", "q3", "o", {config});
  });

  it.each(["super_admin", "team_leader", "user"])("respects disabled weekly notes for %s", async role => {
    mocks.authorize.mockResolvedValue({ ok:true, config:{ ...config, settings:{...config.settings, allowProgressNotes:false} }, access:{role} });
    mocks.records.mockResolvedValue([{ okr_id:"o", team:"QA", objective_scope:"member", objective:"Live", kr:"", owner_email:"lin@example.org" }]);
    const result = await (await GET(request())).json();
    expect(result.objectives).toMatchObject([{ title:"Live" }]);
    expect(result.objectives[0]).not.toHaveProperty("note");
    expect(mocks.notes).not.toHaveBeenCalled();
  });

  it("keeps an unpublished member distinct from an unavailable member", async () => {
    mocks.records.mockResolvedValue([]);
    mocks.notes.mockResolvedValue([]);
    expect((await (await GET(request())).json()).objectives).toEqual([]);
    expect(mocks.notes).not.toHaveBeenCalled();
  });
});
