import { describe, expect, it } from "vitest";
import type { AdminConfig } from "@/lib/admin/config";
import { memberLinks } from "./member-links";
import { isMemberScopedRecord, memberScopedRecords, ownerScopeForMember, ownerScopeForTeam, teamScopedRecords } from "./owner-scope";
import type { OkrRecord } from "./types";

const config = {
  teams: [
    { id: "tpm", name: "TPM Team", owner: "TPM Lead", parentTeam: "Software", color: "blue", enabled: true }
  ],
  users: [
    { email: "lead@unitxlabs.com", displayName: "Team Leader", role: "team_leader", teams: ["TPM Team"], ownerAliases: ["TPM Lead"], enabled: true },
    { email: "yang.luo@unitxlabs.com", displayName: "Yang Luo", role: "user", teams: ["TPM Team"], ownerAliases: ["Yang Luo"], enabled: true }
  ]
} as AdminConfig;

describe("OKR owner scopes", () => {
  it("uses the real team leader while retaining the legacy owner alias", () => {
    const scope = ownerScopeForTeam(config, "TPM Team");

    expect(scope?.owner).toBe("Team Leader");
    expect(scope?.objectiveScope).toBe("team");
    expect(scope?.aliases).toEqual(expect.arrayContaining(["TPM Lead", "Team Leader", "lead@unitxlabs.com"]));
    expect(scope?.aliases).not.toContain("Yang Luo");
  });

  it("resolves a member only inside the configured team", () => {
    expect(ownerScopeForMember(config, "TPM Team", "YANG.LUO@UNITXLABS.COM")).toEqual({
      owner: "Yang Luo",
      aliases: ["Yang Luo", "yang.luo@unitxlabs.com"],
      objectiveScope: "member",
      ownerEmail: "yang.luo@unitxlabs.com"
    });
    expect(ownerScopeForMember(config, "QA Team", "yang.luo@unitxlabs.com")).toBeNull();
  });
});

describe("personal OKR navigation", () => {
  const personal = {
    team: "TPM Team", objective_scope: "member", owner_email: "YANG.LUO@UNITXLABS.COM",
    owner: "Former name", okr_id: "O1", kr: ""
  } as OkrRecord;

  it("preserves the quarter and language, and resolves KR owners independently of parent email", () => {
    const link = memberLinks(config, "2026-q2", "en");
    expect(link(personal)).toBe("/?team=TPM+Team&period=2026-q2&member=yang.luo%40unitxlabs.com&lang=en");
    expect(link({...personal, kr: "Deliver", owner: "TPM Lead"})).toContain("member=lead%40unitxlabs.com");
    expect(link({...personal, team: "QA Team"})).toBeUndefined();
    expect(link({...personal, owner_email: undefined, owner: "Yang Luo"})).toBeUndefined();
    expect(link({...personal, owner_email: "old@example.org", owner: "Yang Luo"})).toBeUndefined();
  });

  it("skips ambiguous or disabled owners", () => {
    const other = {...config.users[1], email: "other@example.org"};
    const link = memberLinks({...config, users: [...config.users, other]}, "2026-q3", "zh");
    expect(link({team: "TPM Team", owner: "Yang Luo"})).toBeUndefined();
    expect(link(personal)).toContain("member=yang.luo");
    expect(memberLinks({...config, users: [{...other, enabled:false}]}, "2026-q3", "zh")({owner:"Yang Luo"})).toBeUndefined();
  });

  it("includes the member's published objectives and their KRs, never team goals or namesakes", () => {
    const kr = {...personal, okr_id:"K1", parent_id:"O1", kr:"Result", owner:"Another owner"};
    const records = [personal, kr, {...personal, okr_id:"T1", objective_scope:"team" as const},
      {...personal, okr_id:"M2", owner_email:"other@example.org"}];
    expect(memberScopedRecords(records, "yang.luo@unitxlabs.com")).toEqual([personal, kr]);
    expect(memberScopedRecords(records, "new@example.org")).toEqual([]);
  });
});

describe("team-scoped records", () => {
  const record = (okrId: string, objectiveScope?: OkrRecord["objective_scope"]) => ({
    okr_id: okrId,
    team: "TPM Team",
    owner: "Yang Luo",
    objective_scope: objectiveScope
  } as OkrRecord);

  it("treats a record without an explicit scope as a team record", () => {
    expect(isMemberScopedRecord(record("TPM-TEAM-O1"))).toBe(false);
    expect(isMemberScopedRecord(record("TPM-TEAM-O2", "team"))).toBe(false);
    expect(isMemberScopedRecord(record("TPM-MEMBER-O1", "member"))).toBe(true);
  });

  it("drops the personal OKRs a member aligned into the team", () => {
    const records = [
      record("TPM-TEAM-O1", "team"),
      record("TPM-TEAM-O1-KR1", "team"),
      record("TPM-LEGACY-O1"),
      record("TPM-MEMBER-O1", "member"),
      record("TPM-MEMBER-O1-KR1", "member")
    ];

    expect(teamScopedRecords(records).map((item) => item.okr_id)).toEqual([
      "TPM-TEAM-O1",
      "TPM-TEAM-O1-KR1",
      "TPM-LEGACY-O1"
    ]);
  });
});
