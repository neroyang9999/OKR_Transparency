import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import MyActionsPage from "./page";
import WorkspaceActions from "@lab/MyActions";
import type { AdminPeriodStatus } from "@/lib/admin/config";
import type { Q4Plan } from "../engineering/model";

const readRecords = vi.hoisted(() => vi.fn(async (id: string) =>
  Array.from({ length: id === "2026-q4" ? 2 : id === "2026-q3" ? 1 : 0 }, (_, index) => ({
    okr_id: "KR" + index, kr: id + " task " + index, team: "QA", owner: "Member",
    confidence: "Red", score: null, last_update: "", risks: "", decisions_needed: ""
  }))));
vi.mock("@/lib/okr/drafts", () => ({ readPeriodRecords: readRecords, readStoredDraft: async () => null }));
const calendar = vi.hoisted(() => vi.fn());
vi.mock("@/lib/quarter-workspace", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/quarter-workspace")>(), opensWorkspace: async () => false, getCalendar: calendar
}));
vi.mock("@lab/Workspace", () => ({ default: () => null }));
const browser = vi.hoisted(() => ({ language: undefined as string | undefined }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => name === "okr-lang" && browser.language ? { value: browser.language } : undefined }),
  headers: async () => new Headers({ "accept-language": "zh-CN,zh;q=0.9" })
}));
vi.mock("@/components/app-shell", () => ({ AppShell: ({ children }) => children }));
const q4 = vi.hoisted(() => ({ plan: null as Q4Plan | null }));
vi.mock("@/lib/engineering/preview", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/engineering/preview")>(),
  previewEnabled: () => false, engineeringLive: () => true,
  q4Plan: () => { if (!q4.plan) throw new Error("No snapshot"); return q4.plan; }
}));
const readMonths = vi.hoisted(() => vi.fn());
vi.mock("@/lib/storage/firestore", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/storage/firestore")>(), readFirestoreDocumentWithMetadata: readMonths
}));
const signedIn = vi.hoisted(() => ({ role: "user", team: "", periods: [] as { id: string; shortLabel: string; status: AdminPeriodStatus }[] }));
vi.mock("@/lib/admin/page-access", () => ({
  getPageAccess: async () => {
    const { role, periods } = signedIn;
    const teams = signedIn.team ? [signedIn.team] : [];
    const user = { role, email: "member@example.org", displayName: "Member", ownerAliases: ["Member"], teams };
    return {
      access: { ...user, source: "iap" },
      adminConfig: {
        defaultPeriodId: "2026-q4", teams: teams.map(name => ({ id: name, name, owner: "", parentTeam: "", color: "", enabled: true })),
        users: [{ ...user, enabled: true }], settings: { defaultLanguage: "zh" }, periods
      }
    };
  }
}));

const open = (status: AdminPeriodStatus = "active") => [
  { id: "2026-q4", shortLabel: "2026 Q4", status }, { id: "2026-q3", shortLabel: "2026 Q3", status: "closing" as const }
];
beforeEach(() => {
  readRecords.mockReset();
  readMonths.mockReset().mockResolvedValue(null);
  calendar.mockReturnValue(null);
  q4.plan = null;
  Object.assign(signedIn, { role: "user", team: "", periods: open() });
});

const task = { title: "", short: "", goal: "", original: "", owner: "Member" };
const december: Q4Plan = {
  groups: [{ id: "O1", cn: "图书馆", en: "Library", rows: [
    { ...task, id: "1-1", title: "书目" }, { ...task, id: "1-2", title: "书架" }, { ...task, id: "1-3", title: "已移交" },
    { ...task, id: "1-4", title: "他人", owner: "Someone Else" }
  ] }],
  changes: { "1-3": { kind: "移交", note: "" } }, entries: {}, references: {}, reports: {}, actuals: {}
};
const filed = (...ids: string[]) => ({
  updateTime: "v1", value: { entries: Object.fromEntries(ids.map(id => [id + "@12", { score: 50, note: "已完成", flag: false }])) }
});
const page = async (query: Record<string, string> = {}) =>
  renderToStaticMarkup(await MyActionsPage({ searchParams: Promise.resolve({ period: "2026-q4", ...query }) }));
const monthly = "/engineering?period=2026-q4&amp;tab=monthly&amp;month=12";

