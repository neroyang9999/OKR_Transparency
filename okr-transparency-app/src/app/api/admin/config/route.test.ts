import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminConfig, AdminUser } from "@/lib/admin/config";
import { AdminConfigConflictError, readAdminConfig, validateAdminConfigUpdate, writeAdminConfig } from "@/lib/admin/config";
import { resolveRequestAccess } from "@/lib/admin/permissions";
import { loadPersonNames } from "@/lib/admin/person-names";
import { GET, PUT } from "./route";

vi.mock("@/lib/admin/config", async () => ({
  ...await vi.importActual<typeof import("@/lib/admin/config")>("../../../../lib/admin/config"),
  readAdminConfig: vi.fn(),
  validateAdminConfigUpdate: vi.fn(() => []),
  writeAdminConfig: vi.fn(async (config: AdminConfig) => config)
}));

vi.mock("@/lib/admin/permissions", () => {
  return {
    resolveRequestAccess: vi.fn(),
    canManageAdmin: vi.fn((access) => access?.role === "super_admin")
  };
});

vi.mock("@/lib/storage/mode", () => ({ getStorageMode: vi.fn(() => "file") }));
vi.mock("@/lib/app-version", () => ({ APP_VERSION: "0.6.0" }));
vi.mock("@/lib/admin/person-names", () => ({
  loadPersonNames: vi.fn(async () => ({
    user: (user: AdminUser) => ({
      zh: user.role === "user" ? "张三" : user.displayName,
      en: user.displayName,
      ownerAliases: ["not a display field"]
    })
  }))
}));

const baseConfig: AdminConfig = {
  version: 2,
  revision: 3,
  defaultPeriodId: "2026-q3",
  periods: [
    { id: "2026-q3", label: "Q3", labelEn: "Q3", shortLabel: "Q3", status: "active" }
  ],
  defaultTeam: "Software",
  teams: [
    { id: "software", name: "Software", owner: "Software Lead", parentTeam: "", color: "blue", enabled: true },
    { id: "application", name: "Application Team", owner: "Application Lead", parentTeam: "Software", color: "blue", enabled: true }
  ],
  users: [
    { email: "admin@company.com", displayName: "Admin", role: "super_admin", teams: [], ownerAliases: ["Admin"], enabled: true },
    { email: "admin2@company.com", displayName: "Admin 2", role: "super_admin", teams: [], ownerAliases: ["Admin 2"], enabled: true },
    { email: "lead@company.com", displayName: "Software Lead", role: "team_leader", teams: ["Software"], ownerAliases: ["Software Lead"], enabled: true },
    { email: "member@company.com", displayName: "Member", role: "user", teams: ["Software"], ownerAliases: ["Member"], enabled: true }
  ],
  settings: {
    defaultLanguage: "zh",
    showEditLinks: true,
    allowProgressNotes: true,
    backupExportEnabled: true
  }
};

const adminAccess = {
  email: "admin@company.com",
  displayName: "Admin",
  role: "super_admin" as const,
  teams: [],
  ownerAliases: ["Admin"],
  source: "google" as const
};

const teamleadAccess = {
  email: "lead@company.com",
  displayName: "Software Lead",
  role: "team_leader" as const,
  teams: ["Software"],
  ownerAliases: ["Software Lead"],
  source: "google" as const
};

const userAccess = {
  email: "member@company.com",
  displayName: "Member",
  role: "user" as const,
  teams: ["Software"],
  ownerAliases: ["Member"],
  source: "google" as const
};

