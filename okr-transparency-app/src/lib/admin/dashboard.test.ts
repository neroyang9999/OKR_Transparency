import { expect, it } from "vitest";
import {
  adminEventText, diffVersionRecords, getAdminRuntimeSummary, lastConfigSave, pendingListText, quarterMoveConfirmation,
  type AdminQuarter, type PendingUpdates
} from "./dashboard";
import type { AdminConfig, AdminEvent } from "./config";
import type { OkrRecord } from "../okr/types";

const config: AdminConfig = {
  version: 2,
  revision: 1,
  defaultPeriodId: "2026-q3",
  periods: [{ id: "2026-q3", label: "Q3", labelEn: "Q3", shortLabel: "Q3", status: "active" }],
  defaultTeam: "Software",
  teams: [
    { id: "software", name: "Software", owner: "Lead", parentTeam: "", color: "blue", enabled: true },
    { id: "qa", name: "QA", owner: "QA Lead", parentTeam: "Software", color: "emerald", enabled: true }
  ],
  users: [{ email: "admin@example.com", displayName: "Admin", role: "super_admin", teams: [], ownerAliases: ["Admin"], enabled: true }],
  settings: { defaultLanguage: "zh", showEditLinks: true, allowProgressNotes: true, backupExportEnabled: true }
};

const objective: OkrRecord = {
  okr_id: "SW-O1", parent_id: "", level: "Team", team: "Software", objective: "Quality", kr: "", type: "Committed", owner: "Lead",
  baseline: "", target: "", actual: "", score: null, confidence: "Green", dependencies: "", risks: "", decisions_needed: "", source_doc_url: "", last_update: "2026-07-14"
};

it("shows audit messages in Chinese and leaves unknown ones as stored", () => {
  const details = ["2027-q1 QA 更换负责人", "users and access"];
  expect(adminEventText({ message: `Updated ${details.join(", ")}`, details })).toBe("修改了2027-q1 QA 更换负责人、成员与权限");
  expect(adminEventText({ message: "Published AP OPS 2026-q4" })).toBe("发布 AP OPS · 2026-q4");
  expect(adminEventText({ message: "2027 Q1 → 进行中", details: ["periods"] })).toBe("2027 Q1 → 进行中");
  expect(adminEventText({ message: "Unknown publish error" })).toBe("Unknown publish error");
});

it("finds who last changed the settings, not who handled feedback", () => {
  const event = (id: string, more: Partial<AdminEvent>): AdminEvent =>
    ({ id, type: "config.update", actor: "Admin", message: "Updated teams", createdAt: "", status: "ok", ...more });
  expect(lastConfigSave([event("1", { message: "Completed feedback 7" }), event("2", { type: "publish" }), event("3", { status: "error" }), event("4", {})])?.id).toBe("4");
  expect(lastConfigSave([])).toBeUndefined();
});

it("turns missing operational state into actionable attention items", () => {
  const summary = getAdminRuntimeSummary(config, [], [objective]);
  expect(summary.publishedTeamCount).toBe(1);
  expect(summary.attention.map((item) => item.id)).toEqual(expect.arrayContaining(["single-admin", "unpublished-teams"]));
});

it("flags having no open period, and a period left open after closing", () => {
  const period = (id: string, status: AdminConfig["periods"][number]["status"]) => ({ id, label: id, labelEn: id, shortLabel: id, status });
  const allLocked = getAdminRuntimeSummary({ ...config, periods: [period("2026-q3", "locked")] }, [], [objective]);
  expect(allLocked.attention.map((item) => item.id)).toContain("no-open-period");

  const overlap = getAdminRuntimeSummary({ ...config, periods: [period("2026-q4", "setting"), period("2026-q3", "active")] }, [], [objective]);
  expect(overlap.attention.map((item) => item.id)).not.toContain("too-many-open-periods");

  const forgotten = getAdminRuntimeSummary({ ...config, periods: [period("2026-q4", "active"), period("2026-q3", "closing"), period("2026-q2", "closing")] }, [], [objective]);
  expect(forgotten.attention.find((item) => item.id === "too-many-open-periods")?.title).toBe("3 个周期同时开放");
});

it("hides stale weekly-update health when progress notes are disabled", () => {
  const staleKr = { ...objective, okr_id: "SW-KR1", parent_id: "SW-O1", kr: "Ship", last_update: "2026-01-01" };
  const summary = getAdminRuntimeSummary(
    { ...config, settings: { ...config.settings, allowProgressNotes: false } },
    [],
    [objective, staleKr]
  );

  expect(summary.quality.staleCount).toBe(0);
  expect(summary.attention.some((item) => item.id === "stale-krs")).toBe(false);
});

it("describes the impact of restoring a version", () => {
  const current = [{ ...objective, owner: "Current Lead" }, { ...objective, okr_id: "SW-O2", objective: "Remove me" }];
  const target = [{ ...objective, owner: "Previous Lead" }, { ...objective, okr_id: "SW-O3", objective: "Restore me" }];
  const diff = diffVersionRecords(current, target);
  expect(diff).toMatchObject({ changeCount: 1, restoreCount: 1, removeCount: 1 });
  expect(diff.changes.find((change) => change.id === "SW-O1")?.fields).toContain("owner");
});

