import { beforeEach, describe, expect, it, vi } from "vitest";
import { FirestorePreconditionError, readFirestoreDocumentWithMetadata, writeFirestoreDocument } from "../storage/firestore";
import { AdminConfigConflictError, normalizeAdminConfig, summarizeAdminConfigChanges, validateAdminConfig, validateAdminConfigUpdate, writeAdminConfig } from "./config";

vi.mock("../storage/mode", () => ({ isFirestoreStorageEnabled: () => true }));
vi.mock("../storage/firestore", () => ({
  FirestorePreconditionError: class extends Error {},
  readFirestoreDocumentWithMetadata: vi.fn(),
  writeFirestoreDocument: vi.fn()
}));

describe("admin config conditional writes", () => {
  const config = normalizeAdminConfig({ revision: 3 });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(readFirestoreDocumentWithMetadata).mockResolvedValue({ value: config, updateTime: "t3" });
  });

  it("does not overwrite changes made after a preview", async () => {
    await expect(writeAdminConfig(config, "Sync", 2)).rejects.toBeInstanceOf(AdminConfigConflictError);
    expect(writeFirestoreDocument).not.toHaveBeenCalled();
  });

  it("guards the write and skips the success event if another writer wins", async () => {
    vi.mocked(readFirestoreDocumentWithMetadata)
      .mockResolvedValueOnce({ value: config, updateTime: "t3" })
      .mockResolvedValueOnce({ value: { ...config, revision: 4 }, updateTime: "t4" });
    vi.mocked(writeFirestoreDocument).mockRejectedValueOnce(new FirestorePreconditionError());

    await expect(writeAdminConfig(config)).rejects.toMatchObject({ name: "AdminConfigConflictError", currentRevision: 4 });
    expect(writeFirestoreDocument).toHaveBeenCalledExactlyOnceWith("okrAdmin/config", expect.objectContaining({ revision: 4 }), { updateTime: "t3" });
  });

  it("creates a missing configuration only if it is still absent", async () => {
    vi.mocked(readFirestoreDocumentWithMetadata).mockResolvedValueOnce(null);
    await expect(writeAdminConfig(normalizeAdminConfig({}))).resolves.toMatchObject({ revision: 2 });
    expect(writeFirestoreDocument).toHaveBeenNthCalledWith(1, "okrAdmin/config", expect.objectContaining({ revision: 2 }), { exists: false });
  });
});

