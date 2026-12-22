import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { canManageAdmin } from "@/lib/admin/permissions";
import { workspaceEnabled } from "@/lib/quarter-access";
import { GET } from "./route";

const workspacePending = vi.hoisted(() => vi.fn());
const december = vi.hoisted(() => ({ live: false, missing: vi.fn() }));
vi.mock("@lab/store.mjs", () => ({ workspacePending }));
vi.mock("@/lib/engineering/live-months", () => ({ decemberMissing: december.missing }));
vi.mock("@/lib/engineering/preview", () => ({ engineeringLive: () => december.live, q4Plan: () => ({}) }));
vi.mock("@/lib/admin/config", () => ({ readAdminConfig: vi.fn() }));
vi.mock("@/lib/admin/permissions", () => ({ canManageAdmin: vi.fn(), resolveRequestAccess: vi.fn() }));
vi.mock("@/lib/quarter-access", () => ({ workspaceEnabled: vi.fn() }));

const pending = {
  period: "2027-q1", month: 1, calendarMonth: 1, stage: "active", unassigned: 2, inactiveOwners: 0, closing: [],
  items: [{ owner: "Member", email: "member@example.com", team: "QA", id: "1-1", title: "Ship" }]
};

describe("GET /api/admin/pending", () => {
  const request = new NextRequest("http://localhost/api/admin/pending");

  beforeEach(() => {
    vi.clearAllMocks();
    december.live = false;
    vi.mocked(workspaceEnabled).mockReturnValue(true);
    vi.mocked(canManageAdmin).mockReturnValue(true);
    workspacePending.mockResolvedValue(pending);
  });

  it("returns the list to administrators without letting it be cached", async () => {
    const response = await GET(request);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    await expect(response.json()).resolves.toEqual(pending);
  });

  it("adds December 2026, which is filed outside the workspace, until it is complete", async () => {
    december.live = true;
    december.missing.mockResolvedValue([{ owner: "Member", email: "member@example.com", team: "QA", id: "q4-1-1", title: "Reliability" }]);
    expect((await (await GET(request)).json()).closing).toEqual([
      { period: "2026-q4", calendarMonth: 12, items: [expect.objectContaining({ id: "q4-1-1" })] }
    ]);
    december.missing.mockResolvedValue([]);
    await expect((await GET(request)).json()).resolves.toEqual(pending);
  });

  it("returns null when no workspace quarter is open", async () => {
    workspacePending.mockResolvedValue(null);
    await expect((await GET(request)).json()).resolves.toBeNull();
  });

  it("denies everyone else before reading the workspace", async () => {
    vi.mocked(canManageAdmin).mockReturnValue(false);
    expect((await GET(request)).status).toBe(401);
    expect(workspacePending).not.toHaveBeenCalled();
  });

  it("does not exist where the workspace is off", async () => {
    vi.mocked(workspaceEnabled).mockReturnValue(false);
    expect((await GET(request)).status).toBe(404);
    expect(workspacePending).not.toHaveBeenCalled();
  });
});
