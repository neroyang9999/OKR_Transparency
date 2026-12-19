import { describe, expect, it } from "vitest";
import type { AdminConfig } from "./admin/config";
import { accessFromAdminUser } from "./admin/permissions";
import { buildActionCenter, teamPublications } from "./action-center";
import type { OkrDraft } from "./okr/edit-types";
import type { OkrRecord } from "./okr/types";

const config: AdminConfig = {
  version: 2,
  revision: 1,
  defaultPeriodId: "2026-q3",
  periods: [{ id: "2026-q3", label: "Q3", labelEn: "Q3", shortLabel: "Q3", status: "active" }],
  defaultTeam: "Software",
  teams: [
    { id: "software", name: "Software", owner: "Lead", parentTeam: "", color: "blue", enabled: true },
    { id: "app", name: "Application", owner: "App Lead", parentTeam: "Software", color: "blue", enabled: true },
    { id: "hardware", name: "Hardware", owner: "HW Lead", parentTeam: "", color: "green", enabled: true }
  ],
  users: [
    { email: "lead@company.com", displayName: "Lead", role: "team_leader", teams: ["Software"], ownerAliases: ["Lead"], enabled: true },
    { email: "member@company.com", displayName: "Member", role: "user", teams: ["Software"], ownerAliases: ["Member"], enabled: true }
  ],
  settings: { defaultLanguage: "zh", showEditLinks: true, allowProgressNotes: true, backupExportEnabled: true }
};

const records: OkrRecord[] = [
  kr("SW-KR1", "Software", "Member", "Red", "2026-07-01", "Blocked", "Need decision"),
  kr("SW-KR2", "Software", "Member", "Green", "2026-07-12"),
  kr("SW-KR3", "Software", "Other", "Yellow", "2026-07-01")
];

describe("team publication status", () => {
  const personal = {
    ...objective("M1", "Software", "Member", ""),
    objective_scope: "member" as const, owner_email: "MEMBER@company.com"
  };

  it("includes managed descendants, excludes other teams and hides the view from members", () => {
    const lead = accessFromAdminUser(config.users[0]);
    const member = accessFromAdminUser(config.users[1]);
    expect(teamPublications(config, member, [personal], [])).toEqual([]);
    const status = teamPublications(config, lead, [personal], []);
    expect(status.map(row => row.team)).toEqual(["Software", "Application"]);
    expect(status[0]).toMatchObject({ published: false, publishedCount: 1 });
    expect(status[1]).toMatchObject({ published: false, members: [] });
  });

  it("shows only the selected member's published objectives and their child KRs in the roster", () => {
    const lead = accessFromAdminUser(config.users[0]);
    const child = { ...records[0], okr_id: "M1-KR1", parent_id: personal.okr_id, owner: "Lead" };
    const rows = [personal, child, ...records, { ...personal, okr_id: "M2", team: "Application" },
      { ...personal, okr_id: "M3", owner_email: "other@company.com" }];
    const [team] = teamPublications(config, lead, rows, [draft("Software", "draft")]);
    expect(team.members.find(m => m.user.email === "member@company.com")?.personal).toEqual([personal, child]);
    expect(team.members.find(m => m.user.email === "lead@company.com")?.personal).toEqual([]);
  });

  it("keeps published objectives visible alongside drafts and ignores KR ownership", () => {
    const lead = accessFromAdminUser(config.users[0]);
    const saved = draft("Software", "draft");
    saved.objectives.push({...saved.objectives[0], id: "M1", objectiveScope: "member", ownerEmail: "member@company.com"});
    const live = [objective("T1", "Software", "Member", ""), ...records];
    const [team] = teamPublications(config, lead, live, [saved]);
    expect(team).toMatchObject({ published: true, hasDraft: true, publishedCount: 0 });
    expect(team.members.find(row => row.user.email === "member@company.com")).toMatchObject({ published: false, hasDraft: true });
    const [updated] = teamPublications(config, lead, [...live, personal], [saved]);
    expect(updated.members.find(row => row.user.email === "member@company.com")).toMatchObject({ published: true, hasDraft: true });
  });

  it("keeps unassigned historical personal goals separate from the current roster", () => {
    const lead = accessFromAdminUser(config.users[0]);
    const missing = {...personal, okr_id:"missing", owner_email:undefined};
    const former = {...personal, okr_id:"former", owner_email:"former@company.com"};
    const outside = {...former, okr_id:"outside",team:"Hardware"};
    const teamGoal = objective("T1","Software","Member","");
    const [team] = teamPublications(config, lead, [personal,missing,former,outside,teamGoal], []);
    expect(team.publishedCount).toBe(1);
    expect(team.unmatched.map(row => row.okr_id)).toEqual(["missing","former"]);
    expect(team.members.find(row => row.published)?.personal).toEqual([personal]);
  });

  it("does not count disabled members, ambiguous legacy owners or personal drafts as team publications", () => {
    const lead = accessFromAdminUser(config.users[0]);
    const hidden = {...config, users: [{...config.users[1], enabled: false}]};
    const saved = draft("Software", "draft");
    saved.objectives[0].objectiveScope = "member";
    saved.objectives[0].ownerEmail = config.users[1].email;
    expect(teamPublications(hidden, lead, [personal], [saved])[0]).toMatchObject({
      published: false, hasDraft: false, publishedCount: 0, members: []
    });
    expect(teamPublications(config, lead, [{...personal, owner_email: undefined}], [])[0].publishedCount).toBe(0);
  });
});

