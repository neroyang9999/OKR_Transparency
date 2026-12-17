import { beforeEach, describe, expect, it, vi } from "vitest";
import { normalizeAdminConfig, readAdminConfig, writeAdminConfig, type AdminUser } from "./config";
import { readFirestoreDocumentWithMetadata, writeFirestoreDocument } from "../storage/firestore";
import { newMembers, planRoster, type RosterState } from "./ap-roster";
import { syncApRoster } from "./sync-ap-roster";

vi.mock("../storage/mode", () => ({ isFirestoreStorageEnabled: () => true }));
vi.mock("../storage/firestore", () => ({
  readFirestoreDocumentWithMetadata: vi.fn(), writeFirestoreDocument: vi.fn()
}));
vi.mock("./config", async (importOriginal) => ({
  ...await importOriginal<typeof import("./config")>(),
  readAdminConfig: vi.fn(), writeAdminConfig: vi.fn()
}));

const now = new Date("2026-12-17T22:00:00Z");
const p = { id: "new", name: "New Hire", email: "new@unitxlabs.com", departmentId: "616818", eligible: true, tpm: false };
const feed = { version: 1, runId: 11, scope: "ap-rd", fetchedAt: "2026-12-17T21:15:00Z", people: [p], departedIds: [] };
function account(id: string, role: AdminUser["role"] = "user"): AdminUser {
  return { displayName: id, email: id + "@unitxlabs.com", teams: ["Hardware"], role, ownerAliases: [], enabled: true };
}
const config = normalizeAdminConfig({
  revision: 21,
  users: [account("admin1", "super_admin"), account("admin2", "super_admin"), account("us"), account("lead", "team_leader")],
  teams: [...normalizeAdminConfig({}).teams, { id: "system", name: "System & Infra Team", owner: "System" }]
});

describe("AP roster", () => {
  it("maps the first cohort, merges systems and ops, and only grants ordinary access", () => {
    const depts = ["616818", "663344", "1321289", "1321289", "1321289", "715072", "715072", "715072", "542799", "652324", "542802"];
    const people = depts.map((departmentId, i) => ({ ...p, departmentId, id: "p" + i, email: i + p.email, name: "Hire " + i }));
    const result = planRoster(config, { ...feed, people }, null, now);
    const added = newMembers(result.summary);
    expect(added.map(u => u.teams[0])).toEqual(["Application Team", "System & Infra Team", "Algorithm Team",
      "Algorithm Team", "Algorithm Team", "Hardware", "Hardware", "Hardware", "System & Infra Team", "AP OPS", "QA Team"]);
    expect(added.every(u => u.enabled && u.role === "user" && u.teams.length === 1)).toBe(true);
    expect(planRoster({ ...config, users: [...config.users, ...added] }, { ...feed, people }, null, now).summary.additions).toEqual([]);
  });

  it.each([
    { version: 2 }, { runId: 0 }, { scope: "na" }, { people: [] }, { people: [p, p] },
    { people: [{ ...p, departmentId: "542800" }] }, { people: [{ ...p, departmentId: "unknown" }] },
    { people: [{ ...p, tpm: true }] }, { people: [{ ...p, email: "bad@other.com" }] },
    { people: [{ ...p, id: "" }] }, { departedIds: [p.id] },
    { fetchedAt: "2026-12-17T15:59:00Z" }, { fetchedAt: "2026-12-18T01:00:00Z" }
  ])("rejects incomplete, stale or out-of-scope feeds", patch => {
    expect(() => planRoster(config, { ...feed, ...patch }, null, now)).toThrow();
  });

  it("honors TPM placement and leaves direct reports, nonstandard hires and colliding names for review", () => {
    const direct = { ...p, departmentId: "542791" };
    expect(planRoster(config, { ...feed, people: [{ ...direct, tpm: true }] }, null, now).summary.additions[0].team).toBe("TPM Team");
    for (const item of [direct, { ...p, eligible: false }, { ...p, name: "Us" }]) {
      const { summary } = planRoster(config, { ...feed, people: [item] }, null, now);
      expect(summary.additions).toHaveLength(0);
      expect(summary.review).toHaveLength(1);
    }
  });

  it("keeps transfers, departures, disabled users and missing people separate without rewriting accounts", () => {
    const users = [...config.users, { ...account("disabled"), enabled: false }];
    const people = ["lead", "disabled"].map(id => ({ ...p, id, email: id + "@unitxlabs.com" }));
    const initial = planRoster({ ...config, users }, { ...feed, people }, null, now);
    initial.identities.push({ id: "left", email: "admin1@unitxlabs.com" }, { id: "missing", email: "admin2@unitxlabs.com" });
    const { summary } = planRoster({ ...config, users }, { ...feed, people, departedIds: ["left"] }, initial, now);
    expect(summary.additions).toHaveLength(0);
    expect(summary.review.map(r => r.reason)).toEqual([expect.stringContaining("调岗"), expect.stringContaining("停用账号"),
      expect.stringContaining("离职"), expect.stringContaining("缺席")]);
    expect(summary.review.some(r => r.email === "us@unitxlabs.com")).toBe(false);
    expect(users[3]).toMatchObject({ role: "team_leader", teams: ["Hardware"], enabled: true });
    expect(users[4].enabled).toBe(false);
  });

  it("rejects a large drop and prevents re-creation on changed identity or email", () => {
    const previous = planRoster(config, feed, null, now);
    previous.identities.push({ id: p.id, email: "old@unitxlabs.com" });
    expect(planRoster(config, feed, previous, now).summary.additions).toEqual([]);
    expect(() => planRoster(config, { ...feed, runId: 10 }, previous, now)).toThrow();
    previous.summary.total = 2;
    expect(() => planRoster(config, feed, previous, now)).toThrow();
  });
});

