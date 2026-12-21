import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import MyActionsPage from "./page";

const readRecords = vi.hoisted(() => vi.fn(async (id: string) =>
  Array.from({ length: id === "2026-q4" ? 2 : 1 }, (_, index) => ({
    okr_id: "KR" + index, kr: id + " task " + index, team: "QA", owner: "Member",
    confidence: "Red", score: null, last_update: "", risks: "", decisions_needed: ""
  }))));
vi.mock("@/lib/okr/drafts", () => ({ readPeriodRecords: readRecords }));
vi.mock("@/lib/quarter-workspace", () => ({ opensWorkspace: async () => false }));
vi.mock("@lab/Workspace", () => ({ default: () => null }));
vi.mock("@/components/app-shell", () => ({ AppShell: ({ children }) => children }));
vi.mock("@/components/quarter-calendar", () => ({ useCalendar: () => ({ calendar: null }) }));
vi.mock("@/lib/engineering/preview", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/engineering/preview")>(),
  previewEnabled: () => false, engineeringLive: () => true
}));
vi.mock("@/lib/admin/page-access", () => ({
  getPageAccess: async () => ({
    access: { role: "user", email: "member@example.org", ownerAliases: ["Member"], teams: [] },
    adminConfig: {
      defaultPeriodId: "2026-q4", teams: [], settings: { defaultLanguage: "zh" },
      periods: [
        { id: "2026-q4", shortLabel: "2026 Q4", status: "active" },
        { id: "2026-q3", shortLabel: "2026 Q3", status: "closing" }
      ]
    }
  })
}));

beforeEach(() => { readRecords.mockClear(); });

it.each([[undefined, "2026-q4", 2], ["2026-q3", "2026-q3", 1]] as const)(
  "limits follow-ups to one quarter when period is %s", async (period, selected, count) => {
    const html = renderToStaticMarkup(await MyActionsPage({ searchParams: Promise.resolve({ period }) }));
    expect(readRecords.mock.calls.map(([id]) => id)).toEqual([selected]);
    expect(html).toContain(`待跟进 <span>${count}</span>`);
    expect(html).toContain(`${selected} task 0`);
    expect(html).toContain(`/okr/KR0?period=${selected}`);
    expect(html).toContain(`/my?period=${selected}&amp;sort=recent`);
    expect(html).not.toMatch(/工程月报|tab=monthly|收尾中/);
  }
);

it("keeps an engineering-only quarter empty without loading another quarter", async () => {
  const html = renderToStaticMarkup(await MyActionsPage({ searchParams: Promise.resolve({ period: "2027-q1" }) }));
  expect(readRecords).not.toHaveBeenCalled();
  expect(html).toContain("2027 Q1");
  expect(html).toContain("待跟进 <span>0</span>");
  expect(html).toContain("当前没有需要跟进的 KR。");
});