describe("action center", () => {
  it("shows only owned KRs and derives stale and attention lists", () => {
    const access = accessFromAdminUser(config.users[1]);
    const result = buildActionCenter({
      config,
      access,
      periodId: "2026-q3",
      records,
      progressNotes: [],
      drafts: [],
      now: new Date("2026-07-14T12:00:00.000Z")
    });

    expect(result.ownedKrs.map((item) => item.record.okr_id)).toEqual(["SW-KR1", "SW-KR2"]);
    expect(result.staleKrs.map((item) => item.record.okr_id)).toEqual(["SW-KR1"]);
    expect(result.attentionKrs.map((item) => item.record.okr_id)).toEqual(["SW-KR1"]);
  });

  it("counts an objective progress note as activity for its child KR", () => {
    const access = accessFromAdminUser(config.users[1]);
    const result = buildActionCenter({
      config,
      access,
      periodId: "2026-q3",
      records: [records[0]],
      progressNotes: [{
        team: "Software",
        periodId: "2026-q3",
        objectiveId: "SW-O1",
        weekStart: "2026-07-13",
        summary: "Updated",
        status: "Red",
        risks: "Blocked",
        nextSteps: "Escalate",
        actual: "",
        progress: null,
        evidenceUrl: "",
        updatedBy: "Member",
        updatedAt: "2026-07-13T08:00:00.000Z"
      }],
      drafts: [],
      now: new Date("2026-07-14T12:00:00.000Z")
    });

    expect(result.staleKrs).toHaveLength(0);
  });

  it("hides stale update work when weekly progress is disabled", () => {
    const access = accessFromAdminUser(config.users[1]);
    const result = buildActionCenter({
      config: { ...config, settings: { ...config.settings, allowProgressNotes: false } },
      access,
      periodId: "2026-q3",
      records: [{ ...records[0], last_update: "2026-06-30" }],
      progressNotes: [],
      drafts: [],
      now: new Date("2026-07-14T12:00:00.000Z")
    });

    expect(result.staleKrs).toHaveLength(0);
    expect(result.updateDueKrs.map((item) => item.record.okr_id)).toEqual(["SW-KR1"]);
    expect(result.attentionKrs.map((item) => item.record.okr_id)).toEqual(["SW-KR1"]);
  });

  it("shows other teams aligned to an owned KR", () => {
    const access = accessFromAdminUser(config.users[1]);
    const result = buildActionCenter({
      config,
      access,
      periodId: "2026-q3",
      records: [
        records[0],
        objective("APP-O1", "Application", "App Lead", "SW-KR1"),
        objective("HW-O1", "Hardware", "HW Lead", "SW-KR3"),
        objective("SW-O1-CHILD", "Software", "Other", "SW-KR1")
      ],
      progressNotes: [],
      drafts: []
    });

    expect(result.alignmentUpdates.map((item) => item.source.okr_id)).toEqual(["APP-O1"]);
    expect(result.alignmentUpdates[0].target.okr_id).toBe("SW-KR1");
  });

  it("shows alignments into the user's team scope", () => {
    const access = accessFromAdminUser(config.users[0]);
    const result = buildActionCenter({
      config,
      access,
      periodId: "2026-q3",
      records: [
        kr("SW-KR4", "Software", "Other", "Green", "2026-07-12"),
        objective("APP-O1", "Application", "App Lead", "SW-KR4")
      ],
      progressNotes: [],
      drafts: []
    });

    expect(result.alignmentUpdates.map((item) => item.source.okr_id)).toEqual(["APP-O1"]);
  });

  it("separates team and own drafts, leaving other members in the roster only", () => {
    const mixed = draft("Software", "draft");
    const personal = (ownerEmail: string) => ({ ...mixed.objectives[0], id: ownerEmail, objectiveScope: "member" as const, ownerEmail });
    mixed.objectives.push(personal("LEAD@company.com"), personal("member@company.com"));
    const input = { config, periodId: mixed.periodId, records: [], progressNotes: [], drafts: [mixed] };
    const lead = accessFromAdminUser(config.users[0]);
    const member = accessFromAdminUser(config.users[1]);
    expect(buildActionCenter({ ...input, access: lead }).pendingReviews).toMatchObject([
      { team: "Software", draftObjectiveCount: 1 },
      { team: "Software", ownerEmail: lead.email, draftObjectiveCount: 1 }
    ]);
    expect(buildActionCenter({ ...input, access: member }).pendingReviews).toMatchObject([
      { team: "Software", ownerEmail: member.email, draftObjectiveCount: 1 }
    ]);
    mixed.objectives = [personal(member.email)];
    expect(buildActionCenter({ ...input, access: lead }).pendingReviews).toEqual([]);
    expect(buildActionCenter({ ...input, access: member, periodId: "2026-q4" }).pendingReviews).toEqual([]);
    expect(buildActionCenter({ ...input, access: member, okrOpen: false }).pendingReviews).toEqual([]);
  });

  it("counts one enabled account per team, including a lead but excluding incomplete identities", () => {
    const member = { ...config.users[1], teams: ["Software", "Application"] };
    const users = [config.users[0], member, { ...member, email: "MEMBER@company.com" },
      { ...member, displayName: "New User", email: "new-user-1@company.com" }];
    const live = { ...objective("personal", "Software", "Member", ""), objective_scope: "member" as const, owner_email: member.email };
    const [team, child] = teamPublications({ ...config, users }, accessFromAdminUser(users[0]), [live], []);
    expect([team.members.length, team.publishedCount, child.members.length, child.publishedCount]).toEqual([2, 1, 1, 0]);
    expect(teamPublications(config, accessFromAdminUser({ ...member, role: "team_leader", teams: ["Application"] }), [], [])
      .map(row => row.team)).toEqual(["Application"]);
    expect(teamPublications(config, accessFromAdminUser({ ...member, role: "super_admin" }), [], [])).toHaveLength(3);
    expect(teamPublications(config, accessFromAdminUser({ ...member, teams: [] }), [], [])).toEqual([]);
  });

  it("shows pending drafts only inside a team leader's publish scope", () => {
    const access = accessFromAdminUser(config.users[0]);
    const result = buildActionCenter({
      config,
      access,
      periodId: "2026-q3",
      records: [],
      progressNotes: [],
      drafts: [draft("Software", "draft"), draft("Application", "draft"), draft("Hardware", "draft"), draft("Software", "published")],
      now: new Date("2026-07-14T12:00:00.000Z")
    });

    expect(result.pendingReviews.map((item) => item.team)).toEqual(["Application", "Software"]);
  });

  it("asks for nothing to be updated in a period still being drafted", () => {
    const access = accessFromAdminUser(config.users[1]);
    const result = buildActionCenter({
      config,
      access,
      periodId: "2026-q4",
      records,
      progressNotes: [],
      drafts: [],
      progressOpen: false,
      now: new Date("2026-07-14T12:00:00.000Z")
    });

    // Freshly published KRs default to Yellow and have no check-ins yet; neither is a to-do before the period starts.
    expect(result.ownedKrs.map((item) => item.record.okr_id)).toEqual(["SW-KR1", "SW-KR2"]);
    expect(result.updateDueKrs).toEqual([]);
    expect(result.attentionKrs).toEqual([]);
  });

  it("stops queueing draft reviews once a period's OKRs are frozen", () => {
    const access = accessFromAdminUser(config.users[0]);
    const result = buildActionCenter({
      config,
      access,
      periodId: "2026-q3",
      records: [],
      progressNotes: [],
      drafts: [draft("Software", "draft")],
      okrOpen: false
    });

    expect(result.pendingReviews).toEqual([]);
  });
});