describe("admin config v2", () => {
  it("migrates legacy period flags, colors, permissions, and aliases without writing files", () => {
    const config = normalizeAdminConfig({
      version: 1,
      defaultPeriodId: "2026-q3",
      periods: [
        { id: "2026-q3", label: "Q3", labelEn: "Q3", shortLabel: "Q3", editable: true, locked: false },
        { id: "2026-q2", label: "Q2", labelEn: "Q2", shortLabel: "Q2", editable: false, locked: true }
      ],
      defaultTeam: "Software",
      teams: [{ name: "Software", owner: "Lead", parentTeam: "", color: "bg-blue-500", enabled: true }],
      permissions: [{ team: "Software" }],
      users: [{ email: "ADMIN@EXAMPLE.COM", displayName: "Admin", role: "super_admin", teams: [], ownerAliases: [], enabled: true }],
      settings: { defaultLanguage: "zh", showEditLinks: true, allowProgressNotes: true, backupExportEnabled: true }
    });

    expect(config).toMatchObject({ version: 2, revision: 1, defaultPeriodId: "2026-q3" });
    expect(config.periods.map((period) => period.status)).toEqual(["active", "locked"]);
    expect(config.teams[0]).toMatchObject({ id: "software", color: "blue" });
    expect(config.users[0].ownerAliases).toEqual(["Admin", "admin@example.com"]);
    expect(config).not.toHaveProperty("permissions");
  });

  it("rejects two periods in progress and fewer than two valid administrators", () => {
    const config = normalizeAdminConfig({});
    const invalid = {
      ...config,
      periods: config.periods.map((period) => ({ ...period, status: "active" as const })),
      users: config.users.map((user) => ({ ...user, enabled: false }))
    };
    expect(validateAdminConfig(invalid)).toEqual(expect.arrayContaining([
      "At most one period can be in progress",
      "At least two enabled system administrators with valid email addresses are required"
    ]));
  });

  it("lets a quarter close while the next one is drafted, and lands people on the one in progress", () => {
    const config = normalizeAdminConfig({
      periods: [
        { id: "2026-q4", label: "Q4", labelEn: "Q4", shortLabel: "Q4", status: "setting" },
        { id: "2026-q3", label: "Q3", labelEn: "Q3", shortLabel: "Q3", status: "active" },
        { id: "2026-q2", label: "Q2", labelEn: "Q2", shortLabel: "Q2", status: "closing" }
      ]
    });

    expect(config.periods.map((period) => period.status)).toEqual(["setting", "active", "closing"]);
    expect(config.defaultPeriodId).toBe("2026-q3");
    expect(validateAdminConfig(config)).not.toContain("At most one period can be in progress");
  });

  it("derives the default period instead of trusting a stored one", () => {
    const config = normalizeAdminConfig({
      defaultPeriodId: "2026-q3",
      periods: [
        { id: "2026-q4", label: "Q4", labelEn: "Q4", shortLabel: "Q4", status: "active" },
        { id: "2026-q3", label: "Q3", labelEn: "Q3", shortLabel: "Q3", status: "closing" }
      ]
    });

    expect(config.defaultPeriodId).toBe("2026-q4");
    expect(config.periods.map((period) => period.status)).toEqual(["active", "closing"]);
  });

  it("maps legacy System and Infra team names without changing stored owner aliases", () => {
    const config = normalizeAdminConfig({
      teams: [
        { id: "integration-team", name: "Integration Team", owner: "Integration Lead", parentTeam: "Software", enabled: true },
        { id: "platform-team", name: "Platform Team", owner: "Platform Lead", parentTeam: "Software", enabled: true }
      ],
      users: [{ email: "lead@example.com", displayName: "Lead", role: "team_leader", teams: ["Integration Team", "Platform Team"], ownerAliases: ["Integration Lead", "Platform Lead"], enabled: true }]
    });

    expect(config.teams.map((team) => [team.id, team.name, team.owner])).toEqual([
      ["integration-team", "System Team", "System Leader"],
      ["platform-team", "Infra Team", "Infra Leader"]
    ]);
    expect(config.teams.map((team) => team.aliases)).toEqual([["Integration Team"], ["Platform Team"]]);
    expect(config.users[0].teams).toEqual(["System Team", "Infra Team"]);
    expect(config.users[0].ownerAliases).toEqual(expect.arrayContaining(["System Leader", "Infra Leader"]));
  });

  it("rejects a team name that collides with another team's legacy alias", () => {
    const config = normalizeAdminConfig({});
    const invalid = {
      ...config,
      teams: config.teams.map((team) => team.id === "software" ? { ...team, name: "Integration Team" } : team)
    };

    expect(validateAdminConfig(invalid)).toContain("Team name or alias System Team is used by more than one team");
  });

  it("keeps team leadership as a separate responsibility for a super administrator", () => {
    const config = normalizeAdminConfig({
      teams: [{ id: "tpm-team", name: "TPM Team", owner: "TPM Lead", parentTeam: "", enabled: true }],
      users: [{ email: "admin@example.com", displayName: "Admin", role: "super_admin", teams: ["TPM Team"], leaderTeams: ["TPM Team"], ownerAliases: [], enabled: true }]
    });

    expect(config.users[0]).toMatchObject({ role: "super_admin", leaderTeams: ["TPM Team"] });
    expect(validateAdminConfig(config)).not.toContain("admin@example.com: leader team TPM Team does not exist");
  });

  it("prevents the current administrator from removing or demoting their own account", () => {
    const config = normalizeAdminConfig({});
    const next = {
      ...config,
      users: [
        ...config.users.map((user) => user.email === "admin@company.com" ? { ...user, role: "user" as const } : user),
        { email: "admin2@company.com", displayName: "Admin 2", role: "super_admin" as const, teams: [], ownerAliases: ["Admin 2"], enabled: true },
        { email: "admin3@company.com", displayName: "Admin 3", role: "super_admin" as const, teams: [], ownerAliases: ["Admin 3"], enabled: true }
      ]
    };

    expect(validateAdminConfigUpdate(next, "admin@company.com")).toContain(
      "You cannot remove, disable, or demote your own system administrator account"
    );
  });

  it("summarizes only the configuration domains that changed", () => {
    const config = normalizeAdminConfig({});
    const next = { ...config, settings: { ...config.settings, showEditLinks: false } };
    expect(summarizeAdminConfigChanges(config, next)).toEqual(["system settings"]);
  });
});
