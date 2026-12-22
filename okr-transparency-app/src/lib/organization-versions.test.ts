import { describe, expect, it } from "vitest";
import type { AdminConfig } from "./admin/config";
import { normalizeAdminConfig } from "./admin/config";
import { accessFromAdminUser, getTeamEditPolicy } from "./admin/permissions";
import { organizationForQuarter, quarterAccess } from "./team-organization";
import { applyRosterChange, rosterFor, type RosterTeam } from "./organization-versions";

const base: AdminConfig = {
  version: 2, revision: 10, defaultPeriodId: "2026-q3", defaultTeam: "Software",
  periods: [{ id: "2026-q3", label: "Q3", labelEn: "Q3", shortLabel: "Q3", status: "locked" }],
  teams: ["Software", "QA", "Hardware"].map(name => ({
    name, id: name.toLowerCase(), owner: name, parentTeam: name === "QA" ? "Software" : "", enabled: true, color: "blue"
  })),
  users: ["Software", "QA", "Hardware", "New"].map(name => ({
    email: name.toLowerCase() + "@example.org", displayName: name, ownerAliases: [name],
    teams: name === "New" ? ["Hardware"] : [name], enabled: true, role: name === "New" ? "user" : "team_leader"
  })),
  settings: { defaultLanguage: "zh", allowProgressNotes: true, backupExportEnabled: true, showEditLinks: true }
};
const q1 = "2027-q1";
const team: RosterTeam = { id: "", name: "Robotics", lead: "new@example.org", members: ["qa@example.org"], color: "emerald" };
function change(config: AdminConfig, period: string, input: RosterTeam, retire = false) {
  return applyRosterChange(config, period, input, retire, "Admin");
}

describe("quarter-effective organization", () => {
  it("keeps old teams intact, projects new teams forward and does not promote members in their other teams", () => {
    const saved = normalizeAdminConfig(change(base, q1, team));
    expect(organizationForQuarter(saved, "2026-q3").teams.map(t => t.name)).toEqual(["Software", "QA", "Hardware"]);
    expect(organizationForQuarter(saved, "2026-q4").teams.map(t => t.name)).toEqual(["QA", "Hardware"]);
    const next = organizationForQuarter(saved, "2027-q2");
    expect(next.teams.map(t => t.name)).toEqual(["QA", "Hardware", "Robotics"]);
    const lead = quarterAccess(next, accessFromAdminUser(base.users[3]));
    expect(getTeamEditPolicy(next, "Robotics", lead).canPublish).toBe(true);
    expect(getTeamEditPolicy(next, "Hardware", lead).canPublish).toBe(false);
    const qa = quarterAccess(next, accessFromAdminUser(base.users[1]));
    expect(getTeamEditPolicy(next, "Robotics", qa).canPublish).toBe(false);
    expect(getTeamEditPolicy(next, "QA", qa).canPublish).toBe(true);
    expect(base.teams).toHaveLength(3);
  });

  it("keeps a stable identity, preserves earlier names and retires without deleting prior rows", () => {
    const created = change(base, q1, team);
    const added = rosterFor(created, q1).find(t => t.name === team.name)!;
    const renamed = change(created, "2027-q2", { ...added, name: "Robotics Lab", lead: "qa@example.org", members: [] });
    const latest = rosterFor(renamed, "2027-q2").find(t => t.id === added.id)!;
    expect(latest.name).toBe("Robotics Lab");
    expect(rosterFor(renamed, q1).find(t => t.id === added.id)?.name).toBe("Robotics");
    const retired = change(renamed, "2027-q3", latest, true);
    expect(rosterFor(retired, "2027-q3").some(t => t.id === added.id)).toBe(false);
    expect(rosterFor(retired, "2027-q2").some(t => t.id === added.id)).toBe(true);
    expect(retired.organizationChanges).toHaveLength(3);
    expect(() => change(retired, "2027-q4", team)).toThrow();
  });

  it("rejects edits to history, name reuse, unknown identities and accidental backdating", () => {
    expect(() => change(base, "2026-q3", team)).toThrow();
    for (const name of ["Software", "Engineering", "qa", " "]) expect(() => change(base, q1, {...team, name})).toThrow();
    expect(() => change(base, q1, {...team, lead:"unknown"})).toThrow();
    expect(() => change(base, q1, {...team, members:["unknown"]})).toThrow();
    const qa = rosterFor(base, q1)[0];
    const later = change(base, q1, {...qa, color:"rose"});
    expect(() => change(later, "2026-q4", {...qa, color:"amber"})).toThrow();
  });
});