const q1 = (patch: Partial<AdminQuarter> = {}): AdminQuarter => ({ id: "2027-q1", shortLabel: "2027 Q1", source: "workspace", status: "active", ...patch });
const q4 = (patch: Partial<AdminQuarter> = {}): AdminQuarter => ({ id: "2026-q4", shortLabel: "2026 Q4", source: "engineering", status: "locked", ...patch });
const q3: AdminQuarter = { id: "2026-q3", shortLabel: "2026 Q3", source: "team", hasBoard: true, teamStatus: "active" };
const pending: PendingUpdates = {
  period: "2027-q1", month: 2, calendarMonth: 2, stage: "active", unassigned: 0, inactiveOwners: 1,
  items: [
    { owner: "Ann", email: "ann@example.com", team: "QA", id: "a", title: "Ship\n the  tool" },
    { owner: "Bo", email: "", team: "QA", id: "b", title: "Cut defects" },
    { owner: "Ann", email: "ann@example.com", team: "Software", id: "c", title: "Hire" }
  ]
};

it("judges the workspace instead of the archived quarters once it runs", () => {
  const stale = { ...objective, okr_id: "SW-KR1", parent_id: "SW-O1", kr: "Ship", owner: "", last_update: "2026-01-01" };
  const locked = { ...config, periods: config.periods.map((period) => ({ ...period, status: "locked" as const })) };
  const ids = (quarters: AdminQuarter[], waiting?: PendingUpdates | null) =>
    getAdminRuntimeSummary(locked, [], [stale], quarters, waiting).attention.map((item) => item.id);

  expect(ids([])).toEqual(expect.arrayContaining(["no-open-period", "unpublished-teams", "missing-owners", "stale-krs"]));
  expect(ids([q1({ unassigned: 0 }), q4(), q3], null)).toEqual(["single-admin"]);
  expect(ids([q1({ unassigned: 14 }), q4(), q3], pending)).toEqual(["single-admin", "unassigned-2027-q1", "missing-updates-2027-q1", "inactive-owners"]);
  expect(ids([q1({ status: "locked", unassigned: 3 }), q3], null)).toEqual(["no-open-period", "single-admin"]);
});

it("does not read an unknown unassigned count as zero", () => {
  const titles = (waiting?: PendingUpdates) =>
    getAdminRuntimeSummary(config, [], [], [q1()], waiting).attention.map((item) => item.title);
  expect(titles().some((title) => title.includes("未分配团队"))).toBe(false);
  expect(titles({ ...pending, unassigned: 5 })).toContain("2027 Q1 有 5 条总表 KR 未分配团队");
});

it("writes a reminder list with one block per person", () => {
  expect(pendingListText(pending, "https://okr.example.com")).toBe([
    "2027 Q1 · 2 月进展待更新，共 3 条",
    "Ann ann@example.com · 2 条\n- Ship the tool\n- Hire\n填写：https://okr.example.com/my?period=2027-q1&month=2",
    "Bo · 1 条\n- Cut defects\n填写：https://okr.example.com/my?period=2027-q1&month=2"
  ].join("\n\n"));
});

it("keeps the last month of a closing quarter on the list after the next one has started", () => {
  const turn: PendingUpdates = { ...pending, period: "2027-q2", calendarMonth: 4, items: [],
    closing: [{ period: "2027-q1", calendarMonth: 3, items: pending.items.slice(0, 1) }] };
  const quarters = [q1({ id: "2027-q2", shortLabel: "2027 Q2" }), q1({ status: "closing" })];
  const items = getAdminRuntimeSummary(config, [], [], quarters, turn).attention;
  expect(items.find((item) => item.id === "missing-updates-2027-q1")).toMatchObject({
    title: "2027 Q1 · 3 月有 1 条 KR 未更新", href: "/search?period=2027-q1&tab=monthly&month=3&status=due"
  });
  const text = pendingListText(turn, "https://okr.example.com");
  expect(text).toMatch(/^2027 Q1 · 3 月进展待更新，共 1 条/);
  expect(text).not.toContain("2027 Q2");
});

it("says what starting a quarter closes and what is still unassigned", () => {
  const draft = q1({ status: "setting", unassigned: 14 });
  const start = quarterMoveConfirmation(draft, "active", [draft, q4(), q3]);
  expect(start).toContain("2026 Q4 将转为收尾中");
  expect(start).not.toContain("2026 Q3");
  expect(start).toContain("还有 14 条总表 KR 未分配团队");

  const next = q1({ id: "2027-q2", shortLabel: "2027 Q2", status: "setting" });
  const later = quarterMoveConfirmation(next, "active", [next, q1(), q4({ source: "team", hasBoard: true, teamStatus: "locked" })]);
  expect(later).toContain("2027 Q1 将转为收尾中");
  expect(later).not.toContain("未分配");

  const closing = q4({ source: "team", hasBoard: true, teamStatus: "closing" });
  expect(quarterMoveConfirmation(closing, "locked", [q1(), closing])).toContain("锁定 2026 Q4？");
});
