import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import Engineering from "@lab/Engineering";

vi.mock("@lab/local", () => ({ MemberName: ({ children }: { children: React.ReactNode }) => <span>{children}</span> }));

const goal = (id: string, extra: object) => ({
  id, master: true, group: "Example objective", title: "KR " + id, criterion: "Target " + id, owner: "Owner", team: "a", home: "a",
  editors: [], supports: [], issues: [], stage: "active", finalScore: null, last: null, ...extra
});
function render(stage: string, rows: object[]) {
  const ctx = {
    rows, scopeRows: rows, teams: [{ id: "a", name: "Team A" }], month: 1, english: false, tab: "plan", meeting: false,
    setMeeting() {}, filter: { status: "all" }, setFilter() {}, open() {}, canPlan: false, actor: "Reader", mayFill:()=>false, master: true,
    db: { stage, reports: [], events: [] }, period: "2027-q1", periodLabel: "2027 Q1", phaseLabel: "", drafts: {},
    monthLabel: (month: number) => month + " 月", calendarMonth: (month: number) => month, openGoal() {}, tr: (text: string) => text
  };
  return renderToStaticMarkup(<Engineering ctx={ctx}/>);
}
const timeline = [["1/04", "Review", "Review"]];

it("counts stopped and unscored results separately and keeps milestones while reporting", () => {
  const html = render("active", [goal("1", { finalScore: 100, timeline }), goal("2", { finalScore: 40 }), goal("3", {}), goal("4", { finalScore: 0, terminated: true })]);
  expect(html).toContain("1 个目标，4 条 KR");
  for (const status of ["done", "part", "none", "stopped"]) expect(html).toContain(`data-status="${status}"`);
  expect(html).not.toContain('data-status="zero"');
  expect(html).toContain("1/04");
});
it("shows no score distribution before the quarter starts", () => {
  const html = render("setting", [goal("1", { stage: "setting", timeline }), goal("2", { stage: "setting" })]);
  expect(html).toContain("规划中，暂无成绩");
  expect(html).toContain("1 条有里程碑");
  expect(html).not.toContain("data-status=");
});
