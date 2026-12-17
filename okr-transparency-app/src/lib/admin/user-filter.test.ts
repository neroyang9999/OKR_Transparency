import { describe, expect, it } from "vitest";
import type { AdminUser } from "./config";
import { adminUserLabel, filterAdminUsers } from "./user-filter";

const users: AdminUser[] = [
  { email: "admin@company.com", displayName: "Admin", role: "super_admin", teams: ["TPM Team"], leaderTeams: ["TPM Team"], ownerAliases: [], enabled: true },
  { email: "lead@company.com", displayName: "Team Lead", role: "team_leader", teams: ["Software"], ownerAliases: [], enabled: true },
  { email: "member@company.com", displayName: "Yang Luo", role: "user", teams: ["TPM Team"], ownerAliases: [], enabled: true }
];

describe("admin member filters", () => {
  const names = { "member@company.com": { zh: "罗阳", en: "Alex Luo", pinyin: "Yang Luo" } };

  it("finds bilingual names, original identities and email within the chosen role", () => {
    for (const query of ["罗阳", "alex luo", "luoyang", "Yang Luo", "MEMBER@company.com"]) {
      expect(filterAdminUsers(users, "user", query, names)).toEqual([{ user: users[2], index: 2 }]);
    }
    expect(filterAdminUsers(users, "team_leader", "罗阳", names)).toEqual([]);
  });

  it("uses the original name without a translation and distinguishes owners with the same Chinese name", () => {
    const other = { ...users[2], email: "other@company.com", displayName: "罗阳" };
    expect(adminUserLabel(users[0], names)).toBe("Admin");
    expect(adminUserLabel(users[2], names)).toBe("罗阳 · Alex Luo");
    expect(adminUserLabel(users[2], names, [users[2], other])).toBe("罗阳 · Alex Luo · member@company.com");
    expect(adminUserLabel(other, names, [users[2], other])).toBe("罗阳 · other@company.com");
  });

  it("switches role categories before applying search", () => {
    expect(filterAdminUsers(users, "super_admin", "").map(({ user }) => user.email)).toEqual(["admin@company.com"]);
    expect(filterAdminUsers(users, "team_leader", "").map(({ user }) => user.email)).toEqual(["admin@company.com", "lead@company.com"]);
    expect(filterAdminUsers(users, "team_leader", "tpm").map(({ user }) => user.email)).toEqual(["admin@company.com"]);
    expect(filterAdminUsers(users, "team_leader", "software").map(({ user }) => user.email)).toEqual(["lead@company.com"]);
    expect(filterAdminUsers(users, "user", "yang").map(({ user }) => user.email)).toEqual(["member@company.com"]);
    expect(filterAdminUsers(users, "user", "admin")).toEqual([]);
  });
});
