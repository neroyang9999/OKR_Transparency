import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readAdminEvents } from "@/lib/admin/config";
import { canManageAdmin } from "@/lib/admin/permissions";
import { readFirestoreDocument } from "@/lib/storage/firestore";
import { isFirestoreStorageEnabled } from "@/lib/storage/mode";
import { GET } from "./route";

vi.mock("@/lib/admin/config", () => ({ readAdminConfig: vi.fn(), readAdminEvents: vi.fn() }));
vi.mock("@/lib/admin/permissions", () => ({ canManageAdmin: vi.fn(), resolveRequestAccess: vi.fn() }));
vi.mock("@/lib/storage/firestore", () => ({ readFirestoreDocument: vi.fn() }));
vi.mock("@/lib/storage/mode", () => ({ isFirestoreStorageEnabled: vi.fn() }));

const summary = {
  runId: 12, fetchedAt: "2026-12-17T05:00:00+08:00", applied: false, total: 2,
  additions: [{ email: "new@example.com", name: "New", team: "Hardware" }],
  review: [{ email: "member@example.com", reason: "团队归属待确认" }]
};

describe("GET /api/admin/events", () => {
  const request = new NextRequest("http://localhost/api/admin/events");

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(readAdminEvents).mockResolvedValue([]);
    vi.mocked(isFirestoreStorageEnabled).mockReturnValue(true);
    vi.mocked(canManageAdmin).mockReturnValue(true);
  });

  it("denies non-admins before reading events or the roster", async () => {
    vi.mocked(canManageAdmin).mockReturnValue(false);
    expect((await GET(request)).status).toBe(401);
    expect(readAdminEvents).not.toHaveBeenCalled();
    expect(readFirestoreDocument).not.toHaveBeenCalled();
  });

  it("allows only roster summary fields in the admin response", async () => {
    vi.mocked(readFirestoreDocument).mockResolvedValueOnce({
      privateData: true,
      summary: { ...summary, privateData: true, additions: [{ ...summary.additions[0], privateData: true }] }
    });
    const response = await GET(request);
    expect(readFirestoreDocument).toHaveBeenCalledWith("okrAdmin/apRoster");
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    await expect(response.json()).resolves.toEqual({ events: [], apRoster: summary });
  });

  it("skips Firestore in file mode", async () => {
    vi.mocked(isFirestoreStorageEnabled).mockReturnValue(false);
    await expect((await GET(request)).json()).resolves.toEqual({ events: [] });
    expect(readFirestoreDocument).not.toHaveBeenCalled();
  });

  it("still returns events if the roster is missing, malformed or unavailable", async () => {
    vi.mocked(readFirestoreDocument)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ summary: { ...summary, review: null } })
      .mockRejectedValueOnce(new Error("unavailable"));
    for (let i = 0; i < 3; i++) {
      await expect((await GET(request)).json()).resolves.toEqual({ events: [] });
    }
  });
});