describe("daily consumer", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(readAdminConfig).mockResolvedValue(config);
    vi.mocked(readFirestoreDocumentWithMetadata).mockResolvedValue(null);
  });
  function mockPrevious(state: RosterState, previewStartedAt = "2026-12-10T21:30:00Z") {
    vi.mocked(readFirestoreDocumentWithMetadata).mockResolvedValue({ value: { ...state, previewStartedAt }, updateTime: "v1" });
  }
  it("previews without granting access, and repeated runs produce no extra writes", async () => {
    const first = await syncApRoster(feed, false, now);
    expect(first.applied).toBe(false);
    expect(writeAdminConfig).not.toHaveBeenCalled();
    expect(writeFirestoreDocument).toHaveBeenCalledWith("okrAdmin/apRoster", expect.any(Object), { exists: false });
    mockPrevious({ summary: first, identities: [] });
    await syncApRoster(feed, false, now);
    expect(writeFirestoreDocument).toHaveBeenCalledTimes(1);
  });
  it("refreshes the same batch after an admin adds a direct report and fixes a transfer", async () => {
    const roster = { ...feed, people: [
      { ...p, id: "direct", departmentId: "542791", email: "direct@unitxlabs.com" },
      { ...p, id: "moved", departmentId: "1321289", email: "moved@unitxlabs.com" }
    ] };
    const initial = planRoster({ ...config, users: [...config.users, account("moved")] }, roster, null, now);
    expect(initial.summary.review).toHaveLength(2);
    const start = "2026-12-17T21:20:00Z";
    mockPrevious(initial, start);
    vi.mocked(readAdminConfig).mockResolvedValue({
      ...config, revision: config.revision + 1,
      users: [...config.users, { ...account("moved"), teams: ["Algorithm Team"] }, { ...account("direct", "super_admin"), teams: [] }]
    });
    const summary = await syncApRoster(roster, false, now);
    expect(summary).toMatchObject({ runId: feed.runId, applied: false, additions: [], review: [] });
    expect(writeFirestoreDocument).toHaveBeenCalledWith("okrAdmin/apRoster", {
      summary, previewStartedAt: start, identities: expect.arrayContaining([
        { id: "direct", email: "direct@unitxlabs.com", name: p.name }, { id: "moved", email: "moved@unitxlabs.com", name: p.name }
      ])
    }, { updateTime: "v1" });
    expect(writeAdminConfig).not.toHaveBeenCalled();
  });
  it("never applies a previously consumed batch", async () => {
    const previous = planRoster(config, feed, null, now);
    mockPrevious(previous);
    await syncApRoster(feed, true, now);
    expect(writeAdminConfig).not.toHaveBeenCalled();
    expect(writeFirestoreDocument).not.toHaveBeenCalled();
  });
  it("backfills only verified active names in a repeat preview without writing accounts", async () => {
    const current = { ...feed, people: [{ ...p, id: "staff", email: "lead@unitxlabs.com", name: "张三", departmentId: "715072" }] };
    const before = planRoster(config, current, null, now);
    before.identities = [{ id: "staff", email: current.people[0].email }];
    mockPrevious(before);
    await syncApRoster(current, false, now);
    expect(writeFirestoreDocument).toHaveBeenCalledWith("okrAdmin/apRoster", expect.objectContaining({
      identities: [{ ...before.identities[0], name: "张三" }]
    }), { updateTime: "v1" });
    expect(writeAdminConfig).not.toHaveBeenCalled();
    const conflict = planRoster(config, { ...current, people: [{ ...current.people[0], id: "other" }] }, before, now);
    expect(conflict.identities).toEqual(before.identities);
  });
  it("blocks early writes even if apply is enabled", async () => {
    await expect(syncApRoster(feed, true, now)).rejects.toThrow("week");
    expect(writeAdminConfig).not.toHaveBeenCalled();
  });
  it("uses a guarded config write after preview, then records the new identity", async () => {
    mockPrevious(planRoster(config, { ...feed, runId: 10 }, null, now));
    await syncApRoster(feed, true, now);
    expect(writeAdminConfig).toHaveBeenCalledWith({ ...config, users: [...config.users, expect.objectContaining({ email: p.email, role: "user" })] }, "AP roster sync", 21);
    expect(writeFirestoreDocument).toHaveBeenCalledWith("okrAdmin/apRoster", expect.objectContaining({
      identities: [{ id: p.id, email: p.email, name: p.name }]
    }), { updateTime: "v1" });
  });
  it("does not mark a conflicting config update as applied", async () => {
    mockPrevious(planRoster(config, { ...feed, runId: 10 }, null, now));
    vi.mocked(writeAdminConfig).mockRejectedValue(new Error("conflict"));
    await expect(syncApRoster(feed, true, now)).rejects.toThrow("conflict");
    expect(writeFirestoreDocument).not.toHaveBeenCalled();
  });
});
