import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";
import { GET, PUT } from "./route";

const mocks = vi.hoisted(() => ({ authorize: vi.fn(), access: vi.fn(), config: vi.fn(), read: vi.fn(), save: vi.fn() }));
vi.mock("@/lib/admin/api-access", () => ({ requireApiAccess: mocks.authorize }));
vi.mock("@/lib/admin/config", () => ({ readAdminConfig: mocks.config }));
vi.mock("@/lib/admin/permissions", async () => ({ ...await import("../../../../lib/admin/permissions"), resolveRequestAccess: mocks.access }));
vi.mock("@/lib/okr/drafts", () => ({ readDraft: mocks.read, writeOwnerScopedDraft: mocks.save, DraftConflictError: class extends Error {} }));
vi.mock("@/lib/okr/edit-types", () => import("../../../../lib/okr/edit-types"));
vi.mock("@/lib/okr/owner-scope", () => import("../../../../lib/okr/owner-scope"));
vi.mock("@/lib/okr/translation", () => ({ translateDraftContent: vi.fn() }));

const member = { enabled: true, email: "me@example.org", displayName: "Lin", ownerAliases: ["Lin"], role: "user", teams: ["QA"] };
const other = { ...member, email: "other@example.org" };
const config = {
  defaultPeriodId: "q3", periods: [{id:"q3",status:"active"}, {id:"q4",status:"planned"}],
  teams: [{name:"QA", enabled:true, owner:"Lead"}], users:[member, other]
};
const url = "http://localhost/api/okrs/draft?team=QA";
const team = { id:"T", team:"QA", title:"Team", owner:"Lead", keyResults:[] };
const draft = { team:"QA", periodId:"q3", objectives:[team, ...config.users.map(user => ({
  ...team, id:user.email, owner:"Lin", objectiveScope:"member", ownerEmail:user.email
}))] };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.authorize.mockResolvedValue({ ok:true, config, access:member });
  mocks.config.mockResolvedValue(config);
  mocks.access.mockResolvedValue(member);
  mocks.read.mockResolvedValue(draft);
});

it("returns only one selected draft scope, even with identical display names", async () => {
  const own = await GET(new NextRequest(url + "&member=" + member.email));
  expect((await own.json()).draft.objectives.map((o: typeof team) => o.id)).toEqual([member.email]);
  mocks.authorize.mockResolvedValue({ ok:true, config, access:{...member, role:"team_leader"} });
  const managed = await GET(new NextRequest(url));
  expect((await managed.json()).draft.objectives.map((o: typeof team) => o.id)).toEqual(["T"]);
});

it("blocks read-only users and leads outside the team before fetching drafts", async () => {
  for (const access of [{ ...member, teams: [] }, { ...member, role: "team_leader", teams: ["Hardware"] }]) {
    mocks.authorize.mockResolvedValue({ ok:true, config, access });
    mocks.access.mockResolvedValue(access);
    expect((await GET(new NextRequest(url + "&member=" + member.email))).status).toBe(403);
    expect((await PUT(new NextRequest(url, {method:"PUT", body:JSON.stringify({...draft,editorVersion:2, ownerEmail:member.email})}))).status).toBe(403);
  }
  expect(mocks.read).not.toHaveBeenCalled();
});

it("keeps a frozen personal draft read-only even for its owner", async () => {
  mocks.config.mockResolvedValue({ ...config, periods: [{id:"q3",status:"closing"}] });
  expect((await PUT(new NextRequest(url, {method:"PUT", body:JSON.stringify({...draft,editorVersion:2, ownerEmail:member.email})}))).status).toBe(403);
  expect(mocks.read).not.toHaveBeenCalled();
});

it("rejects hidden quarters and other members' drafts before loading content", async () => {
  expect((await GET(new NextRequest(url + "&member=" + other.email))).status).toBe(403);
  expect((await GET(new NextRequest(url + "&period=q4"))).status).toBe(404);
  expect((await PUT(new NextRequest(url, { method:"PUT", body:JSON.stringify({...draft,editorVersion:2, ownerEmail:other.email}) }))).status).toBe(403);
  expect(mocks.read).not.toHaveBeenCalled();
  expect(mocks.save).not.toHaveBeenCalled();
});