function kr(id: string, team: string, owner: string, confidence: OkrRecord["confidence"], lastUpdate: string, risks = "", decisions = ""): OkrRecord {
  return {
    okr_id: id,
    parent_id: "SW-O1",
    level: "Team",
    team,
    objective: "Objective",
    kr: id,
    type: "Committed",
    owner,
    baseline: "0",
    target: "100",
    actual: "",
    score: 0.5,
    confidence,
    dependencies: "",
    risks,
    decisions_needed: decisions,
    source_doc_url: "page-edit",
    last_update: lastUpdate
  };
}

function draft(team: string, status: "draft" | "published"): OkrDraft {
  return {
    version: 1,
    team,
    periodId: "2026-q3",
    updatedAt: team === "Application" ? "2026-07-14T11:00:00.000Z" : "2026-07-14T10:00:00.000Z",
    objectives: [{
      id: `${team}-O1`,
      periodId: "2026-q3",
      team,
      title: "Objective",
      owner: "Lead",
      type: "Committed",
      confidence: "Green",
      weight: 100,
      progress: 0,
      status,
      keyResults: []
    }]
  };
}

function objective(id: string, team: string, owner: string, alignedToId: string): OkrRecord {
  return {
    ...kr(id, team, owner, "Green", "2026-07-13"),
    parent_id: "",
    objective: `${id} Objective`,
    kr: "",
    score: null,
    aligned_to_id: alignedToId
  };
}
