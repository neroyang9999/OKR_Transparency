import { describe, expect, it } from "vitest";
import type { AdminConfig } from "./admin/config";
import { accessFromAdminUser, authorizePublish, canManageTeam, getTeamEditPolicy } from "./admin/permissions";
import { buildMapTeamScope } from "./okr/map-team-scope";
import { organizationForQuarter, preferredTeam, visibleQuarterRecords } from "./team-organization";
import { project, newQuarter } from "../../local/model.mjs";

const names = ["Software", "Application Team", "QA Team", "TPM Team", "Hardware"];
const config: AdminConfig = {
  version: 2, revision: 1, defaultTeam: "Software", defaultPeriodId: "2026-q3",
  periods: ["2026-q3", "2026-q4"].map(id => ({ id, shortLabel: id, label: id, labelEn: id, status: "active" })),
  teams: names.map((name, i) => ({ name, id: name.toLowerCase(), enabled: true, color: "blue",
    owner: name + " lead", parentTeam: i > 0 && i < 4 ? "Software" : "" })),
  users: names.map(name => ({ email: name + "@example.org", displayName: name + " lead", enabled: true,
    role: "team_leader", teams: [name], ownerAliases: [] })),
  settings: { defaultLanguage: "zh", showEditLinks: true, allowProgressNotes: true, backupExportEnabled: true }
};

describe("Engineering reporting lines from 2026 Q4", () => {
  it("keeps the previous reporting lines, default and memberships for archived quarters", () => {
    for (const period of ["2025-q4", "2026-q2", "2026-q3"]) {
      expect(organizationForQuarter(config, period)).toBe(config);
    }
    expect(canManageTeam(config, "QA Team", accessFromAdminUser(config.users[0]))).toBe(true);
  });

  it.each(["2026-q4", "2027-q1", "2028-q3"])("shows only peers for %s and never inherits the retired team's permissions", period => {
    const flat = organizationForQuarter(config, period);
    expect(flat.teams.map(t => t.name)).toEqual(names.slice(1));
    expect(flat.teams.every(t => !t.parentTeam)).toBe(true);
    expect(flat.defaultTeam).not.toBe("Software");
    const oldLead = accessFromAdminUser(config.users[0]);
    const qa = accessFromAdminUser(config.users[2]);
    expect(canManageTeam(flat, "QA Team", oldLead)).toBe(false);
    expect(authorizePublish(flat, oldLead, "QA Team", "2026-q4").ok).toBe(false);
    expect(getTeamEditPolicy(flat, "QA Team", qa).canPublish).toBe(true);
    expect(canManageTeam(flat, "QA Team", qa)).toBe(true);
    expect(canManageTeam(flat, "Application Team", qa)).toBe(false);
    expect(buildMapTeamScope(flat.teams, [], "QA Team").childTeams).toEqual([]);
    expect(preferredTeam(flat, qa, "Hardware")).toBe("QA Team");
    expect(config.teams[2].parentTeam).toBe("Software");
    expect(config.users[0].teams).toEqual(["Software"]);
  });

  it("keeps old records intact and preserves names containing the word Software", () => {
    const rows = [{team:"Software"}, {team:"Software Tools"}, {team:"Hardware"}];
    expect(visibleQuarterRecords("2026-q4", rows)).toEqual(rows.slice(1));
    expect(visibleQuarterRecords("2026-q3", rows)).toBe(rows);
  });

  it("respects membership for returning leads and keeps former Software leads out of other teams", () => {
    const flat = organizationForQuarter(config, "2026-q4");
    const lead = { ...accessFromAdminUser(config.users[1]), teams: ["QA Team", "TPM Team"] };
    expect(preferredTeam(flat, lead, "TPM Team")).toBe("TPM Team");
    expect(preferredTeam(flat, lead, "Hardware")).toBe("QA Team");
    expect(preferredTeam(flat, { ...lead, role: "super_admin" }, "Hardware")).toBe("Hardware");
    expect(flat.users[0].teams).toEqual([]);
  });

  it("starts workspace quarters directly under Engineering without modifying the source", () => {
    const source = { period:"2026-q3", events:[], reports:[], people:[], startTeams:[
      {id:"eng",name:"Engineering",parent:""}, {id:"sw",name:"Software",parent:"eng"},
      {id:"qa",name:"QA Team",parent:"sw"}] };
    const next = newQuarter("2026-q4", source, "Lead");
    expect(project(next, 3).teams.map(t=>[t.id,t.parent])).toEqual([["eng",""],["qa","eng"]]);
    expect(project(source, 3).teams[2].parent).toBe("sw");
  });

  it("leaves a master assignment to the retired group unassigned without rewriting the saved plan", () => {
    const original = { id:"R1", master:true, mode:"lead", team:"software", home:"eng", title:"Result", editors:[], supports:[] };
    const db = { period:"2027-q2", startTeams:[{id:"eng",name:"Engineering",parent:""},
      {id:"software",name:"Software",parent:"eng"}], reports:[], events:[{month:1,changes:[original]}] };
    expect(project(db, 1).rows[0]).toMatchObject({ id:"R1", team:"eng", awaiting:true });
    expect(original.team).toBe("software");
  });
});
