import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";
import { GET, POST } from "./route";

const mock = vi.hoisted(() => ({ admin: true, write: vi.fn(), records: vi.fn(), draft: vi.fn() }));
const users = ["QA", "Lead", "Member"].map(name => ({
  displayName: name, email: name.toLowerCase() + "@example.org", enabled: true, ownerAliases: [],
  role: name === "Member" ? "user" : "team_leader", teams: name === "Lead" ? ["Hardware"] : ["QA"]
}));
const config = {
  revision: 7, users, defaultTeam: "QA", defaultPeriodId: "2026-q3", periods: [],
  teams: ["QA", "Hardware"].map((name,i) => ({ id:name, name, owner:users[i].displayName, enabled:true, color:"blue", parentTeam:"" }))
};
vi.mock("@/lib/admin/config", () => ({ readAdminConfig: async () => config, writeAdminConfig: mock.write }));
vi.mock("@/lib/admin/permissions", () => ({
  resolveRequestAccess: async () => ({displayName: "Administrator"}), canManageAdmin: () => mock.admin
}));
vi.mock("@/lib/quarter-workspace", () => ({ getCalendar: async () => ({ periods: ["2026-q3","2026-q4","2027-q1"].map(id=>({
  id, shortLabel:id, source:"engineering", status:"locked"
})) }) }));
vi.mock("@/lib/okr/drafts", () => ({ readPeriodRecords: mock.records, readStoredDraft: mock.draft }));

const team = { id:"QA",name:"QA",lead:users[0].email,members:[],color:"emerald" };
function request(period = "2027-q1", retire = false, revision = 7) {
  return new NextRequest("https://test.invalid/api/admin/organization?period=" + period, {
    method:"POST", headers:{ host:"test.invalid",origin:"https://test.invalid","content-type":"application/json" },
    body:JSON.stringify({team,retire,revision})
  });
}
beforeEach(() => {
  mock.admin = true;
  vi.resetAllMocks();
  mock.records.mockResolvedValue([]);
  mock.draft.mockResolvedValue(null);
});

it("rejects unprivileged, archived, stale and unknown quarter edits", async () => {
  mock.admin = false;
  expect((await GET(request())).status).toBe(403);
  expect((await POST(request())).status).toBe(403);
  mock.admin = true;
  expect((await POST(request("2026-q3"))).status).toBe(403);
  expect((await POST(request("2027-q1",false,6))).status).toBe(409);
  expect((await POST(request("2029-q1"))).status).toBe(404);
  expect(mock.write).not.toHaveBeenCalled();
});

it("blocks retirement with a draft in a later affected quarter and protects personal records", async () => {
  mock.draft.mockImplementation(async (_: string, id: string) => id === "2027-q1" ? {objectives:[{}]} : null);
  expect((await POST(request("2026-q4",true))).status).toBe(422);
  mock.draft.mockResolvedValue(null);
  mock.records.mockResolvedValue([{ team:"QA", objective_scope:"member",owner_email:users[2].email }]);
  expect((await POST(request())).status).toBe(422);
  expect(mock.write).not.toHaveBeenCalled();
});

it("appends the version with authenticated attribution without mutating the original directory", async () => {
  expect((await POST(request())).status).toBe(200);
  expect(mock.write).toHaveBeenCalledWith(expect.objectContaining({
    teams:config.teams, users:config.users, organizationChanges:[expect.objectContaining({ actor:"Administrator",period:"2027-q1" })]
  }), "Administrator", 7);
  expect(config).not.toHaveProperty("organizationChanges");
});