describe("/api/admin/config account management permissions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(validateAdminConfigUpdate).mockReturnValue([]);
    vi.mocked(readAdminConfig).mockResolvedValue(structuredClone(baseConfig));
    vi.mocked(writeAdminConfig).mockImplementation(async (config: AdminConfig) => config);
  });

  it("allows admin accounts to read account and permission configuration", async () => {
    vi.mocked(resolveRequestAccess).mockResolvedValueOnce(adminAccess);

    const response = await GET(new NextRequest("http://localhost/api/admin/config"));

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    await expect(response.json()).resolves.toEqual({
      config: baseConfig,
      personNames: {
        "admin@company.com": { zh: "Admin", en: "Admin" },
        "admin2@company.com": { zh: "Admin 2", en: "Admin 2" },
        "lead@company.com": { zh: "Software Lead", en: "Software Lead" },
        "member@company.com": { zh: "张三", en: "Member" }
      },
      system: { appVersion: "0.6.0", storageMode: "file" }
    });
  });

  it("rejects teamlead and personal accounts from reading admin configuration", async () => {
    vi.mocked(resolveRequestAccess).mockResolvedValueOnce(teamleadAccess);
    const teamleadResponse = await GET(new NextRequest("http://localhost/api/admin/config"));

    vi.mocked(resolveRequestAccess).mockResolvedValueOnce(userAccess);
    const userResponse = await GET(new NextRequest("http://localhost/api/admin/config"));

    expect(teamleadResponse.status).toBe(401);
    await expect(teamleadResponse.json()).resolves.toEqual({ error: "Admin session required" });
    expect(userResponse.status).toBe(401);
    await expect(userResponse.json()).resolves.toEqual({ error: "Admin session required" });
    expect(loadPersonNames).not.toHaveBeenCalled();
  });

  it("allows admin accounts to add users and assign teamlead permissions", async () => {
    vi.mocked(resolveRequestAccess).mockResolvedValueOnce(adminAccess);
    const nextConfig: AdminConfig = {
      ...baseConfig,
      users: [
        ...baseConfig.users,
        {
          email: "newlead@company.com",
          displayName: "New Team Lead",
          role: "team_leader",
          teams: ["Application Team"],
          ownerAliases: ["New Team Lead", "newlead@company.com"],
          enabled: true
        }
      ]
    };

    const response = await PUT(new NextRequest("http://localhost/api/admin/config", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ config: nextConfig, expectedRevision: baseConfig.revision })
    }));

    expect(response.status).toBe(200);
    expect(writeAdminConfig).toHaveBeenCalledWith(expect.objectContaining({
      users: expect.arrayContaining([
        expect.objectContaining({
          email: "newlead@company.com",
          role: "team_leader",
          teams: ["Application Team"],
          ownerAliases: ["New Team Lead", "newlead@company.com"],
          enabled: true
        })
      ])
    }), "Admin", baseConfig.revision);
    await expect(response.json()).resolves.toEqual({
      config: expect.objectContaining({
        users: expect.arrayContaining([
          expect.objectContaining({ email: "newlead@company.com", role: "team_leader" })
        ])
      })
    });
  });

  it("allows admin accounts to change a user's role, teams, and owner aliases", async () => {
    vi.mocked(resolveRequestAccess).mockResolvedValueOnce(adminAccess);
    const nextConfig: AdminConfig = {
      ...baseConfig,
      users: baseConfig.users.map((user) =>
        user.email === "member@company.com"
          ? {
              ...user,
              role: "team_leader",
              teams: ["Software", "Application Team"],
              ownerAliases: ["Member", "member@company.com", "Application Lead"]
            }
          : user
      )
    };

    const response = await PUT(new NextRequest("http://localhost/api/admin/config", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ config: nextConfig, expectedRevision: baseConfig.revision })
    }));

    expect(response.status).toBe(200);
    expect(writeAdminConfig).toHaveBeenCalledWith(expect.objectContaining({
      users: expect.arrayContaining([
        expect.objectContaining({
          email: "member@company.com",
          role: "team_leader",
          teams: ["Software", "Application Team"],
          ownerAliases: ["Member", "member@company.com", "Application Lead"]
        })
      ])
    }), "Admin", baseConfig.revision);
  });

  it("rejects teamlead and personal accounts from adding or changing accounts", async () => {
    const nextConfig: AdminConfig = {
      ...baseConfig,
      users: [
        ...baseConfig.users,
        {
          email: "newuser@company.com",
          displayName: "New User",
          role: "user",
          teams: ["Software"],
          ownerAliases: ["New User"],
          enabled: true
        }
      ]
    };

    vi.mocked(resolveRequestAccess).mockResolvedValueOnce(teamleadAccess);
    const teamleadResponse = await PUT(new NextRequest("http://localhost/api/admin/config", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ config: nextConfig, expectedRevision: baseConfig.revision })
    }));

    vi.mocked(resolveRequestAccess).mockResolvedValueOnce(userAccess);
    const userResponse = await PUT(new NextRequest("http://localhost/api/admin/config", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ config: nextConfig, expectedRevision: baseConfig.revision })
    }));

    expect(teamleadResponse.status).toBe(401);
    await expect(teamleadResponse.json()).resolves.toEqual({ error: "Admin session required" });
    expect(userResponse.status).toBe(401);
    await expect(userResponse.json()).resolves.toEqual({ error: "Admin session required" });
    expect(writeAdminConfig).not.toHaveBeenCalled();
  });

  it("rejects invalid team references before saving", async () => {
    vi.mocked(resolveRequestAccess).mockResolvedValueOnce(adminAccess);
    vi.mocked(validateAdminConfigUpdate).mockReturnValueOnce(["missing team"]);
    const response = await PUT(new NextRequest("http://localhost/api/admin/config", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ config: baseConfig, expectedRevision: baseConfig.revision })
    }));
    expect(response.status).toBe(422);
    expect(writeAdminConfig).not.toHaveBeenCalled();
  });

  it("returns the same conflict response when the configuration changes during the write", async () => {
    vi.mocked(resolveRequestAccess).mockResolvedValueOnce(adminAccess);
    vi.mocked(writeAdminConfig).mockRejectedValueOnce(new AdminConfigConflictError(4));
    const response = await PUT(new NextRequest("http://localhost/api/admin/config", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ config: baseConfig, expectedRevision: baseConfig.revision })
    }));

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({ code: "CONFIG_CONFLICT", currentRevision: 4 });
  });

  it("rejects stale configuration revisions", async () => {
    vi.mocked(resolveRequestAccess).mockResolvedValueOnce(adminAccess);
    const response = await PUT(new NextRequest("http://localhost/api/admin/config", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ config: baseConfig, expectedRevision: 2 })
    }));
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({ code: "CONFIG_CONFLICT", currentRevision: 3 });
    expect(writeAdminConfig).not.toHaveBeenCalled();
  });
});