it.each(["followup", "review", "teams", "fill"])("shows only history for an archived quarter even with filter=%s", async filter => {
  calendar.mockReturnValue({ periods: [
    { id: "2026-q3", shortLabel: "2026 Q3", source: "team", hasBoard: true, teamStatus: "active" }
  ] });
  const html = renderToStaticMarkup(await MyActionsPage({ searchParams: Promise.resolve({ period: "2026-q3", filter }) }));
  expect(html).toContain('aria-expanded="false"');
  expect(html).toContain("2026 Q3");
  expect(html).toContain("已归档");
  expect(html).not.toContain("<select");
  expect(html).toContain("历史记录");
  expect(html).toContain("2026-q3 task 0");
  expect(html).toContain("/okr/KR0?period=2026-q3");
  expect(html).not.toMatch(/待跟进|待发布|待填写|更新进展|编辑 KR|按优先级|mode=edit|filter=|待决策|需关注/);
});

it("shows an empty archive without reading records from another quarter", async () => {
  calendar.mockReturnValue({ periods: [{ id: "2025-q4", shortLabel: "2025 Q4", source: "engineering" }] });
  const html = renderToStaticMarkup(await MyActionsPage({ searchParams: Promise.resolve({ period: "2025-q4", lang: "en" }) }));
  expect(html).toContain("2025 Q4");
  expect(html).toContain("Archived");
  expect(html).toContain("No KR history for this quarter.");
  expect(html).not.toMatch(/Follow-up|Pending publication|Update progress/);
  expect(readRecords.mock.calls.map(([id]) => id)).toEqual(["2025-q4"]);
});

it("opens in the language someone chose before, whatever a link says", async () => {
  calendar.mockReturnValue({ periods: [{ id: "2025-q4", shortLabel: "2025 Q4", source: "engineering" }] });
  const show = async (query: object) => renderToStaticMarkup(await MyActionsPage({ searchParams: Promise.resolve({ period: "2025-q4", ...query }) }));
  try {
    expect(await show({})).not.toContain("No KR history for this quarter.");
    browser.language = "en";
    expect(await show({})).toContain("No KR history for this quarter.");
    browser.language = "zh";
    expect(await show({ lang: "en" })).not.toContain("No KR history for this quarter.");
  } finally { browser.language = undefined; }
});

it("keeps a locked workspace read-only even with a previous draft tab selected", () => {
  const ctx = {
    actor: "Member", db: { stage: "locked" }, filter: { actionTab: "draftPlans" },
    teams: [{ id: "qa", name: "QA", lead: "Member" }], personalRows: [], allPersonal: [], publishedPersonal: [], memberUnits: [], candidates: [],
    rows: [{ id: "KR1", title: "Historical result", owner: "Member", team: "qa", stage: "locked",
      issues: [{ kind: "risk", text: "Past issue" }], supports: [], risk: true }],
    month: 3, thisMonth: 3, monthLabel: String, english: true, reportable: false, editable: false, tr: (text: string) => text
  };
  const html = renderToStaticMarkup(<WorkspaceActions ctx={ctx}/>);
  expect(html).toContain("Historical result");
  expect(html).toContain("Read only");
  expect(html).toContain("View details");
  expect(html).not.toMatch(/Team publishing|Follow-up|Team follow-up|My updates|Drafts|View issues/);
});

it.each([[undefined, "2026-q4", 0, "进行中"], ["2026-q3", "2026-q3", 1, "收尾中"]] as const)(
  "limits My actions to one quarter when period is %s", async (period, selected, count, stage) => {
    q4.plan = december;
    readMonths.mockResolvedValue(filed("1-1", "1-2"));
    const filter = selected === "2026-q4" ? "owned" : undefined;
    const html = renderToStaticMarkup(await MyActionsPage({ searchParams: Promise.resolve({ period, filter }) }));
    expect(readRecords.mock.calls.map(([id]) => id)).toEqual([selected]);
    expect(html).toContain(`待跟进 <span>${count}</span>`);
    expect(html).toContain(stage);
    expect(html).toContain(`${selected} task 0`);
    expect(html).toContain(`/okr/KR0?period=${selected}`);
    expect(html).toContain(`/my?period=${selected}&amp;${filter ? "filter=owned&amp;" : ""}sort=recent`);
    expect(html).not.toMatch(/工程月报|tab=monthly/);
  }
);

