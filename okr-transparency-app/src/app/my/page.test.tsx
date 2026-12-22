import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import MyActionsPage from "./page";
import WorkspaceActions from "@lab/MyActions";

const readRecords = vi.hoisted(() => vi.fn(async (id: string) =>
  Array.from({ length: id === "2026-q4" ? 2 : id === "2026-q3" ? 1 : 0 }, (_, index) => ({
    okr_id: "KR" + index, kr: id + " task " + index, team: "QA", owner: "Member",
    confidence: "Red", score: null, last_update: "", risks: "", decisions_needed: ""
  }))));
vi.mock("@/lib/okr/drafts", () => ({ readPeriodRecords: readRecords }));
const calendar = vi.hoisted(() => vi.fn());
vi.mock("@/lib/quarter-workspace", () => ({ opensWorkspace: async () => false, getCalendar: calendar }));
vi.mock("@lab/Workspace", () => ({ default: () => null }));
vi.mock("@/components/app-shell", () => ({ AppShell: ({ children }) => children }));
vi.mock("@/lib/engineering/preview", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/engineering/preview")>(),
  previewEnabled: () => false, engineeringLive: () => true
}));
vi.mock("@/lib/admin/page-access", () => ({
  getPageAccess: async () => ({
    access: { role: "user", email: "member@example.org", ownerAliases: ["Member"], teams: [] },
    adminConfig: {
      defaultPeriodId: "2026-q4", teams: [], users: [], settings: { defaultLanguage: "zh" },
      periods: [
        { id: "2026-q4", shortLabel: "2026 Q4", status: "active" },
        { id: "2026-q3", shortLabel: "2026 Q3", status: "closing" }
      ]
    }
  })
}));

beforeEach(() => {
  readRecords.mockClear();
  calendar.mockReturnValue(null);
});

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

it("keeps a locked workspace read-only even with a previous draft tab selected", () => {
  const ctx = {
    actor: "Member", db: { stage: "locked" }, filter: { actionTab: "draftPlans" },
    teams: [{ id: "qa", name: "QA", lead: "Member" }], personalRows: [], publishedPersonal: [], candidates: [],
    rows: [{ id: "KR1", title: "Historical result", owner: "Member", team: "qa", stage: "locked",
      issues: [{ kind: "risk", text: "Past issue" }], supports: [], risk: true }],
    month: 3, monthLabel: String, english: true, reportable: false, editable: false
  };
  const html = renderToStaticMarkup(<WorkspaceActions ctx={ctx}/>);
  expect(html).toContain("Historical result");
  expect(html).toContain("Read only");
  expect(html).toContain("View details");
  expect(html).not.toMatch(/Team publishing|Follow-up|Team follow-up|My updates|Drafts|View issues/);
});

it.each([[undefined, "2026-q4", 2], ["2026-q3", "2026-q3", 1]] as const)(
  "limits follow-ups to one quarter when period is %s", async (period, selected, count) => {
    const html = renderToStaticMarkup(await MyActionsPage({ searchParams: Promise.resolve({ period }) }));
    expect(readRecords.mock.calls.map(([id]) => id)).toEqual([selected]);
    expect(html).toContain(`待跟进 <span>${count}</span>`);
    expect(html).toContain("进行中");
    expect(html).toContain(`${selected} task 0`);
    expect(html).toContain(`/okr/KR0?period=${selected}`);
    expect(html).toContain(`/my?period=${selected}&amp;sort=recent`);
    expect(html).not.toMatch(/工程月报|tab=monthly|收尾中/);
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
