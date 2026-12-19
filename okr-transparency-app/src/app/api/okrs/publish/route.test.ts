import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { appendAdminEvent, readAdminConfig } from "@/lib/admin/config";
import { authorizePublish, resolveRequestAccess } from "@/lib/admin/permissions";
import { publishDraft } from "@/lib/okr/drafts";
import { POST } from "./route";

vi.mock("@/lib/admin/config", () => ({ appendAdminEvent: vi.fn(), readAdminConfig: vi.fn() }));
vi.mock("@/lib/admin/permissions", () => ({
  authorizePublish: vi.fn(),
  getTeamEditPolicy: vi.fn(),
  resolveRequestAccess: vi.fn(),
  validateOkrEditablePeriod: vi.fn()
}));
vi.mock("@/lib/okr/drafts", () => ({ publishDraft: vi.fn() }));
vi.mock("@/lib/okr/owner-scope", () => ({
  ownerScopeForMember: vi.fn(),
  ownerScopeForTeam: vi.fn(() => ({ owner: "TPM Lead", aliases: ["TPM Lead", "TPM Manager", "lead@unitxlabs.com"], objectiveScope: "team" }))
}));
vi.mock("@/lib/okr/store", () => ({ SnapshotConflictError: class SnapshotConflictError extends Error {} }));

describe("POST /api/okrs/publish", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(readAdminConfig).mockResolvedValue(config as never);
    vi.mocked(resolveRequestAccess).mockResolvedValue(access as never);
    vi.mocked(authorizePublish).mockReturnValue({ ok: true, error: "" });
    vi.mocked(publishDraft).mockResolvedValue({ snapshot: { version: 1, meta: {} as never, records: [] }, errors: [], warnings: [] });
    /** The route never reads the event back, so resolving nothing is the honest mock -- but
     *  the real signature returns the stored event. */
    vi.mocked(appendAdminEvent).mockResolvedValue(undefined as never);
  });

  it("rejects legacy publish requests and missing revisions", async () => {
    for (const payload of [{updatedAt:"old"}, {editorVersion:2}]) {
      const response = await POST(new NextRequest("http://localhost/api/okrs/publish", {
        method:"POST", body:JSON.stringify({team:"TPM Team",periodId:"2026-q3",...payload})
      }));
      expect(response.status).toBe(409);
    }
    expect(publishDraft).not.toHaveBeenCalled();
  });

  it("returns success with a warning if audit logging fails after the commit", async () => {
    vi.mocked(appendAdminEvent).mockRejectedValueOnce(new Error("audit down"));
    const response = await POST(new NextRequest("http://localhost/api/okrs/publish", {
      method:"POST", body:JSON.stringify({team:"TPM Team",periodId:"2026-q3",editorVersion:2,updatedAt:"rev"})
    }));
    expect(response.status).toBe(200);
    expect((await response.json()).warnings.join()).toContain("audit");
    expect(publishDraft).toHaveBeenCalledTimes(1);
  });

  it("publishes only the team lead owner scope when no member is selected", async () => {
    const response = await POST(new NextRequest("http://localhost/api/okrs/publish", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ editorVersion:2, team: "TPM Team", periodId: "2026-q3", updatedAt: "2026-08-10T00:00:00.000Z" })
    }));

    expect(response.status).toBe(200);
    expect(publishDraft).toHaveBeenCalledWith(
      "TPM Team",
      "2026-q3",
      "TPM Lead",
      expect.objectContaining({ owner: "TPM Lead", aliases: expect.not.arrayContaining(["Yang Luo"]) }),
      "TPM Manager",
      "2026-08-10T00:00:00.000Z"
    );
  });
});

const config = {
  defaultPeriodId: "2026-q3",
  periods: [{ id: "2026-q3", status: "active" }],
  teams: [{ id: "tpm", name: "TPM Team", owner: "TPM Lead", parentTeam: "Software", color: "blue", enabled: true }],
  users: [
    { email: "lead@unitxlabs.com", displayName: "TPM Manager", role: "team_leader", teams: ["TPM Team"], ownerAliases: ["TPM Lead"], enabled: true },
    { email: "yang.luo@unitxlabs.com", displayName: "Yang Luo", role: "user", teams: ["TPM Team"], ownerAliases: ["Yang Luo"], enabled: true }
  ]
};

const access = {
  email: "lead@unitxlabs.com",
  displayName: "TPM Manager",
  role: "team_leader",
  teams: ["TPM Team"],
  ownerAliases: ["TPM Lead"],
  source: "google"
};