it("keeps an engineering-only quarter empty without loading another quarter", async () => {
  calendar.mockReturnValue({ periods: [{ id: "2027-q1", shortLabel: "2027 Q1", source: "engineering" }] });
  const html = renderToStaticMarkup(await MyActionsPage({ searchParams: Promise.resolve({ period: "2027-q1" }) }));
  expect(readRecords.mock.calls.map(([id]) => id)).toEqual(["2027-q1"]);
  expect(html).toContain("2027 Q1");
  expect(html).toContain("计划");
  expect(html).toContain("待跟进 <span>0</span>");
  expect(html).toContain("本季度暂无你负责的 KR。");
});

it("lists only the owner's unfiled December KRs in Q4 and keeps team KRs under My KRs", async () => {
  q4.plan = december;
  readMonths.mockResolvedValue(filed("1-2"));
  const html = await page();
  expect(html).toContain("待跟进 <span>1</span>");
  expect(html).toContain(`href="${monthly}&amp;edit=1-1"`);
  expect(html).not.toContain("2026-q4 task");
  expect(html).toContain("我的 KR <span>2</span>");
  const owned = await page({ filter: "owned" });
  expect(owned).toContain("2026-q4 task 0");
  expect(owned).toContain("2026-q4 task 1");
  expect(owned).not.toContain("书目");
  expect(html).not.toMatch(/书架|已移交|他人|另有/);
  expect(await page({ lang: "en" })).toContain(`href="${monthly}&amp;edit=1-1"`);
  expect(await page({ filter: "review" })).not.toContain("书目");
  expect(await page({ period: "2026-q3" })).not.toContain("书目");
});

it("says there is nothing left only once December is filed, with or without team KRs", async () => {
  q4.plan = december;
  const empty = "当前没有需要跟进的 KR。";
  expect((await page()).split("我的待办")[1]).not.toContain(empty);
  readMonths.mockResolvedValue(filed("1-1", "1-2"));
  for (const records of [undefined, []]) {
    if (records) readRecords.mockResolvedValue(records);
    const done = (await page()).split("我的待办")[1];
    expect(done).toContain(empty);
    expect(done).toContain("待跟进 <span>0</span>");
    expect(done).not.toMatch(/2026-q4 task|本季度暂无你负责的 KR/);
  }
  const outages = [() => { readMonths.mockRejectedValue(new Error("Unavailable")); }, () => { q4.plan = null; }];
  for (const fail of outages) {
    fail();
    const failed = (await page()).split("我的待办")[1];
    expect(failed).toContain("暂时读不到 12 月待填项");
    expect(failed).toContain(`href="${monthly}"`);
    expect(failed).not.toContain(empty);
  }
});

it("shows an administrator their own December KRs and only a count for the rest", async () => {
  q4.plan = december;
  signedIn.role = "super_admin";
  const html = await page();
  expect(html).toContain("书目");
  expect(html).toContain(`href="${monthly}">工程总表 12 月另有 1 条待填`);
  expect(html).not.toContain("他人");
});

it("hides December once it is closed, using the stored configuration rather than the projected quarter", async () => {
  q4.plan = december;
  signedIn.periods = open("locked");
  expect(await page()).not.toMatch(/书目|12 月/);
  // The calendar projects a running 2026 Q4 here, but saving would check the stored config and the grants.
  signedIn.periods = open().slice(1);
  calendar.mockReturnValue({ periods: [{ id: "2026-q4", shortLabel: "2026 Q4", source: "engineering" }] });
  const html = await page();
  expect(html).toContain("进行中");
  expect(html).not.toMatch(/书目|12 月/);
});

it("does not ask for a second set of KRs in Q4, whatever its stage", async () => {
  readRecords.mockResolvedValue([]);
  signedIn.team = "QA";
  for (const status of ["active", "closing"] as const) {
    signedIn.periods = open(status);
    calendar.mockReturnValue({ periods: [{ id: "2026-q4", shortLabel: "2026 Q4", source: "team", hasBoard: true, teamStatus: status }] });
    for (const filter of ["followup", "fill"]) {
      const html = await page({ filter });
      expect(html).toContain(status === "active" ? "进行中" : "收尾中");
      expect(html).not.toMatch(/待填写|填写 2026 Q4 的 KR/);
    }
  }
});

it("leaves other quarters as they were", async () => {
  signedIn.team = "QA";
  signedIn.periods = [{ id: "2026-q3", shortLabel: "2026 Q3", status: "active" }];
  const html = await page({ period: "2026-q3" });
  expect(html).toContain("待跟进 <span>1</span>");
  expect(html).toContain("2026-q3 task 0");
  readRecords.mockResolvedValue([]);
  expect(await page({ period: "2026-q3" })).toContain("待填写");
});
